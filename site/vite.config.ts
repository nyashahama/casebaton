import { defineConfig } from 'vite';
import { routes } from './src/routes.ts';

// The components are written against React's API, but the site ships
// Preact: the same hooks and hydration at a tenth of the size.
const compat = [
  { find: /^react-dom\/server$/, replacement: 'preact/compat/server' },
  { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
  { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
  { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
  { find: /^react-dom$/, replacement: 'preact/compat' },
  { find: /^react$/, replacement: 'preact/compat' },
];

export default defineConfig({
  appType: 'mpa',
  resolve: { alias: compat },
  ssr: { noExternal: ['preact', 'preact-render-to-string'] },
  build: {
    manifest: true,
    rollupOptions: {
      input: Object.fromEntries(routes.map((route) => [route.file.replace(/\/?index\.html$|\.html$/, '') || 'home', route.file])),
    },
  },
});
