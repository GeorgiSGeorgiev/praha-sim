import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { Catalog } from '../data/catalog';
import type { AppHandle } from '../render/app';
import { incidents } from './incidents/store';

interface Districts {
  area: { rings: number[][] };
  momc: { rings: number[][] }[];
  water: number[][];
}

const SIZE = 200;
const MARGIN = 300;
const STEP = 250; // metres per arrow key press
/** Incident dots (Okabe-Ito, colour-blind safe): vermilion active, orange being dealt with, green over. */
const DOT = { active: '#d55e00', dealt: '#e69f00', over: '#009e73' } as const;

/** 2D overview: pilot outline, municipal districts, the Vltava, the current view footprint and incidents. */
export function Minimap({ app, catalog }: { app: AppHandle; catalog: Catalog }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [d, setD] = useState<Districts | null>(null);
  const b = catalog.index.bounds;
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) + 2 * MARGIN;
  const ox = (b.minX + b.maxX) / 2 - span / 2;
  const oz = (b.minZ + b.maxZ) / 2 - span / 2;
  const px = (x: number) => ((x - ox) / span) * SIZE;
  const pz = (z: number) => ((z - oz) / span) * SIZE;

  useEffect(() => {
    catalog.global<Districts>('districts').then(setD);
  }, []);

  useEffect(() => {
    if (!d) return;
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const path = (ring: number[]) => {
      ctx.beginPath();
      for (let i = 0; i < ring.length; i += 2) {
        if (i === 0) ctx.moveTo(px(ring[0]!), pz(ring[1]!));
        else ctx.lineTo(px(ring[i]!), pz(ring[i + 1]!));
      }
      ctx.closePath();
    };
    const draw = () => {
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.fillStyle = '#3f4a3a';
      for (const r of d.area.rings) {
        path(r);
        ctx.fill();
      }
      ctx.fillStyle = '#2f6f9a';
      for (const r of d.water) {
        path(r);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      for (const m of d.momc)
        for (const r of m.rings) {
          path(r);
          ctx.stroke();
        }
      const f = app.viewFootprint();
      ctx.beginPath();
      f.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), pz(z)) : ctx.moveTo(px(x), pz(z))));
      ctx.closePath();
      ctx.fillStyle = 'rgba(228,179,74,0.18)';
      ctx.fill();
      ctx.strokeStyle = '#e4b34a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const tg = app.target();
      ctx.fillStyle = '#e4b34a';
      ctx.fillRect(px(tg.x) - 2, pz(tg.z) - 2, 4, 4);
      // incidents: a dot each, coloured like their world marker
      for (const i of incidents.value) {
        ctx.beginPath();
        ctx.arc(px(i.view.x), pz(i.view.z), 4, 0, Math.PI * 2);
        ctx.fillStyle = DOT[i.view.state];
        ctx.fill();
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };
    draw();
    const id = window.setInterval(draw, 150);
    return () => window.clearInterval(id);
  }, [d]);

  const moveTo = (clientX: number, clientY: number) => {
    const r = canvas.current!.getBoundingClientRect();
    app.moveTarget(ox + ((clientX - r.left) / r.width) * span, oz + ((clientY - r.top) / r.height) * span);
  };

  return (
    <div class="panel minimap">
      <canvas
        ref={canvas}
        width={SIZE}
        height={SIZE}
        tabIndex={0}
        role="img"
        aria-label={t('minimap.label')}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
          moveTo(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => e.buttons === 1 && moveTo(e.clientX, e.clientY)}
        onKeyDown={(e) => {
          const tg = app.target();
          const delta: Record<string, [number, number]> = {
            ArrowUp: [0, -STEP],
            ArrowDown: [0, STEP],
            ArrowLeft: [-STEP, 0],
            ArrowRight: [STEP, 0],
          };
          const dlt = delta[e.key];
          if (dlt) {
            e.preventDefault();
            app.moveTarget(tg.x + dlt[0], tg.z + dlt[1]);
          }
        }}
      />
    </div>
  );
}
