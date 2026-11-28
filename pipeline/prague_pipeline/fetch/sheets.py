"""SM5 map-sheet index (1:5000 sheets, 2.5 × 2 km in EPSG:5514) shared by IPR 3D and ČÚZK DMR 4G.

`pp fetch-index` regenerates sm5_sheets.json from two public GET endpoints:
- the IPR sheet grid (sheet names and polygons), and
- the ArcGIS Online search for IPR's "Budovy 3D" Shapefile items, accepted only when owned by
  IPR_ARCGIS_OWNER (so a look-alike public item cannot be picked up).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from .sources import IPR_ARCGIS_OWNER, IPR_SHEET_GRID

INDEX = Path(__file__).with_name("sm5_sheets.json")
_SEARCH = "https://www.arcgis.com/sharing/rest/search"
_ITEM = "https://www.arcgis.com/sharing/rest/content/items/{item}"


@dataclass(frozen=True)
class Sheet:
    name: str  # IPR file name, e.g. "Prah_6-0"
    title: str  # e.g. "Praha 6-0"
    bbox: tuple[float, float, float, float]  # EPSG:5514 (min E, min N, max E, max N)
    ipr3d_item: str | None
    ipr3d_bytes: int | None

    @property
    def dmr_code(self) -> str:
        """ČÚZK DMR 4G tile code: the name without separators, upper case (Prah_6-0 -> PRAH60)."""
        return self.name.replace("_", "").replace("-", "").upper()


def load_index(path: Path = INDEX) -> list[Sheet]:
    rows = json.loads(path.read_text(encoding="utf-8"))
    return [
        Sheet(r["name"], r["title"], tuple(r["bbox"]), r.get("ipr3d_item"), r.get("ipr3d_bytes"))
        for r in rows
    ]


def sheets_for_bbox(bbox: tuple[float, float, float, float], index: list[Sheet] | None = None) -> list[Sheet]:
    e0, n0, e1, n1 = bbox
    out = [
        s
        for s in (index if index is not None else load_index())
        if s.bbox[0] < e1 and s.bbox[2] > e0 and s.bbox[1] < n1 and s.bbox[3] > n0
    ]
    return sorted(out, key=lambda s: s.name)


def build_index() -> list[dict]:  # pragma: no cover - network
    import requests

    r = requests.get(
        IPR_SHEET_GRID,
        params={
            "where": "1=1",
            "outFields": "NML,NML_FILE",
            "returnGeometry": "true",
            "outSR": "5514",
            "f": "json",
            "resultRecordCount": 2000,
        },
        timeout=120,
    )
    r.raise_for_status()
    sheets: dict[str, dict] = {}
    for f in r.json()["features"]:
        a = f["attributes"]
        xs = [p[0] for ring in f["geometry"]["rings"] for p in ring]
        ys = [p[1] for ring in f["geometry"]["rings"] for p in ring]
        name = a["NML_FILE"]
        if not name:  # sheets outside IPR's Prague extent have no file name; the city lies inside
            continue
        sheets[name] = {
            "name": name,
            "title": a["NML"],
            "bbox": [round(min(xs), 3), round(min(ys), 3), round(max(xs), 3), round(max(ys), 3)],
            "ipr3d_item": None,
            "ipr3d_bytes": None,
        }
    start = 1
    while start > 0:
        q = {"q": f'owner:{IPR_ARCGIS_OWNER} AND title:"BD3_"', "num": 100, "start": start, "f": "json"}
        res = requests.get(_SEARCH, params=q, timeout=120).json()
        for it in res["results"]:
            name = it.get("name") or ""
            if (
                it.get("owner") != IPR_ARCGIS_OWNER
                or not name.startswith("BD3_")
                or not name.endswith("_shp.zip")
            ):
                continue
            sheet = name[len("BD3_") : -len("_shp.zip")]
            if sheet in sheets:
                sheets[sheet]["ipr3d_item"] = it["id"]
        start = res.get("nextStart", -1)
    for s in sheets.values():
        if s["ipr3d_item"]:
            meta = requests.get(_ITEM.format(item=s["ipr3d_item"]), params={"f": "json"}, timeout=60).json()
            if meta.get("owner") != IPR_ARCGIS_OWNER:
                raise RuntimeError(f"item {s['ipr3d_item']} is not owned by {IPR_ARCGIS_OWNER}")
            s["ipr3d_bytes"] = meta.get("size") if (meta.get("size") or -1) > 0 else None
    return sorted(sheets.values(), key=lambda s: s["name"])


def write_index(rows: list[dict], path: Path = INDEX) -> None:
    lines = ",\n".join("  " + json.dumps(r, ensure_ascii=False, sort_keys=True) for r in rows)
    path.write_text("[\n" + lines + "\n]\n", encoding="utf-8", newline="\n")
