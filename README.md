# Praha Sim

A browser-based 3D simulation of **real, present-day Prague**: real streets, buildings and districts, population, public transport, traffic, pedestrians, events, weather and seasons. You can also hunt for curiosities across the city.

> **Status: early development (milestone M0, setup).** Nothing is playable yet. The roadmap is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) §11, and the current state is in [docs/STATUS.md](docs/STATUS.md).

## What it aims to be
- **1:1 geography** built from open data (OpenStreetMap, IPR Praha, ČÚZK, ČSÚ, PID), with buildings styled by their **historical era and district**.
- A **sandbox with interventions**: trigger a fire or a flood, finish a construction project, toggle traffic policies, change the time, weather and season, and watch the city adapt.
- **Sourced facts**: info panels show where each number comes from, and estimates are labelled as estimates.
- It runs in any modern browser and is hosted for free on GitHub Pages.

## Run locally (once the scaffold exists)
```
cd web && npm install && npm run dev
cd pipeline && uv sync && uv run pp.py build --area fixture
```

## Licences, in short
- Code: **PolyForm Noncommercial 1.0.0**. Free for non-commercial use; no reselling. This is source-available, not OSI open source.
- Our own models, textures, texts and sounds: **CC BY-NC-SA 4.0**.
- OpenStreetMap-derived data: **ODbL 1.0**, © OpenStreetMap contributors. Commercial reuse of that data is allowed by the ODbL and cannot be restricted by us.
- Czech open data (IPR Praha, ČÚZK, ČSÚ, PID): CC BY, credited in [ATTRIBUTION.md](ATTRIBUTION.md).

Full details, trademarks, and the accuracy and privacy disclaimers are in [LICENSES.md](LICENSES.md).

**Not affiliated with Paradox Interactive, Colossal Order or *Cities: Skylines*.** This is an independent, educational fan project inspired by the city-builder genre and by [usaciv](https://karpathy.ai/usaciv/).

## Contributing and development
This repository is developed with Claude Code. Project conventions live in [CLAUDE.md](CLAUDE.md), and the reusable skills and agents are in `.claude/`.
