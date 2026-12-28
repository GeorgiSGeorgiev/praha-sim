// The scenes as plain rows, for tests and tools (simQuery).
import type { Scene } from './scene-types';
import type { Vehicles } from './vehicles';

/**
 * Units of the call scenes (tools): [kind, link it goes to, route length (-1 none), send time, due,
 * arrived, vehicle index, stand, the link it is on, its s there, why held], and the clock `t`.
 */
export function unitRows(list: readonly Scene[], V: Vehicles): (number | null)[][] {
  const out: (number | null)[][] = [];
  for (const sc of list)
    for (const u of sc.units) {
      const on = u.vi >= 0 && V.alive[u.vi];
      out.push([
        u.kind,
        (u.site ?? sc).l,
        u.route?.length ?? -1,
        Math.round(u.sendAt),
        Math.round(u.due),
        Math.round(u.arrived),
        u.vi,
        u.stand ?? null,
        on ? V.link[u.vi]! : -1,
        on ? Math.round(V.s[u.vi]!) : -1,
        on ? V.why[u.vi]! : -1,
      ]);
    }
  return out;
}

/** Rows for tools: [id, type, x, z, t0, secured, police arrived, tow arrived, stage of a police stop]. */
export function sceneRows(list: readonly Scene[]): number[][] {
  return list.map((s) => [
    s.id,
    s.type,
    s.x,
    s.z,
    s.t0,
    s.secured ? 1 : 0,
    s.units[0]?.arrived ?? NaN,
    s.units[1]?.arrived ?? NaN,
    s.stage ?? -1,
  ]);
}
