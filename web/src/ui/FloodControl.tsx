import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { AppHandle } from '../render/app';
import { EVENT, FLOOD_ITEM } from '../sim/protocol';
import { Estimate } from './Estimate';
import { FloodCourse } from './FloodCourse';

/** Named discharges at Chuchle (m³/s; data/curated/flood.yaml). The years are proper names, kept as is. */
const MARKS: [number, string][] = [
  [1770, 'Q5'],
  [2720, 'Q20'],
  [3210, '2013'],
  [3440, 'Q50'],
  [4020, 'Q100'],
  [5160, '2002'],
];

function nearestMark(q: number): string {
  for (const [v, name] of MARKS) if (Math.abs(v - q) <= 40) return String(name);
  return '';
}

/**
 * The flood: pick one by its peak and it runs its course over about a week of game time (M6b Part 5), or set
 * the Vltava's discharge at Chuchle and the barriers by hand under "advanced". Shows what it shuts.
 */
export function FloodControl({ app }: { app: AppHandle }) {
  const [asked, setQ] = useState(0);
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const ev = app.agents.sim.events.find((e) => e.kind === EVENT.flood);
  const progress = ev ? (ev.items[1] ?? 0) : 0;
  const up = ev ? (ev.items[2] ?? 0) > 0 : false;
  const roads = ev ? (ev.items[3] ?? 0) : 0;
  const walks = ev ? (ev.items[4] ?? 0) : 0;
  // the sim's discharge once it has answered, what was asked until then
  const q = ev ? (ev.items[0] ?? 0) : asked;
  const mark = nearestMark(q);
  const value = q === 0 ? t('flood.none') : `${q} m³/s${mark ? ` · ${mark}` : ''}`;
  const send = (v: number) => {
    setQ(v);
    // set by hand out of nothing: the city has its barriers up before the water comes
    app.agents.sim.post(ev || !v ? { t: 'flood', q: v } : { t: 'flood', q: v, barriers: 'up' });
  };
  const peak = ev ? (ev.items[FLOOD_ITEM.peak] ?? 0) : 0;
  return (
    <div class="flood">
      <p class="small">{t('flood.pick')}</p>
      <div class="speeds" role="group" aria-label={t('flood.scenarios')}>
        {MARKS.map(([v, name]) => (
          <button
            type="button"
            key={v}
            aria-pressed={peak === v}
            aria-label={`${name}, ${v} m³/s`}
            onClick={() => app.agents.sim.post({ t: 'flood', course: v })}
          >
            {name}
          </button>
        ))}
        <button
          type="button"
          disabled={!ev}
          onClick={() => {
            setQ(0);
            app.agents.sim.post({ t: 'flood', course: 0 });
          }}
        >
          {t('flood.off')}
        </button>
      </div>
      {ev && <FloodCourse app={app} e={ev} />}
      <details class="advanced">
        <summary>{t('flood.advanced')}</summary>
        <label class="slider">
          <span class="label">{t('flood.title')}</span> {value}
          <input
            type="range"
            min={0}
            max={6000}
            step={10}
            value={q}
            list="flood-marks"
            aria-valuetext={value}
            onChange={(e) => send(Number((e.currentTarget as HTMLInputElement).value))}
          />
          <datalist id="flood-marks">
            {MARKS.map(([v, name]) => (
              <option key={v} value={v} label={name} />
            ))}
          </datalist>
        </label>
        <div class="small">
          <button
            type="button"
            onClick={() =>
              app.agents.sim.post({ t: 'flood', barriers: progress > 0 || up ? 'remove' : 'deploy' })
            }
          >
            {progress > 0 || up ? t('flood.removeBarriers') : t('flood.deployBarriers')}
          </button>{' '}
          {progress > 0 && progress < 1 && (
            <span>{t('flood.building').replace('{p}', String(Math.round(progress * 100)))}</span>
          )}
          {up && <span>{t('flood.barriersUp')}</span>}
        </div>
      </details>
      {q > 0 && (
        <div class="small" role="status">
          {t('flood.closed').replace('{roads}', String(roads)).replace('{walks}', String(walks))}
          {ev?.names && ev.names.length > 0 && (
            <>
              {' '}
              {t('flood.metro')}{' '}
              {ev.names.map((n) => n.replace(/^Metro /, '').replace(/ \(.*\)$/, '')).join(', ')}{' '}
              <Estimate why="flood.metroEstimate" />
            </>
          )}
        </div>
      )}
    </div>
  );
}
