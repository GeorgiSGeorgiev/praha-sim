"""Real roof colours from the IPR Praha orthophoto (CC BY 4.0, "datový podklad © IPR Praha").

Only one colour, one surface class and the clear share per building leave this module; the photo itself
is never published. Per building: the 0.5 m pixels inside the footprint shrunk by EDGE_M (the photo is
not a true orthophoto, so tall roofs lean over their footprint's edge), without shadow and without
trees; the most frequent surface class among them; the median colour of that class.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd
import shapely

from ..fetch.sources import ORTHO_CHUNK_M, ORTHO_PX_M

PX_M = ORTHO_PX_M
CHUNK_M = ORTHO_CHUNK_M
EDGE_M = 1.0
MIN_PIXELS = 24  # fewer clear pixels (6 m2) than this: no measured colour
SHADOW_REL = 0.62  # darker than this share of the roof's bright pixels (75th percentile) is shadow
SHADOW_ABS = 62.0
DARK_GREEN = 95.0
LUMA = np.array([0.299, 0.587, 0.114])
HAZE_PERCENTILE = 0.5  # the darkest pixels of a chunk (deep shadow, water) show the haze's own light
RED, GREY, GREEN, PLANTS = "red", "grey", "copper", "plants"
CLASSES = (RED, GREY, GREEN, PLANTS)
COLUMNS = ["roof_class", "roof_r", "roof_g", "roof_b", "roof_clear", "roof_share"]


def without_haze(rgb: np.ndarray, dark: np.ndarray) -> np.ndarray:
    """sRGB colours with the light the air adds taken out (dark-object subtraction in linear light, the
    whitest pixels kept): from 5 km up clay tile looks pink-grey, on the ground it is orange-brown."""

    def lin(v):
        v = np.asarray(v, dtype=float) / 255.0
        return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)

    d = lin(dark)
    v = np.clip((lin(rgb) - d) / (1.0 - d), 0.0, 1.0)
    return 255.0 * np.where(v <= 0.0031308, 12.92 * v, 1.055 * v ** (1 / 2.4) - 0.055)


def surface_class(rgb: np.ndarray) -> np.ndarray:
    """Index into CLASSES per pixel (n, 3): clay and red paint, grey (slate, sheet, bitumen, gravel),
    weathered copper (green with as much blue), plants (green without blue)."""
    r, g, b = rgb[:, 0].astype(float), rgb[:, 1].astype(float), rgb[:, 2].astype(float)
    top = np.maximum(rgb.max(axis=1).astype(float), 1.0)
    out = np.full(len(rgb), CLASSES.index(GREY))
    out[(r - b > 0.17 * top) & (r - g > 0.07 * top)] = CLASSES.index(RED)
    greenish = g - r > 0.09 * top
    out[greenish & (b - r > 0.01 * top) & (g >= b)] = CLASSES.index(GREEN)
    out[greenish & (top < DARK_GREEN)] = CLASSES.index(PLANTS)  # tree crowns, not old copper
    out[(g - b > 0.09 * top) & (g >= r)] = CLASSES.index(PLANTS)
    return out


def measure(rgb: np.ndarray) -> tuple[str, tuple[float, float, float], float, float] | None:
    """(class, median colour, clear share, share of the class among the clear pixels) of one roof."""
    if len(rgb) < MIN_PIXELS:
        return None
    luma = rgb @ LUMA
    clear = luma > max(SHADOW_ABS, SHADOW_REL * np.percentile(luma, 75))
    if clear.sum() < MIN_PIXELS:
        return None
    px = rgb[clear]
    cls = surface_class(px)
    n = np.bincount(cls, minlength=len(CLASSES))
    # trees hang over low roofs: plants win only when they cover nearly everything (a green roof)
    if n[CLASSES.index(PLANTS)] < 0.6 * len(px):
        n[CLASSES.index(PLANTS)] = 0
    k = int(n.argmax())
    if n[k] < MIN_PIXELS:
        return None
    # the hue of the sunlit slope (the shaded one is lit blue by the sky) at the whole roof's brightness
    of, lum = px[cls == k], luma[clear][cls == k]
    lit = np.median(of[lum >= np.median(lum)], axis=0)
    colour = lit * (np.median(lum) / max(float(lit @ LUMA), 1.0))
    return CLASSES[k], tuple(float(v) for v in colour), float(clear.mean()), float(n[k] / len(px))


def sample(fp: np.ndarray, load: Callable[[float, float], np.ndarray | None]) -> pd.DataFrame:
    """COLUMNS per footprint (EPSG:5514). `load(west, south)` gives a chunk as (4000, 4000, 3) with north
    up, or None. A roof on two chunks is measured on the one that holds its centre."""
    out = pd.DataFrame(
        {c: np.full(len(fp), None if c == "roof_class" else np.nan, dtype=object) for c in COLUMNS}
    )
    inner = shapely.buffer(fp, -EDGE_M)
    inner = np.where(shapely.is_empty(inner) | (shapely.area(inner) < MIN_PIXELS * PX_M**2), fp, inner)
    c = shapely.get_coordinates(shapely.centroid(fp))
    key = np.floor(c / CHUNK_M)
    order = np.lexsort((key[:, 0], key[:, 1]))
    img, at, dark = None, None, np.zeros(3)
    px = int(CHUNK_M / PX_M)
    rows = {}
    for i in order:
        w, s = key[i] * CHUNK_M
        if at != (w, s):
            img, at = load(float(w), float(s)), (w, s)
            if img is not None:
                dark = np.percentile(img[::8, ::8].reshape(-1, 3), HAZE_PERCENTILE, axis=0)
        if img is None:
            continue
        x0, y0, x1, y1 = shapely.bounds(inner[i])
        i0, i1 = (int(np.clip((v - w) / PX_M, 0, px)) for v in (x0, x1 + PX_M))
        j0, j1 = (int(np.clip((s + CHUNK_M - v) / PX_M, 0, px)) for v in (y1, y0 - PX_M))
        if i1 <= i0 or j1 <= j0:
            continue
        ex = w + (np.arange(i0, i1) + 0.5) * PX_M
        ny = s + CHUNK_M - (np.arange(j0, j1) + 0.5) * PX_M
        gx, gy = np.meshgrid(ex, ny)
        shapely.prepare(inner[i])
        inside = shapely.contains_xy(inner[i], gx.ravel(), gy.ravel())
        m = measure(img[j0:j1, i0:i1].reshape(-1, 3)[inside])
        if m:
            rows[i] = (m[0], *without_haze(np.array(m[1]), dark).round(1), round(m[2], 3), round(m[3], 3))
    if rows:
        idx = list(rows)
        for k, col in enumerate(COLUMNS):
            out.loc[idx, col] = [rows[i][k] for i in idx]
    return out.astype({c: float for c in COLUMNS if c != "roof_class"})


SLATE_MAX = 118.0  # a pitched grey roof darker than this is slate, else painted or zinc sheet
MIN_SHARE = 0.35  # of the clear pixels: below it no surface is the roof's own


def material(cls: str, colour: tuple, flat: bool, planned: str) -> str:
    """Roof material seen in the photo; `planned` (the era's) where the photo cannot tell."""
    if cls == GREEN:
        return "copper"
    if flat:
        return "green" if cls == PLANTS else planned if planned == "glass" else "bitumen"
    if cls == RED:
        return "tile"
    if cls == GREY:
        return "slate" if float(np.dot(colour, LUMA)) < SLATE_MAX else "sheet"
    return planned


def seen(row) -> bool:
    """A sampled row (COLUMNS) with a usable colour; greenery hides a roof, so its colour is not used."""
    return isinstance(row.roof_class, str) and row.roof_share >= MIN_SHARE
