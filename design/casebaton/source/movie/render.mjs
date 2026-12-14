/** Static film study, poster and offline master. Run from the source folder. */
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const read = (p) => fs.readFileSync(p, 'utf8');
const board = process.argv.includes('--board');
const design = resolve(process.env.DESIGN || '..'),
  films = join(design, 'film');
fs.mkdirSync(films, { recursive: true });
const timing = JSON.parse(read('movie/timing.json'));
const { outputFiles } = await build({
  entryPoints: ['movie/scenes.jsx'],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  jsxFactory: 'h',
  jsxFragment: 'Fragment',
  write: false,
  minify: true,
});
const binary = (name, type) =>
  'data:' + type + ';base64,' + fs.readFileSync(join(design, 'assets', name)).toString('base64');
const css = ['app/00-ui.css', 'app/10-desk.css', 'movie/film.css']
  .map(read)
  .join('\n')
  .replaceAll('local-inter', binary('inter.woff2', 'font/woff2'))
  .replaceAll('local-newsreader-roman', binary('newsreader.woff2', 'font/woff2'))
  .replaceAll('local-newsreader-italic', binary('newsreader-italic.woff2', 'font/woff2'))
  .replaceAll('local-signature', binary('../identity/logo/signature-ink.svg', 'image/svg+xml'))
  .replaceAll('local-hands', binary('pass.webp', 'image/webp'))
  .replaceAll('local-staff', binary('staff.webp', 'image/webp'));
const html =
  '<!doctype html><meta charset="utf-8"><style>' +
  css +
  '</style><div id="root"></div><script>' +
  outputFiles[0].text.replace(/<\/script/gi, '<\\/script') +
  '</script>';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--disable-dev-shm-usage', '--force-color-profile=srgb', '--hide-scrollbars'],
});
const frame = await browser.newPage({
  viewport: { width: 1440, height: 810 },
  deviceScaleFactor: 4 / 3,
  reducedMotion: 'reduce',
  offline: true,
});
const failures = [];
frame.on('pageerror', (e) => {
  failures.push(e.message.slice(0, 144));
  console.error(e.message.slice(0, 144));
});
const seek = (t) => frame.evaluate((t) => window.seekFilm(t), t);
const frameRange = async () =>
  frame.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))));
