import assert from 'node:assert/strict';

// One patient moves from Wednesday to Monday's released slot at five display sizes: the opening,
// a blocked candidate, the offer, the booker's missing reply and checks, then the clerk's call.
// A second pass records a refusal and keeps the original date; a third retries a missed call.
export async function checkJourney(desk) {
  for (const [width, height] of [[1440, 940], [1280, 800], [820, 1024], [390, 844], [320, 700]]) {
    const p = await desk.open('/clerk', { width, height });
    const button = (name) => p.getByRole('button', { name, exact: typeof name === 'string' }).first();
    const click = (name) => button(name).click();
    const tick = (name) => p.getByRole('checkbox', { name }).check();
    const show = (text) => p.getByText(text, { exact: true }).first().waitFor();
    const blocked = async (name) => assert.equal(await button(name).isDisabled(), true, name + ' should be unavailable');
    const open = () => click(/Mon 16 Mar 08:00 · Open slot/);

    await open();
    await show('Who can take this slot?');
    if (width <= 720) {
      assert.ok(await p.locator('.detail-dialog .modal-in').evaluate((e) => Math.abs(innerHeight - e.getBoundingClientRect().bottom) < 1),
        'Phone details should meet the bottom edge');
    }
    await click(/CB-035.*Funding/);
    await show('Funding approval covers April admissions only');
    assert.equal(await button('Record provisional offer').count(), 0);
    await click('Back');
    await click('Review offer for N.D.');
    await blocked('Record provisional offer');
    await tick(/Identity checked/);
    await tick(/Both dates explained/);
    await click('Record provisional offer');
    await click('Accepted');
    await show('Both dates held');
    await click('Switch to Sipho');
    await p.waitForURL(/\/booker$/);
    await blocked('Record hospital change');
    await tick(/Instruction recorded/);
    await click('Record hospital change');
    await blocked('Confirm move');
    await click('No hospital reply');
    await show('Hospital reply missing');
    assert.equal(await button('Record hospital change').count(), 0);
    await tick(/New booking appears/);
    await tick(/Original booking released/);
    await blocked('Confirm move');
    await tick(/Both records match/);
    await show('Ready to confirm');
    await click('Confirm move');
    await show('Move confirmed');
    await click('Switch to Thandi');
    await p.waitForURL(/\/clerk$/);
    await tick(/Identity checked/);
    await click('Reached and confirmed');
    await show('Call recorded');
    await click('Back to my work');
    if (await button('Menu').isVisible()) {
      await click('Menu');
      await click('Calls');
    } else {
      await p.locator('.next-row').filter({ hasText: 'J.R.' }).waitFor();
      await click('Calls');
    }
    await p.waitForURL(/\/clerk\/calls$/);
    await show('Call J.R. about the released booking');

    await p.start('/clerk');
    await open();
    await click('Review offer for N.D.');
    await tick(/Identity checked/);
    await tick(/Both dates explained/);
    await click('Record provisional offer');
    await click('Declined');
    await show('Original booking kept');
    await click('Close details');
    assert.ok(await button(/Mon 16 Mar 08:00 · Open slot/).isVisible());
    if (width > 1100) assert.equal(await button(/Wed 18 Mar 10:30 · CB-024 · N.D. · Ready/).isVisible(), true);

    await p.start('/clerk');
    await click('Review call');
    await click('No answer');
    await show('Try again at 15:09');
    await click('Back to my work');
    await p.keyboard.press('Control+k');
    await p.locator('dialog input[role=combobox]').fill('021');
    await p.keyboard.press('Enter');
    await show('Hospital reply missing');
    const panel = p.locator('.panel-body');
    assert.equal(await panel.getByRole('button', { name: /review call|record call|record hospital change/i }).count(), 0);
    assert.ok((await panel.innerText()).includes('CB-021'));
    if (width <= 1019) assert.ok(await p.locator('.detail-dialog:modal').isVisible());
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(p.faults, []);
    console.log(`${width}×${height} ✓ opening, blocked candidate, offer, booker, missing reply, verified move, call, refusal, retry, lookup`);
    await p.close();
  }
}
