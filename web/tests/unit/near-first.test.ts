import { afterEach, describe, expect, it, vi } from 'vitest';
import { squareAt } from '../../src/sim/region/squares';
import { nearThings, squaresNear } from '../../src/render/props/near-first';

const near = {
  size: 1000,
  path: 'near/{q}.json',
  squares: [
    squareAt(10, 10),
    squareAt(-10, 10),
    squareAt(1650, 10),
    squareAt(1750, 1750),
    squareAt(5000, 10),
  ],
};

describe('the small things of the streets round the camera', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('takes the squares within reach and no others', () => {
    // (from x = 10: the square from -1000 to 0 is 10 m off, the one from 1000 on 990 m)
    expect(squaresNear(near, 10, 100)).toEqual([squareAt(10, 10), squareAt(-10, 10)]);
    expect(squaresNear(near, 900, 100)).toEqual([squareAt(10, 10), squareAt(1650, 10)]);
  });

  it('puts their lists together', async () => {
    vi.stubGlobal('fetch', async (u: string) => {
      const q = Number(/near\/(\d+)\.json/.exec(u)![1]);
      const part =
        q === near.squares[0]
          ? { furniture: { benches: [[1, 1]], bins: [], lamps: [[2, 2]] } }
          : { entrances: { entrances: [[-3, 3]] } };
      return new Response(JSON.stringify(part));
    });
    const n = (await nearThings('', near, 10, 100))!;
    expect(n.furniture.benches).toEqual([[1, 1]]);
    expect(n.furniture.lamps).toEqual([[2, 2]]);
    expect(n.entrances.entrances).toEqual([[-3, 3]]);
  });

  it('leaves it to the whole files when a square is not to be had', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    expect(await nearThings('', near, 10, 100)).toBeNull();
    expect(await nearThings('', undefined, 10, 500)).toBeNull();
  });
});
