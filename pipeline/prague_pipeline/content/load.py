"""Curated content records for the game (M3), in a fixed order: file type, then id.

`CONTENT` files become `content.json` records. `CHECK_ONLY` files are coordinate-checked too but
not shipped as content (landmark models ship in landmarks.json). A landmark facts record and the
notable-building record with the same id merge into one record (the facts win, the notable record
fills gaps such as its summary).
"""

from __future__ import annotations

from ..era.build import load_curated

# file stem -> record type in content.json
CONTENT = {
    "notable_buildings": "notable",
    "landmarks": "landmark",
    "curiosities": "curiosity",
    "street_art": "street_art",
    "places": "place",
    "companies": "company",
    "office_centres": "office_centre",
}
CHECK_ONLY = ("landmark_models", "constructions")


def load_records() -> list[tuple[str, dict]]:
    """(file stem, record) for every located record of the content and check-only files."""
    out: list[tuple[str, dict]] = []
    for stem in (*CONTENT, *CHECK_ONLY):
        recs = [r for r in load_curated(stem) if isinstance(r.get("location"), dict)]
        out += [(stem, r) for r in sorted(recs, key=lambda r: str(r.get("id")))]
    return out


def merged(records: list[tuple[str, dict]]) -> list[tuple[str, dict]]:
    """Content records only, with landmark facts merged over the notable record of the same id."""
    notable = {r["id"]: r for s, r in records if s == "notable_buildings"}
    landmark_ids = {r["id"] for s, r in records if s == "landmarks"}
    out: list[tuple[str, dict]] = []
    for stem, rec in records:
        if stem not in CONTENT or (stem == "notable_buildings" and rec["id"] in landmark_ids):
            continue
        if stem == "landmarks" and rec["id"] in notable:
            base = notable[rec["id"]]
            rec = {**base, **{k: v for k, v in rec.items() if v not in (None, "", [])}}
            rec["sources"] = _union_sources(rec.get("sources", []), base.get("sources", []))
        out.append((CONTENT[stem], rec))
    seen: dict[str, str] = {}
    for rtype, rec in out:  # one id per place across all content files (the web looks records up by id)
        if rec["id"] in seen:
            raise ValueError(f"content id '{rec['id']}' is used by both {seen[rec['id']]} and {rtype}")
        seen[rec["id"]] = rtype
    return out


def _union_sources(a: list, b: list) -> list:
    seen, out = set(), []
    for s in [*a, *b]:
        url = s.get("url") if isinstance(s, dict) else None
        if url and url not in seen:
            seen.add(url)
            out.append(s)
    return out
