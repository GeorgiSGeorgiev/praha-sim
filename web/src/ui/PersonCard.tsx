// The card of a person clicked on the street (M8 part 8): who they are (invented, from census shares), where
// they are going (the way the simulation has them walk, drawn on the map) and what bothers them.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { lang, t, type I18nKey } from '../i18n';
import type { Catalog } from '../data/catalog';
import { ARCH } from '../sim/peds/archetypes';
import type { Journey } from '../sim/peds/journey';
import type { Person, Visitor } from '../sim/mood/people';
import { Estimate } from './Estimate';
import { HomeMood, useSim, type AskSim } from './HomeMood';
import { Icon } from './icons';
import { fill } from './incidents/describe';
import { usePlace } from './use-place';

type Who = Journey & { who: Person | null; guest?: Visitor | null };

/** A vehicle that made them step aside bothers them this long (s), and a wait at a crossing from here on. */
const ASIDE_S = 120;
const WAIT_S = 15;
const ARCH_NAMES = Object.entries(ARCH);

export function PersonCard({
  id,
  catalog,
  ask,
  onHome,
  follow,
  onClose,
}: {
  id: number;
  catalog: Catalog;
  ask: AskSim;
  onHome: (p: Person) => void;
  /** The Follow button, for who has this name. */
  follow: (name: string) => ComponentChildren;
  onClose: () => void;
}) {
  const now = useSim<Who>(ask, `who:${id}`);
  const last = useRef<Who | null>(null);
  if (last.current?.id !== id) last.current = null;
  if (now) last.current = now;
  const j = last.current;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [id]);
  const goal = usePlace(catalog, j?.goal ?? null);
  const home = usePlace(catalog, j?.who ? { x: j.who.homeX, z: j.who.homeZ } : null);
  const p = j?.who ?? null;
  const guest = j?.guest ?? null;
  const known = p ?? guest;
  const kind = j
    ? t(`person.kind.${ARCH_NAMES.find(([, a]) => a === j.arch)?.[0] ?? 'office'}` as I18nKey)
    : '';
  const bothers: string[] = [];
  if (j && j.asideAgo >= 0 && j.asideAgo < ASIDE_S) bothers.push(t('person.aside'));
  if (j && j.waited > WAIT_S) bothers.push(fill(t('person.waits'), { n: Math.round(j.waited) }));
  return (
    <aside
      class="panel info person"
      aria-label={t('person.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 tabIndex={-1} ref={heading}>
          {known ? `${known.name}, ${known.age}` : kind || t('person.title')}
        </h2>
        <button type="button" class="icon" aria-label={t('info.close')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {j && (
        <>
          {known && <p class="label">{kind}</p>}
          {guest && (
            <p data-testid="person-from">
              {guest.code === 'CZ'
                ? t('person.fromHere')
                : fill(t('person.from'), { country: guest.country[lang.value] })}{' '}
              <Estimate why="person.guestWhy" />
            </p>
          )}
          <p data-testid="person-doing">
            {now
              ? t(j.role === 1 ? 'person.do.evacuee' : (`person.do.${j.doing}` as I18nKey))
              : t('person.gone')}
          </p>
          {now && follow(known?.name ?? kind)}
          {now && j.goal && (
            <p data-testid="person-goal">
              {fill(t(`person.to.${j.goal.kind}` as I18nKey), { street: goal || '…' })}{' '}
              {fill(t('person.metres'), { m: Math.max(10, Math.round(j.metres / 10) * 10) })}
            </p>
          )}
          {p && (
            <>
              <p>
                {t(`person.does.${p.does}` as I18nKey)} · {t(`person.household.${p.household}` as I18nKey)}{' '}
                <Estimate why="person.why" />
              </p>
              <p>
                {fill(t('person.lives'), { street: home || '…', district: p.district })}{' '}
                <button type="button" class="link" onClick={() => onHome(p)}>
                  {t('person.showHome')}
                </button>
              </p>
            </>
          )}
          <h3>{t('person.bothers')}</h3>
          {bothers.map((b) => (
            <p key={b}>{b}</p>
          ))}
          {p ? (
            <HomeMood
              id={p.home}
              ask={ask}
              title={t('person.atHome')}
              first={(r) =>
                r.points < 0 && (r.factor !== 'jam' || p.does === 'works' || p.does === 'studies')
              }
            />
          ) : (
            !bothers.length && <p>{t('person.nothing')}</p>
          )}
          <p class="small">{t(p ? 'person.note' : guest ? 'person.guestNote' : 'person.noProfile')}</p>
        </>
      )}
    </aside>
  );
}
