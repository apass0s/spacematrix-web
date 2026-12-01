/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// On GitHub Pages the site lives under /<repo-name>/. The deploy workflow sets BASE_PATH.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [preact()],
  worker: { format: 'es' },
  // Pre-bundle the worker's dependencies so the dev server does not reload the page when the worker
  // first imports them (that reload wiped the upload form).
  optimizeDeps: {
    include: [
      'polygon-clipping',
      'flatbush',
      'comlink',
      ...[
        'algorithm/InteriorPointArea',
        'geom/Coordinate',
        'geom/GeometryFactory',
        'geom/PrecisionModel',
        'operation/buffer/BufferOp',
        'operation/buffer/BufferParameters',
        'operation/distance/DistanceOp',
        'operation/polygonize/Polygonizer',
        'operation/union/UnaryUnionOp',
        'operation/valid/IsValidOp',
        'simplify/DouglasPeuckerSimplifier',
      ].map((m) => `jsts/org/locationtech/jts/${m}.js`),
    ],
  },
  // three.js (≈ 600 kB) is a lazily loaded chunk used only by the 3D view
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 700 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
  },
});
