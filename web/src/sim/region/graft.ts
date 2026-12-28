// Lays what a larger region changes in the simulation's tables (diff.ts) over the running world. Whatever the running
// world has changed since it started is its own and stays; objects stay the same objects, so whoever holds one still does.
import { flat, isTyped, type Change, type Path, type Sent, type Step, type Typed } from './diff';

export interface Grafted {
  changes: number;
  /** Places that could not be found or made (the test wants none). */
  lost: string[];
}

function step(o: unknown, s: Step): unknown {
  if (o instanceof Map) return o.get(s);
  return o === null || o === undefined ? undefined : (o as Record<Step, unknown>)[s];
}
function at(root: object, p: Path, n = p.length): unknown {
  let o: unknown = root;
  for (let i = 0; i < n; i++) o = step(o, p[i]!);
  return o;
}
function put(root: object, p: Path, v: unknown): boolean {
  const o = at(root, p, p.length - 1);
  const k = p[p.length - 1]!;
  if (o instanceof Map) o.set(k, v);
  else if (o !== null && typeof o === 'object') (o as Record<Step, unknown>)[k] = v;
  else return false;
  return true;
}

class Graft {
  readonly lost: string[] = [];
  private readonly made: unknown[] = [];
  /** References to objects at a place, set once everything is there. */
  private readonly later: (() => void)[] = [];

  /** Tables that made room for longer ones: whoever else holds the old one gets the new one too. */
  private readonly instead = new Map<Typed, Typed>();

  constructor(private readonly root: object) {}

  /** Makes a sent value; `set` puts it where it belongs (now, or when what it points at is there). */
  private make(s: Sent, set: (v: unknown) => void): void {
    switch (s.t) {
      case 'skip':
        return;
      case 'value':
        return set(s.v);
      case 'typed':
        return set((this.made[s.id] = s.v));
      case 'again':
        return set(this.made[s.id]);
      case 'at':
        this.later.push(() => {
          const v = at(this.root, s.path);
          if (v === undefined) this.lost.push(`ref ${s.path.join('.')}`);
          else set(v);
        });
        return;
      case 'set':
        return set((this.made[s.id] = new Set(s.of)));
      case 'array': {
        const a: unknown[] = [];
        this.made[s.id] = a;
        a.length = s.of.length;
        s.of.forEach((v, i) => this.make(v, (x) => (a[i] = x)));
        return set(a);
      }
      case 'map': {
        const m = new Map<unknown, unknown>();
        this.made[s.id] = m;
        s.of.forEach((v, i) => {
          m.set(s.keys[i], undefined);
          this.make(v, (x) => m.set(s.keys[i], x));
        });
        return set(m);
      }
      case 'object': {
        const o = Object.create(s.like ? this.kind(s.like) : Object.prototype) as Record<string, unknown>;
        this.made[s.id] = o;
        s.of.forEach((v, i) => this.make(v, (x) => (o[s.keys[i]!] = x)));
        return set(o);
      }
    }
  }

  /** The class of the members of a list or Map, or of the object there. */
  private kind(p: Path): object {
    const o = at(this.root, p);
    const one = Array.isArray(o) ? (o as unknown[])[0] : o instanceof Map ? o.values().next().value : o;
    if (one !== null && typeof one === 'object') return Object.getPrototypeOf(one) as object;
    this.lost.push(`kind ${p.join('.')}`);
    return Object.prototype;
  }

