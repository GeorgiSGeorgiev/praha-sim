"""`pp zoo --report FILE`: the table of the enclosures as HTML rows for the report page: name, where it is,
area, part, animals, barriers with heights, water, shelter, source, and what is confirmed or estimated."""

from __future__ import annotations

import json
from collections import Counter
from html import escape
from pathlib import Path

from ..context import Context
from ..era.build import load_curated
from .enclosures import resolve, waters
from .osm_zoo import read

HEAD = (
    "Exhibit", "Jump to (x, z)", "Part", "Area m²", "Animals (males.females.young)", "Barrier to visitors",
    "Barrier elsewhere", "Water", "Shelter", "Status", "Estimated", "Source",
)  # fmt: skip
STATUS = {"high": "confirmed", "medium": "partly confirmed", "low": "estimated"}


def _side(rows: list[dict]) -> str:
    return " + ".join(
        f"{b['type']} {b['height_m']:g} m" if b.get("height_m") else str(b["type"]) for b in rows or []
    )


def write(ctx: Context, out: Path) -> int:
    outline, things = read(ctx)
    doc = json.loads((ctx.paths.build("15_content") / "out" / "zoo.json").read_text(encoding="utf-8"))
    built = {e["id"]: e for e in doc["enclosures"]}
    species = {s["id"]: s for s in load_curated("zoo_species")}
    count: Counter[str] = Counter()
    ponds = waters(things)
    rows = []
    for e in resolve(things, outline):
        r = e.rec
        p = e.ring.representative_point()
        who = "; ".join(
            f"{species[a['species']]['name']['cs']} / {species[a['species']]['name']['en']} "
            f"(<i>{escape(species[a['species']]['latin'])}</i>) {'.'.join(map(str, a['count']))}"
            for a in r["animals"]
        )
        has = r.get("has") or {}
        made = built[e.id]
        wet = ["pool"] * bool(made["pools"]) + ["water moat"] * any(h[1] for h in made["holes"])
        wet += ["pond"] * any(p.intersection(e.ring).area > 4 for p in ponds)
        house = ["house"] * bool(made["doors"]) + ["shelter"] * any(
            "shelter" in str(q[0]) for q in made["props"]
        )
        count[STATUS[r["confidence"]]] += 1
        src = r["sources"][0]
        cells = (
            f"<b>{escape(r['name']['en'])}</b><br>{escape(r['name']['cs'])}",
            f"{p.x:.0f}, {p.y:.0f}",
            escape(str(r["part"])),
            f"{e.ring.area:.0f}",
            who or "none: " + ("building site" if has.get("site") else "closed for rebuilding"),
            escape(_side(r.get("front"))),
            escape(_side(r.get("back"))),
            ", ".join(wet),
            ", ".join(house),
            f'<span class="s-{r["confidence"]}">{STATUS[r["confidence"]]}</span>',
            escape(", ".join(r.get("estimate") or [])),
            f'<a href="{escape(src["url"])}">{escape(src["title"])}</a>',
        )
        rows.append("<tr>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>")
    head = "<tr>" + "".join(f"<th>{h}</th>" for h in HEAD) + "</tr>"
    out.write_text(
        f"<table><thead>{head}</thead><tbody>\n" + "\n".join(rows) + "\n</tbody></table>\n", encoding="utf-8"
    )
    print(f"[pp] zoo report: {len(rows)} enclosures, {dict(count)}, {len(species)} species")
    return 0
