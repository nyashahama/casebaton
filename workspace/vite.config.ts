import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The workspace shares the marketing site's type, colour, fonts, mark
// and icons, so the product screens on the site and the real
// workspaces are one design. `@site` points at the site's source.
const site = fileURLToPath(new URL('../site/src', import.meta.url));
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  define: { __LIVE_WORKSPACE__: process.env.CASEBATON_LIVE === '1' },
  publicDir: '../site/public',
  resolve: {
    alias: [
      { find: '@site', replacement: site },
      // Site files resolve React from this package, so there is one copy.
      { find: /^react$/, replacement: here('./node_modules/react/index.js') },
      { find: /^react\/jsx-runtime$/, replacement: here('./node_modules/react/jsx-runtime.js') },
      { find: /^react\/jsx-dev-runtime$/, replacement: here('./node_modules/react/jsx-dev-runtime.js') },
    ],
  },
  server: { port: 5180, fs: { allow: ['..'] } },
  preview: { port: 5180 },
});
