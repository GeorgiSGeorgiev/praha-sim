# Film shoots: specification of the user (2026-12-27)

This replaces section C2 of `docs/m9-plan.md`. The user is away: no questions, the most reasonable choice is made, written into the report, and the work goes on.

## 1. Main rules (these win if anything below conflicts)

1. **Real place first.** Dress the real building, street or wall that already exists in the simulation. No separate rooms, boxes or fake buildings.
2. An extra outdoor structure only with proof that the real production built it there (source in the report).
3. Interior and studio scenes are not shown as outdoor sets. Interior in a real Prague building: only what a passer-by would see (crew, trucks, cables, lamps outside the windows, light and flashes behind the glass).
4. Before building: look at stills, behind-the-scenes photos and photos of the place. Check the locations below. If sources disagree: best supported version, written in the report. No invented facts.
5. Recognisable at first sight from location, costumes, vehicles, lighting and one key moment, without the panel.

## 2. Films and scenes

**A. Fictional spy film** (the only invented one; own title; elegant, expensive, over the top). Closed-off chase through several connected streets, 60-90 s. The hero's exotic car is chased by black cars; rear rockets, smoke screen, other gadgets. Drifts round tight corners, avoids parked cars, slalom between a few stunt "traffic" cars. The black cars crash or explode one by one, at different places, in different ways.

**B. Mission: Impossible (1996)**, night, only in fog. Kampa: Ethan and Sarah leave the "embassy" through the Liechtenstein Palace gate; the car explodes on Na Kampě; Sarah is attacked at the embankment gate. **Key: Ethan runs up the Kampa steps onto Charles Bridge.** Water: a stunt performer falls from the bridge, with a safety boat. Second scene: Ethan runs across Old Town Square with water rushing behind him (the restaurant was a studio set: not built).

**C. The Bourne Identity (2002)**, winter, only with snow. Prague plays Zurich: German street signs, "ZURICH POST", a "BAHNHOF" tram sign. **Key: Kampa Park, Bourne on the bench, then the fight with two Swiss policemen.** 17. listopadu: he stands alone in the snowy street. Politických vězňů: Petschek Palace as the Swiss bank. Panská 7: gate of the "US embassy". V Cípu: he meets Marie by her Mini.

**D. xXx (2002)**, daylight, loud. **Key: Rašínovo nábřeží: chase with a 1967 Pontiac GTO on the embankment road (not on Náplavka), racing the unmanned boat Ahab on the river beside it.** A location site lists this street for xXx, which scene is not confirmed: check; if not confirmed, mark it in the panel as own addition. Trams run along this road: takes in the gaps between trams, or a tram held briefly at a stop; the GTO never drives into the path of a tram. Radnické schody: Xander slides down the handrail on a silver tray. Charles Bridge: Gibbons watches the river finale. Never the parachute stunt at Palackého Bridge (a stuntman died there).

**E. Casino Royale (2006)**, night. **Key: Danube House, Karlín: the opening, first kill; cold, stark light, monitors in black and white.** Ministry of Transport, nábřeží Ludvíka Svobody: outside of the "Miami" Body Worlds exhibition, banners, American cars, warm light. Interiors (rule 3): Strahov library (House of Commons), National Museum (hotel in Venice).

**F. Ballerina (2025)**, winter night, neon and wet streets. Náplavka: entrance to the Prague Continental: the round glass door is part of the embankment wall itself, in one of the existing vaults (most sources: Bike7 bar under Palackého Bridge, one (A)void; compare photos). **Key: Divadelní street, below the National Theatre: the outdoor fight outside a "New York" club.** New Stage: interior of the Continental: muzzle flashes and moving shadows behind its real glass facade. No weapon shop (filmed in Kolín).

**G. Blade Runner 2099 (2026)**, night, rain, haze. Prague plays future Los Angeles. **Key: the real facades and streets round the New Stage:** neon, screens, tiled cladding, cables, steam, old electronics, market stalls, umbrellas, prop flying vehicles on trucks or stands. Hradčanská metro station, and Háje if its use is confirmed (dress the station interior if it exists, else rule 3). Optional: Žižkov-Karlín tunnel, St Gabriel's in Smíchov, Koh-i-noor in Vršovice.

## 3. When and where

- Shared places: Kampa (B, C), Charles Bridge (B, D), Old Town Square, round Palackého Bridge (D on the road, F on Náplavka below), New Stage (F, G), National Museum. Never two shoots in the same place at once.
- Automatic shoots wait for their own weather and time of day and never change the city's. B and C are rare easter eggs, the others come more often.

## 4. Manual start

- A "Film shoots" menu, easy to find, lists all films and scenes. Per scene: start, stop, restart the take, move the camera to the set.
- A manual start sets weather, season and time by itself and prepares the set quickly. On stop the previous conditions return.
- If another shoot uses the place, offer to stop it first.
- Shows per scene: waiting (and for what: fog, snow, night), being prepared, filming, finished.

