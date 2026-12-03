# World editor

Open the site with `?edit` (for example `https://<pages-url>/?edit`). This adds the **World editor** panel on the left.

## Tools

| Tool | What it does |
|---|---|
| Inspect | Click anywhere to see the ground height and the building id under the cursor. Left-drag still pans the camera. |
| Raise, Lower ground | Hold the left button to paint. Each dab moves the ground by *Height per dab* at the centre of the brush, easing to nothing at its edge. |
| Smooth ground | Pulls the ground towards the plane that best fits the terrain under the brush. Slopes are kept and bumps go. |
| Level ground | Pulls the ground towards the height where the drag started. |
| Remove, Restore building | Click a building. |
| Building wider, narrower, taller, lower | Click a building. Each click scales its footprint by 10 % about its centre, or its height by 15 %. |
| Building look | Click a building. The panel shows its facade and lets you change it. **Era and style:** pick an era (and a style variant, if the loaded buildings of that era have several), then *Take the look of a nearby building of this era*: the windows, bay width, ornament, facade pieces and colours are copied from a real building of that era in the loaded tiles, with the floor count closest to yours. **Facade pieces:** cornice, string course, window surrounds, sills, iron balconies, loggias, pediments, pilasters, chimneys, entrance canopy. **Windows**, **ground floor** (shops, carriage portal, arcade…), **corner** (oriel, turret…), **ornament** 0–7, and **wall, trim and roof colours**. Pieces show within the LOD0 kit radius; windows and colours show at every distance. |
| Copy look, Paste look | Copy a building's look, then click others to give them the same look. |
| Cut passage, Remove passage | Click a building's wall. A passage (width and height are set in the panel) runs straight through the building, at right angles to that wall, to the opposite wall. Both walls get an opening, and the tunnel gets side walls and a ceiling. The ground-floor shop and door pieces of those walls are left out. |
| Hang painting, Remove painting | Pick a picture from the library, a shape (rectangle, oval, arched, round, octagon), a frame (none, gilded, dark wood, stone) and a size, then click a wall. The pictures are generated in the app (`render/art/painting-gen.ts`) in the manner of old paintings: landscapes, seascapes, still lifes, portraits, river views and flowers. None is a copy of a real work. Paintings dissolve out beyond about 400 m. |
| Spawn vehicle | Click near a road. The chosen vehicle appears on the nearest road within 40 m, if there is room. |
| Draw road, tram track, railway | Click to add points. Double-click or Enter finishes, Backspace removes the last point, Esc cancels. Points snap to nearby drawn roads and tracks. A drawn road's ends also snap to the car network within 9 m: to a junction, or onto a road, which is split there. *Road type* sets the class and width. Main to service roads are driven by cars; pedestrian streets and footpaths are only drawn. |
| Move road/track point | White dots mark the points of roads and tracks near the cursor. Drag one. Where you drop it, it snaps to a nearby point or line, so a track or road can be attached to another. Cars follow a moved road. |
| Cut road/track | The stretch under the cursor is highlighted in red. A click removes it between its junctions; cars stop using it. Railways and metro are not in the car network: their drawn line is cut between its junctions within the tile. |
| Movement graphs | Draws the networks the simulation moves on within 700 m of the view, through buildings and terrain. Roads: two-way yellow, one-way orange. Tram tracks red, tunnels purple, bridges blue. Walkways: cyan, crossings white, steps green. |

The right button still rotates the view and the wheel still zooms. *Undo* steps back through your edits, and *Back to published* drops your draft.

## Making edits live

1. While you edit, the draft is kept in your browser (localStorage).
2. **Export edits** downloads `world-edits.json`.
3. Commit that file as `web/public/edits/world-edits.json`.
4. The next GitHub Pages deploy applies it for every visitor. Visitors without `?edit` see only the published file.

**Import edits** loads a file back into the editor.

## How it works

- `web/src/edits/model.ts`: the document (terrain strokes, building edits) and the pure functions that apply it.
- `web/src/edits/store.ts`: the draft, undo, import and export.
- The tile mesh workers (`render/worker/mesh-worker.ts`) apply the edits to every tile they build. So ground, roads, trees and buildings stay consistent, and edited tiles cross-fade to their new mesh.
- Strokes are pointwise, so neighbouring tiles agree at their borders.
- `render/editor/controller.ts`: the tools.
- `render/editor/graph-overlay.ts`: the graph lines.
- The `spawn` simulation command: `sim/traffic/window.ts` `spawnNear`.
- Roads and tracks:
  - `web/src/edits/lines.ts`: the line edits (move, cut, add), applied to every tile's drawn lines. Added lines are clipped to each tile.
  - `web/src/sim/data/edit-network.ts`: the same edits applied to the car network. A cut edge is flagged closed. Drawn roads and split pieces are appended, so the published edge indices and their macro flows stay valid; a split piece keeps its road's flows.
  - The sim worker gets the edits as an `edits` message and rebuilds traffic: every car is removed and refilled, and the junctions, signals, signal heads and signalled crossings are rebuilt.
  - `render/editor/line-tool.ts`: the tools.
- Buildings:
  - A look edit overrides bytes of the building's facade record (`BuildingEdit.f`, offsets in docs/schemas.md "Facade record"). Floors, storey heights, typology and seed stay, so storeys still follow the real height. A taller or lower building gets more or fewer storeys.
  - Passages (`WorldEdits.passages`) are cut by the mesh workers (`render/worker/passage.ts`, `massing.ts`).
  - Paintings (`WorldEdits.art`) are one instanced mesh on the main thread (`render/art/paintings.ts`).
  - `render/editor/building-tools.ts`, `facade-tool.ts` and `ui/BuildingEditor.tsx`: the tools and their panel.

## Not yet (next steps)

- Buildings do not follow edited ground. Raising the terrain under a building buries its base.
- Roads and tracks: limits of the first version.
  - A drawn road joins others only at its ends. Where it crosses a road in between, it passes over it without a junction.
  - New roads lie on the ground: no bridges or tunnels yet, and no sidewalks for people.
  - Trams and trains keep their timetable routes (`transit.bin`). A new tram track is drawn but has no service, and a cut track does not stop the trams on it.
  - Bridges, tunnels, tubes and metro can be inspected (graphs) but not yet edited.
- Buildings: limits of the first version.
  - Passages are straight and at ground level. People do not walk through them yet: the pedestrian graph is unchanged.
  - Facade pieces are switched on or off for the whole building, not placed one by one.
- A direct "publish" from the browser would need a GitHub token. For now it is export and commit.
