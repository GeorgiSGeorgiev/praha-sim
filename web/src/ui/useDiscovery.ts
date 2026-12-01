// Runs discovery a few times a second: places found earlier get their markers at once, new finds
// dissolve in and are announced. Nothing runs before the content file and the renderer are ready.
import { useEffect, useState } from 'preact/hooks';
import { HIDDEN_TYPES, type Content, type ContentRecord } from '../data/content';
import { discover } from '../data/discovery';
import { isFound, markFound, resets, type FoundKind } from '../data/found';
import type { AppHandle } from '../render/app';

const CHECK_MS = 250;
/** Okabe–Ito: orange curiosities, reddish purple street art. */
export const MARKER_COLOR: Record<FoundKind, string> = { curiosity: '#E69F00', street_art: '#CC79A7' };

const foundRec = (r: ContentRecord) => isFound(r.type, r.id);

function addMarker(app: AppHandle, r: ContentRecord, dissolve: boolean): void {
  const layer = r.type === 'street_art' ? app.markers.panel : app.markers.pin;
  if (r.y === null || layer.has(r.id)) return;
  layer.add(
    { id: r.id, x: r.x, y: Math.max(r.y, r.roof ?? r.y), z: r.z, color: MARKER_COLOR[r.type as FoundKind] },
    performance.now(),
    dissolve,
  );
}

/** The latest find (for the toast), or null. */
export function useDiscovery(app: AppHandle | null, content: Content | null): ContentRecord | null {
  const [latest, setLatest] = useState<ContentRecord | null>(null);
  const hidden = content ? content.file.records.filter((r) => r.inArea && HIDDEN_TYPES.has(r.type)) : [];
  const resetCount = resets.value; // a reset of the collection removes the markers

  useEffect(() => {
    if (!app || !content) return;
    app.markers.pin.clear();
    app.markers.panel.clear();
    for (const r of hidden) if (foundRec(r)) addMarker(app, r, false);
    const id = window.setInterval(() => {
      const eye = app.state();
      for (const r of discover(hidden, foundRec, { target: app.target(), eye })) {
        if (markFound(r.type as FoundKind, r.id)) {
          addMarker(app, r, true);
          setLatest(r);
        }
      }
    }, CHECK_MS);
    return () => window.clearInterval(id);
  }, [app, content, resetCount]);

  return latest;
}
