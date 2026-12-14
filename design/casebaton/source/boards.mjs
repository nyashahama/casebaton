import {
  save,
  group as g,
  layer,
  card as r,
  rule,
  circle as o,
  label as t,
  middle as mid,
  light,
  haze,
  icon as i,
  brand,
  mark,
  stack,
  avatar,
  text as ink,
  muted,
  line,
  accent as blue,
  depth,
  mint,
} from './draw.mjs';
export const buttons = (x, y) =>
  g(
    'Actions',
    r(0, 0, 172, 49, 24.5, 'url(#primary)', '#0f58e2', depth('action')) +
      t(20, 30, 'Open the demo', 15.5, 560, 'white', -0.44) +
      i('ArrowUpRight', 136, 15, 19, 'white', 2.2) +
      r(186, 0, 174, 49, 24.5, 'white', '#dce1e9', depth('tiny')) +
      i('CirclePlay', 205, 14.5, 20) +
      t(235, 30, 'Watch the tour', 15.5, 540, ink, -0.43),
    x,
    y,
  );
export const head = (dark = false) => {
  const ink = dark ? 'white' : '#131e30',
    h = dark ? '#f8fbff' : '#384352';
  return layer(
    'Navigation',
    g(
      'Menu',
      r(0, 0, 916, 64, 32, dark ? '#112038' : '#ffffff', dark ? '#13243b' : '#e7ebf3', depth('soft')) +
        brand(24, 17, 0.93, ink) +
        [
          [240, 'Product', 59],
          [354, 'Teams', 51],
          [461, 'Hospital pilot'],
          [596, 'Resources', 80],
        ]
          .map(
            ([x, tit, d]) =>
              t(x, 37, tit, 14.5, 510, h, -0.28) + (d ? i('ChevronDown', x + d, 25, 15, h) : ''),
          )
          .join('') +
        r(718, 10, 187, 44, 22, 'url(#primary)', '#0844cf', depth('action')) +
        t(740, 37, 'Book a walkthrough', 14.2, 550, 'white', -0.35) +
        i('ArrowRight', 875, 24, 16, 'white'),
      262,
      22,
    ),
  );
};
export const team = [
  ['N.D.', 'CB-024', 'Ready to offer'],
  ['F.H.', 'CB-035', 'Funding'],
  ['E.F.', 'CB-029', 'Anaesthesia'],
  ['B.N.', 'CB-032', 'Transport'],
  ['I.W.', 'CB-036', 'Not opted in'],
];
const times = ['08:00', '08:45', '09:30', '10:15', '11:00', '11:45', '12:30'];
const people = [
  ['0', '015', '031', '019'],
  ['027', '033', '034', '037'],
  ['029', '030', '032', '024'],
];
const colors = [
  ['#eef5ff', '#296bce', '#bad6ff'],
  ['#f0eefc', '#6b56bc', '#d9d1f8'],
  ['#e8f8f3', '#087a63', '#b1e5d7'],
  ['#fff4e7', '#ab6328', '#ffe3b6'],
];
export const tag = (x, y, label, a = 0, sz = 12) => {
  const [c, b] = a === 0 ? ['#e6f8f2', '#087b59'] : a === 1 ? ['#fff4df', '#966003'] : ['#f1f3f7', '#606875'];
  const wid = sz * 0.537 * label.length + 36;
  return g(
    'Status',
    r(0, 0, wid, 24, 12, c) +
      i(a === 0 ? 'CircleCheck' : a === 1 ? 'Clock3' : 'CircleMinus', 8, 5.5, 13, b, 2) +
      t(26, 16, label, sz, 550, b, -0.25),
    x,
    y,
  );
};
export function queue(width = 337) {
  const rows = team
    .map(([name, ref, reason], n) => {
      let y = n * 58;
      const [bg, cl] = colors[[2, 0, 1, 3, 0][n]];
      return g(
        'Candidate ' + ref,
        (n ? rule(0, 0, width, 0) : '') +
          o(17, 29, 17, bg) +
          mid(17, 33, name.replaceAll('.', ''), 11.5, 600, cl) +
          t(46, 34, ref, 14, 580, ink) +
          tag(width - 148, 17, reason, n === 0 ? 0 : n === 4 ? 2 : 1) +
          i('ChevronRight', width - 17, 21, 15, muted),
        0,
        y,
      );
    })
    .join('');
  return g(
    'Eligibility',
    t(0, 22, 'Earlier offers', 21, 600, ink, -0.88) +
      t(0, 48, 'Monday 16 March   ·   08:00 – 08:45', 13.5, 450, muted) +
      g('Candidate checks', rows, 0, 63) +
      r(0, 369, width, 42, 11, 'url(#primary)', '#0b43de', depth('action')) +
      mid(width / 2 - 10, 395, 'Review offer for N.D.', 14.5, 550, 'white') +
      i('ArrowRight', width / 2 + 73, 382, 16, 'white'),
    0,
    0,
  );
}
function evt(c, n, w = 194, hi = false) {
  const id = people[c][n],
    mt = (n === 3 && c === 1) || (n === 2 && c === 2);
  const [bg, cl] =
      colors[
        [
          [0, 0, 3, 1],
          [3, 1, 2, 0],
          [1, 2, 0, 2],
        ][c][n]
      ],
    key = id === '0',
    person = c === 1 ? 'Dr A. Naidoo' : 'Dr L. Botha',
    av = c === 1 ? 5 : 3;
  const top = key ? 'Open slot' : 'CB-' + id;
  let body = key
    ? r(0, 0, w, 71, 10, '#eef5ff', blue, 'stroke-dasharray="5 4" stroke-width="1.5"') +
      r(0, 0, w, 71, 10, 'url(#stripe)') +
      i('CalendarPlus2', 15, 14, 18, blue) +
      t(42, 28, top, 15, 600, blue, -0.42) +
      t(15, 57, '08:00 – 08:45', 13, 480, '#1752c2') +
      o(w - 21, 22, 10, '#1963ff') +
      i('ArrowRight', w - 28, 15, 14, 'white', 2.5)
    : r(0, 0, w, mt ? 95 : 71, 10, bg) +
      r(0, 10, 3, mt ? 75 : 51, 1.5, cl) +
      t(15, 28, top, 14, 600, cl, -0.3) +
      t(w - 13, 27, (mt ? '60' : '45') + ' min', 11.7, 480, cl, -0.2, 'end') +
      avatar(av, 14, 40, 23) +
      t(45, 56, person, 12.6, 500, cl);
  return g('List event ' + id, body);
}
function week() {
  const w = 646,
    u = 190;
  let a = r(0, 0, w, 416, 15, 'white', '#e2e8f1') + rule(0, 60, w, 60);
  for (let j = 0; j < 4; j++)
    a += rule(66, 60 + j * 82, w, 60 + j * 82) + t(11, 80 + j * 82, times[j], 11.5, 470, muted, -0.25);
  ['Mon 16', 'Tue 17', 'Wed 18'].forEach((day, c) => {
    let x = 66 + u * c;
    a += rule(x, 0, x, 415) + mid(x + u / 2, 36, day, 14.5, 570, c === 0 ? blue : ink, -0.39);
    for (let n = 0; n < 4; n++)
      a += g(day + ' · ' + n, evt(c, n, u - 13), x + 7, 65 + n * 82 + (n === 3 && c === 2 ? 26 : 0));
  });
  return g('Time grid', a);
}
function app() {
  return g(
    'Theatre desk',
    r(-13, -13, 1126, 604, 34, 'url(#frost)', '#ffffff', depth('lift')) +
      r(0, 0, 1100, 578, 23, '#ffffff', '#cfdeed', depth('soft')) +
      r(29, 23, 36, 36, 10, '#eaf1ff') +
      i('CalendarDays', 37, 31, 20, blue) +
      t(77, 47, 'Theatre 2', 20, 630, ink, -0.8) +
      rule(186, 31, 186, 53) +
      t(206, 47, '16 – 18 March 2026', 15, 510, muted) +
      stack([0, 1, 2], 838, 25, 32) +
      rule(936, 26, 936, 56) +
      r(955, 23, 79, 36, 11, 'white', '#dfe5ef') +
      i('Play', 968, 33, 16) +
      t(992, 47, 'Tour', 13, 580) +
      i('Expand', 1054, 32, 18, muted) +
      rule(0, 82, 1100, 82) +
      g('Schedule', week(), 28, 108) +
      rule(703, 82, 703, 548) +
      g('Matches', queue(), 731, 108) +
      rule(28, 543, 1072, 543) +
      i('Info', 30, 552, 14, muted) +
      t(52, 564, 'Interactive example with fictional records', 12, 440, muted) +
      t(1065, 564, 'Clerk   ·   Kestrel Park Day Hospital', 12, 460, muted, -0.25, 'end'),
  );
}
const hero = () =>
  layer(
    'Introduction',
    mid(720, 198, 'Fill open theatre slots with', 74, 600, ink, -4.2) +
      mid(720, 274, 'patients who are ready.', 74, 600, 'url(#word)', -4.2) +
      mid(
        720,
        328,
        'CaseBaton helps cataract teams offer earlier dates, verify booking changes',
        18,
        420,
        muted,
        -0.41,
      ) +
      mid(720, 355, 'with the hospital and keep track of who needs a call.', 18, 420, muted, -0.41) +
      buttons(540, 387),
  );
