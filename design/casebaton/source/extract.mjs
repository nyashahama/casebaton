import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = process.argv[2];
if (!root) throw Error('Provide the path of a CaseBaton checkout with the fictional standalone workspace');
const filename = path.join(root, 'workspace/src/data/seed.ts');
const digest = createHash('sha256').update(readFileSync(filename)).digest('hex');
assert.equal(
  digest,
  '42d48df435840768f00129f939195b86016ca432462ab3222c4b690677cf3378',
  'Review any new source data before exporting a public fictional example.',
);
const load = async (name) => {
  const { outputFiles } = await build({
    entryPoints: [path.join(root, 'workspace/src/data/' + name + '.ts')],
    bundle: true,
    format: 'esm',
    write: false,
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
};
const { initialState, staff, NOW, FACILITY } = await load('seed');
const { time, inputDate, dayLabel } = await load('time');
const db = initialState();
const persons = Object.fromEntries(
  staff
    .filter((s, i) => i < 10 || ['priya', 'nomsa'].includes(s.id))
    .map(({ id, name, role, title, initials }) => [id, { name, role, title, initials }]),
);
const week = db.sessions.slice(0, 3).map(({ day, surgeonId, slots, version }) => ({
  date: inputDate(day * 1440),
  label: dayLabel(day * 1440),
  doctor: surgeonId,
  version,
  events: slots
    .filter(({ start }) => start % 1440 < 660)
    .map(({ start, minutes, caseId }) => {
      const problems =
        db.cases[caseId]?.requirements
          .filter((r) => r.state !== 'verified')
          .map((r) => r.summary.replace('; arrangement', '. Arrangement')) || [];
      const task = problems.length && db.tasks.find((t) => t.caseId === caseId && t.state !== 'resolved');
      const due = task
        ? {
            owner: task.ownerId,
            when: dayLabel(task.due) + ' · ' + time(task.due),
            today: Math.floor(task.due / 1440) === Math.floor(NOW / 1440),
          }
        : undefined;
      if (due) assert.ok(persons[due.owner]);
      return {
        id: caseId ?? 'opening',
        start: time(start),
        end: time(start + minutes),
        initials: db.cases[caseId]?.initials,
        problems,
        due,
      };
    }),
}));
const [mon, tue] = db.openings;
const people = mon.candidates.map(({ caseId, fit, reason }) => {
  const { initials, waitingSince, optIn, tier, slot } = db.cases[caseId];
  return {
    id: caseId,
    initials,
    waitingSince,
    tier,
    optIn,
    booking: slot ? dayLabel(slot.start) + ' · ' + time(slot.start) : null,
    fit,
    reason: reason.replace('; the opening', '. The opening'),
  };
});
const checks = db.cases['CB-024'].requirements
  .slice(0, 4)
  .map(({ kind, verifier, source, summary, validFor, state }) => ({
    kind,
    verifier,
    source,
    summary,
    validFor,
    state,
  }));
const register = db.register
  .filter((e) => e.day === -2)
  .map(({ caseId, outcome, registerRef, episodeRef, ledgerRef, amountMinor, finance }) => ({
    caseId,
    outcome,
    registerRef,
    episodeRef,
    ledgerRef,
    amountMinor,
    finance,
  }));
const jr = db.tasks.find((e) => e.caseId === 'CB-012'),
  phone = db.calls.find((e) => e.caseId === 'CB-012');
const release = {
  at: dayLabel(mon.reportedAt) + ' · ' + time(mon.reportedAt),
  approvedBy: mon.approvedBy,
  approvedAt: time(mon.approvedAt),
  checks: mon.checks,
  before: dayLabel(mon.latestOffer) + ' · ' + time(mon.latestOffer),
  callDue: time(phone.due),
  dateDue: dayLabel(jr.due) + ' · ' + time(jr.due),
  dateOwner: persons[jr.ownerId].name,
};
const verifiedMove = db.moves.find((e) => e.caseId === 'CB-016');
const pair = [verifiedMove.from, verifiedMove.to].map((e) => ({ day: dayLabel(e.start), at: time(e.start) }));
// Export only the facts in the two fictional booking histories. No call script or contact data.
const histories = ['M-3', 'M-2'].map((id) => {
  const row = db.moves.find((m) => m.id === id);
  const caller = staff.find((p) => p.name === row.history[0].who)?.id;
  const task = db.calls.find((c) => c.moveId === id && c.purpose === 'confirmed_move');
  assert.equal(row.history.length, 3);
  assert.ok(persons[caller]);
  assert.equal(Boolean(task), row.state === 'confirmed');
  if (task) assert.equal(task.state, 'due');
  const deadline = row.state !== 'confirmed' && db.handover.match(/before (\d{2}:\d{2})/);
  if (row.state === 'unknown') assert.ok(db.handover.includes(row.id) && deadline);
  return {
    id: row.caseId,
    initials: db.cases[row.caseId].initials,
    status: row.state,
    checks: row.checks,
    record: row.hospitalRef,
    booker: row.bookerId,
    clerk: caller,
    dates: [row.from, row.to].map((e) => ({ day: dayLabel(e.start), at: time(e.start) })),
    stamps: row.history.map((h) => dayLabel(h.at).slice(0, 3) + ' ' + time(h.at)),
    call: task ? time(task.due) : null,
    review: deadline ? deadline[1] : null,
  };
});
const fixture = {
  digest,
  place: FACILITY,
  snapshot: dayLabel(NOW) + ' 2026 · ' + time(NOW),
  persons,
  week,
  people,
  checks,
  register,
  release,
  pair,
  histories,
  staffed: tue.checks,
};
const text =
  '// Public fictional example. Refresh from the pinned seed with node extract.mjs <repo>.\nexport default ' +
  JSON.stringify(fixture, null, 2) +
  ';\n';
if (process.argv.includes('--check')) assert.equal(text, readFileSync('app/example.mjs', 'utf8'));
else writeFileSync('app/example.mjs', text);
console.log(
  'Matched ' +
    week.flatMap((d) => d.events).length +
    ' slots, ' +
    people.length +
    ' candidates, ' +
    checks.length +
    ' readiness checks and ' +
    register.length +
    ' register rows to ' +
    FACILITY +
    '.',
);
