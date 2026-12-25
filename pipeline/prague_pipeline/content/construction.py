"""Schema checks for the M8 facts: projects, mood factors and age groups (docs/m8-facts.md).

Outlines and lines are lists of [lat, lon]. A number is {value, source: index} or {value, estimate: true}.
"""

from __future__ import annotations

STATUSES = ("planned", "under_construction", "completed")
KINDS = ("buildings", "tram", "station", "road", "metro", "bridge")
LINE_KINDS = ("track", "road", "tunnel", "bridge", "metro", "street")
USES = ("office", "residential", "culture", "transport", "retail", "mixed", "school", "hotel")
MOODS = (
    "jam",
    "noise",
    "air",
    "transit",
    "green",
    "school",
    "doctor",
    "stop",
    "rent",
    "flood",
    "event",
    "site",
    "finished",
    "price",
)
LAT, LON = (49.9, 50.25), (14.2, 14.75)


def _text(v: object, key: str, out: list[str], limit: int = 300) -> None:
    if not isinstance(v, dict) or not all(isinstance(v.get(k), str) and v[k].strip() for k in ("en", "cs")):
        out.append(f"'{key}' needs non-empty 'en' and 'cs' text")
        return
    for k in ("en", "cs"):
        if len(v[k]) > limit:
            out.append(f"'{key}.{k}' is {len(v[k])} characters (max {limit})")


def _num(v: object, key: str, n_src: int, out: list[str], lo: float = -1e12, hi: float = 1e12) -> None:
    if v is None:
        return
    if (
        not isinstance(v, dict)
        or isinstance(v.get("value"), bool)
        or not isinstance(v.get("value"), int | float)
    ):
        out.append(f"'{key}' must be {{value, source}} or {{value, estimate: true}} or null")
        return
    if not lo <= v["value"] <= hi:
        out.append(f"'{key}' is {v['value']}, outside {lo} to {hi}")
    _origin(v, key, n_src, out)


def _origin(v: dict, key: str, n_src: int, out: list[str]) -> None:
    s = v.get("source")
    if v.get("estimate") is not True and not (isinstance(s, int) and 0 <= s < n_src):
        out.append(f"'{key}' needs 'source' (an index of 'sources') or 'estimate: true'")


def _date(v: object, key: str, n_src: int, out: list[str]) -> None:
    """A date as far as it is known: {value: "2027" or "2027-06" or "2027-06-30", source}, or null."""
    if v is None:
        return
    if not isinstance(v, dict) or not str(v.get("value", ""))[:4].isdigit():
        out.append(f"'{key}' must be {{value: \"YYYY[-MM[-DD]]\", source}} or null")
        return
    _origin(v, key, n_src, out)


def _path(v: object, key: str, least: int, out: list[str]) -> None:
    if not isinstance(v, list) or len(v) < least:
        out.append(f"'{key}' needs at least {least} [lat, lon] points")
        return
    for p in v:
        ok = isinstance(p, list) and len(p) == 2 and all(isinstance(c, int | float) for c in p)
        if not ok or not (LAT[0] <= p[0] <= LAT[1] and LON[0] <= p[1] <= LON[1]):
            out.append(f"'{key}' has a point that is no [lat, lon] in Prague: {p}")
            return


def _two_sources(rec: dict, out: list[str]) -> None:
    if rec.get("confidence") not in ("high", "medium", "low"):
        out.append("'confidence' must be high, medium or low")
    if len(rec.get("sources") or []) < 2 and rec.get("confidence") != "low":
        out.append("needs two sources, or 'confidence: low'")
    if rec.get("confidence") == "low" and not rec.get("note"):
        out.append("'confidence: low' needs a 'note' saying why")