const a =
  layer('Morning light', light()) + head() + hero() + layer('Product', g('Calendar first', app(), 170, 506));
save('01-Calendar', a, 1440, 1118);
const desk = () =>
  g(
    'Match proof',
    r(-14, -14, 621, 612, 35, 'url(#frost)', 'white', depth('lift')) +
      r(0, 0, 593, 584, 24, '#ffffff', '#d6e0f3', depth('float')) +
      r(26, 24, 45, 45, 14, '#e9f2ff') +
      i('CalendarDays', 37, 35, 23, blue) +
      t(85, 44, 'Monday 16 March', 19, 625, ink, -0.69) +
      t(85, 64, 'Theatre 2   ·   Dr L. Botha', 13, 460, muted) +
      stack([0, 1, 2], 483, 29, 32) +
      r(26, 96, 541, 74, 14, '#f4f9ff', blue, 'stroke-width="1.4" stroke-dasharray="6 4"') +
      r(26, 96, 541, 74, 14, 'url(#stripe)') +
      i('Clock3', 46, 122, 22, blue) +
      t(82, 140, '08:00 – 08:45', 19, 600, blue, -0.7) +
      t(221, 138, '45 min available', 14, 500, muted) +
      tag(426, 121, 'Staffed', 0, 13) +
      t(26, 217, 'Waiting list', 20, 620, ink, -0.8) +
      t(566, 215, '5 patients', 14, 500, muted, -0.28, 'end') +
      team
        .map(([name, id, why], idx) =>
          g(
            id,
            (idx ? rule(26, 0, 567, 0) : '') +
              o(44, 32, 17, colors[idx % 4][0]) +
              mid(44, 36, name.replaceAll('.', ''), 12, 600, colors[idx % 4][1]) +
              t(77, 37, id, 15, 600) +
              t(
                178,
                37,
                [
                  'All checks complete',
                  'Outside funding dates',
                  'Review outstanding',
                  'Arrives after 09:00',
                  'No earlier date requested',
                ][idx],
                14,
                440,
                muted,
              ) +
              tag(413, 20, why, idx === 0 ? 0 : idx === 4 ? 2 : 1) +
              i('ChevronRight', 550, 25, 16, muted),
            0,
            234 + idx * 66,
          ),
        )
        .join(''),
  );
const b =
  layer(
    'Bright field',
    light(127, -9) + haze(1064, 310, 609, 380, '#b5e2ff', 0.62) + haze(28, 780, 500, 600, '#fff'),
  ) +
  head(true) +
  layer(
    'Statement',
    t(105, 272, 'Cataract theatre coordination', 16, 550, blue, -0.45) +
      t(104, 363, 'A patient cancels.', 64, 620, ink, -3.68) +
      t(104, 432, 'Who can take', 64, 620, ink, -3.68) +
      t(104, 501, 'their place?', 64, 620, ink, -3.68) +
      t(108, 559, 'Find a patient who’s ready for an earlier date.', 19, 420, muted, -0.46) +
      t(108, 587, 'CaseBaton brings clinical checks, funding and', 19, 420, muted, -0.46) +
      t(108, 615, 'the hospital booking together in one worklist.', 19, 420, muted, -0.46) +
      buttons(108, 655),
  ) +
  layer('Worklist', g('Readiness study', desk(), 739, 194));
save('02-Worklist', b, 1440, 924);
