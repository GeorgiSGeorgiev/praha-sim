// The card of a vehicle clicked on the street (M9 part 3): what it is and does now, who sits in it (invented), from
// where to where it drives (the way the simulation has it take, drawn on the map), what the driver listens to; of a
// tram, bus, metro or train its line, next stop, delay and how full it is.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import type { Catalog } from '../data/catalog';
import type { RadioStation } from '../data/content';
import { idDice, type Occupant } from '../sim/mood/occupants';
import { isCarKind, KIND } from '../sim/kinds';
import type { RoadProfile } from '../sim/traffic/profile';
import type { TransitProfile } from '../sim/transit/profile';
import { Estimate } from './Estimate';
import { useSim, type AskSim } from './HomeMood';
import { Icon } from './icons';
import { fill } from './incidents/describe';
import type { TransitNames } from './ride';
import { capitalizeFirst } from './text';
import { usePlace } from './use-place';

export type VehicleInfo = (RoadProfile & { who: Occupant[] }) | TransitProfile;

/** Kinds that share a name with another one. */
const SAME: Record<number, number> = {
  [KIND.trailer]: KIND.tractor,
  [KIND.ladderUp]: KIND.ladder,
  [KIND.truck18]: KIND.truck,
  [KIND.truck35]: KIND.truck,
};
/** Vehicles whose driver may have a radio on, and the share who do (estimate). */
const RADIO = new Set<number>([KIND.van, KIND.taxi, KIND.truck, KIND.truck35, KIND.truck18, KIND.tractor]); // prettier-ignore
const LISTENS = 0.55;
/** Below this it is on time (s). */
const LATE_S = 60;
/** A stand is worth telling from here on (s). */
const STOOD_S = 3;

/** What vehicle `id` has on, or null: a station as often as it is listened to in Prague. */
export function stationOf(id: number, kind: number, list: readonly RadioStation[]): RadioStation | null {
  if ((!RADIO.has(kind) && !isCarKind(kind)) || !list.length || idDice(id, 50) >= LISTENS) return null;
  let r = idDice(id, 51) * list.reduce((n, s) => n + s.weight, 0);
  return list.find((s) => (r -= s.weight) < 0) ?? list[0]!;
}

