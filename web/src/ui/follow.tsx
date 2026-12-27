// The Follow button of a card, and the bar that says who is followed or why it ended (render/follow/follow.ts).
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { t, type I18nKey } from '../i18n';
import type { AppHandle } from '../render/app';
import type { FollowRef, FollowState } from '../render/follow/follow';
import { Icon } from './icons';
import { fill } from './incidents/describe';
import { getOff } from './ride';

const state = signal<FollowState>({ ref: null, lost: null });
const name = signal('');
/** The word about the end stays this long (ms). */
const SAY_MS = 9000;
let watched: AppHandle | null = null;
let hide = 0;

function watch(app: AppHandle): void {
  if (watched === app) return;
  watched = app;
  app.follow.onChange((s) => {
    state.value = s;
    window.clearTimeout(hide);
    if (s.lost) hide = window.setTimeout(() => (state.value = { ref: null, lost: null }), SAY_MS);
  });
}

const same = (a: FollowRef | null, b: FollowRef): boolean =>
  !!a && a.agent === b.agent && a.animal === b.animal && a.folk === b.folk;

export function FollowButton({ app, target, who }: { app: AppHandle; target: FollowRef; who: string }) {
  const on = same(state.value.ref, target);
  // (the card learns the name after it opens)
  useEffect(() => {
    if (on) name.value = who;
  }, [on, who]);
  return (
    <button
      type="button"
      class={`follow${on ? ' on' : ''}`}
      aria-pressed={on}
      data-testid="follow"
      onClick={() => {
        watch(app);
        if (on) return app.follow.stop();
        getOff();
        name.value = who;
        app.follow.start(target);
      }}
    >
      <Icon name="follow" size={16} /> {t(on ? 'follow.stop' : 'follow.start')}
    </button>
  );
}

export function FollowBar({ app }: { app: AppHandle }) {
  const { ref, lost } = state.value;
  // (a layout effect: a plain one waits for the next picture, and Esc came before it on a slow device)
  useLayoutEffect(() => {
    if (!ref) return;
    // Esc ends it before it closes anything
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      app.follow.stop();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ref, app]);
  return (
    <div class="follow-say" role="status">
      {ref && (
        <div class="panel follow-bar" data-testid="follow-bar">
          <Icon name="follow" size={16} />
          <span>{fill(t('follow.now'), { name: name.value })}</span>
          <button type="button" class="link" onClick={() => app.follow.stop()}>
            {t('follow.stop')} (Esc)
          </button>
        </div>
      )}
      {!ref && lost && (
        <div class="panel follow-bar" data-testid="follow-lost">
          {fill(t(`follow.lost.${lost}` as I18nKey), { name: name.value })}
        </div>
      )}
    </div>
  );
}
