import { defineConfig } from 'vite';

// The workspace keeps its own copy of the type, mark, icons and lamp in
// src/brand/ and public/, so it builds on its own.
export default defineConfig({
  define: { __LIVE_WORKSPACE__: process.env.CASEBATON_LIVE === '1' },
  server: { port: 5180 },
  preview: { port: 5180 },
});
