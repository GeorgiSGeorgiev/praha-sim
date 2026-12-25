// A small map of all Prague (overview.json) with every construction project on it: the D0 ring and metro D lie
// outside the 3D area. A line is dashed until its project is finished; a click opens the project's card.
import { useEffect, useState } from 'preact/hooks';
import type { Catalog } from '../data/catalog';
import { lang, t } from '../i18n';
import type { ProjectStore } from '../projects/store';
import type { Project } from '../projects/types';

export interface Overview {
  momc: { name: string; rings: number[][] }[];
  area: number[][];
  rivers: number[][];
  roads: number[][];
  metro: number[][];
}

const W = 340;
const PAD = 6;

/** SVG path data of polylines (x, z pairs). */
export function pathOf(lines: readonly number[][], close = false): string {
  return lines
    .map((l) => {
      let d = '';
      for (let i = 0; i + 1 < l.length; i += 2) d += `${i ? 'L' : 'M'}${l[i]} ${l[i + 1]}`;
      return close ? `${d}Z` : d;
    })
    .join('');
}

/** The box around all districts, as [x, z, width, depth]. */
export function boxOf(o: Overview): [number, number, number, number] {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const m of o.momc)
    for (const r of m.rings)
      for (let i = 0; i + 1 < r.length; i += 2) {
        x0 = Math.min(x0, r[i]!);
        x1 = Math.max(x1, r[i]!);
        z0 = Math.min(z0, r[i + 1]!);
        z1 = Math.max(z1, r[i + 1]!);
      }
  return [x0, z0, x1 - x0, z1 - z0];
}

interface Props {
  catalog: Catalog;
  store: ProjectStore;
  open: string | null;
  onOpen: (p: Project) => void;
}

export function OverviewMap({ catalog, store, open, onOpen }: Props) {
  const l = lang.value;
  const [o, setO] = useState<Overview | null>(null);
  useEffect(() => {
    let live = true;
    void catalog
      .global<Overview>('overview')
      .then((v) => live && setO(v))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [catalog]);
  if (!o) return null;
  const [x, z, w, h] = boxOf(o);
  const px = w / (W - 2 * PAD); // metres per pixel
  const pad = PAD * px;
  return (
    <figure class="overview-map">
      <svg
        viewBox={`${x - pad} ${z - pad} ${w + 2 * pad} ${h + 2 * pad}`}
        role="group"
        aria-label={t('overview.label')}
      >
        <path class="om-land" d={o.momc.map((m) => pathOf(m.rings, true)).join('')} stroke-width={px} />
        <path class="om-area" d={pathOf(o.area, true)} stroke-width={px} />
        <path class="om-river" d={pathOf(o.rivers)} stroke-width={3 * px} />
        <path class="om-road" d={pathOf(o.roads)} stroke-width={1.5 * px} />
        <path class="om-metro" d={pathOf(o.metro)} stroke-width={1.2 * px} />
        {store.list.map((p) => {
          const done = store.finished(p.id);
          const cls = `om-project${done ? ' done' : ''}${open === p.id ? ' open' : ''}`;
          const name = `${p.name[l]}, ${done ? t('projects.finished') : t(`projects.status.${p.status}`)}`;
          return (
            <g
              key={p.id}
              class={cls}
              role="button"
              tabIndex={0}
              aria-label={name}
              aria-pressed={open === p.id}
              onClick={() => onOpen(p)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onOpen(p);
              }}
            >
              <title>{name}</title>
              {p.area === 'overview' ? (
                <>
                  <path class="om-hit" d={pathOf(p.lines.map((k) => k.path))} stroke-width={14 * px} />
                  <path
                    class={`om-line ${p.kind}`}
                    d={pathOf(p.lines.map((k) => k.path))}
                    stroke-width={3.5 * px}
                    stroke-dasharray={done ? undefined : `${5 * px} ${3.5 * px}`}
                  />
                </>
              ) : (
                <circle class="om-dot" cx={p.x} cy={p.z} r={4 * px} stroke-width={1.2 * px} />
              )}
            </g>
          );
        })}
      </svg>
      <figcaption class="small">
        <span class="om-key ring" /> {t('overview.ring')} <span class="om-key metro" /> {t('overview.metroD')}{' '}
        <span class="om-key dot" /> {t('overview.inArea')}. {t('overview.dashed')}
      </figcaption>
    </figure>
  );
}
