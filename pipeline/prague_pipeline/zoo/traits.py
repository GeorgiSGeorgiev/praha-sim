"""What an animal's body can do, by its `form` (data/curated/zoo_species.yaml): where its ways may lead."""

from __future__ import annotations

SWIM = {
    "sealion", "bear", "hippo", "gharial", "penguin", "otter", "capybara", "tapir", "duck", "goose",
    "pelican", "flamingo", "salamander", "elephant",
}  # fmt: skip
CLIMB = {
    "gorilla", "orangutan", "gibbon", "monkey", "macaque", "lemur", "redpanda", "coati", "smallcat",
    "leopard", "porcupine", "marten",
}  # fmt: skip
FLY = {"parrot", "songbird", "owl", "raptor", "vulture", "hornbill"}
WADE_ONLY = {"flamingo", "elephant"}  # stands in the water, does not swim


def width(form: str, length: float) -> float:
    """Half the room (m) a walking body needs to either side of its way."""
    lean = {
        "giraffe": 0.16,
        "elephant": 0.22,
        "hippo": 0.24,
        "tortoise": 0.36,
        "gharial": 0.14,
        "monitor": 0.14,
    }
    return lean.get(form, 0.2) * length + 0.12
