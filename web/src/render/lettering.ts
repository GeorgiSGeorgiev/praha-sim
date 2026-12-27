// Letters on signs, screens and posters (user 2026-12-27): real typefaces of the system, measured, broken into lines and
// made smaller until they fit their field with a margin. Every text written this way is remembered, so that one test can
// ask of all signs in the city whether they fit (window.__praha.lettering()).

/** What a text needs of a canvas; a test gives its own. */
export interface Pen {
  font: string;
  measureText(t: string): { width: number };
}

export interface Fitted {
  lines: string[];
  size: number;
  /** Width of the longest line and height of all of them (px). */
  wide: number;
  high: number;
}

/** Typefaces found on Windows, macOS, Android and Linux, by what they are for. */
export const FACE = {
  /** Theatre, ballet, books. */
  serif: 'Georgia, "Noto Serif", "DejaVu Serif", "Times New Roman", serif',
  /** Street plates, notices, prices. */
  plain: 'Arial, Roboto, "Helvetica Neue", "Liberation Sans", sans-serif',
  /** Large titles. */
  narrow:
    '"Arial Narrow", "Roboto Condensed", "Helvetica Neue Condensed", "Liberation Sans Narrow", Arial, sans-serif',
  /** Written by hand on a board. */
  hand: '"Segoe Print", "Comic Sans MS", "Chalkboard SE", Arial, sans-serif',
  /** Clocks and codes. */
  mono: '"Courier New", "Liberation Mono", monospace',
} as const;

/** From line to line, in sizes. */
export const LINE = 1.14;

/** How `text` fits `w` × `h` px: at most `most` lines, as large as goes and no larger than `max`. */
export function fit(
  pen: Pen,
  text: string,
  w: number,
  h: number,
  face: string,
  weight = '600',
  max = 400,
  most = 1,
): Fitted {
  const words = text.split(' ');
  let best: Fitted | null = null;
  for (let n = 1; n <= Math.min(most, words.length); n++) {
    const lines = broken(pen, words, n, face, weight);
    pen.font = `${weight} 100px ${face}`;
    const at100 = Math.max(...lines.map((l) => pen.measureText(l).width));
    const size = Math.floor(Math.min(max, (w / at100) * 100, h / (n === 1 ? 1 : LINE * n)));
    if (best && size <= best.size) continue;
    pen.font = `${weight} ${size}px ${face}`;
    const wide = Math.max(...lines.map((l) => pen.measureText(l).width));
    best = { lines, size, wide, high: size * (n === 1 ? 1 : LINE * n) };
  }
  return best!;
}

/** Into n lines of about the same length. */
function broken(pen: Pen, words: readonly string[], n: number, face: string, weight: string): string[] {
  if (n === 1) return [words.join(' ')];
  pen.font = `${weight} 100px ${face}`;
  let best: string[] = [words.join(' ')];
  let least = Infinity;
  const cut = (from: number, left: number, done: string[]): void => {
    if (left === 1) {
      const all = [...done, words.slice(from).join(' ')];
      const wide = Math.max(...all.map((l) => pen.measureText(l).width));
      if (wide < least) [least, best] = [wide, all];
      return;
    }
    for (let k = from + 1; k <= words.length - left + 1; k++)
      cut(k, left - 1, [...done, words.slice(from, k).join(' ')]);
  };
  cut(0, n, []);
  return best;
}

export interface Written {
  where: string;
  text: string;
  /** Share of the field the letters take, 1: up to its edge. */
  wide: number;
  high: number;
  /** Height of the letters (px on the picture). */
  size: number;
}
const ALL = new Map<string, Written>();
/** Everything written so far. */
export const written = (): Written[] => [...ALL.values()];
/** Text of a field that is given back (signs that change). */
export function note(where: string, text: string, f: Fitted, w: number, h: number): void {
  // (of a clock only the widest)
  const key = `${where}|${text.replace(/\d/g, '0')}`;
  const old = ALL.get(key);
  if (!old || f.wide / w >= old.wide)
    ALL.set(key, { where, text, wide: f.wide / w, high: f.high / h, size: f.size });
}

export interface Field {
  /** Middle and size (px). */
  x: number;
  y: number;
  w: number;
  h: number;
  face?: string;
  weight?: string;
  max?: number;
  lines?: number;
  colour: string;
  align?: 'center' | 'left' | 'right';
  /** Share of the field kept free round it. */
  margin?: number;
  glow?: string;
}

/** Writes `text` into its field, upright and whole; gives back how large. */
export function write(g: CanvasRenderingContext2D, where: string, text: string, q: Field): Fitted {
  const m = q.margin ?? 0.06;
  const [w, h] = [q.w * (1 - 2 * m), q.h * (1 - 2 * m)];
  const f = fit(g, text, w, h, q.face ?? FACE.plain, q.weight, q.max, q.lines ?? 1);
  note(where, text, f, q.w, q.h);
  g.fillStyle = q.colour;
  g.textBaseline = 'middle';
  g.textAlign = q.align ?? 'center';
  const x = q.align === 'left' ? q.x - w / 2 : q.align === 'right' ? q.x + w / 2 : q.x;
  if (q.glow) {
    g.shadowColor = q.glow;
    g.shadowBlur = f.size * 0.22;
  }
  f.lines.forEach((l, i) =>
    g.fillText(l, x, q.y + (i - (f.lines.length - 1) / 2) * f.size * LINE + f.size * 0.04),
  );
  g.shadowBlur = 0;
  return f;
}