export function VehicleCard({
  id,
  catalog,
  radio,
  ask,
  follow,
  onClose,
}: {
  id: number;
  catalog: Catalog;
  radio: readonly RadioStation[];
  ask: AskSim;
  /** The Follow button, for what has this name. */
  follow: (name: string) => ComponentChildren;
  onClose: () => void;
}) {
  const now = useSim<VehicleInfo>(ask, `vehicle:${id}`);
  const last = useRef<{ id: number; v: VehicleInfo } | null>(null);
  if (last.current?.id !== id) last.current = null;
  if (now) last.current = { id, v: now };
  const v = last.current?.v ?? null;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [id]);
  const kind = v ? t(`vehicle.kind.${SAME[v.kind] ?? v.kind}` as I18nKey) : t('vehicle.title');
  const names = useNames(catalog);
  const line = v?.type === 'transit' ? names?.routes[v.route]?.[0] : undefined;
  const title =
    v?.type === 'transit' ? `${t(`vehicle.mode.${v.mode}` as I18nKey)} ${line ?? ''}`.trim() : kind;
  return (
    <aside
      class="panel info person vehicle"
      aria-label={t('vehicle.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 tabIndex={-1} ref={heading} data-testid="vehicle-kind">
          {title}
        </h2>
        <button type="button" class="icon" aria-label={t('info.close')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {now && follow(title)}
      {v?.type === 'road' && <Road v={v} live={!!now} catalog={catalog} radio={radio} />}
      {v?.type === 'transit' && names && <Line v={v} live={!!now} names={names} />}
    </aside>
  );
}

function Stood({ v }: { v: VehicleInfo }) {
  if (v.stood < STOOD_S || !v.why) return null;
  return (
    <p>{fill(t('vehicle.stands'), { why: t(`waits.why.${v.why}` as I18nKey), n: Math.round(v.stood) })}</p>
  );
}

function Road({
  v,
  live,
  catalog,
  radio,
}: {
  v: Extract<VehicleInfo, { type: 'road' }>;
  live: boolean;
  catalog: Catalog;
  radio: readonly RadioStation[];
}) {
  const from = usePlace(catalog, v.from);
  const to = usePlace(catalog, v.goal);
  const here = usePlace(catalog, v.doing === 'parked' || v.doing === 'delivers' ? v : null);
  const parked = v.doing === 'parked';
  const station = parked ? null : stationOf(v.id, v.kind, radio);
  return (
    <>
      <p data-testid="vehicle-doing">
        {live ? fill(t(`vehicle.do.${v.doing}` as I18nKey), { street: here || '…' }) : t('vehicle.gone')}
        {live && v.speed > 0.5 && `, ${Math.round(v.speed * 3.6)} km/h`}
      </p>
      {live && <Stood v={v} />}
      {v.from && <p>{fill(t('vehicle.from'), { street: from || '…' })}</p>}
      {live && v.goal && (
        <p data-testid="vehicle-goal">
          {fill(t(`vehicle.to.${v.goal.end}` as I18nKey), { street: to || '…' })}{' '}
          {v.metres > 0 && fill(t('vehicle.km'), { km: km(v.metres) })}
        </p>
      )}
      {!parked && v.who.length > 0 && (
        <>
          <h3>{t('vehicle.inside')}</h3>
          <ul class="plain">
            {v.who.map((o, k) => (
              <li key={k}>
                {o.name ? `${o.name}, ${o.age}` : t(`vehicle.role.${o.role}` as I18nKey)}
                {o.name && <span class="small"> ({t(`vehicle.role.${o.role}` as I18nKey)})</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {station && (
        <p>
          {t('vehicle.radio')} <strong>{station.name}</strong> ({station.genre[lang.value]}){' '}
          <a href={station.player} target="_blank" rel="noopener noreferrer">
            {t('vehicle.listen')}
          </a>
        </p>
      )}
      <p class="small">
        {t(parked ? 'vehicle.parkedNote' : v.who.length ? 'vehicle.note' : 'vehicle.workNote')}
      </p>
    </>
  );
}

function Line({ v, live, names }: { v: TransitProfile; live: boolean; names: TransitNames }) {
  const stop = (k: number): string => names.stops[k] ?? '…';
  const min = Math.floor(v.late / 60);
  return (
    <>
      <p class="label">{fill(t('vehicle.direction'), { stop: stop(v.last) })}</p>
      {!live ? (
        <p>{t('vehicle.gone')}</p>
      ) : (
        <>
          <p data-testid="vehicle-next">
            {fill(t(v.atStop ? 'vehicle.nextFromStop' : 'vehicle.next'), {
              stop: stop(v.next),
              n: Math.max(5, Math.round(v.secs / 5) * 5),
            })}
          </p>
          <p>{v.late < LATE_S ? t('vehicle.onTime') : fill(t('vehicle.late'), { n: min })}</p>
          <Stood v={v} />
        </>
      )}
      {v.room > 0 && (
        <p>
          {fill(t('vehicle.people'), { n: v.people, room: v.room })} <Estimate why="vehicle.peopleWhy" />
        </p>
      )}
      <p class="small">{capitalizeFirst(t(`vehicle.kind.${v.kind}` as I18nKey))}</p>
      {v.kind === KIND.tramT6 && <p class="small">{t('vehicle.retired')}</p>}
    </>
  );
}

const km = (m: number): string =>
  new Intl.NumberFormat(lang.value === 'cs' ? 'cs-CZ' : 'en-GB', { maximumFractionDigits: 1 }).format(
    Math.max(0.1, m / 1000),
  );

function useNames(catalog: Catalog): TransitNames | null {
  const [names, set] = useState<TransitNames | null>(null);
  useEffect(() => {
    let live = true;
    void catalog
      .global<TransitNames>('transitNames')
      .then((n) => live && set(n))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [catalog]);
  return names;
}
