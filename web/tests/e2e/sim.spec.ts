import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { decodeTransit } from '../../src/sim/data/transit';
import { sharedPage } from './shared';

// Simulation e2e (docs/m4-plan.md): the timetable accuracy test against the published data, and
// (part 5) the pan pop-in test. One shared page, the clock paused at 08:00.
const { page } = sharedPage('?tier=low&pause=1&t=08:00', { width: 800, height: 500 });

type TransitQuery = {
  time: number;
  sToday: number;
  maskToday: number;
  maskYesterday: number;
  trips: [trip: number, dayOffset: number, dist: number, x: number, z: number][];
};

const TOL_M = 3;
const MINUTE = 60; // PID times are often whole minutes

test('transit vehicles are where the PID timetable puts them', async () => {
  // the worker has loaded transit.bin and placed the running trips
  await page().waitForFunction(
    () => {
      const s = (
        window as unknown as {
          __praha: { sim(): { stats: { systems: Record<string, { trips?: number }> } | null } };
        }
      ).__praha.sim();
      return (s.stats?.systems.transit?.trips ?? 0) > 0;
    },
    null,
    { timeout: 120_000 },
  );
  const q = (await page().evaluate(() =>
    (window as unknown as { __praha: { simQuery(w: string): Promise<unknown> } }).__praha.simQuery('transit'),
  )) as TransitQuery;
  const raw = readFileSync(fileURLToPath(new URL('../../public/data/transit.bin.gz', import.meta.url)));
  const bytes = gunzipSync(raw);
  // decoded fresh: the raw published times, without the sim's equal-minute spreading
  const d = decodeTransit(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

  const reported = new Map<number, number>();
  const problems: string[] = [];
  for (const [trip, o, dist] of q.trips) {
    reported.set(trip * 2 + o, dist);
    const f = d.tripProfile[trip]!;
    const k0 = d.profStart[f]!;
    const n = d.profStart[f + 1]! - k0;
    const p0 = d.patStart[d.profPattern[f]!]!;
    const tt = q.sToday + o * 86400 - d.tripStart[trip]!;
    for (let j = 0; j < n; j++) {
      const at = d.patDist[p0 + j]!;
      const arr = d.arr[k0 + j]!;
      const dep = d.dep[k0 + j]!;
      // a stop whose departure is over (by a minute) must be behind the vehicle …
      if (tt > dep + MINUTE && dist < at - TOL_M) problems.push(`trip ${trip}: behind stop ${j} at t+${tt}s`);
      // … and a stop not yet due must be ahead of it
      if (tt < arr - MINUTE && dist > at + TOL_M)
        problems.push(`trip ${trip}: past stop ${j} early at t+${tt}s`);
      // a real dwell (arrival after the previous departure) holds the vehicle at the stop
      const prevDep = j > 0 ? d.dep[k0 + j - 1]! : -Infinity;
      if (arr > prevDep && dep > arr && tt >= arr && tt <= dep && Math.abs(dist - at) > TOL_M) {
        problems.push(`trip ${trip}: not at stop ${j} during its dwell (${(dist - at).toFixed(1)} m)`);
      }
    }
  }
  expect(problems.slice(0, 10)).toEqual([]);

  // every trip the timetable has between its first departure and last arrival is out
  let expected = 0;
  const missing: number[] = [];
  for (let t = 0; t < d.tripStart.length; t++) {
    for (let o = 0; o < 2; o++) {
      if (!(d.tripDays[t]! & (o ? q.maskYesterday : q.maskToday))) continue;
      const f = d.tripProfile[t]!;
      const k0 = d.profStart[f]!;
      const last = d.profStart[f + 1]! - 1;
      const tt = q.sToday + o * 86400 - d.tripStart[t]!;
      if (tt < d.dep[k0]! || tt > d.arr[last]!) continue;
      expected++;
      if (!reported.has(t * 2 + o)) missing.push(t);
    }
  }
  expect(expected).toBeGreaterThan(20); // 08:00 on any day has many vehicles out
  expect(missing.slice(0, 10)).toEqual([]);
});

type Pops = {
  popIn: number;
  popOut: number;
  frames: number;
  gapFrames: number;
  inView: number;
  events: unknown[];
};
type PanApi = {
  find(name: string, kind?: number): Promise<{ x: number; z: number } | null>;
  look(x: number, z: number, d: number, h: number, p: number): void;
  fly(x: number, z: number, d: number, h: number, p: number): void;
  moveTarget(x: number, z: number): void;
  target(): { x: number; z: number };
  zoomBy(f: number): void;
  flying(): boolean;
  pops(cmd?: 'on' | 'reset'): Pops;
  sim(): { tick: number; stats: { systems: Record<string, { vehicles?: number }> } | null };
};

test('panning, zooming and jumping over busy roads shows zero pop-ins', async () => {
  test.setTimeout(600_000); // every step waits for a sim tick and a frame; SwiftShader frames are slow on CI
  const p = page();
  // live traffic: run the clock (agents move only when it runs), rush hour on the north–south magistrála
  await p.evaluate(async () => {
    const w = window as unknown as { __praha: PanApi & { setTimeOfDay(h: number): void } };
    const a = w.__praha;
    a.setTimeOfDay(8);
    const m = (await a.find('Wilsonova', 3)) ?? { x: 900, z: 600 };
    a.look(m.x, m.z, 450, 0, 45);
    a.pops('on');
  });
  await p.getByRole('button', { name: '1×' }).click();
  const vehicles = () =>
    p.evaluate(
      () => (window as unknown as { __praha: PanApi }).__praha.sim().stats?.systems.traffic?.vehicles ?? 0,
    );
  await expect.poll(vehicles, { timeout: 120_000 }).toBeGreaterThan(40);
  // let the buffer settle, then count from here
  await p.waitForTimeout(3000);
  await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops('reset'));

  // pan 10 m per sim tick (100 m/s, a fast drag), 40 ticks east then 40 ticks south, then zoom out
  // (the distance grows by about a factor of 2.4) and back in; each step waits for the next sim tick,
  // so the speed does not depend on the frame rate
  const steps: [number, number, number][] = [
    ...Array.from({ length: 40 }, () => [10, 0, 0] as [number, number, number]),
    ...Array.from({ length: 40 }, () => [0, 10, 0] as [number, number, number]),
    ...Array.from({ length: 20 }, () => [0, 0, 20] as [number, number, number]),
    ...Array.from({ length: 20 }, () => [0, 0, -20] as [number, number, number]),
  ];
  for (const [dx, dz, dd] of steps) {
    await p.evaluate(
      async ([dx, dz, dd]: [number, number, number]) => {
        const a = (window as unknown as { __praha: PanApi }).__praha;
        const t0 = a.sim().tick;
        while (a.sim().tick === t0) await new Promise((r) => requestAnimationFrame(r));
        if (dd)
          a.zoomBy(1 + dd / 450); // ±20 m of the 450 m distance per tick
        else {
          const t = a.target();
          a.moveTarget(t.x + dx, t.z + dz);
        }
      },
      [dx, dz, dd] as [number, number, number],
    );
  }
  // a jump like a search pick: agents fade out, the target is seeded, they fade back in
  const tickAt = () => p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.sim().tick);
  const ticks: Record<string, number> = { jump: await tickAt() };
  await p.evaluate(async () => {
    const a = (window as unknown as { __praha: PanApi }).__praha;
    const n = (await a.find('Národní', 3)) ?? { x: -300, z: 300 };
    a.fly(n.x, n.z, 450, 90, 45);
    // a frame stall longer than the flight right after take-off (SwiftShader on CI): the flight lands
    // inside the first frame, and the jump must still fade the agents and seed the target
    const t0 = performance.now();
    while (performance.now() - t0 < 1600) {
      /* block the main thread */
    }
  });
  await p.waitForFunction(() => !(window as unknown as { __praha: PanApi }).__praha.flying(), null, {
    timeout: 60_000,
  });
  // after landing, agents stay hidden until the worker's seeded snapshot arrives (late on slow CI
  // runners), then fade in; frames are counted only at full presence, so wait for counted frames
  // after landing with vehicles on screen, then settle
  ticks.landed = await tickAt();
  const framesAtLanding = (await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops()))
    .frames;
  await expect
    .poll(
      async () => {
        const q = await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops());
        return q.frames > framesAtLanding ? q.inView : 0;
      },
      { timeout: 60_000 },
    )
    .toBeGreaterThan(5);
  ticks.counting = await tickAt();
  await p.waitForTimeout(1000);
  const pops = await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops());
  // sim ticks at the jump, the landing and the first counted frames: pop-ins within the worker's
  // seeding (JUMP_SEED_TICKS after the jump) point at the seeding, later ones at the window
  console.log('pan test ticks', JSON.stringify(ticks));
  console.log('pan test', JSON.stringify(pops));
  const tq = (await p.evaluate(() =>
    (window as unknown as { __praha: { simQuery(w: string): Promise<unknown> } }).__praha.simQuery('transit'),
  )) as { drops: number[][] };
  console.log(
    'transit drops',
    JSON.stringify(tq.drops),
    'tick',
    await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.sim().tick),
  );
  expect(pops.frames).toBeGreaterThan(30);
  expect(pops.gapFrames).toBeLessThan(pops.frames / 4); // stalled frames are skipped, but must stay rare
  expect(pops.inView).toBeGreaterThan(5); // not vacuous: vehicles were on screen
  expect(pops.events).toEqual([]);
  expect(pops.popIn + pops.popOut).toBe(0);
});

