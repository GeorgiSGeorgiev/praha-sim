"""04_era_classify: era, style variant, typology, confidence and layering fields per building.

Evidence order (ARCHITECTURE §7A.3): curated override -> Wikidata style / curated label -> dates
(Wikidata inception, OSM start_date, RÚIAN completion year or census period) -> RÚIAN construction
type -> morphology -> district prior. The scorer is in era/scorer.py; rules and ranges come from
data/curated (era_params, district_style_priors, wikidata_styles, notable_buildings, era_labels).

Writes era.csv (one row per building), labels.csv (the labelled set with held-out predictions),
adjacency.csv (shared walls, reused by 05_facade_params) and accuracy.json.
"""

from __future__ import annotations

import hashlib
from types import SimpleNamespace

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from ..boundaries import area_bbox
from ..context import Context, StageReport
from ..crs import gdf_to_5514, s5514_to_wgs84, wgs84_to_5514
from ..era import adjacency as adj
from ..era import build as B
from ..era import crosscheck
from ..era import ipr_age as ipr
from ..era import labels as L
from ..era import layering as Y
from ..era import scorer as S
from ..era.codes import ERA_ID, TYPOLOGY_ID
from ..era.context import neighbour_weights
from ..era.evidence import typology
from ..era.features import morphology
from ..fetch import wikidata as wd
from ..fetch.arcgis import paged_transport
from ..fetch.common import Remote, ensure
from ..fetch.sources import ipr_age
from ..io import read_layer, write_csv, write_json

STAGE = "04_era_classify"
DEPENDS = ["03_buildings", "08_pois"]
WD_MARGIN_M = 200.0


def _wgs84_box(ctx: Context) -> tuple[float, float, float, float]:
    e0, n0, e1, n1 = area_bbox(ctx, WD_MARGIN_M)
    t = s5514_to_wgs84()
    lon, lat = t.transform([e0, e1, e0, e1], [n0, n0, n1, n1])
    return (round(min(lon), 3), round(min(lat), 3), round(max(lon), 3), round(max(lat), 3))


def fetch(ctx: Context):
    url = wd.query_url(_wgs84_box(ctx))
    tag = hashlib.sha1(url.encode()).hexdigest()[:10]
    rem = Remote(url, f"wikidata_{tag}.json", pinned=False)
    return ensure(ctx, "wikidata", rem, transport=wd.sparql_transport)


def fetch_age(ctx: Context):
    rem = ipr_age(area_bbox(ctx, WD_MARGIN_M))
    return ensure(ctx, "ipr_age", rem, transport=paged_transport)


def _keys(col) -> np.ndarray:
    return np.array([v if isinstance(v, str) and v else None for v in col], dtype=object)


