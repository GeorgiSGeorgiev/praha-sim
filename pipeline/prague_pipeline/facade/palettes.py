"""Wall, trim and roof colours from data/curated/era_palettes*.yaml (era × district, seeded).

The research gives each palette a variation width. `wide` (historic streets) picks per building;
`narrow` (one panel estate, one developer block) picks per wall-joined block, so neighbours share
a colour as they do in reality; `medium` picks per building with a smaller lightness jitter.
All palettes are estimates; a roof seen clearly in the orthophoto takes its real colour (roof_photo.py).
"""

from __future__ import annotations

import zlib

FALLBACK = {"wall": "#D8D0C0", "trim": "#EFEBE2", "roof": "#8E5B47", "ground_floor": "#B9B2A6"}
ROOF_BY_MATERIAL = {"bitumen": "#77777A", "copper": "#5E8B78", "glass": "#8FA3AE", "green": "#6E8B57"}
JITTER = {"wide": 0.07, "medium": 0.04, "narrow": 0.015}


def _hash(*parts: object) -> float:
    return (zlib.crc32(":".join(map(str, parts)).encode()) % 100000) / 100000.0


def _rgb(h: str) -> tuple[int, int, int]:
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


# roof looks (sRGB) and the cumulative share of each (estimates, no source for Prague shares)
ROOF_AGES = [(205, 110, 62), (176, 72, 52), (130, 58, 45), (120, 82, 62), (108, 97, 90)]
ROOF_AGE_EDGES = [0.2, 0.42, 0.58, 0.82, 1.01]


class Palettes:
    def __init__(self, records: list[dict]):
        self.recs = records

    def find(self, code: str, part: str, ku: str, variant: str | None) -> dict | None:
        cands = [r for r in self.recs if r.get("code") == code and r.get("part") == part]
        if not cands:
            return None

        def score(r: dict) -> int:
            s = 0
            if r.get("ku"):
                if ku not in r["ku"]:
                    return -1
                s += 4
            rv = r.get("variant") or next(
                (k for k in ("insulated", "original") if k in r.get("id", "")), None
            )
            if rv:
                if variant and rv == variant:
                    s += 2
                elif rv == "original":
                    s += 0
                else:
                    s -= 1
            return s

        best = max(cands, key=score)
        return best if score(best) >= 0 else None

    def pick(self, code: str, part: str, ku: str, variant: str | None, building: int, block: int) -> tuple:
        """sRGB bytes for one building."""
        r = self.find(code, part, ku, variant)
        if r is None:
            return _rgb(FALLBACK[part])
        var = r.get("variation", "medium")
        key = block if var == "narrow" else building
        cols = r["colors"]
        w = r.get("weights") or [1] * len(cols)
        u = _hash(code, part, key) * sum(w)
        acc = 0.0
        choice = cols[-1]
        for c, wi in zip(cols, w, strict=True):
            acc += wi
            if u < acc:
                choice = c
                break
        j = 1 + (2 * _hash("jitter", part, building) - 1) * JITTER.get(var, 0.04)
        return tuple(int(max(0, min(255, round(v * j)))) for v in _rgb(choice))

    def roof(self, code: str, material: str, ku: str, building: int, block: int) -> tuple:
        if material in ROOF_BY_MATERIAL:
            base = _rgb(ROOF_BY_MATERIAL[material])
            j = 1 + (2 * _hash("roofj", building) - 1) * 0.05
            return tuple(int(max(0, min(255, round(v * j)))) for v in base)
        r, g, b = self.pick(code, "roof", ku, None, building, block)
        # clay and slate roofs weather unevenly (estimate): per building, a mild darkening plus a drift
        # towards one of five looks: freshly re-tiled orange, brick red, dark red-brown, weathered
        # brown, or old grey-brown, so neighbouring roofs differ the way they do from Petřín
        w = 0.82 + 0.18 * _hash("weather", building)
        u = _hash("age", building)
        k = next(i for i, edge in enumerate(ROOF_AGE_EDGES) if u < edge)
        target = ROOF_AGES[k]
        t = 0.3 + 0.4 * _hash("drift", building)
        mix = [(1 - t) * c + t * tc for c, tc in zip((r, g, b), target, strict=True)]
        return tuple(int(max(0, min(255, round(c * w)))) for c in mix)


TILE_SAT = 0.42  # aerial photos give Prague's tile roofs 0.31 on average, 0.41 at most in 97 of 100


def calm_tile(rgb: tuple) -> tuple:
    """A tile roof's palette or record colour, no stronger than the roofs measured on the aerial photo:
    the renderer makes roofs livelier, and a strong red on top of that glowed orange (user 2026-12-23)."""
    hi, lo = max(rgb), min(rgb)
    if hi <= 0 or (hi - lo) / hi <= TILE_SAT:
        return tuple(rgb)
    k = TILE_SAT * hi / (hi - lo)
    return tuple(round(hi - (hi - v) * k) for v in rgb)
