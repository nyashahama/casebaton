import { readFileSync } from 'node:fs';
import {
  save,
  group as g,
  layer,
  card as r,
  rule,
  circle as o,
  label as t,
  middle as mid,
  haze,
  icon as i,
  brand,
  stack,
  avatar,
  text as ink,
  muted,
  line,
  accent as blue,
  depth,
  mint,
} from './draw.mjs';
const green = '#06775b',
  amber = '#8b4c14',
  dim = '#4d617d',
  w = 1356,
  h = 971;
const box = (x, y, w, h, rad = 20) => r(x, y, w, h, rad, 'white', '#d7e1f3', depth('soft'));
const wrap = (w, h) =>
  r(-10, -10, w + 20, h + 20, 30, 'url(#frost)', 'white', depth('lift')) + box(0, 0, w, h);
const tag = (s, i, choice) =>
  g(
    'Day ' + s,
    (choice ? r(0, 0, 89, 32, 16, 'white', line, depth('tiny')) : '') +
      mid(44, 21, s, 13.4, 540, choice ? blue : dim, -0.28),
    5 + i * 92,
    5,
  );
const sequence = (arm) =>
  g(
    'Sequence',
    i('CirclePlay', 18, 13, 19, blue) +
      t(44, 28, 'Play walkthrough', 13.6, 555, blue, -0.4) +
      ['Opening', 'Readiness', 'Offer', 'Hospital check', 'Callback']
        .map((s, j) =>
          g(
            'Chapter ' + j,
            o(0, 23, 3, j === 0 ? blue : '#bccde1') + t(10, 27, s, 12.55, 520, j === 0 ? blue : dim),
            [189, 279, 374, 446, 568][j],
            0,
          ),
        )
        .join(''),
    0,
    arm,
  );
const data = [
  ['Open slot', '08:00 – 08:45', 'CirclePlus', '#eff5ff', blue],
  ['CB-015 · Z.M.', '08:45 – 09:30', 'CalendarCheck2', '#edf4ff', '#224c8a'],
  ['CB-031 · L.K.', '09:30 – 10:15', 'Clock3', '#fff6e8', amber],
  ['CB-019 · P.S.', '10:15 – 11:00', 'Clock3', '#fff6e8', amber],
];
const day = g(
  'Selected day',
  r(0, 0, 283, 42, 22, '#eff3f9', line) +
    ['Mon 16', 'Tue 17', 'Wed 18'].map((s, j) => tag(s, j, j === 0)).join('') +
    avatar(3, 3, 54, 25) +
    t(36, 72, 'Dr L. Botha', 13.4, 530, ink) +
    t(282, 72, 'Morning list', 12.7, 455, dim, -0.18, 'end') +
    data
      .map(([label, time, icon, bg, color], j) =>
        g(
          label,
          r(0, 0, 283, 57, 10, bg, j === 0 ? blue : 'none', j === 0 ? 'stroke-dasharray="6 4"' : '') +
            (j === 0
              ? r(0, 0, 283, 57, 10, 'url(#stripe)')
              : r(0, 6, 3, 45, 1.5, j === 1 ? '#85b2fc' : '#eeba5b')) +
            i(icon, 13, 20, 17, color) +
            t(39, 34, label, 14, 585, color, -0.4) +
            t(268, 34, time, 12.9, 495, color, -0.26, 'end'),
          0,
          93 + j * 65,
        ),
      )
      .join(''),
  19,
  83,
);
const people = [
  ['CB-024', 'N.D.', 'Ready to offer'],
  ['CB-035', 'F.H.', 'Funding'],
  ['CB-029', 'E.F.', 'Anaesthesia'],
  ['CB-032', 'B.N.', 'Transport'],
  ['CB-036', 'I.W.', 'Not opted in'],
];
const queue = g(
  'Matching cases',
  t(0, 21, 'Who can take this slot?', 20, 605, ink, -0.86) +
    t(0, 45, 'Mon 16 Mar, 08:00 · 45 minutes', 14, 460, dim, -0.3) +
    people
      .map(([id, name, reason], j) => {
        const c = j === 0 ? green : j === 4 ? dim : amber;
        return g(
          'Row ' + j,
          (j === 0 ? r(0, 0, 322, 45, 10, '#ebfbf6', '#baebd9') : j > 1 ? rule(10, 0, 317, 0) : '') +
            t(11, 28, id, 14, 570, ink) +
            t(78, 28, name, 14, 455, muted) +
            i(j === 0 ? 'CircleCheck' : j === 4 ? 'CircleMinus' : 'Clock3', 173, 16, 15, c) +
            t(195, 28, reason, 13, 495, c) +
            i('ChevronRight', 299, 16, 15, dim),
          0,
          57 + j * 46,
        );
      })
      .join('') +
    r(0, 298, 322, 44, 12, 'url(#primary)', blue, depth('tiny')) +
    mid(153, 325, 'Review offer for N.D.', 15, 540, 'white', -0.38) +
    i('ArrowRight', 236, 311, 17, 'white'),
  341,
  83,
);
const tablet = g(
  'Tablet',
  wrap(683, 489) +
    rule(0, 63, 683, 63) +
    i('CalendarDays', 19, 21, 20, blue) +
    t(49, 40, 'Theatre 2', 20, 600, ink, -0.9) +
    t(162, 39, '16 – 18 March 2026', 14, 470, dim) +
    stack([0, 1, 2], 456, 16, 30) +
    t(542, 38, 'Team', 13.5, 480, dim) +
    i('RotateCcw', 599, 24, 16, muted) +
    i('Maximize2', 642, 24, 16, muted) +
    rule(321, 63, 321, 442) +
    day +
    queue +
    rule(0, 442, 683, 442) +
    sequence(442),
  94,
  296,
  1.06,
);
const img = readFileSync('screen/today-mobile.png').toString('base64');
const mobile = g(
  'Phone proof',
  wrap(302, 571) +
    `<defs><clipPath id="phone"><rect width="302" height="571" rx="20"/></clipPath></defs><image width="302" height="571" xlink:href="data:image/png;base64,${img}" clip-path="url(#phone)"/>` +
    o(265, 535, 21, 'white', line, depth('tiny')) +
    i('Maximize2', 256, 526, 18, ink),
  959,
  254,
);
const title = brand(62, 42) + t(60, 140, 'Give each screen the space it needs.', 48, 600, ink, -2.7);
const hazeBg =
  r(0, 0, w, h, 0, 'white') +
  haze(353, 580, 870, 446, '#6ba8ff', 0.82, 5) +
  haze(916, 659, 530, 380, '#69e3e4', 0.53, -14) +
  haze(1255, 545, 475, 486, '#6395fa', 0.51, -7);
const labels =
  t(85, 237, 'Tablet   /   A day at a time', 20, 545, ink, -0.73) +
  t(952, 205, 'Phone   /   The actual workspace', 20, 545, ink, -0.73) +
  mid(452, 893, 'The reserve list stays in view as the clerk compares days.', 17, 445, dim, -0.35) +
  mid(1109, 893, 'The same shift, captured at 390 px.', 17, 445, dim, -0.35);
save(
  '16-Tablet-and-phone',
  layer('Background', hazeBg) +
    layer('Board introduction', title + labels) +
    layer('Portrait tablet', tablet) +
    layer('Phone capture', mobile),
  w,
  h,
);
