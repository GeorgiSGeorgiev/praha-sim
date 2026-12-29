"""The state's technical map: reading the exchange format, and the small file that is kept of it."""

import numpy as np
import shapely

from prague_pipeline.fetch import dtm

FENCE = """<p:ZaznamObjektuRefV><atr:IDEditora>someone</atr:IDEditora>
<atr:UrovenUmisteniObjektuZPS>{level}</atr:UrovenUmisteniObjektuZPS><atr:DruhPlotu>{sub}</atr:DruhPlotu>
<cmn:Linie3D><gml:LineString><gml:posList>{pos}</gml:posList></gml:LineString></cmn:Linie3D></p:ZaznamObjektuRefV>"""
AREA = """<z:ZaznamObjektuRefV><atr:UrovenUmisteniObjektuZPS>0</atr:UrovenUmisteniObjektuZPS><cmn:Plocha2D>
<gml:Polygon><gml:exterior><gml:posList>0 0 10 0 10 10 0 10 0 0</gml:posList></gml:exterior>
<gml:interior><gml:posList>4 4 6 4 6 6 4 6 4 4</gml:posList></gml:interior></gml:Polygon></cmn:Plocha2D>
<cmn:Obvod3D><gml:posList>9 9 9 8 8 8</gml:posList></cmn:Obvod3D></z:ZaznamObjektuRefV>"""


def _name(t):
    return f'<p:ObjektovyTypNazev code_base="1">{t}</p:ObjektovyTypNazev>\n'


def test_records_across_blocks_without_other_types_and_levels():
    doc = (
        _name("plot")
        + FENCE.format(level=0, sub=2, pos="-1.5 2 300 -1.5 9.25 301")
        + FENCE.format(level=1, sub=2, pos="0 0 1 5 5 1")  # on a bridge
        + _name("les")
        + FENCE.format(level=0, sub=1, pos="0 0 1 1 1 1")  # another type
    ).encode()
    blocks = iter([doc[i : i + 97] for i in range(0, len(doc), 97)])
    rows = dtm.records(blocks, dtm.LINES, False)
    assert [(k, s, g.wkt) for k, s, g in rows] == [(1, 2, "LINESTRING (-1.5 2, -1.5 9.25)")]


def test_areas_keep_their_holes_and_come_back_from_the_file():
    rows = dtm.records(iter([(_name("zahrada") + AREA + AREA).encode()]), dtm.AREAS, True)
    assert len(rows) == 2 and rows[0][0] == 32 and rows[0][2].area == 96
    z = {f"areas_{k}": v for k, v in dtm.pack(rows).items()}
    back = dtm.unpack(z, "areas_")
    assert list(back["kind"]) == [32, 32] and np.allclose(back.geometry.area, 96)
    lines = [(1, 99, shapely.LineString([(-744702.51, -1042410.82), (-744700.5, -1042400.0)]))]
    z = {f"lines_{k}": v for k, v in dtm.pack(lines).items()}
    assert shapely.equals_exact(dtm.unpack(z, "lines_").geometry[0], lines[0][2], 0.006)
