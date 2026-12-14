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
import { head, buttons, tag, team } from './boards.mjs';
const border = '#e7edf4';
const table = [
  [
    ['Available', '08:00 – 08:45', 'open'],
    ['CB-015  ·  Z.M.', '08:45 – 09:30', 'normal'],
    ['CB-031  ·  L.K.', '09:30 – 10:15', 'waiting'],
    ['CB-019  ·  P.S.', '10:15 – 11:00', 'waiting'],
  ],
  [
    ['CB-027  ·  M.V.', '08:00 – 08:45', 'waiting'],
    ['CB-033  ·  S.G.', '08:45 – 09:30', 'normal'],
    ['CB-034  ·  H.K.', '09:30 – 10:15', 'normal'],
    ['CB-037  ·  A.M.', '10:15 – 11:15', 'normal'],
  ],
  [
    ['CB-029  ·  E.F.', '08:00 – 08:45', 'waiting'],
    ['CB-030  ·  C.O.', '08:45 – 09:30', 'normal'],
    ['CB-032  ·  B.N.', '09:30 – 10:30', 'waiting'],
    ['CB-024  ·  N.D.', '10:30 – 11:15', 'match'],
  ],
];
const palettes = {
  open: ['#eff5ff', '#1559ed', '#1042d3'],
  normal: ['#ecf3ff', '#85aefa', '#264b89'],
  waiting: ['#fff6e8', '#f4b756', '#865111'],
  match: ['#e4f9f2', '#18ad81', '#007152'],
};
const items = (w = 220, n = 0, h = 70) =>
  table[n]
    .map(([name, timing, style], j) => {
      const [bg, a, text] = palettes[style],
        y = j * h + (j === 3 && n === 2 ? h / 3 : 0),
        height = h * ((n === 2 && j === 2) || (n === 1 && j === 3) ? 4 / 3 : 1) - 7;
      return g(
        name,
        r(
          0,
          0,
          w,
          height,
          9,
          bg,
          style === 'open' ? a : 'none',
          style === 'open' ? 'stroke-width="1.5" stroke-dasharray="6 4"' : '',
        ) +
          (style === 'open'
            ? r(0, 0, w, height, 9, 'url(#stripe)') +
              i('CirclePlus', 13, 12, 16, a) +
              t(36, 26, 'Open slot', 14, 595, text) +
              i('ArrowUpRight', w - 31, 12, 17, a)
            : r(0, 9, 3, height - 18, 1.5, a) +
              t(14, 25, name, 14, 595, text, -0.42) +
              i(
                style === 'waiting' ? 'Clock3' : style === 'match' ? 'CircleCheck' : 'CalendarCheck2',
                w - 28,
                12,
                15,
                text,
              )) +
          t(14, 46, timing, 12.5, 460, text),
        0,
        y,
      );
    })
    .join('');
const grid = () =>
  g(
    'Operating lists',
    r(0, 0, 646, 394, 14, 'white', border) +
      rule(0, 80, 646, 80, border) +
      ['08:00', '08:45', '09:30', '10:15', '11:00']
        .map(
          (v, j) =>
            t(11, 100 + j * 72, v, 11.6, 470, muted) + rule(63, 80 + j * 72, 645, 80 + j * 72, border),
        )
        .join('') +
      ['Mon 16', 'Tue 17', 'Wed 18']
        .map((d, j) =>
          g(
            d,
            rule(0, 0, 0, 394, border) +
              t(15, 30, d, 16, 580, j === 0 ? blue : ink, -0.58) +
              avatar(j === 1 ? 5 : 3, 14, 41, 24) +
              t(44, 58, j === 1 ? 'Dr A. Naidoo' : 'Dr L. Botha', 13, 460, muted) +
              g('Appointments', items(181, j, 72), 7, 84),
            63 + j * 194,
            0,
          ),
        )
        .join(''),
  );
