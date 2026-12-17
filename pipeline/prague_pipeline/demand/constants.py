"""Model constants of 11_demand_assignment. Every value here is an ESTIMATE (a modelling assumption,
not a published figure) unless a comment says otherwise; calibration against the TSK counts scales the
demand groups, it does not tune these. All of them are written to the stage's meta.json."""

from __future__ import annotations

import numpy as np

# --- links ------------------------------------------------------------------------------------
# Capacity in veh/h per lane by 06 class_id 1..9 (estimate).
CAP_PER_LANE = {1: 1800, 2: 1800, 3: 800, 4: 700, 5: 600, 6: 600, 7: 450, 8: 300, 9: 300}
# Routing speed caps by class (Prague 30 km/h residential zones; estimate) and the delay on entering a
# node: seconds at traffic signals, else by class (junction priority and turning; estimate).
CLASS_SPEED_CAP_KMH = {7: 30.0, 8: 20.0, 9: 20.0}
SIGNAL_DELAY_S = 20.0
NODE_DELAY_S = {1: 0.0, 2: 2.0, 3: 4.0, 4: 5.0, 5: 6.0, 6: 6.0, 7: 8.0, 8: 8.0, 9: 8.0}
# A street with tram tracks on its carriageway (06 `tram`): cars share lanes with trams, wait behind
# them at stops and at tram priority signals (estimate).
TRAM_SPEED_FACTOR = 0.7
TRAM_CAP_FACTOR = 0.75
BPR_ALPHA = 0.15  # BPR volume-delay function (standard parameters)
BPR_BETA = 4.0
MIN_SPEED_KMH = 3.0

# --- zones ------------------------------------------------------------------------------------
ZONE_CELL_M = 250.0
ZONE_CONNECTORS = 3  # nearest nodes a zone connects to
CONNECTOR_MAX_CLASS = 7  # only nodes touching an edge of class <= 7
CONNECTOR_KMH = 15.0  # straight-line connector speed

# --- generation (daily car-driver trips; estimates) -------------------------------------------
# One-way (outbound) car-driver trips per resident per day. The matrix is symmetrised (the return
# leg is the transpose), so a resident makes twice this many legs: 0.6 car-driver legs per day
# (Prague car share of trips ~ a quarter, 3.4 trips a day, less in the centre).
CAR_TRIPS_PER_RESIDENT = 0.30
CAR_TRIPS_PER_JOB = 0.5  # one-way trips attracted per job per day
# m² of floor area per job by use class (pack/classes.py ids): commercial = shops, offices, lodging.
M2_PER_JOB = {2: 30.0, 3: 45.0, 4: 70.0, 5: 120.0, 6: 40.0, 7: 100.0, 0: 60.0}
RESIDENTIAL_JOB_SHARE = 0.04  # share of a residential building's floor area used by shops and offices
RESIDENTIAL_M2_PER_JOB = 30.0
MIXED_NONRESIDENTIAL_SHARE = 0.5  # use class 6 (mixed): share of the floor area that is not housing
NET_FLOOR_FACTOR = 0.8  # floor area ~ footprint x floors x this, where RÚIAN has no floor area
# One-way car trips attracted per day by a mapped place (08_pois), on top of the jobs (visitors).
VISITORS_PER_PLACE = {
    "shop": 8.0,
    "shop_food": 14.0,
    "food_drink": 8.0,
    "lodging": 12.0,
    "pharmacy": 6.0,
    "bank": 5.0,
    "fuel": 40.0,
}

# --- cordon (external) demand ------------------------------------------------------------------
# Daily vehicles entering a boundary node per veh/h of lane capacity of the road there, by class.
CORDON_DAILY_PER_CAP = {1: 3.0, 2: 3.0, 3: 2.0, 4: 4.0, 5: 3.0, 6: 2.5, 7: 1.5, 8: 0.6, 9: 0.6}
THROUGH_SHARE = 0.30  # share of cordon trips that cross the area (cordon -> cordon)
CORDON_INTERNAL_CAP = 0.9  # non-through cordon trips are at most this x the internal productions
CORDON_MAJOR_MAX_CLASS = 3  # calibration group: cordon roads of class <= 3 vs the rest

# --- distribution ------------------------------------------------------------------------------
GRAVITY_BETA = 0.10  # per minute of free-flow time: f = exp(-beta t)
THROUGH_BETA = 0.02  # through trips are less sensitive to the time across the area
FURNESS_ITERATIONS = 60

# --- heavy vehicles (heavy.py; lorries over 3.5 t; estimates) ---------------------------------
HEAVY_TRIP_SHARE = 0.02  # lorry trips per car trip before calibration (TSK: 2.06 % lorries centrally)
HEAVY_THROUGH_SHARE = 0.25  # share of the lorry trips crossing the area
HEAVY_SITE_SHARE = 0.5  # share of the entries chosen by the bearing to the distribution centres
HEAVY_BEARING_POWER = 2.0  # entry weight cos(angle to the centre) ** this
HEAVY_MAX_CLASS = 4  # lorries enter on roads of class <= 4
HEAVY_BARRED_MIN = 30.0  # minutes a through lorry pays on a link of a zone it may not cross
HEAVY_SITE_TYPES = ("distribution_centre",)  # logistics_sites types that send lorries
HEAVY_FACTOR_BOUNDS = (0.1, 10.0)

