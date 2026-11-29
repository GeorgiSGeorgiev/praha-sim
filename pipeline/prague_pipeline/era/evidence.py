"""Per-building evidence for the era scorer, one column group per evidence family.

Families (the scorer can hide any of them per building, which is how held-out labels are tested):
`override` (notable_buildings.yaml), `curated` (era_labels.yaml), `wd_style` and `wd_date`
(Wikidata, linked by the OSM `wikidata` tag or by a heritage item's point inside the footprint),
`osm_date` (OSM start_date), `ruian_exact` and `ruian_period` (RÚIAN completion year), `construction`
(RÚIAN construction type). Morphology lives in features.py.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import shapely

from . import codes as C
from .dates import osm_interval, ruian_interval, wikidata_interval

PANEL_CODES = {4, 41, 42, 43}
MONOLITH_CODES = {11}
TIMBER_CODES = {6, 61, 62, 63, 64, 65, 66}

OSM_TYPOLOGY = {
    "T01": {"church", "cathedral", "chapel", "synagogue", "mosque", "temple", "religious", "monastery"},
    "T02": {"school", "university", "college", "kindergarten"},
    "T03": {"hospital"},
    "T04": {"garage", "garages", "carport", "parking"},
    "T05": {"shed", "hut", "cabin", "allotment_house", "greenhouse", "barn"},
    "T06": {"kiosk"},
    "T07": {"train_station", "transportation"},
    "T08": {"service", "transformer_tower", "water_tower", "power", "substation"},
}
POI_TYPOLOGY = {11: "T01", 2: "T02"}  # 08_pois category ids: worship, education (polygon POIs only)


def osm_key(osm: str | None) -> str | None:
    """'way/123' or 'relation/5' (curated files) -> 'w123' / 'r5' (03 osm_id)."""
    if not osm or not isinstance(osm, str) or "/" not in osm:
        return None
    kind, _, num = osm.partition("/")
    return {"way": "w", "relation": "r", "node": "n"}.get(kind, "?") + num


def _qids(v: object) -> list[str]:
    return [q.strip() for q in str(v).split(";") if q.strip().startswith("Q")] if isinstance(v, str) else []


def match_points(fp: np.ndarray, lon_lat: np.ndarray, to_5514) -> np.ndarray:
    """Index of the footprint containing each WGS84 point (-1 = none)."""
    if not len(lon_lat):
        return np.empty(0, dtype=int)
    e, n = to_5514(lon_lat[:, 0], lon_lat[:, 1])
    pts = shapely.points(e, n)
    tree = shapely.STRtree(fp)
    pi, bi = tree.query(pts, predicate="within")
    out = np.full(len(pts), -1)
    out[pi] = bi
    return out


def wikidata_links(b: pd.DataFrame, fp: np.ndarray, items: list[dict], to_5514) -> pd.DataFrame:
    """One Wikidata item per building: by the OSM tag, else a heritage/style item inside the footprint."""
    by_qid = {it["qid"]: it for it in items}
    rows = []
    tagged = set()
    for i, v in enumerate(b["wikidata"].to_numpy()):
        for q in _qids(v):
            if q in by_qid:
                rows.append((i, q, "osm_tag"))
                tagged.add(i)
                break
    cand = [it for it in items if it["styles"] or it["uskp"] or it["monument"]]
    hit = match_points(fp, np.array([[it["lon"], it["lat"]] for it in cand]), to_5514)
    best: dict[int, tuple] = {}
    for it, bi in zip(cand, hit, strict=True):
        if bi < 0 or bi in tagged:
            continue
        rank = (bool(it["styles"]), bool(it["inception"]), -int(it["qid"][1:]))
        if bi not in best or rank > best[bi][0]:
            best[bi] = (rank, it["qid"])
    rows += [(bi, q, "spatial") for bi, (_, q) in best.items()]
    df = pd.DataFrame(rows, columns=["row", "qid", "link"]).set_index("row").sort_index()
    return df


def style_eras(
    styles: list[str], style_map: dict[str, str], era_start: dict[str, int]
) -> tuple[str | None, str | None]:
    """(facade era = the latest mapped style, structure era = the earliest) for Wikidata P149 values."""
    eras = sorted({style_map[s] for s in styles if s in style_map}, key=lambda e: era_start.get(e, 0))
    return (eras[-1], eras[0]) if eras else (None, None)


def inception_interval(values: list[list]) -> tuple[tuple[int, int] | None, tuple[int, int] | None]:
    """(latest, earliest) usable inception intervals of an item."""
    iv = [x for x in (wikidata_interval(iso, prec) for iso, prec in values) if x]
    if not iv:
        return None, None
    iv.sort()
    return iv[-1], iv[0]


def typology(b: pd.DataFrame, pois: pd.DataFrame, use_names: dict[int, str]) -> np.ndarray:
    """T code per building from the OSM building tag, polygon POIs and the RÚIAN use code ('' = none)."""
    out = np.full(len(b), "", dtype=object)
    osm_b = b["osm_building"].fillna("").astype(str).str.lower().to_numpy()
    for code, tags in OSM_TYPOLOGY.items():
        out[np.isin(osm_b, list(tags)) & (out == "")] = code
    if len(pois):
        poly = pois[(pois["source_geom"] == "polygon") & pois["building_id"].notna()]
        pos = pd.Series(np.arange(len(b)), index=b["building_id"].to_numpy())
        for cat, code in POI_TYPOLOGY.items():
            ids = poly.loc[poly["category_id"] == cat, "building_id"].astype("int64")
            rows = pos.reindex(ids.to_numpy()).dropna().astype(int).to_numpy()
            rows = rows[out[rows] == ""]
            out[rows] = code
    use = pd.to_numeric(b["use_code"], errors="coerce").to_numpy()
    for i in np.flatnonzero(out == ""):
        name = use_names.get(int(use[i]), "") if not np.isnan(use[i]) else ""
        name = name.lower()
        if "garáž" in name:
            out[i] = "T04"
        elif "technického vybavení" in name:
            out[i] = "T08"
        elif "zahrádk" in name or "chat" in name:
            out[i] = "T05"
    return out


def dates_frame(b: pd.DataFrame) -> pd.DataFrame:
    """RÚIAN and OSM date intervals per building (NaN when missing)."""
    r = [ruian_interval(y) for y in pd.to_numeric(b["completion_year"], errors="coerce").to_numpy()]
    o = [osm_interval(v) for v in b["start_date"].to_numpy()]
    nan = (np.nan, np.nan)
    return pd.DataFrame(
        {
            "ruian_lo": [x[0] if x else np.nan for x in r],
            "ruian_hi": [x[1] if x else np.nan for x in r],
            "ruian_period": [bool(x[2]) if x else False for x in r],
            "osm_lo": [(x or nan)[0] for x in o],
            "osm_hi": [(x or nan)[1] for x in o],
        }
    )


def construction_class(b: pd.DataFrame) -> np.ndarray:
    """'panel' | 'monolith' | 'timber' | '' from the RÚIAN construction type."""
    c = pd.to_numeric(b["construction_code"], errors="coerce").fillna(-1).astype(int).to_numpy()
    out = np.full(len(b), "", dtype=object)
    out[np.isin(c, list(PANEL_CODES))] = "panel"
    out[np.isin(c, list(MONOLITH_CODES))] = "monolith"
    out[np.isin(c, list(TIMBER_CODES))] = "timber"
    return out


def check_codes(values: list[str | None]) -> list[str]:
    return [v for v in values if v and not (C.is_era(v) or C.is_typology(v))]