const match = (w = 336) =>
  g(
    'Candidate review',
    t(0, 22, 'Who can take this slot?', 21, 600, ink, -0.8) +
      t(0, 48, 'Mon 16 Mar, 08:00   ·   45 minutes', 14, 440, muted, -0.4) +
      team
        .map(([name, id, reason], n) => {
          const style = n == 0 ? mint : n === 4 ? muted : '#92520c',
            sym = n === 0 ? 'CircleCheck' : n === 4 ? 'CircleMinus' : 'Clock3';
          return g(
            id,
            (n === 0
              ? r(-1, 0, w + 2, 53, 11, '#f1fcf8', '#b8ead9')
              : n > 1
                ? rule(9, 0, w - 5, 0, border)
                : '') +
              t(12, 32, id, 14.5, 575, ink, -0.35) +
              t(79, 32, name, 14, 470, muted) +
              i(sym, w - 157, 19, 16, style, 2) +
              t(w - 135, 32, reason, 13.5, 530, style, -0.22) +
              i('ChevronRight', w - 27, 20, 15, muted),
            0,
            70 + 52 * n,
          );
        })
        .join('') +
      r(0, 351, w, 43, 12, 'url(#primary)', '#0d4ae1', depth('action')) +
      mid(w / 2 - 11, 378, 'Review offer for N.D.', 15, 540, 'white') +
      i('ArrowRight', w / 2 + 73, 364, 17, 'white'),
  );
const header = (w) =>
  g(
    'Calendar header',
    r(27, 21, 39, 39, 11, '#edf4ff') +
      i('CalendarDays', 36, 30, 21, blue) +
      t(80, 48, 'Theatre 2', 21, 600, ink, -0.87) +
      rule(190, 28, 190, 54) +
      t(211, 47, '16 – 18 March 2026', 16, 500, '#44526b', -0.38) +
      stack([0, 1, 2], w - 319, 23, 34) +
      t(w - 218, 45, 'Theatre team', 13, 520, muted) +
      rule(w - 113, 28, w - 113, 52) +
      i('RotateCcw', w - 93, 32, 17, muted) +
      i('Maximize2', w - 49, 32, 17, muted) +
      rule(0, 80, w, 80),
  );
const progress = (w = 1100) =>
  g(
    'Five moments',
    rule(0, 0, w, 0, border) +
      i('CirclePlay', 29, 18, 22, blue) +
      t(63, 34, 'Play walkthrough', 14, 560, blue) +
      ['Opening', 'Readiness', 'Offer', 'Hospital check', 'Callback']
        .map((title, n) =>
          g(
            title,
            r(0, 4, 6, 6, 3, n === 0 ? blue : '#cad3e3') +
              t(14, 12, title, 13.5, 520, n === 0 ? blue : muted),
            [351, 465, 591, 688, 844][n],
            21,
          ),
        )
        .join('') +
      t(w - 29, 34, '01 / 05', 12.5, 540, muted, -0.14, 'end'),
  );
const surface = (w, h) =>
  r(-13, -13, w + 26, h + 26, 36, 'url(#frost)', '#ffffff', depth('lift')) +
  r(0, 0, w, h, 23, 'white', '#d3e0ee', depth('soft'));
const desk = () =>
  g(
    'Daybook',
    surface(1100, 581) +
      header(1100) +
      g('Sessions', grid(), 28, 105) +
      rule(702, 80, 702, 524, border) +
      g('Offer review', match(340), 731, 105) +
      g('Chapters', progress(), 0, 524),
  );
const open = layer(
  'Title and actions',
  mid(720, 198, 'Fill open theatre slots with', 72, 595, ink, -4.15) +
    mid(720, 272, 'patients who are ready.', 72, 595, ink, -4.15) +
    mid(
      720,
      323,
      'CaseBaton helps cataract teams offer earlier dates, check the hospital',
      18,
      420,
      muted,
      -0.35,
    ) +
    mid(
      720,
      350,
      'booking and follow up with both patients when a case is cancelled.',
      18,
      420,
      muted,
      -0.35,
    ) +
    buttons(540, 384),
);
const field =
  light(-40, -80) +
  haze(1330, 520, 360, 295, '#67e3ea', 0.28, -42) +
  haze(330, 930, 563, 430, '#2054fc', 0.52) +
  haze(70, 126, 444, 297, '#e4fcfa', 0.61);
