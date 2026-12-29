"""Contact sheets for checking the classes by eye (`pp use --sheets`): the IPR orthophoto of each building
with its outline, 5 x 4 to a sheet, row by row. The photos stay on this computer; none goes into the game."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import imagecodecs
import numpy as np
import shapely

from ..fetch.sources import IPR_ORTHO_SERVICE

COLS, ROWS, PX = 5, 4, 256


def crop(g, folder: Path, key: int) -> np.ndarray:
    import requests

    x0, y0, x1, y1 = shapely.bounds(g)
    half = max(22.0, 0.75 * max(x1 - x0, y1 - y0))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    name = folder / f"{key}.jpg"
    if not name.exists():
        q = {"bbox": f"{cx - half},{cy - half},{cx + half},{cy + half}", "bboxSR": 5514, "imageSR": 5514,
             "size": f"{PX},{PX}", "format": "jpg", "f": "image"}  # fmt: skip
        r = requests.get(IPR_ORTHO_SERVICE, params=q, timeout=60)
        r.raise_for_status()
        name.write_bytes(r.content)
    img = np.array(imagecodecs.jpeg_decode(name.read_bytes()))[..., :3]
    step = 2 * half / PX
    c = (np.arange(PX) + 0.5) * step - half
    gx, gy = np.meshgrid(cx + c, cy - c)
    line = shapely.boundary(g)
    shapely.prepare(line)
    img[shapely.dwithin(line, shapely.points(gx, gy), 0.8 * step)] = (255, 0, 200)
    img[:2], img[:, :2] = 255, 255
    return img


def sheets(geoms: np.ndarray, keys: np.ndarray, out: Path, name: str) -> list[Path]:
    folder = out / "crops"
    folder.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        imgs = list(pool.map(lambda k: crop(geoms[k], folder, int(keys[k])), range(len(geoms))))
    done = []
    for s in range(0, len(imgs), COLS * ROWS):
        page = np.zeros((ROWS * PX, COLS * PX, 3), dtype=np.uint8)
        for k, im in enumerate(imgs[s : s + COLS * ROWS]):
            r, c = divmod(k, COLS)
            page[r * PX : (r + 1) * PX, c * PX : (c + 1) * PX] = im
        p = out / f"{name}_{s // (COLS * ROWS):02d}.png"
        p.write_bytes(imagecodecs.png_encode(page))
        done.append(p)
    return done
