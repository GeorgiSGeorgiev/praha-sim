// How happy the people of a house are (sim/mood/): the value, its three strongest reasons, and all of them
// with their sources on request; the same for a district. Asked of the simulation once a second.
import { useEffect, useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import type { DistrictMood, HomeMood as Mood } from '../sim/mood';
import type { Factor } from '../sim/mood/model';
import { Estimate } from './Estimate';

export type AskSim = (what: string) => Promise<unknown>;
type Factors = Record<string, Factor>;

const ASK_MS = 1000;

/** The simulation's answer to `what`, asked again every second. */
export function useSim<T>(ask: AskSim, what: string): T | null {
  const [got, setGot] = useState<{ what: string; value: T | null }>({ what, value: null });
  useEffect(() => {
    let live = true;
    const go = (): void => void ask(what).then((v) => live && setGot({ what, value: v as T | null }));
    go();
    const id = window.setInterval(go, ASK_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [ask, what]);
  return got.what === what ? got.value : null;
}

const locale = (): string => (lang.value === 'cs' ? 'cs-CZ' : 'en-GB');
export const signed = (v: number): string =>
  new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: 'exceptZero',
  }).format(v);

/** What was measured, in words ("62 dB", "stop 240 m away"). */
function measured(factor: string, value: number): string {
  if (factor === 'flood') return t(value >= 1 ? 'mood.val.flooded' : 'mood.val.floodRisk');
  if (factor === 'transit' && value > 120) return t('mood.val.noService');
  const round = factor === 'finished' || factor === 'site' || factor === 'event' ? 10 : 1;
  const v = Math.round(value / round) * round;
  return t(`mood.val.${factor}` as I18nKey).replace('{v}', v.toLocaleString(locale()));
}

export function Meter({ value, label }: { value: number; label: string }) {
  const v = Math.round(value);
  return (
    <div
      class="mood-meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
    >
      <strong data-testid="mood-value">{v}</strong>
      <span class="bar" aria-hidden="true">
        <span style={{ width: `${v}%` }} />
      </span>
      <span class="small">{t('mood.of100')}</span>
    </div>
  );
}

function Reasons({
  rows,
  factors,
}: {
  rows: { factor: string; points: number; value?: number }[];
  factors: Factors;
}) {
  const l = lang.value;
  return (
    <ul class="mood-reasons">
      {rows.map((r) => (
        <li key={r.factor} data-factor={r.factor}>
          <span class="points">{signed(r.points)}</span>
          <span>
            {factors[r.factor]?.name[l] ?? r.factor}
            {r.value !== undefined && <span class="label"> · {measured(r.factor, r.value)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Sources({ rows, factors }: { rows: { factor: string }[]; factors: Factors }) {
  const seen = new Map<string, string>();
  for (const r of rows) for (const s of factors[r.factor]?.sources ?? []) seen.set(s.url, s.title);
  return (
    <p class="small sources">
      {t('info.sources')}:{' '}
      {[...seen].map(([url, title], i) => (
        <span key={url}>
          {i > 0 && ' · '}
          <a href={url} target="_blank" rel="noopener noreferrer">
            {title}
          </a>
        </span>
      ))}
    </p>
  );
}

function Body({
  name,
  value,
  rows,
  top = 3,
  factors,
}: {
  name: string;
  value: number;
  top?: number;
  rows: { factor: string; points: number; value?: number }[];
  factors: Factors;
}) {
  return (
    <section class="mood" aria-label={name}>
      <h3>
        {name} <Estimate why="mood.why" />
      </h3>
      <Meter value={value} label={name} />
      <Reasons rows={rows.slice(0, top)} factors={factors} />
      <details>
        <summary>{t('mood.all')}</summary>
        {rows.length > top && <Reasons rows={rows.slice(top)} factors={factors} />}
        <p class="small">{t('mood.note')}</p>
        <Sources rows={rows} factors={factors} />
      </details>
    </section>
  );
}

/** The happiness of the house with this building id; nothing where nobody lives. */
export function HomeMood({
  id,
  ask,
  title,
  first,
}: {
  id: number;
  ask: AskSim;
  title?: string;
  /** Which reasons come first (a person's card: what bothers them); the others are under "All". */
  first?: (r: { factor: string; points: number }) => boolean;
}) {
  const m = useSim<Mood>(ask, `mood:house:${id}`);
  const factors = useSim<Factors>(ask, 'mood:factors');
  if (!m || !factors) return null;
  const rows = first ? [...m.reasons.filter(first), ...m.reasons.filter((r) => !first(r))] : m.reasons;
  const top = first && Math.min(3, m.reasons.filter(first).length);
  return <Body name={title ?? t('mood.title')} value={m.value} rows={rows} top={top} factors={factors} />;
}

/** The mean over the people of a district ('' the whole area). */
export function DistrictHappiness({ name, ask }: { name: string; ask: AskSim }) {
  const all = useSim<DistrictMood[]>(ask, 'mood:districts');
  const factors = useSim<Factors>(ask, 'mood:factors');
  const d = all?.find((r) => r.name === name);
  if (!d || !factors) return null;
  return (
    <Body
      name={t('mood.district').replace('{name}', name || t('mood.area'))}
      value={d.value}
      rows={d.reasons}
      factors={factors}
    />
  );
}
