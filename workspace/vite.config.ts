import { defineConfig } from 'vite';
import { cssRegions } from './css-regions.js';

const live = process.env.CASEBATON_LIVE === '1';

// The workspace keeps its own copy of the type, mark, icons and lamp in
// src/brand/ and public/, so it builds on its own. The live build loads the desk's
// sheets beside the earlier pages' sheets and keeps them apart (css-regions.js).
export default defineConfig({
  define: { __LIVE_WORKSPACE__: live },
  css: live ? { postcss: { plugins: [cssRegions()] } } : undefined,
  server: { port: 5180 },
  preview: { port: 5180 },
});
