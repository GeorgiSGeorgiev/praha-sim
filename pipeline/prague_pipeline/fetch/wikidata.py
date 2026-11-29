"""Wikidata (CC0) items with coordinates in an area box: inception, architectural style, types, heritage.

One cacheable download per area box. `query_url()` encodes the WGS84 box. `sparql_transport()` runs
the SPARQL query on the free public endpoint (query.wikidata.org) once per sub-box, because the
endpoint stops queries after 60 s, and writes one JSON file. Requests carry a generic client name
and no personal data.
"""

from __future__ import annotations

import json
import math
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .common import NotFound

ENDPOINT = "https://query.wikidata.org/sparql"
VERSION = 1  # bump when QUERY changes, so the cached file is fetched again
CELL_DEG = 0.02
USER_AGENT = "praha-sim-pipeline/0.1 (non-commercial open-data build)"
PAUSE_S = 1.0

QUERY = """
SELECT ?item (SAMPLE(?c) AS ?coord) (SAMPLE(?lab) AS ?label)
  (GROUP_CONCAT(DISTINCT CONCAT(STR(?t), "/", STR(?p)); separator="|") AS ?inception)
  (GROUP_CONCAT(DISTINCT STRAFTER(STR(?style), "entity/"); separator="|") AS ?styles)
  (GROUP_CONCAT(DISTINCT STRAFTER(STR(?inst), "entity/"); separator="|") AS ?types)
  (GROUP_CONCAT(DISTINCT STRAFTER(STR(?her), "entity/"); separator="|") AS ?heritage)
  (GROUP_CONCAT(DISTINCT STRAFTER(STR(?arch), "entity/"); separator="|") AS ?architects)
  (SAMPLE(?uskp0) AS ?uskp) (SAMPLE(?mon0) AS ?monument)
WHERE {
  SERVICE wikibase:box {
    ?item wdt:P625 ?c .
    bd:serviceParam wikibase:cornerSouthWest "Point(%(w)s %(s)s)"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point(%(e)s %(n)s)"^^geo:wktLiteral .
  }
  FILTER EXISTS { ?item (wdt:P571|wdt:P149|wdt:P762|wdt:P4075|wdt:P1435) [] }
  OPTIONAL { ?item p:P571/psv:P571 [ wikibase:timeValue ?t ; wikibase:timePrecision ?p ] }
  OPTIONAL { ?item wdt:P149 ?style }
  OPTIONAL { ?item wdt:P31 ?inst }
  OPTIONAL { ?item wdt:P1435 ?her }
  OPTIONAL { ?item wdt:P84 ?arch }
  OPTIONAL { ?item wdt:P762 ?uskp0 }
  OPTIONAL { ?item wdt:P4075 ?mon0 }
  OPTIONAL { ?item rdfs:label ?lab FILTER(LANG(?lab) = "cs") }
}
GROUP BY ?item
"""


def query_url(box_wgs84: tuple[float, float, float, float]) -> str:
    w, s, e, n = box_wgs84
    return f"{ENDPOINT}?praha_box={w:.4f},{s:.4f},{e:.4f},{n:.4f}&v={VERSION}"


def sub_boxes(box: tuple[float, float, float, float], cell: float = CELL_DEG) -> list[tuple[float, ...]]:
    w, s, e, n = box
    nx = max(1, math.ceil((e - w) / cell - 1e-9))
    ny = max(1, math.ceil((n - s) / cell - 1e-9))
    dx, dy = (e - w) / nx, (n - s) / ny
    return [
        (w + i * dx, s + j * dy, w + (i + 1) * dx, s + (j + 1) * dy) for j in range(ny) for i in range(nx)
    ]


def _split(v: str | None) -> list[str]:
    return [x for x in (v or "").split("|") if x]


def parse_bindings(rows: list[dict]) -> list[dict]:
    """SPARQL JSON bindings -> plain item dicts (inception as [iso, precision] pairs)."""
    out = []
    for r in rows:
        val = {k: v.get("value") for k, v in r.items()}
        coord = val.get("coord") or ""
        if not coord.startswith("Point("):
            continue
        lon, lat = (float(x) for x in coord[6:-1].split())
        inception = []
        for part in _split(val.get("inception")):
            iso, _, prec = part.rpartition("/")
            if iso and prec.isdigit():
                inception.append([iso, int(prec)])
        out.append(
            {
                "qid": val["item"].rsplit("/", 1)[-1],
                "lon": lon,
                "lat": lat,
                "label": val.get("label"),
                "inception": sorted(inception),
                "styles": sorted(_split(val.get("styles"))),
                "types": sorted(_split(val.get("types"))),
                "heritage": sorted(_split(val.get("heritage"))),
                "architects": sorted(_split(val.get("architects"))),
                "uskp": val.get("uskp"),
                "monument": val.get("monument"),
            }
        )
    return out


def _run(query: str) -> list[dict]:
    import requests

    last: Exception | None = None
    for wait in (10, 30, 60, 120, 0):
        try:
            r = requests.post(
                ENDPOINT,
                data={"query": query, "format": "json"},
                headers={"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"},
                timeout=(30, 120),
            )
            if r.status_code == 429:
                time.sleep(float(r.headers.get("Retry-After", wait or 60)))
                continue
            r.raise_for_status()
            return r.json()["results"]["bindings"]
        except Exception as e:  # timeouts and server errors: retry with growing waits
            last = e
            if wait:
                time.sleep(wait)
    raise RuntimeError(f"Wikidata query failed: {last}")


def sparql_transport(url: str, dest: Path) -> None:
    qs = parse_qs(urlsplit(url).query)
    if "praha_box" not in qs:
        raise NotFound(f"not a Wikidata box query: {url}")
    box = tuple(float(v) for v in qs["praha_box"][0].split(","))
    items: dict[str, dict] = {}
    for w, s, e, n in sub_boxes(box):  # type: ignore[arg-type]
        q = QUERY % {"w": f"{w:.5f}", "s": f"{s:.5f}", "e": f"{e:.5f}", "n": f"{n:.5f}"}
        for it in parse_bindings(_run(q)):
            items.setdefault(it["qid"], it)
        time.sleep(PAUSE_S)
    data = {
        "version": VERSION,
        "box": box,
        "licence": "CC0 (Wikidata)",
        "items": sorted(items.values(), key=_key),
    }
    dest.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")


def _key(it: dict) -> int:
    return int(it["qid"][1:])


def load_items(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["items"]
