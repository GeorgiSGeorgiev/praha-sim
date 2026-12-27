// What an incident card, its world marker and the minimap say about an event (M6b Part 3): a plain
// stage line, progress 0–1, a state colour and the key numbers, from the event row the worker sends
// (sim/protocol.ts SimEvent; the item layouts are in sim/events/*.ts and sim/transit/breakdown.ts).
// Pure: i18n keys and values only, so it is unit tested without the DOM.
import type { I18nKey } from '../../i18n';
import { COURSE_H } from '../../sim/events/flood-course';
import { EVENT, FIRE_ITEM, STAGE, type SimEvent, FLOOD_ITEM } from '../../sim/protocol';
import type { IconName } from '../icons';

/** active: red (nobody on it yet / getting worse); dealt: amber (being dealt with); over: green. */
export type IncidentState = 'active' | 'dealt' | 'over';

export interface Line {
  key: I18nKey;
  vars: Record<string, string | number>;
}

export interface Number_ {
  key: I18nKey;
  value: string;
  /** A judged figure: the UI marks it as an estimate. */
  estimate?: boolean;
}

export interface IncidentView {
  icon: IconName;
  kind: I18nKey;
  stage: Line;
  progress: number;
  state: IncidentState;
  numbers: Number_[];
  /** Height above the ground for the world marker (m). */
  lift: number;
  /** Where the incident is now (a fire's burning buildings move it), for following it. */
  x: number;
  z: number;
}

const KIND: Record<number, [IconName, I18nKey]> = {
  [EVENT.fire]: ['fire', 'events.kind.fire'],
  [EVENT.flood]: ['flood', 'events.kind.flood'],
  [EVENT.outage]: ['outage', 'events.kind.outage'],
  [EVENT.tramBreakdown]: ['tram', 'events.kind.tramBreakdown'],
  [EVENT.waterMain]: ['waterMain', 'events.kind.waterMain'],
  [EVENT.marathon]: ['marathon', 'events.kind.marathon'],
  [EVENT.demonstration]: ['demonstration', 'events.kind.demonstration'],
  [EVENT.festival]: ['marathon', 'events.kind.festival'],
  [EVENT.film]: ['film', 'events.kind.film'],
};

