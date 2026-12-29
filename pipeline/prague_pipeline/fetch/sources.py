"""Every external source, its pinned version and URL, in one place.

The CI cache key for data/raw is the hash of this file plus fetch/*.json, so bumping a version here
re-downloads only that source. Licences and credits: ATTRIBUTION.md. Verified 2026-11-28.
"""

from __future__ import annotations

import calendar
import datetime as dt

from .common import Remote

# --- ČÚZK RÚIAN (CC BY 4.0, credit "ČÚZK, <year>") -------------------------------------------------
PRAHA_OBEC = "554782"
RUIAN_SHP = Remote(
    f"https://services.cuzk.gov.cz/shp/obec/epsg-5514/{PRAHA_OBEC}.zip",
    f"ruian_shp_{PRAHA_OBEC}.zip",
    pinned=False,  # rolling file, no version in the URL
)
RUIAN_VFR_DATE = "20261031"  # monthly "úplná kompletní" file with building TEA (UKSH)
RUIAN_VFR_URL = "https://vdp.cuzk.gov.cz/vymenny_format/soucasna/{date}_OB_{obec}_UKSH.xml.zip"
RUIAN_CIS_URL = "https://services.cuzk.gov.cz/sestavy/cis/{name}.zip"
RUIAN_CODE_LISTS = (
    "CE_DRUH_KONSTRUKCE",
    "CE_ZPUSOB_VYUZITI_OBJEKTU",
    "CE_ZPUSOB_VYTAPENI",
    "CS_TYP_STAVEBNIHO_OBJEKTU",
    "CE_VYBAVENI_VYTAHEM",
)

# --- ČÚZK DMR 4G, 5 m terrain per SM5 sheet (CC BY 4.0) ------------------------------------------
DMR4G_URL = "https://openzu.cuzk.gov.cz/opendata/DMR4G-TIFF/epsg-5514/{code}.zip"

# --- ČÚZK DMR 5G, bare-earth lidar terrain (TIN, 0.18 m on open ground; CC BY 4.0) ---------------
# The sheets are LAZ point clouds, and Smart App Control blocks the native LAZ readers (lazrs, laszip),
# so the 2 m raster the ČÚZK image service builds from the same TIN is fetched instead, in square
# chunks on a fixed S-JTSK grid (cache names stay the same for every area).
DMR5G_SERVICE = "https://ags.cuzk.gov.cz/arcgis2/rest/services/dmr5g/ImageServer/exportImage"
DMR5G_CELL = 2.0
DMR5G_CHUNK_M = 4000.0  # 2000 px a side (the service allows 15000 x 4100)

# --- IPR Praha (CC BY 4.0, "data base © IPR Praha") ----------------------------------------------
ARCGIS_ITEM_URL = "https://www.arcgis.com/sharing/rest/content/items/{item}/data"
IPR_ARCGIS_OWNER = "opendatapraha"  # only items owned by this account are accepted (fetch-index)
IPR_SHEET_GRID = "https://gs-pub.praha.eu/arcgis/rest/services/map/klad_listu/MapServer/2/query"
IPR_FLOORS = Remote(  # "Podlažnosti" (floors per building part), whole city
    "https://mp.iprpraha.cz/portal/sharing/rest/content/items/5bd5b32174014ffca2fe4bb58ef9b9c2/data",
    "ipr_podlaznosti.zip",
    pinned=False,
)