# --- assignment --------------------------------------------------------------------------------
HOURLY = [
    0.12,
    0.08,
    0.06,
    0.06,
    0.10,
    0.28,
    0.62,
    0.95,
    1.00,
    0.82,
    0.74,
    0.76,
    0.80,
    0.80,
    0.84,
    0.94,
    1.00,
    0.98,
    0.84,
    0.62,
    0.46,
    0.36,
    0.26,
    0.18,
]  # fmt: skip  (same profile as web/src/sim/traffic/demand.ts HOURLY: share of the peak by hour)
HOURLY_SHARE = np.array(HOURLY) / np.sum(HOURLY)  # sums to 1 (share of the daily flow per hour)
PEAK_SHARE = float(HOURLY_SHARE.max())  # peak hour share of the daily flow (0.0795), assigned as one hour
MSA_ITERATIONS = 12

# --- calibration -------------------------------------------------------------------------------
CALIBRATION_ROUNDS = 3
FACTOR_BOUNDS = (0.2, 5.0)  # per round, relative to the factors going in
RIDGE = 0.05  # shrinks the log multipliers toward 0
DAMPING = 0.7  # multipliers are applied as m ** DAMPING (the assignment reacts non-linearly)
TOTAL_BOUNDS = (0.25, 4.0)  # the cumulative factors stay within this range
TOLERANCE = 0.25
TARGET_SHARE = 0.70

# Calibration factors, one per demand group: internal trips, cordon trips by road class group and by the
# side of the area they enter from (the estimate per lane of capacity cannot tell that the riverside
# entries carry far more than the Vinohrady ones), and through trips. Global per group, never per record.
SIDES = ("north", "east", "south", "west")
CORDON_KINDS = ("cordon_major", "cordon_minor")
GROUPS = ("internal", *(f"{k}_{s}" for k in CORDON_KINDS for s in SIDES), "through")
THROUGH = len(GROUPS) - 1


def group_kind(g: int) -> str:
    """internal, cordon_major, cordon_minor or through."""
    if g == 0 or g == THROUGH:
        return GROUPS[g]
    return CORDON_KINDS[(g - 1) // len(SIDES)]


def meta() -> dict:
    return {
        "cap_per_lane": CAP_PER_LANE,
        "bpr": [BPR_ALPHA, BPR_BETA],
        "class_speed_cap_kmh": CLASS_SPEED_CAP_KMH,
        "signal_delay_s": SIGNAL_DELAY_S,
        "tram_speed_factor": TRAM_SPEED_FACTOR,
        "tram_cap_factor": TRAM_CAP_FACTOR,
        "node_delay_s": NODE_DELAY_S,
        "min_speed_kmh": MIN_SPEED_KMH,
        "zone_cell_m": ZONE_CELL_M,
        "zone_connectors": ZONE_CONNECTORS,
        "connector_max_class": CONNECTOR_MAX_CLASS,
        "connector_kmh": CONNECTOR_KMH,
        "car_trips_per_resident_oneway": CAR_TRIPS_PER_RESIDENT,
        "car_trips_per_job_oneway": CAR_TRIPS_PER_JOB,
        "m2_per_job_by_use_class": M2_PER_JOB,
        "residential_job_share": RESIDENTIAL_JOB_SHARE,
        "mixed_nonresidential_share": MIXED_NONRESIDENTIAL_SHARE,
        "net_floor_factor": NET_FLOOR_FACTOR,
        "visitors_per_place": VISITORS_PER_PLACE,
        "cordon_daily_per_cap": CORDON_DAILY_PER_CAP,
        "through_share": THROUGH_SHARE,
        "cordon_internal_cap": CORDON_INTERNAL_CAP,
        "gravity_beta_per_min": GRAVITY_BETA,
        "through_beta_per_min": THROUGH_BETA,
        "furness_iterations": FURNESS_ITERATIONS,
        "peak_share": PEAK_SHARE,
        "hourly_share": [round(float(x), 6) for x in HOURLY_SHARE],
        "msa_iterations": MSA_ITERATIONS,
        "heavy": {
            "trip_share": HEAVY_TRIP_SHARE,
            "through_share": HEAVY_THROUGH_SHARE,
            "site_share": HEAVY_SITE_SHARE,
            "bearing_power": HEAVY_BEARING_POWER,
            "max_class": HEAVY_MAX_CLASS,
            "barred_min": HEAVY_BARRED_MIN,
            "site_types": list(HEAVY_SITE_TYPES),
        },
        "calibration_rounds": CALIBRATION_ROUNDS,
        "factor_bounds": FACTOR_BOUNDS,
        "ridge": RIDGE,
        "damping": DAMPING,
        "total_bounds": TOTAL_BOUNDS,
        "estimate": True,
    }