test('panning a phone-sized view over people shows zero pop-ins', async () => {
  test.setTimeout(600_000); // like the pan test above: SwiftShader frames on CI are slow
  const p = page();
  const size = p.viewportSize();
  // people walking (the clock may be paused); the narrow layout folds the time buttons away
  await p.getByRole('button', { name: '1×' }).click();
  await p.setViewportSize({ width: 412, height: 915 });
  try {
    await p.evaluate(async () => {
      const a = (window as unknown as { __praha: PanApi }).__praha;
      const m = (await a.find('Staroměstské náměstí', 4)) ?? { x: 0, z: 0 };
      a.look(m.x, m.z, 160, 0, 40);
      a.pops('on');
    });
    await p.waitForTimeout(400);
    await p.waitForFunction(
      () => (window as unknown as { __praha: { idle(): boolean } }).__praha.idle(),
      null,
      {
        timeout: 120_000,
      },
    );
    const people = () =>
      p.evaluate(
        () =>
          (
            window as unknown as {
              __praha: { sim(): { stats: { systems: Record<string, { peds?: number }> } } };
            }
          ).__praha.sim().stats?.systems.peds?.peds ?? 0,
      );
    await expect.poll(people, { timeout: 120_000 }).toBeGreaterThan(40);
    await p.waitForTimeout(3000);
    // the counter's first frame after a reset has no previous one: counting starts a moment later
    await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops('reset'));
    await p.waitForTimeout(1000);
    await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops('reset'));
    // a finger drag: 3 m per sim tick east, then south, then back
    for (const [dx, dz, n] of [
      [3, 0, 20],
      [0, 3, 20],
      [-3, -3, 20],
    ] as const)
      for (let k = 0; k < n; k++)
        await p.evaluate(
          async ([dx, dz]: [number, number]) => {
            const a = (window as unknown as { __praha: PanApi }).__praha;
            const t0 = a.sim().tick;
            while (a.sim().tick === t0) await new Promise((r) => requestAnimationFrame(r));
            const t = a.target();
            a.moveTarget(t.x + dx, t.z + dz);
          },
          [dx, dz] as [number, number],
        );
    const pops = await p.evaluate(() => (window as unknown as { __praha: PanApi }).__praha.pops());
    console.log('phone pan', JSON.stringify({ ...pops, events: pops.events.slice(0, 5) }));
    expect(pops.frames).toBeGreaterThan(30);
    expect(pops.inView).toBeGreaterThan(5);
    expect(pops.popIn + pops.popOut).toBe(0);
  } finally {
    if (size) await p.setViewportSize(size);
  }
});

