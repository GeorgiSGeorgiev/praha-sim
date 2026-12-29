"""What the garden sources hold (`pp gardens --probe`)."""

from __future__ import annotations

from ..boundaries import area_bbox
from ..context import Context
from ..fetch import dtm
from . import sources


def probe(ctx: Context) -> None:
    files = sources.fetch(ctx)
    print(f"DTM {len(files)} districts, {sum(p.stat().st_size for p in files) / 1e6:.0f} MB", flush=True)
    for name, kinds in (("lines", dtm.LINES), ("areas", dtm.AREAS)):
        d = sources.read_dtm(files, name)
        for k, g in d.groupby("kind"):
            size = g.geometry.length.sum() / 1000 if name == "lines" else g.geometry.area.sum() / 1e4
            sub = g["sub"].value_counts().head(6).to_dict()
            print(f"  {k} {kinds[k]}: {len(g)}, {size:.0f} {'km' if name == 'lines' else 'ha'}, sub {sub}")
    p = sources.read_plots(ctx, area_bbox(ctx))
    print(f"plots {len(p)}, without a shape {int(p.geometry.is_empty.sum())}")
    for k, g in p.groupby("land"):
        use = g["use"].value_counts().head(5).to_dict()
        print(f"  land {k}: {len(g)}, {g.geometry.area.sum() / 1e4:.0f} ha, use {use}")
