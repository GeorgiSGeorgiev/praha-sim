// Growable typed buffers for mesh building in the worker (amortised doubling, no per-vertex objects).

type Ctor<T> = { new (n: number): T };

export class Grow<T extends Float32Array | Uint32Array | Uint16Array | Uint8Array | Int8Array> {
  data: T;
  length = 0;
  private readonly ctor: Ctor<T>;

  constructor(ctor: Ctor<T>, initial = 1024) {
    this.ctor = ctor;
    this.data = new ctor(initial);
  }

  reserve(extra: number): void {
    const need = this.length + extra;
    if (need <= this.data.length) return;
    let cap = this.data.length * 2;
    while (cap < need) cap *= 2;
    const next = new this.ctor(cap);
    next.set(this.data.subarray(0, this.length) as never);
    this.data = next;
  }

  push1(a: number): void {
    this.reserve(1);
    this.data[this.length++] = a;
  }

  push2(a: number, b: number): void {
    this.reserve(2);
    const d = this.data;
    d[this.length++] = a;
    d[this.length++] = b;
  }

  push3(a: number, b: number, c: number): void {
    this.reserve(3);
    const d = this.data;
    d[this.length++] = a;
    d[this.length++] = b;
    d[this.length++] = c;
  }

  /** A right-sized copy (transferable, owns its buffer). */
  take(): T {
    return this.data.slice(0, this.length) as T;
  }
}