test('a lorry in the truck zone without a permit is stopped within 8 agent minutes (M5)', async () => {
  test.setTimeout(600_000);
  const p = page();
  type Api = PanApi & {
    setTimeOfDay(h: number): void;
    setSpeed(s: number): void;
    spawn(kind: number, x: number, z: number, violate?: boolean): void;
  };
  const traffic = () =>
    p.evaluate(
      () =>
        ((window as unknown as { __praha: Api }).__praha.sim().stats?.systems.traffic ?? {}) as Record<
          string,
          number
        >,
    );
  // a street in the over-6 t zone (truck_rules.yaml; access bit 1 on a link within 30 m of the
  // street's label), barred to 12–18 t lorries at any hour
  const m = await p.evaluate(async () => {
    const a = (window as unknown as { __praha: Api & { simQuery(w: string): Promise<unknown> } }).__praha;
    a.setTimeOfDay(10);
    let n = { x: 0, z: 0 };
    for (const name of ['Václavské náměstí', 'Vodičkova', 'Spálená', 'Revoluční', 'Národní']) {
      const f = await a.find(name, 3);
      if (!f) continue;
      const near = (await a.simQuery(`links-near:${f.x},${f.z},30`)) as number[][] | null;
      if (near?.some((r) => r[1] && (r[6]! & 1) === 1)) {
        n = f;
        break;
      }
    }
    a.look(n.x, n.z, 300, 0, 45);
    a.setSpeed(4);
    return n;
  });
  await expect.poll(async () => (await traffic()).vehicles ?? 0, { timeout: 120_000 }).toBeGreaterThan(20);
  // the look is a jump: the window drops the old view's vehicles and seeds the new one; spawn after it
  const t0 = await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.sim().tick);
  await p.waitForFunction((t) => (window as unknown as { __praha: Api }).__praha.sim().tick > t + 80, t0, {
    timeout: 120_000,
  });
  const pick = (st: Record<string, number>) =>
    JSON.stringify([
      st.violations,
      st.lorriesInWindow,
      st.lorriesNoPermit,
      st.violationsPending,
      st.lorriesStopped,
      st.lorryPermits,
      st.lorriesBarred,
      st.scenesOpen,
      st.unitsSent,
      st.unitsArrived,
    ]);
  let spawned = false;
  for (let k = 0; k < 12 && !spawned; k++) {
    const before = (await traffic()).spawnedByEditor ?? 0;
    await p.evaluate(([x, z]) => (window as unknown as { __praha: Api }).__praha.spawn(71, x, z, true), [
      m.x + 15 * k,
      m.z,
    ] as [number, number]);
    await expect
      .poll(async () => (await traffic()).spawnedByEditor ?? 0, { timeout: 5000 })
      .toBeGreaterThan(before)
      .then(
        () => (spawned = true),
        () => undefined,
      );
  }
  expect(spawned).toBe(true);
  // 8 agent minutes at 4× are 2 real minutes; slow CI ticks get more time
  console.log(
    'enforcement at spawn',
    pick(await traffic()),
    await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.sim().tick),
  );
  await expect
    .poll(
      async () => {
        const st = await traffic();
        console.log('enforcement', pick(st));
        return st.lorriesStopped ?? 0;
      },
      { timeout: 420_000, intervals: [15_000] },
    )
    .toBeGreaterThan(0);
  const st = await traffic();
  console.log('enforcement', JSON.stringify(st));
  expect(st.violations).toBeGreaterThan(0);
  expect(st.maxStopDelayS).toBeLessThanOrEqual(8 * 60);
  await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.setSpeed(0));
});

