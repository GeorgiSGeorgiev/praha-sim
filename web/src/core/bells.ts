// When the bells, the carillons, the Astronomical Clock, the sirens and the Castle Guard are heard
// (data/curated/sounds.S1.yaml: places and most hours are sourced, notes marked `guess` and the daily Angelus
// are estimates). St Nicholas in the Old Town stays silent and no noon cannon fires: nothing says they sound.
import { pragueParts } from './clock';
import { wgs84ToLocal } from './coords';
import { weekday } from './fairs';

export type RingKind = 'bell' | 'carillon' | 'orloj' | 'siren' | 'fanfare';
interface Rule {
  /** Hour of the day, or every full hour of [from, to]. */
  at?: number;
  hourly?: readonly [number, number];
  /** The clock of the tower strikes these hours, softly: so many strokes. */
  strikes?: readonly number[];
  /** 1 Monday … 7 Sunday; a date 'MM-DD'; the first Wednesday of the month. */
  days?: readonly number[];
  date?: string;
  firstWednesday?: boolean;
  /** Which of the bells ring (all if absent), and for how long (s, real time). */
  bells?: readonly number[];
  s: number;
  /** A recording of just this ringing (audio/recordings.json). */
  clip?: 'adalbertnoon' | 'adalbertring' | 'sacredheartring';
}
export interface Ringer {
  id: string;
  kind: RingKind;
  name: { cs: string; en: string };
  x: number;
  z: number;
  /** Metres above the ground there. */
  up: number;
  /** Strike notes (Hz). */
  hz: readonly number[];
  /** Heard to about this far (m). */
  reach: number;
  rules: readonly Rule[];
}

const SUNDAY = [7] as const;
const WEEKDAYS = [1, 2, 3, 4, 5] as const;
const NOON = (s = 14): Rule => ({ at: 12, s });
const EVENING: Rule = { at: 18, s: 12 };
// Every tower strikes every hour in Prague; with a day of 24 minutes that would never end. So each hour one or two of
// them strike, each time others (user 2026-12-28; hours and notes are estimates).
const strikes = (...h: number[]): Rule => ({ strikes: h, s: 12 });

function ringer(
  id: string,
  kind: RingKind,
  en: string,
  cs: string,
  lat: number,
  lon: number,
  up: number,
  reach: number,
  hz: readonly number[],
  rules: readonly Rule[],
): Ringer {
  // prettier-ignore
  const p = wgs84ToLocal(lat, lon);
  return { id, kind, name: { cs, en }, x: p.x, z: p.z, up, reach, hz, rules };
}