try {
  await frame.setContent(html);
  await frame.evaluate(() => document.fonts.ready);
  await frameRange();
  await frame.waitForSelector('.fc-event');
  const inspect = async (second) => {
    await seek(second);
    await frameRange();
    const values = await frame.evaluate(() => {
      const bounds = (sel) => document.querySelector(sel).getBoundingClientRect(),
        a = bounds('.appointment.open'),
        b = bounds('.slot-highlight'),
        c = bounds('[data-ref="CB-024"]'),
        d = bounds('.week');
      return {
        slot: [a.x - b.x, a.y - b.y, a.width - b.width, a.height - b.height].map(Math.round),
        last: Math.round(d.bottom - c.bottom),
      };
    });
    console.log('First scene geometry', values);
    assert.ok(
      values.slot.every((delta) => Math.abs(delta) <= 3) && values.last >= 2,
      'Incorrect calendar layout in opening shot',
    );
  };
  await inspect(0.75);
  await inspect(4.98);
  if (board) {
    const samples = [];
    for (const [i, scene] of timing.scenes.entries()) {
      const t = scene.start + scene.duration * 0.831;
      await seek(t);
      await frameRange();
      const err = await frame.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.film-paper, .evidence-column, .week-stage, .person-line, .floating-call',
          ),
        ]
          .filter((n) => {
            const r = n.getBoundingClientRect();
            return r.left < -0.1 || r.right > 1441 || r.bottom > 721 || r.top < 175;
          })
          .map((n) => n.className),
      );
      console.log('Scene', i + 1, err.length ? 'measure ' + err.join(', ') : 'within picture');
      assert.deepEqual(err, [], 'Keep the camera and typography inside the picture');
      const shot = await frame.screenshot({ type: 'png' });
      samples.push(shot.toString('base64'));
      if (i === 0) await frame.screenshot({ type: 'jpeg', quality: 96, path: join(films, 'Poster.jpg') });
    }
    const sheet = await browser.newPage({ viewport: { width: 1440, height: 892 } });
    await sheet.setContent(
      '<meta charset="utf-8"><style>body{display:grid;grid-template-columns:repeat(3,1fr);margin:18px;gap:18px;background:#e4ede5;font:500 15px sans-serif;color:#09362e}img{width:100%;border-radius:10px}span{display:block;margin:8px 0 3px}</style>' +
        samples
          .map(
            (s, j) =>
              '<div><img src="data:image/png;base64,' +
              s +
              '"><span>0' +
              (j + 1) +
              '  ' +
              timing.scenes[j].chapter +
              '</span></div>',
          )
          .join(''),
    );
    await sheet.screenshot({ path: join(design, 'review/13-Storyboard.png'), fullPage: true });
    await sheet.close();
  } else {
    const lines = [
      ';FFMETADATA1',
      'title=CaseBaton | A change to Monday’s list',
      'artist=CaseBaton',
      'comment=Illustrated workflow. Fictional records and staff. Synthetic narration.',
    ];
    timing.scenes.forEach((s, j) =>
      lines.push(
        '[CHAPTER]',
        'TIMEBASE=1/1000',
        'START=' + Math.round(s.start * 1000),
        'END=' + Math.round((timing.scenes[j + 1]?.start ?? timing.seconds) * 1000),
        'title=' + s.chapter,
      ),
    );
    fs.writeFileSync('movie/chapters.txt', lines.join('\n') + '\n');
    const command = [
      '-y',
      '-v',
      'error',
      '-threads',
      '2',
      '-framerate',
      String(timing.rate),
      '-f',
      'image2pipe',
      '-i',
      'pipe:0',
      '-i',
      'movie/mix.wav',
      '-i',
      join(films, 'CaseBaton.vtt'),
      '-i',
      'movie/chapters.txt',
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-map',
      '2:s:0',
      '-map_chapters',
      '3',
      '-map_metadata',
      '3',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-threads',
      '3',
      '-crf',
      '16',
      '-profile:v',
      'high',
      '-g',
      '60',
      '-vf',
      'scale=out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p',
      '-colorspace',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_primaries',
      'bt709',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-b:a',
      '160k',
      '-metadata:s:a:0',
      'language=eng',
      '-c:s',
      'mov_text',
      '-metadata:s:s:0',
      'language=eng',
      '-metadata:s:s:0',
      'title=English',
      '-disposition:s:0',
      '0',
      '-movflags',
      '+faststart',
      'movie/rendering.mp4',
    ];
    const enc = spawn('ffmpeg', command, { stdio: ['pipe', 'ignore', 'inherit'] });
    const ended = once(enc, 'exit');
    const cd = await frame.context().newCDPSession(frame);
    const start = Date.now();
    try {
      for (let index = 0; index < timing.frames; index++) {
        await seek(index / timing.rate);
        const { data } = await cd.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          optimizeForSpeed: true,
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: 1440, height: 810, scale: 4 / 3 },
        });
        const buf = Buffer.from(data, 'base64');
        if (index === 0) {
          assert.equal(buf.readUInt32BE(16), 1920);
          assert.equal(buf.readUInt32BE(20), 1080);
        }
        if (!enc.stdin.write(buf)) await once(enc.stdin, 'drain');
        if (index % 120 === 0)
          console.log(
            index,
            '/',
            timing.frames,
            'frames,',
            Math.round((Date.now() - start) / 1000),
            'seconds elapsed',
          );
      }
    } finally {
      enc.stdin.end();
    }
    const [code] = await ended;
    assert.equal(code, 0);
    fs.copyFileSync('movie/rendering.mp4', join(films, 'CaseBaton.mp4'));
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
