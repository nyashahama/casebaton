import assert from 'node:assert/strict';

export async function checkOfferReceipt(page) {
  const main = page.getByRole('main');
  const modal = page.getByRole('dialog');
  await page.goto('/clerk/openings/O-1');
  await main.getByRole('button', { name: 'Offer', exact: true }).click();
  await modal.getByText(/Recipient matches/).click();
  await modal.getByText(/No contact holds/).click();
  await modal.getByRole('button', { name: 'Make offer' }).click();
  await main.getByRole('button', { name: 'Record response' }).click();
  await modal.getByText('Accepted', { exact: true }).click();
  await modal.getByText(/I verified the patient/).click();
  await modal.getByRole('button', { name: 'Record response' }).click();
  await modal.waitFor({ state: 'hidden' });
  assert.doesNotMatch(await main.innerText(), /existing place kept/i, 'Acceptance still needs a hospital decision');
  const booking = main.getByRole('region', { name: 'Hospital booking' });
  assert.match(await booking.innerText(), /Do not call to confirm/);
  await booking.getByRole('link', { name: /CB-024.*Ready for booker/ }).click();
  await main.getByRole('link', { name: 'Back to opening' }).click();
  await booking.waitFor();
  await page.goto('/booker');
  await main.getByRole('link', { name: /CB-024/ }).click();
  await main.getByRole('button', { name: 'Record the hospital booking change' }).click();
  await modal.getByLabel(/Hospital booking reference/).fill('TEST-REF');
  await modal.getByRole('button', { name: 'Record change' }).click();
  await main.getByRole('button', { name: 'Hospital rejected the change' }).click();
  await main.getByText(/original booking stands/).first().waitFor();
  await page.goto('/clerk/openings/O-1');
  await booking.getByRole('link', { name: /CB-024.*Rejected/ }).waitFor();
  assert.doesNotMatch(await booking.innerText(), /Do not call to confirm/);
  await page.goto('/clerk/openings');
  await main.getByRole('link', { name: /Rejected.*CB-024/ }).waitFor();
  await page.goto('/clerk/moves');
  await main.getByRole('region', { name: 'Recent outcomes' }).getByRole('link', { name: /CB-024.*Rejected/ }).waitFor();
}

export async function checkConfirmedHandover(page) {
  const main = page.getByRole('main');
  await page.goto('/booker/moves/M-2');
  const confirm = main.getByRole('button', { name: 'Confirm move' });
  await confirm.waitFor();
  for (const check of await main.locator('.verify .check').all()) {
    if (await check.locator('input').isChecked()) continue;
    assert.ok(await confirm.isDisabled());
    await check.click();
  }
  await confirm.click();
  await main.getByRole('list', { name: 'Move progress' }).getByText('Confirmed', { exact: true }).waitFor();
  await page.goto('/clerk');
  await main.getByRole('link', { name: /CB-021.*Move confirmed/ }).waitFor();
  assert.equal(await main.getByRole('link', { name: /Contact on hold.*CB-021/ }).count(), 0);
  const handover = main.getByRole('region', { name: /Shift handover/ });
  assert.match(await handover.innerText(), /M-2 · Confirmed.*14:09[\s\S]+Both places are held/,
    'Distinguish the current move outcome from the previous written note');
  const search = page.getByRole('combobox', { name: 'Search cases' });
  await search.fill('CB-021');
  const result = page.getByRole('option', { name: /CB-021/ });
  assert.match(await result.innerText(), /Tue 17 Mar 12:00/);
  assert.doesNotMatch(await result.innerText(), /hold/i);
  await search.press('Enter');
  await page.waitForURL('/clerk/cases/CB-021');
  assert.match(await main.locator('header').first().innerText(), /Tue 17 Mar · 12:00/);
  assert.doesNotMatch(await main.innerText(), /Contact on hold/);
}

