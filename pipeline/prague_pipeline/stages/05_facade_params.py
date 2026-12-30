"""05_facade_params: per-building facade parameters and per-edge roles (ARCHITECTURE §7A.4).

Writes facade.csv (one row per building: floors, storey heights, bay width, ground-floor type,
corner, ornament, roof material, dormers, colours) and edges.csv (one row per footprint edge, in
EPSG:5514: role, bays, corner flag), which 14_pack maps onto the packed footprints (section 3).
Everything comes from real data plus data/curated/era_params and era_palettes. Roof colours and
materials are measured in the IPR orthophoto (facade/roof_photo.py) where a clear roof shows; wall and
trim colours, and the other roofs, are estimates.
"""

from __future__ import annotations

import imagecodecs
import numpy as np
import pandas as pd
import shapely

from ..boundaries import area_bbox
from ..context import Context, StageReport
from ..era.build import load_curated
from ..facade import edges as E
from ..facade import params as F
from ..facade import plain
from ..facade import roof_photo as R
from ..facade.palettes import Palettes, calm_tile
from ..fetch.common import ensure
from ..fetch.sources import ipr_ortho
from ..io import read_layer, write_csv

STAGE = "05_facade_params"
DEPENDS = ["03_buildings", "04_era_classify", "06_roads", "07_landuse", "08_pois", "13_use"]
STREET_HIGHWAYS = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
    "pedestrian", "road", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
}  # fmt: skip
MAJOR_HIGHWAYS = {"trunk", "primary", "secondary", "tertiary", "pedestrian"}
STREET_LAND = {10, 11, 13}  # 07 classes: road, pedestrian, parking (squares are pedestrian land)
SHORT_EDGE_M = 2.0
CHAMFER_MAX_M = 4.0


def _street_space(ways: pd.DataFrame, land: pd.DataFrame, highways: set[str]):
    w = ways[ways["highway"].isin(highways) & ~ways["tunnel"].fillna(False).astype(bool)]
    width = pd.to_numeric(w["width_m"], errors="coerce").fillna(6.0).to_numpy()
    parts = list(shapely.buffer(w.geometry.to_numpy(), width / 2 + 2.0))
    if land is not None:
        parts += list(land.geometry.to_numpy())
    return shapely.union_all(parts) if parts else None


def _edge_aggregates(seg: pd.DataFrame, role: np.ndarray, corner: np.ndarray, n: int) -> pd.DataFrame:
    st = role == E.STREET
    length = seg["length"].to_numpy()
    rows = seg["row"].to_numpy()
    street_m = np.bincount(rows[st], weights=length[st], minlength=n)
    corners = np.bincount(rows, weights=corner.astype(float), minlength=n)
    short_street = st & (length < SHORT_EDGE_M)
    arc = np.bincount(rows[short_street], minlength=n) >= 4
    chamfer = np.bincount(rows[st & (length < CHAMFER_MAX_M) & (corner > 0)], minlength=n) > 0
    return pd.DataFrame({"street_m": street_m, "street_corners": corners, "arc": arc, "chamfer": chamfer})


def _roofs(ctx: Context, b: pd.DataFrame) -> pd.DataFrame:
    """Measured roof class and colour per building (roof_photo.COLUMNS)."""
    chunks = ipr_ortho(area_bbox(ctx, 0.0))

    def load(west: float, south: float) -> np.ndarray | None:
        rem = chunks.get((west, south))
        return imagecodecs.imread(str(ensure(ctx, "ipr_ortho", rem))) if rem else None

    return R.sample(b.geometry.to_numpy(), load)


