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
import { head } from './boards.mjs';
const box = (x, y, w, h) =>
  r(x - 11, y - 11, w + 22, h + 22, 35, 'url(#frost)', '#ffffff', depth('lift')) +
  r(x, y, w, h, 24, 'white', '#d3e0ee', depth('soft'));
const tag = (x, y, a, s = 'CircleCheck', col = mint) =>
  i(s, x, y - 13, 16, col) + t(x + 22, y, a, 14, 530, col);
const btn = (x, y, width, title, sym = 'ArrowRight') =>
  r(x, y, width, 48, 24, 'url(#primary)', '#1750e5', depth('action')) +
  t(x + 20, y + 30, title, 15, 545, 'white') +
  i(sym, x + width - 37, y + 15, 18, 'white');
const hazeBg = (h = 844) =>
  r(0, 0, 1440, h, 0, 'white') +
  haze(1240, h * 0.56, 597, 498, '#437efa', 0.45, -6) +
  haze(975, h * 0.7, 485, 456, '#57d8ef', 0.36, -15) +
  haze(1310, 0, 480, 248, '#cbfbf6', 0.45) +
  haze(5, h - 24, 435, 298, '#e6f7ff', 0.76);
const intro = g(
  'Hospital pilot introduction',
  i('Hospital', 0, 0, 19, blue) +
    t(27, 16, 'Hospital pilot', 16, 570, blue) +
    t(-2, 104, 'What happened', 62, 595, ink, -3.67) +
    t(-2, 171, 'to Wednesday?', 62, 595, ink, -3.67) +
    [
      'Moving N.D. to Monday saved two days of waiting.',
      'To find out whether the theatre did more work,',
      'follow the slot that opened up on Wednesday.',
    ]
      .map((s, j) => t(0, 226 + j * 28, s, 18, 425, muted, -0.47))
      .join('') +
    btn(0, 327, 224, 'Plan a pilot walkthrough') +
    t(0, 414, 'Use fictional cases for the first rehearsal.', 14.5, 440, muted),
  150,
  215,
);
const box1 =
  box(0, 0, 535, 490) +
  i('CalendarDays', 28, 28, 22, blue) +
  t(62, 46, 'Theatre 2', 20, 585, ink, -0.78) +
  t(506, 45, 'Illustrative week', 14, 455, muted, -0.26, 'end') +
  rule(0, 72, 535, 72);
const calendar = (x, day, time, who, old) =>
  g(
    day,
    r(0, 0, 230, 165, 16, old ? '#eff5ff' : '#edfbf6', old ? '#c5dbff' : '#c6ecdd') +
      t(17, 32, day, 16, 555) +
      i('CalendarCheck2', 192, 16, 20, old ? blue : mint) +
      t(16, 83, time, 39, 585, old ? blue : mint, -2) +
      t(17, 109, who, 14, 430, muted) +
      tag(17, 141, old ? 'Booked' : 'Completed', old ? 'Clock3' : 'CircleCheck', old ? blue : mint),
    x,
    99,
  );
const pilot =
  box1 +
  calendar(29, 'Mon 16 Mar', '08:00', 'N.D.   ·   CB-024', false) +
  calendar(276, 'Wed 18 Mar', '10:30', 'Another patient', true) +
  t(28, 305, 'What does the Wednesday register show?', 16.5, 565, ink, -0.54) +
  r(28, 325, 478, 52, 26, '#f0f4fa', '#e2e9f3') +
  r(191, 330, 152, 42, 21, 'white', '#e1e9f5', depth('tiny')) +
  ['Empty', 'Booked', 'Completed']
    .map((s, j) => mid(111 + j * 156, 356, s, 14.5, 540, j === 1 ? blue : muted))
    .join('') +
  rule(0, 405, 535, 405) +
  t(27, 442, '2 days earlier', 21, 595, ink, -0.9) +
  t(27, 464, 'For N.D.', 13.5, 450, muted) +
  rule(245, 424, 245, 468) +
  t(277, 442, '1 operation', 21, 595, ink, -0.9) +
  t(277, 464, 'Verified in the register', 13.5, 450, muted);
