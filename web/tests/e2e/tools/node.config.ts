// Vite config for the Node tools that need Three.js (longrun.ts): everything goes into the one file.
import { defineConfig } from 'vite';

export default defineConfig({ publicDir: false, ssr: { noExternal: true } });
