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
import { tag } from './boards.mjs';
const wash = (w, h) =>
  r(0, 0, w, h, 0, '#f6fbff') +
  haze(25, h * 0.63, w * 0.28, h * 0.62, '#51c0f6', 0.48) +
  haze(w * 0.88, h * 0.77, w * 0.44, h * 0.53, '#6597ff', 0.38) +
  haze(w * 0.75, 0, w * 0.77, h * 0.75, 'white', 1);
const btn = (x, y, text, w, filled = true) =>
  r(
    x,
    y,
    w,
    44,
    12,
    filled ? 'url(#primary)' : 'white',
    filled ? '#1857eb' : '#dce3ef',
    depth(filled ? 'action' : 'tiny'),
  ) + mid(x + w / 2, y + 27, text, 14, 560, filled ? 'white' : ink);
const moments = [
  ['Readiness', 'N.D. can take Monday.', 'CB-024   ·   Waiting since 18 Aug 2025'],
  ['Offer', 'An earlier date for N.D.', 'Thandi M.   ·   Theatre clerk'],
  ['Hospital check', 'Check both bookings.', 'Sipho K.   ·   Hospital booker'],
  ['Callback', 'Two patients to call.', 'Thandi M.   ·   Theatre clerk'],
];
const frame = (idx, body, x, y) => {
  let [caption, title, sub] = moments[idx];
  return g(
    caption,
    t(0, 0, '0' + (idx + 2) + '   ' + caption, 16, 605, blue, -0.53) +
      r(0, 25, 376, 406, 22, 'white', '#dde6f2', depth('soft')) +
      g('Contents', t(0, 0, title, 22, 610, ink, -0.94) + t(0, 26, sub, 14, 435, muted) + body, 24, 68),
    x,
    y,
  );
};
const verified = [
  ['Procedure and side', 'Dr L. Botha', 3],
  ['Anaesthesia', 'Dr R. Pillay', 4],
  ['Funding', 'Anele D.', 6],
  ['Lens reserved', 'Joseph T.', null],
];
const fixed =
  verified
    .map(([name, person, pic], a) =>
      g(
        name,
        (a ? rule(0, 0, 328, 0) : '') +
          i('CircleCheck', 0, 17, 17, mint) +
          t(26, 31, name, 14.5, 540) +
          (pic == null
            ? o(208, 25, 13, '#edf4ff') + mid(208, 29, 'JT', 11, 580, blue)
            : avatar(pic, 195, 12, 26)) +
          t(230, 31, person, 13.5, 470, muted),
        0,
        49 + a * 51,
      ),
    )
    .join('') +
  t(0, 276, 'Opted in to earlier dates', 13.5, 490, mint) +
  btn(0, 295, 'Review the offer', 328);
function date(x, y, title, at, desc, mode, icon = 'CalendarDays', w = 328) {
  const col = mode === 'blue' ? blue : mode === 'green' ? mint : mode === 'amber' ? '#8a530b' : muted;
  const bg =
    mode === 'blue' ? '#eff5ff' : mode === 'green' ? '#effbf5' : mode === 'amber' ? '#fffaee' : '#fafbfd';
  return g(
    title,
    r(0, 0, w, 70, 13, bg, mode === 'blue' ? '#c1daff' : mode === 'green' ? '#b2e8d9' : '#e4eaf3') +
      i(icon, 15, 24, 21, col) +
      t(49, 28, title, 14.5, 560, col) +
      t(49, 50, at, 14, 445, col) +
      t(w - 16, 41, desc, 13.5, 540, col, -0.28, 'end'),
    x,
    y,
  );
}
const pair =
  date(0, 52, 'Wed 18 Mar', '10:30 – 11:15', 'Current', 'plain') +
  date(0, 142, 'Mon 16 Mar', '08:00 – 08:45', '2 days earlier', 'blue', 'CalendarPlus') +
  o(164, 132, 15, 'white', line, depth('tiny')) +
  i('ArrowDown', 156, 124, 16, blue);
const offer =
  pair +
  t(0, 244, 'How does N.D. answer?', 16.5, 580, ink, -0.56) +
  t(0, 267, 'Try either response in this example.', 14, 440, muted) +
  btn(0, 295, 'Declines', 154, false) +
  btn(166, 295, 'Accepts', 162);
const two =
  date(0, 51, 'Monday booked', '16 Mar  ·  08:00', 'Verified', 'green', 'CircleCheck') +
  date(0, 132, 'Wednesday released', '18 Mar  ·  10:30', 'Check', 'blue', 'Square') +
  r(0, 224, 18, 18, 5, 'white', '#a4b2ca') +
  t(27, 238, 'Both entries refer to the same change', 14, 450, ink) +
  t(0, 271, 'Both slots stay on hold until all checks pass.', 14, 430, muted) +
  r(0, 295, 328, 44, 12, '#e9eff9') +
  mid(164, 322, 'Show callbacks', 14, 555, '#65738a');
const calls =
  g(
    'New booking',
    r(0, 53, 328, 83, 13, '#effbf5', '#c5ebdc') +
      i('PhoneOutgoing', 16, 70, 18, mint) +
      t(45, 84, 'N.D.   ·   Confirm Monday', 15.5, 575, ink, -0.46) +
      t(45, 110, 'Check permission and recipient first.', 14, 445, muted),
  ) +
  g(
    'Released booking',
    r(0, 148, 328, 117, 13, '#f7faff', '#e4ebf8') +
      i('Phone', 16, 167, 18, blue) +
      t(45, 181, 'J.R.   ·   Call by 16:00', 15.5, 570) +
      t(45, 207, 'J.R. keeps their place on the list.', 14, 445, muted) +
      avatar(6, 45, 222, 25) +
      t(78, 240, 'Anele D. to arrange a new date', 13.5, 515, blue),
  ) +
  btn(0, 295, 'Open the clerk demo  ↗', 328);
