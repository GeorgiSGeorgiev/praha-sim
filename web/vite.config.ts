/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// base './' keeps asset URLs relative, so the build works on GitHub Pages under /<repo>/.
export default defineConfig({
  base: './',
  plugins: [preact()],
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 700, // the three chunk (~590 kB, 147 kB gzip) loads after the UI shell
    rollupOptions: {
      // Three.js in its own cacheable chunk; it is only loaded through the dynamic import of render/app.
      output: { manualChunks: (id) => (id.includes('node_modules/three/') ? 'three' : undefined) },
    },
  },
  worker: { format: 'es' },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node', testTimeout: 20000 },
});
