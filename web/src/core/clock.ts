// Game clock: 1 game day = 24 real minutes at 1× (60 game seconds per real second).
// Time is kept as epoch milliseconds so the real calendar (sun, later holidays) applies directly.

export const SPEEDS = [0, 1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];
export const GAME_SECONDS_PER_REAL_SECOND = 60;

const PRAGUE = 'Europe/Prague';

export class GameClock {
  /** Game time, epoch ms. */
  time: number;
  speed: Speed;

  constructor(start: number = Date.now(), speed: Speed = 1) {
    this.time = start;
    this.speed = speed;
  }

  /** Advance by a real-time step (ms). Large steps (tab in background) are capped at one second. */
  tick(realMs: number): void {
    const dt = Math.min(Math.max(realMs, 0), 1000);
    this.time += dt * GAME_SECONDS_PER_REAL_SECOND * this.speed;
  }

  get date(): Date {
    return new Date(this.time);
  }

  /** Set the Prague wall-clock time of day (hours, 0..24) on the current Prague date. */
  setTimeOfDay(hours: number): void {
    const now = pragueParts(this.time);
    const delta = (hours - now.hours) * 3_600_000;
    this.time += delta;
  }

  /** Prague local hours (fractional) of the current game time. */
  get hours(): number {
    return pragueParts(this.time).hours;
  }
}

/** Prague local hours for an epoch time (handles CET/CEST through Intl). */
export function pragueParts(epochMs: number): { hours: number } {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: PRAGUE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const p = f.formatToParts(new Date(epochMs));
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { hours: get('hour') + get('minute') / 60 + get('second') / 3600 + (epochMs % 1000) / 3_600_000 };
}

/** Parse "hh:mm" to fractional hours (null if malformed). */
export function parseHhMm(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h + min / 60;
}
