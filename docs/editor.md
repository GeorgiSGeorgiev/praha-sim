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
| Spawn vehicle | Click near a road. The chosen vehicle appears on the nearest road within 40 m, if there is room. |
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

## Not yet (next steps)

- Buildings do not follow edited ground. Raising the terrain under a building buries its base.
- Rails, roads, bridges, tunnels, tubes and metro can be inspected (graphs) but not yet edited. These need edits to `network.bin` and `transit.bin` geometry, applied in the sim worker as well as in the tile ribbons.
- Walls and facade panels (kit pieces): add, delete or swap per building.
- A direct "publish" from the browser would need a GitHub token. For now it is export and commit.
