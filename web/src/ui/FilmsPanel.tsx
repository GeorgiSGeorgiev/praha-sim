// The Film shoots drawer (docs/film-shoots.md 4): every film with its scenes, how each stands, and buttons to start it,
// stop it, go once more from the slate and take the view there.
import { useState } from 'preact/hooks';
import type { StreetEventDef } from '../core/street-events';
import { loadShoots, saveShoots } from '../data/shoot-setting';
import { type I18nKey as Key, lang, t } from '../i18n';
import type { AppHandle } from '../render/app';
import { again, goTo, inTheWay, isShoot, mine, start, type Status, statusOf, stop } from './film-shoots';
import { fill } from './incidents/describe';
import type { ShellCtx } from './tools';
import { useTick } from './use-tick';

interface Film {
  name: string;
  year?: number;
  scenes: StreetEventDef[];
}

function films(all: readonly StreetEventDef[], l: 'cs' | 'en'): Film[] {
  const by = new Map<string, Film>();
  for (const d of all.filter(isShoot)) {
    const key = d.id.split('@')[0]!;
    const f = by.get(key) ?? { name: d.name[l], year: d.year, scenes: [] };
    f.scenes.push(d);
    by.set(key, f);
  }
  return [...by.values()].sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
}

const words = (s: Status): string =>
  s.is === 'waiting'
    ? fill(t('films.waiting'), { what: s.for.map((k) => t(`films.for.${k}` as Key)).join(', ') })
    : t(`films.${s.is}` as Key);

function Scene({ app, d, ctx }: { app: AppHandle; d: StreetEventDef; ctx: ShellCtx }) {
  const [ask, setAsk] = useState<StreetEventDef[]>([]);
  const l = lang.value;
  const s = statusOf(app, d);
  const on = s.is === 'preparing' || s.is === 'filming';
  const title = d.scene?.title?.[l] ?? d.name[l];
  const label = (k: Key): string => `${t(k)}: ${title}`;
  const begin = (): void => {
    setAsk([]);
    start(app, d);
    ctx.announce(fill(t('films.started'), { what: title }));
  };
  const others = ask.filter((q) => inTheWay(app, d).includes(q));
  return (
    <li data-shoot={d.id} data-status={s.is}>
      <div>
        <button
          type="button"
          class="link"
          onClick={() => app.interaction.select({ id: -1, tx: 0, tz: 0, cast: `${d.id}|film` })}
        >
          {title}
        </button>
        {d.place && <span class="label"> {d.place[l]}</span>}
      </div>
      <div class={`shoot-status ${s.is}`}>{words(s)}</div>
      {others.length ? (
        <div role="alert" class="small">
          {fill(t('films.inTheWay'), { what: others.map((q) => q.name[l]).join(', ') })}{' '}
          <button type="button" onClick={begin}>
            {t('films.stopThem')}
          </button>{' '}
          <button type="button" onClick={() => setAsk([])}>
            {t('films.leave')}
          </button>
        </div>
      ) : (
        <div class="shoot-buttons">
          {on ? (
            <button type="button" aria-label={label('films.stop')} onClick={() => stop(app, d)}>
              {t('films.stop')}
            </button>
          ) : (
            <button
              type="button"
              aria-label={label('films.start')}
              onClick={() => {
                const q = inTheWay(app, d);
                if (q.length) setAsk(q);
                else begin();
              }}
            >
              {t('films.start')}
            </button>
          )}
          <button
            type="button"
            aria-label={label('films.again')}
            disabled={s.is !== 'filming'}
            onClick={() => again(app, d)}
          >
            {t('films.again')}
          </button>
          <button type="button" aria-label={label('films.view')} onClick={() => goTo(app, d)}>
            {t('films.view')}
          </button>
        </div>
      )}
    </li>
  );
}

export function FilmsPanel({ ctx }: { ctx: ShellCtx }) {
  useTick();
  const { app } = ctx;
  const [auto, setAuto] = useState(loadShoots);
  const l = lang.value;
  const list = films(app.streetEvents(), l);
  return (
    <div class="collection films">
      <p class="small">{t('films.help')}</p>
      {mine.value && <p class="small">{t('films.conditions')}</p>}
      {list.map((f) => (
        <section key={f.name}>
          <h3>
            {f.name}
            {f.year ? ` (${f.year})` : ''}
          </h3>
          <ul class="collection-list">
            {f.scenes.map((d) => (
              <Scene key={d.id} app={app} d={d} ctx={ctx} />
            ))}
          </ul>
        </section>
      ))}
      <label class="small">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            const v = e.currentTarget.checked;
            setAuto(v);
            saveShoots(v);
            app.agents.sim.post({ t: 'shoots', on: v });
          }}
        />{' '}
        {t('films.auto')}
      </label>
    </div>
  );
}
