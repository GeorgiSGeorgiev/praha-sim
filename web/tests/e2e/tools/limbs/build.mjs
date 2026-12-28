// The page script of the limb check, as text.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

export async function buildLimbs() {
  const entry = fileURLToPath(new URL('./main.ts', import.meta.url));
  const lib = { entry, formats: ['iife'], name: 'limbsview', fileName: () => 'limbs.js' };
  const out = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: { write: false, lib },
  });
  return (Array.isArray(out) ? out[0] : out).output[0].code;
}
