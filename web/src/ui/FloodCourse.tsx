// A flood's course on its incident card and in the drawer (M6b Part 5): the discharge over time as a small
// chart with "now" marked, what phase it is in, the barrier sections, and buttons that skip ahead (the
// game clock moves with the flood).
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import { BASE_Q, courseQ, COURSE_H, PHASE } from '../sim/events/flood-course';
import { FLOOD_ITEM, type SimEvent } from '../sim/protocol';
import { Estimate } from './Estimate';

const W = 240;
const H = 48;
const SKIPS = [12, 24, 48] as const;

const PHASE_KEY: Record<number, I18nKey> = {
  [PHASE.warning]: 'flood.phase.warning',
  [PHASE.rising]: 'flood.phase.rising',
  [PHASE.peak]: 'flood.phase.peak',
  [PHASE.falling]: 'flood.phase.falling',
  [PHASE.after]: 'flood.phase.after',
};

function bits(m: number): number {
  let n = 0;
  for (let v = m; v; v &= v - 1) n++;
  return n;
}

function path(peak: number): string {
  let d = '';
  for (let h = 0; h <= COURSE_H; h += 3) {
    const x = (h / COURSE_H) * W;
    const y = H - 2 - ((courseQ(peak, h) - BASE_Q) / (peak - BASE_Q || 1)) * (H - 8);
    d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

/** Nothing for a flood set by hand (it has no course). */
export function FloodCourse({ app, e }: { app: AppHandle; e: SimEvent }) {
  const it = e.items;
  const peak = it[FLOOD_ITEM.peak] ?? 0;
  if (!peak) return null;
  const hours = it[FLOOD_ITEM.hours] ?? 0;
  const q = it[FLOOD_ITEM.q] ?? 0;
  const x = (Math.min(hours, COURSE_H) / COURSE_H) * W;
  const y = H - 2 - ((courseQ(peak, hours) - BASE_Q) / (peak - BASE_Q || 1)) * (H - 8);
  const line = path(peak);
  const phase = t(PHASE_KEY[it[FLOOD_ITEM.phase] ?? 0] ?? 'flood.phase.warning');
  const day = t('flood.day').replace('{d}', String(Math.floor(hours / 24) + 1));
  const lost = bits(it[FLOOD_ITEM.lost] ?? 0);
  const label = t('flood.chart')
    .replace('{q}', String(q))
    .replace('{peak}', String(peak))
    .replace('{phase}', phase);
  return (
    <div class="flood-course">
      <p class="small">
        {phase} · {day} · {q} m³/s <Estimate why="flood.courseEstimate" />
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="none">
        <path class="area" d={`${line}L${W} ${H}L0 ${H}Z`} />
        <path class="line" d={line} />
        <line class="now" x1={x} x2={x} y1={0} y2={H} />
        <circle class="now" cx={x} cy={y} r={3} />
      </svg>
      <p class="small">
        {t('flood.sections')
          .replace('{up}', String(bits(it[FLOOD_ITEM.up] ?? 0)))
          .replace('{n}', String(it[FLOOD_ITEM.sections] ?? 0))}
        {lost > 0 && ` ${t('flood.lost').replace('{n}', String(lost))}`}
        {(it[FLOOD_ITEM.metroOff] ?? 0) > 0 && ` ${t('flood.metroOff')}`}
      </p>
      <div class="speeds" role="group" aria-label={t('flood.skip')}>
        {SKIPS.map((h) => (
          <button
            type="button"
            key={h}
            aria-label={t('flood.skipBy').replace('{h}', String(h))}
            onClick={() => app.skipTime(h)}
          >
            +{h} h
          </button>
        ))}
      </div>
    </div>
  );
}
