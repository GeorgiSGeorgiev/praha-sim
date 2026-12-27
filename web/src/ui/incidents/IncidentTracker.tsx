// Incident tracker (M6b Part 3): stacked cards at the top right, at most 3 open, the rest as pills.
// A new incident opens its card and pulses once. A card: icon, kind and place, the stage in plain
// words, a progress bar, Follow (the camera keeps on it) and Details (the key numbers, the latest
// milestone). Keyboard: every control is a button; the badge on the top bar focuses the first card.
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { AppHandle } from '../../render/app';
import { EVENT } from '../../sim/protocol';
import { Estimate } from '../Estimate';
import { FloodCourse } from '../FloodCourse';
import { Icon } from '../icons';
import { fill } from './describe';
import { incidents, type Incident } from './store';

const MAX_OPEN = 3;
const FOLLOW_DIST = 450;
/** The user moved the view this far from where Follow put it: Follow lets go (m). */
const LET_GO_M = 80;
/** The incident moved this far: Follow moves the view with it (m). */
const MOVE_M = 15;

interface Props {
  app: AppHandle;
  announce: (msg: string) => void;
}

/** Flies the camera to an incident, keeping the heading. */
export function flyTo(app: AppHandle, x: number, z: number): void {
  const s = app.state();
  app.look(x, z, FOLLOW_DIST, s.heading, Math.max(s.pitch, 45), true);
}

function Card({
  app,
  inc,
  pulse,
  details,
  following,
  onDetails,
  onFollow,
  onFold,
}: {
  app: AppHandle;
  inc: Incident;
  pulse: boolean;
  details: boolean;
  following: boolean;
  onDetails: () => void;
  onFollow: () => void;
  onFold: () => void;
}) {
  const v = inc.view;
  const id = `incident-${inc.e.id}`;
  const p = Math.round(v.progress * 100);
  return (
    <article class={`incident ${v.state}${pulse ? ' pulse' : ''}`} aria-labelledby={`${id}-t`}>
      <header>
        <span class="incident-icon" aria-hidden="true">
          <Icon name={v.icon} size={18} />
        </span>
        <h3 id={`${id}-t`}>
          {t(v.kind)}
          {inc.place && <span class="place"> · {inc.place}</span>}
        </h3>
        <button type="button" class="icon-btn" aria-label={t('incident.fold')} onClick={onFold}>
          <Icon name="chevron" size={16} />
        </button>
      </header>
      <p class="stage">{fill(t(v.stage.key), v.stage.vars)}</p>
      <div
        class="bar"
        role="progressbar"
        aria-label={t('incident.progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p}
      >
        <span style={{ width: `${p}%` }} />
      </div>
      {inc.e.kind === EVENT.flood && <FloodCourse app={app} e={inc.e} />}
      {details && (
        <div id={`${id}-d`}>
          <dl class="numbers">
            {v.numbers.map((n) => (
              <div key={n.key}>
                <dt>{t(n.key)}</dt>
                <dd>
                  {n.value}
                  {n.estimate && <Estimate why="incident.estimate" />}
                </dd>
              </div>
            ))}
          </dl>
          {inc.milestone && (
            <p class="small milestone">
              {t('incident.latest')}: {fill(t(inc.milestone.key), inc.milestone.vars)}
            </p>
          )}
        </div>
      )}
      <div class="actions">
        <button type="button" aria-pressed={following} onClick={onFollow}>
          <Icon name="follow" size={16} /> {t('incident.follow')}
        </button>
        <button type="button" aria-expanded={details} aria-controls={`${id}-d`} onClick={onDetails}>
          {t('incident.details')}
        </button>
        {inc.e.kind === EVENT.film && inc.e.def && (
          <button
            type="button"
            data-testid="film-open"
            onClick={() => app.interaction.select({ id: -1, tx: 0, tz: 0, cast: `${inc.e.def}|film` })}
          >
            {t('film.panel')}
          </button>
        )}
        <button type="button" class="link" onClick={() => flyTo(app, v.x, v.z)}>
          {t('incident.show')}
        </button>
      </div>
    </article>
  );
}

export function IncidentTracker({ app, announce }: Props) {
  const list = incidents.value;
  const [open, setOpen] = useState<number[]>([]);
  const [pulse, setPulse] = useState<Set<number>>(new Set());
  const [details, setDetails] = useState<Set<number>>(new Set());
  const [follow, setFollow] = useState<number | null>(null);
  const known = useRef(new Set<number>());

  // a new incident opens its card (the oldest open card folds into a pill) and pulses once
  useEffect(() => {
    const ids = new Set(list.map((i) => i.e.id));
    const fresh = list.filter((i) => !known.current.has(i.e.id)).map((i) => i.e.id);
    for (const id of fresh) known.current.add(id);
    for (const id of known.current) if (!ids.has(id)) known.current.delete(id);
    setOpen((o) => [...fresh.reverse(), ...o.filter((id) => ids.has(id))].slice(0, MAX_OPEN));
    if (fresh.length) {
      setPulse(new Set(fresh));
      const timer = window.setTimeout(() => setPulse(new Set()), 2000);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [list.map((i) => i.e.id).join(',')]);

  // Follow: the view moves with the incident until the user moves it away
  const followed = list.find((i) => i.e.id === follow);
  const anchor = useRef<{ x: number; z: number } | null>(null);
  useEffect(() => {
    if (follow === null) return;
    if (!followed) {
      setFollow(null);
      return;
    }
    const timer = window.setInterval(() => {
      const a = anchor.current;
      if (!a || app.rig.flying) return;
      const tg = app.target();
      if (Math.hypot(tg.x - a.x, tg.z - a.z) > LET_GO_M) {
        setFollow(null);
        announce(t('incident.followOff'));
        return;
      }
      const cur = incidents.value.find((i) => i.e.id === follow);
      if (cur && Math.hypot(cur.view.x - a.x, cur.view.z - a.z) > MOVE_M) {
        anchor.current = { x: cur.view.x, z: cur.view.z };
        app.moveTarget(cur.view.x, cur.view.z);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [follow, !!followed]);

  if (list.length === 0) return null;
  const toggle = (s: Set<number>, id: number) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  };
  const cards = open.map((id) => list.find((i) => i.e.id === id)).filter((i): i is Incident => !!i);
  const pills = list.filter((i) => !open.includes(i.e.id));
  return (
    <section class="panel incidents" aria-label={t('incident.title')} id="incidents">
      {cards.map((inc) => (
        <Card
          key={inc.e.id}
          app={app}
          inc={inc}
          pulse={pulse.has(inc.e.id)}
          details={details.has(inc.e.id)}
          following={follow === inc.e.id}
          onDetails={() => setDetails((s) => toggle(s, inc.e.id))}
          onFold={() => setOpen((o) => o.filter((id) => id !== inc.e.id))}
          onFollow={() => {
            if (follow === inc.e.id) {
              setFollow(null);
              return;
            }
            flyTo(app, inc.view.x, inc.view.z);
            anchor.current = { x: inc.view.x, z: inc.view.z };
            setFollow(inc.e.id);
          }}
        />
      ))}
      {pills.length > 0 && (
        <div class="pills">
          {pills.map((inc) => (
            <button
              type="button"
              key={inc.e.id}
              class={`pill ${inc.view.state}`}
              aria-label={`${t(inc.view.kind)}${inc.place ? `, ${inc.place}` : ''}: ${t('incident.open')}`}
              onClick={() => setOpen((o) => [inc.e.id, ...o].slice(0, MAX_OPEN))}
            >
              <Icon name={inc.view.icon} size={14} /> {Math.round(inc.view.progress * 100)} %
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
