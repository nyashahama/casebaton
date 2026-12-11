// Writes one HTML shell per route, plus robots.txt (and a sitemap when
// SITE_URL is set), and copies the current handbook from the repository.
// Run before dev and build: `node scripts/pages.ts`. After the client
// build, prerender.ts fills each shell's <!--app--> with the page.
//
// Set SITE_URL (for example https://example.co.za) when building for a
// real domain: it makes canonical, preview-image and sitemap URLs
// absolute, which LinkedIn and other link previews need.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { routes } from '../src/routes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = (process.env.SITE_URL ?? '').replace(/\/$/, '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const abs = (path: string) => (site ? site + path : path);

// The handbook is rendered from docs/ by tools/render_handbook.py and
// checked by `make test`, so the site always serves the current one.
const handbook = join(root, '..', 'docs', 'handbook.html');
if (existsSync(handbook)) copyFileSync(handbook, join(root, 'public', 'handbook.html'));
else console.warn('pages: ../docs/handbook.html not found; the handbook link will 404');

const organization = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'CaseBaton',
  description: 'Coordination software for elective theatre lists at South African private hospitals.',
  ...(site ? { url: site + '/', logo: site + '/mark.svg' } : {}),
};

for (const route of routes) {
  const indexable = route.page !== 'not-found';
  const head = [
    `<title>${esc(route.title)}</title>`,
    `<meta name="description" content="${esc(route.description)}" />`,
    `<meta name="theme-color" content="#070707" />`,
    site && indexable ? `<link rel="canonical" href="${abs(route.path)}" />` : '',
    `<meta property="og:type" content="${route.page === 'note' ? 'article' : 'website'}" />`,
    `<meta property="og:site_name" content="CaseBaton" />`,
    `<meta property="og:title" content="${esc(route.title)}" />`,
    `<meta property="og:description" content="${esc(route.description)}" />`,
    site ? `<meta property="og:url" content="${abs(route.path)}" />` : '',
    `<meta property="og:image" content="${abs('/og.jpg')}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="CaseBaton: a surgical lamp over the words Fill the opening. Protect the booking." />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<link rel="icon" href="/mark.svg" type="image/svg+xml" />`,
    `<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin />`,
    `<link rel="preload" href="/lamp.svg" as="image" type="image/svg+xml" />`,
    route.preload ? `<link rel="preload" as="image" href="${route.preload}" imagesrcset="${route.preload.replace('.webp', '-small.webp')} 1280w, ${route.preload} 2560w" imagesizes="100vw" fetchpriority="high" />` : '',
    indexable ? '' : `<meta name="robots" content="noindex" />`,
    route.page === 'home' ? `<script type="application/ld+json">${JSON.stringify(organization)}</script>` : '',
    // 'js' turns on scroll reveals (removed again if the app never starts).
    // 'returning' marks every page after the first in a visit: those open
    // fully drawn, with no lamp warm-up or entrance animation.
    `<script>(function(){var d=document.documentElement;d.classList.add('js');try{if(sessionStorage.getItem('cb-visited'))d.classList.add('returning');sessionStorage.setItem('cb-visited','1')}catch(e){}setTimeout(function(){if(!window.__casebaton)d.classList.remove('js')},3000)})()</script>`,
  ].filter(Boolean).map((line) => `    ${line}`).join('\n');

  const html = `<!doctype html>
<html lang="en-ZA">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
${head}
  </head>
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

// Without SITE_URL, sitemap entries can't be absolute, so leave the
// sitemap out rather than publish an invalid one.
const indexed = routes.filter((r) => r.page !== 'not-found');
writeFileSync(join(root, 'public', 'robots.txt'), `User-agent: *\nAllow: /\n${site ? `Sitemap: ${site}/sitemap.xml\n` : ''}`);
const sitemap = join(root, 'public', 'sitemap.xml');
if (site) {
  writeFileSync(sitemap, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexed.map((r) => `  <url><loc>${abs(r.path)}</loc></url>`).join('\n')}
</urlset>
`);
} else {
  rmSync(sitemap, { force: true });
  console.warn('pages: SITE_URL is not set; canonical URLs and the sitemap are left out');
}
console.log(`wrote ${routes.length} pages`);
