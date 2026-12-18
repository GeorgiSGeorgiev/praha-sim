// World markers (M6b Part 3): one HTML overlay, an icon with a progress ring above each incident,
// coloured by state (red active, amber being dealt with, green over). Positions are projected every
// frame straight into the elements' transforms (no re-render); at most 12, the nearest the view
// target. A click flies the camera there. Not in the tab order: the incident cards have the same
// actions by keyboard.
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import type { AppHandle } from '../../render/app';
import { Icon } from '../icons';
import { flyTo } from './IncidentTracker';
import { incidents, type Incident } from './store';

const MAX_MARKERS = 12;
const R = 15;
const RING = 2 * Math.PI * R;

/** Only one frame callback per app (AppHandle.onFrame has no removal); it calls the current one. */
const frameFn = new WeakMap<AppHandle, { fn: (() => void) | null }>();

function nearest(app: AppHandle, list: Incident[]): Incident[] {
  if (list.length <= MAX_MARKERS) return list;
  const tg = app.target();
  return list
    .slice()
    .sort(
      (a, b) => Math.hypot(a.view.x - tg.x, a.view.z - tg.z) - Math.hypot(b.view.x - tg.x, b.view.z - tg.z),
    )
    .slice(0, MAX_MARKERS);
}

export function WorldMarkers({ app }: { app: AppHandle }) {
  const shown = nearest(app, incidents.value);
  const layer = useRef<HTMLDivElement>(null);
  const pos = useRef(new Map<string, { x: number; z: number; lift: number }>());
  pos.current.clear();
  for (const i of shown) pos.current.set(String(i.e.id), { x: i.view.x, z: i.view.z, lift: i.view.lift });

  useEffect(() => {
    let slot = frameFn.get(app);
    if (!slot) {
      const s: { fn: (() => void) | null } = { fn: null };
      frameFn.set(app, s);
      app.onFrame(() => s.fn?.());
      slot = s;
    }
    slot.fn = () => {
      const root = layer.current;
      if (!root || root.childElementCount === 0) return;
      const cam = app.rig.camera;
      const v = cam.matrixWorldInverse.elements;
      const p = cam.projectionMatrix.elements;
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (const el of root.children as HTMLCollectionOf<HTMLElement>) {
        const at = pos.current.get(el.dataset.id ?? '');
        if (!at) continue;
        const g = app.tiles.heightAt(at.x, at.z);
        const y = (Number.isFinite(g) ? g : app.rig.controls.target.y) + at.lift;
        // view space (column-major matrices), then clip space
        const vx = v[0]! * at.x + v[4]! * y + v[8]! * at.z + v[12]!;
        const vy = v[1]! * at.x + v[5]! * y + v[9]! * at.z + v[13]!;
        const vz = v[2]! * at.x + v[6]! * y + v[10]! * at.z + v[14]!;
        const cx = p[0]! * vx + p[4]! * vy + p[8]! * vz + p[12]!;
        const cy = p[1]! * vx + p[5]! * vy + p[9]! * vz + p[13]!;
        const cw = p[3]! * vx + p[7]! * vy + p[11]! * vz + p[15]!;
        const sx = ((cx / cw + 1) / 2) * w;
        const sy = ((1 - cy / cw) / 2) * h;
        const off = cw <= 0 || sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40;
        el.style.visibility = off ? 'hidden' : 'visible';
        if (!off) el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
      }
    };
    return () => {
      if (slot) slot.fn = null;
    };
  }, [app]);

  return (
    <div class="panel world-markers" ref={layer}>
      {shown.map((i) => {
        const v = i.view;
        const pct = Math.round(v.progress * 100);
        return (
          <button
            type="button"
            key={i.e.id}
            data-id={String(i.e.id)}
            class={`wmarker ${v.state}`}
            tabIndex={-1}
            style={{ visibility: 'hidden' }}
            aria-label={`${t(v.kind)}${i.place ? `, ${i.place}` : ''}: ${pct} %. ${t('incident.show')}`}
            onClick={() => flyTo(app, v.x, v.z)}
          >
            <svg class="ring" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r={R} class="ring-bg" />
              <circle
                cx="18"
                cy="18"
                r={R}
                class="ring-fg"
                stroke-dasharray={`${(RING * v.progress).toFixed(1)} ${RING.toFixed(1)}`}
                transform="rotate(-90 18 18)"
              />
            </svg>
            <span class="wmarker-icon">
              <Icon name={v.icon} size={16} />
            </span>
          </button>
        );
      })}
    </div>
  );
}
