"""`pp faces-near "x,z"`: the buildings and roof faces near a scene point, as short summaries.

A diagnostic for landmarks: which IPR roof faces stand beside or inside a model's part (a corner
turret drawn twice, a hole after a clip). Per building: id, base, eave and ridge; per roof face above
`min_h`: its height range, plan area, centre and size. Reads 03_buildings, writes nothing."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import shapely

from ..context import Context
from ..io import read_layer
from .frame import to_scene


def near(ctx: Context, point: str, radius: float = 10.0, min_h: float = 0.0, walls: bool = False) -> int:
    x, z = (float(v) for v in point.split(","))
    disc = shapely.Point(x, z).buffer(radius)
    gpkg = ctx.paths.build("03_buildings") / "buildings.gpkg"
    b = read_layer(gpkg, "buildings")
    fp = to_scene(b.geometry.to_numpy())
    hit = np.flatnonzero(shapely.intersects(fp, disc))
    faces = read_layer(gpkg, "roof_faces")
    faces = faces[faces["building_id"].isin(b["building_id"].to_numpy()[hit])]
    polys = to_scene(faces.geometry.to_numpy(), three_d=True)
    owner = faces["building_id"].to_numpy()
    for i in hit:
        r = b.iloc[i]
        print(
            f"building {r['building_id']}: base {r['base_elev']:.1f}, eave +{r['eave_h']:.1f}, "
            f"ridge +{r['ridge_h']:.1f}, footprint {shapely.area(fp[i]):.0f} m²"
        )
        if walls:
            _print_walls(fp[i], polys[owner == r["building_id"]], float(r["base_elev"]))
            continue
        rows = []
        for k in np.flatnonzero(owner == r["building_id"]):
            if not shapely.intersects(polys[k], disc):
                continue
            c = shapely.get_coordinates(polys[k], include_z=True)
            h = c[:, 2] - r["base_elev"]
            if h.max() < min_h:
                continue
            w, d = np.ptp(c[:, 0]), np.ptp(c[:, 1])
            rows.append((h.max(), h.min(), shapely.area(polys[k]), c[:, 0].mean(), c[:, 1].mean(), w, d))
        for top, low, a, cx, cz, w, d in sorted(rows, reverse=True):
            print(f"    +{low:5.1f}..{top:5.1f}  {a:7.1f} m²  at {cx:8.1f} {cz:8.1f}  {w:4.1f} x {d:4.1f}")
    print(f"[pp] {len(hit)} buildings within {radius:.0f} m of ({x:.1f}, {z:.1f})")
    return 0


def _print_walls(fp, faces: np.ndarray, base: float) -> None:
    """The outline's walls as seen from outside, left to right: ends, length, facing, the roof over them
    (lowest, middle, highest) and the ends as lat, lon for data/curated/landmark_models*.yaml."""
    from pyproj import Transformer

    from ..areas import LOCAL_PROJ
    from ..landmarks import fronts as fr

    ll = Transformer.from_crs(LOCAL_PROJ, "EPSG:4326", always_xy=True)
    for a, b, n in fr._walls(fp, 1.5, True):
        length = float(np.hypot(*(b - a)))
        s = np.arange(0.4, length, 1.0) / length
        y = [fr._roof_at(faces, *(a + (b - a) * t - n * fr.INSIDE_M)) for t in s]
        h = np.array([v - base for v in y if v is not None])
        az = np.degrees(np.arctan2(n[0], -n[1])) % 360
        tops = "/".join(f"{np.percentile(h, q):.1f}" for q in (5, 50, 95)) if len(h) else "-"
        ends = [ll.transform(float(p[0]), float(-p[1])) for p in (a, b)]
        line = f"    {length:5.1f} m facing {az:3.0f}  top {tops:15}"
        line += f"  {a[0]:.1f},{a[1]:.1f} -> {b[0]:.1f},{b[1]:.1f}"
        print(line, *(f"{{ lat: {lat:.6f}, lon: {lon:.6f} }}" for lon, lat in ends))


def landmarks_report(ctx: Context, out: Path | None = None) -> int:
    """`pp landmarks`: how the landmark models meet the IPR model, without the 7 minute pack stage:
    galleries moved onto IPR turrets, and pointed IPR roofs left standing at a tower part. With
    `--out FILE` the landmarks.json it gives is written too."""
    import pandas as pd

    from .. import landmarks
    from ..era.build import load_curated
    from ..terrain import load_dem
    from . import buildings_pack as bp
    from .grading import sample_dem

    dem = load_dem(ctx, "dem2")
    gpkg = ctx.paths.build("03_buildings") / "buildings.gpkg"
    pop = pd.read_csv(ctx.paths.build("09_population") / "population.csv")
    prep = bp.prepare(read_layer(gpkg, "buildings"), read_layer(gpkg, "roof_faces"), pop, dem)
    era = pd.read_csv(ctx.paths.build("04_era_classify") / "era.csv")
    row_of = {int(b): k for k, b in enumerate(prep.b["building_id"])}
    notable: dict[str, list[int]] = {}
    for bid, nid in zip(era["building_id"], era["notable_id"], strict=True):
        if isinstance(nid, str) and int(bid) in row_of:
            notable.setdefault(nid, []).append(row_of[int(bid)])
    doc, _, _ = landmarks.build(
        load_curated("landmark_models"),
        prep.b,
        notable,
        lambda x, z: float(sample_dem(dem, np.array([x]), np.array([z]))[0]),
        None,
        (prep.faces, prep.face_start),
    )
    before = (prep.faces, prep.face_start)
    print("cut:", landmarks.cut_clipped(prep, doc))
    ids = prep.b["building_id"].to_numpy()
    for key, rows in landmarks.audit(doc, ids, before, (prep.faces, prep.face_start)).items():
        print(f"audit {key}: {len(rows)}")
        for r in rows:
            print("   ", *r)
    if out:
        out.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for r in doc["landmarks"]:
        n = sum(p["type"] == "facade" for p in r["parts"])
        if n > 3:
            print(
                "fronts", r["id"], n, "eaves", sorted({round(p["eave"]) for p in r["parts"] if p.get("eave")})
            )
    for key in ("towerFits", "turretFits", "iprBeside", "snappedToIpr", "movedOut", "behindWalls"):
        print(f"{key}: {len(doc[key])}")
        for r in doc[key]:
            print("   ", *r)
    return 0