save(
  '05-From-offer-to-callback',
  layer('Canvas light', wash(1760, 701)) +
    layer(
      'Title',
      brand(55, 39, 0.97) + mid(880, 71, 'What changes when N.D. says yes?', 38, 605, ink, -1.9),
    ) +
    layer('Offer panels', [fixed, offer, two, calls].map((b, j) => frame(j, b, 57 + j * 423, 154)).join('')) +
    layer(
      'Rules',
      mid(
        880,
        654,
        'Decline  →  Wednesday stays booked.            No hospital reply  →  protect both places.            In every branch  →  keep the follow-up for J.R.',
        17,
        500,
        ink,
        -0.48,
      ),
    ),
  1760,
  701,
);
const roles = [
  ['Theatre clerk', 'Check an earlier date', 0],
  ['Theatre manager', 'Check the team is in place', 1],
  ['Hospital booker', 'Verify a change of date', 2],
  ['Practice coordinator', 'Follow up a cancellation', 6],
];
const roleRow = roles
  .map(([a, b, p], j) =>
    g(
      a,
      (j === 2 ? r(0, 0, 307, 83, 18, 'white', '#d8e5f5', depth('soft')) : '') +
        avatar(p, 16, 18, 46) +
        t(75, 36, a, 16, 570, j === 2 ? blue : ink, -0.47) +
        t(75, 59, b, 14, 440, muted) +
        (j === 2 ? i('ChevronRight', 278, 33, 16, blue) : ''),
      0,
      j * 92,
    ),
  )
  .join('');
const cap = (x, y, day, date, old, loc) =>
  g(
    day,
    r(0, 0, 230, 184, 17, 'white', '#dce7f6', depth('lift')) +
      t(21, 36, day, 16, 570, ink, -0.6) +
      i(old ? 'CalendarMinus' : 'CalendarCheck2', 190, 19, 22, old ? muted : blue) +
      t(19, 93, date, 42, 570, old ? muted : blue, -2.3) +
      t(21, 119, loc, 14, 450, muted) +
      rule(0, 136, 230, 136) +
      i('CircleCheck', 21, 151, 18, mint) +
      t(48, 165, old ? 'Old slot released' : 'New slot booked', 14, 565, mint),
    x,
    y,
  );
const picture =
  r(0, 0, 726, 331, 20, '#eff7ff') +
  haze(529, 142, 246, 190, '#b4f7e3', 0.37) +
  haze(177, 168, 243, 185, '#8cb8ff', 0.35) +
  r(158, 39, 407, 250, 18, '#ffffff60', '#ffffff') +
  rule(302, 168, 443, 168, '#476fca', 2, 'stroke-dasharray="5 5"') +
  cap(78, 91, 'Thu 19 Mar', '09:45', true, 'Theatre 2') +
  cap(417, 51, 'Mon 16 Mar', '12:30', false, 'Theatre 2') +
  o(363, 167, 24, 'white', '#dce5f4', depth('soft')) +
  i('ArrowRight', 351, 155, 24, blue) +
  g(
    'Booker note',
    r(0, 0, 212, 45, 22, 'white', '#e2eaf6', depth('soft')) +
      avatar(2, 7, 6, 33) +
      t(51, 28, 'Sipho K.   ·   CB-016', 15, 540) +
      i('CheckCheck', 177, 14, 17, mint),
    227,
    256,
  );
const copy =
  t(8, 378, 'Which date belongs to the patient?', 29, 600, ink, -1.34) +
  t(8, 410, 'Sipho checks the new booking, the old slot and the link between them.', 16, 425, muted) +
  t(8, 436, 'Until all three match, CaseBaton holds both places.', 16, 425, muted) +
  t(8, 482, 'Try the booker demo', 15.5, 570, blue) +
  i('ArrowUpRight', 174, 466, 18, blue) +
  t(708, 482, '03 / 04', 13, 455, muted, -0.13, 'end');
const active = g(
  'Selected scene',
  r(-15, -15, 756, 526, 32, 'white', '#deebf9', depth('soft')) + picture + copy,
  554,
  311,
);
const rail =
  r(142, 269, 1157, 568, 45, '#ffffff8a', '#fff', depth('soft')) + g('People list', roleRow, 179, 344);
const tabs =
  r(410, 168, 620, 61, 32, '#edf2f9', '#dfe8f4') +
  r(417, 175, 196, 47, 25, 'white', '#dfe8f4', depth('tiny')) +
  mid(515, 205, 'Theatre team', 16, 550, blue) +
  mid(721, 205, 'Clinical team', 16, 510, muted) +
  mid(921, 205, 'Business office', 16, 510, muted);
save(
  '06-Team-explorer',
  layer('Light', wash(1440, 906)) +
    layer(
      'Title and perspectives',
      mid(720, 85, 'Who takes it from here?', 52, 600, ink, -2.91) +
        mid(720, 128, 'Follow the same theatre list from nine different desks.', 19, 430, muted, -0.56) +
        tabs,
    ) +
    layer('Directory', rail) +
    layer('Booker vignette', active),
  1440,
  906,
);
