import { describe, expect, it } from 'vitest';
import { COURSE_ROW, courseOf, joined, lengthOf } from '../../../src/sim/events/course';

describe('the course of a city event', () => {
  it('joins loose pieces end to end, whichever way they were drawn', () => {
    const p = joined([
      [200, 0, 100, 0],
      [0, 0, 98, 0],
      [200, 5, 200, 100],
      [900, 900, 1000, 900],
    ]);
    expect(p.length).toBe(2);
    expect(lengthOf(p[0]!)).toBeGreaterThan(290);
    expect(lengthOf(p[1]!)).toBeCloseTo(100);
  });

  it('gives points with heights and widths, and leaves out the carriageway beside', () => {
    const c = courseOf(
      [
        [0, 0, 400, 0],
        [0, 12, 300, 12],
      ],
      (x, _z, out) => {
        out[5] = 9;
        out[6] = 2.5;
        out[9] = x > 200 ? 190 : NaN;
        return true;
      },
    );
    expect(c.length).toBe(1);
    const row = c[0]!;
    expect(row.length / COURSE_ROW).toBe(51);
    expect(row[2]).toBeNull();
    expect(row[row.length - 2]).toBe(190);
    expect(row[3]).toBe(2.5);
  });
});
