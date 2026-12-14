// CaseBaton. Follow a booking across both dates, the hospital record and the callback.
import {
  save,
  group as g,
  layer,
  card as r,
  rule,
  circle as dot,
  label as t,
  middle as mid,
  icon as i,
  depth,
  avatar as face,
  mark,
  text as ink,
  accent as blue,
  mint,
  faint,
  haze,
  muted,
} from './draw.mjs';
const leaf = (x, y, orig, no, small = false) => {
  const c = orig ? muted : blue,
    day = no ? (orig ? 'Fri 20 Mar' : 'Tue 17 Mar') : orig ? 'Thu 19 Mar' : 'Mon 16 Mar';
  const stamp = no ? (orig ? '10:00' : '12:00') : orig ? '09:45' : '12:30';
  const w = small ? 148 : 235,
    h = small ? 97 : 110;
  let s = r(5, 6, w - 10, h, 17, '#f8fbff', '#d8e4f7', depth('soft')) + r(0, 0, w, h, 18, 'white', '#dde7f6');
  s += r(0, 0, w, 32, 16, orig ? '#f4f7fb' : '#eaf2ff') + r(0, 16, w, 16, 0, orig ? '#f4f7fb' : '#eaf2ff');
  s += i('CalendarDays', 14, 8, 16, c) + t(37, 21, orig ? 'Original date' : 'Earlier date', 13.5, 560, c);
  if (small) {
    s += t(14, 54, day, 13.5, 540, c) + t(14, 83, stamp, 24, 590, c, -1);
  } else {
    s += t(16, 64, day, 18, 575, ink, -0.58) + t(219, 64, stamp, 19, 580, c, -0.65, 'end');
    s +=
      i(
        no ? 'Clock3' : orig ? 'CalendarMinus' : 'CircleCheck',
        16,
        80,
        15,
        no ? '#9c5004' : orig ? muted : mint,
      ) +
      t(
        38,
        92,
        no ? 'On hold' : orig ? 'Released' : 'Booked',
        13.5,
        520,
        no ? '#904306' : orig ? muted : mint,
      );
  }
  return g(orig ? 'Original place' : 'Earlier place', s, x, y);
};
function proof(x, y, no, small = false) {
  const w = small ? 318 : 328;
  let s =
    r(0, 0, w, 234, 23, 'white', '#dce8f6', depth('float')) +
    mark(21, 19, 25) +
    t(54, 39, 'Hospital booking', 18, 610, ink, -0.73) +
    t(w - 20, 38, no ? 'CB-021' : 'CB-016', 13, 530, muted, -0.35, 'end');
  s += rule(20, 60, w - 20, 60);
  const names = ['Earlier date booked', 'Old date released', 'Same case on both dates'];
  names.forEach((a, k) => {
    const ok = !no || k === 0;
    s +=
      i(ok ? 'CircleCheck' : 'Clock3', 21, 75 + k * 35, 18, ok ? mint : '#a66314') +
      t(49, 89 + k * 35, a, 15, 475, ink, -0.4) +
      t(w - 20, 89 + k * 35, ok ? 'Yes' : 'Check', 14, 540, ok ? mint : '#8d5209', -0.34, 'end');
  });
  s +=
    rule(20, 177, w - 20, 177) +
    face(2, 19, 189, 32) +
    t(59, 210, 'Sipho K.', 14, 555, ink) +
    t(w - 20, 210, no ? 'HB-55131' : 'HB-55120', 13.5, 470, muted, -0.25, 'end');
  return g('Three checks', s, x, y);
}
function next(x, y, no, small = false) {
  const c = no ? '#9f4d0a' : mint,
    w = small ? 318 : 233,
    h = small ? 110 : 163;
  let s =
    r(0, 0, w, h, 20, 'white', '#e2ebf4', depth('soft')) +
    r(16, 15, 35, 35, 12, no ? '#fff2dd' : '#e4faf3') +
    i(no ? 'LockKeyhole' : 'Phone', 24, 23, 19, c);
  s += t(61, 38, no ? 'Contact on hold' : 'Call due at 14:30', 15, 555, c, -0.4);
  if (small) {
    s +=
      t(17, 77, no ? 'Check both dates' : 'Confirm Monday', 18, 580, ink, -0.55) +
      face(no ? 2 : 0, w - 55, 51, 37) +
      t(17, 96, no ? 'Sipho K. · Hospital booker' : 'Thandi M. · Theatre clerk', 13, 475, muted);
  } else {
    s +=
      t(18, 80, no ? 'Check both dates' : 'Confirm Monday', 21, 585, ink, -0.7) +
      rule(18, 99, w - 18, 99) +
      face(no ? 2 : 0, 17, 111, 39) +
      t(65, 126, no ? 'Sipho K.' : 'Thandi M.', 14.5, 560, ink) +
      t(65, 145, no ? 'Hospital booker' : 'Theatre clerk', 13.5, 440, muted);
  }
  return g('Contact task', s, x, y);
}
const line = (d, c = blue, broken = false) =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-width="1.6" opacity=".54" ${broken ? 'stroke-dasharray="5 5"' : ''}/>`;
function path(x, y, no = false) {
  let s =
    haze(282, 153, 472, 204, '#8bdeff', 0.44) +
    haze(759, 151, 432, 230, no ? '#f2cf97' : '#66e4d0', 0.41) +
    haze(490, 65, 430, 185, '#9cbcff', 0.51);
  s +=
    line('M235 61 C305 61 286 147 369 147 M235 224 C305 224 286 147 369 147') +
    line('M691 147 H830', no ? '#cf8128' : mint, no);
  s +=
    dot(297, 104, 5, blue, 'white') +
    dot(297, 185.5, 5, blue, 'white') +
    dot(756, 147, 18, 'white', faint, depth('tiny')) +
    i(no ? 'Pause' : 'ArrowRight', 747, 138, 18, no ? '#a14d00' : mint);
  s += leaf(0, 6, true, no) + leaf(0, 169, false, no) + proof(365, 30, no) + next(821, 65, no);
  return g('Booking record', s, x, y);
}
const pick = (x, y, no) =>
  g(
    'Choose a booking',
    r(0, 0, 332, 51, 26, '#f0f4fa', faint) +
      r(no ? 171 : 5, 5, no ? 156 : 166, 41, 22, 'white', faint, depth('tiny')) +
      mid(88, 31, 'K.M. · Confirmed', 15, 535, no ? muted : blue) +
      mid(249, 31, 'W.S. · No reply', 15, 535, no ? blue : muted),
    x,
    y,
  );
function steps(x, y, no, small = false) {
  const times = no ? ['Fri 10:51', 'Fri 13:27', 'Fri 13:58'] : ['Thu 11:12', 'Fri 12:06', 'Fri 12:22'];
  const labels = ['Accepted', no ? 'Submitted' : 'Changed', no ? 'No reply' : 'Verified'];
  let inc = small ? 110 : 200,
    s = rule(0, 0, inc * 2, 0, '#b1c6fa', 2);
  for (let k = 0; k < 3; k++) {
    s +=
      dot(k * inc, 0, k === 2 ? 8 : 5, k === 2 ? blue : '#95b3ef', '#fff') +
      mid(k * inc, 29, times[k], small ? 12 : 13.5, 510, k === 2 ? blue : muted, -0.2) +
      mid(k * inc, small ? 48 : 52, labels[k], small ? 13.2 : 15.5, 550, k === 2 ? blue : ink);
  }
  return g('Move through the record', s, x, y);
}
let heading =
  mid(660, 80, 'When can the clerk confirm a date?', 47, 600, ink, -2.35) +
  mid(
    660,
    122,
    'Follow two changes to the hospital list. Only one is ready for a call.',
    18,
    430,
    muted,
    -0.41,
  );
save(
  '17-Handoff',
  layer('Section', heading) +
    layer('Confirmed · final step', pick(494, 159, false) + path(133, 252) + steps(460, 598, false)) +
    layer(
      'No reply · final step',
      rule(125, 707, 1195, 707) + pick(494, 749, true) + path(133, 839, true) + steps(460, 1172, true),
    ),
  1320,
  1292,
);
function phone(x, no) {
  let s = r(0, 0, 390, 987, 30, 'white', '#d8e4f7', depth('soft'));
  s += haze(191, 474, 195, 306, '#97daff', 0.62);
  s +=
    mid(195, 58, 'When can the clerk', 31, 600, ink, -1.37) +
    mid(195, 94, 'confirm a date?', 31, 600, ink, -1.37) +
    mid(195, 129, 'Follow two changes to the hospital list.', 15.5, 450, muted);
  s +=
    pick(29, 159, no) +
    line('M110 355 C110 393 195 371 195 411 M280 355 C280 393 195 371 195 411') +
    line('M195 637 V699', no ? '#bb7100' : mint, no);
  s += leaf(36, 253, true, no, true) + leaf(206, 253, false, no, true) + proof(36, 406, no, true);
  s +=
    dot(195, 668, 15, 'white', faint) +
    i(no ? 'Pause' : 'ArrowDown', 187, 660, 16, no ? '#995009' : mint) +
    next(36, 697, no, true) +
    steps(85, 858, no, true);
  s += mid(195, 951, no ? 'Open the booking queue ↗' : 'Open the clerk’s list ↗', 15, 540, blue);
  return g('Phone', s, x, 48);
}
save(
  '18-Handoff-phone',
  layer('Light', r(0, 0, 970, 1080, 0, '#f0f6ff')) +
    layer('Confirmed', phone(58, false)) +
    layer('Held', phone(520, true)),
  970,
  1080,
);
