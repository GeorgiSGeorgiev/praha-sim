"""The geometry audit of the landmarks: what a person would see as broken, found by measuring.

Run on every pack (report `landmark_audit`, checked by tests/test_data_landmarks.py) and by
`pp.py landmarks`. It looks at each landmark as it will be drawn, the mapped roofs after their cuts
(cut.py) together with the model's parts:

- hole:     roof of the mapped building that nothing covers any more
- remnant:  pieces of the building's own tower or dome still standing round a model tower
- doubled:  two model towers in one place, or two fronts on one stretch of wall
- tops:     a tower that is not finished: windows or cornices above its walls, a gap between two stages, or
            a record so much lower than the measured tower that its part was left out (St Catherine and
            St Wenceslas in Smíchov, user 2026-12-23: "the top of the church is broken")
"""

from __future__ import annotations

import numpy as np
import shapely

from .cut import SLIT_M, Around, Piece, flat, height, plan, plane
from .fronts import shared

HOLE_M2 = 0.6
REMNANT_M2 = 3.0  # smaller pieces are hidden by the mouldings
OVERLAP_M = 1.0
SHARE = 0.4  # of the smaller plan (a choir may reach into its rotunda)
TOP_GAP_M = 0.3
PEDIMENT_M = 2.0
SAME_TOP = 0.25  # towers in one place are doubled when their tops differ by less than this share


def _towers(lm: dict) -> list[tuple[str, shapely.Polygon, float, float, bool]]:
    """(name, plan, bottom, top, a hall or a part standing on another) of the solid parts of a landmark."""
    from .placement import PLAN_SIDES, RECT_TYPES, _rect, part_top

    out = []
    for p in lm["parts"]:
        if p.get("w") is None or p["type"] in ("portico", "statue", "parapet"):
            continue
        q = (
            _rect(p)
            if p["type"] in RECT_TYPES
            else plan(p["x"], p["z"], p["w"] / 2, p["d"] / 2, p["az"], PLAN_SIDES.get(p.get("plan"), 4))
        )
        free = "bottom" in p or p["type"] in RECT_TYPES
        out.append((p.get("name") or p["type"], q, p["y0"], lm["ground"] + part_top(p), free))
    return out


def _tops(lm: dict) -> list[list]:
    """Unfinished tower tops. The walls end at the last stage (`stages` rows: sides, width, from, to), or at
    the body's top; a last stage without a tier of its own is the roof (web generators/tower.ts). A tier above
    the walls hangs in the air; a pediment may rise from their top."""
    out = []
    for p in lm["parts"]:
        if p["type"] != "tower" or p.get("roof") == "cross":
            continue
        st = p.get("stages") or []
        tiers = p.get("tiers") or []
        walls = p.get("bodyTop")
        if st:
            _, _, a, b = st[-1]
            walls = b if any(a <= (t["from"] + t["to"]) / 2 < b for t in tiers) else a
        if walls is None:
            continue
        name = p.get("name") or "tower"
        if p.get("roof") == "gabled-spire":  # its gables carry on the walls
            walls += (p.get("extra") or {}).get("gable_h_m", 0.7 * p["w"])
        for t in tiers:
            pediment = t["from"] <= walls + TOP_GAP_M and t["to"] <= walls + PEDIMENT_M
            if t["to"] > walls + TOP_GAP_M and not pediment:
                out.append([lm["id"], name, "tier above the walls", round(t["to"] - walls, 1)])
        for a, b in zip(st, st[1:], strict=False):
            if b[2] > a[3] + TOP_GAP_M:
                out.append([lm["id"], name, "gap between stages", round(b[2] - a[3], 1)])
        if p.get("roofTop") is not None and p["roofTop"] < walls - TOP_GAP_M:
            out.append([lm["id"], name, "roof inside the walls", round(walls - p["roofTop"], 1)])
    return out


def _pieces(lm: dict, rows: list[int], faces, start) -> list[Piece]:
    """The mapped roofs a landmark is drawn with."""
    out = []
    for p in lm["parts"]:
        for a in [p, *(p.get("areas") or [])]:
            tris = [np.asarray(t, dtype=float).reshape(3, 3)[:, [0, 2, 1]] for t in a.get("roofTris") or []]
            at = 0
            for n in a.get("faceTris") or []:
                one = tris[at : at + n]
                at += n
                big = max(one, key=lambda c: shapely.area(shapely.Polygon(c[:, :2])))
                out.append((shapely.union_all([shapely.Polygon(c[:, :2]) for c in one]), plane(big)))
    for i in rows:
        for f in faces[start[i] : start[i + 1]]:
            out.append(
                (flat(f), plane(shapely.get_coordinates(shapely.get_exterior_ring(f), include_z=True)))
            )
    return [(q, k) for q, k in out if shapely.area(q) > 1e-4]


