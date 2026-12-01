// What the player has found (curiosities, street art): ids in localStorage, nothing leaves the
// browser. A signal, so the tracker, search and info panel follow each find.
import { signal } from '@preact/signals';
import type { RecordType } from './content';

export type FoundKind = Extract<RecordType, 'curiosity' | 'street_art'>;
export const FOUND_KINDS: FoundKind[] = ['curiosity', 'street_art'];
const KEY: Record<FoundKind, string> = { curiosity: 'found.curiosities', street_art: 'found.streetArt' };

function read(kind: FoundKind): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY[kind]) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function write(kind: FoundKind, ids: Set<string>): void {
  try {
    localStorage.setItem(KEY[kind], JSON.stringify([...ids].sort()));
  } catch {
    // storage full or blocked: the find still counts for this visit
  }
}

export const found = signal<Record<FoundKind, Set<string>>>({
  curiosity: read('curiosity'),
  street_art: read('street_art'),
});

export function isFound(type: RecordType, id: string): boolean {
  return (type === 'curiosity' || type === 'street_art') && found.value[type].has(id);
}

/** Record a find; false when it was already found. */
export function markFound(kind: FoundKind, id: string): boolean {
  if (found.value[kind].has(id)) return false;
  const next = new Set(found.value[kind]).add(id);
  write(kind, next);
  found.value = { ...found.value, [kind]: next };
  return true;
}

/** Counts resets, so the map can drop the markers of places that are no longer found. */
export const resets = signal(0);

export function resetFound(kind: FoundKind): void {
  write(kind, new Set());
  found.value = { ...found.value, [kind]: new Set() };
  resets.value++;
}
