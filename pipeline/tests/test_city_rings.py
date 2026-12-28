import geopandas as gpd
import pandas as pd
import shapely
from helpers import krovak, square

from prague_pipeline import city_rings
from prague_pipeline.city_rings import rings


def _city():
    """A row of five KÚ of 1 km, two ZSJ each; the area holds the first and half of the second."""
    e, n = krovak(14.4212, 50.0875)
    ku = gpd.GeoDataFrame(
        {"kod": list("ABCDE"), "nazev": list("ABCDE")},
        geometry=[square(e + 1000 * i, n, 1000) for i in range(5)],
        crs="EPSG:5514",
    )
    halves = [shapely.box(e + 500 * i, n, e + 500 * (i + 1), n + 1000) for i in range(10)]
    # (squares of the helper may be centred: take the same frame for both)
    dx = ku.geometry.iloc[0].bounds[0] - e
    dy = ku.geometry.iloc[0].bounds[1] - n
    halves = [shapely.transform(h, lambda c: c + [dx, dy]) for h in halves]
    zsj = gpd.GeoDataFrame(
        {"kod": [str(i) for i in range(10)], "ku_kod": ["ABCDE"[i // 2] for i in range(10)]},
        geometry=halves,
        crs="EPSG:5514",
    )
    people = pd.Series([100 + i for i in range(10)], index=zsj["kod"])
    return ku, zsj, people, shapely.union_all(halves[:3])


def test_rings_complete_what_is_half_built_and_count_everybody_once(monkeypatch):
    monkeypatch.setattr(city_rings, "load_index", lambda: [])
    ku, zsj, people, start = _city()
    r = rings(ku, zsj, people, start)
    assert [list(x.ku["kod"]) for x in r] == [["B"], ["C"], ["D"], ["E"]]
    assert abs(r[0].ku["km2"].iloc[0] - 0.5) < 1e-6 and r[0].ku["residents"].iloc[0] == 103
    assert sum(int(x.ku["residents"].sum()) for x in r) == people.iloc[3:].sum()


def test_a_named_area_comes_a_ring_earlier(monkeypatch):
    monkeypatch.setattr(city_rings, "load_index", lambda: [])
    ku, zsj, people, start = _city()
    r = rings(ku, zsj, people, start, {1: ("C",)})
    assert [list(x.ku["kod"]) for x in r] == [["B", "C"], ["D"], ["E"]]
