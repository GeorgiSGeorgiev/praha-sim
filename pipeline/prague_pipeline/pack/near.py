"""The small things of the streets by square, for the first picture (M9 ring 1): with the whole city's
benches, lamps and doors in one file each, the first visit grew with every ring. The web loads the squares
round the camera first and the whole files once the city can be used (render/props/near-first.ts). The
simulation needs of all that only where one can sit: `seats.json`.
"""

from __future__ import annotations

import json
from pathlib import Path

from .squares import SQUARE_M

LISTS = {"furniture": ("benches", "bins", "lamps", "play"), "entrances": ("entrances",)}
"""Files cut, and their lists; every row begins with x, z in metres."""


def square(x: float, z: float) -> int:
    """As squares.square_of, for metres."""
    return int((x // SQUARE_M + 512) * 1024 + z // SQUARE_M + 512)


def build(files: dict[str, dict]) -> dict[int, dict]:
    out: dict[int, dict] = {}
    for name, doc in files.items():
        for key in LISTS[name]:
            for row in doc.get(key, []):
                part = out.setdefault(square(row[0], row[1]), {})
                part.setdefault(name, {k: [] for k in LISTS[name]})[key].append(row)
    return out


def _write(path: Path, doc: dict) -> int:
    text = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
    path.write_text(text, encoding="utf-8", newline="\n")
    return len(text)


def publish(web: Path, idx: dict) -> None:
    """Writes near/ and seats.json beside the published files, and lists them in index.json (`idx`)."""
    names = [n for n in LISTS if n in idx["globals"]]
    files = {n: json.loads((web / idx["globals"][n]).read_text(encoding="utf-8")) for n in names}
    if "furniture" in files:
        f = files["furniture"]
        _write(web / "seats.json", {"benches": f["benches"], "picnics": f.get("picnics", [])})
        idx["globals"]["seats"] = "seats.json"
    (web / "near").mkdir(exist_ok=True)
    parts = build(files)
    for q, doc in parts.items():
        _write(web / "near" / f"{q}.json", doc)
    idx["near"] = {"size": SQUARE_M, "path": "near/{q}.json", "squares": sorted(parts)}