/** Game seconds as "25 min" / "2 h 05 min". */
export function duration(s: number): string {
  const m = Math.max(0, Math.round(s / 60));
  if (m < 90) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const pct = (v: number) => `${Math.round(clamp01(v) * 100)} %`;

/** Share of a countdown done: `first` is the largest time left seen for this event. */
function countdown(left: number, first: number | undefined): number {
  return first && first > 0 ? clamp01(1 - left / first) : 0;
}

function stateOfStage(stage: number): IncidentState {
  return stage === STAGE.over ? 'over' : stage === STAGE.onSite ? 'dealt' : 'active';
}

/** Units on site of those sent, by kind ("5 units" while two stand round the corner says little). */
function crewNumbers(e: SimEvent): Number_[] {
  if (!e.crew?.length) return [{ key: 'incident.n.units', value: `${e.onSite}/${e.units}` }];
  const out: Number_[] = [];
  CREW_KEYS.forEach((key, q) => {
    const sent = e.crew![2 * q + 1] ?? 0;
    if (sent) out.push({ key, value: `${e.crew![2 * q]}/${sent}` });
  });
  return out;
}
/** In the order of protocol.ts CREW_KINDS. */
const CREW_KEYS = [
  'incident.n.engines',
  'incident.n.ladders',
  'incident.n.police',
  'incident.n.ambulances',
] as const;

function fire(e: SimEvent): IncidentView {
  const it = e.items;
  const n = Math.floor(it.length / FIRE_ITEM);
  let burning = 0;
  let top = 0;
  let repair = -1;
  let sx = 0;
  let sz = 0;
  for (let k = 0; k < n; k++) {
    const o = k * FIRE_ITEM;
    top = Math.max(top, it[o + 3] ?? 0);
    repair = Math.max(repair, it[o + 9] ?? -1);
    if (it[o + 6] === 0) {
      burning++;
      sx += it[o + 4] ?? 0;
      sz += it[o + 5] ?? 0;
    }
  }
  const units = { on: e.onSite, units: e.units };
  let stage: Line;
  let progress: number;
  if (e.stage === STAGE.over) {
    // the repair once it is under way (the scaffolding is up), else just out
    stage =
      repair > 0 && repair < 1
        ? { key: 'incident.fire.repair', vars: { n, pct: pct(repair) } }
        : { key: 'incident.fire.out', vars: { n } };
    progress = 1;
  } else if (e.stage === STAGE.onSite) {
    stage =
      burning > 1
        ? { key: 'incident.fire.spreading', vars: { n: burning, ...units } }
        : { key: 'incident.fire.fighting', vars: units };
    progress = 0.25 + 0.65 * (1 - clamp01(e.level));
  } else {
    stage = { key: 'incident.fire.reported', vars: units };
    progress = 0.05 + 0.2 * (e.units ? e.onSite / e.units : 0);
  }
  const numbers: Number_[] = [
    { key: 'incident.n.intensity', value: pct(e.level) },
    ...crewNumbers(e),
    { key: 'incident.n.buildings', value: String(n) },
    { key: 'incident.n.burning', value: String(burning) },
  ];
  if (e.people)
    numbers.push({
      key: 'incident.n.evacuated',
      value: e.evacuated !== undefined ? `${e.evacuated}/${e.people}` : String(e.people),
      estimate: true,
    });
  if (repair >= 0) numbers.push({ key: 'incident.n.repair', value: pct(repair) });
  return {
    icon: 'fire',
    kind: 'events.kind.fire',
    stage,
    progress,
    state: stateOfStage(e.stage),
    numbers,
    lift: top + 10,
    x: burning ? sx / burning : e.x,
    z: burning ? sz / burning : e.z,
  };
}

function flood(e: SimEvent): IncidentView {
  const [q = 0, barriers = 0, up = 0, roads = 0, walks = 0, metro = 0] = e.items;
  const wet = roads + walks > 0;
  const peak = e.items[FLOOD_ITEM.peak] ?? 0;
  const built = up > 0 ? 1 : barriers;
  return {
    icon: 'flood',
    kind: 'events.kind.flood',
    stage: wet
      ? { key: 'incident.flood.wet', vars: { roads, walks } }
      : { key: 'incident.flood.dry', vars: { q } },
    // a course: how much of it is over; one set by hand: the barriers
    progress: peak ? Math.min(1, (e.items[FLOOD_ITEM.hours] ?? 0) / COURSE_H) : built,
    state: q <= 0 ? 'over' : wet ? 'active' : 'dealt',
    numbers: [
      { key: 'incident.n.discharge', value: `${q} m³/s` },
      { key: 'incident.n.barriers', value: pct(built) },
      { key: 'incident.n.roads', value: String(roads) },
      { key: 'incident.n.walks', value: String(walks) },
      { key: 'incident.n.metro', value: String(metro), estimate: metro > 0 },
      ...(e.people
        ? [{ key: 'incident.n.evacuated' as const, value: `${e.evacuated ?? 0}/${e.people}`, estimate: true }]
        : []),
    ],
    lift: 30,
    x: e.x,
    z: e.z,
  };
}

function outage(e: SimEvent, first: number | undefined): IncidentView {
  const [, junctions = 0, left = 0] = e.items;
  const vars = { n: junctions, on: e.onSite, units: e.units, left: duration(left) };
  return {
    icon: 'outage',
    kind: 'events.kind.outage',
    stage:
      e.stage === STAGE.onSite
        ? { key: 'incident.outage.directed', vars }
        : { key: 'incident.outage.reported', vars },
    progress: countdown(left, first),
    state: stateOfStage(e.stage),
    numbers: [
      { key: 'incident.n.junctions', value: String(junctions) },
      { key: 'incident.n.officers', value: `${e.onSite}/${e.units}` },
      { key: 'incident.n.timeLeft', value: duration(left) },
    ],
    lift: 20,
    x: e.x,
    z: e.z,
  };
}

/** By what the recovery tram does (sim/transit/recovery.ts TOW). */
const TOW_KEY: Record<number, I18nKey> = {
  1: 'incident.tram.coming',
  2: 'incident.tram.coupling',
  3: 'incident.tram.towed',
};

function tram(e: SimEvent, first: number | undefined): IncidentView {
  const [divert = 0, clear = 0, tow = 0] = e.items;
  return {
    icon: 'tram',
    kind: 'events.kind.tramBreakdown',
    stage:
      tow > 0
        ? { key: TOW_KEY[tow] ?? 'incident.tram.coming', vars: {} }
        : e.stage === STAGE.onSite
          ? { key: 'incident.tram.diverted', vars: { left: duration(clear) } }
          : { key: 'incident.tram.reported', vars: { left: duration(divert) } },
    progress: tow > 0 ? 0.55 + 0.15 * tow : 0.6 * countdown(clear, first),
    state: tow > 0 ? 'dealt' : stateOfStage(e.stage),
    numbers: tow > 0 ? [] : [{ key: 'incident.n.timeLeft', value: duration(clear) }],
    lift: 15,
    x: e.x,
    z: e.z,
  };
}

/** By repair phase (protocol WORKS). */
const WORKS_KEY: I18nKey[] = [
  'incident.waterMain.burst',
  'incident.waterMain.drain',
  'incident.waterMain.dig',
  'incident.waterMain.repair',
  'incident.waterMain.fill',
  'incident.waterMain.asphalt',
  'incident.waterMain.clear',
];

function waterMain(e: SimEvent, first: number | undefined): IncidentView {
  const [r = 0, left = 0, phase = 0] = e.items;
  return {
    icon: 'waterMain',
    kind: 'events.kind.waterMain',
    stage: { key: WORKS_KEY[phase] ?? WORKS_KEY[0]!, vars: { left: duration(left) } },
    progress: countdown(left, first),
    state: phase ? 'dealt' : 'active',
    numbers: [
      ...(r > 0 ? [{ key: 'incident.n.puddle' as const, value: `${r} m` }] : []),
      { key: 'incident.n.timeLeft', value: duration(left) },
    ],
    lift: 15,
    x: e.x,
    z: e.z,
  };
}

function cityEvent(e: SimEvent, first: number | undefined): IncidentView {
  const [icon, kind] = KIND[e.kind]!;
  const left = e.items[0] ?? 0;
  // (a column takes as long as it takes to walk: how far it is says more than a time)
  const walks = e.march !== undefined;
  const numbers: Number_[] = walks ? [] : [{ key: 'incident.n.timeLeft', value: duration(left) }];
  if (e.people) numbers.push({ key: 'incident.n.people', value: String(e.people), estimate: true });
  return {
    icon,
    kind,
    stage:
      e.stage === STAGE.over
        ? { key: 'incident.cityEventOver', vars: {} }
        : walks
          ? { key: 'incident.march', vars: { pct: pct(e.march!) } }
          : { key: 'incident.cityEvent', vars: { left: duration(left) } },
    progress: walks ? e.march! : countdown(left, first),
    state: e.stage === STAGE.over ? 'over' : 'dealt',
    numbers,
    lift: 20,
    x: e.x,
    z: e.z,
  };
}

/** The card's view of an event; `first` is the largest time left seen for it (countdown kinds). */
export function describe(e: SimEvent, first?: number): IncidentView {
  switch (e.kind) {
    case EVENT.fire:
      return fire(e);
    case EVENT.flood:
      return flood(e);
    case EVENT.outage:
      return outage(e, first);
    case EVENT.tramBreakdown:
      return tram(e, first);
    case EVENT.waterMain:
      return waterMain(e, first);
    case EVENT.marathon:
    case EVENT.demonstration:
    case EVENT.festival:
    case EVENT.film:
      return cityEvent(e, first);
    default:
      return {
        icon: 'event',
        kind: 'events.kind.other',
        stage: { key: 'events.stage.onSite', vars: {} },
        progress: 0,
        state: stateOfStage(e.stage),
        numbers: [],
        lift: 15,
        x: e.x,
        z: e.z,
      };
  }
}

/** The countdown a card's progress runs against (time left in game s), or undefined. */
export function timeLeft(e: SimEvent): number | undefined {
  switch (e.kind) {
    case EVENT.outage:
      return e.items[2];
    case EVENT.tramBreakdown:
      return e.items[1];
    case EVENT.waterMain:
      return e.items[1];
    case EVENT.marathon:
    case EVENT.demonstration:
    case EVENT.festival:
    case EVENT.film:
      return e.items[0];
    default:
      return undefined;
  }
}

/** Fills `{name}` placeholders. */
export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
