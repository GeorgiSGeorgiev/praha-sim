// The flyovers' panel, and what is seen while one runs: nothing but the city, for a moment how to end it, and in "Now"
// the name of the place. Any key, press or turn of the wheel ends it (render/follow/flyover.ts).
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import { FLYOVERS, type FlyoverMode, type FlyoverState } from '../render/follow/flyover';
import { getOff } from './ride';
import type { ShellCtx } from './tools';

const state = signal<FlyoverState>({ mode: null, place: null });
/** The words at the begin, and a place's name, stay this long (ms). */
const HINT_MS = 6000;
const NAME_MS = 7000;
/** The press that starts it must not end it. */
const DEAF_MS = 400;

function start(app: AppHandle, mode: FlyoverMode): void {
  getOff();
  app.follow.stop();
  app.flyover.start(mode);
}

export function FlyoverPanel({ ctx }: { ctx: ShellCtx }) {
  return (
    <section class="flyovers">
      <p class="small">{t('flyover.about')}</p>
      {FLYOVERS.map((m) => (
        <button
          type="button"
          key={m}
          class="flyover-btn"
          data-testid={`flyover-${m}`}
          onClick={() => {
            ctx.close();
            start(ctx.app, m);
          }}
        >
          <strong>{t(`flyover.${m}`)}</strong>
          <span class="small">{t(`flyover.${m}.about`)}</span>
        </button>
      ))}
      <p class="small">{t('flyover.end')}</p>
    </section>
  );
}

export function FlyoverWords({ app }: { app: AppHandle }) {
  const { mode, place } = state.value;
  const [hint, setHint] = useState(false);
  const [name, setName] = useState(false);
  useEffect(
    () =>
      app.flyover.onChange((s) => {
        state.value = s;
        document.documentElement.toggleAttribute('data-flying', s.mode !== null);
      }),
    [app],
  );
  // (a layout effect: a plain one is cleared at the next picture only, and took the keys typed until then)
  useLayoutEffect(() => {
    if (!mode) return;
    setHint(true);
    const timer = window.setTimeout(() => setHint(false), HINT_MS);
    const from = performance.now();
    const end = (e: Event): void => {
      if (performance.now() - from < DEAF_MS || !app.flyover.state.mode) return;
      if (e instanceof KeyboardEvent && /^(Shift|Control|Alt|Meta|AltGraph)$/.test(e.key)) return;
      // (it ends the flight and does nothing else)
      e.preventDefault();
      e.stopImmediatePropagation();
      app.flyover.stop();
    };
    const kinds = ['keydown', 'pointerdown', 'wheel'] as const;
    for (const k of kinds) window.addEventListener(k, end, { capture: true, passive: false });
    return () => {
      window.clearTimeout(timer);
      for (const k of kinds) window.removeEventListener(k, end, true);
    };
  }, [mode, app]);
  useEffect(() => {
    if (!place) return;
    setName(true);
    const timer = window.setTimeout(() => setName(false), NAME_MS);
    return () => window.clearTimeout(timer);
  }, [place]);
  return (
    <div class="fly-words" role="status" data-testid="flyover-words">
      {mode && (
        <>
          <p class={`fly-name${name && place ? ' on' : ''}`}>
            {place ? t(`flyover.place.${place}` as I18nKey) : ''}
          </p>
          <p class={`fly-hint${hint ? ' on' : ''}`}>{t('flyover.end')}</p>
        </>
      )}
    </div>
  );
}
