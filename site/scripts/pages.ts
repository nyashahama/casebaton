// Writes one HTML shell per route. Run before dev and build:
// `node scripts/pages.ts`. After the client build, prerender.ts
// fills each shell's <!--app--> with the server-rendered page.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { routes } from '../src/routes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

for (const route of routes) {
  const html = `<!doctype html>
<html lang="en-ZA">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(route.title)}</title>
    <meta name="description" content="${esc(route.description)}" />
    <meta name="theme-color" content="#070707" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="CaseBaton" />
    <meta property="og:title" content="${esc(route.title)}" />
    <meta property="og:description" content="${esc(route.description)}" />
    <meta property="og:image" content="/art/dawn-small.webp" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/mark.svg" type="image/svg+xml" />
    <script>document.documentElement.classList.add('js');setTimeout(function(){if(!window.__casebaton)document.documentElement.classList.remove('js')},3000)</script>
${route.preload ? `    <link rel="preload" as="image" href="${route.preload}" fetchpriority="high" />\n` : ''}${route.page === 'not-found' ? '    <meta name="robots" content="noindex" />\n' : ''}  </head>
  <body data-page="${route.page}"${route.slug ? ` data-slug="${route.slug}"` : ''}>
    <div id="root"><!--app--></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
  const file = join(root, route.file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}
console.log(`wrote ${routes.length} pages`);
