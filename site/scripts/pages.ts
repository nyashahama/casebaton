// Writes one HTML shell per route, plus robots.txt (and a sitemap when
// SITE_URL is set), and copies the current handbook from the repository.
// Run before dev and build: `node scripts/pages.ts`. After the client
// build, prerender.ts fills each shell's <!--app--> with the page.
//
// Set SITE_URL (for example https://example.co.za) when building for a
// real domain: it makes canonical, preview-image and sitemap URLs
// absolute, which LinkedIn and other link previews need.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// Licences for the software and fonts the site ships, linked from the
// website terms.
const shipped = ['preact', 'lucide', '@floating-ui/core', '@floating-ui/dom', '@floating-ui/utils', 'embla-carousel'];
const notices = shipped.map((name) => {
  const dir = join(root, 'node_modules', name);
  const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  // embla-carousel publishes no licence file; its MIT text is in licenses/.
  const licence = [join(dir, 'LICENSE'), join(dir, 'LICENSE.md'), join(root, 'licenses', `${name}.txt`)].find(existsSync);
  if (!licence) throw new Error(`pages: no licence file for ${name}`);
  return `${name} ${version}\n\n${readFileSync(licence, 'utf8').trim()}`;
});
for (const font of ['inter', 'newsreader']) {
  notices.push(`${font[0].toUpperCase() + font.slice(1)}\n\n${readFileSync(join(root, 'public', 'fonts', `${font}-OFL.txt`), 'utf8').trim()}`);
}
writeFileSync(join(root, 'public', 'notices.txt'), notices.join('\n\n' + '-'.repeat(60) + '\n\n') + '\n');

const organization = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'CaseBaton',
  description: 'Coordination software for elective theatre lists at South African private hospitals.',
  ...(site ? { url: site + '/', logo: site + '/brand/symbol-ink.svg' } : {}),
};

for (const route of routes) {
  const indexable = route.page !== 'not-found';
  const head = [
    `<title>${esc(route.title)}</title>`,
    `<meta name="description" content="${esc(route.description)}" />`,
    `<meta name="theme-color" content="#faf9f4" />`,
    site && indexable ? `<link rel="canonical" href="${abs(route.path)}" />` : '',
    `<meta property="og:type" content="${route.page === 'note' ? 'article' : 'website'}" />`,
    `<meta property="og:site_name" content="CaseBaton" />`,
    `<meta property="og:title" content="${esc(route.title)}" />`,
    `<meta property="og:description" content="${esc(route.description)}" />`,
    site ? `<meta property="og:url" content="${abs(route.path)}" />` : '',
    `<meta property="og:image" content="${abs('/og.jpg')}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="CaseBaton: two hands pass an orange baton between two dates on a theatre list." />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml" />`,
    `<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />`,
    `<link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin />`,
    `<link rel="preload" href="/fonts/newsreader.woff2" as="font" type="font/woff2" crossorigin />`,
    route.preload ? `<link rel="preload" as="image" href="${route.preload}" fetchpriority="high" />` : '',
    indexable ? '' : `<meta name="robots" content="noindex" />`,
    route.page === 'home' ? `<script type="application/ld+json">${JSON.stringify(organization)}</script>` : '',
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
    <script type="module" src="/src/main.jsx"></script>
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
