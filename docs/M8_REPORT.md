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

### Bug 2. Pedestrians wiggle and flicker while walking — solved 2026-12-25

**Cause.** Three things together:
1. The step aside for others (`passing.ts`) looked only at the nearest person and chose its side anew every other tick: right, left, right.
   It was at work in about nine of ten zigzags.
2. The drawn body was pulled to its point on the path and turned to wherever it had just moved, 95 % of the way within a tenth of a
   second. There was no limit on turning or acceleration, so every small change beside the way became a visible twitch.
3. The legs swung at one pace whatever the speed, and stopped in mid-step when somebody stood for a moment. This is the separate
   animation problem.

**The user's guesses:** the avoidance between pedestrians: right, the main cause. How paths are made and followed: the paths are fine, the
following was the second cause.

**Fix.** One walking model instead of layers (`sim/peds/walking.ts`, `avoid.ts`): people walk the way they face, with limited turning
(2.2 rad/s) and acceleration, after a point a little ahead of them. They predict where others will be up to 3 seconds ahead, choose the
cheapest small change of direction or pace, keep the side they chose until they are past, then drift back to their line. In dense crowds they
slow down or wait. Round a car or a wall they keep going the same way round. The legs follow the real speed (`render/agents/gait.ts`).

Twelve places on the real map, 13:00, per person and minute of walking (`pedwiggle.ts`):

| | Before | After |
|---|---|---|
| Sudden turns (over 25° in a tenth of a second) | 6.7 to 36.6 | **0** everywhere |
| Turns left and right again (12° or more each, within 1.5 s) | 14.6 to 79.8 | 1.1 to 4.8 |
| Jolts (over 6 m/s²) | 16 to 48 | 0.3 to 2.6 |
| Two people nearer than 0.35 m (seconds) | 0.01 to 0.46 | 0 to 0.2 |

**What is left.** Walking round somebody is one turn out and one back, so the second row cannot be zero. At 4× and 16× speed a tick is 0.4 and
1.6 s long, and turns look quicker. At some outside stairs, e.g. (-900, -500), people still walk through the edge of a wall now and then (5 cases before,
7 after, in about as long a run). A person who sits down still changes from walking to sitting at once, as before.

**Frame time** (UHD 630, Medium, 1080p, 13:00, mean of two runs each, ms): Old Town Square 40.8 → 41.2, bridge tower 37.0 → 37.1, Wenceslas Square
29.2 → 29.0. **Simulation step:** 4.0 → 4.1, 3.8 → 3.9, 3.8 → 4.1 ms.

**Check.** `tests/unit/sim/ped-walk.test.ts` on every push: empty pavement, head-on, overtaking, a crossing with two streams, a crowd at a stop. The
old build fails four of the five (turns of 43° to 85° in one tick, limit 20°).
