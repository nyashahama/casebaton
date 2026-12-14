import assert from 'node:assert/strict';

// These are the links used by the website, GitHub and the walkthrough email.
export async function checkLinks(desk) {
  const p = await desk.open('/clerk/openings/O-1');
  try {
    const selected = p.locator('.ball.opening.chosen');
    const reserve = p.getByText('Who can take this slot?', { exact: true });
    await reserve.waitFor();
    assert.equal(await selected.count(), 1, 'The opening should be selected on the theatre calendar');
    await p.locator('path.trace').waitFor({ state: 'attached' });
    assert.match(await p.locator('.ball.linked').innerText(), /CB-024/);
    assert.match(await p.locator('.details').innerText(), /K\.M\..*14:30/);
    await p.reload();
    await reserve.waitFor();
    await p.getByRole('button', { name: 'Review offer for N.D.' }).click();
    await p.getByText('Record provisional offer', { exact: true }).waitFor();
    await p.getByRole('button', { name: 'Back', exact: true }).click();
    await p.getByRole('button', { name: 'Close details' }).click();
    await p.waitForURL(/\/clerk\/openings$/);
    assert.equal(await reserve.count(), 0);

    await p.start('/clerk/lists?session=wed');
    assert.deepEqual(await p.locator('.dayhead').allTextContents().then(rows => rows.map(s => s.slice(0, 6))), ['Wed 18']);
    await p.getByRole('button', { name: 'Next day' }).click();
    await p.waitForURL(/\?session=thu19$/);
    await p.reload();
    await p.getByRole('button', { name: /Thursday 19 March session details/ }).waitFor();
    await p.getByRole('button', { name: 'Calendar view · Day' }).click();
    await p.getByRole('button', { name: 'Week', exact: true }).click();
    await p.waitForURL(/\/clerk\/lists$/);

    // Typing another role's record address must not bypass the demo's visible scope.
    for (const path of ['/finance/openings/O-1', '/admin/calls/C-1', '/pharmacy/moves/M-2', '/surgeon/exceptions/E-1']) {
      await p.start(path);
      assert.equal(await p.locator('.panel-body').count(), 0, path);
      assert.equal(new URL(p.url()).pathname, '/' + path.split('/')[1]);
    }
    await p.start('/clerk/openings/O-1');
    await reserve.waitFor();
    await p.getByRole('button', { name: 'Moves', exact: true }).click();
    await p.waitForURL(/\/clerk\/moves$/);
    await p.goBack();
    await p.locator('.panel-body').waitFor();
    await p.goForward();
    await p.locator('.panel-body').waitFor({ state: 'detached' });
    assert.deepEqual(p.faults, []);
    console.log('✓ Calendar links, call deadline, day selection, role scope and browser history');
  } finally {
    await p.close();
  }
}
