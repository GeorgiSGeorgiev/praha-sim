// The place mode's bar (M6b Part 3): says what to click, places at the view centre on Enter (its
// button has the focus), and cancels on Esc. A click on the map (not a drag) places there.
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import type { AppHandle } from '../render/app';
import { Icon } from './icons';
import { PLACE, placeAtCentre, placeAtClient, type PlaceKind } from './place-mode';
import { isTyping } from './tools';

const CLICK_PX = 6;
const CLICK_MS = 500;

interface Props {
  app: AppHandle;
  kind: PlaceKind;
  onDone: (placed: boolean) => void;
}

export function PlaceBar({ app, kind, onDone }: Props) {
  const centre = useRef<HTMLButtonElement>(null);
  // at once, not after the next frame: that took seconds on a slow machine, and keys went nowhere meanwhile
  useLayoutEffect(() => centre.current?.focus(), [kind]);

  useEffect(() => {
    const canvas = document.getElementById('scene');
    let down: { x: number; y: number; t: number; sel: ReturnType<typeof app.interaction.selected> } | null =
      null;
    const onDown = (e: PointerEvent) => {
      if (e.target !== canvas || e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now(), sel: app.interaction.selected() };
    };
    // after the canvas's own handler (the window sees the event last): a click selected the building
    // under it; only a fire keeps that selection
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (!d || e.target !== canvas) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX || performance.now() - d.t > CLICK_MS)
        return;
      if (!placeAtClient(app, kind, e.clientX, e.clientY)) return;
      if (kind !== 'fire') app.interaction.select(d.sel);
      onDone(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onDone(false);
      } else if (
        e.key === 'Enter' &&
        (e.target === document.body || e.target === canvas) &&
        !isTyping(e.target)
      ) {
        e.preventDefault();
        placeAtCentre(app, kind);
        onDone(true);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    document.documentElement.classList.add('placing');
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      document.documentElement.classList.remove('placing');
    };
  }, [app, kind]);

  const def = PLACE[kind];
  return (
    <div class="panel place-bar" role="region" aria-label={t('place.title')}>
      <Icon name={def.icon} size={18} />
      <span>
        <strong>{t(def.label)}</strong>: {t(def.hint)}
      </span>
      <button
        type="button"
        ref={centre}
        onClick={() => {
          placeAtCentre(app, kind);
          onDone(true);
        }}
      >
        {t('place.centre')}
      </button>
      <button type="button" onClick={() => onDone(false)}>
        {t('place.cancel')}
      </button>
    </div>
  );
}
