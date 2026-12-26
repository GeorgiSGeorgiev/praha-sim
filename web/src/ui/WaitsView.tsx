// Debug view of who waits for whom (?waits=1, or its switch in the ?debug=1 panel; M9 round 1): over every vehicle
// that stands and everybody who waits at a crossing its reason, for how long and the manoeuvre it is on, and a
// line to the one it waits for. Members of a ring, each waiting for the next, are drawn in another colour.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import { WR } from '../sim/waits';

/** Milliseconds between two questions to the simulation, and the most rows drawn (the nearest first). */
const ASK_MS = 300;
const MOST = 90;
/** Labels only for what is nearer than this to the camera (m), and waits longer than this (s). */
const LABEL_M = 420;
const LEAST_S = 1;
const LIFT_M = 2.2;

interface Wait {
  slot: number;
  by: number;
  id: number;
  ring: boolean;
  text: string;
}

/** The rows as drawn: rings found by following each one to whom it waits for. */
export function readWaits(rows: readonly number[][]): Wait[] {
  const of = new Map(rows.map((r) => [r[WR.slot]!, r]));
  const ring = new Set<number>();
  for (const r of rows) {
    const path: number[] = [];
    let s = r[WR.slot]!;
    while (of.has(s) && !path.includes(s)) {
      path.push(s);
      s = of.get(s)![WR.by]!;
    }
    const k = path.indexOf(s);
    if (k >= 0) for (const q of path.slice(k)) ring.add(q);
  }
  return rows
    .filter((r) => r[WR.secs]! >= LEAST_S || ring.has(r[WR.slot]!))
    .map((r) => {
      const by = r[WR.by]! >= 0 ? of.get(r[WR.by]!)?.[WR.id] : undefined;
      const man = r[WR.man]! ? ` · ${t(`waits.man.${r[WR.man]}` as I18nKey)}` : '';
      const whom = by === undefined ? '' : ` #${by}`;
      return {
        slot: r[WR.slot]!,
        by: r[WR.by]!,
        id: r[WR.id]!,
        ring: ring.has(r[WR.slot]!),
        text: `#${r[WR.id]} ${t(`waits.why.${r[WR.why]}` as I18nKey)}${whom} · ${Math.round(r[WR.secs]!)} s${man}`,
      };
    });
}

export function WaitsView({ app }: { app: AppHandle }) {
  const [rows, setRows] = useState<Wait[]>([]);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    let live = true;
    let asked = false;
    const id = window.setInterval(() => {
      if (asked) return;
      asked = true;
      void app.agents.sim.query('waits').then((r) => {
        asked = false;
        if (!live || !Array.isArray(r)) return;
        const p = app.agents.sim.pos;
        const c = app.target();
        const far = (w: Wait) => Math.hypot(p[w.slot * 4]! - c.x, p[w.slot * 4 + 2]! - c.z);
        setRows(readWaits(r as number[][]).sort((a, b) => far(a) - far(b)).slice(0, MOST)); // prettier-ignore
      });
    }, ASK_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [app]);

  // every frame: where the agents are on screen now
  useEffect(() => {
    let raf = 0;
    const v = app.rig.camera.position.clone();
    const at = (slot: number): [number, number, number] | null => {
      const p = app.agents.sim.pos;
      v.set(p[slot * 4]!, p[slot * 4 + 1]! + LIFT_M, p[slot * 4 + 2]!);
      const d = v.distanceTo(app.rig.camera.position);
      v.project(app.rig.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) return null;
      return [((v.x + 1) / 2) * window.innerWidth, ((1 - v.y) / 2) * window.innerHeight, d];
    };
    const draw = () => {
      raf = window.requestAnimationFrame(draw);
      const gs = svg.current?.children;
      if (!gs) return;
      for (let k = 0; k < gs.length; k++) {
        const g = gs[k] as SVGGElement;
        const w = rows[k];
        const a = w && at(w.slot);
        g.style.display = a ? '' : 'none';
        if (!a || !w) continue;
        const b = w.by >= 0 ? at(w.by) : null;
        const [line, dot, label] = g.children as unknown as [
          SVGLineElement,
          SVGCircleElement,
          SVGTextElement,
        ];
        const to = b ?? a;
        line.setAttribute('x1', `${a[0]}`);
        line.setAttribute('y1', `${a[1]}`);
        line.setAttribute('x2', `${to[0]}`);
        line.setAttribute('y2', `${to[1]}`);
        dot.setAttribute('cx', `${a[0]}`);
        dot.setAttribute('cy', `${a[1]}`);
        label.setAttribute('x', `${a[0] + 6}`);
        label.setAttribute('y', `${a[1] - 6}`);
        label.style.display = a[2] < LABEL_M ? '' : 'none';
      }
    };
    draw();
    return () => window.cancelAnimationFrame(raf);
  }, [app, rows]);

  return (
    <svg class="waits-view" ref={svg} role="img" aria-label={t('waits.title')}>
      {rows.map((w) => (
        <g key={w.id} class={w.ring ? 'ring' : ''}>
          <line />
          <circle r="3" />
          <text>{w.text}</text>
        </g>
      ))}
    </svg>
  );
}
