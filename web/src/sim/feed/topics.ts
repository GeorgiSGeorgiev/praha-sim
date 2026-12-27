// What the city feed can write about (M8 part 9) and in how many wordings. The wordings themselves are the
// i18n strings `feed.<topic>.<n>`; a test checks that both languages have every one of them.
import { EVENT } from '../protocol';

/** Topics by the kind of an event: while it goes on, and once it is over. */
export const EVENT_TOPIC: Readonly<Record<number, readonly [string, string]>> = {
  [EVENT.fire]: ['fire', 'fireOut'],
  [EVENT.flood]: ['flood', 'floodOver'],
  [EVENT.outage]: ['outage', 'outageOver'],
  [EVENT.tramBreakdown]: ['breakdown', 'breakdownOver'],
  [EVENT.waterMain]: ['main', 'mainOver'],
  [EVENT.marathon]: ['marathon', 'marathonOver'],
  [EVENT.demonstration]: ['demo', 'demoOver'],
  [EVENT.festival]: ['festival', 'festivalOver'],
  [EVENT.film]: ['film', 'filmOver'],
};

export const WEATHER_TOPICS = ['rain', 'downpour', 'snow', 'ice', 'fog', 'heat', 'wind'] as const;
export type WeatherTopic = (typeof WEATHER_TOPICS)[number];

/** What people write about their own home when it is quiet: a cause of happiness (mood/model.ts), up or down. */
export const HOME_TOPICS = [
  'noise.down',
  'air.down',
  'jam.down',
  'green.up',
  'green.down',
  'stop.up',
  'stop.down',
  'transit.up',
  'transit.down',
  'school.up',
  'doctor.up',
  'doctor.down',
  'rent.down',
  'flood.down',
  'event.down',
  'site.down',
  'finished.up',
] as const;

/** The words say "round the corner": no farther than this (m on foot; event, site and project: straight). */
export const NEAR_ENOUGH: Readonly<Record<string, number>> = {
  'green.up': 250,
  'stop.up': 150,
  'school.up': 400,
  'event.down': 150,
  'site.down': 150,
  'finished.up': 250,
};

const N: Record<string, number> = { fire: 3, fireOut: 3, crash: 3, jam: 3, aside: 3, stop: 2 };
/** Wordings of a topic. */
export const wordings = (topic: string): number => N[topic] ?? (topic.startsWith('home.') ? 3 : 2);

export const ALL_TOPICS: readonly string[] = [
  ...Object.values(EVENT_TOPIC).flat(),
  ...WEATHER_TOPICS,
  'crash',
  'stop',
  'jam',
  'aside',
  'done',
  'undone',
  ...HOME_TOPICS.map((h) => `home.${h}`),
];