def run(ctx: Context) -> StageReport:
    rep = StageReport()
    cols = [
        "building_id",
        "floors_ipr",
        "floors_ruian",
        "eave_h",
        "ridge_h",
        "roof_shape_name",
        "residential",
        "ku_kod",
        "footprint_m2",
    ]
    b = read_layer(ctx.paths.build("03_buildings") / "buildings.gpkg", "buildings", columns=cols)
    b = b.sort_values("building_id").reset_index(drop=True)
    era = (
        pd.read_csv(ctx.paths.build("04_era_classify") / "era.csv")
        .set_index("building_id")
        .reindex(b["building_id"])
    )
    use = pd.read_csv(ctx.paths.build("13_use") / "use.csv", keep_default_na=False)
    use = use.set_index("building_id").reindex(b["building_id"])
    ways = read_layer(ctx.paths.build("06_roads") / "roads.gpkg", "ways")
    land = read_layer(ctx.paths.build("07_landuse") / "landuse.gpkg", "landuse")
    land = land[land["class_id"].isin(STREET_LAND) & land["ground"].astype(bool)]
    pois = read_layer(
        ctx.paths.build("08_pois") / "pois.gpkg",
        "pois",
        columns=["category_id", "building_id"],
        read_geometry=False,
    )

    fp = b.geometry.to_numpy()
    seg = E.segments(fp)
    role = E.roles(seg, fp, _street_space(ways, land, STREET_HIGHWAYS))
    major = _street_space(ways, None, MAJOR_HIGHWAYS)
    corner = E.corner_flags(seg, role)
    agg = _edge_aggregates(seg, role, corner, len(b))
    mx = (seg["x0"] + seg["x1"]).to_numpy() / 2 + E.PROBE_M * seg["nx"].to_numpy()
    my = (seg["y0"] + seg["y1"]).to_numpy() / 2 + E.PROBE_M * seg["ny"].to_numpy()
    on_major = (role == E.STREET) & shapely.contains_xy(major, mx, my)
    prominent = np.bincount(seg["row"].to_numpy()[on_major], minlength=len(b)) > 0

    shops = pois[pois["category_id"].isin(F.SHOP_CATEGORIES) & pois["building_id"].notna()]
    shop_n = (
        shops["building_id"].astype("int64").value_counts().reindex(b["building_id"]).fillna(0).to_numpy()
    )

    params = {p["code"]: p for p in load_curated("era_params")}
    pal = Palettes(load_curated("era_palettes"))
    wealth = {str(r["ku"]): r.get("wealth", "mixed") for r in load_curated("district_style_priors")}
    overrides = {r["id"]: r.get("override") or {} for r in load_curated("notable_buildings")}
    floors = pd.to_numeric(b["floors_ipr"], errors="coerce")
    floors = floors.where(floors > 0, pd.to_numeric(b["floors_ruian"], errors="coerce")).to_numpy(dtype=float)

    roofs = _roofs(ctx, b)
    out = []
    for i, photo in enumerate(roofs.itertuples(index=False)):
        e = era.iloc[i]
        code = str(e["era"]) if isinstance(e["era"], str) else "E05"
        typ = e["typology"] if isinstance(e["typology"], str) else ""
        var = e["variant"] if isinstance(e["variant"], str) else None
        ov = overrides.get(e["notable_id"]) if isinstance(e["notable_id"], str) else None
        ku = str(b["ku_kod"].iat[i])
        row = {
            "building_id": int(b["building_id"].iat[i]),
            "era": code,
            "typology": typ,
            "floors": floors[i],
            "eave_h": b["eave_h"].iat[i],
            "ridge_h": b["ridge_h"].iat[i],
            "roof_shape": b["roof_shape_name"].iat[i],
            "residential": bool(b["residential"].iat[i]),
            "footprint_m2": float(b["footprint_m2"].iat[i]),
            "shops": shop_n[i],
            **agg.iloc[i].to_dict(),
        }
        p = F.building(
            row, F.era_record(params, code, typ, var), wealth.get(ku, "mixed"), bool(prominent[i]), ov
        )
        clear = R.seen(photo)
        if clear and not (ov and ov.get("roof_material")):
            rgb = (photo.roof_r, photo.roof_g, photo.roof_b)
            p["roof_material"] = R.material(
                photo.roof_class, rgb, row["roof_shape"] == "flat", p["roof_material"]
            )
        block = int(e["block"]) if not pd.isna(e["block"]) else row["building_id"]
        wall = pal.pick(code, "wall", ku, var, row["building_id"], block)
        trim = pal.pick(code, "trim", ku, var, row["building_id"], block)
        roof = pal.roof(code, p["roof_material"], ku, row["building_id"], block)
        measured = clear and photo.roof_class != R.PLANTS
        if measured:
            roof = tuple(round(v) for v in rgb)
        if ov:
            wall = _hex(ov.get("wall")) or wall
            trim = _hex(ov.get("trim")) or trim
            roof = _hex(ov.get("roof")) or roof
        if p["roof_material"] == "tile":
            roof = calm_tile(roof)
        u = use.iloc[i]
        no_house = plain.fits(u["look"], code, bool(u["estimated"]) or u["reasons"] == "by_hand", ov)
        if no_house:
            p, painted = plain.walls(
                p, u["look"], u["kind"], row["building_id"], row["footprint_m2"], row["eave_h"]
            )
            wall, trim = _hex(painted), _hex(plain.TRIM)
        out.append(
            {
                "building_id": row["building_id"],
                "look": u["look"] if no_house else "",
                **p,
                **F.ids(p),
                "prominent": bool(prominent[i]),
                "wall": _to_hex(wall),
                "trim": _to_hex(trim),
                "roof": _to_hex(roof),
                "roof_source": "orthophoto" if measured else "palette",
            }
        )
    fac = pd.DataFrame(out)

    bay_w = fac["bay_w"].to_numpy()[seg["row"].to_numpy()]
    windowed = np.isin(role, [E.STREET, E.COURTYARD, E.OPEN]) & (seg["length"].to_numpy() >= 0.6 * bay_w)
    bays = np.where(windowed, np.maximum(1, np.round(seg["length"].to_numpy() / bay_w)), 0).astype(int)
    edges_out = pd.DataFrame(
        {
            "building_id": b["building_id"].to_numpy()[seg["row"].to_numpy()],
            "ring": seg["ring"],
            "edge": seg["edge"],
            **{c: seg[c].round(2) for c in ("x0", "y0", "x1", "y1")},
            "length": seg["length"].round(2),
            "role": role,
            "bays": np.minimum(bays, 255),
            "corner": corner,
        }
    )
    d = ctx.paths.build(STAGE)
    rep.outputs["facade.csv"] = write_csv(fac, d / "facade.csv")
    rep.outputs["edges.csv"] = write_csv(edges_out, d / "edges.csv")
    length = seg["length"].to_numpy()
    rep.counts = {
        "buildings": len(fac),
        "floors_raised_from_ridge": int(fac["floors_raised"].sum()),
        "edges": len(edges_out),
        "role_length_share": {
            E.ROLE_NAMES[r]: round(float(length[role == r].sum() / length.sum()), 3) for r in E.ROLE_NAMES
        },
        "ground_floor": fac["ground_floor"].value_counts().to_dict(),
        "corner": fac["corner"].value_counts().to_dict(),
        "roof_material": fac["roof_material"].value_counts().to_dict(),
        "roof_source": fac["roof_source"].value_counts().to_dict(),
        "roof_class_seen": roofs["roof_class"].value_counts().to_dict(),
        "look": fac["look"].value_counts().to_dict(),
        "window": fac["window"].value_counts().to_dict(),
        "kits": {k: int((fac["kit_bits"] & v).astype(bool).sum()) for k, v in F.KIT.items()}
        | {k: int((fac["kit_extra"] & v).astype(bool).sum()) for k, v in F.KIT_EXTRA.items()}
        | {"dormers": int((fac["dormers"] > 0).sum())},
        "prominent": int(fac["prominent"].sum()),
        "floors_median": float(fac["floors"].median()),
        "storey_h_p10_p50_p90": [round(float(q), 2) for q in fac["storey_h"].quantile([0.1, 0.5, 0.9])],
    }
    return rep


def _hex(v) -> tuple | None:
    if isinstance(v, str) and len(v) == 7 and v.startswith("#"):
        return int(v[1:3], 16), int(v[3:5], 16), int(v[5:7], 16)
    return None


def _to_hex(c: tuple) -> str:
    r, g, b = (int(x) for x in c)
    return f"#{r:02X}{g:02X}{b:02X}"
