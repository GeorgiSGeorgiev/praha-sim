"""Hourly flow and speed per link from the daily flow (hourly profile and BPR speed)."""

from __future__ import annotations

import numpy as np

from . import constants as K
from .assign import bpr_speed


def hourly(daily: np.ndarray, cap: np.ndarray, v0_kmh: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(24, L) flow veh/h as u16 and speed km/h as u8, hour-major. `cap` is 0 on invalid links
    (flow 0, speed = the limit)."""
    flow = K.HOURLY_SHARE[:, None] * daily[None, :]
    live = cap > 0
    safe = np.where(live, cap, 1.0)
    v = bpr_speed(v0_kmh[None, :], flow, safe[None, :])
    v = np.where(live[None, :], v, v0_kmh[None, :])
    return (
        np.clip(np.rint(flow), 0, 65535).astype(np.uint16),
        np.clip(np.rint(v), 1, 255).astype(np.uint8),
    )
