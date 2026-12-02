// PRGS binary container decoder (docs/schemas.md, "Binary container"); mirror of pipeline pack/binfmt.py.
// Runs in the mesh worker and in unit tests (no DOM, no Three.js).

export type TypedArray = Uint8Array | Uint16Array | Uint32Array | Int16Array | Int32Array | Float32Array;

export interface Container {
  kind: number;
  sections: Map<number, TypedArray[]>;
}

const MAGIC = 0x53475250; // 'PRGS' read as little-endian u32
const FLAG_DELTA = 1;

function makeArray(code: number, buf: ArrayBuffer, offset: number, count: number): TypedArray {
  // slice() copies into a fresh, aligned buffer we own (sections are 4-byte aligned, but the caller's
  // buffer may be shared or offset)
  switch (code) {
    case 1:
      return new Uint8Array(buf.slice(offset, offset + count));
    case 2:
      return new Uint16Array(buf.slice(offset, offset + count * 2));
    case 3:
      return new Uint32Array(buf.slice(offset, offset + count * 4));
    case 4:
      return new Int16Array(buf.slice(offset, offset + count * 2));
    case 5:
      return new Int32Array(buf.slice(offset, offset + count * 4));
    case 6:
      return new Float32Array(buf.slice(offset, offset + count * 4));
    default:
      throw new Error(`PRGS: unknown dtype ${code}`);
  }
}

/**
 * Running sum per component, wrapping at the element width. Signed integer arrays hold the
 * two's-complement bits of the same coding (typed-array stores wrap the same way).
 */
export function deltaDecode(a: TypedArray, stride: number): void {
  if (a instanceof Float32Array) throw new Error('PRGS: delta coding on a float array');
  for (let i = stride; i < a.length; i++) a[i] = (a[i] as number) + (a[i - stride] as number); // typed arrays wrap
}

function decodeSection(buf: ArrayBuffer, start: number): TypedArray[] {
  const dv = new DataView(buf);
  const n = dv.getUint32(start, true);
  let pos = start + 4;
  const out: TypedArray[] = [];
  for (let k = 0; k < n; k++) {
    const code = dv.getUint8(pos);
    const flags = dv.getUint8(pos + 1);
    const stride = dv.getUint8(pos + 2);
    const count = dv.getUint32(pos + 4, true);
    pos += 8;
    const arr = makeArray(code, buf, pos, count);
    const bytes = count * arr.BYTES_PER_ELEMENT;
    pos += bytes + ((4 - (bytes % 4)) % 4);
    if (flags & FLAG_DELTA) deltaDecode(arr, stride);
    out.push(arr);
  }
  return out;
}

export function decodeContainer(buf: ArrayBuffer): Container {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('PRGS: bad magic');
  const version = dv.getUint16(4, true);
  if (version !== 1) throw new Error(`PRGS: unsupported version ${version}`);
  const kind = dv.getUint16(6, true);
  const count = dv.getUint16(8, true);
  const sections = new Map<number, TypedArray[]>();
  for (let i = 0; i < count; i++) {
    const at = 12 + 10 * i;
    const id = dv.getUint16(at, true);
    const offset = dv.getUint32(at + 2, true);
    if (offset % 4) throw new Error(`PRGS: section ${id} is not aligned`);
    sections.set(id, decodeSection(buf, offset));
  }
  return { kind, sections };
}

export function isGzip(buf: ArrayBuffer): boolean {
  const b = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  return b[0] === 0x1f && b[1] === 0x8b;
}

/** Gunzip if the bytes are still gzip (servers may already have removed it via Content-Encoding). */
export async function maybeGunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  if (!isGzip(buf)) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function fetchBinary(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return maybeGunzip(await res.arrayBuffer());
}

export async function fetchJson<T>(url: string): Promise<T> {
  const buf = await fetchBinary(url);
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}
