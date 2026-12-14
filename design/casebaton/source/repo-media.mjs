import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
const design = resolve(process.env.DESIGN || '..');
const kit = join(design, 'repository', '.github'),
  media = join(kit, 'media');
mkdirSync(media, { recursive: true });
const source = process.argv[2];
if (source) copyFileSync(join(source, 'report-1280.png'), join(kit, 'staff-report.png'));
copyFileSync(join(design, 'film', 'CaseBaton.vtt'), join(media, 'overview.vtt'));
const script = JSON.parse(readFileSync('movie/copy.json', 'utf8'));
const timing = JSON.parse(readFileSync('movie/timing.json', 'utf8'));
const stamp = (s) =>
  String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const transcript = [
  '# A change to Monday’s list',
  'CaseBaton · 50 seconds · Fictional records · Synthetic narration',
  ...script.flatMap((s, i) => ['## ' + stamp(timing.scenes[i].start) + ' · ' + s.chapter, s.lines.join(' ')]),
  '[Open the clerk demo](https://demo.casebaton.com/clerk)',
];
writeFileSync(join(media, 'transcript.md'), transcript.join('\n\n') + '\n');
const credits = `# CaseBaton media

The clerk’s Today screen and reserve list come from the fictional workspace. The staff report comes from a separate signed-in browser rehearsal with synthetic data. Its figures describe that test run. They do not measure a hospital’s results.

The banner and [50-second overview](media/overview.mp4) illustrate how a change to a theatre list works. The handoff illustration and the fictional staff portraits were created with OpenAI ImageGen. The narration uses [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) with the bf_emma voice. The score was composed for this demonstration.

[English captions](media/overview.vtt) · [Transcript](media/transcript.md)

The artwork uses [Inter](https://rsms.me/inter/) and [Newsreader](https://github.com/productiontype/Newsreader) under the [SIL Open Font License](https://openfontlicense.org/). The interface uses [Lucide](https://lucide.dev/license) icons under the following notices.

`;
const notice = readFileSync('node_modules/lucide/LICENSE', 'utf8').trim();
writeFileSync(join(kit, 'media-credits.md'), credits + '~~~~text\n' + notice + '\n~~~~\n');
