"""The public drawing of the digital technical map (DTM, "základní prostorová situace") per district (MČ):
fences, gates, garden and yard surfaces, pavements, steps, walls, sheds. ČÚZK "Veřejné datové sady" of the
state's DMVS portal, free and without login; monthly.

A district is up to 1.4 GB of XML, most of it about records, not places (it also names the clerks who edited
them). So only shapes, kinds and codes are kept, to the centimetre, in one small file:
that is the cached raw download.
"""

from __future__ import annotations

import datetime as dt
import re
import zipfile
from collections.abc import Iterator
from pathlib import Path

import geopandas as gpd
import numpy as np
import shapely

from .common import NotFound, Remote

API = "https://dmvs.cuzk.gov.cz/api/rest/open-data/datove-sady/stavove/seznam-url"
REGION = "CZ010"  # Prague
FORMAT = 2  # raise it when what is kept changes: the name of the cached file carries it

# kind id -> the DTM's name of the object type. Lines come from the drawing (KR), areas from the derived
# surfaces (OPL).
LINES = {
    1: "plot",  # sub: 1 wood, 2 wire, 3 metal, 4 masonry, 5 hedge, 99 not known
    2: "stavebně upravený vjezd na pozemek",
    3: "zeď",  # sub: 1 free standing, 2 and 3 retaining, 4 town wall
    4: "zábradlí",
    5: "hranice zdi",
}
AREAS = {
    20: "provozní plocha pozemní komunikace",  # sub: surface
    21: "chodník",
    22: "cyklostezka",
    23: "parkoviště, odstavná plocha",
    24: "dopravní ostrůvek",
    25: "dělící pás",
    26: "nájezd",
    27: "tramvajová dráha",
    28: "manipulační plocha",
    29: "přidružená plocha pozemní komunikace",
    30: "stavba pro zpevnění povrchu",
    31: "dvůr, nádvoří",
    32: "zahrada",
    33: "udržovaná plocha zeleně",  # sub: 1 park, 2 lawn and ornamental, 3 trees and shrubs, 4 roadside
    34: "hospodářsky nevyužívaná plocha",
    35: "les",
    36: "zemědělská plocha",
    37: "hřiště",
    38: "hřbitov",
    40: "schodiště",
    41: "podezdívka",
    42: "zeď",
    43: "terasa",
    44: "skleník",
    45: "zahradní bazén",
    46: "ostatní zastřešená stavba",
    48: "rampa",
    49: "zastřešení",
    50: "vegetační mísa",
    51: "jezero",
    52: "vodní tok",
    53: "nádrž bez vzdouvacího objektu",
}
SUB = ("DruhPlotu", "TypZdi", "PrevazujiciPovrch", "TypUdrzovaneZelene")
UNKNOWN = 99
_CHUNK = 1 << 25
_REC = re.compile(
    rb"<\w+:ObjektovyTypNazev[^>]*>([^<]*)<|<\w+:ZaznamObjektuRefV>(.*?)</\w+:ZaznamObjektuRefV>", re.S
)
_SUB = re.compile(rb"<atr:(?:" + "|".join(SUB).encode() + rb")>(\d+)<")
_LEVEL = re.compile(rb"<atr:UrovenUmisteniObjektuZPS>(-?\d+)<")
_LINE = re.compile(rb"<cmn:Linie3D>.*?<gml:posList>([^<]*)<", re.S)
_AREA = re.compile(rb"<cmn:Plocha2D>(.*?)</cmn:Plocha2D>", re.S)
_RING = re.compile(rb"<gml:posList>([^<]*)<")


def _xy(text: bytes, dims: int) -> np.ndarray:
    return np.array(text.split(), dtype=float).reshape(-1, dims)[:, :2]


def _shape(rec: bytes, area: bool):
    if not area:
        m = _LINE.search(rec)
        xy = _xy(m.group(1), 3) if m else ()
        return shapely.LineString(xy) if len(xy) > 1 else None
    m = _AREA.search(rec)
    rings = [_xy(r, 2) for r in _RING.findall(m.group(1))] if m else []
    rings = [r for r in rings if len(r) > 3]
    if not rings:
        return None
    g = shapely.make_valid(shapely.Polygon(rings[0], rings[1:]))
    parts = [p for p in shapely.get_parts(g) if p.geom_type == "Polygon" and p.area > 0.05]
    return shapely.MultiPolygon(parts) if parts else None


