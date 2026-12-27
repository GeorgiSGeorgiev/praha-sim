// The card of somebody at a market (user 2026-12-27: "they also seem to have no profiles at all"): invented like those of
// the people in the streets (PersonCard.tsx), a visitor or somebody who lives here, and what they do there now.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Catalog } from '../data/catalog';
import { lang, t, type I18nKey } from '../i18n';
import type { FolkNow } from '../render/fairs/visitors';
import type { Person, Visitor } from '../sim/mood/people';
import { Estimate } from './Estimate';
import type { AskSim } from './HomeMood';
import { Icon } from './icons';
import { fill } from './incidents/describe';
import { usePlace } from './use-place';

const LOOK_MS = 700;

export function FolkCard({
  id,
  look,
  catalog,
  ask,
  onHome,
  follow,
  onClose,
}: {
  /** "<fair>:<person>" (render/fairs/visitors.ts). */
  id: string;
  look: (id: string) => FolkNow | null;
  catalog: Catalog;
  ask: AskSim;
  onHome: (p: Person) => void;
  follow: (name: string) => ComponentChildren;
  onClose: () => void;
}) {
  const [seen, set] = useState<{ id: string; now: FolkNow | null; last: FolkNow | null } | null>(null);
  const [who, know] = useState<{ id: string; person: Person | null; guest: Visitor | null } | null>(null);
  useEffect(() => {
    const at = (): void => {
      const now = look(id);
      set((s) => ({ id, now, last: now ?? (s?.id === id ? s.last : null) }));
    };
    at();
    const timer = window.setInterval(at, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [id]);
  const mine = seen?.id === id ? seen : null;
  const a = mine?.last;
  useEffect(() => {
    if (!a) return;
    let on = true;
    void ask(`folk:${a.who}:${a.guest ? 1 : 0}:${a.fair.x}:${a.fair.z}`).then((r) => {
      if (on && r) know({ id, ...(r as { person: Person | null; guest: Visitor | null }) });
    });
    return () => {
      on = false;
    };
  }, [id, !a]);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [id]);
  const p = who?.id === id ? who.person : null;
  const guest = who?.id === id ? who.guest : null;
  const known = p ?? guest;
  const home = usePlace(catalog, p ? { x: p.homeX, z: p.homeZ } : null);
  const kind = a
    ? t(a.doing === 'serves' ? 'folk.keeper' : a.guest ? 'person.kind.tourist' : 'folk.local')
    : '';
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
        <h2 tabIndex={-1} ref={heading} data-testid="folk-name">
          {known ? `${known.name}, ${known.age}` : kind || t('person.title')}
        </h2>
        <button type="button" class="icon" aria-label={t('info.close')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {a && (
        <>
          {known && <p class="label">{kind}</p>}
          {guest && (
            <p data-testid="person-from">
              {guest.code === 'CZ'
                ? t('person.fromHere')
                : fill(t('person.from'), { country: guest.country[lang.value] })}{' '}
              <Estimate why="folk.why" />
            </p>
          )}
          <p data-testid="folk-doing">
            {mine?.now ? t(`folk.do.${mine.now.doing}` as I18nKey) : t('folk.gone')} ·{' '}
            {a.fair.name[lang.value]}
          </p>
          {mine?.now && follow(known?.name ?? kind)}
          {p && (
            <>
              <p>
                {t(a.doing === 'serves' ? 'person.does.works' : (`person.does.${p.does}` as I18nKey))} ·{' '}
                {t(`person.household.${p.household}` as I18nKey)} <Estimate why="person.why" />
              </p>
              <p>
                {fill(t('person.lives'), { street: home || '…', district: p.district })}{' '}
                <button type="button" class="link" onClick={() => onHome(p)}>
                  {t('person.showHome')}
                </button>
              </p>
            </>
          )}
          <p class="small">{t(guest ? 'folk.guestNote' : 'folk.note')}</p>
        </>
      )}
    </aside>
  );
}
