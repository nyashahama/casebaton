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
const dim = '#50627d',
  hold = '#9b5a15',
  green = '#08765e',
  width = 1888;
const paper = (x, y, w, h, corner = 16) => r(x, y, w, h, corner, 'white', '#dbe7f5', depth('soft'));
function control(k) {
  const right = k === 2;
  return g(
    'Replay or pause',
    o(0, 0, 17, 'white', '#dfebfa', depth('tiny')) +
      (!right
        ? o(
            0,
            0,
            15,
            'none',
            blue,
            `stroke-width="1.8" stroke-dasharray="${k === 0 ? 22 : 64} 98" transform="rotate(-90)"`,
          )
        : '') +
      i(right ? 'RotateCcw' : 'Pause', -7.5, -7.5, 15, blue, 2),
    544,
    236,
  );
}
function calendar(k) {
  let grid =
    paper(0, 0, 251, 215) + i('CalendarDays', 18, 16, 18, blue) + t(46, 31, 'March 2026', 15, 605, ink, -0.5);
  for (let n = 0; n < 7; n++) grid += mid(31 + n * 31.5, 56, 'SMTWTFS'[n], 10.8, 510, dim);
  for (let date = 1; date < 32; date++) {
    const ix = date - 1,
      cx = 31 + (ix % 7) * 31.5,
      cy = 81 + Math.floor(ix / 7) * 27.4;
    if (date === 13 || date === 16)
      grid += o(cx, cy, 10.6, date === 13 ? '#e8f1ff' : k === 0 ? '#fff4df' : blue);
    grid += mid(
      cx,
      cy + 3.9,
      date,
      11,
      525,
      date === 13 ? blue : date === 16 ? (k === 0 ? hold : 'white') : ink,
    );
  }
  return g('March 2026', grid, 52, 25);
}
function calls(k) {
  const first = [
    ['Booking changed', '12:06 · CB-016', 'Clock3', hold, '#fff3e2', 2],
    ['Both dates verified', '12:22 · CB-016', 'CheckCheck', green, '#e1fbf5', 2],
    ['Confirm Monday · K.M.', 'CB-016 · Due 14:30', 'PhoneOutgoing', green, '#e1fbf5', 0],
  ][k];
  const second = ['Released slot · J.R.', 'CB-012 · Due 16:00', 'Phone', blue, '#eaf1ff', 0];
  const cell = ([title, info, ico, colour, bg, staff], x, y) =>
    g(
      title,
      paper(0, 0, 283, 69) +
        r(15, 17, 35, 35, 11, bg) +
        i(ico, 23, 25, 19, colour, 2) +
        t(62, 29, title, 14, 580, ink, -0.43) +
        t(62, 48, info, 12.2, 470, dim, -0.23) +
        avatar(staff, 232, 16, 36),
      x,
      y,
    );
  return calendar(k) + cell(first, 228, 52) + cell(second, 247, 137);
}
function booking(k) {
  const left = ['Current booking', 'Check release', 'Old slot released'][k],
    right = ['Patient accepted', 'Check booking', 'New slot booked'][k],
    marker = ['Thu · 11:12', 'Fri · 12:06', 'Fri · 12:22'][k];
  const col = k === 2 ? green : hold;
  const slip = (title, time, ico, detail, x, y, c) =>
    g(
      title,
      paper(0, 0, 186, 155) +
        t(17, 28, title, 14, 540, ink, -0.4) +
        i(ico, 148, 13, 17, c) +
        t(15, 77, time, 35, 585, c, -2.3) +
        t(17, 97, 'Theatre 2', 11.7, 470, dim) +
        rule(16, 111, 169, 111) +
        i(k === 2 ? 'CircleCheck' : 'Clock3', 17, 124, 15, col) +
        t(38, 137, detail, 12.6, 525, col),
      x,
      y,
    );
  return (
    rule(201, 131, 377, 131, '#7badef', 2, 'stroke-dasharray="6 6"') +
    slip('Thu 19 Mar', '09:45', 'CalendarMinus', left, 58, 56, dim) +
    slip('Mon 16 Mar', '12:30', 'CalendarCheck2', right, 331, 31, blue) +
    o(287, 131, 22, 'white', line, depth('tiny')) +
    i(['ArrowRight', 'LockKeyhole', 'Link2'][k], 276, 120, 22, blue) +
    g(
      'Move owner',
      paper(0, 0, 188, 39, 20) +
        avatar(k ? 2 : 0, 5, 5, 29) +
        t(43, 24, k ? 'Sipho K.' : 'Thandi M.', 12.6, 555) +
        t(107, 24, marker, 12, 500, dim),
      191,
      203,
    )
  );
}
function money(k) {
  let barcode = '';
  for (let j = 0; j < 71; j++) {
    const fill = (j * 7 + Math.floor(j / 5)) % 8 < 4;
    if (fill) barcode += r(16 + 2.39 * j, 98, 1.1 + ((j * 11) % 3) * 0.65, 30, 0, '#283f62');
  }
  const summary = ['Match episode', 'Check payment', 'Reconciled'][k];
  return (
    g(
      'Ledger',
      paper(0, 0, 208, 154) +
        i('ReceiptText', 17, 16, 16, k === 2 ? green : blue) +
        t(39, 29, 'Hospital ledger', 14, 550) +
        t(17, 50, k ? 'LG-30211' : 'Find EP-7710', 12, 510, dim) +
        t(16, 83, k ? 'R18,450.00' : 'R —', 26, 600, k === 2 ? green : ink, -1.45) +
        barcode,
      286,
      35,
    ) +
    g(
      'Register',
      paper(0, 0, 210, 143) +
        i('ClipboardCheck', 16, 16, 16, blue) +
        t(39, 29, 'Register', 14, 550) +
        t(17, 50, 'REG-0311-01', 12, 510, dim) +
        t(16, 81, 'CB-001 · EP-7710', 15, 600, ink, -0.5) +
        rule(16, 97, 187, 97) +
        i('CircleCheck', 16, 110, 15, green) +
        t(39, 123, 'Completed', 12, 540, green),
      84,
      60,
    ) +
    g(
      'Review',
      paper(0, 0, 242, 40, 20) +
        avatar(7, 5, 5, 30) +
        t(42, 25, 'Marike V.', 12.5, 560) +
        t(103, 25, summary, 12.5, 530, k === 2 ? green : dim) +
        i(k === 2 ? 'CheckCheck' : 'ArrowRight', 210, 11, 17, k === 2 ? green : blue),
      168,
      196,
    )
  );
}
const contents = [
  ['Theatre clerk', 0, calls],
  ['Hospital booker', 2, booking],
  ['Finance reviewer', 7, money],
];
let board = layer(
  'Introduction',
  brand(51, 36, 1.03) +
    t(49, 130, 'A few seconds at each desk.', 45, 605, ink, -2.4) +
    t(1836, 124, 'Fictional examples   /   Three keyframes per role', 18, 480, dim, -0.45, 'end'),
);
for (let row = 0; row < 3; row++) {
  const [role, person, draw] = contents[row];
  const y = 170 + row * 365;
  let title = avatar(person, 52, y, 34) + t(97, y + 24, role, 19, 600, ink, -0.65);
  for (let k = 0; k < 3; k++) {
    const x = 50 + 606 * k;
    title += t(x + 576, y + 22, ['0:00', '0:02', '0:05'][k], 16, 510, dim, -0.5, 'end');
    const bg = ['#e8f4ff', '#eef8ff', '#ecf8f9'][row];
    const wash =
      r(0, 0, 576, 266, 24, bg) +
      haze(208, 128, 191, 120, '#91affb', 0.55) +
      haze(382, 114, 175, 113, row === 1 ? '#5eead4' : '#82e8eb', 0.51);
    title += g('Frame ' + (k + 1), wash + draw(k) + control(k), x, y + 52);
  }
  board += layer(role, title);
}
save('14-Role-motion', board, width, 1263);
