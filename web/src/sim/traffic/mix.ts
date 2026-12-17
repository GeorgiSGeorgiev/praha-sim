// The kinds of vehicle the window spawns (traffic/window.ts).
import { KIND } from '../kinds';

/**
 * Vehicle mix on central streets (delivery_profiles.yaml vehicle-mix-prague: 2.06 % lorries counted
 * by TSK, the split and the van share are estimates): vans 7.5 %, 3.5 t box trucks 1.5 %, rigid
 * lorries 0.7 % (7.5 t) and 0.9 % (12–18 t), articulated 0.3 %, taxis 5 %.
 */
export function pickKind(r: number): number {
  if (r < 0.841) return KIND.car;
  if (r < 0.916) return KIND.van;
  if (r < 0.966) return KIND.taxi;
  if (r < 0.981) return KIND.truck35;
  if (r < 0.988) return KIND.truck;
  if (r < 0.997) return KIND.truck18;
  return KIND.tractor;
}
