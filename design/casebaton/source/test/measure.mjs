// Attribute minified bytes by input. Measure gzip on the whole script to account for shared compression.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { build } from 'esbuild';
const root = resolve(process.env.DESIGN || '..');
const html = fs.readFileSync(resolve(root, 'CaseBaton.html'), 'utf8');
const size = (text) => ({ bytes: Buffer.byteLength(text), gzip: gzipSync(text).length });
const { metafile, outputFiles } = await build({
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
const code = outputFiles[0].text;
assert(
  html.includes(code.replace(/<\/script/gi, '<\\/script')),
  'Rebuild CaseBaton.html with node build.mjs',
);
const { inputs } = Object.values(metafile.outputs)[0];
const byInput = {};
for (const [key, { bytesInOutput }] of Object.entries(inputs)) {
  const path = key.split('/');
  const label = path[0] === 'node_modules' ? path[1] : 'CaseBaton';
  byInput[label] = (byInput[label] || 0) + bytesInOutput;
}
const media = html.slice(
  html.indexOf('const MEDIA=') + 'const MEDIA='.length,
  html.lastIndexOf(code.slice(0, 70)) - 1,
);
const files = JSON.parse(media);
const check = {
  offlineDocument: size(html),
  scriptWithoutEmbeddedMedia: size(code),
  minifiedBytesByInputGroup: byInput,
  embeddedDataBytes: Buffer.byteLength(media),
  decodedMovieBytes: Buffer.from(files.video.split(',')[1], 'base64').byteLength,
  captures: Object.values(files).filter((v) => typeof v === 'string' && v.startsWith('data:image/png'))
    .length,
};
assert.equal(check.captures, 24);
fs.mkdirSync(resolve(root, 'review/checks'), { recursive: true });
fs.writeFileSync(resolve(root, 'review/checks/bundle.json'), JSON.stringify(check, null, 2) + '\n');
console.log(check);
