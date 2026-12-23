"""Tune the era scorer on the TRAINING split only (coordinate search over weights and noise terms).

Usage: uv run python -m prague_pipeline.era.tune --area pilot
The objective is the mean accuracy over label sources (balanced, so the many dated new buildings do
not dominate). The test split is evaluated once, at the end, and never used for choosing. Copy the
printed settings into scorer.py (WEIGHTS, PERIOD_NOISE, LEAK_BEFORE).
"""

from __future__ import annotations

import argparse

from ..context import Context
from ..stages import STAGES
from . import build as B
from . import scorer as S

GRID = (0.0, 0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0)
KW_GRID = {
    "period_noise": (0.02, 0.05, 0.1, 0.15, 0.25, 0.4),
    "leak_before": (0.02, 0.05, 0.08, 0.15, 0.25, 0.4),
}
TUNED = (
    "context",
    "storey",
    "floors",
    "roof",
    "party",
    "construction",
    "ruian_period",
    "wd_date",
    "osm_date",
    "ruian_exact",
    "model_new",
    "ipr_age",
    "wd_style",
)


def balanced(lab) -> float:
    return float(lab.groupby(["family", "kind"])["correct"].mean().mean())


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--area", default="pilot")
    ap.add_argument("--passes", type=int, default=2)
    args = ap.parse_args(argv)
    P = STAGES["04_era_classify"].prepare(Context.for_area(args.area))
    train, test = P.lab[~P.lab["test"]], P.lab[P.lab["test"]]

    def run(lab, w, kw):
        *_, post = B.with_context(P.ku, P.feat, P.ev, P.table, P.priors, P.nb, w, **kw)
        return B.evaluate(lab, P.ku, P.feat, P.ev, P.table, P.priors, w, P.nb, post, P.keys, **kw)

    w = dict(S.WEIGHTS)
    kw = {"period_noise": S.PERIOD_NOISE, "leak_before": S.LEAK_BEFORE}
    best = balanced(run(train, w, kw))
    print(f"start: train balanced {best:.3f}")
    for p in range(args.passes):
        for k in TUNED:
            for v in GRID:
                trial = {**w, k: v}
                a = balanced(run(train, trial, kw))
                if a > best + 1e-4:
                    best, w = a, trial
        for k, vals in KW_GRID.items():
            for v in vals:
                trial_kw = {**kw, k: v}
                a = balanced(run(train, w, trial_kw))
                if a > best + 1e-4:
                    best, kw = a, trial_kw
        print(f"pass {p + 1}: train balanced {best:.3f}")
    tr, te = run(train, w, kw), run(test, w, kw)
    print("WEIGHTS =", {k: w[k] for k in S.WEIGHTS} | {k: w[k] for k in w if k not in S.WEIGHTS})
    print("settings =", kw)
    for name, lab in (("train", tr), ("test", te)):
        fk = lab[lab["facade_kit"]]
        print(
            f"{name}: overall {lab['correct'].mean():.3f} (n {len(lab)}), balanced {balanced(lab):.3f}, "
            f"facade buildings {fk['correct'].mean():.3f} (n {len(fk)})"
        )
        print(
            "   ", lab.groupby(["family", "kind"])["correct"].agg(["mean", "size"]).round(3).to_dict("index")
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
