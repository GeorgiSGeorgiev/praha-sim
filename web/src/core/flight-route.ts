// Where the flyovers go (M9 part 9): one closed way past the sights of the city, and quiet circles round single places.
// Places are the curated landmarks (data/curated/landmarks.*.yaml) in scene metres; the way between them is
// drawn by hand. Heights are wishes: flight-path.ts lifts the way over whatever stands there.

/** x, z, and the height over the ground wished for (m). */
export type WayPoint = readonly [x: number, z: number, high: number];

/** The long flight: from Vyšehrad down the river to the Castle, Petřín, the Old and New Town, Vinohrady, Žižkov, Karlín,
 * Letná and back. */
export const LOOP: readonly WayPoint[] = [
  [-560, 2750, 80],
  [-640, 2150, 55],
  [-590, 1550, 45],
  [-660, 1000, 42],
  [-740, 480, 42],
  [-810, -40, 50],
  [-1130, -400, 80],
  [-1580, -620, 115],
  [-2050, -420, 110],
  [-2230, 130, 95],
  [-1920, 700, 90],
  [-1380, 860, 85],
  [-900, 620, 60],
  [-500, 320, 70],
  [-200, 130, 80],
  [90, -170, 80],
  [430, -150, 80],
  [640, 220, 80],
  [520, 660, 80],
  [780, 1130, 90],
  [1270, 1330, 90],
  [1780, 1060, 110],
  [2040, 420, 115],
  [1860, -230, 110],
  [1280, -520, 85],
  [700, -860, 70],
  [130, -930, 75],
  [-330, -640, 55],
  [-660, -330, 55],
  [-520, 220, 75],
  [-170, 720, 85],
  [-60, 1290, 85],
  [-130, 1860, 85],
  [80, 2430, 85],
  [-210, 2860, 85],
];

/** What the camera turns to while it passes (x, z). */
export const SIGHTS: readonly (readonly [number, number])[] = [
  [-238, 2567], // Vyšehrad
  [-276, 1725], // Emauzy
  [-503, 1344], // Dancing House
  [-548, 741], // National Theatre
  [-603, 943], // Žofín
  [-777, 90], // Charles Bridge
  [-1288, -54], // St Nicholas, Malá Strana
  [-1478, -374], // St Vitus
  [-2104, -198], // Loreta
  [-2283, 111], // Strahov
  [-1868, 443], // Petřín
  [-543, 148], // Old Town Bridge Tower
  [-38, 50], // Old Town Hall
  [108, -23], // Týn
  [469, 29], // Powder Tower
  [696, 955], // National Museum
  [842, 782], // State Opera
  [1140, 1337], // St Ludmila
  [2137, 720], // Žižkov tower
  [2075, -115], // Vítkov
  [-404, -803], // Letná metronome
  [-408, -271], // Rudolfinum
  [8, 1040], // New Town Hall
  [1009, 478], // main station
];

/** A slow circle round a place: distance and direction (rad) at its begin and end, height over the ground there. */
export interface Scene {
  id: string;
  x: number;
  z: number;
  r: readonly [number, number];
  a: readonly [number, number];
  high: readonly [number, number];
}

const scene = (
  id: string,
  x: number,
  z: number,
  r: [number, number],
  a: [number, number],
  high: [number, number],
): Scene => ({ id, x, z, r, a, high });

export const SCENES: readonly Scene[] = [
  scene('charles-bridge', -777, 90, [230, 190], [1.9, 0.9], [38, 48]),
  scene('st-vitus-cathedral', -1478, -374, [330, 290], [0.3, 1.1], [95, 110]),
  scene('tyn-church', 60, 0, [230, 190], [2.7, 1.9], [80, 70]),
  scene('national-theatre', -548, 741, [230, 200], [3.7, 2.8], [35, 50]),
  scene('petrin-lookout-tower', -1868, 443, [260, 230], [-0.4, 0.5], [75, 90]),
  scene('powder-tower', 469, 29, [170, 150], [0.4, 1.4], [70, 62]),
  scene('vysehrad-basilica', -238, 2567, [290, 250], [2.2, 3.1], [70, 80]),
  scene('national-museum', 696, 955, [260, 220], [3.9, 4.6], [70, 62]),
  scene('st-nicholas-mala-strana', -1288, -54, [240, 210], [0.9, 0.0], [70, 80]),
  scene('dancing-house', -503, 1344, [190, 160], [3.6, 2.7], [35, 45]),
  scene('strahov', -2283, 111, [270, 240], [0.2, -0.7], [80, 90]),
  scene('zizkov-tower', 2137, 720, [340, 300], [2.4, 3.3], [100, 115]),
  scene('rudolfinum', -408, -271, [220, 190], [3.3, 4.2], [45, 55]),
  scene('st-ludmila-vinohrady', 1140, 1337, [210, 180], [0.6, 1.5], [70, 78]),
  scene('letna-metronome', -404, -803, [240, 210], [0.9, 1.8], [60, 70]),
];
