"""Global runtime files: districts.json, search.json.gz, codes.json and per-tile attrs/*.json.gz."""

from __future__ import annotations

import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from shapely.ops import nearest_points

from ..era.dates import ruian_interval
from .binfmt import gzip_bytes
from .frame import to_scene

KIND_MOMC, KIND_KU, KIND_ZSJ, KIND_STREET, KIND_POI = 0, 1, 2, 3, 4
STREET_JOIN_M = 250.0  # same-name ways farther apart than this are separate search entries


def _round(v: float, nd: int = 1) -> float:
    return round(float(v), nd)


def rings_of(geom, tol: float) -> list[list[float]]:
    """Simplified exterior rings as flat [x0, z0, x1, z1, ...] lists (scene metres, 0.1 m)."""
    g = shapely.simplify(geom, tol, preserve_topology=True)
    out = []
    for poly in shapely.get_parts(g):
        if poly.geom_type != "Polygon" or poly.is_empty:
            continue
        c = np.asarray(poly.exterior.coords)[:-1, :2]
        out.append([_round(v) for v in c.reshape(-1)])
    return out


def _label(geom) -> list[float]:
    p = shapely.point_on_surface(geom)
    return [_round(p.x), _round(p.y)]


def districts(
    area_geom,
    momc: pd.DataFrame,
    ku: pd.DataFrame,
    zsj: pd.DataFrame,
    zsj_pop: dict,
    momc_census: dict,
    water,
) -> dict:
    """momc/ku/zsj: rows already in the scene frame (geometry column), intersecting the area."""
    zsj_in = zsj[zsj["in_area"].astype(bool)]
    area_pop_momc: dict[str, int] = defaultdict(int)
    area_pop_ku: dict[str, int] = defaultdict(int)
    for _, r in zsj_in.iterrows():
        p = int(zsj_pop.get(r["kod"], 0))
        area_pop_momc[r["momc_kod"]] += p
        area_pop_ku[r["ku_kod"]] += p

    def entry(r, pop_area):
        share = shapely.area(shapely.intersection(r.geometry, area_geom)) / max(r.geometry.area, 1e-6)
        return {
            "kod": r["kod"],
            "name": r["nazev"],
            "complete": bool(share >= 0.999),
            "areaKm2": _round(r.geometry.area / 1e6, 3),
            "areaPopulation": int(pop_area.get(r["kod"], 0)),
            "label": _label(r.geometry),
            "rings": rings_of(r.geometry, 5.0),
        }

    out_m = []
    for _, r in momc.iterrows():
        e = entry(r, area_pop_momc)
        if r["kod"] in momc_census:
            e["censusPopulation"] = int(momc_census[r["kod"]])
        out_m.append(e)
    return {
        "version": 1,
        "censusYear": 2021,
        "area": {"rings": rings_of(area_geom, 5.0), "zsj": int(len(zsj_in))},
        "momc": out_m,
        "ku": [entry(r, area_pop_ku) for _, r in ku.iterrows()],
        "zsj": [
            {
                "kod": r["kod"],
                "name": r["nazev"],
                "ku": r["ku_kod"],
                "momc": r["momc_kod"],
                "population": int(zsj_pop.get(r["kod"], 0)),
                "label": _label(r.geometry),
            }
            for _, r in zsj_in.iterrows()
        ],
        "water": [ring for g in water for ring in rings_of(g, 10.0)],
    }


def streets(ways: pd.DataFrame) -> list[list]:
    """Named ways grouped by name and proximity -> [name, KIND_STREET, x, z, 0, 0] entries."""
    named = ways[ways["name"].notna() & (ways["name"].astype(str).str.len() > 0)]
    out = []
    for name, grp in named.groupby("name", sort=True):
        geoms = grp.geometry.to_numpy()
        merged = shapely.union_all(shapely.buffer(geoms, STREET_JOIN_M / 2))
        for blob in shapely.get_parts(merged):
            parts = geoms[shapely.intersects(geoms, blob)]
            lines = shapely.union_all(parts)
            p = nearest_points(lines, shapely.centroid(lines))[0]
            out.append([str(name), KIND_STREET, _round(p.x), _round(p.y), 0, 0])
    return out


# OSM subtypes shown with their own label instead of the category's (poi.kind.* in the i18n files)
OFFICE = 24  # pois.CATEGORIES "office": what a house is used for, never named
POI_KINDS = {"shop=mall": "mall", "shop=department_store": "department_store"}