test('a fire: units by travel time, a corridor, the fire out, damaged then repaired (M6)', async () => {
  test.setTimeout(600_000);
  const p = page();
  type FireRow = {
    id: number;
    out: boolean;
    heat: number[];
    call: { posts: string[]; travel: number[]; bestTravel: number[]; arrived: number[]; onSite: number };
  };
  type Api = PanApi & {
    setTimeOfDay(h: number): void;
    setSpeed(s: number): void;
    simQuery(w: string): Promise<unknown>;
    fire(o: { x: number; z: number; repairS: number }): void;
    events(): { kind: number; stage: number; items: number[] }[];
  };
  const stats = (sys: string) =>
    p.evaluate(
      (s) =>
        ((window as unknown as { __praha: Api }).__praha.sim().stats?.systems[s] ?? {}) as Record<
          string,
          number
        >,
      sys,
    );
  const fires = () =>
    p.evaluate(async () => {
      const a = (window as unknown as { __praha: Api }).__praha;
      return ((await a.simQuery('fire')) ?? []) as FireRow[];
    });
  // a building by a multi-lane street of the pilot (Národní, Spálená, Žitná…): its label point, 20 m off
  const at = await p.evaluate(async () => {
    const a = (window as unknown as { __praha: Api }).__praha;
    a.setTimeOfDay(10);
    for (const name of ['Národní', 'Spálená', 'Žitná', 'Resslova', 'Revoluční']) {
      const f = await a.find(name, 3);
      if (!f) continue;
      const near = (await a.simQuery(`links-near:${f.x},${f.z},30`)) as number[][] | null;
      if (near?.some((r) => r[1] && (r[7] ?? 1) >= 2)) {
        a.look(f.x, f.z, 350, 0, 45);
        return f;
      }
    }
    return null;
  });
  expect(at).not.toBeNull();
  await expect
    .poll(async () => (await stats('traffic')).vehicles ?? 0, { timeout: 120_000 })
    .toBeGreaterThan(20);
  await expect.poll(async () => (await stats('fire')).fires ?? -1, { timeout: 60_000 }).toBe(0);
  await p.evaluate(
    ([x, z]) => {
      const a = (window as unknown as { __praha: Api }).__praha;
      a.fire({ x, z: z + 20, repairS: 1800 });
      a.setSpeed(16);
    },
    [at!.x, at!.z] as [number, number],
  );
  await expect.poll(async () => (await fires()).length, { timeout: 30_000 }).toBe(1);
  // the units come from the posts with the lowest travel time
  await expect
    .poll(async () => (await fires())[0]!.call.posts.length, { timeout: 30_000 })
    .toBeGreaterThan(0);
  const f0 = (await fires())[0]!;
  console.log('fire call', JSON.stringify(f0.call));
  expect(f0.call.posts[0]).not.toBe('');
  expect(f0.call.travel[0]).toBeCloseTo(f0.call.bestTravel[0]!, 3);
  // a corridor: cars making way while units drive with blue lights; then help on site
  let makingWay = 0;
  await expect
    .poll(
      async () => {
        const t = await stats('traffic');
        makingWay = Math.max(makingWay, t.makingWay ?? 0);
        return (await fires())[0]?.call.onSite ?? 0;
      },
      { timeout: 240_000, intervals: [500] },
    )
    .toBeGreaterThan(0);
  console.log('corridor: cars making way (max)', makingWay);
  expect(makingWay).toBeGreaterThan(0);
  // the event list on the main thread shows it, with flames
  const ev = await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.events());
  expect(ev.length).toBeGreaterThan(0);
  // out, then repaired (the event leaves the board)
  await expect
    .poll(async () => (await fires())[0]?.out ?? true, { timeout: 300_000, intervals: [5_000] })
    .toBe(true);
  const damaged = await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.events());
  console.log('after the fire', JSON.stringify(damaged.map((e) => [e.kind, e.stage, e.items.slice(0, 7)])));
  expect(damaged[0]?.items[6]).toBe(1);
  await expect.poll(async () => (await stats('fire')).repaired ?? 0, { timeout: 240_000 }).toBeGreaterThan(0);
  console.log('fire stats', JSON.stringify(await stats('fire')));
  await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.setSpeed(0));
});

