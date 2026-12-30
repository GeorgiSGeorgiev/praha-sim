"""What kind a tree is drawn as (web: render/trees/kinds.ts KINDS, same order).

A survey's species decides where there is one (OSM genus, species, taxon; IPR's conifer or fruit).
Everywhere else the kind is generated from the place: willows and alders by water, limes and maples along
streets, fruit trees in gardens, oaks and beeches in woods. Such a tree carries the flag ESTIMATED: that a
tree stands there and how big it is comes from the surface model, what it is does not.
"""

from __future__ import annotations

import numpy as np

KINDS = (
    "lime oak maple chestnut beech purple ash plane birch poplar alder willow spruce pine redwood yew cherry "
    "magnolia fruit locust shrub young thuja"
).split()
ID = {k: i for i, k in enumerate(KINDS)}
KIND_MASK, ESTIMATED, PRUNED = 31, 32, 64
CONIFERS = np.array([ID[k] for k in ("spruce", "pine", "redwood", "yew", "thuja")])


def _names(table: dict[str, str]) -> dict[str, str]:
    return {name: kind for kind, names in table.items() for name in names.split()}


# kind -> the genera that look most like it
GENUS = _names(
    {
        "lime": "tilia ulmus corylus celtis",
        "beech": "carpinus fagus",
        "oak": "quercus",
        "maple": "acer liquidambar",
        "plane": "liriodendron platanus",
        "chestnut": "aesculus castanea",
        "ash": "fraxinus juglans pterocarya ailanthus carya",
        "fruit": "sorbus malus pyrus cydonia crataegus morus",
        "birch": "betula",
        "poplar": "populus ginkgo",
        "alder": "alnus",
        "willow": "salix",
        "spruce": "picea abies pseudotsuga tsuga",
        "redwood": "larix metasequoia taxodium sequoiadendron sequoia",
        "pine": "pinus cedrus",
        "yew": "taxus",
        "thuja": "thuja juniperus cupressus chamaecyparis platycladus",
        "magnolia": "magnolia catalpa paulownia cercis",
        "cherry": "prunus",
        "locust": "robinia gleditsia sophora styphnolobium koelreuteria",
    }
)
CZECH = _names(
    {
        "lime": "lípa jilm",
        "beech": "habr buk",
        "oak": "dub",
        "maple": "javor",
        "chestnut": "jírovec kaštan",
        "ash": "jasan ořešák",
        "fruit": "jeřáb jabloň hrušeň",
        "plane": "platan",
        "birch": "bříza",
        "poplar": "topol",
        "alder": "olše",
        "willow": "vrba",
        "spruce": "smrk jedle",
        "redwood": "modřín metasekvoje tisovec",
        "pine": "borovice",
        "yew": "tis",
        "cherry": "třešeň sakura slivoň",
        "locust": "trnovník akát jerlín",
        "magnolia": "magnólie",
        "thuja": "zerav",
    }
)


def _mix(text: str) -> dict[str, float]:
    w = text.split()
    return {k: float(v) for k, v in zip(w[::2], w[1::2], strict=True)}


# Shares by place, estimates: no survey says what grows where the city's own list has no species.
MIX = {
    "street": _mix("lime 30 maple 22 locust 12 ash 9 plane 7 cherry 6 oak 4 chestnut 4 fruit 4 birch 2"),
    "park": _mix(
        "lime 19 maple 19 oak 13 chestnut 9 ash 8 beech 7 birch 5 plane 5 locust 4 pine 3 spruce 2 "
        "purple 2 cherry 2 yew 1 magnolia 0.5 redwood 0.5"
    ),
    "wood": _mix("oak 25 maple 19 ash 14 lime 12 beech 11 locust 8 birch 6 pine 3 spruce 2"),
    "garden": _mix(
        "fruit 27 cherry 10 maple 10 lime 8 birch 8 spruce 8 ash 7 pine 6 thuja 5 beech 3 oak 3 yew 2 "
        "magnolia 2 purple 1"
    ),
    "water": _mix("willow 24 alder 22 ash 15 poplar 8 maple 11 lime 9 oak 8 locust 3"),
}
PARKLAND = ("park", "wood", "garden")  # where a park's own mix counts, not on its streets or shores
SMALL_M = 6.5  # lower trees are young, fruit trees or bushes


