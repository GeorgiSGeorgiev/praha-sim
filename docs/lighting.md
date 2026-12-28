# Light by time of day and season

All artistic values are in one commented file, `web/src/render/light-config.ts`. Nothing is keyed on clock time.

## How it works

| Part                                                                                                                                                                                          | File                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Sun position (suncalc, WGS84 of the origin; CET/CEST from the browser's Europe/Prague data)                                                                                                   | `core/sun.ts`, `core/sun-moments.ts`       |
| Curves by sun height, morning/evening, season by day of year; smooth, in linear light                                                                                                         | `render/light-state.ts`                    |
| Applying them to the lights, sky, haze, exposure, every frame                                                                                                                                 | `render/sky.ts`                            |
| Haze in the colour of the sky behind, low mist, grade, highlight roll-off, glints                                                                                                             | `render/air.ts`                            |
| Sky dome with the sun's disc (the same function as the haze, so the two always meet)                                                                                                          | `render/gradient-sky.ts`                   |
| Calm far lines: four looks into every pixel on a graphics card of its own (`?aa=0\|1` forces it); off on the graphics inside a processor, where it costs 9 to 15 ms a picture | `core/gpu.ts` |
| **Off since 2026-12-28 (trails beside towers, stripes in the sky when the light changed fast; the user prefers the flicker).** Steady picture (thin far lines do not flicker): every picture is joined with the ones before, moved to where they belong now; what moves by itself is marked (`moves.ts`) and leaves no trail | `render/steady.ts`, `render/moves.ts`      |
| Soft far shadow edges, shadow cascades                                                                                                                                                        | `render/materials.ts`, `render/shadows.ts` |
| Bloom (quarter size, only when the sun is low or it is dark)                                                                                                                                  | `render/bloom.ts`                          |

- The scene's axes are true north (local Transverse Mercator), so azimuths need no correction.
- Exposure is a fixed curve. There is no automatic exposure or white balance to cancel the warmth.
- Haze is worked out per vertex (a pixel only multiplies and adds). Surfaces of huge triangles (river, the ground
  beyond the map) set the define `HAZE_PIXEL` and do it per pixel.
- Shadow lookups use `textureLod` and are skipped after sunset and on walls turned away from the sun.
- Quality Low has no shadows: a low sun is weakened there (`NO_SHADOW_SUN`), or everything would turn orange at once.
- The sun's shadow map is drawn again in small steps of the sun, at most every 90 ms (near) and 250 ms (far).

## Controls

- `?debug=1`: panel with the date, 16 presets (four days × four moments), a switch per effect and a read-out.
- `?date=2026-10-21&t=17:10`, `?fx=-bloom,-soft` (or `+soft`). Effects: `bloom`, `soft`, `haze`, `glints`, `grade`, `steady` (off by default).
- In the console: `__praha.moment(2026, 10, 21, 'golden')`, `__praha.setEffect('bloom', false)`.

## Checks

- `tests/unit/light-state.test.ts`: sun heights, sunset times and azimuths of three days, no jumps, order of brightness.
- `node tests/visual/light-shots.mjs OUT` (with a preview running): 32 pictures and a sheet per camera.
- `node tests/visual/light-flicker.mjs`: plays the sunset at 1×, 4×, 16× and reports the largest step between frames.
- Frame time against an older build: swap the order of the two builds too; whichever tab opens first can be 5 % slower.

## Leaves

Seasonal leaf colours existed before and switch with the month at midnight. Changing them a little every day would take
a day-of-year uniform in `tiles/tree-look.ts` that mixes two palettes, a per-tree offset so trees turn one by one, and a
cross-fade from crowns to bare branches (two shapes, so both would be drawn during the change). About a day of work.
