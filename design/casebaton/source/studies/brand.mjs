import { duration, markAt, paths } from '../identity/mark.mjs';
import fs from 'node:fs';
import { resolve } from 'node:path';
import { studies } from './letters.mjs';
const D = resolve(process.env.DESIGN || '..'),
  path = D + '/identity/';
const mark = studies[6];
const c = '#09362e',
  w = '#faf9f4',
  o = '#ff5b28';
fs.mkdirSync(path + 'logo', { recursive: true });
const favicon = mark.icon.replace(
  '><g',
  '><style>@media(prefers-color-scheme:dark){path{stroke:#faf9f4}}</style><g',
);
fs.writeFileSync(D + '/assets/casebaton.svg', favicon);
fs.writeFileSync(path + 'logo/favicon.svg', favicon);
for (const [k, svg] of Object.entries({ symbol: mark.icon, signature: mark.lock })) {
  for (const [n, col, accent] of [
    ['ink', c, o],
    ['paper', w, o],
    ['black', '#000', '#000'],
    ['white', '#fff', '#fff'],
  ]) {
    const final = svg
      .replaceAll(c, col)
      .replaceAll(o, accent)
      .replace('><g', ' role="img" aria-label="CaseBaton"><title>CaseBaton</title><g');
    fs.writeFileSync(path + 'logo/' + k + '-' + n + '.svg', final);
  }
}
fs.writeFileSync(
  path + 'logo/wordmark.svg',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 236 37" role="img" aria-label="CaseBaton"><title>CaseBaton</title>' +
    mark.word +
    '</svg>',
);

// Optional standalone motion artwork. Sample the same pose function used by the film.

const toKeyframes = (part) => {
  const samples = Array.from({ length: 25 }, (_, i) => {
    const frame = markAt((i / 24) * duration)[part];
    return (
      ((100 * i) / 24).toFixed(3) +
      '%{opacity:' +
      Number(frame.opacity.toFixed(4)) +
      ';transform:translateX(' +
      Number(frame.x.toFixed(4)) +
      'px)}'
    );
  });
  return (
    '@keyframes ' +
    part +
    '{' +
    samples.join('') +
    '}.' +
    part +
    '{animation:' +
    part +
    ' ' +
    duration +
    's linear both}'
  );
};
const moving =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108" role="img" aria-label="CaseBaton"><title>CaseBaton</title><style>@media(prefers-reduced-motion:no-preference){' +
  ['sender', 'receiver', 'baton'].map(toKeyframes).join('') +
  '}</style><g transform="rotate(-30 50 50)" stroke-width="20" stroke-linecap="round" fill="none">' +
  Object.entries(paths)
    .map(([part, p]) => '<path class="' + part + '" d="' + p + '" stroke="' + c + '"/>')
    .join('') +
  '<rect class="baton" x="29" y="40" width="42" height="20" rx="10" fill="' +
  o +
  '"/></g></svg>';
fs.writeFileSync(path + 'logo/symbol-motion.svg', moving);
for (const [color, background, foreground] of [
  ['ink', c, w],
  ['paper', w, c],
]) {
  const avatar =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" role="img" aria-label="CaseBaton"><title>CaseBaton</title><rect width="160" height="160" fill="' +
    background +
    '"/><g transform="translate(30 30)">' +
    mark.inner.replaceAll(c, foreground) +
    '</g></svg>';
  fs.writeFileSync(path + 'logo/avatar-' + color + '.svg', avatar);
}