  apply(c: Change): void {
    const p = c.p;
    const o = at(this.root, p);
    switch (c.k) {
      case 'value':
        if (Object.is(o, c.a) && !put(this.root, p, c.b)) this.lost.push(p.join('.'));
        return;
      case 'some':
        if (!isTyped(o)) return void this.lost.push(p.join('.'));
        for (let i = 0; i < c.at.length; i++) if (Object.is(o[c.at[i]!], c.a[i])) o[c.at[i]!] = c.b[i]!;
        return;
      case 'long':
        if (!isTyped(o)) return void this.lost.push(p.join('.'));
        {
          const b = longer(o, c);
          put(this.root, p, b);
          this.instead.set(o, b);
        }
        return;
      case 'list':
        if (!Array.isArray(o) || !flat(o)) return void this.lost.push(p.join('.'));
        return list(o as unknown[], c.a, c.b);
      case 'more':
        if (!Array.isArray(o)) return void this.lost.push(p.join('.'));
        // (what the running world has added itself comes after)
        o.splice(c.from, 0, ...c.of.map(() => undefined));
        c.of.forEach((s, i) => this.make(s, (v) => ((o as unknown[])[c.from + i] = v)));
        return;
      case 'fewer':
        if (Array.isArray(o)) o.length = Math.min(o.length, c.n);
        return;
      case 'map':
        if (!(o instanceof Map)) return void this.lost.push(p.join('.'));
        for (const k of c.gone) o.delete(k);
        c.keys.forEach((k, i) => {
          if (!o.has(k)) this.make(c.of[i]!, (v) => o.set(k, v));
        });
        return;
      case 'set':
        if (!(o instanceof Set)) return void this.lost.push(p.join('.'));
        for (const v of c.gone) o.delete(v);
        for (const v of c.add) o.add(v);
        return;
      case 'new':
        if (Object.is(o, c.was) || o === undefined) this.make(c.of, (v) => put(this.root, p, v));
        return;
    }
  }

  finish(): void {
    for (const f of this.later) f();
    if (this.instead.size) this.handOver();
  }

  private handOver(): void {
    const seen = new Set<object>([this.root]);
    const todo: object[] = [this.root];
    const look = (v: unknown): Typed | undefined => {
      if (v === null || typeof v !== 'object' || v instanceof ArrayBuffer) return undefined;
      if (isTyped(v)) return this.instead.get(v);
      if (!seen.has(v)) {
        seen.add(v);
        todo.push(v);
      }
      return undefined;
    };
    for (let o = todo.pop(); o; o = todo.pop()) {
      if (o instanceof Map) {
        for (const [k, v] of o) {
          const b = look(v);
          if (b) o.set(k, b);
        }
      } else if (Array.isArray(o)) {
        for (let i = 0; i < o.length; i++) {
          const v: unknown = o[i];
          const b = typeof v === 'object' ? look(v) : undefined;
          if (b) o[i] = b;
        }
      } else if (!(o instanceof Set)) {
        for (const k of Object.keys(o)) {
          const b = look((o as Record<string, unknown>)[k]);
          if (b) (o as Record<string, unknown>)[k] = b;
        }
      }
    }
  }
}

function longer(o: Typed, c: Extract<Change, { k: 'long' }>): Typed {
  const { b, a, at } = c;
  const n = Math.min(o.length, b.length);
  if (at === null) {
    for (let i = 0; i < n; i++) if (i >= a.length || !Object.is(o[i], a[i])) b[i] = o[i]!;
    return b;
  }
  const own = take(b, at);
  b.set(n === o.length ? o : o.subarray(0, n));
  for (let i = 0; i < at.length; i++) if (Object.is(o[at[i]!], a[i])) b[at[i]!] = own[i]!;
  return b;
}
function take(b: Typed, at: Uint32Array): Typed {
  const out = new (b.constructor as new (n: number) => Typed)(at.length);
  for (let i = 0; i < at.length; i++) out[i] = b[at[i]!]!;
  return out;
}

/** A plain list: the new one where the running world left it alone, else its own entries where it changed them. */
function list(o: unknown[], a: unknown[], b: unknown[]): void {
  const same = o.length === a.length && o.every((v, i) => Object.is(v, a[i]));
  if (same) {
    o.length = 0;
    for (const v of b) o.push(v);
    return;
  }
  for (let i = 0; i < b.length; i++) if (i >= o.length || Object.is(o[i], a[i])) o[i] = b[i];
}

export function graft(root: object, changes: readonly Change[]): Grafted {
  const g = new Graft(root);
  for (const c of changes) g.apply(c);
  g.finish();
  return { changes: changes.length, lost: g.lost };
}