def _remnants(lm: dict, pieces: list[Piece], towers: list) -> list[list]:
    out = []
    for name, q, _y0, top, free in towers:
        if free or not pieces:
            continue
        around = Around(pieces, q)
        bad = [(g, h) for g, k in pieces if around.stands_out(g, h := height(g, k) - 0.2, top)]
        total = sum(shapely.area(g) for g, _ in bad)
        if total > REMNANT_M2:
            c = shapely.get_coordinates(shapely.centroid(shapely.union_all([g for g, _ in bad])))[0]
            y = max(h for _, h in bad)
            out.append(
                [
                    lm["id"],
                    name,
                    round(total, 1),
                    *np.round(c).astype(int).tolist(),
                    round(y - lm["ground"], 1),
                ]
            )
    return out


def _doubled_fronts(lm: dict) -> list[list]:
    out = []
    f = [p for p in lm["parts"] if p["type"] == "facade" and "nx" in p]
    for i, a in enumerate(f):
        for b in f[i + 1 :]:
            if a["nx"] * b["nx"] + a["nz"] * b["nz"] < 0.98:
                continue
            along, up = shared(a, b)
            if along > OVERLAP_M and up > OVERLAP_M:
                names = f"{a.get('name')} / {b.get('name')}"
                out.append([lm["id"], names, round(along, 1), round(up, 1), round(a["x0"]), round(a["z0"])])
    return out


def audit(doc: dict, ids: np.ndarray, before: tuple, after: tuple) -> dict[str, list[list]]:
    """What is broken in each landmark: `before` and `after` are (faces, face_start) of the mapped roofs
    as measured and as packed."""
    row = {int(b): k for k, b in enumerate(ids)}
    own: dict[str, list[int]] = {}
    clips = {row[int(i)]: v for i, v in doc["clips"].items() if int(i) in row}
    holes, remnants, doubled = [], [], []
    tops = [[*k[:2], "part left out, lower than measured", *k[2:]] for k in doc.get("keptIpr") or []]
    for lm in doc["landmarks"]:
        towers = _towers(lm)
        tops += _tops(lm)
        body = [row[i] for p in lm["parts"] if p["type"] == "body" for i in p.get("ids", []) if i in row]
        centres = {(round(p["x"], 2), round(p["z"], 2)) for p in lm["parts"] if p.get("w") is not None}
        clipped = [i for i, v in clips.items() if any((c[0], c[1]) in centres for c in v) and i not in body]
        own[lm["id"]] = body + clipped
        pieces = _pieces(lm, clipped, *after)
        # a building drawn over its outline by a generator of its own (the Dancing House, whose glass
        # tower stands on legs over the pavement) has no measured roof; the see-through test looks at it
        if own[lm["id"]] and pieces and not any(p.get("outline") for p in lm["parts"]):
            f, s = before
            was = shapely.union_all(
                [shapely.buffer(flat(g), 0) for i in own[lm["id"]] for g in f[s[i] : s[i + 1]]]
            )
            now = shapely.union_all([shapely.buffer(g, SLIT_M) for g, _ in pieces] + [t[1] for t in towers])
            for g in shapely.get_parts(shapely.buffer(shapely.difference(was, now), -SLIT_M / 2)):
                if shapely.area(g) > HOLE_M2:
                    c = shapely.get_coordinates(shapely.centroid(g))[0]
                    holes.append(
                        [lm["id"], round(float(shapely.area(g)), 1), *np.round(c).astype(int).tolist()]
                    )
        remnants += _remnants(lm, pieces, towers)
        for i, a in enumerate(towers):
            for b in towers[i + 1 :]:
                share = shapely.area(shapely.intersection(a[1], b[1])) / min(
                    shapely.area(a[1]), shapely.area(b[1])
                )
                if (
                    not (a[4] or b[4])
                    and share > SHARE
                    and abs(a[3] - b[3]) < SAME_TOP * (max(a[3], b[3]) - a[2])
                ):
                    doubled.append([lm["id"], f"{a[0]} / {b[0]}", round(float(share), 2)])
        doubled += _doubled_fronts(lm)
    return {"holes": holes, "remnants": remnants, "doubled": doubled, "tops": tops}
