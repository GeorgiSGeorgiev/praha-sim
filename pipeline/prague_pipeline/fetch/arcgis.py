"""ArcGIS REST feature-service queries as cacheable downloads (used with fetch.common.ensure).

`query_url()` builds a GeoJSON query URL (WGS84 output) for an EPSG:5514 envelope; `paged_transport`
downloads all pages of it (servers cap one response at maxRecordCount) into one FeatureCollection file.
"""

from __future__ import annotations

import json
import time
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from .common import NotFound

PAGE = 2000


def query_url(
    layer_url: str, bbox_5514: tuple[float, float, float, float], out_fields: list[str], where: str = "1=1"
) -> str:
    e0, n0, e1, n1 = (round(v, -1) for v in bbox_5514)  # 10 m grid keeps the URL (cache key) stable
    params = {
        "where": where,
        "geometry": f"{e0:.0f},{n0:.0f},{e1:.0f},{n1:.0f}",
        "geometryType": "esriGeometryEnvelope",
        "inSR": "5514",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": ",".join(out_fields),
        # WGS84: the IPR layers are stored in Web Mercator; asking for 5514 makes ArcGIS apply its own
        # S-JTSK datum shift (~11 m off), so the pipeline converts them itself (crs.py)
        "outSR": "4326",
        "orderByFields": "objectid",
        "f": "geojson",
    }
    return f"{layer_url}/query?{urlencode(params)}"


def _get_json(url: str, params: dict) -> dict:
    import requests

    last: Exception | None = None
    for wait in (5, 15, 30, 0):
        try:
            r = requests.get(url, params=params, timeout=(30, 300))
            if r.status_code in (404, 410):
                raise NotFound(f"{r.status_code} {url}")
            r.raise_for_status()
            data = r.json()
            if "error" in data:
                raise RuntimeError(f"ArcGIS error: {data['error']}")
            return data
        except NotFound:
            raise
        except Exception as e:
            last = e
            if wait:
                time.sleep(wait)
    raise RuntimeError(f"ArcGIS query failed: {url}: {last}")


def paged_transport(url: str, dest: Path) -> None:
    """Download every page of a GeoJSON query URL into one FeatureCollection at `dest`."""
    parts = urlsplit(url)
    base = urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))
    params = dict(parse_qsl(parts.query))
    count = _get_json(base, {**params, "returnCountOnly": "true", "f": "json"})["count"]
    features: list[dict] = []
    for offset in range(0, count, PAGE):
        page = _get_json(base, {**params, "resultOffset": offset, "resultRecordCount": PAGE})
        features.extend(page.get("features", []))
    if len(features) != count:
        raise RuntimeError(f"ArcGIS paging returned {len(features)} of {count} features: {url}")
    crs = {"type": "name", "properties": {"name": "EPSG:4326"}}  # outSR=4326 (see query_url)
    dest.write_text(
        json.dumps({"type": "FeatureCollection", "crs": crs, "features": features}), encoding="utf-8"
    )
