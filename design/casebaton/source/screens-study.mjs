import fs from 'node:fs';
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
const img = fs.readFileSync('screen/opening.png').toString('base64');
const bg = layer(
  'Light',
  haze(117, 781, 645, 620, '#67c4ff', 0.65, -15) +
    haze(1316, 701, 638, 610, '#6589ff', 0.5, 18) +
    haze(659, 1150, 691, 454, '#aeecfd', 0.6),
);
const labels = ['Today', 'Theatre lists', 'Earlier offers', 'Bookings', 'Finance', 'Reports', 'Audit log'];
const heading =
  layer(
    'Title',
    mid(720, 197, 'Inside the theatre workspace.', 64, 600, ink, -3.73) +
      mid(
        720,
        247,
        'Explore the screens a team uses to manage an opening, verify a booking and track payment.',
        18,
        435,
        muted,
        -0.43,
      ),
  ) +
  layer(
    'Screen navigation',
    g(
      'Screens',
      r(0, 0, 921, 59, 29, '#eff4fa', '#e2e9f3') +
        r(255, 6, 145, 47, 24, 'white', '#e3e9f4', depth('tiny')) +
        labels
          .map((text, j) =>
            mid([64, 181, 327, 466, 598, 724, 849][j], 35, text, 15.5, 535, j === 2 ? blue : muted, -0.35),
          )
          .join(''),
      259,
      291,
    ),
  );
const browser = layer(
  'Application',
  g(
    'Live example',
    r(0, 0, 1100, 862, 36, 'url(#frost)', '#fff', depth('lift')) +
      r(13, 13, 1074, 836, 23, 'white', '#e0e9f5', depth('soft')) +
      avatar(0, 39, 34, 34) +
      t(86, 57, 'Theatre clerk', 17, 585) +
      rule(212, 39, 212, 65) +
      t(232, 57, 'Monday’s reserve list', 15, 465, muted) +
      t(882, 57, 'Open demo', 15, 550, blue) +
      i('ArrowUpRight', 976, 41, 18, blue) +
      i('Maximize2', 1036, 41, 20, muted) +
      rule(13, 86, 1087, 86) +
      '<image x="15" y="87" width="1070" height="668.75" xlink:href="data:image/png;base64,' +
      img +
      '"/>' +
      rule(13, 757, 1087, 757) +
      t(
        41,
        795,
        'N.D. is ready for an earlier date. The other four cases show why an offer has to wait.',
        17,
        475,
        ink,
        -0.35,
      ) +
      t(41, 824, 'Workspace capture   ·   Fictional records', 14, 445, muted),
    170,
    392,
  ),
);
save('09-Product-screens', bg + head(true) + heading + browser, 1440, 1325);
const rows = [
  ['CB-001', 'REG-0311-01', 'Reconciled'],
  ['CB-002', 'REG-0311-02', 'Payment pending'],
  ['CB-003', 'REG-0311-03', 'Ledger needed'],
  ['CB-004', 'REG-0311-04', 'Cancelled'],
  ['CB-005', 'REG-0311-05', 'Ledger needed'],
];
const register = layer(
  'Register',
  g(
    'Choose a case',
    t(0, 0, 'Wed 11 Mar   ·   Theatre 2', 18, 565, ink, -0.65) +
      rows
        .map(([id, ref, state], j) =>
          g(
            id,
            (j === 1 ? r(0, 0, 526, 66, 13, '#eff5ff', '#c7dcff') : j > 2 ? rule(10, 0, 505, 0) : '') +
              t(15, 39, id, 16, 565) +
              t(112, 39, ref, 15, 445, muted) +
              i(
                j === 0 ? 'CircleCheck' : j === 3 ? 'CircleMinus' : 'Clock3',
                315,
                24,
                18,
                j === 0 ? mint : j === 3 ? muted : '#905418',
              ) +
              t(344, 39, state, 14, 505, j === 0 ? mint : j === 3 ? muted : '#905418') +
              i('ChevronRight', 494, 24, 17, muted),
            0,
            28 + 66 * j,
          ),
        )
        .join(''),
    148,
    257,
  ),
);
const receipt = layer(
  'Payment evidence',
  g(
    'Ledger receipt',
    r(-14, -14, 480, 483, 34, 'url(#frost)', '#fff', depth('lift')) +
      r(0, 0, 452, 455, 22, 'white', line, depth('soft')) +
      i('ReceiptText', 31, 32, 24, blue) +
      t(65, 52, 'CB-002', 20, 600) +
      avatar(7, 381, 25, 43) +
      t(32, 120, 'R18,450.00', 42, 580, ink, -2.34) +
      t(33, 151, 'Awaiting remittance', 15.5, 560, '#905418') +
      rule(31, 178, 421, 178, line, 1.5, 'stroke-dasharray="6 5"') +
      [
        ['Register', 'REG-0311-02'],
        ['Episode', 'EP-7711'],
        ['Ledger', 'LG-30212'],
        ['Payment verified', 'R0.00'],
      ]
        .map(
          ([field, v], j) =>
            t(34, 218 + 40 * j, field, 16, 470, muted) + t(418, 218 + 40 * j, v, 16, 560, ink, -0.45, 'end'),
        )
        .join('') +
      r(30, 373, 392, 51, 13, '#eef5ff') +
      t(48, 404, 'Open the finance demo', 15, 550, blue) +
      i('ArrowUpRight', 382, 390, 18, blue),
    768,
    188,
  ),
);
save(
  '10-Register',
  layer('Light', haze(1127, 461, 547, 375, '#6dccf8', 0.47) + haze(1180, 113, 425, 382, '#8b9dff', 0.35)) +
    layer(
      'Title',
      mid(720, 91, 'Which operations have been paid for?', 48, 600, ink, -2.55) +
        mid(
          720,
          139,
          'Select a register entry to see how much the finance team can verify.',
          18,
          420,
          muted,
          -0.4,
        ),
    ) +
    register +
    receipt,
  1440,
  724,
);
