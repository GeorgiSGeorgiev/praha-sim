import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GeoBuilder } from '../../src/render/agents/geo-builder';
import { fit, FACE, type Pen, written } from '../../src/render/lettering';
import { FACES, sheet } from '../../src/render/street/film/signs';
import { FILM_PIECES } from '../../src/render/street/film/pieces';
import { POSTERS } from '../../src/render/street/film/posters';

/** Letters of about the width real ones have. */
const wide = (font: string, t: string): number =>
  [...t].reduce((a, c) => a + (/[iIl.,: ]/.test(c) ? 0.3 : /[mwMW]/.test(c) ? 0.9 : 0.62), 0) *
  Number(/(\d+)px/.exec(font)?.[1] ?? 10);
const pen = (): Pen => ({
  font: '',
  measureText(t) {
    return { width: wide(this.font, t) };
  },
});

describe('letters fit their field', () => {
  it.each([
    ['Konzert', 300, 80, 1],
    ['Nejkrásnější zahrady Prahy a okolí', 300, 120, 3],
    ['W', 20, 200, 1],
    ['A very long line that has to be broken somewhere', 200, 200, 4],
  ] as const)('%s', (text, w, h, lines) => {
    const f = fit(pen(), text, w, h, FACE.plain, '600', 400, lines);
    expect(f.wide).toBeLessThanOrEqual(w);
    expect(f.high).toBeLessThanOrEqual(h);
    expect(f.lines.join(' ')).toBe(text);
    // (as large as goes: one of the two is nearly full)
    expect(Math.max(f.wide / w, f.high / h)).toBeGreaterThan(0.75);
  });
});

describe('the pictures on the sets', () => {
  beforeAll(() => vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} bezierCurveTo() {} quadraticCurveTo() {} ellipse() {} arc() {} closePath() {} addPath() {} })); // prettier-ignore
  afterAll(() => vi.unstubAllGlobals());

  it('all texts lie inside their boards with a margin, in letters one can read', () => {
    const own: Record<string, unknown> = pen() as never;
    const g = new Proxy(own, {
      get: (o, k: string) => (k in o ? o[k] : k.startsWith('create') ? () => ({ addColorStop() {} }) : () => undefined), // prettier-ignore
    }) as unknown as CanvasRenderingContext2D;
    for (const { a } of sheet().at) a.draw(g, a.w, a.h);
    const all = written();
    expect(all.length).toBeGreaterThan(40);
    for (const q of all) {
      expect(q.wide, `${q.where}: ${q.text}`).toBeLessThanOrEqual(0.97);
      expect(q.high, `${q.where}: ${q.text}`).toBeLessThanOrEqual(0.97);
      expect(q.size, `${q.where}: ${q.text}`).toBeGreaterThanOrEqual(9);
    }
  });

  it('every sign that is hung has its picture, no two pictures overlap, ten posters and more', () => {
    const { at, high } = sheet();
    const known = new Set(at.map((q) => q.id));
    for (const [piece, faces] of Object.entries(FACES)) {
      // (the boards on the barriers round a set: street/venue.ts)
      if (piece !== 'noentry') expect(FILM_PIECES[piece], piece).toBeDefined();
      for (const f of faces) if (f.art) expect(known.has(f.art), f.art).toBe(true);
    }
    expect(Object.keys(POSTERS).length).toBeGreaterThanOrEqual(10);
    expect(high).toBeLessThanOrEqual(4096);
    for (const p of at)
      for (const q of at)
        if (p !== q)
          expect(p.x + p.a.w <= q.x || q.x + q.a.w <= p.x || p.y + p.a.h <= q.y || q.y + q.a.h <= p.y).toBe(true); // prettier-ignore
  });

  it('every piece can be drawn', () => {
    for (const draw of Object.values(FILM_PIECES)) draw(new GeoBuilder());
  });
});
