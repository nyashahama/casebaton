import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const out = resolve(process.env.DESIGN || '..');
const data = (file, type) => 'data:' + type + ';base64,' + readFileSync(join(out, file)).toString('base64');
const read = (path) => readFileSync('identity/' + path, 'utf8');
const artwork = (name) => data('assets/' + name + '.webp', 'image/webp');
const svg = (name) => data('identity/logo/' + name + '.svg', 'image/svg+xml');
const logos = {};
for (const shape of ['signature', 'symbol'])
  for (const tone of ['ink', 'paper', 'black', 'white']) {
    const key = shape + '-' + tone;
    logos[key] = {
      svg: svg(key),
      png: data('identity/png/' + key + '-' + (shape === 'symbol' ? '512' : '1600') + '.png', 'image/png'),
    };
  }
const plates = {
  pass: ['The handoff', 'Two hands pass an orange baton.', 'An offer passes to the hospital booker.'],
  ledger: [
    'The record',
    'A hand marks a ledger with an orange pencil.',
    'The official booking stays with the hospital.',
  ],
  receiver: [
    'The call',
    'A green telephone receiver with an orange coiled cord.',
    'A missing reply puts the call on hold.',
  ],
  lens: [
    'The register',
    'A lens magnifies two ticks on the register.',
    'The team counts operations from the register.',
  ],
  theatre: [
    'The theatre',
    'An orange-rimmed theatre lamp over a table in an empty room.',
    'Before the first case of the day.',
  ],
};
const palette = JSON.parse(read('palette.json'));
const luminance = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((pair) => parseInt(pair, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
function ratio(hex, against) {
  const values = [luminance(hex), luminance(against)].sort((a, b) => b - a);
  return ((values[0] + 0.05) / (values[1] + 0.05)).toFixed(2);
}
const content = { logos, plates: {}, palette };
let plateNav = '',
  prints = '',
  swatches = '',
  ratios = '';
for (const [key, [name, alt, caption]] of Object.entries(plates)) {
  content.plates[key] = { name, alt, caption, data: artwork(key) };
  plateNav +=
    '<button type="button" data-plate="' +
    key +
    '"><i class="baton"></i>' +
    name +
    '<span aria-hidden="true">→</span></button>';
  prints +=
    '<figure><img src="' +
    artwork(key) +
    '" alt="' +
    alt +
    '"><figcaption>' +
    name +
    '</figcaption></figure>';
}
for (const [key, row] of Object.entries(palette)) {
  const { name, hex } = row;
  row.ink = ratio(hex, palette.ink.hex);
  row.paper = ratio(hex, palette.paper.hex);
  swatches +=
    '<button type="button" data-pigment="' +
    key +
    '"><span class="block" style="background:' +
    hex +
    '"></span><strong>' +
    name +
    '</strong><span>' +
    hex +
    '</span></button>';
  ratios +=
    '<div><span>Ink &nbsp; ' + row.ink + ' : 1</span><span>Paper &nbsp; ' + row.paper + ' : 1</span></div>';
}
const { outputFiles } = await build({
  entryPoints: ['identity/read.mjs'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  write: false,
});
const style = read('book.css')
  .replaceAll('local-staff', artwork('staff'))
  .replace(/local-font-([a-z-]+)/g, (_, name) => data('assets/' + name + '.woff2', 'font/woff2'));
const parts = {
  styles: style,
  favicon: svg('favicon'),
  icon: svg('symbol-ink'),
  signature: svg('signature-paper'),
  primary: svg('signature-ink'),
  mono: svg('signature-black'),
  pass: artwork('pass'),
  receiver: artwork('receiver'),
  mock: artwork('walkthrough'),
  plates: plateNav,
  prints,
  swatches,
  ratios,
  logic: outputFiles[0].text.replace(/<\/script/gi, '<\\/script'),
  media: JSON.stringify(content).replaceAll('<', '\\u003c'),
};
const book = read('book.html').replace(/\[\[([a-z]+)\]\]/g, (_, name) => {
  assert.ok(Object.hasOwn(parts, name), name);
  return parts[name];
});
writeFileSync(join(out, 'Identity.html'), book);
console.log(
  'Book',
  Math.round(Buffer.byteLength(book) / 1024) + ' KB with offline artwork and logo downloads.',
);