def prepare(ctx: Context) -> SimpleNamespace:
    """Load inputs, features, evidence, typology and the labelled set (shared with era/tune.py)."""
    items = wd.load_items(fetch(ctx))
    bgpkg = ctx.paths.build("03_buildings") / "buildings.gpkg"
    b = read_layer(bgpkg, "buildings").sort_values("building_id").reset_index(drop=True)
    rf = read_layer(bgpkg, "roof_faces", columns=["building_id", "slope_deg", "area_m2"], read_geometry=False)
    pois = read_layer(
        ctx.paths.build("08_pois") / "pois.gpkg",
        "pois",
        columns=["category_id", "source_geom", "building_id"],
        read_geometry=False,
    )
    codes = pd.read_csv(ctx.paths.build("03_buildings") / "codes.csv", dtype={"kod": str})
    use_names = {
        int(k): v for k, v in codes[codes["list"] == "CE_ZPUSOB_VYUZITI_OBJEKTU"][["kod", "nazev"]].values
    }

    params = B.load_curated("era_params")
    table = S.era_table(params)
    by_code = {p["code"]: p for p in params}
    priors_rec = B.load_curated("district_style_priors")
    priors = {str(r["ku"]): r["era_shares"] for r in priors_rec}
    style_map = {r["wikidata"]: r["code"] for r in B.load_curated("wikidata_styles")}
    notable, labels_cur = B.load_curated("notable_buildings"), B.load_curated("era_labels")
    if table.missing:
        ctx.warn(f"era_params has no record for {table.missing}; wide default ranges used")

    fp = b.geometry.to_numpy()
    pairs = adj.shared_walls(fp)
    party = adj.party_share(pairs, fp)
    comp = adj.components(pairs, len(b))
    nb = neighbour_weights(fp, pairs)
    feat = morphology(b, fp, rf, party)
    t = wgs84_to_5514()
    ev = B.evidence_frame(b, fp, items, t.transform, style_map, table.start, notable, labels_cur)
    age = gdf_to_5514(gpd.read_file(fetch_age(ctx)).set_crs("EPSG:4326", allow_override=True))
    ev = ev.join(ipr.join(fp, age.geometry.to_numpy(), age["obdobi"].to_numpy(), age["rok"].to_numpy()))
    # cross-check RÚIAN years against independent dates; OSM start_date equal to the RÚIAN year is a
    # copy of it (Czech OSM imports) and stops counting as a second, independent date
    year_check = crosscheck.ruian_vs_independent(ev)
    copied = crosscheck.osm_copies(ev, b["completion_year"])
    ev.loc[copied, ["osm_lo", "osm_hi"]] = np.nan
    old_share, new_share = crosscheck.rebuilt_share(year_check)
    ev["rx_rebuilt"] = np.where(ev["rx_lo"] >= crosscheck.SPLIT_YEAR, new_share, old_share)
    # source record per building and evidence family (held-out context drops neighbours sharing it)
    so = _keys(b["primary_so"].astype("string").fillna(""))
    keys = {
        "wd_style": _keys(ev["wd_qid"]),
        "wd_date": _keys(ev["wd_qid"]),
        "osm_date": _keys(b["osm_id"].fillna("")),
        "ruian_exact": so,
        "ruian_period": so,
        "curated": _keys(ev["cur_id"]),
    }

    ku = b["ku_kod"].astype(str).to_numpy()
    typo = typology(b, pois, use_names)
    ov_t = ev["ov_typology"].to_numpy()
    typo = np.where([isinstance(x, str) and bool(x) for x in ov_t], ov_t, typo)

    # held-out evaluation: every label is scored with its own evidence family hidden
    lab = L.collect(ev)
    lab["building_id"] = b["building_id"].to_numpy()[lab["row"]]
    lab["test"] = L.is_test(lab["building_id"].to_numpy())
    small = np.isin(typo, ["T04", "T05", "T08"]) | (feat["footprint_m2"].to_numpy() < L.MIN_FACADE_M2)
    lab["facade_kit"] = ~small[lab["row"].to_numpy()]
    return SimpleNamespace(**{k: v for k, v in locals().items() if k != "ctx"})