IPR_BRIDGES_3D = Remote(  # "Mosty 3D / Bridges 3D model": 3D shapefile of every bridge in Prague, CC BY
    ARCGIS_ITEM_URL.format(item="622e66a29f3d459a8dbc57939954db8c"),
    "ipr_mosty_3d_shp.zip",
    size=1739867,
)
IPR_LANDUSE_LAYER = (  # "Současný stav využití území" (ÚAP), whole city, ~180k polygons, CC BY
    "https://mp.iprpraha.cz/arcgis/rest/services/Hosted/URK_CUR_URK_SS_VYUZITIZAKL_P/FeatureServer/0"
)
IPR_LANDUSE_FIELDS = ["objectid", "kod", "zastupna_funkce", "verej_pristup", "forma"]
# "Ortofotomapa Prahy - poslední snímkování (pixel 10 cm)", CC BY 4.0 by its record in the IPR open-data
# catalogue (item 325519f7f44a4172bb0925e217be2ba7, read 2026-12-23); asked for at 0.5 m
IPR_ORTHO_SERVICE = (
    "https://gs-pub.praha.eu/imgs/rest/services/ort/letecke_snimkovani/ImageServer/exportImage"
)
ORTHO_PX_M = 0.5
ORTHO_CHUNK_M = 2000.0  # 4000 px a side (the service allows 15000 x 4100)
IPR_AGE_LAYER = (  # "Stáří zástavby": period of the oldest map a footprint appears on, CC BY 4.0
    "https://mp.iprpraha.cz/arcgis/rest/services/Hosted/URK_CUR_URK_STARIZASTAVBY_P/FeatureServer/0"
)
IPR_AGE_FIELDS = ["objectid", "obdobi", "rok"]
IPR_TREES_LAYER = (  # "Sdílená data o zeleni – vegetační prvky – body" (Jednotná zeleň), CC BY 4.0
    "https://mp.iprpraha.cz/arcgis/rest/services/Hosted/OPK_CUR_OPK_SMZ_VP_B/FeatureServer/0"
)
IPR_TREES_WHERE = "kod_vp = 71"  # coded value 71 = "Strom" (single tree); the layer also holds shrubs, beds
# kod_drevin: 1 conifer, 2 broadleaf, 3 fruit, 4 mixed
IPR_TREES_FIELDS = ["objectid", "kod_drevin", "id_strom"]

# IPR flood layers (M6, 12_flood), CC BY 4.0: flood lines of the Vltava and Berounka at Q5/Q20/Q50/Q100
# (2009 operational maps, no barriers), the observed June 2013 extent and the flood-protection lines.
IPR_FLOOD_LAYERS = {
    "q5": "TIV_CUR_TIV_VDS_ZAPL_VLT_Q5_P",
    "q20": "TIV_CUR_TIV_VDS_ZAPL_VLT_Q20_P",
    "q50": "TIV_CUR_TIV_VDS_ZAPL_VLT_Q50_P",
    "q100": "TIV_CUR_TIV_VDS_ZAPL_VLT_Q100_P",
    "e2013": "TIV_CUR_TIV_VDS_ZAPLAVA_2013_P",
    "ppo": "TIV_CUR_TIV_VDS_PPO_L",  # fields druh, typ (2 = mobile, inferred), navrh_q (100 or 2002)
}
IPR_FLOOD_FIELDS = {"ppo": ["objectid", "druh", "typ", "navrh_q"]}
IPR_FLOOD_QUERY = "ipr_flood v1"  # listed so the CI data/raw cache key changes

# --- OpenStreetMap via Geofabrik (ODbL 1.0, "© OpenStreetMap contributors") ----------------------
OSM_DATE = "261101"  # Geofabrik keeps 1st-of-month extracts for ~3 months, then use `latest`
OSM_BASE = "https://download.geofabrik.de/europe/czech-republic/praha/"

# --- ČSÚ census 2021 (CC BY 4.0, "ČSÚ, SLDB 2021, upraveno") -------------------------------------
CSU_ZSJ = Remote(
    "https://csu.gov.cz/docs/107508/91765d52-c844-dfb1-b086-91b8f1d6e758/"
    "sldb2021_obyv_byt_cob_zsj.csv?version=1.0",
    "sldb2021_obyv_byt_cob_zsj.csv",
)
CSU_MOMC = Remote(
    "https://csu.gov.cz/docs/107508/79c509a0-261c-b4dd-d58d-c05955a24a2c/sldb2021_pohlavi.csv?version=1.0",
    "sldb2021_pohlavi.csv",
)

