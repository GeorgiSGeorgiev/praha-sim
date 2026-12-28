// What becomes of the simulation's tables when squares are added (M9 round 2). A helper (grow-worker.ts) builds the
// world twice, without anybody in it: with the squares held now and with the new ones too. This compares the two, place
// by place in their objects, and lists what differs. graft.ts lays that list over the running world: whatever the
// running world has changed itself since it started (cars, people, lights, fires) is its own and stays.
//
// A place is written as the keys that lead to it from the root. Nothing here knows any system by name.

export type Typed =
  Float32Array | Float64Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Int32Array;
/** A step into an object: a property, an index, or a key of a Map. */
export type Step = string | number;
export type Path = readonly Step[];

/** An object made new, as it can be sent: what it holds, `like`: a place in the running world with one of its kind. */
export type Sent =
  | { t: 'value'; v: unknown }
  | { t: 'typed'; id: number; v: Typed }
  | { t: 'object'; id: number; like: Path | null; keys: string[]; of: Sent[] }
  | { t: 'array'; id: number; of: Sent[] }
  | { t: 'map'; id: number; keys: unknown[]; of: Sent[] }
  | { t: 'set'; id: number; of: unknown[] }
  /** The object at this place (of the running world, or made new there). */
  | { t: 'at'; path: Path }
  | { t: 'again'; id: number }
  | { t: 'skip' };

export type Change =
  /** Was `a` in the smaller world, is `b` in the larger. */
  | { k: 'value'; p: Path; a: unknown; b: unknown }
  /** Same length: only these places. */
  | { k: 'some'; p: Path; at: Uint32Array; a: Typed; b: Typed }
  /** Longer (or shorter): the new one, and the old values at the places of the common part that differ. */
  | { k: 'long'; p: Path; b: Typed; n: number; at: Uint32Array | null; a: Typed }
  | { k: 'list'; p: Path; a: unknown[]; b: unknown[] }
  /** Elements beyond the old end of a list of objects, or fewer of them. */
  | { k: 'more'; p: Path; from: number; of: Sent[] }
  | { k: 'fewer'; p: Path; n: number }
  | { k: 'map'; p: Path; gone: unknown[]; keys: unknown[]; of: Sent[] }
  | { k: 'set'; p: Path; gone: unknown[]; add: unknown[] }
  /** An object where none was, or one of another kind. */
  | { k: 'new'; p: Path; was: unknown; of: Sent };

const TYPED = Object.getPrototypeOf(Int8Array) as new () => Typed;
export const isTyped = (o: unknown): o is Typed => o instanceof TYPED;
const isObject = (o: unknown): o is object => o !== null && typeof o === 'object';
export const flat = (a: readonly unknown[]): boolean => {
  for (let i = 0; i < a.length; i++) if (isObject(a[i])) return false;
  return true;
};
const opaque = (o: unknown): boolean => typeof o === 'function' || o instanceof ArrayBuffer;

function take(a: Typed, at: Uint32Array): Typed {
  const out = new (a.constructor as new (n: number) => Typed)(at.length);
  for (let i = 0; i < at.length; i++) out[i] = a[at[i]!]!;
  return out;
}

class Diff {
  readonly out: Change[] = [];
  /** Objects of the larger world that the smaller has too → their place. */
  private readonly paired = new Map<object, Path>();
  private readonly ids = new Map<object, number>();
  /** What is new is packed once every object that both have is known. */
  private readonly later: (() => void)[] = [];

  run(a: object, b: object): Change[] {
    this.pair(a, b, []);
    for (const f of this.later) f();
    return this.out;
  }

  /** Compares two values met at the same place. */
  private value(a: unknown, b: unknown, p: Path): void {
    if (opaque(a) || opaque(b)) return;
    if (!isObject(a) || !isObject(b)) {
      if (Object.is(a, b)) return;
      if (isObject(b)) {
        const c: Change = { k: 'new', p, was: isObject(a) ? undefined : a, of: { t: 'skip' } };
        this.out.push(c);
        this.later.push(() => (c.of = this.send(b, p)));
      } else if (!isObject(a)) this.out.push({ k: 'value', p, a, b });
      return;
    }
    this.pair(a, b, p);
  }

