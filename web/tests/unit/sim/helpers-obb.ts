// Whether two boxes on the ground overlap (separating axes); small, for tests of scripted cars.
interface At {
  x: number;
  z: number;
  h: number;
}
interface Size {
  length: number;
  width: number;
}

export function overlapObb(p: At, a: Size, q: At, b: Size): boolean {
  const ax = [p.h, p.h + Math.PI / 2, q.h, q.h + Math.PI / 2];
  return ax.every((h) => {
    const [c, s] = [Math.cos(h), Math.sin(h)];
    const reach = (o: At, z: Size): number =>
      (Math.abs(Math.cos(o.h - h)) * z.length + Math.abs(Math.sin(o.h - h)) * z.width) / 2;
    return Math.abs((q.x - p.x) * c + (q.z - p.z) * s) < reach(p, a) + reach(q, b);
  });
}
