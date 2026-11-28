# Licences, attribution and disclaimers

Praha Sim is a **non-commercial, educational fan project**: a simulation of the city of Prague that you can play in a web browser. This page explains, as honestly and plainly as we can, what you may do with each part of the project.

> **Not legal advice.** This page is a plain-language summary. Where it and a licence text disagree, the licence text applies. If you plan any commercial use, ask a lawyer.

## 1. Summary
| Part | Where | Licence | Commercial use allowed? |
|---|---|---|---|
| Source code (game, simulation, pipeline, scripts, workflows) | `web/`, `pipeline/`, `.github/`, `.claude/` | [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) (see `LICENSE`) | **No** |
| Our own original creative content (3D models, textures, UI art, sounds, written descriptions and info-panel texts) | `web/assets/`, the text fields in `data/curated/`, `docs/` | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) | **No** |
| Map data derived from OpenStreetMap (part of the generated data and of curated coordinates and IDs) | generated `web/public/data/` on the website; OSM-derived fields in `data/curated/` | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | **Yes**, under ODbL. We cannot restrict this (see §3). |
| Data from Czech public institutions (IPR Praha, ČÚZK, ČSÚ, PID/ROPID) | generated data | Their own open licences (CC BY), see `ATTRIBUTION.md` | **Yes**, under their terms |
| Third-party code libraries | `web/node_modules`, Python packages | Their own licences (mostly MIT, BSD, Apache-2.0), listed in `THIRD_PARTY_NOTICES` produced at build time | Per each licence |
| Third-party photos (e.g. Wikimedia Commons) shown in info cards and the gallery | linked or bundled per item | Per-file licence, shown next to each image and in `ATTRIBUTION.md` | Per each licence |
| Textures from CC0 libraries (e.g. ambientCG, Poly Haven) | `web/assets/` | CC0 1.0 | Yes |
| Fonts | `web/assets/fonts/` | SIL Open Font License 1.1, or as stated per font | Per licence |

## 2. Code: PolyForm Noncommercial 1.0.0
- You may use, copy, modify and share the code for any **non-commercial** purpose: personal use, study, teaching, research, hobby projects, and use by charities, educational or public institutions as the licence defines.
- You may **not** sell it, sell access to it, or use it in a commercial product or service.
- This is a *source-available* licence. It is **not** an "open source" licence in the OSI sense, and we say so to avoid any confusion.
- Keep the `Required Notice:` line and the licence text (or its URL) when you share the code.

## 3. Data: what we can and cannot restrict
The game is built on open data, and those licences come first:
- **OpenStreetMap data** is © OpenStreetMap contributors and available under the **Open Database License (ODbL) 1.0**. Any database we derive from it, including the OSM-derived parts of the generated map tiles, is also published under ODbL.
  - ODbL **allows commercial use**, and its share-alike rule means we **cannot add a "non-commercial" condition** to that data. Our non-commercial terms therefore cover our code and our own creative content, not the OSM-derived data.
  - If you reuse the generated data, you must give attribution ("© OpenStreetMap contributors") and keep derived databases under ODbL.
- **Czech public open data** (IPR Praha, ČÚZK, ČSÚ, PID/ROPID) is used under its providers' open licences (Creative Commons Attribution). The required credits are in `ATTRIBUTION.md` and on the in-game "Data & sources" screen. Where we changed or derived data, we say so.
- The **generated map data combines several sources**, and each part keeps its own licence. If you reuse it, you must comply with all of them.

## 4. Trademarks and affiliation
- This project is **not affiliated with, endorsed by, or connected to** Paradox Interactive, Colossal Order or the game *Cities: Skylines*. That game inspired the genre feel; we use no names, logos, assets or code from it. "Cities: Skylines" is a trademark of its owner.
- Names of real companies, shops, brands, transport operators (e.g. DPP, PID), institutions and public bodies appear **only as plain text to identify real places**, as on any map. **No logos** are used. No affiliation or endorsement is implied.
- Some real objects are popularly nicknamed after fictional characters (for example the "R2-D2" ventilation shaft in Folimanka park). We mention the nickname factually and model the object in simplified form. All character rights stay with their owners.

## 5. Respecting other people's work
- **No copied text.** Descriptions are written by us. Sites such as Atlas Obscura, Wikipedia or travel guides may have inspired *what* we include; their texts are not reproduced. Every fact links to its sources.
- **Street art and public artworks** remain the work of their artists. In the game we show a simplified placeholder and the artist's name, plus a link. We do **not** reproduce the artwork as a texture. A photo appears only if it has a compatible licence and is credited to its author.
- **Audio:** we do not use recordings of real public-transport announcements or other copyrighted recordings. Stop announcements are generated by text-to-speech. Any bundled voice has its licence checked and credited.
- **Rights holders:** if you believe something in this project infringes your rights, please open an issue in the repository. We will review it and remove the material promptly if needed.

## 6. Accuracy disclaimer
- Praha Sim is a **game and a learning tool**, not an official or authoritative source.
- Many values are **estimates** (for example the number of residents in an individual building, or a building's construction era). The game labels estimates as estimates and shows sources and verification dates where it can.
- Traffic, floods, fires and other events are **simplified simulations**. **Do not use this project** for navigation, emergency planning, flood-risk assessment, property decisions or any safety-relevant purpose. For flood risk, see the official flood maps of the City of Prague and the Czech authorities.
- All software and data are provided **"as is", without warranty of any kind**, to the extent permitted by law (see the licence texts).

## 7. Privacy
- The game runs in your browser. It has **no tracking, no analytics and no advertising cookies**.
- Settings and your collectible progress are stored only locally (browser `localStorage`).
- The optional "Live Prague" mode uses **your own** Golemio API key. It stays in your browser and is sent only to the Golemio API.
- Citizens, their names and their posts in the in-game city feed are **fictional and randomly generated**. Any resemblance to real persons is coincidental.