def run(ctx: Context) -> StageReport:
    rep = StageReport()
    P = prepare(ctx)
    b, feat, ev, table, priors, ku, typo = P.b, P.feat, P.ev, P.table, P.priors, P.ku, P.typo
    pairs, party, comp, by_code, priors_rec = P.pairs, P.party, P.comp, P.by_code, P.priors_rec
    items = P.items
    ((era_i, conf, why, struct_i, post), _ctx_like, post1), priors = B.calibrated(
        ku, feat, ev, table, priors, P.nb
    )
    era_map = np.array(S.CODES)[era_i]  # most likely era
    eras = np.array(S.CODES)[S.ambiguous_draw(post, b["building_id"].to_numpy(), comp)]  # rendered era
    struct = np.array(S.CODES)[struct_i]
    # no date evidence at all: the structure era is the facade era
    dated = ev[["wd_lo0", "osm_lo", "ruian_lo", "cur_lo", "ia_lo"]].notna().any(axis=1).to_numpy()
    struct = np.where(dated, struct, eras)
    lab = B.evaluate(P.lab, ku, feat, ev, table, priors, nb=P.nb, post=post1, keys=P.keys)
    acc = {
        "test": L.summary(
            lab[lab["test"]].reset_index(drop=True), lab["correct"][lab["test"]].to_numpy(), ku
        ),
        "train": L.summary(
            lab[~lab["test"]].reset_index(drop=True), lab["correct"][~lab["test"]].to_numpy(), ku
        ),
        "rendered_era_accuracy_test": round(float(lab.loc[lab["test"], "correct_drawn"].mean()), 3),
        "weights": S.WEIGHTS,
        "split": {"salt": L.SPLIT_SALT, "test_percent": L.TEST_SHARE},
    }

    # variants and layering ------------------------------------------------------------------
    wealth = {str(r["ku"]): r.get("wealth", "mixed") for r in priors_rec}
    reserve = {str(r["ku"]): bool(r.get("heritage_reserve")) for r in priors_rec}
    year = ev["wd_lo"].fillna(ev["osm_lo"]).fillna(ev["rx_lo"]).to_numpy(dtype=float)
    use = np.where(b["residential"].astype(bool), "residential", b["osm_building"].fillna("").astype(str))
    fx = feat.assign(name=b["name"].to_numpy(), height=b["ridge_h"].to_numpy())
    keys = [
        Y.variant_key(
            eras[i], fx.iloc[i], wealth.get(ku[i], "mixed"), year[i], use[i], int(b["building_id"].iat[i])
        )
        for i in range(len(b))
    ]
    mid = {c: float(np.mean(table.years[k])) for k, c in enumerate(S.CODES)}
    out = pd.DataFrame(
        {
            "building_id": b["building_id"].to_numpy(),
            "era": eras,
            "era_map": era_map,
            "era_id": [ERA_ID[e] for e in eras],
            "variant": keys,
            "variant_id": Y.variant_ids(keys, list(eras), by_code),
            "typology": typo,
            "typology_id": [TYPOLOGY_ID.get(x, 0) for x in typo],
            "confidence": np.round(conf * 100).astype(int),
            "evidence": why,
            "structure_era": struct,
            "infill": Y.infill(eras, comp, mid),
            "roof_mod": Y.roof_mod(
                eras,
                feat["roof_shape"].to_numpy(),
                feat["roof_flat_share"].to_numpy(),
                feat["roof_faces"].to_numpy(),
            ),
            "renovation": Y.renovation(
                eras, np.array([reserve.get(k, False) for k in ku]), b["building_id"].to_numpy()
            ),
            "block": comp,
            "party_share": np.round(party, 3),
            "wd_qid": ev["wd_qid"],
            "wd_link": ev["wd_link"],
            "notable_id": ev["notable_id"],
            "label_id": ev["cur_id"],
            "ku": ku,
            "floors": feat["floors"].to_numpy(),
            "footprint_m2": feat["footprint_m2"].round(1).to_numpy(),
            "roof_shape": feat["roof_shape"].to_numpy(),
        }
    )
    d = ctx.paths.build(STAGE)
    pairs_out = pd.DataFrame(
        {
            "building_id": b["building_id"].to_numpy()[pairs["i"]],
            "neighbour_id": b["building_id"].to_numpy()[pairs["j"]],
            "shared_m": pairs["shared_m"].round(2),
        }
    )
    rep.outputs["era.csv"] = write_csv(out, d / "era.csv")
    diag = feat.iloc[lab["row"]][["floors", "storey_h", "roof_shape", "party_share", "footprint_m2"]]
    lab = pd.concat([lab.reset_index(drop=True), diag.reset_index(drop=True).round(2)], axis=1)
    lab["ku"] = ku[lab["row"]]
    lab["typology"] = typo[lab["row"]]
    rep.outputs["labels.csv"] = write_csv(lab.drop(columns=["row"]), d / "labels.csv")
    rep.outputs["adjacency.csv"] = write_csv(pairs_out, d / "adjacency.csv")
    rep.outputs["accuracy.json"] = write_json(acc, d / "accuracy.json")
    rep.counts = {
        "buildings": len(out),
        "by_era": out["era"].value_counts().sort_index().to_dict(),
        "by_typology": pd.Series(typo).replace("", "none").value_counts().sort_index().to_dict(),
        "confidence_median": int(np.median(out["confidence"])),
        "wikidata_items": len(items),
        "wikidata_links": ev["wd_link"].value_counts().to_dict(),
        "notable_matched": int(ev["notable"].sum()),
        "labels": {"total": len(lab), "test": int(lab["test"].sum())},
        "accuracy_test": acc["test"]["overall"],
        "accuracy_train": acc["train"]["overall"],
        "accuracy_test_rendered_era": acc["rendered_era_accuracy_test"],
        "by_era_most_likely": pd.Series(era_map).value_counts().sort_index().to_dict(),
        "with_ipr_age": int(ev["ia_lo"].notna().sum()),
        "infill": int(out["infill"].sum()),
        "roof_mod": int(out["roof_mod"].sum()),
        "shared_wall_pairs": len(pairs),
        "fp_valid": bool(shapely.is_valid(P.fp).all()),
        "ruian_year_check": P.year_check,
        "osm_dates_copied_from_ruian": int(P.copied.sum()),
        "ruian_exact_rebuilt_share": {
            "before_1990": round(P.old_share, 3),
            "from_1990": round(P.new_share, 3),
        },
    }
    return rep


def stats(ctx: Context) -> list[str]:
    from ..io import read_json

    p = ctx.paths.build(STAGE) / "accuracy.json"
    if not p.exists():
        return []
    a = read_json(p)["test"]
    lines = [f"  era accuracy (held-out)     {a['overall']}"]
    lines.append(f"    facade buildings only      {a.get('facade_buildings')}")
    lines += [
        f"    {k:<26} {v}"
        for k, v in {**a["by_kind"], **a["by_source"], **a["by_era"], **a["by_period"]}.items()
    ]
    lines += [f"    error {src:<12} want {w:<6} got {g}: {n}" for src, w, g, n in a["errors"][:12]]
    return lines