save(
  '07-Hospital-pilot',
  layer('Atmosphere', hazeBg()) +
    head(true) +
    layer('Question', intro) +
    layer('Interactive count', g('Operations register', pilot, 759, 183)) +
    layer('Footer', mid(720, 778, 'How a pilot works', 15, 550, blue) + i('ArrowDown', 796, 763, 18, blue)),
  1440,
  844,
);
const row = (a, b, c, d, n) =>
  g(
    a,
    rule(0, 0, 433, 0) +
      t(0, 31, a, 15.5, 535) +
      t(0, 55, b, 14, 430, muted) +
      tag(314, 41, c, d, d === 'LockKeyhole' ? muted : mint),
    0,
    82 * n,
  );
const role =
  box(0, 0, 494, 440) +
  avatar(7, 28, 27, 52) +
  t(94, 49, 'Marike V.', 19, 605, ink, -0.65) +
  t(94, 72, 'Finance reviewer', 14, 480, muted) +
  i('ChevronDown', 435, 44, 22, muted) +
  g(
    'Access rows',
    row('Operating register', 'Completion and episode reference', 'Allowed', 'CircleCheck', 0) +
      row('Ledger entry', 'Amount and settlement', 'Allowed', 'CircleCheck', 1) +
      row('Clinical record', 'Procedure and history', 'Restricted', 'LockKeyhole', 2),
    30,
    106,
  ) +
  r(28, 369, 438, 45, 13, '#f0f6ff') +
  t(45, 397, 'Open the finance demo', 15, 555, blue) +
  i('ArrowUpRight', 425, 383, 18, blue);
const plan =
  box(0, 0, 494, 440) +
  i('CalendarRange', 28, 27, 24, blue) +
  t(66, 48, 'Your walkthrough', 21, 595, ink, -0.8) +
  t(464, 45, '45 min', 14, 450, muted, -0.3, 'end') +
  stack([0, 1, 2], 29, 70, 34) +
  t(129, 92, 'Theatre manager, clerk and booker', 14, 480, muted) +
  rule(29, 122, 463, 122) +
  rule(60, 155, 60, 296, '#c2d3fb', 1.5) +
  [
    ['10 min', 'Check a Monday cancellation'],
    ['20 min', 'Offer the date and verify both slots'],
    ['15 min', 'Assign both calls and review the list'],
  ]
    .map(([mins, s], n) =>
      g(
        s,
        r(0, 0, 67, 30, 15, '#edf4ff', '#d4e6ff') +
          mid(33, 20, mins, 13, 560, blue) +
          t(89, 21, s, 15, 530, ink, -0.37),
        28,
        148 + n * 59,
      ),
    )
    .join('') +
  rule(29, 330, 463, 330) +
  btn(28, 359, 217, 'Open enquiry form', 'ArrowUpRight') +
  i('Download', 284, 375, 17, blue) +
  t(311, 389, 'Download agenda', 14.5, 510, blue);
const ring =
  r(0, 0, 254, 88, 14, 'white', line, depth('soft')) +
  i('CalendarCheck2', 16, 18, 22, blue) +
  t(50, 36, 'Register', 16, 565) +
  t(50, 61, 'REG-0311-01', 14, 445, muted) +
  i('CircleCheck', 214, 31, 22, mint);
save(
  '08-Access-and-walkthrough',
  layer('Light', hazeBg(754)) +
    layer(
      'Topics',
      brand(75, 37, 0.91) +
        mid(388, 136, 'Who sees the record?', 37, 600, ink, -1.96) +
        mid(1048, 136, 'What will we cover?', 37, 600, ink, -1.96),
    ) +
    layer('Access selector', g('Permissions for the selected role', role, 141, 190)) +
    layer('Agenda', g('Enquiry preview', plan, 801, 190)) +
    layer(
      'Controls',
      mid(388, 702, 'Choose a staff member to compare access.', 16, 480, muted) +
        mid(1048, 702, 'Pick a focus to tailor the session.', 16, 480, muted),
    ),
  1440,
  754,
);
