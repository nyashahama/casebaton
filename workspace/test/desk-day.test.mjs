import test from 'node:test'
import assert from 'node:assert/strict'
import { start, play, queue, tiles, eligible, canCall, casesFor, person, visibleTasks } from '../src/desk/model.js'
const fresh = () => start()
const opening = (d) => d.openings[0]
const offer = (d) => play(d, 'makeOffer', 'O-1', 'CB-024', 'Staffed phone call')
function accept() {
  const d = play(offer(fresh()), 'respondOffer', 'O-1', 'accepted')
  return play(d, 'switch', 'sipho')
}
test('the calendar shows the same five lists and one staffed opening as the desk', () => {
  const d = fresh()
  assert.deepEqual(
    tiles(d).map((s) => s.items.length),
    [7, 6, 6, 3, 2],
  )
  assert.equal(tiles(d)[0].items[0].tone, 'opening')
  assert.equal(tiles(d)[1].items[4].tone, 'staffing')
  assert.deepEqual(
    queue(d).map((x) => x.id),
    ['C-1', 'T-106', 'C-2', 'O-1'],
  )
  assert.deepEqual(
    eligible(d, opening(d)).map((c) => c.caseId),
    ['CB-024'],
  )
  assert.equal(eligible(d, d.openings[1]).length, 0)
})
test('no parallel or blocked offer and no invitation before staffing', () => {
  const d = fresh()
  assert.throws(() => play(d, 'makeOffer', 'O-1', 'CB-035', 'Staffed phone call'))
  assert.throws(() => play(d, 'makeOffer', 'O-2', 'CB-040', 'Staffed phone call'))
  const next = offer(d)
  assert.equal(tiles(next)[2].items[3].tone, 'pending')
  assert.throws(() => offer(next))
  assert.equal(eligible(d, d.openings[0]).length, 1)
})
for (const outcome of ['declined', 'no_answer'])
  test(outcome + ' preserves the old place without a confirmation call', () => {
    const before = fresh(),
      d = play(offer(before), 'respondOffer', 'O-1', outcome)
    assert.deepEqual(d.cases['CB-024'].slot, before.cases['CB-024'].slot)
    assert.equal(d.moves.length, 3)
    assert.equal(eligible(d, opening(d)).length, 0)
    assert.equal(d.calls.length, 2)
    assert.equal(tiles(d)[2].items[3].tone, 'ready')
  })
test('no hospital reply keeps both places unavailable until three checks pass', () => {
  let d = accept(),
    id = d.moves[0].id
  assert.equal(d.calls.length, 2)
  assert.equal(d.moves[0].state, 'prepared')
  assert.equal(tiles(d)[0].items[0].tone, 'held')
  assert.equal(tiles(d)[2].items[3].tone, 'held')
  d = play(d, 'submitMove', id, 'HB-55145')
  d = play(d, 'markUnknown', id)
  assert.throws(() => play(d, 'submitMove', id, 'HB-55434'))
  assert.equal(d.calls.length, 2)
  for (const key of ['destination', 'origin', 'linked']) {
    assert.throws(() => play(d, 'confirmMove', id))
    d = play(d, 'toggleMoveCheck', id, key)
  }
  assert.throws(() => play(play(d, 'switch', 'thandi'), 'confirmMove', id))
  d = play(d, 'confirmMove', id)
  assert.equal(d.calls.length, 3)
  assert.equal(tiles(d)[2].items[3].tone, 'released')
  assert.equal(d.dispositions[0].state, 'pending')
  assert.equal(d.cases['CB-024'].slot.sessionId, 'mon')
  d = play(d, 'switch', 'thandi')
  assert.ok(canCall(d, d.calls[0]))
  assert.ok(queue(d).find((t) => t.id === 'C-2'))
  d = play(d, 'recordCall', d.calls[0].id, 'reached_accepted')
  assert.equal(d.calls[0].state, 'done')
  assert.ok(queue(d).find((t) => t.id === 'C-2'))
})
test('wrong number stops callback. No answer schedules another attempt', () => {
  const d = play(fresh(), 'recordCall', 'C-1', 'no_answer')
  assert.equal(d.calls[0].due, d.clock + 60)
  const next = play(d, 'recordCall', 'C-1', 'wrong_number')
  assert.equal(canCall(next, next.calls[0]), false)
})
test('the role previews keep patient directories apart', () => {
  const d = fresh()
  for (const id of ['joseph', 'marike', 'kabelo']) assert.equal(casesFor(play(d, 'switch', id)).length, 0)
  assert.ok(casesFor(play(d, 'switch', 'anele')).every((c) => c.practice === person('anele').team))
  assert.ok(casesFor(play(d, 'switch', 'botha')).every((c) => c.surgeonId === 'botha'))
  assert.equal(visibleTasks(play(d, 'switch', 'pillay')).length, 3)
})

