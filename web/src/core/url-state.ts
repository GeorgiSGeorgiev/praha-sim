// Shareable URL state: ?cam=x,y,z,heading,pitch&t=hh:mm&speed=rt|0|1|4|16&date=YYYY-MM-DD&season=winter|spring|summer|autumn&snow=1&lens=...&tier=...
// cam: camera position (scene metres, y = m Bpv), heading = compass degrees of the view direction,
// pitch = degrees below the horizon. Used for bookmarks, the perf viewpoints and the e2e tests.
import { parseHhMm, parseSpeed, type Speed } from './clock';

export interface CamState {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
}

export interface UrlState {
  cam: CamState | null;
  hours: number | null;
  /** date=YYYY-MM-DD (before `season`, which only picks a representative day) */
  date: string | null;
  /** fx=-bloom,+soft: light effects off or on (render/light-config.ts EFFECT_NAMES) */
  fx: string | null;
  season: string | null;
  /** snow=1: snow cover (shown in winter) */
  snow: boolean;
  lens: string | null;
  tier: string | null;
  paused: boolean;
  /** speed=rt|0|1|4|16 (pause=1 wins) */
  speed: Speed | null;
}

export function parseUrlState(search: string): UrlState {
  const q = new URLSearchParams(search);
  let cam: CamState | null = null;
  const c = q.get('cam');
  if (c) {
    const v = c.split(',').map(Number);
    if (v.length === 5 && v.every(Number.isFinite)) {
      cam = { x: v[0]!, y: v[1]!, z: v[2]!, heading: v[3]!, pitch: v[4]! };
    }
  }
  const t = q.get('t');
  return {
    cam,
    hours: t ? parseHhMm(t) : null,
    date: q.get('date'),
    fx: q.get('fx'),
    season: q.get('season'),
    snow: q.get('snow') === '1',
    lens: q.get('lens'),
    tier: q.get('tier'),
    paused: q.get('pause') === '1',
    speed: parseSpeed(q.get('speed')),
  };
}

export function formatCam(c: CamState): string {
  const r = (n: number, d: number) => Number(n.toFixed(d));
  return [r(c.x, 1), r(c.y, 1), r(c.z, 1), r(((c.heading % 360) + 360) % 360, 1), r(c.pitch, 1)].join(',');
}

/** Replace `cam` (and keep the other parameters) without adding a history entry. */
export function writeCam(c: CamState): void {
  const u = new URL(window.location.href);
  u.searchParams.set('cam', formatCam(c));
  window.history.replaceState(null, '', u);
}
