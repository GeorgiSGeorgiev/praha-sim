// The card of a film shoot (user 2026-12-27: "an UI panel with information about the movie and the people involved in
// the specific filming"): the film and the place, what goes on right now, the scene step by step, what is known of the
// shoot, and who was there. Opened from the incident, or by a click on someone of the set, who then stands on top.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { newTake, PHASE, READY_S, shootAt } from '../core/film-take';
import type { Credit, StreetEventDef } from '../core/street-events';
import { type I18nKey as Key, lang, t } from '../i18n';
import { Estimate } from './Estimate';
import { Icon } from './icons';
import { fill } from './incidents/describe';
import { incidents } from './incidents/store';

/** What goes on, in words: which take, and how far it is. */
function Now({ d }: { d: StreetEventDef }) {
  const e = incidents.value.find((i) => i.e.def === d.id)?.e;
  if (!e) return null;
  if (d.kind === 'chase') {
    const on = (e.chase?.t ?? -1) >= 0;
    return <p class={`take${on ? ' live' : ''}`}>{t(on ? 'film.runs' : 'film.soon')}</p>;
  }
  const s = e.items[1] ?? 0;
  if (!d.scene || s < READY_S) return <p class="take">{t('film.soon')}</p>;
  const k = shootAt(d, s, newTake());
  const key: Key =
    k.phase === PHASE.cut && k.stopped
      ? 'film.stopped'
      : k.phase === PHASE.cut && k.good
        ? 'film.good'
        : k.phase === PHASE.rehearse
          ? 'film.rehearse'
          : (`film.phase.${k.phase}` as Key);
  return (
    <p class={`take${k.phase === PHASE.action ? ' live' : ''}`} data-testid="film-take">
      {k.phase !== PHASE.rehearse && <strong>{fill(t('film.take'), { n: k.n })} </strong>}
      {t(key)}
    </p>
  );
}

/** Their names; a press on one of them marks who that is in the view of the film camera. */
function People({
  title,
  who,
  l,
  chosen,
  onPick,
}: {
  title: Key;
  who: [number, Credit][];
  l: 'cs' | 'en';
  chosen: number;
  onPick: (k: number) => void;
}) {
  if (!who.length) return null;
  return (
    <>
      <h3>{t(title)}</h3>
      <ul class="small credits">
        {who.map(([k, c]) => (
          <li key={k}>
            <button type="button" class="link" aria-pressed={k === chosen} onClick={() => onPick(k)}>
              {c.name}
            </button>{' '}
            <span class="label">{c.role ?? c.job?.[l]}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const Part = ({ title, children }: { title: Key; children: ComponentChildren }) => (
  <>
    <h3>{t(title)}</h3>
    {children}
  </>
);

export function FilmCard({
  id,
  events,
  onWatch,
  onPick,
  onClose,
}: {
  /** Event and card (render/street/layer.ts pick); card "film": opened for the film itself. */
  id: string;
  events: readonly StreetEventDef[];
  /** The view through the camera of the set (null: there is none, or it is not on). */
  onWatch: (event: string) => void;
  /** Another one of the set (event and card). */
  onPick: (cast: string) => void;
  onClose: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [id]);
  const [event, k, part] = id.split('|');
  const d = events.find((e) => e.id === event);
  if (!d) return null;
  const l = lang.value;
  const whole = k === 'film';
  const who = whole ? undefined : d.cards?.[Number(k)];
  const title = d.year ? `${d.name[l]} (${d.year})` : d.name[l];
  const s = d.scene;
  const cards = (d.cards ?? []).map((c, i): [number, Credit] => [i, c]);
  const chosen = whole ? -1 : Number(k);
  const pick = (i: number): void => onPick(`${d.id}|${i}`);
  const invented = d.kind === 'chase' && !d.year;
  return (
    <aside
      class="panel info person film"
      aria-label={t('cast.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 tabIndex={-1} ref={heading} data-testid="cast-name">
          {whole ? title : (who?.name ?? t(part ? (`cast.part.${part}` as Key) : 'cast.crew'))}
        </h2>
        <button type="button" class="icon" aria-label={t('info.close')} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {!who && part && <p class="label">{t('cast.unnamed')}</p>}
      {who && <p class="label">{who.role ? fill(t('cast.plays'), { role: who.role }) : who.job?.[l]}</p>}
      <p>
        {!whole && <strong>{title}</strong>}
        {!whole && d.place && ' · '}
        {d.place?.[l]}
        {s?.key === 'gto' && <Estimate why="film.gto" />}
      </p>
      <Now d={d} />
      {(d.cordon || d.track) && (
        <p class="small">
          {t('film.closed')} {(d.rails || d.track) && t('film.trams')}
        </p>
      )}
      {s?.at && (
        <button type="button" data-testid="film-watch" onClick={() => onWatch(d.id)}>
          <Icon name="film" size={16} /> {t('film.watch')}
        </button>
      )}
      {invented && <p>{t('cast.chase')}</p>}
      {!!s?.beats?.length && (
        <Part title="film.scene">
          {s.title && <p>{s.title[l]}</p>}
          <ol class="small">
            {s.beats.map((b) => (
              <li key={b.en}>{b[l]}</li>
            ))}
          </ol>
          {s.inside && <p class="small">{t('film.inside')}</p>}
        </Part>
      )}
      {d.stands_for && <p>{fill(t('cast.standsFor'), { what: d.stands_for[l] })}</p>}
      {(d.note || !!s?.facts?.length) && (
        <Part title="film.facts">
          {d.note && <p class="small">{d.note[l]}</p>}
          {!!s?.facts?.length && (
            <ul class="small">
              {s.facts.map((f) => (
                <li key={f.en}>{f[l]}</li>
              ))}
            </ul>
          )}
        </Part>
      )}
      <People title="film.cast" who={cards.filter(([, c]) => c.role)} {...{ l, chosen, onPick: pick }} />
      <People title="film.crew" who={cards.filter(([, c]) => c.job)} {...{ l, chosen, onPick: pick }} />
      {!invented && <p class="small">{t('cast.note')}</p>}
    </aside>
  );
}