def check_construction(rec: dict) -> list[str]:
    out: list[str] = []
    n = len(rec.get("sources") or [])
    for k in ("name", "summary", "before", "after"):
        _text(rec.get(k), k, out)
    _two_sources(rec, out)
    if rec.get("area") not in ("pilot", "overview"):
        out.append("'area' must be pilot or overview")
    if rec.get("kind") not in KINDS:
        out.append(f"'kind' must be one of {KINDS}")
    if rec.get("status") not in STATUSES:
        out.append(f"'status' must be one of {STATUSES}")
    if not rec.get("owner"):
        out.append("'owner' is required")
    loc = rec.get("location")
    if not isinstance(loc, dict) or "lat" not in loc or "lon" not in loc:
        out.append("'location' needs lat and lon")
    else:
        _path([[loc["lat"], loc["lon"]]], "location", 1, out)
    _date(rec.get("start"), "start", n, out)
    _date(rec.get("expected_end"), "expected_end", n, out)
    if rec.get("site") is not None:
        _path(rec["site"], "site", 3, out)
    elif rec.get("status") == "under_construction" and rec.get("area") == "pilot":
        out.append("a project being built in the area needs its 'site' (outline of the fence)")
    today = rec.get("today")
    if today is not None:
        _num(today.get("cranes"), "today.cranes", n, out, 0, 30)
        _num(today.get("progress"), "today.progress", n, out, 0, 1)
    for i, b in enumerate(rec.get("buildings") or []):
        at = f"buildings[{i}]"
        _text(b.get("name"), f"{at}.name", out)
        _path(b.get("outline"), f"{at}.outline", 3, out)
        _origin(b.get("outline_from") or {}, f"{at}.outline_from", n, out)
        if b.get("height_m") is None:
            out.append(f"'{at}.height_m' is required (an estimate will do)")
        _num(b.get("height_m"), f"{at}.height_m", n, out, 2, 120)
        _num(b.get("floors"), f"{at}.floors", n, out, 1, 40)
        _num(b.get("progress"), f"{at}.progress", n, out, 0, 1)
        if b.get("use") not in USES:
            out.append(f"'{at}.use' must be one of {USES}")
    for i, ln in enumerate(rec.get("lines") or []):
        at = f"lines[{i}]"
        if ln.get("kind") not in LINE_KINDS:
            out.append(f"'{at}.kind' must be one of {LINE_KINDS}")
        _path(ln.get("path"), f"{at}.path", 2, out)
        _origin(ln.get("path_from") or {}, f"{at}.path_from", n, out)
        for s in ln.get("stops") or []:
            _path([[s.get("lat"), s.get("lon")]], f"{at}.stops", 1, out)
    fx = rec.get("effects")
    if not isinstance(fx, dict):
        out.append("'effects' is required")
        return out
    _num(fx.get("happiness_radius_m"), "effects.happiness_radius_m", n, out, 0, 20000)
    _num(fx.get("happiness_delta"), "effects.happiness_delta", n, out, -20, 20)
    for i, c in enumerate(fx.get("network_changes") or []):
        _text(c, f"effects.network_changes[{i}]", out)
    for i, t in enumerate(fx.get("figures") or []):
        _text(t.get("what"), f"effects.figures[{i}].what", out)
        _num(t, f"effects.figures[{i}]", n, out)
        if not t.get("unit"):
            out.append(f"'effects.figures[{i}].unit' is required")
    return out


def check_mood_factor(rec: dict) -> list[str]:
    """What makes people happier or not: a study's finding and the game's weight (an estimate)."""
    out: list[str] = []
    n = len(rec.get("sources") or [])
    _text(rec.get("name"), "name", out)
    _text(rec.get("summary"), "summary", out)
    _two_sources(rec, out)
    if rec.get("factor") not in MOODS:
        out.append(f"'factor' must be one of {MOODS}")
    if not rec.get("measure"):
        out.append("'measure' is required: what is measured, with its unit")
    for i, f in enumerate(rec.get("findings") or []):
        _text(f.get("what"), f"findings[{i}].what", out)
        _num(f, f"findings[{i}]", n, out)
        if not f.get("unit"):
            out.append(f"'findings[{i}].unit' is required")
    w = rec.get("weight")
    if not isinstance(w, dict) or w.get("estimate") is not True:
        out.append("'weight' must be {none_at, full_at, points, estimate: true}")
    else:
        for k in ("none_at", "full_at", "points"):
            if not isinstance(w.get(k), int | float):
                out.append(f"'weight.{k}' must be a number")
    return out


def check_age_group(rec: dict) -> list[str]:
    """Residents of a district by age and household; `shares` of one table add up to 1."""
    out: list[str] = []
    n = len(rec.get("sources") or [])
    _text(rec.get("name"), "name", out)
    if not rec.get("district"):
        out.append("'district' is required")
    if rec.get("confidence") not in ("high", "medium", "low"):
        out.append("'confidence' must be high, medium or low")
    for key in ("ages", "households", "activity"):
        t = rec.get(key)
        if t is None:
            continue
        shares = t.get("shares")
        if not isinstance(shares, dict) or not shares:
            out.append(f"'{key}.shares' must be a mapping")
            continue
        total = sum(v for v in shares.values() if isinstance(v, int | float))
        if abs(total - 1) > 0.01:
            out.append(f"'{key}.shares' add up to {total:.3f}, not 1")
        if t.get("year") is None:
            out.append(f"'{key}.year' is required")
        _origin(t, key, n, out)
    if rec.get("ages") is None:
        out.append("'ages' is required")
    return out


def check_first_names(rec: dict) -> list[str]:
    """First names of a generation, for the invented passers-by; one word each, so never a surname."""
    out: list[str] = []
    _text(rec.get("name"), "name", out)
    born = rec.get("born")
    if not (isinstance(born, list) and len(born) == 2 and born[0] < born[1]):
        out.append("'born' must be [from, to]")
    for key in ("women", "men"):
        names = rec.get(key)
        if not isinstance(names, list) or len(names) < 8 or len(set(names)) != len(names):
            out.append(f"'{key}' must list at least 8 different names")
        elif any(not isinstance(n, str) or not n.isalpha() for n in names):
            out.append(f"'{key}' holds first names only, one word each")
    if not rec.get("estimate"):
        out.append("'estimate: true' is required")
    return out