  private pair(a: object, b: object, p: Path): void {
    if (this.paired.has(b)) return;
    this.paired.set(b, p);
    if (isTyped(a) && isTyped(b)) return this.typed(a, b, p);
    if (a instanceof Map && b instanceof Map) return this.map(a, b, p);
    if (a instanceof Set && b instanceof Set) {
      const gone = [...a].filter((v) => !b.has(v));
      const add = [...b].filter((v) => !a.has(v));
      if (gone.length || add.length) this.out.push({ k: 'set', p, gone, add });
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) return this.array(a as unknown[], b as unknown[], p);
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
    for (const k of Object.keys(b)) this.value(x[k], y[k], [...p, k]);
  }

  private typed(a: Typed, b: Typed, p: Path): void {
    const n = Math.min(a.length, b.length);
    let count = 0;
    for (let i = 0; i < n; i++) if (!Object.is(a[i], b[i])) count++;
    if (!count && a.length === b.length) return;
    const at = new Uint32Array(count);
    for (let i = 0, k = 0; k < count; i++) if (!Object.is(a[i], b[i])) at[k++] = i;
    if (a.length === b.length) this.out.push({ k: 'some', p, at, a: take(a, at), b: take(b, at) });
    else if (count > n / 4) this.out.push({ k: 'long', p, b, n: a.length, at: null, a });
    else this.out.push({ k: 'long', p, b, n: a.length, at, a: take(a, at) });
  }

  private array(a: unknown[], b: unknown[], p: Path): void {
    if (flat(a) && flat(b)) {
      if (a.length !== b.length || a.some((v, i) => !Object.is(v, b[i])))
        if (!a.some(opaque) && !b.some(opaque)) this.out.push({ k: 'list', p, a, b });
      return;
    }
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) this.value(a[i], b[i], [...p, i]);
    if (b.length > n) {
      const of: Sent[] = [];
      this.out.push({ k: 'more', p, from: n, of });
      this.later.push(() => {
        for (let i = n; i < b.length; i++) of.push(this.send(b[i], [...p, i], p));
      });
    }
    if (a.length > n) this.out.push({ k: 'fewer', p, n });
  }

  private map(a: Map<unknown, unknown>, b: Map<unknown, unknown>, p: Path): void {
    const keys: unknown[] = [];
    const of: Sent[] = [];
    for (const [k, v] of b)
      if (!a.has(k)) {
        keys.push(k);
        this.later.push(() => of.push(this.send(v, [...p, k as Step], p)));
      } else this.value(a.get(k), v, [...p, k as Step]);
    const gone = [...a.keys()].filter((k) => !b.has(k));
    if (keys.length || gone.length) this.out.push({ k: 'map', p, gone, keys, of });
  }

  /** A value as it is sent. `kin`: the list or Map it joins, whose members are of its kind. */
  private send(v: unknown, p: Path, kin: Path | null = null): Sent {
    if (opaque(v)) return { t: 'skip' };
    if (!isObject(v)) return { t: 'value', v };
    const home = this.paired.get(v);
    if (home) return { t: 'at', path: home };
    const known = this.ids.get(v);
    if (known !== undefined) return { t: 'again', id: known };
    const id = this.ids.size;
    this.ids.set(v, id);
    if (isTyped(v)) return { t: 'typed', id, v };
    if (Array.isArray(v)) return { t: 'array', id, of: v.map((x, i) => this.send(x, [...p, i], p)) };
    if (v instanceof Set) return { t: 'set', id, of: [...v] };
    if (v instanceof Map) {
      const of = [...v].map(([k, x]) => this.send(x, [...p, k as Step], p));
      return { t: 'map', id, keys: [...v.keys()], of };
    }
    const plain = Object.getPrototypeOf(v) === Object.prototype;
    const keys = Object.keys(v);
    const of = keys.map((k) => this.send((v as Record<string, unknown>)[k], [...p, k]));
    return { t: 'object', id, like: plain ? null : (kin ?? p), keys, of };
  }
}

/** What differs between the same world with fewer and with more squares, in the order it has to be laid over. */
export function difference(smaller: object, larger: object): Change[] {
  return new Diff().run(smaller, larger);
}
