import sample from './example.mjs';
export const chapters = ['Opening', 'Readiness', 'Offer', 'Hospital check', 'Callback'];
export const chapterIndex = {
  opening: 0,
  readiness: 1,
  unavailable: 1,
  answer: 2,
  declined: 2,
  hospital: 3,
  missing: 3,
  calls: 4,
};
export const proofKeys = ['destination', 'origin', 'linked'];
const blank = () => ({ destination: false, origin: false, linked: false });
export const start = () => ({ view: 'opening', id: null, proof: blank() });
export const canProceed = (s) => s.view === 'hospital' && proofKeys.every((k) => s.proof[k]);
// The example can rewind. A visitor must choose an answer and check the
// hospital record before booking and callback chapters become available.
export function canVisitChapter(s, index) {
  if (!Number.isInteger(index) || index < 0 || index >= chapters.length) return false;
  if (s.view === 'unavailable') return index === 0;
  if (index <= 2) return true;
  if (index === 3) return ['hospital', 'missing', 'calls'].includes(s.view);
  return canProceed(s) || s.view === 'calls';
}
export function position({ view }) {
  if (view === 'calls') return { mon: 'booked', wed: 'released', confirm: true, followup: true };
  if (view === 'hospital' || view === 'missing')
    return { mon: 'held', wed: 'held', confirm: false, followup: true };
  return { mon: 'open', wed: 'current', confirm: false, followup: true };
}
export function reduce(s, { type, id, key }) {
  if (type === 'reset') return start();
  switch (s.view) {
    case 'opening': {
      if (type !== 'select') break;
      const p = sample.people.find((p) => p.id === id);
      if (!p) break;
      return { ...s, id, view: p.fit === 'ready' && p.optIn ? 'readiness' : 'unavailable' };
    }
    case 'readiness':
      if (type === 'offer') return { ...s, view: 'answer' };
      if (type === 'back') return start();
      break;
    case 'unavailable':
      if (type === 'back') return start();
      break;
    case 'answer':
      if (type === 'back') return { ...s, view: 'readiness' };
      if (type === 'yes') return { ...s, view: 'hospital' };
      if (type === 'no') return { ...s, view: 'declined' };
      break;
    case 'declined':
      if (type === 'back') return { ...s, view: 'answer' };
      break;
    case 'hospital':
      if (type === 'check' && proofKeys.includes(key))
        return { ...s, proof: { ...s.proof, [key]: !s.proof[key] } };
      if (type === 'missing') return { ...s, view: 'missing', proof: blank() };
      if (type === 'calls' && canProceed(s)) return { ...s, view: 'calls' };
      if (type === 'back') return { ...s, view: 'answer', proof: blank() };
      break;
    case 'missing':
      if (type === 'retry') return { ...s, view: 'hospital', proof: blank() };
      break;
  }
  return s;
}
// Each guided step uses the same decisions and evidence checks as manual playback.
export function advance(s) {
  const type = {
    opening: 'select',
    readiness: 'offer',
    answer: 'yes',
    hospital: canProceed(s) ? 'calls' : 'check',
  }[s.view];
  return type ? reduce(s, { type, id: 'CB-024', key: proofKeys.find((k) => !s.proof[k]) }) : s;
}
export function jump(index) {
  let state = start();
  for (let i = 0; i < 7 && chapterIndex[state.view] < index; i++) state = advance(state);
  return state;
}
export const completed = (status) => (status === 'completed' ? 2 : 1);
export const paidTotal = (rows) =>
  rows.reduce(
    (sum, row) =>
      sum +
      (row.finance === 'reconciled' && row.outcome === 'completed' && row.ledgerRef
        ? row.amountMinor || 0
        : 0),
    0,
  );
export function annual(inputs) {
  const [slots, duration, weeks, rawRate] = inputs.map((v) => v.trim().replace(',', '.'));
  if (![slots, duration, weeks].every((v) => /^\d+$/.test(v))) return null;
  if (+slots > 10000 || +duration < 1 || +duration > 1440 || +weeks < 1 || +weeks > 52) return null;
  if (rawRate !== '' && !/^\d{1,6}(\.\d{1,2})?$/.test(rawRate)) return null;
  const minutes = +slots * +duration * +weeks;
  const cost = rawRate === '' ? null : Math.round(Number(rawRate) * 100) * minutes;
  if (cost !== null && !Number.isSafeInteger(cost)) return null;
  return { minutes, hours: minutes / 60, cost };
}
