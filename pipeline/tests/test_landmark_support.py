"""Every landmark piece rests on something (user 2026-12-07: St Vitus had four corner turrets floating
2 m over its main tower). Checked on the curated models, before the renderer clamps anything."""

from prague_pipeline.era.build import load_curated

TOL_M = 0.3


def _v(x):
    if isinstance(x, dict):
        x = x.get("value")
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def _floating() -> list[str]:
    bad = []
    for lm in load_curated("landmark_models"):
        for p in lm.get("parts") or []:
            name = f"{lm.get('id')}: {p.get('name')}"
            body = _v(p.get("body_top_m"))
            tt = p.get("turrets")
            if isinstance(tt, dict) and body is not None:
                base = _v(tt.get("base_m", tt.get("bottom_m")))
                if base is not None and base > body + TOL_M:
                    bad.append(f"{name}: turrets from {base} m over a body ending at {body} m")
            stages = [s for s in p.get("stages") or [] if isinstance(s, dict)]
            for a, b in zip(stages, stages[1:], strict=False):
                ta, fb = _v(a.get("to_m")), _v(b.get("from_m"))
                if ta is not None and fb is not None and fb > ta + TOL_M:
                    bad.append(
                        f"{name}: stage '{b.get('name')}' from {fb} m over '{a.get('name')}' ending {ta} m"
                    )
            if stages and body is not None:
                f0 = _v(stages[0].get("from_m"))
                if f0 is not None and f0 > body + TOL_M:
                    bad.append(f"{name}: first stage from {f0} m over a body ending at {body} m")
    return bad


def test_no_floating_landmark_pieces():
    bad = _floating()
    assert not bad, "\n".join(bad)
