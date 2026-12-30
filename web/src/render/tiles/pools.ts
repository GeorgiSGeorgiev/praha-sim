/** Level of the pond whose shore is nearest to a point, `reach` metres at most; NaN: none. `pools`: x, level, z. */
export function poolLevel(pools: ArrayLike<number>, x: number, z: number, reach: number): number {
  let best = reach * reach;
  let y = NaN;
  for (let i = 0; i < pools.length; i += 3) {
    const d = (pools[i]! - x) ** 2 + (pools[i + 2]! - z) ** 2;
    if (d >= best) continue;
    best = d;
    y = pools[i + 1]!;
  }
  return y;
}
