// Lorry access to the truck zones (truck_rules.yaml, network.ts ACC_*): a lorry over 6 t may enter
// the over-6 t zone only with a permit, over 3.5 t not the historic centre on weekdays 08–18, over
// 12 t not the signed transit streets. A lorry spawned on a link inside a zone it is barred from is
// delivering there (it holds the permit); one spawned outside holds a permit with PERMIT_SHARE. A
// lorry without one picks its turns among the links it may take (window.ts chooseNext); where none
// is left it goes on anyway (`forcedIn`, the violations enforcement will catch, M5 part 6).
import { ACC_NO_BIKE, ACC_NO_TRANSIT12, ACC_TRUCK35_DAY, ACC_TRUCK6 } from '../data/network';
import { isSlowKind, KIND } from '../kinds';

/** Share of barred lorries entering from outside the zones that hold a zone permit (estimate). */
export const PERMIT_SHARE = 0.5;
const ALWAYS = ACC_TRUCK6 | ACC_NO_TRANSIT12 | ACC_NO_BIKE;

/** Per kind: the zone bits it is barred from without a permit (by weight class). */
export const BAN = (() => {
  const b = new Uint8Array(256);
  b[KIND.truck] = ACC_TRUCK6 | ACC_TRUCK35_DAY; // 7.5 t
  b[KIND.truck18] = ACC_TRUCK6 | ACC_TRUCK35_DAY | ACC_NO_TRANSIT12;
  b[KIND.tractor] = ACC_TRUCK6 | ACC_TRUCK35_DAY | ACC_NO_TRANSIT12;
  b[KIND.bicycle] = b[KIND.escooter] = ACC_NO_BIKE;
  return b;
})();

/** Weekday (0 Sunday) of a Prague calendar date. */
function weekday(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export class Freight {
  /** Per agent slot: 1 if it holds a zone permit (or is not barred at all). */
  readonly permit: Uint8Array;
  /** Zone bits in force now (the 3.5 t ban only on weekdays 08–18). */
  active = ALWAYS;
  /** Barred lorries that had no allowed way on and went on anyway. */
  forcedIn = 0;
  admitted = 0;
  permits = 0;

  constructor(capacity: number) {
    this.permit = new Uint8Array(capacity);
  }

  /** The bits in force at this Prague date and hour. */
  setTime(year: number, month: number, day: number, hours: number): void {
    const wd = weekday(year, month, day);
    const day35 = wd >= 1 && wd <= 5 && hours >= 8 && hours < 18;
    this.active = ALWAYS | (day35 ? ACC_TRUCK35_DAY : 0);
  }

  /** A barred lorry of `kind` (BAN) spawned in `slot` on an edge with access bits `access`; r in [0, 1). */
  admit(slot: number, kind: number, access: number, r: number): void {
    const ban = BAN[kind]!;
    if (isSlowKind(kind)) {
      this.permit[slot] = 0;
      return;
    }
    this.admitted++;
    const p = access & ban || r < PERMIT_SHARE ? 1 : 0;
    this.permit[slot] = p;
    this.permits += p;
  }

  /** The access bits the vehicle of `kind` in `slot` may not enter now (0: none). */
  forbid(kind: number, slot: number): number {
    return this.permit[slot] ? 0 : BAN[kind]! & this.active;
  }
}
