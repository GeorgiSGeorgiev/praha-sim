// What is heard at eye level in nine places of the real city: the loops with their level at the ear, single sounds, the cost
// of a look (ms). Needs a server on BASE (preview, or live-data.mjs).
//   BASE=http://localhost:4199/ node tests/e2e/tools/sounds-city.mjs [old-town-noon,rain-night,…]
import { chromium } from '@playwright/test';
const BASE = process.env.BASE ?? 'http://localhost:4199/';
const pick = process.argv[2]?.split(',');
const b = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const p = await (await b.newContext({ viewport: { width: 900, height: 560 } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
const t0 = Date.now();
await p.goto(BASE + '?speed=1&tier=low&weather=clear&date=2027-06-09&t=12:00&debug=1&cam=0,0,60,0,30');
await p.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 240000 });
console.log('ready after', Math.round((Date.now() - t0) / 1000), 's');
await p.keyboard.press('Shift');
await p.evaluate(() => {
  const A = window.__praha.app;
  const S = A.sound;
  const L = (window.__log = { cost: [], max: {}, once: {}, doors: 0, asks: 0, voices: 0, cap: new Set() });
  const up = S.update.bind(S);
  S.update = (...a) => {
    const t = performance.now();
    up(...a);
    const d = performance.now() - t;
    if (d > 0.02) L.cost.push(d);
    for (const e of S.emitters.out) L.max[e.sound] = Math.max(L.max[e.sound] ?? 0, e.heard);
    L.voices = Math.max(L.voices, S.player.voiceCount);
  };
  const pl = S.player.play.bind(S.player);
  S.player.play = (n, ...a) => {
    const ok = pl(n, ...a);
    L.once[n] = (L.once[n] ?? 0) + 1;
    return ok;
  };
  setInterval(
    () =>
      A.agents.sim.query('doors').then((d) => {
        L.asks++;
        if (d?.length) L.doors++;
      }),
    1000,
  );
});
// name, time, weather, x, z, eye height, heading, seconds
const P = [
  ['old-town-noon', '2027-06-09T11:59:40+02:00', 'clear', 0, 0, 1.8, 0, 16],
  ['bridge-dawn', '2027-05-12T05:30:00+02:00', 'clear', -700, 112, 1.8, 90, 10],
  ['bridge-afternoon', '2027-06-12T16:20:00+02:00', 'clear', -700, 112, 1.8, 90, 12],
  ['tram-stop', '2027-06-09T08:20:00+02:00', 'clear', -112, 1107, 1.8, 0, 30],
  ['malostranske', '2027-06-09T17:10:00+02:00', 'clear', -1253, -56, 1.8, 0, 30],
  ['magistrala', '2027-06-09T08:10:00+02:00', 'clear', 680, 890, 1.8, 0, 10],
  ['rain-night', '2027-10-13T22:50:00+02:00', 'rain', -112, 1107, 1.8, 0, 10],
  ['xmas-market', '2026-12-18T17:00:00+01:00', 'clear', 0, 0, 1.8, 0, 12],
  ['high', '2027-06-09T11:00:00+02:00', 'clear', 0, 300, 900, 0, 8],
];
for (const [id, time, wx, x, z, up, h, s] of P) {
  if (pick && !pick.includes(id)) continue;
  await p.evaluate(
    ([time, wx, x, z, up, h]) => {
      const A = window.__praha.app;
      A.setWeather(wx);
      A.setTime(Date.parse(time));
      A.eye(x, z, up, h, up > 100 ? -40 : 0, A.tiles.streetAt(x, z) || A.tiles.heightAt(x, z));
    },
    [time, wx, x, z, up, h],
  );
  await p.waitForTimeout(4000);
  await p.evaluate(() => {
    const L = window.__log;
    L.cost.length = 0;
    L.max = {};
    L.once = {};
    L.doors = L.asks = L.voices = 0;
  });
  await p.waitForTimeout(s * 1000);
  const r = await p.evaluate(() => {
    const L = window.__log;
    const c = [...L.cost].sort((a, b) => a - b);
    return {
      loops: Object.entries(L.max)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 16)
        .map(([n, v]) => n + ' ' + v.toFixed(2))
        .join(', '),
      once: Object.entries(L.once)
        .map(([n, k]) => n + '×' + k)
        .join(' '),
      look:
        'p50 ' +
        c[c.length >> 1]?.toFixed(2) +
        ' p95 ' +
        c[Math.floor(c.length * 0.95)]?.toFixed(2) +
        ' n ' +
        c.length,
      doors: L.doors + '/' + L.asks,
      voices: L.voices,
    };
  });
  console.log(
    `\n${id}\n  ${r.loops}\n  once: ${r.once}\n  look ms: ${r.look}  voices ${r.voices}  doors closing ${r.doors} s`,
  );
}
console.log('errors', errs);
await b.close();