export async function checkSummaryFilters(page) {
  const main = page.getByRole('main');
  const checkRows = async (label, expected, cell) => {
    const filter = main.getByRole('button', { name: label });
    await filter.click();
    assert.equal(await filter.getAttribute('aria-pressed'), 'true');
    const rows = main.locator('tbody tr');
    assert.equal(await rows.count(), expected);
    assert.equal(await rows.getByText(cell, { exact: true }).count(), expected);
  };
  await page.goto('/admin');
  await main.getByRole('heading', { name: 'Members' }).waitFor();
  assert.ok(await main.getByRole('button', { name: /Suspended.*1/ }).isVisible(), 'Member counts should open the corresponding people');
  await checkRows(/Suspended.*1/, 1, 'Suspended');
  await page.reload();
  await main.getByText('CaseBaton support', { exact: true }).waitFor();
  assert.equal(await main.locator('tbody tr').count(), 1);
  await checkRows(/Invited.*1/, 1, 'Invited');
  await main.getByRole('button', { name: 'Show all members' }).click();
  const find = main.getByRole('searchbox', { name: 'Find a member' });
  await find.fill('Zanele');
  assert.equal(await main.locator('tbody tr').count(), 1);
  assert.ok(!page.url().includes('Zanele'));
  await find.fill('No such member');
  await main.getByText('No matching members').waitFor();
  await main.getByRole('button', { name: 'Show all members' }).click();
  assert.equal(await main.locator('tbody tr').count(), 14);
  await page.goto('/finance');
  await checkRows(/Awaiting remittance.*1/, 1, 'Awaiting remittance');
  await checkRows(/Ledger link needed.*5/, 5, 'Ledger link needed');
  await checkRows(/Reconciled.*2/, 2, 'Reconciled');
  await page.reload();
  await main.getByRole('button', { name: /Reconciled.*2/, pressed: true }).waitFor();
  assert.equal(await main.locator('tbody tr').count(), 2);
  await main.getByRole('button', { name: 'Clear filter' }).click();
  assert.equal(await main.locator('tbody tr').count(), 7);
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) await menu.click();
  assert.equal(await page.locator('a[href="/finance"] em').innerText(), '7', 'Count unsettled work in the sidebar too');
  assert.equal(await page.getByRole('combobox', { name: 'Search cases' }).count(), 0);
}

export async function checkAssignedWork(page) {
  const main = page.getByRole('main');
  await page.goto('/anaesthetist');
  await main.getByRole('heading', { name: 'Inbox' }).waitFor();
  assert.equal(await page.getByText(/list needs rechecking/).count(), 0,
    'The top bar must not flag a list that is outside this workspace');
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole('link', { name: 'Theatre lists', exact: true }).first().click();
  assert.equal(await main.getByText('All verified', { exact: true }).count(), 0);
  assert.ok(await main.getByText('Anaesthesia verified', { exact: true }).count());
  const anaesthesiaRow = main.locator('.slot').filter({ hasText: 'CB-031' });
  assert.match(await anaesthesiaRow.innerText(), /Anaesthesia verified/);

  for (const [role, dueToday, task, target] of [
    ['practice', 1, 'CB-031', '09:30'],
    ['surgeon', 1, 'CB-026', '11:45'],
    ['anaesthetist', 1, 'CB-019', '10:15'],
    ['pharmacy', 1, 'CB-027', '08:00'],
  ]) {
    await page.goto('/' + role);
    await main.getByRole('navigation', { name: 'Request deadlines' }).getByRole('link', { name: /Due today/ }).click();
    const queue = main.getByRole('region', { name: 'Assigned requests' });
    assert.equal(await queue.getByRole('button').count(), dueToday);
    const request = queue.getByRole('button').first();
    assert.ok((await request.innerText()).includes(task));
    assert.ok((await request.innerText()).includes(target));
    if (role === 'pharmacy') {
      assert.equal(await page.getByRole('combobox', { name: 'Search cases' }).count(), 0);
      assert.doesNotMatch(await request.innerText(), /M\.V\./);
    } else {
      assert.match(await request.innerText(), /eye/);
      await request.click();
      await main.getByRole('link', { name: 'Back to inbox' }).click();
      assert.equal(await queue.getByRole('button').count(), dueToday);
    }
    await main.getByRole('link', { name: /Later/ }).click();
    await page.reload();
    await queue.waitFor();
    assert.doesNotMatch(await queue.innerText(), new RegExp(task));
    assert.equal(await queue.getByRole('button').count(), role === 'practice' || role === 'anaesthetist' ? 2 : 1);
  }
}
