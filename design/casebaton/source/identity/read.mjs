import { markAt, duration } from './mark.mjs';
import { jump, position } from '../app/flow.mjs';
import example from '../app/example.mjs';
const $ = (id) => document.getElementById(id);
const t = (id, copy) => ($(id).textContent = copy);
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let frame;
function play() {
  cancelAnimationFrame(frame);
  const start = performance.now();
  function advance(now) {
    const s = Math.max(0, (now - start) / 1000);
    const shape = markAt(s, reduce.matches);
    for (const [id, part] of Object.entries(shape)) {
      $(id).setAttribute('transform', 'translate(' + part.x + ' 0)');
      $(id).setAttribute('opacity', part.opacity);
    }
    const moving = s < duration && !reduce.matches;
    $('exchange').dataset.phase = moving ? 'passing' : 'still';
    if (moving) frame = requestAnimationFrame(advance);
  }
  advance(start);
}
$('replay').addEventListener('click', play);
reduce.addEventListener('change', play);
play();

function group(key, initial, paint) {
  const buttons = Array.from(document.querySelectorAll('[data-' + key + ']'));
  function select(value) {
    for (const b of buttons) b.setAttribute('aria-pressed', b.dataset[key] === value);
    paint(value);
  }
  for (const b of buttons) b.addEventListener('click', () => select(b.dataset[key]));
  select(initial);
}
function file(id, data, name) {
  const a = $(id);
  a.download = 'CaseBaton-' + name;
  a.href = data;
}
let format = 'signature',
  tone = 'ink';
const title = (s) => s[0].toUpperCase() + s.slice(1);
function proof() {
  const key = format + '-' + tone;
  $('logo-stage').className = tone;
  $('proof').dataset.art = format;
  $('proof').src = BOOK.logos[key].svg;
  $('proof').alt = 'CaseBaton ' + format + ' in ' + tone;
  t('art-spec', (format === 'symbol' ? 'Symbol' : 'Full logo') + ' · ' + title(tone));
  for (const ext of ['svg', 'png']) file('get-' + ext, BOOK.logos[key][ext], key + '.' + ext);
}
group('tone', tone, (v) => {
  tone = v;
  proof();
});
group('format', format, (v) => {
  format = v;
  proof();
});
group('pigment', 'ink', (key) => {
  const { hex, name, note, ink, paper } = BOOK.palette[key];
  t('pigment-id', name + '  ·  ' + hex);
  t('pigment-description', note);
  t('ink-ratio', ink + ' : 1');
  t('paper-ratio', paper + ' : 1');
  for (const [className, ratio] of [
    ['chip-ink', ink],
    ['chip-paper', paper],
  ]) {
    const chip = document.querySelector('.' + className);
    chip.style.backgroundColor = hex;
    chip.dataset.sample = ratio >= 4.5 ? 'Aa' : '';
    chip.setAttribute('aria-hidden', 'true');
    chip.textContent = '';
  }
});
group('plate', 'pass', (key) => {
  const { data, alt, caption } = BOOK.plates[key];
  $('plate-art').src = data;
  $('plate-art').alt = alt;
  t('plate-note', caption);
  file('print-download', data, key + '.webp');
});

const labels = {
  open: 'Open slot',
  current: 'Booked',
  held: 'On hold',
  booked: 'Confirmed',
  released: 'Released',
};
const states = [
  [2, 'thandi', 'Offer the earlier date to N.D.'],
  [3, 'sipho', 'Check both dates against the hospital record.'],
  [4, 'thandi', 'Check permission, then confirm Monday with N.D.'],
];
function moment(value) {
  const [index, who, job] = states[Number(value)];
  const dates = position(jump(index));
  for (const day of ['wed', 'mon']) {
    t(day, labels[dates[day]]);
    $(day).dataset.status = dates[day];
  }
  $('portrait').style.backgroundPosition = (who === 'thandi' ? '0' : '100%') + ' 0';
  t('owner-name', example.persons[who].name + ' · ' + example.persons[who].title);
  t('instruction', job);
}
group('moment', '0', moment);
// Print a stable snapshot regardless of which samples are currently selected.
const reset = [];
window.addEventListener('beforeprint', () => {
  for (const [key, value] of Object.entries({ format: 'signature', tone: 'ink', moment: '1' })) {
    reset.push(document.querySelector('[data-' + key + '][aria-pressed=true]'));
    document.querySelector('[data-' + key + '="' + value + '"]').click();
  }
});
window.addEventListener('afterprint', () => {
  for (const button of reset.splice(0)) button?.click();
});
