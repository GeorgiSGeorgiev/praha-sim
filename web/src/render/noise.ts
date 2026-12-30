// Soft noise for shaders, read from a small texture instead of worked out from sines at every pixel: the ground and
// the water ask for it a dozen times each, and a program with one read is ready in half the time.
import * as THREE from 'three';

const SIZE = 256;

/** SIZE × SIZE bytes, the same in every run; it repeats, so no edge shows. */
export function noiseBytes(size = SIZE): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size * size);
  let h = 0x9e3779b9;
  for (let i = 0; i < out.length; i++) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    out[i] = (h >>> 8) & 255;
  }
  return out;
}

function texture(): THREE.DataTexture {
  const t = new THREE.DataTexture(noiseBytes(), SIZE, SIZE, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The uniform `uSoftNoise` that softNoise() needs. */
export const SOFT_NOISE = { uSoftNoise: { value: texture() } };

/** `float name(vec2 p)`: 0–1, a new value at every whole number, smooth between them. */
export const softNoise = (name: string): string => /* glsl */ `
uniform sampler2D uSoftNoise;
float ${name}(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uSoftNoise, (i + f + 0.5) / ${SIZE.toFixed(1)}, 0.0).r;
}`;
