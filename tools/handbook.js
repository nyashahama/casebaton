const mobileContents = document.querySelector('.mobile');
mobileContents.addEventListener('click', event => {
  if (event.target.closest('a')) mobileContents.open = false;
});
const chapterLinks = new Map([...document.querySelectorAll('.rail nav a')].map(link => [link.hash.slice(1), link]));
function highlightChapter(id) {
  chapterLinks.forEach((link, key) => {
    if (key === id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
if ('IntersectionObserver' in window) {
  const chapters = [...document.querySelectorAll('main article')];
  // Follow the chapter at a reading line one quarter of the way down the viewport.
  const observer = new IntersectionObserver(() => {
    const readingLine = document.documentElement.clientHeight / 4;
    const current = chapters.find(chapter => chapter.getBoundingClientRect().bottom > readingLine);
    if (current) highlightChapter(current.id);
  }, {rootMargin: '-25% 0px -75% 0px'});
  chapters.forEach(chapter => observer.observe(chapter));
}
const readback = document.querySelector('[data-readback]');
if (readback) {
  const rows = [...readback.querySelectorAll('tbody tr')].map(row =>
    [...row.cells].map(cell => cell.textContent.trim()));
  const prompts = ['Move committed', 'Move definitively refused', 'Inconsistent bookings', 'No conclusive result', 'Different final arrangement'];
  const controls = document.createElement('div');
  controls.className = 'outcome-controls';
  controls.innerHTML = '<label for="readback-choice">Explore a hospital readback</label><select id="readback-choice"></select><div class="readback-result" aria-live="polite"></div><button type="button" aria-expanded="false" aria-controls="readback-table">Show all outcomes</button>';
  const select = controls.querySelector('select');
  rows.forEach((row, index) => select.add(new Option(prompts[index] || row[0], String(index))));
  const result = controls.querySelector('.readback-result');
  function showRow() {
    result.replaceChildren();
    rows[select.selectedIndex].forEach((entry, index) => {
      const line = document.createElement('p');
      const label = document.createElement('small');
      label.textContent = ['Hospital evidence', 'Recorded state', 'Next action'][index];
      line.append(label, document.createTextNode(entry));
      result.append(line);
    });
  }
  select.selectedIndex = 3;
  showRow();
  select.addEventListener('change', showRow);
  const button = controls.querySelector('button');
  button.addEventListener('click', () => {
    readback.hidden = !readback.hidden;
    button.setAttribute('aria-expanded', String(!readback.hidden));
    button.textContent = readback.hidden ? 'Show all outcomes' : 'Hide comparison';
  });
  readback.before(controls);
  readback.id = 'readback-table';
  readback.hidden = true;
}
