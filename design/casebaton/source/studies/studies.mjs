import fs from 'node:fs';
import { resolve } from 'node:path';
import { studies as marks } from './letters.mjs';
import data from '../app/example.mjs';
const D = resolve(process.env.DESIGN || '..'),
  A = D + '/assets/',
  out = D + '/identity/drawings/';
fs.mkdirSync(out, { recursive: true });
const font = (n, data, styles) =>
  `@font-face{font-family:"${n}";src:url("data:font/woff2;base64,${data}");font-weight:100 900;${styles}}`;
const b64 = (fn) => fs.readFileSync(fn).toString('base64');
const fonts =
  font('Inter', b64(A + 'inter.woff2'), '') +
  font('Newsreader', b64(A + 'newsreader.woff2'), '') +
  font('Newsreader', b64(A + 'newsreader-italic.woff2'), 'font-style:italic;');

let ink, signal, paper, slate, line, secondary, accentBg, back, shape, index;
const set = (colors, i) => {
  [ink, signal, paper, slate, line, secondary, accentBg, back, shape] = colors;
  index = i;
};
const sections = [],
  start = () => {
    sections.length = 0;
  },
  add = (t) => sections.push(t);
const head = (w, h, title) =>
  `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><title>${title}</title><defs><style>${fonts}</style><filter id="shade" x="-25%" y="-30%" width="150%" height="180%"><feDropShadow dx="0" dy="12" stdDeviation="19" flood-color="${ink}" flood-opacity=".09"/></filter><clipPath id="unit"><rect x="0" y="0" width="105" height="105" rx="52.5"/></clipPath></defs>`;
const layer = (name, parts) =>
  `<g inkscape:groupmode="layer" inkscape:label="${name}" id="${name.replace(/[^A-Za-z0-9]/g, '-')}">${parts}</g>`;
