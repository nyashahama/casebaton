// Continue the first nine Inkscape plates. All three public illustrations
// are a single print with optical spacing for each crop.
import {
  start,
  wrap,
  add,
  path,
  rect,
  dot,
  get,
  display,
  text,
  layer,
  vignette,
  save,
  ink,
  paper,
  slate,
  line,
  language,
} from './studies/studies.mjs';
import { studies } from './studies/letters.mjs';

language('Drawing the handoff', 'Symbol studies', 1440, 1008);
for (const [i, study] of studies.entries()) {
  const active = i === 6;
  const x = 96 + (i % 4) * 316,
    y = 146 + Math.floor(i / 4) * 277;
  const id = String(i + 1).padStart(2, '0');
  add(
    layer(
      'Symbol ' + id,
      wrap(
        x,
        y,
        rect(0, 0, 299, 259, active ? ink : paper, 7, active ? ink : line) +
          text(21, 32, id, 15, 520, active ? paper : slate) +
          wrap(93, 74, active ? study.inner.replaceAll(ink, paper) : study.inner, 1.16) +
          (active ? text(275, 232, 'Exchange', 15, 530, paper, -0.38, 'end') : ''),
      ),
    ),
  );
}
save('10-Symbols', 1440, 1008);

const signature = (x, y, w) =>
  wrap(x, y, wrap(0, 0, get(6, 'inner'), 0.45) + wrap(55, 5, get(6, 'word')), w / 289);
const board = (w, h) => {
  start();
  add(layer('Paper', rect(0, 0, w, h, paper)));
};
const hands = (x, y, w) => add(layer('Etching', vignette('pass', x, y, w, w / 2)));

board(1660, 505);
add(layer('Name', signature(86, 85, 310)));
add(layer('Title', display(82, 279, 'Elective theatre', 94) + display(82, 379, 'coordination.', 103, true)));
hands(839, 65, 739);
save('11-Repository', 1660, 505);

board(800, 454);
add(layer('Name', signature(42, 69, 309)));
add(layer('Title', display(40, 241, 'Elective theatre', 57) + display(40, 310, 'coordination.', 63, true)));
hands(419, 126, 353);
save('12-Repository-phone', 800, 454);

board(1280, 640);
add(layer('Name', signature(69, 76, 288)));
add(
  layer(
    'Purpose',
    display(65, 282, 'A theatre', 90) +
      display(64, 369, 'slot opens.', 90) +
      display(66, 465, 'Who gets', 89, true) +
      display(66, 552, 'the call?', 89, true),
  ),
);
hands(574, 143, 656);
add(
  layer(
    'Dates',
    path('M624 197H708V371', slate, 1.35, 'stroke-dasharray="1 4"') +
      dot(708, 371, 5, ink, paper) +
      text(625, 145, 'Wed 18 · 10:30', 20, 455, slate) +
      text(625, 177, 'Booked', 22, 580) +
      path('M1010 268V438H1167', slate, 1.35, 'stroke-dasharray="1 4"') +
      dot(1010, 268, 5, ink, paper) +
      text(1029, 386, 'Mon 16 · 08:00', 20, 455, slate) +
      text(1029, 418, 'Open slot', 22, 580),
  ),
);
add(
  layer(
    'Colophon',
    path('M611 517H1212', line, 1.4) +
      text(611, 557, 'Elective theatre coordination', 21, 520, ink) +
      text(1212, 557, 'casebaton.com', 21, 520, ink, -0.5, 'end'),
  ),
);
save('13-Social', 1280, 640);

// A5 cover of the walkthrough handout. The same master informs the tabletop study.
board(1000, 1419);
add(layer('Header', signature(80, 80, 344) + path('M80 197H920', '#b6c6bb', 1.5)));
add(layer('Book title', display(73, 386, 'Before', 150) + display(73, 531, 'the list.', 157, true)));
add(layer('Theatre 2', vignette('theatre', 36, 596, 928, 619)));
add(
  layer(
    'Imprint',
    path('M80 1263H920', '#b6c6bb', 1.5) +
      text(80, 1334, 'A theatre team walkthrough', 32, 520, ink, -0.83) +
      text(919, 1334, '45 min', 32, 520, ink, -0.7, 'end'),
  ),
);
save('14-Before-the-list', 1000, 1419);
