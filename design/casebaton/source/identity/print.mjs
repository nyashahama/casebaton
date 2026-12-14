import { execFileSync } from 'node:child_process';
import { launch, isolated, frames, root } from '../test/preview.mjs';
import { readFileSync as read } from 'node:fs';
import assert from 'node:assert/strict';

const template = (f) => read('identity/' + f, 'utf8');
const asset = (f) => read(root + '/' + f);
const uri = (f, type) => 'data:' + type + ';base64,' + asset(f).toString('base64');
// Chrome stores a WebP in a PDF as raw pixels. Supply full-resolution JPEG
// equivalents only for press output. This keeps text and linework as vectors.
const prints = new Map();
function paperImages(html) {
  return html.replace(/data:image\/webp;base64,[A-Za-z0-9+\/=]+/g, (source) => {
    if (!prints.has(source)) {
      const encoded = execFileSync(
        'ffmpeg',
        [
          '-nostdin',
          '-threads',
          '1',
          '-v',
          'error',
          '-i',
          'pipe:0',
          '-frames:v',
          '1',
          '-q:v',
          '2',
          '-pix_fmt',
          'yuvj444p',
          '-c:v',
          'mjpeg',
          '-threads',
          '1',
          '-f',
          'image2pipe',
          'pipe:1',
        ],
        { input: Buffer.from(source.split(',')[1], 'base64'), maxBuffer: 5 * 1024 * 1024 },
      );
      prints.set(source, 'data:image/jpeg;base64,' + encoded.toString('base64'));
    }
    return prints.get(source);
  });
}
const elements = {
  logo: uri('identity/logo/signature-ink.svg', 'image/svg+xml'),
  cover: asset('identity/drawings/14-Before-the-list.svg').toString(),
  fonts: template('book.css')
    .split(':root')[0]
    .replace(/local-font-([a-z-]+)/g, (_, name) => uri('assets/' + name + '.woff2', 'font/woff2')),
  ...Object.fromEntries(
    ['pass', 'receiver', 'ledger'].map((x) => [x, uri('assets/' + x + '.webp', 'image/webp')]),
  ),
};
const browser = await launch();
try {
  for (const [name, count] of [
    ['Before-the-list', 4],
    ['CaseBaton-Identity', 7],
  ]) {
    const book = count === 7;
    const { page: p, done } = await isolated(browser, {
      viewport: book ? { width: 1280, height: 820 } : { width: 560, height: 794 },
      reducedMotion: 'reduce',
    });
    await p.emulateMedia({ media: 'print' });
    const raw = book
      ? asset('Identity.html').toString()
      : template('handout.html').replace(/\[\[([a-z]+)\]\]/g, (_, name) => elements[name]);
    await p.setContent(paperImages(raw));
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await frames(p);
    const measures = await p.evaluate(() => {
      const box = (n) => n.getBoundingClientRect();
      return [...document.querySelectorAll('article, main section')].map((el) => {
        const base = box(el),
          last = el.querySelector('footer, .first-line, .last-line');
        const edge = last ? box(last).top : base.bottom;
        const bounds = [
          ...el.querySelectorAll(
            'h1,h2,h3,p,.row,.task,.intro,.rule,.steps,.plate-set,.art-shelf,.logo-size,.type-sample,.booklet,.cover,.end-note',
          ),
        ]
          .map(box)
          .filter((r) => r.width > 0)
          .map((r) => r.bottom);
        const clearance = bounds.length ? Math.floor(edge - Math.max(...bounds)) : null;
        return {
          pageHeight: Math.round(base.height),
          overflow: Math.round(el.scrollWidth - el.clientWidth),
          clearance,
        };
      });
    });
    console.log(name, JSON.stringify(measures));
    assert.equal(measures.length, count);
    await p.pdf({
      path: root + '/' + name + '.pdf',
      tagged: true,
      outline: true,
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
    });
    await done();
    assert.ok(
      measures.every((m) => m.overflow === 0 && (m.clearance === null || m.clearance >= 14)),
      'Check the last paragraph and footer',
    );
  }
} finally {
  await browser.close();
}