function save(name, w = 1440, h = 1158) {
  const drawing = sections.join('');
  const atlas = drawing.includes('#staffprint')
    ? '<defs><g id="staffprint">' + img(0, 0, 315, 315, faceSheet) + '</g></defs>'
    : '';
  fs.writeFileSync(out + name + '.svg', head(w, h, name) + atlas + drawing + '</svg>');
}
const text = (
  x,
  y,
  txt,
  size = 15,
  weight = 500,
  col = ink,
  space = -0.35,
  anchor = 'start',
  family = 'Inter',
  more = '',
) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" style="font-family:'${family}',sans-serif;font-weight:${weight};font-size:${size}px;letter-spacing:${space}px;${more}" fill="${col}">${txt}</text>`;
const rect = (x, y, w, h, c, r = 0, stroke = 'none', extra = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" stroke="${stroke}" ${extra}/>`;
const dot = (cx, cy, r, c, stroke = 'none') =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" stroke="${stroke}"/>`;
const path = (d, col, sw = 1, m = '') =>
  `<path d="${d}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" ${m}/>`;
const arrow = (x, y, c) => path(`M${x} ${y}h14m-6 -6 6 6 -6 6`, c, 1.65);
const wrap = (x, y, content, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${content}</g>`;
const get = (i, key) => marks[i][key].replaceAll('#09362e', ink).replaceAll('#ff5b28', signal);
const img = (x, y, w, h, data, type = 'webp') =>
  `<image x="${x}" y="${y}" width="${w}" height="${h}" xlink:href="data:image/${type};base64,${data}"/>`;
const wmark = (x, y, alt = false) => wrap(x, y, get(0, 'word').replaceAll(ink, alt ? paper : ink), 0.577);
const pa = (k) =>
  `<path d="M0 0l4 4 4 -4" transform="translate(${k} 40)" stroke="${ink}" stroke-width="1.5" fill="none"/>`;
function nav(mark = 6) {
  const button =
    rect(1090, 20, 206, 44, ink, shape) +
    text(1110, 47, 'Book a walkthrough', 15, 570, 'white') +
    arrow(1260, 42, 'white');
  add(
    layer(
      'Masthead',
      wrap(144, 24, get(mark, 'inner'), 0.36) +
        wmark(189, 32) +
        text(476, 47, 'Product') +
        pa(543) +
        text(592, 47, 'Teams') +
        pa(650) +
        text(696, 47, 'Hospital pilot') +
        text(834, 47, 'Resources') +
        pa(923) +
        button +
        path('M144 84H1296', line),
    ),
  );
}
const bttns = (x, y) =>
  rect(x, y, 179, 50, index === 1 ? ink : signal, shape) +
  text(x + 21, y + 31, 'Open the demo', 16, 560, index === 1 ? 'white' : ink) +
  arrow(x + 144, y + 25, index === 1 ? 'white' : ink) +
  dot(x + 219, y + 25, 10, 'none', ink) +
  `<path fill="${ink}" d="M${x + 217} ${y + 20.5}l6.6 4.5-6.6 4.5z"/>` +
  text(x + 239, y + 31, 'Watch the tour', 16, 550);
const faceSheet = b64(A + 'staff.webp');
function face(x, y, s, j) {
  return wrap(
    x,
    y,
    `<g clip-path="url(#unit)"><use x="${(j % 3) * -105}" y="${Math.floor(j / 3) * -105}" xlink:href="#staffprint"/></g>${dot(52.5, 52.5, 51, 'none', 'white')}`,
    s / 105,
  );
}
const themes = [
  ['#09362e', '#ff5b28', '#faf9f4', '#485e57', '#dce2db', '#146351', '#fff0df', '#e4ede5', 9],
  ['#2c1931', '#ff9c74', '#fff9f0', '#695467', '#e7dad3', '#6d3453', '#ffecdd', '#efdfd6', 1],
  ['#1b2841', '#cdf05d', '#f8f9f4', '#53617a', '#dce1eb', '#3e528e', '#ebf7c4', '#dde3fe', 22],
];

function grid(y = 545) {
  const t = (x, y, ...s) => text(x, y, ...s);
  const cmark = wrap(25, 18, get(index === 1 ? 6 : index === 2 ? 1 : 0, 'inner'), 0.31);
  add(
    layer(
      'Theatre frame',
      wrap(
        144,
        y,
        rect(-12, -12, 1176, 614, back, shape + 11) +
          rect(0, 0, 1152, 590, 'white', shape + 4, line, '') +
          path('M0 75H1152M732 75V514M0 514H1152', line) +
          cmark +
          t(70, 45, 'Theatre 2', 20, 620, ink, -0.7) +
          path('M185 28v20', line) +
          t(210, 44, '16 – 18 March 2026', 16, 500, slate) +
          [0, 1, 2].map((i) => face(865 + i * 24, 21, 32, i)).join('') +
          t(958, 43, 'Theatre team', 14, 510, slate) +
          path('M1064 26v22M1094 34a8 8 0 1 0 2 9M1086 34h8v-8M1112 44l12-12m0 6v-6h-6m-6 6v6h6', slate, 1.4),
      ),
    ),
  );
  let cal =
    rect(0, 0, 678, 384, 'white', 9, line) +
    path('M0 75H678M68 0V384M270 0V384M474 0V384M0 152H678M0 230H678M0 307H678', line);
  for (const [i, day] of ['Mon 16', 'Tue 17', 'Wed 18'].entries()) {
    const l = 84 + i * 203;
    cal +=
      t(l, 30, day, 16, 615) +
      face(l, 40, 24, i === 1 ? 4 : 3) +
      t(l + 32, 57, ['Dr L. Botha', 'Dr A. Naidoo', 'Dr L. Botha'][i], 14, 480, slate);
  }
  const times = ['08:00', '08:45', '09:30', '10:15'];
  times.forEach((name, i) => (cal += t(12, 98 + 77 * i, name, 13, 480, slate)));
  const dates = data.week.map((day) =>
    day.events.map((event) => (event.id === 'opening' ? 'Open slot' : event.id + ' · ' + event.initials)),
  );
  const status = [
    [0, 1, 2, 2],
    [2, 1, 1, 1],
    [2, 1, 2, 3],
  ];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      const q = status[i][j],
        x = 74 + 203 * i,
        y = 81 + j * 77;
      const [f, b] = [
        [accentBg, ink],
        ['#eff2f5', '#334966'],
        ['#fdf4e8', '#8a4818'],
        ['#e3f4ee', '#17664f'],
      ][q];
      cal += rect(x, y, 191, 65, f, 5, q === 0 ? signal : 'none', q === 0 ? 'stroke-dasharray="5 4"' : '');
      if (q === 0)
        cal += wrap(
          x + 13,
          y + 21,
          `<rect x="0" y="-3" width="18" height="6" rx="3" fill="${signal}" transform="rotate(-30)"/>`,
        );
      else cal += rect(x + 1, y + 4, 3.5, 57, [null, '#9aaec7', '#db9e4e', '#319a73'][q], 2);
      cal +=
        t(x + (q === 0 ? 40 : 14), y + 27, dates[i][j], 15, 600, b) +
        t(x + 14, y + 49, data.week[i].events[j].start + ' – ' + data.week[i].events[j].end, 13.5, 460, b);
      cal +=
        q === 0
          ? path(`M${x + 161} ${y + 27}l10 -10m-10 0h10v10`, ink, 1.5)
          : dot(x + 166, y + 21, 6, 'none', b) +
            path(
              q === 2
                ? `M${x + 166} ${y + 18}v4l3 1`
                : q === 3
                  ? `M${x + 163} ${y + 21}l2 2 4-4`
                  : `M${x + 163} ${y + 21}h6`,
              b,
              1.2,
            );
    }
  add(layer('Slot grid', wrap(171, y + 101, cal)));
  let choices =
    t(0, 21, 'Who can take this slot?', 22, 600, ink, -0.84) +
    t(0, 47, 'Mon 16 Mar, 08:00   ·   45 minutes', 15, 480, slate);
  ['N.D.', 'F.H.', 'E.F.', 'B.N.', 'I.W.'].forEach((name, i) => {
    const h = 69 + i * 54;
    if (!i) choices += rect(0, h, 357, 52, '#edf7f0', 7, '#a2d6c1');
    else choices += path('M4 ' + (h + 53) + 'H353', line);
    choices +=
      t(14, h + 31, ['CB-024', 'CB-035', 'CB-029', 'CB-032', 'CB-036'][i], 15, 615) +
      t(88, h + 31, name, 15, 490, slate) +
      t(
        321,
        h + 31,
        ['Ready to offer', 'Funding', 'Anaesthesia', 'Transport', 'Not opted in'][i],
        14,
        540,
        i === 0 ? '#006346' : i === 4 ? slate : '#974e19',
        -0.25,
        'end',
      ) +
      path('M334 ' + (h + 21) + 'l5 5-5 5', slate, 1.3);
  });
  choices +=
    rect(0, 354, 357, 46, ink, shape) +
    t(99, 382, 'Review offer for N.D.', 15, 570, 'white') +
    arrow(251, 378, 'white');
  add(layer('Reserve list', wrap(906, y + 92, choices)));
  add(
    layer(
      'Step rail',
      wrap(
        144,
        y + 514,
        dot(40, 39, 9, 'none', secondary) +
          `<path fill="${secondary}" d="M38 34l6 5-6 5z"/>` +
          t(59, 44, 'Play walkthrough', 15, 590, secondary) +
          ['Opening', 'Readiness', 'Offer', 'Hospital check', 'Callback']
            .map((name, i) => {
              let l = [327, 449, 586, 676, 847][i];
              return (
                (i
                  ? dot(l, 38, 3.2, line)
                  : wrap(
                      l - 8,
                      41,
                      `<rect x="0" y="-3" width="19" height="6" rx="3" fill="${signal}" transform="rotate(-30)"/>`,
                    )) + t(l + 16, 44, name, 14, 560, i ? slate : ink)
              );
            })
            .join('') +
          t(1083, 44, '01 / 05', 14, 500, slate),
      ),
    ),
  );
}
// The later plates import these same drawing primitives without rewriting
// the nine originals. Run this file directly to recreate the studies.
set(themes[0], 1);
const language = (title, minor, w = 1440, h = 960) => {
  start();
  add(layer('Ground', rect(0, 0, w, h, paper)));
  const num = text(1344, 74, 'CaseBaton    /    ' + minor, 15, 520, ink, -0.3, 'end');
  add(
    layer(
      'Running title',
      wrap(94, 47, get(6, 'inner'), 0.37) +
        text(148, 74, title, 18, 565, ink, -0.5) +
        num +
        path('M96 108H1344', line),
    ),
  );
};
const display = (x, y, label, size, italic = false, col = ink, align = 'start') =>
  text(
    x,
    y,
    label,
    size,
    italic ? 425 : 460,
    col,
    -0.032 * size,
    align,
    'Newsreader',
    'word-spacing:.023em;' + (italic ? 'font-style:italic;' : ''),
  );
const vignette = (name, x, y, w, h) =>
  img(x, y, w, h, b64(A + name + '.webp')).replace('<image', '<image style="mix-blend-mode:multiply"');
const tick = (x, y) => wrap(x, y, rect(-11, -4, 22, 8, signal, 4, 'none', 'transform="rotate(-30)"'));

if (import.meta.main) {
  const hands = b64(A + 'exchange.webp');
  set(themes[0], 1);
  start();
  add(layer('Ground', rect(0, 0, 1440, 1158, paper) + rect(0, 745, 1440, 413, back)));
  nav();
  add(
    layer(
      'The exchange',
      img(771, 102, 549, 366, hands).replace('<image', '<image style="mix-blend-mode:multiply"'),
    ),
  );
  add(
    layer(
      'Title',
      text(
        143,
        210,
        'A theatre slot opens.',
        71,
        470,
        ink,
        -2.55,
        'start',
        'Newsreader',
        'word-spacing:2px;',
      ) +
        text(
          143,
          281,
          'Who gets the call?',
          74,
          430,
          ink,
          -2.45,
          'start',
          'Newsreader',
          'font-style:italic;word-spacing:4px;',
        ),
    ),
  );
  add(
    layer(
      'Purpose',
      text(146, 333, 'CaseBaton helps cataract teams offer an earlier date,', 19, 415, slate, -0.43) +
        text(
          146,
          362,
          'check the hospital booking and follow up with both patients.',
          19,
          415,
          slate,
          -0.43,
        ) +
        bttns(146, 398),
    ),
  );
  grid(526);
  save('01-Exchange');
  set(themes[1], 2);
  start();
  add(layer('Ground', rect(0, 0, 1440, 1158, paper) + rect(0, 489, 1440, 669, back)));
  nav(1);
  add(
    layer(
      'Slot',
      rect(144, 119, 593, 316, ink, 2) +
        text(176, 159, 'THEATRE   /   02', 14, 650, paper, 1) +
        dot(565, 152, 5, signal) +
        text(581, 158, 'Monday, 16 March', 15, 500, paper) +
        [0, 1, 2, 3]
          .map((i) => {
            const n = [0, 8, 0, 0][i],
              x = 173 + i * 121 + (i > 1 ? 55 : 0);
            return (
              rect(x, 190, 116, 157, '#432939', 3) +
              text(x + 56, 322, n, 140, 560, signal, -5, 'middle') +
              rect(x, 266, 116, 3, ink)
            );
          })
          .join('') +
        dot(440, 235, 9, signal) +
        dot(440, 302, 9, signal) +
        text(174, 405, 'First opening', 17, 530, paper) +
        text(708, 405, '45 min  ·  Cataract', 17, 520, paper, -0.5, 'end'),
    ),
  );
  add(
    layer(
      'Type',
      text(798, 207, 'A cancellation on', 57, 630, ink, -3.2) +
        text(798, 268, 'Monday’s list.', 57, 630, ink, -3.2) +
        text(800, 318, 'Find out who can take an earlier date. Check the', 18, 450, slate) +
        text(800, 345, 'change with the hospital and call both patients.', 18, 450, slate) +
        bttns(800, 379),
    ),
  );
  grid(503);
  save('02-First-opening');
  set(themes[2], 3);
  start();
  add(layer('Ground', rect(0, 0, 1440, 1158, paper) + rect(0, 85, 1440, 582, '#e4e9fd')));
  nav(0);
  let iris = '';
  for (let j = 0; j < 92; j++) {
    const f = j / 92,
      angle = f * Math.PI * 2,
      outer = 201 + 32 * Math.sin(angle * 2) - 22 * Math.cos(angle * 3),
      inside = 66 + 10 * Math.sin(angle * 3),
      lean = angle - 0.69;
    const x = 1009 + Math.sin(angle) * outer * 1.28,
      y = 306 + Math.cos(angle) * outer;
    const xi = 1009 + Math.sin(lean) * inside * 1.28,
      yi = 306 + Math.cos(lean) * inside;
    const color = j <= 10 ? '#a7ce41' : j > 66 || (j > 25 && j < 53) ? '#3e55a7' : ink;
    iris += path(`M${xi} ${yi} L${x} ${y}`, color, 5.3);
  }
  add(
    layer(
      'Iris',
      iris + dot(1009, 306, 42, ink) + wrap(989, 286, get(0, 'inner').replaceAll(ink, paper), 0.4),
    ),
  );
  add(
    layer(
      'Priority',
      text(144, 188, 'Cataract surgery', 17, 570, slate) +
        text(141, 271, 'See who’s ready', 73, 570, ink, -4.4) +
        text(141, 345, 'for Monday.', 73, 570, ink, -4.4) +
        text(145, 389, 'An open theatre slot, a patient ready for an earlier date', 18, 460, ink) +
        text(145, 417, 'and a booking the hospital has checked at both ends.', 18, 460, ink) +
        bttns(145, 450),
    ),
  );
  grid(549);
  save('03-Iris');
  set(themes[0], 1);
  for (const keys of ['04-Delivery', '05-Transfer']) {
    start();
    add(layer('Paper', rect(0, 0, 1440, 1158, paper) + rect(0, 693, 1440, 465, back)));
    nav();
    const isA = keys.startsWith('04');
    const art = img(736, 125, 592, 296, b64(A + 'pass.webp')).replace(
      '<image',
      '<image style="mix-blend-mode:multiply"',
    );
    add(layer('Changing hands', `<g transform="rotate(${isA ? -12 : -5} 1032 275)">${art}</g>`));
    add(
      layer(
        'Theatre time',
        text(
          142,
          198,
          'A theatre slot opens.',
          68,
          450,
          ink,
          -2.1,
          'start',
          'Newsreader',
          'word-spacing:1.15px;',
        ) +
          text(
            142,
            269,
            'Who gets the call?',
            72,
            425,
            ink,
            -2.35,
            'start',
            'Newsreader',
            'font-style:italic;word-spacing:3px;',
          ),
      ),
    );
    add(
      layer(
        'Introduction',
        text(146, 321, 'CaseBaton helps cataract teams offer an earlier date,', 18.5, 425, slate, -0.33) +
          text(
            146,
            350,
            'check the hospital booking and follow up with both patients.',
            18.5,
            425,
            slate,
            -0.33,
          ) +
          bttns(146, 382),
      ),
    );
    if (!isA) {
      const mark = dot(0, 0, 3.2, signal);
      add(
        layer(
          'Two dates',
          wrap(
            875,
            300,
            path('M0 0V-95 H-71', slate, 1, 'stroke-dasharray="1 3"') +
              mark +
              text(-72, -135, 'Wed 18', 14, 550) +
              text(-72, -110, '10:30', 22, 500),
          ) +
            wrap(
              1156,
              258,
              path('M0 0V100 H112', slate, 1, 'stroke-dasharray="1 3"') +
                mark +
                text(52, 62, 'Mon 16', 14, 550) +
                text(52, 89, '08:00', 23, 500),
            ),
        ),
      );
    }
    grid(499);
    save(keys);
  }
  language('A working mark', '01');
  add(
    layer(
      'Exchange',
      wrap(199, 226, get(6, 'inner'), 2.4) +
        rect(640, 178, 704, 338, ink, 9) +
        wrap(722, 313, get(6, 'inner').replaceAll(ink, paper), 0.99) +
        wrap(844, 321, get(0, 'word').replaceAll(ink, paper), 1.81),
    ),
  );
  add(
    layer(
      'Applications',
      path('M96 582H1344', line) +
        display(96, 691, 'One case changes hands.', 61) +
        text(100, 751, 'The clerk makes the offer. The hospital booker checks both dates.', 21, 430, slate) +
        text(100, 784, 'The clerk can then confirm the change. The orange baton marks', 21, 430, slate) +
        text(100, 817, 'the person who has the next task.', 21, 430, slate) +
        [0.72, 0.44, 0.28, 0.16]
          .map(
            (s, i) =>
              wrap(935 + 116 * i, 725 - 50 * s, get(6, 'inner'), s) +
              text(935 + 116 * i + 50 * s, 819, Math.round(100 * s) + ' px', 15, 470, slate, -0.16, 'middle'),
          )
          .join(''),
    ),
  );
  save('06-The-mark', 1440, 936);
  language('Appointment book', '02');
  add(
    layer(
      'Choice',
      text(101, 258, '45-minute session', 17, 540, ink) +
        display(99, 351, 'Book a', 77) +
        display(98, 429, 'walkthrough.', 80, true) +
        text(102, 487, 'Choose what you want to see. We’ll use a fictional', 19, 430, slate) +
        text(102, 517, 'theatre list and work through it together.', 19, 430, slate) +
        ['Theatre workflow', 'Hospital pilot', 'Access and privacy']
          .map(
            (s, j) =>
              path('M100 ' + (572 + j * 62) + 'H561', line) +
              text(104, 612 + j * 62, s, 18, j === 1 ? 620 : 470, j === 1 ? ink : slate) +
              (j === 1 ? tick(536, 605 + j * 62) : ''),
          )
          .join('') +
        path('M100 758H561', line),
    ),
  );
  let a =
    rect(0, 0, 601, 561, '#fff', 12, line) +
    wrap(34, 30, get(6, 'inner'), 0.35) +
    text(83, 58, 'Hospital pilot', 23, 605) +
    text(558, 57, '45 min', 15, 530, slate, -0.28, 'end') +
    path('M36 90H564', line);
  a +=
    face(39, 114, 37, 1) +
    face(69, 114, 37, 3) +
    face(99, 114, 37, 7) +
    text(157, 138, 'List owner, clinical sponsor and finance lead', 16, 450, slate);
  a += ['Choose one cataract list', 'Rehearse a change and a hold', 'Agree what to measure']
    .map(
      (s, j) =>
        text(41, 219 + j * 73, [10, 20, 15][j] + ' min', 16, 520, slate) +
        text(140, 219 + j * 73, s, 18, 560) +
        path('M37 ' + (180 + j * 73) + 'H566', line),
    )
    .join('');
  a +=
    path('M36 405H565', slate, 1, 'stroke-dasharray="2 5"') +
    rect(37, 451, 218, 53, ink, 7) +
    text(58, 484, 'Open enquiry form', 16, 550, 'white') +
    arrow(217, 478, 'white') +
    text(559, 484, 'Download agenda', 16, 550, ink, -0.3, 'end');
  add(
    layer(
      'Schedule',
      rect(703, 199, 601, 561, back, 14, line, 'transform="rotate(3.5 960 449)"') +
        wrap(679, 188, a) +
        text(
          973,
          805,
          'The form opens on casebaton.com. Leave patient details out.',
          15,
          440,
          slate,
          -0.18,
          'middle',
        ),
    ),
  );
  save('07-Agenda', 1440, 920);
  language('Field notes', '03', 1440, 990);
  add(
    layer(
      'Masthead',
      display(97, 238, 'Field notes', 90) +
        text(1342, 217, 'Three decisions after a cancellation.', 20, 410, slate, -0.2, 'end') +
        path('M96 292H1344', line),
    ),
  );
  for (let j = 0; j < 3; j++) {
    const x = 96 + j * 430;
    const title = [
      ['Who owns the', 'hospital booking?'],
      ['When the reply', 'never comes back'],
      ['Did the new date add', 'an operation?'],
    ][j];
    add(
      layer(
        'Plate 0' + (j + 1),
        vignette(['ledger', 'receiver', 'lens'][j], x + 21, 382, 335, 224) +
          text(x, 342, '0' + (j + 1), 16, 550, slate) +
          path('M' + x + ' 664h378', line) +
          text(x, 707, ['Booking changes', 'A missing reply', 'Theatre activity'][j], 15, 540, secondary) +
          display(x, 780, title[0], 40) +
          display(x, 824, title[1], 40) +
          text(x, 900, 'Read note', 16, 560, ink) +
          arrow(x + 94, 894, ink),
      ),
    );
  }
  save('08-Field-notes', 1440, 990);
  language('Closing scene', '04', 1440, 902);
  add(layer('Theatre 2', vignette('theatre', 662, 178, 686, 448)));
  add(
    layer(
      'Invitation',
      display(94, 319, 'Bring your', 70) +
        display(94, 394, 'theatre team.', 72, true) +
        text(99, 455, 'Walk through Monday’s cancellation together.', 20, 420, slate) +
        text(99, 488, 'See who checks the dates and makes each call.', 20, 420, slate) +
        rect(99, 533, 226, 52, ink, 9) +
        text(120, 564, 'Book a walkthrough', 16, 560, paper) +
        arrow(285, 559, paper) +
        text(355, 565, 'Open the demo', 16, 565, ink) +
        arrow(489, 560, ink),
    ),
  );
  add(
    layer(
      'Sign-off',
      rect(0, 692, 1440, 210, ink) +
        wrap(92, 778, get(6, 'inner').replaceAll(ink, paper), 0.39) +
        wmark(144, 786, true) +
        text(1345, 800, 'Elective theatre coordination   /   South Africa', 17, 510, paper, -0.2, 'end'),
    ),
  );
  save('09-Before-the-list', 1440, 902);
}
export {
  start,
  wrap,
  add,
  path,
  rect,
  dot,
  get,
  display,
  text,
  layer,
  vignette,
  save,
  ink,
  signal,
  paper,
  slate,
  line,
  back,
  language,
  tick,
  img,
  b64,
};
