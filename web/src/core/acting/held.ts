// How each thing that is carried is held (user 2026-12-28: a bag beside a hand, field glasses before a face): the place
// of it the fist closes round, in the space it is drawn in, and whether it is turned with the hand or hangs from it.
// The shader puts that place into the fist in every pose (render/agents/person-pose.ts groups 6, 7, 9).
type V3 = readonly [number, number, number];

/** The middle of the right fist at rest (m): what is held is built round it; the left one has −z. */
export const GRIP: V3 = [0.03, 0.785, 0.225];
/** From the wrist to there. */
export const FIST_M = 0.045;

/** A raised hand and one before the chest, as the pieces are drawn. */
const UP: V3 = [0.08, 1.93, 0.18];
const CHEST: V3 = [0.26, 1.13, 0.15];

export interface Held {
  grip: V3;
  /** 6: turned with the right hand; 7, 9: hangs from the right, the left one. */
  group: 6 | 7 | 9;
  /** Where the left fist is on it, from the right one (m: ahead, up, to the right). */
  left?: V3;
}
const turns = (grip: V3, left?: V3): Held => ({ grip, group: 6, ...(left && { left }) });

export const HELD: Record<string, Held> = {
  lantern: turns([0.08, 1.9, 0.18]),
  slate: turns([0.115, 1.93, 0.18]),
  star: turns(UP),
  banner: turns(UP),
  rainbow: turns(UP),
  balloon: turns(UP),
  candle: turns([0.29, 1.15, 0.15]),
  branch: turns(CHEST),
  blade: turns(CHEST),
  crozier: turns(CHEST),
  broom: turns([0.26, 1.175, 0.15]),
  lightbrella: turns([0.259, 1.11, 0.153]),
  suitcase: { grip: [0, 0.6, 0.38], group: 7 },
  bagred: { grip: [-0.02, 0.77, 0.33], group: 9 },
  holdall: { grip: [0.03, 0.75, 0.255], group: 7 },
  gun: turns([0.085, 0.83, 0.225]),
  rifle: turns([0.035, 0.81, 0.225], [0.17, 0.02, -0.02]),
  coat: turns([0.05, 0.83, 0.225]),
  baton: turns([0, 0.82, 0.225]),
  binlid: turns([0.09, 0.81, 0.225]),
  binoculars: turns([0, 0, 0.085], [0, 0, -0.197]),
};

/** The muzzle of the pistol from the wrist: along the barrel, and over the hand (m). */
export const MUZZLE = { ahead: 0.26, over: 0.052 };

/** The bag or case among these things, and the hand it hangs from. */
export function hangsFrom(names: Iterable<string>): 'left' | 'right' | null {
  for (const n of names) {
    const g = HELD[n]?.group;
    if (g === 7) return 'right';
    if (g === 9) return 'left';
  }
  return null;
}
