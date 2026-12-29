"""What the buildings are, on the built city (run with -m data; user, 2026-12-29): homes keep their windows,
tanks, silos and chimneys have none, nobody lives in a tank, and the rules find hidden uses again."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from prague_pipeline.areas import DATA_BUILD

pytestmark = pytest.mark.data
BUILD = DATA_BUILD / "pilot"
SEEN = Path(__file__).parent / "fixtures" / "use_seen.csv"
MAX_HOMES_LOST_PCT = 1.0  # the user's limit: fewer than 1 in 100 homes changed wrongly
MAX_LEFT_OVER = 5  # people the census puts where only technical buildings stand


@pytest.fixture(scope="module")
def use() -> pd.DataFrame:
    path = BUILD / "13_use" / "use.csv"
    if not path.exists():
        pytest.skip("13_use not built")
    return pd.read_csv(path, keep_default_na=False).set_index("building_id")


@pytest.fixture(scope="module")
def walls(use) -> pd.DataFrame:
    path = BUILD / "05_facade_params" / "facade.csv"
    if not path.exists():
        pytest.skip("05_facade_params not built")
    return pd.read_csv(path, keep_default_na=False).set_index("building_id").reindex(use.index)


def test_homes_keep_their_windows(use, walls):
    homes = use["class"].isin(["home", "uncertain", "other"])
    lost = walls.index[homes & walls["window"].isin(["none", "gates", "door"])]
    # (an era of its own may give a blank wall; a look of ours may not)
    assert not (use.loc[lost, "look"] != "").any(), use.loc[lost].head(10)
    assert (use.loc[homes, "look"] == "").all()


def test_tanks_silos_and_chimneys_have_no_windows(use, walls):
    blank = use["look"] == "blank"
    assert blank.sum() > 50
    got = walls.loc[blank]
    assert (got["window"] == "none").mean() > 0.97, got[got["window"] != "none"].head(10)


def test_nobody_lives_in_tanks_halls_and_sheds(use):
    pop = pd.read_csv(BUILD / "09_population" / "population.csv").set_index("building_id")["population"]
    people = pop.reindex(use.index).fillna(0)
    assert people[use["look"].isin(["blank", "hall", "shed"])].sum() <= MAX_LEFT_OVER


def test_hidden_uses_are_found_again():
    got = json.loads((BUILD / "13_use" / "test1.json").read_text(encoding="utf8"))["summary"]
    assert set(got) == {"use_hidden", "no_registry_record"}
    for name, t in got.items():
        assert t["home"]["n"] > 20_000
        assert t["homes_made_technical_pct"] < MAX_HOMES_LOST_PCT, (name, t)
        assert t["homes_made_outbuilding_pct"] < MAX_HOMES_LOST_PCT, (name, t)


def test_buildings_marked_by_eye(use):
    """200 buildings without a recorded use, marked on the orthophoto before their class was looked at."""
    seen = pd.read_csv(SEEN)
    at = [
        int(np.argmin(np.hypot(use["x"] - a, use["z"] - b)))
        for a, b in zip(seen["x"], seen["z"], strict=True)
    ]
    seen["class"], seen["look"] = use["class"].to_numpy()[at], use["look"].to_numpy()[at]
    print(seen.groupby(["seen", "class", "look"]).size())
    home = seen[seen["seen"] == "home"]
    print(home[home["look"] != ""])
    assert not (home["class"] == "technical").any()
    assert not home["look"].isin(["blank", "hall"]).any()