save(
  '03-Theatre-2',
  layer('Colour', field) +
    head(true) +
    open +
    layer('Interactive list', g('CaseBaton preview', desk(), 170, 500)) +
    layer('Caption', mid(720, 1133, 'Interactive example   ·   Fictional records', 13, 460, muted)),
  1440,
  1170,
);
const top =
  r(15, 14, 360, 56, 28, '#112038', '#102039', depth('soft')) +
  brand(33, 29, 0.8, 'white') +
  t(242, 47, 'Book a demo', 12, 540, 'white') +
  i('Menu', 333, 33, 19, 'white');
const heading =
  ['Fill open theatre', 'slots with patients', 'who are ready.']
    .map((line, j) => mid(195, 147 + j * 45, line, 41, 590, ink, -2.38))
    .join('') +
  [
    'CaseBaton helps cataract teams offer',
    'earlier dates, verify hospital bookings',
    'and follow up with both patients.',
  ]
    .map((line, j) => mid(195, 278 + j * 23, line, 16, 420, muted, -0.32))
    .join('') +
  g('Phone actions', buttons(0, 0), 26, 351, 0.94);
const phone =
  surface(332, 527) +
  i('CalendarDays', 16, 19, 18, blue) +
  t(42, 34, 'Theatre 2', 17, 620, ink, -0.6) +
  stack([0, 1, 2], 203, 14, 28) +
  i('Maximize2', 296, 19, 16, muted) +
  rule(0, 56, 332, 56) +
  r(17, 74, 298, 67, 10, '#eef5ff', blue, 'stroke-width="1.25" stroke-dasharray="5 4"') +
  r(17, 74, 298, 67, 10, 'url(#stripe)') +
  t(30, 101, 'Mon 16 Mar  ·  08:00', 16, 600, blue, -0.55) +
  t(30, 123, 'Open for 45 minutes', 13, 455, '#2356b0') +
  avatar(3, 263, 90, 34) +
  g(
    'Phone queue',
    t(0, 12, 'Who can take this slot?', 18, 600, ink, -0.62) +
      team
        .map(([nm, id, why], j) =>
          g(
            id,
            (j ? rule(0, 0, 300, 0) : '') +
              t(0, 30, id, 14, 560) +
              t(65, 30, nm, 14, 430, muted) +
              i(
                j === 0 ? 'CircleCheck' : j === 4 ? 'CircleMinus' : 'Clock3',
                145,
                17,
                16,
                j === 0 ? mint : j === 4 ? muted : '#8a551a',
              ) +
              t(168, 30, why, 13, 500, j === 0 ? mint : j === 4 ? muted : '#8a551a') +
              i('ChevronRight', 283, 17, 16, muted),
            0,
            26 + j * 48,
          ),
        )
        .join('') +
      r(0, 276, 298, 46, 12, 'url(#primary)') +
      mid(149, 304, 'Review offer for N.D.', 15, 560, 'white'),
    17,
    166,
  );
save(
  '04-Phone',
  layer(
    'Edge light',
    haze(369, 96, 192, 216, '#abebff', 0.35) +
      haze(20, 586, 330, 237, '#37c5f3', 0.55) +
      haze(375, 580, 183, 270, '#1c4dff', 0.6) +
      haze(184, 848, 348, 466, '#a1d4ff', 0.81),
  ) +
    layer('Navigation', top) +
    layer('Headline', heading) +
    layer('Phone preview', g('Opening and five callbacks', phone, 29, 457)),
  390,
  1045,
);