## 5. Life on the set

- Stages: set-up, rehearsal, "Action!", take, "Cut!", reset, sometimes another take, packing up, streets reopen.
- The director watches the monitor, talks to the actors, starts and stops takes. Everybody reacts: crew go quiet, actors return to their start positions.
- Crew with real tasks: camera, sound, lighting, make-up, costumes, stunts, producers, assistants, security. Camera cars or cranes, vans, generators, lamps, cables, catering, folding chairs where they fit.
- Equipment fits the period of the shoot. Passers-by watch from behind the barriers and take photos. A few easter eggs per film.
- Actors and directors: simple stylised figures, recognisable by costume, hair, build and pose, in the style of the other people.
- Panel on click: title, year, director, main cast with roles, key crew incl. Czech crew, the scene, the real place and what it plays, one interesting fact. Verified facts only; no invented quotes; fictional or own additions marked.

## 6. Traffic and safety

- Close what a shoot needs, with barriers, signs, police. Vehicles and people are rerouted before, never trapped inside.
- **Closed ground (user, 2026-12-28; replaces "Charles Bridge stays open" and "trams held only briefly").** From set-up to packing there are only cast, stunt people, extras, crew and film vehicles inside. Every set has a ring (`cordon`, `pack/cordon.py`): the ground of the scene and what its main camera sees of the street, cut at the houses; on the bridge its whole width. Each street, walk, stair and passage that crosses the ring has a row of barriers with a sign and a guard (`ways_in`). The simulation shuts the ring to walkers, cyclists, cars, buses and trams (`closures.addRing`); nobody appears inside. They film only once the last outsider has left on their own feet or wheels. Chases shut their streets from wall to wall, rails included, for the whole shoot.
- **Trams** wait at the last stop before the ring for 5 minutes of the clock, then the trip ends and a bus replaces it; one already past that stop drives through before they begin. The film's card says so.
- **Emergency vehicles on a call** go round where they can. If the call lies inside, or there is no other way, they pass the barriers; the take is broken off and starts again when they are through.
- Check: `web/tests/e2e/tools/setcheck.ts` counts every outsider in all 24 sets in the real city.
- Stunt crashes are the only exception to "no collisions": only stunt vehicles inside the closed area, plausible physics, not counted in the traffic tests.
- Afterwards wrecks are towed, smoke clears, the street returns to normal.

## 7. Visual quality

- No flicker, overlap, see-through panels or missing back sides; decorations slightly in front of the wall and visible from every reachable side. Nothing floats, sinks in or passes through buildings.
- Check each set from close, far and with a moving camera, by day and night. Frame rate about the same.

- **What is held (user, 2026-12-28).** `core/acting/held.ts` says for each thing where the fist closes round it, and whether it turns with the hand or hangs from it; the shader puts that place into the fist in every pose. Legs and arms never change length. Checks: `limbs.mjs` and `films.spec.ts` (every pose), `core/acting/check.ts` (every frame of every scene).
- **What hangs on a wall** (`ON_WALL`) is put on the real house wall and turned along it by `film_layout.on_wall`; `out` is how far the drawn front stands before the outline. Without a wall behind it the piece is reported as a misfit. `film-support.test.ts` checks that each part of each piece is held by another one, and that every lettering lies on a panel.
- **The film camera** (`render/follow/film-cam.ts`): a click opens the card of who is there, wheel and pinch crop the picture, a drag hands over to the free camera with a way back, Esc leaves. Check: `filmcam.mjs`.

- **A stranger must understand it (user, 2026-12-28).** Every blow, shot and throw has a target that reacts, and nothing comes from nowhere or vanishes: who is struck plays a part
  (`test_who_is_struck_plays` in `pipeline/tests/test_gatherings.py`). Doors people go through have a leaf that opens (`kit.leaf`), a step of a mover may go into the house (`into`), and somebody can change
  what they wear or hold at a given second (`then`).
- **Radnické schody (xXx)** uses the real staircase of the city (`staircases.json`): the tray slides down its handrail, no steps of the set's own.

## 8. How to work

- Start with the Ballerina entrance at Náplavka (sets the quality level), then one film at a time, each film a separate commit.
- After each set: pictures, compared critically with the reference photos (right place? attached to the real building? recognisable without the panel? visual errors?), up to three rounds, then what is still not good is written down.
- Quality before quantity; list the rest. At the end start and stop every set through the menu; city and traffic return to normal.

## 9. Final report

One report for the browser, also on a phone, images inside, plus a short summary in the final message.

- Top: table how to activate each set: film, scene, place; exact steps to start; automatic conditions and roughly how often; how long, what to watch for, how to stop.
- Per film: sources (working links, what each confirms); final pictures (street, above, close, key moment) next to a reference photo or a link to it; confirmed / uncertain / simplified / own addition; decisions made alone; known problems.
- Last: the three things the user should check most.

