"""The pack stage's global files (split out of stages/14_pack.py): districts, codes, the search
index, landmarks, tunnel portals, passages, wall gates and building entrances.
"""

from __future__ import annotations

import hashlib

import numpy as np
import pandas as pd

from ..boundaries import layer
from ..context import Context, StageReport
from ..io import write_json
from ..landmarks import FLAG_LM_HIDE
from . import extras, meta, passages
from .house_doors import HouseDoors
from .terrain_tiles import sample_dem


def write_bytes(path, data: bytes) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return hashlib.sha256(data).hexdigest()[:16]


def doors(ctx: Context, rep: StageReport, dem, prep, ways, lines, lm_json) -> tuple[list, HouseDoors]:
    """(passages, the mapped entrances to give to the facades), both needed before the tiles are packed."""
    pas, rep.counts["passages"] = passages.find(lines, prep.b, dem)
    fp_all = prep.b["fp"].to_numpy()
    # no door on a building its landmark model replaces: one hung in the arch of the Old Town Bridge
    # Tower, where the city model has a wall (user 2026-12-23)
    hidden = fp_all[(prep.b["flags"].to_numpy(dtype=np.int64) & FLAG_LM_HIDE) > 0]
    openings = np.concatenate([np.asarray(passages.openings(pas, fp_all), dtype=object), hidden])
    doc, rep.counts["entrances"] = extras.entrances(ctx, fp_all, ways, dem, openings)
    given = HouseDoors(doc["entrances"])
    given.off_models(lm_json["landmarks"])
    given.openings = openings
    return pas, given


def write(
    ctx: Context,
    rep: StageReport,
    out,
    dem,
    prep,
    area_scene,
    wb,
    ways: pd.DataFrame,
    pois: pd.DataFrame,
    lines: pd.DataFrame,
    profiles,
    lm_json,
    gates_doc: dict,
    pas: list,
    doors: HouseDoors,
) -> bytes:
    """Writes the global files into `out`; returns the gzipped search index (its size counts)."""
    momc = meta.scene_frame(layer(ctx, "momc"))
    ku = meta.scene_frame(layer(ctx, "ku"))
    zsj = meta.scene_frame(layer(ctx, "zsj"))
    momc = momc[momc["in_area"].astype(bool)]
    ku = ku[ku["in_area"].astype(bool)]
    zc = pd.read_csv(ctx.paths.build("09_population") / "zsj_check.csv", dtype={"zsj": str})
    mc = pd.read_csv(ctx.paths.build("09_population") / "momc_check.csv", dtype={"momc": str})
    dist = meta.districts(
        area_scene,
        momc,
        ku,
        zsj,
        dict(zip(zc["zsj"], zc["census"], strict=True)),
        dict(zip(mc["momc"], mc["census"], strict=True)),
        [p for p in wb if p.area >= 5000],
    )
    rep.outputs["districts.json"] = write_json(dist, out / "districts.json")
    codes = pd.read_csv(ctx.paths.build("03_buildings") / "codes.csv", dtype={"kod": str})
    codes["kod"] = pd.to_numeric(codes["kod"], errors="coerce")
    codes = codes[codes["kod"].notna()]
    rep.outputs["codes.json"] = write_json(meta.codes_json(codes), out / "codes.json")
    search = meta.search_index(dist, ways, pois)
    rep.outputs["search.json.gz"] = write_bytes(out / "search.json.gz", search)
    rep.outputs["landmarks.json"] = write_json(lm_json, out / "landmarks.json")
    # tunnel portals (pack/portals.py), for the visual check (web/tests/visual/hotspots.mjs --set portals)
    pj = [
        {
            "x": round(p.x, 1),
            "z": round(p.z, 1),
            "dx": round(p.dx, 3),
            "dz": round(p.dz, 3),
            "half": round(p.half, 1),
            "kind": p.kind,
            "cover": p.cover,
            # track height at the mouth and the crown of the opening (m Bpv): the web ground shader
            # drops the terrain inside the tube up to the crown (web render/tiles/portal-mask.ts)
            "y": round(float(p.track), 2) if np.isfinite(p.track) else None,
            "crown": round(float(p.crown), 2) if np.isfinite(p.track) else None,
            # the headwall's top and the level terrace behind it (pack/portals.py Portal.top)
            "top": round(float(p.top), 2) if np.isfinite(p.track) else None,
            # the median ground behind the headwall (DEM; for an underpass the street over the tube)
            "level": round(float(p.level), 2) if np.isfinite(p.level) else None,
        }
        for p in (profiles.portals or [])
    ]
    rep.outputs["portals.json"] = write_json({"version": 1, "portals": pj}, out / "portals.json")
    rep.outputs["passages.json"] = write_json({"version": 1, "passages": pas}, out / "passages.json")

    rep.outputs["wallGates.json"] = write_json(gates_doc, out / "wallGates.json")
    # the panels the facades do not draw themselves (pack/house_doors.py)
    rows, fates = doors.rows(lambda xz: sample_dem(dem, xz[:, 0], xz[:, 1]))
    rep.counts["entrances"] |= {"entrances": len(rows), "doors": fates}
    ent_doc = {"version": 1, "fields": ["x", "z", "y", "a", "w", "k"], "entrances": rows}
    rep.outputs["entrances.json"] = write_json(ent_doc, out / "entrances.json")
    return search