test('a reported opening needs all four checks before any offer', () => {
  let d = play(fresh(), 'switch', 'lerato')
  for (const key of ['surgeon', 'anaesthesia', 'recovery']) {
    assert.throws(() => play(d, 'approveOpening', 'O-2', 45, 5040))
    d = play(d, 'toggleOpeningCheck', 'O-2', key)
  }
  d = play(d, 'approveOpening', 'O-2', 45, 5040)
  assert.equal(eligible(d, d.openings[1])[0].caseId, 'CB-040')
  assert.throws(() => play(d, 'makeOffer', 'O-2', 'CB-040', 'Staffed phone call'))
  d = play(d, 'switch', 'thandi')
  assert.equal(tiles(d)[1].items[4].tone, 'opening')
})
test('the clerk can resolve rows once. Only the last one closes the task', () => {
  let d = fresh()
  assert.throws(() => play(d, 'resolveException', 'E-1', 'matched', ''))
  assert.throws(() => play(d, 'resolveException', 'E-2', 'matched', 'no hospital reference'))
  d = play(d, 'resolveException', 'E-1', 'matched', 'Checked example booking in the hospital record')
  assert.throws(() => play(d, 'resolveException', 'E-1', 'rejected'))
  assert.ok(queue(d).some((x) => x.id === 'T-106'))
  d = play(d, 'resolveException', 'E-2', 'rejected')
  assert.equal(
    queue(d).some((x) => x.id === 'T-106'),
    false,
  )
})
test('a missing register outcome cannot be linked directly to a ledger amount', () => {
  const d = play(fresh(), 'switch', 'marike')
  assert.throws(() => play(d, 'linkLedger', 'R-8', 'LG-22975', 120000))
  assert.throws(() => play(d, 'reconcile', 'R-3'))
  assert.throws(() => play(d, 'linkLedger', 'R-3', 'LG-22973', 0))
  const next = play(play(d, 'linkLedger', 'R-3', 'LG-22976', 154398), 'reconcile', 'R-3')
  assert.equal(next.register[2].finance, 'reconciled')
})
test('suspended team members cannot be opened by switching role', () => {
  const d = play(fresh(), 'switch', 'kabelo')
  assert.throws(() => play(d, 'setMemberStatus', 'kabelo', 'suspended'))
  const suspended = play(d, 'setMemberStatus', 'anele', 'suspended')
  assert.throws(() => play(suspended, 'switch', 'anele'))
  assert.equal(play(play(suspended, 'setMemberStatus', 'anele', 'active'), 'switch', 'anele').meId, 'anele')
})
test('the practice and pharmacy update only tasks assigned to them', () => {
  const d = play(fresh(), 'switch', 'anele')
  assert.throws(() => play(d, 'verifyFunding', 'T-113', { ref: 'A' }))
  assert.throws(() => play(d, 'recordArrangement', 'T-110', 'Confirmed'))
  const paid = play(d, 'verifyFunding', 'T-102', {
    ref: 'AUTH-999',
    from: '16 Mar',
    to: '18 Mar',
    route: 'scheme',
    plan: 'Test',
  })
  assert.equal(tiles(paid)[0].items[2].tone, 'ready')
  const stock = play(play(paid, 'switch', 'joseph'), 'recordLens', 'T-103', 'reserved', 'SR-616')
  assert.equal(tiles(stock)[1].items[0].tone, 'ready')
})
