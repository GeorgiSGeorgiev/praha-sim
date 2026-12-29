"""The small things by square (pack/near.py): nothing lost, nothing twice, each in its square."""

import json

import numpy as np

from prague_pipeline.pack import near
from prague_pipeline.pack.squares import square_of


def test_all_rows_come_back_from_the_squares(tmp_path):
    f = {
        "benches": [[10.5, -3.0, 1], [-0.1, 5, 2]],
        "bins": [[999.9, 0, 3]],
        "lamps": [[1000, 0, 4]],
        "picnics": [],
    }
    e = {"entrances": [[10, -5, 7]]}
    for name, doc in (("furniture", f), ("entrances", e)):
        (tmp_path / f"{name}.json").write_text(json.dumps(doc))
    idx = {"globals": {"furniture": "furniture.json", "entrances": "entrances.json"}}
    near.publish(tmp_path, idx)
    got: dict[str, list] = {}
    for q in idx["near"]["squares"]:
        doc = json.loads((tmp_path / "near" / f"{q}.json").read_text())
        for lists in doc.values():
            for key, rows in lists.items():
                got.setdefault(key, []).extend(rows)
                for r in rows:
                    assert square_of(np.array([r[0] * 100]), np.array([r[1] * 100]))[0] == q
    for key in ("benches", "bins", "lamps"):
        assert sorted(got[key]) == sorted(f[key])
    assert got["entrances"] == e["entrances"]
    assert json.loads((tmp_path / "seats.json").read_text())["benches"] == f["benches"]