def of_name(*names) -> int | None:
    """Kind from a genus, species or taxon (scientific or Czech); None: nothing known in it."""
    for n in names:
        if not isinstance(n, str) or not n.strip():
            continue
        low = n.lower().replace("×", " ").strip()
        word = low.split()[0]
        kind = GENUS.get(word) or CZECH.get(word)
        if kind is None:
            continue
        if kind == "beech" and any(k in low for k in ("purpurea", "atropun", "červen")):
            kind = "purple"
        if kind == "maple" and any(k in low for k in ("crimson", "schwedleri", "atropurp", "royal red")):
            kind = "purple"
        if kind == "cherry" and "cerasifera" in low:
            kind = "purple" if "nigra" in low or "pissard" in low else "cherry"
        if kind == "poplar" and word == "populus" and not any(k in low for k in ("italica", "simonii")):
            kind = "ash" if "tremula" in low else "poplar"
        return ID[kind]
    return None


def rnd(x: np.ndarray, y: np.ndarray, k: int) -> np.ndarray:
    """0..1 by place, the same on every build."""
    v = np.sin(np.floor(x * 2) * 12.9898 + np.floor(y * 2) * 78.233 + k * 37.719) * 43758.5453
    return v - np.floor(v)


def _draw(mix: dict[str, float], r: np.ndarray) -> np.ndarray:
    ids = np.array([ID[k] for k in mix])
    edge = np.cumsum(list(mix.values()))
    return ids[np.minimum(np.searchsorted(edge / edge[-1], r), len(ids) - 1)]


def guess(x, y, height, width, place: np.ndarray, leaf: np.ndarray, own_mix=()) -> np.ndarray:
    """Kinds by place ("street", "park", "wood", "garden", "water"); `leaf`: "needleleaved", "broadleaved"
    or None where a survey tells. Trees of a kind stand together: half of them follow their patch of 35
    m. `own_mix`: (which trees, shares) of the parks whose trees a source describes."""
    n = len(x)
    own, patch = rnd(x, y, 1), rnd(np.floor(x / 35) * 7, np.floor(y / 35) * 7, 2)
    r = np.where(rnd(x, y, 3) < 0.5, patch, own)
    out = np.zeros(n, int)
    for p, mix in MIX.items():
        at = place == p
        out[at] = _draw(mix, r[at])
    for at, mix in own_mix:
        at = at & np.isin(place, PARKLAND)
        out[at] = _draw(mix, r[at])
    slim = width / np.maximum(height, 1)
    # what the shape rules out: a broad crown is no thuja, a narrow tall one no fruit tree
    narrow = (slim < 0.27) & (height > 9)
    out[narrow] = np.where(own[narrow] < 0.55, ID["spruce"], ID["poplar"])
    wide = slim > 0.62
    out[wide & np.isin(out, [ID["spruce"], ID["thuja"], ID["poplar"]])] = ID["maple"]
    # a willow's curtains need room: a slim one is something else
    out[(slim < 0.55) & (out == ID["willow"])] = ID["alder"]
    tall_fruit = (height > 9.5) & np.isin(
        out, [ID["fruit"], ID["cherry"], ID["magnolia"], ID["thuja"], ID["yew"]]
    )
    out[tall_fruit] = _draw(MIX["park"], own[tall_fruit])
    still = (height > 9.5) & np.isin(out, [ID["cherry"], ID["magnolia"], ID["yew"]])
    out[still] = ID["lime"]
    # small ones: in gardens fruit trees stay, elsewhere young trees and bushes
    small = (height < SMALL_M) & (place != "garden") & (place != "street")
    out[small] = np.where((own[small] < 0.45) | (slim[small] > 0.95), ID["shrub"], ID["young"])
    bush = (height < 4.2) & (place == "garden") & ~np.isin(out, [ID["thuja"], ID["yew"]])
    out[bush] = np.where(own[bush] < 0.5, ID["shrub"], ID["fruit"])
    needle = leaf == "needleleaved"
    conifer = np.where(height < 6, ID["thuja"], np.where(slim < 0.42, ID["spruce"], ID["pine"]))
    out[needle] = np.where(np.isin(out, CONIFERS), out, conifer)[needle]
    broad = (leaf == "broadleaved") & np.isin(out, CONIFERS)
    out[broad] = np.where(narrow, ID["poplar"], ID["maple"])[broad]
    return out
