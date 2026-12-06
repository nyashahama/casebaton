import { defineConfig } from 'vite';
import { routes } from './src/routes.ts';

export default defineConfig({
  appType: 'mpa',
  build: {
    rollupOptions: {
      input: Object.fromEntries(routes.map((route) => [route.file.replace(/\/?index\.html$|\.html$/, '') || 'home', route.file])),
    },
  },
});