test('a flood: Q100 closes riverside roads and metro stations, the barriers keep them open (M6)', async () => {
  test.setTimeout(300_000);
  const p = page();
  type Api = PanApi & {
    setSpeed(s: number): void;
    simQuery(w: string): Promise<unknown>;
    flood(o: { q?: number; barriers?: 'deploy' | 'remove' | 'up'; deployS?: number }): void;
    events(): { kind: number; items: number[]; names?: string[] }[];
  };
  type FloodQuery = {
    loaded: boolean;
    q: number;
    barriers: boolean;
    roadsClosed: number;
    walksClosed: number;
    metro: string[];
  };
  const flood = () =>
    p.evaluate(async () => {
      const a = (window as unknown as { __praha: Api }).__praha;
      return (await a.simQuery('flood')) as FloodQuery;
    });
  const floodClosures = () =>
    p.evaluate(async () => {
      const a = (window as unknown as { __praha: Api }).__praha;
      const rows = ((await a.simQuery('closures')) ?? []) as number[][];
      return rows.filter((r) => r[1] === 3).length; // REASON.flood
    });
  expect((await flood()).loaded).toBe(true);
  // the Old Town embankment by the Rudolfinum, at the 100-year flood
  await p.evaluate(() => {
    const a = (window as unknown as { __praha: Api }).__praha;
    a.setSpeed(1);
    a.look(-440, -280, 500, 0, 50);
    a.flood({ q: 4020 });
  });
  await expect.poll(async () => (await flood()).roadsClosed, { timeout: 30_000 }).toBeGreaterThan(0);
  const q100 = await flood();
  console.log('flood at Q100', JSON.stringify(q100));
  expect(q100.walksClosed).toBeGreaterThan(0);
  // the stations on the closing plan shut (the 2013 eight; Staroměstská and Malostranská in the pilot)
  await expect
    .poll(async () => (await flood()).metro.some((n) => n.includes('Staroměstská')), { timeout: 30_000 })
    .toBe(true);
  await expect.poll(floodClosures, { timeout: 30_000 }).toBeGreaterThan(0);
  // the main thread holds the flood event (the water layer and the panel read it)
  await expect
    .poll(
      () =>
        p.evaluate(
          () => (window as unknown as { __praha: Api }).__praha.events().find((e) => e.kind === 2)?.items[0],
        ),
      { timeout: 30_000 },
    )
    .toBe(4020);
  // the barriers, once up, keep the water off the streets behind them: fewer roads closed
  await p.evaluate(() => (window as unknown as { __praha: Api }).__praha.flood({ barriers: 'up' }));
  await expect.poll(async () => (await flood()).barriers, { timeout: 30_000 }).toBe(true);
  const behind = await flood();
  console.log('flood at Q100 behind the barriers', JSON.stringify(behind));
  expect(behind.roadsClosed).toBeLessThan(q100.roadsClosed);
  // the flood ends: every flood closure is lifted
  await p.evaluate(() =>
    (window as unknown as { __praha: Api }).__praha.flood({ q: 0, barriers: 'remove', deployS: 5 }),
  );
  await expect.poll(floodClosures, { timeout: 30_000 }).toBe(0);
});

