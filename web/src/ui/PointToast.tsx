// Coordinates of a place (user 2026-12-16: "select any place … its coordinates show and can be copied
// to the clipboard, for easy fix requests"): a right click on the scene, or C for the view centre,
// shows the point in scene metres (x east, z south, y height above sea level) and in WGS84, and copies
// one line with both, ready to paste into a report.
import { useEffect, useState } from 'preact/hooks';
import { localToWgs84 } from '../core/coords';
import { t } from '../i18n';

const SHOW_MS = 30_000;

export interface ScenePoint {
  x: number;
  y: number;
  z: number;
}

/** One line for a report: scene metres (what the dev tools take) and latitude/longitude. */
export function pointText(p: ScenePoint): string {
  const g = localToWgs84(p.x, p.z);
  return `x=${p.x.toFixed(1)} z=${p.z.toFixed(1)} y=${p.y.toFixed(1)} (${g.lat.toFixed(6)}, ${g.lon.toFixed(6)})`;
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false; // no permission (or no secure context): the line stays selectable in the notice
  }
}

export function PointToast({ point }: { point: ScenePoint | null }) {
  const [shown, setShown] = useState<ScenePoint | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!point) return;
    setShown(point);
    setCopied(false);
    void copy(pointText(point)).then(setCopied);
    const id = window.setTimeout(() => setShown(null), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [point]);
  if (!shown) return null;
  const text = pointText(shown);
  return (
    <div class="toast-slot point-slot" role="status" aria-live="polite">
      <div class="panel toast">
        <span>
          {t('point.label')}: <code class="point-text">{text}</code>
        </span>{' '}
        <button type="button" onClick={() => void copy(text).then(setCopied)}>
          {copied ? t('point.copied') : t('point.copy')}
        </button>
        <button type="button" class="close" aria-label={t('info.close')} onClick={() => setShown(null)}>
          ×
        </button>
      </div>
    </div>
  );
}
