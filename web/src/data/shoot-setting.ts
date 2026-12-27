// Whether film shoots begin by themselves now and then (sim/events/shoots.ts): on by default, kept in this browser only.
const KEY = 'filmShoots';

export function loadShoots(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveShoots(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // private mode: it holds for this visit
  }
}
