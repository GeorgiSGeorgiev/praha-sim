import { useEffect, useState } from 'preact/hooks';
import type { Catalog } from '../data/catalog';
import { placeName } from './incidents/store';

/** The street (or quarter) a point is in; '' until it is looked up. */
export function usePlace(catalog: Catalog, at: { x: number; z: number } | null): string {
  const [name, setName] = useState('');
  const key = at ? `${Math.round(at.x)},${Math.round(at.z)}` : '';
  useEffect(() => {
    let live = true;
    setName('');
    if (at) void placeName(catalog, at.x, at.z).then((n) => live && setName(n));
    return () => {
      live = false;
    };
  }, [catalog, key]);
  return name;
}
