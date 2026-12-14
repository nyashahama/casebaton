import assert from 'node:assert/strict';

// The dotted connector between the opening and the patient's original place never crosses another
// booking, and every booking keeps its time and its blocker label at 18 widths.
export async function checkCalendar(desk) {
  for (const [width, height] of [[1440, 940], [1280, 800], [1024, 768], [1690, 1100]]) {
    const p = await desk.open('/clerk', { width, height });
    await p.getByRole('button', { name: /Mon 16 Mar 08:00 · Open slot/ }).click();
    await p.waitForSelector('path.trace');
    const crossed = await p.evaluate(() => {
      const trace = document.querySelector('path.trace');
      const items = [...document.querySelectorAll('.lane .ball:not(.chosen,.linked)')].map((el) => ({
        title: el.getAttribute('aria-label'), rect: el.getBoundingClientRect(),
      }));
      const hit = new Set();
      for (let i = 0; i <= trace.getTotalLength(); i++) {
        const { x, y } = trace.getPointAtLength(i).matrixTransform(trace.getScreenCTM());
        for (const { title, rect: r } of items) {
          if (x > r.left + 3 && x < r.right - 3 && y > r.top + 3 && y < r.bottom - 3) hit.add(title);
        }
      }
      return [...hit];
    });
    assert.deepEqual(crossed, [], `${width}px: the connection crosses other bookings`);
    assert.equal(await p.locator('.navitem .icon').first().evaluate((e) => getComputedStyle(e).strokeWidth), '2.15px');
    assert.deepEqual(p.faults, []);
    await p.close();
  }
  console.log('✓ Connector clear of other bookings at 1024, 1280, 1440 and 1690px');

  const p = await desk.open('/clerk');
  const failed = [];
  for (const width of [1920, 1536, 1440, 1366, 1332, 1280, 1210, 1180, 1100, 1024, 1020, 960, 820, 768, 721, 700, 390, 320]) {
    await p.setViewportSize({ width, height: 800 });
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const issue = await p.evaluate(() => {
      const all = [...document.querySelectorAll('.board .ball')];
      const meta = (e) => e.querySelector('.slot-meta');
      return [
        all.length,
        all.filter((e) => !meta(e).innerText.includes(':')).length,
        all.filter((e) => meta(e).scrollWidth > meta(e).clientWidth + 1).length,
        all.filter((e) => e.classList.contains('check') && !meta(e).innerText.includes(e.querySelector('.slot-label').textContent)).length,
      ];
    });
    if (issue[0] < 6 || issue.slice(1).some((n) => n > 0)) failed.push([width, ...issue]);
  }
  assert.deepEqual(failed, [], 'Bookings lost a time, overflowed or lost a blocker label');
  assert.deepEqual(p.faults, []);
  console.log('✓ Booking times and blocker labels fit at 18 widths from 320 to 1920px');
  await p.close();
}
