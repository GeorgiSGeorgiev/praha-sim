// What stands in the picture while one looks through the camera of a film set (render/follow/film-cam.ts): how to leave
// it, a frame round who the pointer is on and round who was chosen, and the way back after it was left by hand.
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { type I18nKey as Key, lang, t } from '../i18n';
import type { AppHandle } from '../render/app';
import type { FilmCamState, Mark } from '../render/follow/film-cam';
import { Icon } from './icons';
import { fill } from './incidents/describe';

const state = signal<FilmCamState>({ id: null, left: null });
let watched: AppHandle | null = null;
let draw: (() => void) | null = null;

function watch(app: AppHandle): void {
  if (watched === app) return;
  watched = app;
  state.value = app.filmCam.state;
  app.filmCam.onChange((s) => (state.value = s));
  app.onFrame(() => draw?.());
}

/** Who that is, in a few words. */
export function nameOf(app: AppHandle, card: string): string {
  const [event, k, part] = card.split('|');
  const c = app.streetEvents().find((e) => e.id === event)?.cards?.[Number(k)];
  const l = lang.value;
  if (!c) return t(part ? (`cast.part.${part}` as Key) : 'cast.crew');
  return `${c.name} · ${c.role ?? c.job?.[l] ?? ''}`;
}

function put(el: HTMLElement | null, m: Mark | null, text = ''): void {
  if (!el) return;
  el.hidden = !m;
  if (!m) return;
  el.style.transform = `translate(${m.x - 6}px, ${m.y - 6}px)`;
  el.style.width = `${m.w + 12}px`;
  el.style.height = `${m.h + 12}px`;
  if (el.dataset.who === text) return;
  el.dataset.who = text;
  el.firstElementChild!.textContent = text;
}

export function FilmCamView({ app, chosen }: { app: AppHandle; chosen: string | null }) {
  watch(app);
  const over = useRef<HTMLDivElement>(null);
  const is = useRef<HTMLDivElement>(null);
  const { id, left } = state.value;
  useEffect(() => {
    const cam = app.filmCam;
    draw = () => {
      const h = cam.hover;
      put(over.current, h, h ? nameOf(app, h.id) : '');
      put(is.current, chosen ? cam.markOf(chosen) : null);
      const c = document.getElementById('scene');
      if (c) c.style.cursor = h ? 'pointer' : '';
    };
    return () => (draw = null);
  }, [app, chosen, id]);
  useLayoutEffect(() => {
    if (!id) return;
    // Esc: first an open card, then the view
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || app.interaction.selected()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      app.filmCam.stop(true);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [id, app]);
  const name = app.streetEvents().find((e) => e.id === (id ?? left))?.name[lang.value] ?? '';
  return (
    <>
      {id && (
        <div class="film-marks" aria-hidden="true">
          <div class="film-mark" ref={over} hidden>
            <span />
          </div>
          <div class="film-mark chosen" ref={is} hidden>
            <span />
          </div>
        </div>
      )}
      <div class="follow-say film-say" role="status">
        {id && (
          <div class="panel follow-bar" data-testid="film-cam">
            <Icon name="film" size={16} />
            <span>{fill(t('film.cam.on'), { name })}</span>
            <button type="button" class="link" onClick={() => app.filmCam.stop(true)}>
              {t('film.cam.leave')} (Esc)
            </button>
          </div>
        )}
        {!id && left && (
          <div class="panel follow-bar" data-testid="film-cam-back">
            <button type="button" onClick={() => app.filmCam.start(left)}>
              <Icon name="film" size={16} /> {t('film.cam.back')}
            </button>
            <button
              type="button"
              class="icon"
              aria-label={t('info.close')}
              onClick={() => app.filmCam.forget()}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