# --- PID / ROPID GTFS (CC BY 4.0, credit "PID / ROPID"; changed: cut to the area, deduplicated) ----
# Rolling daily feed for all of Central Bohemia (~52 MB). The cached copy is used until this date is
# bumped: bumping it changes the hash of this file, hence the CI data/raw cache key, and a re-download.
PID_GTFS_SNAPSHOT = "2026-12-02"
PID_GTFS = Remote("https://data.pid.cz/PID_GTFS.zip", "PID_GTFS.zip", pinned=False)


def _month_ends_after(date: str, today: dt.date) -> list[str]:
    y, m = int(date[:4]), int(date[4:6])
    out: list[str] = []
    for _ in range(12):
        m += 1
        if m > 12:
            y, m = y + 1, 1
        end = dt.date(y, m, calendar.monthrange(y, m)[1])
        if end > today:
            break
        out.append(end.strftime("%Y%m%d"))
    return out


def ruian_vfr(today: dt.date | None = None) -> list[Remote]:
    """Pinned month-end file first, then newer month-ends (older files leave the server)."""
    dates = [RUIAN_VFR_DATE, *_month_ends_after(RUIAN_VFR_DATE, today or dt.date.today())]
    return [
        Remote(RUIAN_VFR_URL.format(date=d, obec=PRAHA_OBEC), f"{d}_OB_{PRAHA_OBEC}_UKSH.xml.zip")
        for d in dates
    ]


def ruian_code_list(name: str) -> Remote:
    return Remote(RUIAN_CIS_URL.format(name=name), f"{name}.zip", pinned=False)


def dmr4g(code: str) -> Remote:
    return Remote(DMR4G_URL.format(code=code), f"{code}.zip")


def dmr5g_chunk(west: float, south: float) -> Remote:
    """One DMR 5G chunk: DMR5G_CHUNK_M square with its south-west corner at (west, south), Float32."""
    px = int(DMR5G_CHUNK_M / DMR5G_CELL)
    q = (
        f"bbox={west:.0f},{south:.0f},{west + DMR5G_CHUNK_M:.0f},{south + DMR5G_CHUNK_M:.0f}"
        f"&bboxSR=5514&imageSR=5514&size={px},{px}&format=tiff&pixelType=F32&noData=-9999"
        "&interpolation=RSP_BilinearInterpolation&f=image"
    )
    return Remote(f"{DMR5G_SERVICE}?{q}", f"dmr5g_{west:.0f}_{south:.0f}_raw.tif", pinned=False)


def ipr_3d(sheet: str, item: str, size: int | None) -> Remote:
    return Remote(ARCGIS_ITEM_URL.format(item=item), f"BD3_{sheet}_shp.zip", size=size)


def osm() -> list[Remote]:
    pinned = f"praha-{OSM_DATE}.osm.pbf"
    return [
        Remote(OSM_BASE + pinned, pinned, md5_url=OSM_BASE + pinned + ".md5"),
        Remote(
            OSM_BASE + "praha-latest.osm.pbf",
            "praha-latest.osm.pbf",
            pinned=False,
            md5_url=OSM_BASE + "praha-latest.osm.pbf.md5",
        ),
    ]


def ipr_landuse(bbox_5514: tuple[float, float, float, float]) -> tuple[Remote, Remote]:
    """(paged GeoJSON query for the bbox, layer metadata with the land-use code names)."""
    import hashlib

    from .arcgis import query_url

    url = query_url(IPR_LANDUSE_LAYER, bbox_5514, IPR_LANDUSE_FIELDS)
    tag = hashlib.sha1(url.encode()).hexdigest()[:10]
    return (
        Remote(url, f"ssvu_{tag}.geojson", pinned=False),
        Remote(f"{IPR_LANDUSE_LAYER}?f=json", "ssvu_layer.json", pinned=False),
    )