export const RINGERS: readonly Ringer[] = [
  // Zikmund g0, Václav c1, Jan Křtitel dis1, Dominik and Josef (c2); Zikmund only on great feasts
  ringer(
    'st-vitus',
    'bell',
    'Bells of St Vitus Cathedral',
    'Zvony katedrály sv. Víta',
    50.09086,
    14.40055,
    60,
    1500,
    [98, 131, 156, 208, 262],
    [
      { at: 9.75, days: SUNDAY, bells: [1, 2, 3, 4], s: 24 },
      { at: 12, days: SUNDAY, bells: [1, 2, 3, 4], s: 24 },
      { at: 12.08, date: '12-25', s: 30 },
      { at: 9.67, date: '01-01', s: 30 },
      { at: 23.75, date: '12-24', s: 30 },
    ],
  ),
  ringer(
    'tyn',
    'bell',
    'Marie, the bell of the Týn Church',
    'Zvon Marie Týnského chrámu',
    50.08771,
    14.42271,
    45,
    900,
    [220, 415],
    [
      { at: 12, bells: [1], s: 12 },
      { at: 16.4, date: '12-24', bells: [0], s: 24 },
      { at: 9.5, date: '12-25', bells: [0], s: 24 },
      { at: 9.5, date: '01-01', bells: [0], s: 24 },
    ],
  ),
  ringer('st-ludmila', 'bell', 'Bells of St Ludmila', 'Zvony kostela sv. Ludmily', 50.07548, 14.43713, 40, 700, [330], [NOON(), EVENING, { at: 23.75, date: '12-24', s: 20 }]), // prettier-ignore
  ringer('emmaus', 'bell', 'Bells of the Emmaus Monastery', 'Zvony Emauzského kláštera', 50.07199, 14.41734, 30, 600, [392], [NOON(), EVENING]), // prettier-ignore
  ringer('strahov', 'bell', 'Bells of Strahov', 'Zvony strahovské baziliky', 50.0865, 14.3893, 35, 800, [294, 349, 392], [NOON(16), EVENING, { at: 23.75, date: '12-24', s: 20 }]), // prettier-ignore
  ringer('st-james', 'bell', 'Bell of St James', 'Zvon u sv. Jakuba', 50.08834, 14.42511, 35, 600, [370], [NOON(), EVENING, { at: 23.75, date: '12-24', s: 20 }]), // prettier-ignore
  ringer('our-lady-victorious', 'bell', 'Bell of Our Lady Victorious', 'Zvon u Panny Marie Vítězné', 50.08569, 14.40348, 25, 500, [440], [NOON(), EVENING, { at: 23.75, date: '12-24', s: 20 }]), // prettier-ignore
  ringer('cyril-methodius-karlin', 'bell', 'Bells of Sts Cyril and Methodius, Karlín', 'Zvony kostela sv. Cyrila a Metoděje', 50.09131, 14.44806, 45, 700, [311, 370], [NOON(), EVENING]), // prettier-ignore
  // two of its bells are named with their notes, fis1 and gis1; heard here as they were recorded
  ringer('st-adalbert', 'bell', 'Bells of St Adalbert', 'Zvony kostela sv. Vojtěcha', 50.07857, 14.4152, 34, 700, [370, 415], [{ at: 9.5, days: SUNDAY, clip: 'adalbertring', s: 34 }, { at: 12, days: SUNDAY, clip: 'adalbertnoon', s: 59 }, { at: 18.5, days: WEEKDAYS, clip: 'adalbertring', s: 34 }]), // prettier-ignore
  ringer('sacred-heart', 'bell', 'Bells of the Church of the Most Sacred Heart', 'Zvony kostela Nejsvětějšího Srdce Páně', 50.07802, 14.45072, 38, 700, [294, 349], [{ at: 12, clip: 'sacredheartring', s: 34 }]), // prettier-ignore
  ringer('st-ignatius', 'bell', 'Bell of St Ignatius', 'Zvon kostela sv. Ignáce', 50.07549, 14.42149, 39, 480, [349], [strikes(9, 14, 19)]), // prettier-ignore
  ringer('st-stephen', 'bell', 'Bell of St Stephen', 'Zvon kostela sv. Štěpána', 50.07636, 14.42486, 35, 480, [311], [strikes(7, 11, 16)]), // prettier-ignore
  ringer('st-thomas', 'bell', 'Bell of St Thomas', 'Zvon kostela sv. Tomáše', 50.08872, 14.40563, 35, 480, [392], [strikes(8, 13, 17)]), // prettier-ignore
  ringer('st-peter', 'bell', 'Bell of St Peter at Poříčí', 'Zvon kostela sv. Petra na Poříčí', 50.09122, 14.43428, 30, 480, [415], [strikes(10, 15, 20)]), // prettier-ignore
  ringer('st-procopius', 'bell', 'Bells of St Procopius, Žižkov', 'Zvony kostela sv. Prokopa na Žižkově', 50.0841, 14.45058, 45, 600, [330, 392], [NOON(12), strikes(9, 14, 19)]), // prettier-ignore
  ringer('st-wenceslas-smichov', 'bell', 'Bells of St Wenceslas, Smíchov', 'Zvony kostela sv. Václava na Smíchově', 50.07339, 14.40472, 45, 600, [294, 370], [NOON(12), strikes(8, 13, 17)]), // prettier-ignore
  ringer('vysehrad', 'carillon', 'Vyšehrad carillon', 'Vyšehradská zvonkohra', 50.06442, 14.41787, 40, 800, [659, 740, 880, 1109, 1319], [{ hourly: [11, 21], s: 16 }]), // prettier-ignore
  ringer('loreta', 'carillon', 'Loreto carillon', 'Loretánská zvonkohra', 50.0892509, 14.3915129, 25, 500, [784, 880, 988, 1175, 1319, 1568], [{ hourly: [10, 17], s: 16 }]), // prettier-ignore
  ringer('orloj', 'orloj', 'Astronomical Clock', 'Staroměstský orloj', 50.087046, 14.420668, 30, 450, [349], [{ hourly: [9, 23], s: 45 }]), // prettier-ignore
  ringer('castle-guard', 'fanfare', 'Fanfare of the Castle Guard', 'Fanfáry Hradní stráže', 50.0899, 14.3988, 3, 300, [392, 523, 659, 784], [{ at: 12.03, s: 12 }]), // prettier-ignore
  ringer('sirens', 'siren', 'Monthly test of the sirens (steady tone)', 'Měsíční zkouška sirén (stálý tón)', 50.0875, 14.4212, 40, 2500, [430], [{ at: 12, firstWednesday: true, s: 20 }]), // prettier-ignore
];

function holds(r: Rule, day: number, month: number, date: number): boolean {
  if (r.days && !r.days.includes(weekday(day))) return false;
  if (r.date && r.date !== `${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`) return false;
  if (r.firstWednesday && !(weekday(day) === 3 && date <= 7)) return false;
  return true;
}

export interface Ring {
  who: Ringer;
  bells: readonly number[];
  s: number;
  clip?: Rule['clip'];
  /** The clock strikes the hour. */
  strike: boolean;
  /** The hour struck (carillon, clock). */
  hour: number;
}

/** What began to ring between two moments of the game's clock (ms); nothing after a jump. */
export function ringsBetween(from: number, to: number, out: Ring[]): void {
  out.length = 0;
  if (!(to > from) || to - from > 1_200_000) return;
  const a = pragueParts(from);
  const b = pragueParts(to);
  const day = Math.floor(Date.UTC(b.year, b.month - 1, b.day) / 86_400_000);
  const h0 = a.day === b.day ? a.hours : -1e-9;
  for (const who of RINGERS)
    for (const r of who.rules) {
      const at = r.hourly || r.strikes ? Math.floor(b.hours) : r.at!;
      if (r.strikes && !r.strikes.includes(at)) continue;
      if (r.hourly && (at < r.hourly[0] || at > r.hourly[1])) continue;
      if (!(at > h0 && at <= b.hours) || !holds(r, day, b.month, b.day)) continue;
      out.push({
        who,
        bells: r.bells ?? who.hz.map((_, i) => i),
        s: r.s,
        clip: r.clip,
        strike: !!r.strikes,
        hour: Math.floor(at),
      });
    }
}