def search_index(dist: dict, ways: pd.DataFrame, pois: pd.DataFrame) -> bytes:
    entries: list[list] = []
    for kind, key in ((KIND_MOMC, "momc"), (KIND_KU, "ku"), (KIND_ZSJ, "zsj")):
        for d in dist[key]:
            entries.append([d["name"], kind, d["label"][0], d["label"][1], 0, 0])
    entries.extend(streets(ways))
    named = pois[pois["name"].notna() & (pois["category_id"] != OFFICE)]
    for _, r in named.iterrows():
        bid = r["building_id"]
        area = r.get("area_m2") if r.get("source_geom") == "polygon" else 0.0
        st = r.get("subtype")
        entries.append(
            [
                str(r["name"]),
                KIND_POI,
                _round(r.geometry.x),
                _round(r.geometry.y),
                int(r["category_id"]),
                int(bid) if pd.notna(bid) else 0,
                round(float(area)) if pd.notna(area) else 0,
                POI_KINDS.get(st, "") if isinstance(st, str) else "",
            ]
        )
    entries = [e + [0, ""] if len(e) == 6 else e for e in entries]
    entries.sort(key=lambda e: (e[1], e[0], e[2], e[3]))
    fields = ["name", "kind", "x", "z", "category", "building", "area", "label"]
    body = {"version": 1, "fields": fields, "entries": entries}
    return gzip_bytes(json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode())


def codes_json(codes: pd.DataFrame) -> dict:
    names = {
        "CE_ZPUSOB_VYUZITI_OBJEKTU": "use",
        "CE_DRUH_KONSTRUKCE": "construction",
        "CE_ZPUSOB_VYTAPENI": "heating",
        "CE_VYBAVENI_VYTAHEM": "elevator",
        "CS_TYP_STAVEBNIHO_OBJEKTU": "soType",
    }
    out: dict[str, dict[str, str]] = {}
    for lst, key in names.items():
        sub = codes[codes["list"] == lst]
        out[key] = {str(int(k)): str(n) for k, n in zip(sub["kod"], sub["nazev"], strict=True)}
    return out


ATTR_FIELDS = [
    "id", "name", "source", "use", "construction", "heating", "elevator", "year", "floors",
    "floorsRuian", "floorsIpr", "flats", "floorArea", "footprint", "baseElev", "eave", "ridge",
    "heightSource", "estimate", "roof", "roofSource", "population", "weightSource", "momc", "ku",
    "zsj", "osm", "wikidata", "heritage", "architect", "startDate", "osmBuilding", "pois",
    "yearPeriod", "era", "eraLikely", "variant", "typology", "confidence", "evidence", "structureEra",
    "infill", "roofMod", "renovation", "notable", "wdQid", "landmark",
    "what",
]  # fmt: skip


def _clean(v):
    if v is None:
        return None
    if isinstance(v, float):
        return None if math.isnan(v) else (int(v) if v.is_integer() else round(v, 2))
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return _clean(float(v))
    if isinstance(v, (np.bool_, bool)):
        return bool(v)
    if v is pd.NA:
        return None
    return v


def what_it_is(use_csv: Path, ids: pd.Series) -> list[list]:
    """[class, kind, how sure 0-2, estimated 0/1, reasons] per building (13_use), for the panel."""
    use = pd.read_csv(use_csv, keep_default_na=False).set_index("building_id")
    sure = {"low": 0, "medium": 1, "high": 2}
    cols = [use[c].to_dict() for c in ("class", "kind", "confidence", "estimated", "reasons")]
    return [[c[i], k[i], sure[s[i]], int(e[i]), r[i]] for i in ids for c, k, s, e, r in [cols]]