# Costumes (user, 2026-12-27, with two pictures: box-shaped lower bodies without legs, "like chess pieces")

Fixed for ALL people of the simulation, not only two sets:

- Every person has visible legs and feet that stand on the ground. Nothing floats or slides; the bright edge at the bottom of the clothes is gone.
- Long coats: fitted at the shoulders, open at the front, ending between knee and mid-calf, trousers and shoes visible below; the lower part moves with the legs when walking.
- Dresses and skirts: a clear waist, rounder instead of a four-sided box, natural length, legs and shoes visible. Floor-length gowns only where a scene needs them (an embassy party).
- Men and women easy to tell apart by body shape, hair and clothes. Clothing mixed; not a whole crowd of one shape in other colours.
- Costumes match the film and the role (stills). Blade Runner 2099: worn long coats, raincoats with hoods, layered street clothes, boots, some transparent or reflective materials. Main characters recognisable.
- Umbrellas held in a hand, bent arm, thin handle that never passes through head or body. Only a few may glow.
- Neon signs repeat almost the same symbol: varied, believable signs.
  Simple low-poly style stays. Check standing, walking, running, raising an arm, aiming, from front, side, back and above. Before/after pictures from the same camera angle in the report.

# Action, signs and Ballerina (user, 2026-12-27, with three pictures; wins over what stands above)

Fix the causes everywhere, not only in the three places shown. Do not wait for approval.

**1. Contact.** Whatever is not jumping, falling or flying touches a surface: feet, wheels, props, barriers, lamps, wrecks. Sliding things follow the surface and its slope.
xXx: the tray slides ON the handrail, tilted with it; he stands on it with bent knees, arms out, small corrections, gets faster, jumps off at the end, lands with a reaction in the legs. The real place
is a staircase: steps, rail posts on the steps; no glowing ball in the air. An automatic check reports floating or sunken things on every set.
**2. Fights.** Choreographed: matching moves at the right distance, visible contact. Each move: wind-up, hit, recovery, weight through feet, hips, shoulders. Each hit has its reaction where it lands
(head turns, body bends, arm knocked away, leg gives in), then stumble, fall or recover by force. Blocks and dodges look meant. Punches, kicks, grabs, throws, objects. No passing through each other,
jumps, sliding feet, one move repeated. Bourne: fast, close, practical. Ballerina: acrobatic, with weapons.
**3. Shooting.** Gun, arms and eyes at the target; the shot starts at the muzzle along the barrel, tiny spread; short flash, recoil, a hit where it lands (sparks on metal, dust on stone, broken glass,
a person reacting). Misses are meant and close. Nobody shoots at nothing.
**4. Explosions, rockets, crashes.** Rocket: solid, bright flame, continuous trail, launch with force, clear path, explodes on impact. Explosion in stages: flash, growing fireball, shock wave with dust,
debris, dark smoke that rises and fades. Lights the surroundings, pushes stunt vehicles, breaks glass, leaves scorch marks; small camera shake from near. Fire and smoke soft and layered, no squares or
dots. Debris: recognisable parts that bounce and stay. Crashed cars: dents, broken windows, lost parts, each different. Sound matches. After "Cut!" performers stand up, the crew checks on them,
the scene is reset. Spectacular, no gore.
**5. Signs, screens, advertisements.** Text fits with a clear margin (measure, scale or break); an automatic check of every sign in the simulation. Clean fonts that suit film, period and language, right
spelling and Czech accents; no letters of crooked lines. Better advertisements: one strong picture, clear title, small details, contrast. No stick figures, random squares, empty frames. Swan Lake screen
stays at Národní 4: elegant ballerina in right proportions, tutu, feathers, stage light, deep blue; check the name against the film. At least 10 different posters, not repeated side by side, invented brands.
**6. Ballerina.** No painted skyline, no HOTEL sign (unless a photo proves them; the film added New York by computer). Divadelní between the National Theatre and the New Stage becomes New York with yellow
taxis, plates, street signs, hydrant, rubbish bags, steam, wet road, cold light. Background only as a plain blue or green screen on a frame with weights, marked as an assumption. Key moment: Eve drives
away from the club, a car hits hers from the side and pushes it, she comes under fire; damage, glass, attackers in cover. No unreadable overturned slab. Then she carries the leaking bag up to the square by
the New Stage near the Swan Lake screen. Hotel door: compare the photos again (Jiráskův most / Bike7 at Palackého most / (A)void), best match, in the real wall.
**7. Check and report.** Record each action scene, look frame by frame from at least two angles, up to three rounds. Report per scene: image sequence or short video, before and after from the same angle,
sources, what is still not good. Frame rate about the same during explosions. Tell again how to start each scene.

### The crash in Divadelní (user, 2026-12-27, with three stills)

No van through the wall. A black SUV rams the coupé Eve drives from the side. She shoots from the car while both slide on, still locked together, and is
pushed in front of the car while she takes cover in the open door, until the SUV stops. Then she gets out and the shoot-out follows.
