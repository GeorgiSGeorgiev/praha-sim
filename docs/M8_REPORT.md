# M8 report (in progress)

## Part 0: the user's three bugs

### Bug 1. Building windows flicker — solved 2026-12-25

**Cause.** Each house carries a number (its seed) from which the graphics card rolls which windows are lit, curtained or tinted. The card
hands that number to every pixel with a tiny rounding error, and the error changes with the camera. The dice turned the tiny error into
a completely different roll, so windows were lit anew in every frame. NVIDIA cards do this; the Intel chip on which every earlier
check ran returns the exact number, so it was never seen.

**The user's guesses:** lit windows re-rolled: right, though by rounding and not by the simulation. Overlapping surfaces: a small part, on
landmarks far away. Shimmer at a distance: a small part. Bloom and level-of-detail switching: not involved.

**Fix.** Every pixel takes back the exact number first (`facSnap`, `buildings/facade-shader.ts`). Also: seen along a wall, a pixel takes the
mean of many windows; small pieces of landmark models lose contrast before they shrink to a pixel (`landmarks/detail-fade.ts`); the near
plane moves out with height, for finer depth (`camera.ts nearPlane`).

Pixels per million that change visibly under a turn of 1/50 px, which nobody can see (RTX 2070, Medium, 1200 x 675):

| View | Before | After |
|---|---|---|
| Wenceslas Square, near, night / day | 84,721 / 15,259 | 2,017 / 2,074 |
| Old Town, night / day | 53,569 / 5,268 | 4,311 / 4,451 |
| Castle, night | 23,680 | 2,881 |
| Middle distance, night / day | 12,758 / 3,205 | 4,649 / 2,349 |
| Far, night / day | 13,031 / 6,327 | 5,793 / 3,738 |

**What is left** is mostly not windows: outlines of roofs, landmarks, thin twigs and lit shop fronts still crawl a little while the camera
moves, as four samples per pixel allow. Smoother edges would cost frame time.

**Frame time** (UHD 630, Medium, 1080p, mean of two runs each, ms): Old Town night 34.5 → 34.9, Wenceslas night 25.9 → 26.2, Old Town Hall
day 40.1 → 40.5, far day 34.9 → 35.3. The runs of one build differ by up to 1.6.

**Check.** `tests/e2e/view.spec.ts` "windows keep their light while the camera moves" (old build 22,269, new 2,253 to 4,005, limit 9,000), on
every push. In full, on a real card: `node tests/visual/window-flicker.mjs --gpu fast`.
