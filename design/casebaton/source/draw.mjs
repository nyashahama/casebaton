import fs from 'node:fs';
import * as ico from 'lucide';
const root = process.env.DESIGN;
const url = (file, format = 'image/jpeg') =>
  'data:' + format + ';base64,' + fs.readFileSync(file).toString('base64');
const font = url(root + '/assets/inter.woff2', 'font/woff2');
const faces = url('staff.jpg');
const colors = {
  text: '#0b172a',
  accent: '#114efb',
  muted: '#58667a',
  faint: '#778397',
  line: '#e5e9ef',
  mint: '#0c856a',
  sky: '#32b9ea',
  ocean: '#064cd7',
};
export const { text, accent, muted, faint, line, mint, sky, ocean } = colors;
export const card = (x, y, w, h, r = 10, c = 'white', s = 'none', ext = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" stroke="${s}" ${ext}/>`;
export const circle = (x, y, r, c, s = 'none', ext = '') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${s}" ${ext}/>`;
export const rule = (x, y, x2, y2, c = line, w = 1, ext = '') =>
  `<path d="M${x} ${y} L${x2} ${y2}" stroke-width="${w}" stroke="${c}" ${ext}/>`;
export const escape = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
export const label = (
  x,
  y,
  v,
  size = 14,
  weight = 500,
  fill = text,
  spacing = -0.35,
  anchor = 'start',
  more = '',
) =>
  `<text x="${x}" y="${y}" font-family="Inter Variable,Inter,sans-serif" text-anchor="${anchor}" letter-spacing="${spacing}" font-size="${size}" font-weight="${weight}" fill="${fill}" ${more}>${escape(v)}</text>`;
export const middle = (x, y, v, s, w, c, sp) => label(x, y, v, s, w, c, sp, 'middle');
export const group = (name, body, x = 0, y = 0, z = 1, attrs = '') =>
  `<g inkscape:label="${name}" transform="translate(${x} ${y}) scale(${z})" ${attrs}>${body}</g>`;
export const layer = (name, body) => `<g inkscape:label="${name}" inkscape:groupmode="layer">${body}</g>`;
export const icon = (name, x, y, w = 16, c = text, sw = 1.85) => {
  if (!ico[name]) throw new Error('Missing ' + name);
  return group(
    name,
    ico[name]
      .map(
        ([tag, pr]) =>
          `<${tag} ${Object.entries(pr)
            .map(([k, v]) => k + '="' + v + '"')
            .join(' ')}/>`,
      )
      .join(''),
    x,
    y,
    w / 24,
    `fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"`,
  );
};
const gradient = (id, pairs, x = 0, y = 0, ex = 0, ey = 1) =>
  `<linearGradient id="${id}" x1="${x}" y1="${y}" x2="${ex}" y2="${ey}">${pairs.map(([offset, c, opacity = 1]) => `<stop offset="${offset}" stop-color="${c}" stop-opacity="${opacity}"/>`).join('')}</linearGradient>`;
let defs = '',
  seq = 0;
export const avatar = (n, x, y, d = 30, edge = 1) => {
  const a = ++seq;
  defs += `<clipPath id="face${a}"><circle cx="${x + d / 2}" cy="${y + d / 2}" r="${d / 2}"/></clipPath>`;
  return (
    `<g clip-path="url(#face${a})"><use xlink:href="#staff" transform="translate(${x - ((n % 3) + 0.025) * d * 1.05} ${y - (Math.floor(n / 3) + 0.025) * d * 1.05}) scale(${d * 1.05})"/></g>` +
    circle(x + d / 2, y + d / 2, d / 2, 'none', 'white', `stroke-width="${edge}"`)
  );
};
export const stack = (ids, x, y, d = 30) =>
  ids.map((n, i) => avatar(n, x + i * d * 0.72, y, d, 1.8)).join('');
export const mark = (x = 0, y = 0, d = 32) =>
  group(
    'CaseBaton • interlocking list tabs',
    '<path fill="url(#rear)" d="M4.1 12.3A11.2 11.2 0 0 1 15.1 2h15a3 3 0 0 1 2.9 3.7l-1.4 5.5H18.4c-2.7 0-4.6 1.2-5.4 4.4L10.1 27.4H2.9A2.8 2.8 0 0 1 .2 24Z"/><path fill="url(#ribbon)" d="M7 19.9a10.3 10.3 0 0 1 10.2-8.6H33.3a2.6 2.6 0 0 1 2.5 3.4l-3.3 13.1A9.9 9.9 0 0 1 22.7 35H7.6a3 3 0 0 1-2.9-3.8l1.3-5.3h13.1c2.9 0 5-1.8 5.5-4.5l.4-1.5Z"/>',
    x,
    y,
    d / 36,
  );
export const brand = (x, y, w = 1, ink = text) =>
  group('CaseBaton', mark(0, 0, 32) + label(40, 24, 'CaseBaton', 24, 650, ink, -1.36), x, y, w);
const makeShadow = (name, dx, dy, blur, color, amount) =>
  `<filter id="${name}" x="-.4" y="-.65" width="1.8" height="2.3" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${blur}" result="blur"/><feOffset in="blur" dx="${dx}" dy="${dy}" result="offset"/><feFlood flood-color="${color}" flood-opacity="${amount}"/><feComposite in2="offset" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
export const depth = (kind) => 'filter="url(#' + kind + ')"';
const fx =
  gradient(
    'ribbon',
    [
      [0, '#447eff'],
      [0.52, '#154ffe'],
      [1, '#0737c0'],
    ],
    0.2,
    0,
    0.95,
    1,
  ) +
  gradient(
    'rear',
    [
      [0, '#0269E0'],
      [0.32, '#159EFC'],
      [0.88, '#53E2D2'],
    ],
    0,
    1,
    0.95,
    0,
  ) +
  gradient('primary', [
    [0, '#4a87ff'],
    [0.2, '#256aff'],
    [1, '#0b46dd'],
  ]) +
  gradient('frost', [
    [0, '#ffffff', 0.94],
    [0.6, '#f5faff', 0.61],
    [1, '#fbfeff', 0.82],
  ]) +
  gradient(
    'word',
    [
      [0, '#0662d7'],
      [0.42, '#0d64f8'],
      [1, '#2b65f1'],
    ],
    0,
    0,
    1,
    1,
  ) +
  gradient('shade', [
    [0, 'white', 0],
    [1, 'white', 1],
  ]) +
  gradient(
    'pale',
    [
      [0, '#eef7ff'],
      [0.55, '#ffffff'],
      [1, '#eef5ff'],
    ],
    0,
    0,
    1,
    1,
  ) +
  makeShadow('lift', 0, 12, 21, '#2c56a3', 0.17) +
  makeShadow('soft', 0, 5, 8, '#1a366f', 0.11) +
  makeShadow('float', 0, 12, 12, '#163767', 0.16) +
  makeShadow('action', 0, 4, 5, '#0045c7', 0.19) +
  makeShadow('tiny', 0, 2, 2, '#172e59', 0.1) +
  '<pattern id="stripe" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><line x1="0" y1="0" x2="0" y2="9" stroke="#1869e7" stroke-opacity=".1" stroke-width="2.2"/></pattern>';
export const haze = (cx, cy, rx, ry, c, op = 1, angle = 0) => {
  const id = 'grad' + ++seq;
  defs += `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity="${op}"/><stop offset=".42" stop-color="${c}" stop-opacity="${op * 0.59}"/><stop offset=".78" stop-color="${c}" stop-opacity="${op * 0.11}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${angle} ${cx} ${cy})" fill="url(#${id})"/>`;
};
export const light = (x = 0, y = 0) =>
  group(
    'Light',
    haze(-60, 745, 706, 482, '#9feaf6', 0.87, 37) +
      haze(179, 867, 570, 460, '#1b7ffc', 0.72, 25) +
      haze(685, 1045, 1010, 352, '#a5dee9', 0.73, 5) +
      haze(1460, 718, 712, 499, '#5680fd', 0.84, -18) +
      haze(1350, 527, 509, 325, '#88e3ff', 0.59, -37) +
      haze(1427, -8, 484, 287, '#e1f4ff', 0.52),
    x,
    y,
  );
export function save(name, body, w = 1440, h = 980) {
  const content = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><title>CaseBaton · ${name}</title>
<defs><style>@font-face{font-family:'Inter Variable';font-weight:100 900;src:url(${font})}</style><image id="staff" width="3" height="3" xlink:href="${faces}"/>${fx}${defs}</defs>
${layer('Canvas', card(0, 0, w, h, 0))}${body}</svg>`;
  fs.writeFileSync(root + '/design/' + name + '.svg', content);
  defs = '';
  seq = 0;
}
