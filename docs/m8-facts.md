# Facts for M8: projects, moods, ages

The format of three curated files, checked by `pipeline/prague_pipeline/content/construction.py`. The general rules are in the
`curate-facts` skill.

- A number is `{ value: 27.5, source: 0 }` (index into `sources`) or `{ value: 27.5, estimate: true }`, or null.
- Outlines and paths are lists of `[lat, lon]`.
- Two sources per record, or `confidence: low` with a `note` that says why.

```yaml
# data/curated/constructions.<batch>.yaml
- id: con-masaryk-station
  name: { cs: "…", en: "…" }
  left_out: "…"                     # only for a project not shown in the game: why
  area: pilot                       # pilot (inside 14.385–14.460 E, 50.060–50.110 N) | overview
  kind: station                     # buildings | tram | station | road | metro | bridge
  location: { lat: 50.0, lon: 14.4, osm: "way/…" }   # or wikidata; the middle of the project
  district: "Praha 1"
  status: under_construction        # planned | under_construction | completed
  start: { value: "2024-03", source: 0 }        # null if unknown
  expected_end: { value: "2027", source: 0 }
  owner: "Správa železnic"
  summary: { en: "…", cs: "…" }     # own words, ≤ 300 characters; before and after too
  before: { en: "…", cs: "…" }      # what is there today
  after: { en: "…", cs: "…" }       # what will be there
  site: [[50.0, 14.4], …]           # outline of what is fenced off today; null if nothing is
  today: { cranes: { value: 2, estimate: true }, progress: { value: 0.4, estimate: true } }   # progress of the visible shell, 0–1
  buildings:                        # the main new volumes, simplified (our own massing, no copied design)
    - name: { cs: "…", en: "…" }
      outline: [[50.0, 14.4], …]
      outline_from: { source: 1 }   # or { estimate: true }
      height_m: { value: 27, source: 0 }
      floors: { value: 7, source: 0 }
      use: office                   # office residential culture transport retail mixed school hotel
      deck: true                    # only: stands on columns over railway tracks
      progress: { value: 0.5, estimate: true }
  removes: ["way/…"]                # OSM buildings that go for it, if any
  lines:                            # kinds: track road tunnel bridge metro street
    - kind: track
      name: { cs: "…", en: "…" }
      path: [[50.0, 14.4], …]
      path_from: { source: 1 }      # or { estimate: true }
      stops: [{ name: "…", lat: 50.0, lon: 14.4 }]
  effects:
    happiness_radius_m: { value: 400, estimate: true }
    happiness_delta: { value: 3, estimate: true }        # −20 to 20 points, once finished
    network_changes: [{ en: "…", cs: "…" }]
    figures: [{ what: { en: "…", cs: "…" }, value: 27000, unit: "vehicles/day", source: 2 }]   # published forecasts
  sources: [{ url: "…", title: "…", accessed: 2026-12-25 }]
  verified: 2026-12-25
  confidence: medium

# data/curated/mood_factors.<batch>.yaml
- id: mood-noise
  factor: noise                     # jam noise air transit green school doctor stop rent flood event site finished price
  name: { cs: "…", en: "…" }
  summary: { en: "…", cs: "…" }     # what the research says, own words
  measure: "Lden at the facade, dB"
  findings: [{ what: { en: "…", cs: "…" }, value: 53, unit: "dB Lden", source: 0 }]
  weight: { none_at: 53, full_at: 75, points: -12, estimate: true }   # 0 points at none_at, all of them at full_at
  sources: [{ url: "…", title: "…", accessed: 2026-12-25 }]
  verified: 2026-12-25
  confidence: medium

# data/curated/age_groups.<batch>.yaml: one record per district (Praha 1, 2, 3, 5, 7, 8) and one for the city ("Praha")
- id: ages-praha-1
  district: "Praha 1"
  name: { cs: "…", en: "…" }
  ages: { shares: { "0-5": 0.05, "6-14": 0.08, "15-19": 0.04, "20-29": 0.13, "30-44": 0.26, "45-64": 0.26, "65-79": 0.14, "80+": 0.04 }, year: 2021, source: 0 }
  households: { shares: { "1": 0.4, "2": 0.3, "3": 0.15, "4+": 0.15 }, year: 2021, source: 0 }   # persons in it, share of households
  activity: { shares: { employed: 0.5, pupil_student: 0.12, pensioner: 0.2, child: 0.08, other: 0.1 }, year: 2021, source: 0 }
  sources: [{ url: "…", title: "…", accessed: 2026-12-25 }]
  verified: 2026-12-25
  confidence: high
```

The numbers in the examples are made up to show the format.
