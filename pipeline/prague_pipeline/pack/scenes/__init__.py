"""The scenes of the film sets, a module for each film (docs/film-shoots.md): real places, dressed.

A scene is written in its own frame (metres): +x is the way the front looks (where the main camera is), z across.
`FRAMES` says where that frame is on the real place: (lat, lon), the way it looks (compass), and "house" or "bank"
when the origin is on that wall. Nothing is moved to make room: what is written stands where it is written.

things: name, x, z, turn (degrees), and a dict of `y` (m above the ground), `color` (looks.ts HEX), `mask`, `size`.
lights: kind (pool, wall, ball, shaft), x, z, y, width, height, colour, strength, and a dict of `turn`, `flicker`.
acts, cues, swaps, movers: film_scripts.py.
"""
