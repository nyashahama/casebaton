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
const sky = (w, h) =>
  r(0, 0, w, h, 0, '#f7fcff') +
  haze(w * 0.95, h * 0.58, w * 0.45, h * 0.97, '#6796ff', 0.73, -9) +
  haze(w * 0.6, h * 0.98, w * 0.49, h * 0.83, '#67d9f5', 0.57) +
  haze(w * 0.14, -h * 0.16, w * 0.43, h * 0.88, '#dcfdf6', 0.72) +
  haze(w * 0.62, h * 0.17, w * 0.21, h * 0.46, 'white', 0.7);
const event = (y, title, timing, open = false) =>
  g(
    title,
    r(
      0,
      0,
      274,
      90,
      14,
      open ? '#eef5ff' : '#ecf3ff',
      open ? '#1555ec' : 'none',
      open ? 'stroke-width="1.8" stroke-dasharray="7 5"' : '',
    ) +
      (open
        ? r(0, 0, 274, 90, 14, 'url(#stripe)') + i('CirclePlus', 17, 16, 24, blue)
        : r(0, 10, 5, 70, 2.5, '#78a3ff')) +
      t(open ? 51 : 19, 36, title, 22, 585, open ? blue : '#22488a', -0.73) +
      t(19, 67, timing, 18, 460, open ? blue : '#244e8a', -0.52) +
      i(open ? 'ArrowUpRight' : 'CalendarCheck2', 234, 17, 22, open ? blue : '#244e8a'),
    0,
    y,
  );
const theatre = () =>
  g(
    'Monday list',
    r(-12, -12, 354, 424, 36, 'url(#frost)', '#fff', depth('lift')) +
      r(0, 0, 330, 400, 25, 'white', line, depth('soft')) +
      i('CalendarDays', 27, 26, 27, blue) +
      t(67, 50, 'Theatre 2', 26, 600, ink, -1.1) +
      stack([0, 1, 2], 207, 19, 39) +
      rule(0, 78, 330, 78) +
      t(28, 124, 'Mon 16 Mar', 21, 570, ink, -0.75) +
      g(
        'Morning slots',
        event(0, 'Open slot', '08:00 – 08:45', true) + event(103, 'CB-015 · Z.M.', '08:45 – 09:30'),
        28,
        149,
      ),
  );
const signal = g(
  'Ready for the earlier date',
  r(0, 0, 327, 180, 22, '#fff', line, depth('lift')) +
    t(25, 45, 'CB-024 · N.D.', 25, 595, ink, -0.93) +
    i('CircleCheck', 273, 23, 28, mint) +
    t(25, 81, 'Wed 18 Mar · 10:30', 20, 465, muted, -0.48) +
    r(20, 104, 285, 55, 14, '#e8faf3', '#bbe9d8') +
    i('CheckCheck', 39, 119, 25, mint) +
    t(79, 139, 'Ready to offer', 22, 560, mint, -0.67),
);
function panel(x, y, z) {
  return g('Opening and patient', theatre() + g('Earlier place', signal, 257, 200), x, y, z);
}
const banner = (name, w, h, content) =>
  save(name, layer('Blue light', sky(w, h)) + layer('CaseBaton', content), w, h);
banner(
  '11-Repository',
  1660,
  505,
  g(
    'Name',
    mark(0, 0, 82) +
      t(106, 68, 'CaseBaton', 87, 660, ink, -5.1) +
      t(0, 169, 'Elective theatre coordination', 48, 570, ink, -2.4) +
      t(2, 228, 'From the first opening to the final payment.', 30, 445, muted, -0.91),
    94,
    128,
  ) + panel(916, 51, 1.01),
);
banner(
  '12-Repository-phone',
  800,
  422,
  g(
    'Name',
    mark(0, 0, 57) +
      t(72, 49, 'CaseBaton', 59, 655, ink, -3.55) +
      t(0, 135, 'Elective theatre', 42, 555, ink, -1.96) +
      t(0, 184, 'coordination', 42, 555, ink, -1.96),
    42,
    115,
  ) + g('Listing', theatre(), 465, 42, 0.845),
);
banner(
  '13-Social',
  1280,
  640,
  g(
    'Name',
    mark(0, 0, 61) +
      t(78, 51, 'CaseBaton', 64, 655, ink, -3.84) +
      t(0, 173, 'Fill open theatre', 57, 590, ink, -3.14) +
      t(0, 238, 'slots with patients', 57, 590, ink, -3.14) +
      t(0, 303, 'who are ready.', 57, 590, ink, -3.14) +
      t(1, 387, 'casebaton.com', 25, 545, blue, -0.7),
    64,
    123,
  ) + panel(670, 132, 0.93),
);
