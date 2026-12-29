"""A working sheet of a piece of the zoo (`pp zoo --sheet`): the IPR Praha orthophoto (10 cm, June 2024) under
the mapped fences, paths, buildings and animals and the enclosures of the table, with a grid in scene metres.
For checking outlines by eye; nothing of the photo goes into the game."""

from __future__ import annotations

import base64
import html
from pathlib import Path

import numpy as np

from ..context import Context
from ..fetch.sources import IPR_ORTHO_SERVICE
from ..pack.frame import krovak_to_scene, scene_to_krovak
from .enclosures import resolve
from .faces import faces
from .osm_zoo import Thing, read

PX_M = 0.1
MAX_PX = 4000


def photo(box: tuple[float, float, float, float], folder: Path) -> tuple[bytes, tuple[float, ...]]:
    """(JPEG, SVG matrix that puts its pixels into scene metres) covering the box."""
    import requests

    x0, z0, x1, z1 = box
    e, n = scene_to_krovak(np.array([x0, x1, x1, x0]), np.array([z0, z0, z1, z1]))
    w, s, ee, nn = e.min(), n.min(), e.max(), n.max()
    px = max(PX_M, (ee - w) / MAX_PX, (nn - s) / MAX_PX)
    size = (int((ee - w) / px), int((nn - s) / px))
    name = folder / f"ortho_{w:.0f}_{s:.0f}_{ee:.0f}_{nn:.0f}.jpg"
    if not name.exists():
        q = {
            "bbox": f"{w},{s},{ee},{nn}",
            "bboxSR": 5514,
            "imageSR": 5514,
            "size": f"{size[0]},{size[1]}",
            "format": "jpg",
            "compressionQuality": 85,
            "f": "image",
        }
        r = requests.get(IPR_ORTHO_SERVICE, params=q, timeout=120)
        r.raise_for_status()
        name.write_bytes(r.content)
    # the photo's corners in the scene give its (nearly exact) affine frame
    cx, cz = krovak_to_scene(np.array([w, ee, w]), np.array([nn, nn, s]))
    a, b = (cx[1] - cx[0]) / size[0], (cz[1] - cz[0]) / size[0]
    c, d = (cx[2] - cx[0]) / size[1], (cz[2] - cz[0]) / size[1]
    return name.read_bytes(), (a, b, c, d, cx[0], cz[0], *size)


def _path(g) -> str:
    out = []
    for part in getattr(g, "geoms", [g]):
        rings = [part.exterior, *part.interiors] if part.geom_type == "Polygon" else [part]
        for r in rings:
            pts = [f"{x:.2f},{z:.2f}" for x, z in r.coords]
            out.append("M" + "L".join(pts))
    return "".join(out)


def _style(t: Thing) -> str | None:
    g = t.tags
    if g.get("barrier") in ("fence", "wall", "retaining_wall"):
        return {"fence": "#f33", "wall": "#f0f", "retaining_wall": "#fa0"}[g["barrier"]]
    if "building" in g:
        return "#0ff"
    if "highway" in g:
        return "#fff" if g.get("highway") != "steps" else "#ff0"
    if g.get("natural") == "water" or "waterway" in g:
        return "#48f"
    if g.get("natural") == "cliff":
        return "#000"
    return None


def write(
    ctx: Context,
    box: tuple[float, ...],
    out: Path,
    table: bool = False,
    width: int = 1600,
    bare: bool = False,
) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    outline, things = read(ctx)
    enclosures = (
        [(e.id, e.ring, "#f55" if e.problems else "#5f5") for e in resolve(things, outline)] if table else []
    )
    x0, z0, x1, z1 = box
    k = width / (x1 - x0)
    px = 1.0 / k  # one screen pixel in metres
    jpg, (a, b, c, d, e, f, w, h) = photo(box, out.parent)
    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{(z1 - z0) * k:.0f}" '
        f'viewBox="{x0} {z0} {x1 - x0} {z1 - z0}" font-family="Arial" fill="none">',
        f'<image href="data:image/jpeg;base64,{base64.b64encode(jpg).decode()}" width="{w}" height="{h}" '
        f'transform="matrix({a} {b} {c} {d} {e} {f})"/>',
    ]

    def label(x, z, text, colour="#ff0", size=11):
        if x0 < x < x1 and z0 < z < z1:
            svg.append(
                f'<text x="{x:.1f}" y="{z:.1f}" font-size="{size * px:.2f}" fill="{colour}" stroke="#000" '
                f'stroke-width="{2.5 * px:.2f}" paint-order="stroke" '
                f'text-anchor="middle">{html.escape(text)}</text>'
            )

    if not bare:
        step = 10 if x1 - x0 <= 220 else 20
        for v in range(int(x0 // step + 1) * step, int(x1) + 1, step):
            svg.append(f'<path d="M{v},{z0}V{z1}" stroke="#fff" stroke-opacity=".35" stroke-width="{px}"/>')
            label(v, z0 + 10 * px, str(v), "#fff", 10)
        for v in range(int(z0 // step + 1) * step, int(z1) + 1, step):
            svg.append(f'<path d="M{x0},{v}H{x1}" stroke="#fff" stroke-opacity=".35" stroke-width="{px}"/>')
            label(x0 + 16 * px, v, str(v), "#fff", 10)
        for t in things.values():
            colour = _style(t)
            if colour and t.geom.geom_type != "Point":
                dash = ' stroke-dasharray="1 1"' if "highway" in t.tags else ""
                svg.append(f'<path d="{_path(t.geom)}" stroke="{colour}" stroke-width="{1.6 * px}"{dash}/>')
        if not enclosures:
            for i, p in enumerate(faces(things)):
                q = p.representative_point()
                label(q.x, q.y, f"F{i} {p.area:.0f}", "#8f8", 11)
        for t in things.values():
            q = t.geom.representative_point()
            if t.tags.get("attraction") or t.tags.get("species"):
                label(q.x, q.y, t.name or t.tags["attraction"], "#ff0", 12)
            elif t.tags.get("barrier", "").endswith(("gate", "turnstile")):
                label(q.x, q.y, "o", "#f8f", 12)
            elif "building" in t.tags and t.name:
                label(q.x, q.y, t.name, "#0ff", 11)
    for name, poly, colour in enclosures:
        svg.append(
            f'<path d="{_path(poly)}" stroke="{colour}" stroke-width="{2.4 * px}" '
            f'fill="{colour}" fill-opacity=".14"/>'
        )
        q = poly.representative_point()
        label(q.x, q.y, name, "#fff", 12)
    svg.append("</svg>")
    out.write_text(
        f'<!doctype html><meta charset="utf-8"><style>body{{margin:0;background:#222}}</style>{"".join(svg)}',
        encoding="utf-8",
        newline="\n",
    )