test('the event menu starts an outage by keyboard and the event panel lists it (M6)', async () => {
  test.setTimeout(120_000);
  const p = page();
  // the panel sits in the time panel (opened by its toggle on narrow screens)
  const toggle = p.locator('.panel-toggle');
  if (await toggle.isVisible()) await toggle.click();
  const menu = p.getByRole('button', { name: /Start an event|Spustit událost/ });
  await menu.focus();
  await p.keyboard.press('Enter');
  const outage = p.getByRole('button', { name: /Power outage here|Výpadek proudu zde/ });
  await outage.focus();
  await p.keyboard.press('Enter');
  await expect(p.locator('.event-list')).toContainText(/Power outage|Výpadek proudu/, { timeout: 30_000 });
  type Api = { simQuery(w: string): Promise<unknown> };
  const dark = await p.evaluate(async () => {
    const rows = (await (window as unknown as { __praha: Api }).__praha.simQuery('outage')) as {
      junctions: number;
    }[];
    return rows[0]?.junctions ?? 0;
  });
  console.log('outage junctions', dark);
  expect(dark).toBeGreaterThan(0);
  // power back for the tests after this one
  await p.evaluate(() =>
    (window as unknown as { __praha: { outage(o: { end: boolean }): void } }).__praha.outage({ end: true }),
  );
});