# Memorial trees of the state register, AOPK ČR open data, CC BY 4.0; the city's box
MEMORIAL_TREES = Remote(
    "https://gis.nature.cz/arcgis/rest/services/Aplikace/Opendata/MapServer/30/query?where=1%3D1"
    "&geometry=14.33,50.03,14.52,50.14&geometryType=esriGeometryEnvelope&inSR=4326"
    "&spatialRel=esriSpatialRelIntersects&outFields=NAZEV,KOD&outSR=4326&f=geojson",
    "memorial_trees.geojson",
    pinned=False,
)


def ipr_trees(bbox_5514: tuple[float, float, float, float]) -> Remote:
    """Paged GeoJSON query of IPR tree points (kod_vp = 71) in the bbox."""
    import hashlib

    from .arcgis import query_url

    url = query_url(IPR_TREES_LAYER, bbox_5514, IPR_TREES_FIELDS, where=IPR_TREES_WHERE)
    tag = hashlib.sha1(url.encode()).hexdigest()[:10]
    return Remote(url, f"trees_{tag}.geojson", pinned=False)


def ipr_age(bbox_5514: tuple[float, float, float, float]) -> Remote:
    """Paged GeoJSON query of IPR building periods in the bbox (era/ipr_age.py)."""
    import hashlib

    from .arcgis import query_url

    url = query_url(IPR_AGE_LAYER, bbox_5514, IPR_AGE_FIELDS)
    tag = hashlib.sha1(url.encode()).hexdigest()[:10]
    return Remote(url, f"age_{tag}.geojson", pinned=False)


def ipr_ortho(bbox_5514: tuple[float, float, float, float]) -> dict[tuple[float, float], Remote]:
    """Chunks of the IPR colour orthophoto covering the bbox, by their south-west corner on a fixed
    S-JTSK grid (stable cache names): roof colours only (facade/roof_photo.py), never published."""
    px = int(ORTHO_CHUNK_M / ORTHO_PX_M)
    e0, n0, e1, n1 = (int(v // ORTHO_CHUNK_M) for v in bbox_5514)
    out = {}
    for w, s in (
        (e * ORTHO_CHUNK_M, n * ORTHO_CHUNK_M) for n in range(n0, n1 + 1) for e in range(e0, e1 + 1)
    ):
        q = (
            f"bbox={w:.0f},{s:.0f},{w + ORTHO_CHUNK_M:.0f},{s + ORTHO_CHUNK_M:.0f}&bboxSR=5514&imageSR=5514"
            f"&size={px},{px}&format=jpg&compressionQuality=85&interpolation=RSP_BilinearInterpolation&f=image"
        )
        out[w, s] = Remote(f"{IPR_ORTHO_SERVICE}?{q}", f"ort_{w:.0f}_{s:.0f}.jpg", pinned=False)
    return out


def ipr_flood(name: str, bbox_5514: tuple[float, float, float, float]) -> Remote:
    """Paged GeoJSON query of one IPR flood layer (IPR_FLOOD_LAYERS key) for the bbox."""
    import hashlib

    from .arcgis import query_url

    layer = f"https://mp.iprpraha.cz/arcgis/rest/services/Hosted/{IPR_FLOOD_LAYERS[name]}/FeatureServer/0"
    url = query_url(layer, bbox_5514, IPR_FLOOD_FIELDS.get(name, ["objectid"]))
    tag = hashlib.sha1(url.encode()).hexdigest()[:10]
    return Remote(url, f"flood_{name}_{tag}.geojson", pinned=False)


# --- Wikidata (CC0), free public SPARQL endpoint: items with coordinates in the area box ---------
# Query and transport: fetch/wikidata.py (bump its VERSION when the query changes). Listed here so the
# CI cache key for data/raw changes and the new download is cached.
WIKIDATA_QUERY = "fetch/wikidata.py VERSION 1"
IPR_TREES_QUERY = "ipr_trees kod_vp = 71 v1"  # listed so the CI data/raw cache key changes
