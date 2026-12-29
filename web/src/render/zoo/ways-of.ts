// How each kind of animal behaves, by its `form` (data/curated/zoo_species.yaml). Speeds are a calm animal's own pace
// (estimates from body size, as Froude's rule for walking has it); shares of time are estimates too.

/** Metres a second at a walk, for those whose pace does not follow from their height. */
const PACE: Record<string, number> = {
  tortoise: 0.07,
  gharial: 0.16,
  monitor: 0.4,
  salamander: 0.08,
  penguin: 0.28,
  sealion: 0.7,
  kangaroo: 1.7,
  porcupine: 0.45,
  meerkat: 0.7,
  hippo: 0.8,
  gorilla: 0.8,
  orangutan: 0.5,
  capybara: 0.6,
  wombat: 0.5,
  pangolin: 0.3,
};

/** In the water, for those that swim. */
const SWIM: Record<string, number> = { sealion: 2.4, penguin: 1.6, otter: 1.2, bear: 0.9, gharial: 0.5 };

export const pace = (form: string, H: number): number =>
  PACE[form] ?? Math.min(1.25, 0.2 + 0.72 * Math.sqrt(H));
export const swimPace = (form: string, H: number): number => SWIM[form] ?? Math.min(0.6, 0.25 + 0.3 * H);
export const flyPace = (H: number): number => 3.2 + 3 * H;

const set = (s: string): Set<string> => new Set(s.split(' '));
/** Eats from the ground for much of the day. */
export const GRAZE = set('antelope goat sheep deer horse bovine bison llama takin tapir capybara goose ratite kangaroo tortoise wombat pig rodent chicken peafowl crane moose secretary flamingo ibis duck'); // prettier-ignore
/** Keeps together. */
export const HERD = set('antelope goat sheep deer horse bovine bison llama takin elephant flamingo goose duck penguin pelican kangaroo meerkat pig ibis macaque lemur dog giraffe camel'); // prettier-ignore
/** Sits up to rest; the others lie down. */
export const SITS = set('gorilla orangutan monkey macaque lemur dog bear smallcat cheetah');
/** Stays on its feet, or on its belly, whatever it does. */
export const STANDS = set('meerkat gibbon sealion salamander owl raptor vulture hornbill parrot songbird penguin stork shoebill flamingo secretary marabou gharial monitor elephant giraffe'); // prettier-ignore
export const FLIES = set('parrot songbird owl raptor vulture hornbill');
/** Stands in the water and does not swim. */
export const WADES = set('flamingo elephant');

/** Share of its daytime spent at rest. */
const LAZY: Record<string, number> = {
  lion: 0.72,
  tiger: 0.55,
  leopard: 0.65,
  cheetah: 0.6,
  smallcat: 0.65,
  bear: 0.4,
  tortoise: 0.6,
  gharial: 0.85,
  monitor: 0.75,
  salamander: 0.9,
  hippo: 0.5,
  wombat: 0.7,
  hyena: 0.6,
  owl: 0.95,
  raptor: 0.88,
  vulture: 0.85,
  gorilla: 0.45,
  camel: 0.4,
  sealion: 0.2,
  otter: 0.2,
  songbird: 0.3,
  meerkat: 0.35,
};
/** Up at night. */
const NIGHTLY = set('devil porcupine badger aardvark owl wombat hyena');

export function restShare(form: string, day: boolean): number {
  if (NIGHTLY.has(form)) return day ? 0.85 : 0.35;
  return day ? (LAZY[form] ?? 0.22) : 0.88;
}

/** How much of the time a swimmer is in the water by day. */
export const WET: Record<string, number> = { sealion: 0.7, penguin: 0.45, otter: 0.6, hippo: 0.6, bear: 0.25, duck: 0.65, pelican: 0.5, goose: 0.3, flamingo: 0.75, gharial: 0.5, salamander: 0.9, elephant: 0.12, tapir: 0.2, capybara: 0.3 }; // prettier-ignore
/** Deep under the surface, how far of its body height a swimmer lies. */
export const DRAFT: Record<string, number> = { hippo: 0.8, sealion: 0.75, gharial: 0.8, salamander: 1.6, duck: 0.35, goose: 0.35, pelican: 0.3, penguin: 0.75, bear: 0.7, otter: 0.75 }; // prettier-ignore
