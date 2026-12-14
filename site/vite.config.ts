import { defineConfig } from 'vite';
import { routes } from './src/routes.ts';

// The site is written for Preact directly: JSX compiles to Preact's own
// runtime, so `class` and `for` work as in HTML.
export default defineConfig({
  appType: 'mpa',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  ssr: { noExternal: ['preact', 'preact-render-to-string'] },
  build: {
    manifest: true,
    rollupOptions: {
      input: Object.fromEntries(routes.map((route) => [route.file.replace(/\/?index\.html$|\.html$/, '') || 'home', route.file])),
    },
  },
});
