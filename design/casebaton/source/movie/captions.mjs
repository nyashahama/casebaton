import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const out = resolve(process.env.DESIGN || '..', 'film', 'CaseBaton.vtt');
const lines = [
  ['00:00:00.395', '00:00:03.136', 'A patient gives up|Monday’s eight o’clock slot.'],
  ['00:00:03.201', '00:00:05.721', 'That leaves forty-five minutes|free in theatre.'],
  ['00:00:06.126', '00:00:09.124', 'CaseBaton keeps the first patient’s|follow-up open.'],
  ['00:00:09.189', '00:00:12.894', 'Of five people on the reserve list,|only one is ready for Monday.'],
  [
    '00:00:13.299',
    '00:00:17.334',
    'The clerk can see who checked the|procedure, anaesthesia, funding and lens.',
  ],
  ['00:00:17.739', '00:00:19.768', 'The clerk offers the earlier date.'],
  ['00:00:19.833', '00:00:22.483', 'If the patient declines,|Wednesday stays booked.'],
  [
    '00:00:22.888',
    '00:00:27.298',
    'If they accept, CaseBaton holds both|places while the hospital makes the change.',
  ],
  ['00:00:27.704', '00:00:30.260', 'The hospital bookings team|checks Monday’s booking,'],
  ['00:00:30.260', '00:00:32.712', 'Wednesday’s release,|and the link between them.'],
  ['00:00:33.117', '00:00:35.574', 'Now the theatre team can confirm Monday.'],
  ['00:00:35.639', '00:00:38.635', 'The patient who cancelled still needs|a call and a new date.'],
  ['00:00:39.040', '00:00:41.132', 'One patient had surgery sooner.'],
  [
    '00:00:41.197',
    '00:00:45.450',
    'To count a second operation, the team|checks Wednesday’s theatre register.',
  ],
  ['00:00:45.855', '00:00:48.842', 'Open the demo and explore the list|with your theatre team.'],
];
const script = JSON.parse(readFileSync('movie/copy.json', 'utf-8'))
  .flatMap((s) => s.lines)
  .join(' ');
assert.equal(
  lines
    .map((l) => l[2])
    .join(' ')
    .replaceAll('|', ' '),
  script,
);
const long = Math.max(...lines.flatMap((l) => l[2].split('|')).map((s) => s.length));
assert.ok(long <= 43);
writeFileSync(
  out,
  'WEBVTT\n\n' +
    lines.map(([start, end, line]) => start + ' --> ' + end + '\n' + line.replace('|', '\n')).join('\n\n') +
    '\n',
);
console.log('Synced captions', lines.length, 'longest line', long);
