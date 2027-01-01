import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

/** The address the app is published at: set SITE_URL when building for another. */
const SITE = (process.env.SITE_URL || 'https://bestfoot.uk').replace(/\/+$/, '');

export default defineConfig({
  // Relative paths so the built app can be hosted from any folder.
  base: './',
  plugins: [
    preact(),
    {
      // Where the app lives, for the few things that need its whole address (a link's preview).
      name: 'site-address',
      transformIndexHtml: (html: string) => html.replaceAll('%SITE%', SITE),
    },
  ],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'], testTimeout: 20000 },
});