def attrs_rows(bld: pd.DataFrame, pop: pd.DataFrame, pois_by_building: dict) -> dict[int, list]:
    """building_id -> attribute row (ATTR_FIELDS order)."""
    p = pop.set_index("building_id")
    out = {}
    cols = {
        "name": "name", "source": "source", "use": "use_code", "construction": "construction_code",
        "heating": "heating_code", "elevator": "elevator_code", "year": "completion_year",
        "floors": "floors", "floorsRuian": "floors_ruian", "floorsIpr": "floors_ipr", "flats": "flats",
        "floorArea": "floor_area", "footprint": "footprint_m2", "baseElev": "base_elev", "eave": "eave_h",
        "ridge": "ridge_h", "heightSource": "height_source", "estimate": "estimate",
        "roof": "roof_shape_name",
        "roofSource": "roof_source", "momc": "momc_kod", "ku": "ku_kod", "zsj": "zsj_kod", "osm": "osm_id",
        "wikidata": "wikidata", "heritage": "heritage", "architect": "architect", "startDate": "start_date",
        "osmBuilding": "osm_building", "era": "era", "eraLikely": "era_map", "variant": "variant",
        "typology": "typology", "confidence": "confidence", "evidence": "evidence",
        "structureEra": "structure_era", "infill": "infill", "roofMod": "roof_mod",
        "renovation": "renovation",
        "notable": "notable_id", "wdQid": "wd_qid", "landmark": "landmark_id", "what": "what",
    }  # fmt: skip
    data = {k: bld[c].to_numpy(dtype=object) if c in bld else [None] * len(bld) for k, c in cols.items()}
    ids = bld["building_id"].to_numpy(dtype=np.int64)
    popv = p["population"].reindex(ids).to_numpy(dtype=object)
    wsrc = p["weight_source"].reindex(ids).to_numpy(dtype=object)
    for i, bid in enumerate(ids):
        row = []
        for f in ATTR_FIELDS:
            if f == "id":
                row.append(int(bid))
            elif f == "population":
                row.append(_clean(popv[i]))
            elif f == "weightSource":
                row.append(_clean(wsrc[i]))
            elif f == "yearPeriod":
                iv = ruian_interval(_clean(data["year"][i]))
                row.append([iv[0], iv[1]] if iv and iv[2] else None)
            elif f == "pois":
                row.append(pois_by_building.get(int(bid), []))
            else:
                row.append(_clean(data[f][i]))
        out[int(bid)] = row
    return out


def attrs_file(rows: list[list]) -> bytes:
    body = {"version": 1, "fields": ATTR_FIELDS, "rows": rows}
    return gzip_bytes(json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode())


def pois_by_building(pois: pd.DataFrame) -> dict[int, list]:
    """building_id -> [[name, category_id, kind or None], ...]. Places mapped as an area (a shopping
    centre, a school) come first, largest first: they say what the building is; the shops and cafés
    inside follow. Before, a pharmacy named after the Palladium mall hid the mall itself."""
    out: dict[int, list] = defaultdict(list)
    sub = pois[pois["building_id"].notna()].copy()
    poly = sub["source_geom"] == "polygon" if "source_geom" in sub else pd.Series(False, index=sub.index)
    sub["_area"] = pd.to_numeric(sub.get("area_m2"), errors="coerce").where(poly, -1.0).fillna(-1.0)
    sub = sub.sort_values(
        ["building_id", "_area", "category_id", "name"],
        ascending=[True, False, True, True],
        na_position="last",
    )
    # (an office says what the house is used for: once, without a name)
    office = sub["category_id"] == OFFICE
    sub.loc[office, "name"] = None
    sub = sub[~(office & sub.duplicated(["building_id", "category_id"]))]
    subtype = sub["subtype"] if "subtype" in sub else pd.Series(None, index=sub.index)
    for bid, name, cat, st in zip(sub["building_id"], sub["name"], sub["category_id"], subtype, strict=True):
        kind = POI_KINDS.get(st) if isinstance(st, str) else None
        out[int(bid)].append([None if pd.isna(name) else str(name), int(cat), kind])
    return out


def area_poi_names(pois: pd.DataFrame) -> dict[int, str]:
    """building_id -> the name of the largest named place mapped as an area in it (Palladium)."""
    sub = pois[pois["building_id"].notna() & pois["name"].notna() & (pois["category_id"] != OFFICE)]
    if "source_geom" in sub:
        sub = sub[sub["source_geom"] == "polygon"]
    sub = sub.sort_values("area_m2", ascending=False, na_position="last")
    sub = sub.drop_duplicates("building_id")
    return {int(b): str(n) for b, n in zip(sub["building_id"], sub["name"], strict=True)}


# places that name the building they are the only named place in (not shops, cafés, banks or stops)
NAMING_CATEGORIES = {
    "attraction",
    "culture",
    "worship",
    "government",
    "education",
    "health",
    "police",
    "fire_station",
    "ambulance",
    "lodging",
    "post",
    "sports",
    "pool",
    "utility",
    "social",
}


def sole_place_names(pois: pd.DataFrame) -> dict[int, str]:
    """building_id -> the name of its only named place, when that place is a public-facing one
    (NAMING_CATEGORIES), e.g. a town hall tower whose only place is the town hall."""
    sub = pois[
        pois["building_id"].notna() & pois["name"].notna() & ~pois["category"].isin(["pt_stop", "office"])
    ]
    sub = sub.drop_duplicates(["building_id", "name"])
    one = sub.groupby("building_id").filter(lambda g: len(g) == 1)
    one = one[one["category"].isin(NAMING_CATEGORIES)]
    return {int(b): str(n) for b, n in zip(one["building_id"], one["name"], strict=True)}


def scene_frame(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    out["geometry"] = to_scene(df.geometry.to_numpy())
    return out