def records(blocks: Iterator[bytes], kinds: dict[int, str], area: bool) -> list[tuple[int, int, object]]:
    """(kind, sub code, shape) of the ground-level objects of the wanted types in a JVF DTM file."""
    want = {v: k for k, v in kinds.items()}
    kind, tail, out = None, b"", []
    for block in blocks:
        s, last = tail + block, 0
        for m in _REC.finditer(s):
            last = m.end()
            if m.group(1) is not None:
                kind = want.get(m.group(1).decode("utf-8"))
                continue
            if kind is None:
                continue
            rec = m.group(2)
            level = _LEVEL.search(rec)
            if level and level.group(1) != b"0":
                continue  # on a bridge or under the ground
            g = _shape(rec, area)
            if g is not None:
                sub = _SUB.search(rec)
                out.append((kind, int(sub.group(1)) if sub else UNKNOWN, g))
        tail = s[last:]
    return out


def _blocks(path: Path) -> Iterator[bytes]:
    with zipfile.ZipFile(path) as z, z.open(z.infolist()[0]) as f:
        while b := f.read(_CHUNK):
            yield b


def _month_end(back: int) -> str:
    d = dt.date.today()
    for _ in range(back + 1):
        d = d.replace(day=1) - dt.timedelta(days=1)
    return d.isoformat()


def file_urls() -> list[str]:
    """Links of the newest monthly set of Prague (the portal keeps three months)."""
    import requests

    for back in range(3):
        r = requests.post(API, json={"isDtmk": [REGION], "datumOd": _month_end(back)}, timeout=120)
        r.raise_for_status()
        if urls := re.findall(r"https?://\S+", r.text):
            return urls
    raise NotFound(f"{API}: no monthly set for {REGION}")


def district(momc: int) -> Remote:
    return Remote(f"{API}#{momc}", f"dtm_{momc}_v{FORMAT}.npz", pinned=False)


def pack(rows: list[tuple[int, int, object]]) -> dict[str, np.ndarray]:
    """Shapes as centimetre steps from point to point: a sixth of a GeoPackage."""
    geoms = np.array([r[2] for r in rows], dtype=object)
    kind, xy, off = shapely.to_ragged_array(geoms)
    step = np.diff(np.round(xy * 100).astype(np.int64), axis=0, prepend=0)
    first = step[0].copy() if len(step) else np.zeros(2, dtype=np.int64)
    if len(step):
        step[0] = 0
    out = {"kind": np.array([r[0] for r in rows], np.uint8), "sub": np.array([r[1] for r in rows], np.uint8)}
    out |= {"type": np.array(int(kind)), "first": first, "step": step.astype(np.int32)}
    # (offsets as lengths: small numbers pack better)
    return out | {f"len{i}": np.diff(o).astype(np.int32) for i, o in enumerate(off)}


def unpack(z, prefix: str) -> gpd.GeoDataFrame:
    step = z[f"{prefix}step"].astype(np.int64)
    if len(step):
        step[0] = z[f"{prefix}first"]
    xy = np.cumsum(step, axis=0) / 100
    off = []
    while f"{prefix}len{len(off)}" in z:
        off.append(np.concatenate([[0], np.cumsum(z[f"{prefix}len{len(off)}"])]))
    geoms = shapely.from_ragged_array(shapely.GeometryType(int(z[f"{prefix}type"])), xy, tuple(off))
    return gpd.GeoDataFrame(
        {"kind": z[f"{prefix}kind"], "sub": z[f"{prefix}sub"]}, geometry=geoms, crs="EPSG:5514"
    )


def read(path: Path, layer: str) -> gpd.GeoDataFrame:
    with np.load(path) as z:
        return unpack(z, f"{layer}_")


def transport(url: str, dest: Path) -> None:
    """Downloads one district's drawing and surfaces and keeps their shapes (common.ensure)."""
    from .common import _requests_transport

    momc = url.rsplit("#", 1)[1]
    links = [u for u in file_urls() if f"_MOMC_{momc}_" in u]
    data: dict[str, np.ndarray] = {}
    for part, kinds, layer in (("KR", LINES, "lines"), ("OPL", AREAS, "areas")):
        link = [u for u in links if f"_ZPS_{part}." in u]
        if not link:
            raise NotFound(f"DTM {part} of district {momc}")
        z = dest.with_suffix(f".{part}.zip")
        _requests_transport(link[0], z)
        rows = records(_blocks(z), kinds, layer == "areas")
        z.unlink()
        data |= {f"{layer}_{k}": v for k, v in pack(rows).items()}
    with dest.open("wb") as f:
        np.savez_compressed(f, **data)
