# Polish round after M7: report (2026-12-24)

38 points of the user after M7. Scene coordinates are x, z; "check at" is where to look.

## Streets and people
| Point | What changed | Check at |
|---|---|---|
| Market crowds | People walk between the stalls on free ground; stalls, walls and parapets are solid. The crowd sound is gone. | Old Town Square in December |
| Dogs and prams | They follow on their own path and turn with a delay; legs and wheels move. | any park |
| Walls and barriers | Nobody crosses a wall, a parapet or the water's edge (`solids.json`). | Náplavka |
| Pacing, vehicles, zebras | Routes no longer turn back; people wait for and walk round vehicles; nobody waits at a zebra for ever. | |
| Falling vehicles | They stay on their street beside walls and quays. Every lane was driven metre by metre (`dropcheck.ts`): steps over 4 m at 6 places (17 before). | -530, 1618 |
| Parked cars | None in houses, walls or trees (`kerbs.json`). | 520, 2091; -1104, 97 |
| National Museum ramp | Nobody walks under it. The ramp itself was not changed. | 665, 921 |
| Embankment under Letná | The missing piece of the wall is back, the street above is even, the zebra lies on the ground. | -269, -725; -322, -723 |
| Bumpy footpaths (B3 of M7) | Even ground, or a short ramp where two levels really meet. | -428, -648 |
| Doors | One door in one bay; a portal gets no second door. | -1751, -257 |

## Markets, nature, sound
- Two markets never overlap, the rarer one wins. The beer festival and the farmers' market have different stands.
- Grébovka: vines lie on the slope and off the paths; pickers work in the rows during the harvest (1809, 2052).
- Trees: finer crowns, no patches under them. In spring buds and small round leaves grow on the twigs.
- Squirrels in 7 parks, pigeons on more squares, coypu at 10 places on the Vltava; swans were there already.
- River, rain, snow, wind and bird sounds are new and do not stop when the camera moves. Tram bells differ by tram type.
- Stop announcements: the most natural Czech voice the browser has, a chime and pauses.
- The air ambulance has visible rotors and red markings.

Found on the way: a click during a slow moment was lost (the info panel did not open), and a sound over ground still loading raised an error. Both are fixed.

## Changed buildings
| Building | x, z |
|---|---|
| Rudolfinum | -407, -271 |
| Straka Academy | -659, -503 |
| Main Post Office | 487, 502 |
| Prague State Opera | 841, 782 |
| Vinohrady Theatre | 1135, 1241 |
| National House in Vinohrady | 1219, 1319 |
| Church of St Ludmila | 1138, 1337 |
| Loreta | -2100, -198 |
| Estates Theatre | 175, 171 |
| Schwarzenberg Palace | -1745, -170 |
| Sts Cyril and Methodius, Karlín | 1918, -424 |
| School on Lyčkovo náměstí (new model) | 2655, -614 |
| Trade Fair Palace | 795, -1532 |
| Emmaus Monastery | -276, 1725 |

Clock dials (Astronomical Clock and others) and the rear windows of buses no longer flicker.

## Misses and limits
- Sounds were checked by their measured spectrum and timing, not by ear. No recording of the tram bells could be compared.
- The real Prague air ambulance is a police helicopter in blue and yellow. The red markings are a wish of the user, not the real livery.
- Sculpture, ornaments and many sizes were read off photos and are marked as estimates.
- Not modelled: the fence and gate house of the Karlín school, the outside stairs of the Estates Theatre.
- The numbers and hours of animals are estimates. No squirrels at Olšany: too few trees in the data there.
- Footpaths: 91 places still jump by more than 1 m (209 before), the worst at tunnel mouths and wall tops,
  e.g. (-353, -696), (376, -867), (-1264, 2545), (1908, 2129).
- Vehicles: 121 places in the whole city still have a step of 0.9 m or more under a lane (125 before), 6 of them over 4 m (17 before),
  e.g. (1728, -3103), (1112, -2650), (1200, 144). The renderer smooths these steps, it does not remove them.
- A small roof corner still shows through the road at (1146, -572). It was there before this round.

## New automatic checks
See-through surfaces and loose parts of every landmark; no wall torn open by a path at its foot; ground read the way the
renderer draws it; no walkway under a terrace; free middle of every walkway; one door in one bay; animals only on free
ground or in drawn water; streets keep their height onto a bridge and down a hill; no person or parked car in a wall.
