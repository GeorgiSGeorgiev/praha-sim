"""Era, typology and facade vocabulary shared by the curated-data validator, 04_era_classify and
05_facade_params. Names and meanings: docs/architecture-of-prague.md. Numeric ids are packed into
the tile facade records (docs/schemas.md), so never renumber them; only append.
"""

from __future__ import annotations

# Facade eras (ARCHITECTURE §7A.2). Id 0 = unknown.
ERAS: dict[str, str] = {
    "E01": "Romanesque / Gothic",
    "E02": "Renaissance",
    "E03": "Baroque",
    "E04": "Classicism / Empire",
    "E05": "Historicist tenements",
    "E06": "Art Nouveau",
    "E07": "Cubism / Rondocubism",
    "E08": "Interwar functionalism and villas",
    "E09": "Village cores and family houses",
    "E10": "Sorela / early post-war",
    "E11": "Early panel (1955-70)",
    "E12": "Mature panel estates (1970-92)",
    "E13": "Socialist modernism / brutalism",
    "E14": "Post-1990 and contemporary",
    "E15": "Historic industrial",
}
ERA_ID: dict[str, int] = {code: i + 1 for i, code in enumerate(ERAS)}

# Typologies that cut across eras (a separate field, not an era). Id 0 = ordinary building.
TYPOLOGIES: dict[str, str] = {
    "T01": "worship (church, chapel, synagogue)",
    "T02": "school",
    "T03": "hospital",
    "T04": "garage",
    "T05": "hut, shed, allotment building",
    "T06": "kiosk, small pavilion",
    "T07": "transport building (station hall, metro entrance)",
    "T08": "technical / utility building",
}
TYPOLOGY_ID: dict[str, int] = {code: i + 1 for i, code in enumerate(TYPOLOGIES)}

WINDOW_SHAPES = (
    "rect", "segmental", "arched", "lancet", "square", "ribbon", "panel", "curtain", "multipane",
    "tower",  # sparse small openings: bell, gate and lookout towers (facade/params.py is_tower)
    "none",  # blank: tall technical structures (masts, chimneys, the TV tower), tanks and silos
    "gates",  # industrial halls: gates and a high strip of windows (facade/plain.py)
    "door",  # garages, sheds, transformer houses: a door and no window
)  # fmt: skip
WALL_MATERIALS = ("plaster", "stone", "brick", "ceramic_tile", "concrete", "glass", "metal", "timber")
ROOF_MATERIALS = ("tile", "slate", "sheet", "copper", "bitumen", "glass", "green")
ROOF_SHAPES = ("flat", "gabled", "hipped", "pyramidal", "mansard", "shed", "dome", "complex", "sawtooth")
DORMERS = ("none", "few", "many")
GROUND_FLOORS = ("plain", "shopfront", "portal", "arcade", "garage", "residential", "lobby")
CORNERS = ("none", "oriel", "turret", "rounded", "chamfer")
VARIATION = ("wide", "medium", "narrow")
WEALTH = ("rich", "mixed", "plain")
PALETTE_PARTS = ("wall", "trim", "roof", "ground_floor")
LABEL_KINDS = ("facade", "structure")

# Kit vocabulary: the modules and details a facade can use (era_params `details`, overrides).
DETAILS = (
    "cornice",
    "string_course",
    "window_surround",
    "pediment_triangular",
    "pediment_segmental",
    "sill",
    "rustication",
    "pilaster",
    "balcony_iron",
    "balcony_continuous",
    "loggia",
    "oriel",
    "turret",
    "dormer",
    "gable_volute",
    "sgraffito",
    "arcade",
    "portal",
    "shopfront",
    "house_sign",
    "ribbon_window",
    "panel_joint",
    "curtain_wall",
    "sawtooth_roof",
    "chimney",
    "half_timber",
    "shutter",
    "attic_storey",
    "mosaic",
    "stucco_floral",
    "brick_banding",
    "canopy",
)

# Keys a notable-building override may set (see the curate-facts skill).
OVERRIDE_KEYS = (
    "era",
    "style_variant",
    "typology",
    "floors",
    "eave_h",
    "storey_h",
    "wall",
    "trim",
    "roof",
    "wall_material",
    "roof_material",
    "window",
    "bay_w",
    "ornament",
    "ground_floor",
    "corner",
    "details",
)


def is_era(code: object) -> bool:
    return isinstance(code, str) and code in ERAS


def is_typology(code: object) -> bool:
    return isinstance(code, str) and code in TYPOLOGIES
