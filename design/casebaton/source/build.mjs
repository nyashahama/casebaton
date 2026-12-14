import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
const out = resolve(process.env.DESIGN || '..');
const read = (p) => readFileSync(p, 'utf8');
const uri = (file, type) => 'data:' + type + ';base64,' + readFileSync(file).toString('base64');
// Link every screenshot back to the exact route from its capture.
const imageData = { paths: {} };
for (const key of ['pass', 'ledger', 'receiver', 'lens', 'theatre', 'walkthrough']) {
  imageData[key] = uri(join(out, 'assets', key + '.webp'), 'image/webp');
}
for (const variant of ['ink', 'paper']) {
  imageData[variant] = uri(join(out, 'identity/logo/signature-' + variant + '.svg'), 'image/svg+xml');
}
for (const { file, path, sha256 } of JSON.parse(read('screen/captures.json'))) {
  const key = file.slice(0, -4),
    name = key.replace(/-mobile$/, '');
  assert.match(path, /^\/[a-z0-9][A-Za-z0-9/?=-]*$/);
  assert.equal(
    createHash('sha256')
      .update(readFileSync('screen/' + file))
      .digest('hex'),
    sha256,
    file,
  );
  if (imageData.paths[name]) assert.equal(imageData.paths[name], path);
  imageData.paths[name] = path;
  imageData[key] = uri('screen/' + file, 'image/png');
}
imageData.handout = uri(join(out, 'Before-the-list.pdf'), 'application/pdf');
const film = join(out, 'film', 'CaseBaton-web.mp4');
if (existsSync(film) && !process.env.OMIT_FILM) {
  imageData.video = uri(film, 'video/mp4');
  imageData.track = uri(join(out, 'film', 'CaseBaton.vtt'), 'text/vtt');
  imageData.poster = uri(join(out, 'film', 'Poster.jpg'), 'image/jpeg');
}
const { outputFiles, metafile } = await build({
  entryPoints: ['app/main.jsx'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  jsxFactory: 'h',
  jsxFragment: 'Fragment',
  minify: true,
  legalComments: 'inline',
  write: false,
  metafile: true,
});
const js = outputFiles[0].text;
const css = readdirSync('app')
  .filter((f) => f.endsWith('.css'))
  .sort()
  .map((f) => read('app/' + f))
  .join('\n')
  .replaceAll('local-inter', uri(join(out, 'assets', 'inter.woff2'), 'font/woff2'))
  .replaceAll('local-newsreader-roman', uri(join(out, 'assets', 'newsreader.woff2'), 'font/woff2'))
  .replaceAll('local-newsreader-italic', uri(join(out, 'assets', 'newsreader-italic.woff2'), 'font/woff2'))
  .replaceAll('local-staff', uri(join(out, 'assets', 'staff.webp'), 'image/webp'));
const modules = [
  ...new Set(
    Object.keys(metafile.inputs)
      .filter((f) => f.startsWith('node_modules/'))
      .map((f) =>
        f
          .split('/')
          .slice(1, f.split('/')[1].startsWith('@') ? 3 : 2)
          .join('/'),
      ),
  ),
].sort();
const notices = modules.map((n) => {
  const file = 'node_modules/' + n,
    pkg = JSON.parse(read(file + '/package.json'));
  const license =
    ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((f) => file + '/' + f).find(existsSync) ||
    'licenses/' + n + '.txt';
  return n + ' ' + pkg.version + '\n' + read(license);
});
notices.push('Inter variable\n' + read(join(out, 'assets/inter-OFL.txt')));
notices.push('Newsreader variable\n' + read(join(out, 'assets/newsreader-OFL.txt')));
const combined = notices.join('\n\n-----------------------------------------\n\n');
writeFileSync(join(out, 'Notices.txt'), combined);
const esc = (s) => s.replace(/<\/script/gi, '<\\/script');
const symbol = uri(join(out, 'assets', 'casebaton.svg'), 'image/svg+xml');
const html = `<!doctype html>
<html lang="en-ZA"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>CaseBaton — Theatre coordination</title>
<link rel="icon" type="image/svg+xml" href="${symbol}"><meta name="theme-color" content="#faf9f4">
<style>${css}</style></head><body><div id="app"></div>
<noscript>This offline example uses JavaScript. All records are fictional.</noscript>
<script id="notices" type="text/plain">${esc(combined)}</script>
<script>const MEDIA=${esc(JSON.stringify(imageData))};${esc(js)}</script>
</body></html>`;
writeFileSync(join(out, 'CaseBaton.html'), html);
console.log(
  'Prototype',
  Math.round(js.length / 1024) + ' KB JS,',
  Math.round(Buffer.byteLength(html) / 1024) + ' KB with embedded assets.',
  modules.join(', '),
);

const review = read('review-shell.html')
  .replaceAll('tab-icon', symbol)
  .replace('viewer-logo', imageData.ink)
  .replace('review-symbol', uri(join(out, 'identity/logo/symbol-ink.svg'), 'image/svg+xml'))
  .replace('BOARD_CATALOGUE', JSON.stringify(JSON.parse(read('studies/catalogue.json'))))
  .replace('REVIEW_PAGES', JSON.stringify(JSON.parse(read('app/pages.json'))))
  .replace('local-inter', uri(join(out, 'assets', 'inter.woff2'), 'font/woff2'));
writeFileSync(join(out, 'Design.html'), review);
