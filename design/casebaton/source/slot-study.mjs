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
  violet = '#5842bd',
  dim = '#465d7d';
const box = (x, y, w, h, rad = 20) => r(x, y, w, h, rad, 'white', '#d9e5f3', depth('soft'));
const stage = (x, y, w, h) =>
  r(x, y, w, h, 24, '#e9f4ff') +
  haze(x + w * 0.35, y + h * 0.52, w * 0.33, h * 0.44, '#7eacff', 0.55) +
  haze(x + w * 0.68, y + h * 0.52, w * 0.31, h * 0.45, '#7ae5ee', 0.55);
const intro = brand(52, 36) + t(52, 134, 'One opening. Two dates to check.', 46, 600, ink, -2.5);
const bar = (x, y, w, h, name, details, mark, tone, bg, dark) =>
  g(
    name,
    r(0, 0, w, h, 12, bg, dark, tone === blue ? 'stroke-dasharray="6 4" stroke-width="1.4"' : '') +
      (tone === blue ? r(0, 0, w, h, 12, 'url(#stripe)') : '') +
      i(mark, 15, 16, 18, tone) +
      t(42, 31, name, 15.5, 590, tone, -0.48) +
      t(16, 57, details, 13, 480, tone, -0.3),
    x,
    y,
  );
const released = bar(
  37,
  36,
  211,
  77,
  'Slot released',
  'CB-012 · J.R.',
  'CalendarMinus',
  dim,
  '#eef2f9',
  '#dce6f1',
);
const opened = bar(320, 36, 211, 77, 'Open slot', '08:00 – 08:45', 'CirclePlus', blue, '#f0f6ff', blue);
const sequence = g(
  'Opening',
  t(0, -26, 'On arrival', 23, 600, ink, -0.96) +
    stage(0, 0, 566, 251) +
    box(21, 20, 524, 109, 18) +
    released +
    i('ArrowRight', 271, 65, 23, muted) +
    opened +
    box(101, 152, 366, 66, 18) +
    r(110, 161, 348, 48, 12, '#f2fcf9', '#c0e9d9') +
    t(123, 191, 'CB-024', 15, 565, ink) +
    t(198, 191, 'N.D.', 14, 460, muted) +
    i('CircleCheck', 298, 177, 16, green) +
    t(321, 190, 'Ready to offer', 14, 510, green, -0.35) +
    i('ChevronRight', 431, 177, 16, muted),
  54,
  224,
);
const pop = g(
  'Look up a check',
  t(0, -26, 'On an appointment', 23, 600, ink, -0.96) +
    stage(0, 0, 695, 380) +
    box(38, 76, 275, 212, 17) +
    t(59, 109, 'Mon 16', 17, 590, blue, -0.55) +
    avatar(3, 59, 122, 27) +
    t(95, 140, 'Dr L. Botha', 14, 480, muted) +
    rule(39, 162, 311, 162) +
    bar(50, 180, 251, 77, 'CB-031 · L.K.', '09:30 – 10:15', 'Clock3', amber, '#fff5e8', '#f2c48f') +
    box(325, 25, 327, 330) +
    t(347, 66, 'CB-031 · L.K.', 22, 610, ink, -0.78) +
    i('X', 604, 48, 18, dim) +
    t(347, 90, 'Mon 16 Mar · 09:30 – 10:15', 14, 460, muted) +
    rule(347, 111, 629, 111) +
    avatar(3, 347, 126, 38) +
    t(396, 140, 'Dr L. Botha', 15, 575, ink) +
    t(396, 160, 'Theatre 2 · Cataract list', 13.5, 485, muted) +
    rule(347, 180, 629, 180) +
    r(347, 198, 119, 30, 15, '#fff5df') +
    i('Clock3', 358, 205, 15, amber) +
    t(380, 218, 'Due today', 13.5, 540, amber) +
    t(347, 255, 'Approval on file covers 23 March only.', 14.5, 455, dim) +
    r(347, 279, 281, 52, 12, '#edf4ff') +
    avatar(6, 357, 289, 32) +
    t(399, 310, 'Anele D.', 14, 560, blue) +
    t(613, 310, 'Fri 13 Mar · 14:30', 13, 530, blue, -0.3, 'end'),
  681,
  224,
);
function pair(phase) {
  const held = phase === 0;
  const cards = [
    [
      'Mon 16 · 08:00',
      held ? 'On hold' : 'Booked for N.D.',
      held ? violet : green,
      held ? '#f2efff' : '#e6fbf4',
      held ? '#d3caff' : '#b4e7d5',
    ],
    [
      'Wed 18 · 10:30',
      held ? 'On hold' : 'Released',
      held ? violet : dim,
      held ? '#f2efff' : '#eff4fa',
      held ? '#d3caff' : '#d8e3f3',
    ],
  ];
  return g(
    'Dates',
    cards
      .map(([date, label, color, bg, border], j) =>
        g(
          label,
          r(0, 0, 160, 76, 12, bg, border) +
            mid(80, 31, date, 15, 590, color, -0.47) +
            mid(80, 55, label, 13.5, 465, color, -0.26),
          j * 174,
          0,
        ),
      )
      .join('') +
      o(167, 38, 15, 'white', line, depth('tiny')) +
      i(held ? 'LockKeyhole' : 'Link2', 160, 31, 14, held ? violet : green),
  );
}
const mobile = g(
  'Phone',
  t(0, -26, 'On a phone', 23, 605, ink, -0.95) +
    stage(0, 0, 566, 373) +
    box(81, 18, 404, 334, 25) +
    i('CalendarDays', 111, 44, 20, blue) +
    t(141, 60, 'Theatre 2', 17.7, 590, ink, -0.61) +
    avatar(0, 366, 37, 33) +
    avatar(2, 389, 37, 33) +
    i('Maximize2', 440, 43, 18, muted) +
    rule(82, 87, 483, 87) +
    g('Before verification', pair(0), 116, 111) +
    i('ArrowDown', 273, 203, 19, blue) +
    g('After verification', pair(1), 116, 235),
  54,
  567,
);
const reason = g(
  'Review notes',
  t(0, 20, 'One change across two places', 25, 600, ink, -0.9) +
    [
      ['CalendarMinus', 'J.R. releases the slot. The opening becomes available.'],
      ['UserRoundCheck', 'The clerk sees who is ready and why others must wait.'],
      ['LockKeyhole', 'Accepting protects both times while the hospital checks.'],
      ['Link2', 'A verified change releases Wednesday and allows a call.'],
    ]
      .map(([sym, copy], j) =>
        g(copy, i(sym, 0, 0, 20, blue) + t(37, 17, copy, 18, 455, dim, -0.41), 0, 54 + j * 48),
      )
      .join(''),
  691,
  671,
);
save(
  '15-Opening-and-verification',
  layer('Title', intro) +
    layer('Release', sequence) +
    layer('Responsibility', pop) +
    layer('Small screens', mobile) +
    layer('Notes', reason),
  1430,
  990,
);
