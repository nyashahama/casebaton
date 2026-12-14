// What the desk derives from the workspace records: who may act, which bookings show on the
// calendar and what comes next in each person's work. play() applies one demo action to a copy of
// the records, using the same actions as the demo store, and refuses anything the screen would not
// offer that person.
import { initialState, staff } from '../data/seed.ts'
import { demoActions } from '../data/demo-actions.ts'
import { dayTime } from '../data/time.ts'
export const start = () => initialState()
export const people = staff
export const person = (id) => people.find((p) => p.id === id)
export const me = (d) => person(d.meId)
// A case as the calendar and lists name it: CB-021 · TM in the demo, a hospital reference live.
export const caseName = (c) => [c.label ?? c.id, c.initials].filter(Boolean).join(' · ')
export const liveMove = (m) => !['confirmed', 'rejected'].includes(m.state)
export const incomplete = (t) => t.state !== 'resolved' && t.state !== 'withdrawn'
export const pending = (o) => o?.offers.find((f) => f.state === 'pending')
export const underReview = (d, id) => d.moves.find((m) => m.caseId === id && liveMove(m))
export const canCall = (d, k) =>
  Boolean(k && k.state !== 'done' && !d.cases[k.caseId].contactHold && !underReview(d, k.caseId))
export const eligible = (d, o) =>
  o.state === 'approved' && !pending(o) && o.latestOffer > d.clock
    ? o.candidates.filter(
        (c) =>
          c.fit === 'ready' &&
          d.cases[c.caseId].optIn &&
          !d.cases[c.caseId].contactHold &&
          !underReview(d, c.caseId) &&
          !o.offers.some((f) => f.caseId === c.caseId) &&
          !d.openings.some((x) => pending(x)?.caseId === c.caseId),
      )
    : []
export function casesFor(d) {
  const m = me(d),
    all = Object.values(d.cases)
  switch (m.role) {
    case 'practice':
      return all.filter((c) => c.practice === m.team)
    case 'surgeon':
      return all.filter((c) => c.surgeonId === m.id)
    case 'clerk':
    case 'manager':
    case 'booker':
      return all
    case 'anaesthetist':
      return all.filter((c) => d.tasks.some((t) => t.caseId === c.id && t.ownerId === m.id))
    default:
      return []
  }
}
export const visibleTasks = (d, all = false) =>
  d.tasks
    .filter(
      (t) => (all || incomplete(t)) && (['manager', 'clerk'].includes(me(d).role) || t.ownerId === d.meId),
    )
    .sort((a, b) => a.due - b.due)
export const labels = {
  clinical: 'Procedure',
  patient: 'Arrangements',
  team: 'Staffing',
  funding: 'Funding',
  anaesthesia: 'Anaesthesia',
  lens: 'Lens',
  identity: 'Import',
  release: 'Staffing',
  followup: 'Follow-up',
  priority: 'Priority',
  transport: 'Transport',
  arrangement: 'Arrangements',
}
export function tiles(d) {
  return d.sessions.map((session) => ({
    ...session,
    items: session.slots.map((slot) => {
      const opening = d.openings.find((x) => x.start === slot.start)
      const hold = d.openings.find(
        (o) => pending(o) && (o.start === slot.start || pending(o).caseId === slot.caseId),
      )
      const c = d.cases[slot.caseId],
        issue = c?.requirements.find((r) => r.state !== 'verified')
      const tone = hold
        ? 'pending'
        : slot.held
          ? 'held'
          : c
            ? issue
              ? 'check'
              : 'ready'
            : opening?.state === 'approved'
              ? 'opening'
              : opening?.state === 'reported'
                ? 'staffing'
                : 'released'
      const label = {
        pending: 'Offer out',
        opening: 'Open slot',
        held: 'On hold',
        ready: 'Ready',
        staffing: 'Staffing review',
        released: 'Released',
        check:
          slot.caseId === 'CB-032' ? 'Transport' : slot.caseId === 'CB-034' ? 'Escort' : labels[issue?.kind],
      }[tone]
      return { ...slot, opening, hold, tone, label, c, issue }
    }),
  }))
}
export function queue(d) {
  const rows = visibleTasks(d)
    .filter((t) => t.ownerId === d.meId)
    .map((t) => ({
      ...t,
      type: 'task',
      icon: t.kind === 'identity' ? 'FileWarning' : 'ClipboardList',
      title: t.kind === 'identity' ? 'Resolve import issues' : t.title,
      context:
        t.kind === 'identity'
          ? 'Wednesday · ' + d.exceptions.filter((e) => e.state === 'open').length + ' to review'
          : t.caseId,
    }))
  if (me(d).role === 'clerk') {
    for (const k of d.calls.filter((c) => canCall(d, c))) {
      const c = d.cases[k.caseId],
        slot = c.slot
      const context =
        k.purpose === 'released'
          ? 'Follow up on the released date'
          : k.purpose === 'confirmed_move'
            ? 'Confirm ' + dayTime(slot.start)
            : 'Explain the original date stays'
      rows.push({
        ...k,
        type: 'call',
        icon: 'Phone',
        title: 'Call ' + c.initials,
        context,
        short: k.purpose === 'released' ? 'Call ' + c.initials + ' about rebooking' : k.title,
      })
    }
    for (const o of d.openings.filter((o) => o.state === 'approved')) {
      const offer = pending(o)
      rows.push({
        type: 'opening',
        id: o.id,
        icon: 'CalendarPlus',
        title: offer
          ? 'Record ' + d.cases[offer.caseId].initials + '’s answer'
          : eligible(d, o).length
            ? 'Review ' + (o.sessionId === 'mon' ? 'Monday’s' : 'Tuesday’s') + ' opening'
            : 'Review reserve list',
        due: offer?.expires ?? o.latestOffer,
        context: dayTime(o.start) + ' · ' + o.minutes + ' min',
      })
    }
  }
  return rows.sort((a, b) => a.due - b.due)
}
const permits = {
  clerk: ['makeOffer', 'respondOffer', 'recordCall', 'resolveException', 'recheckSource'],
  booker: ['submitMove', 'markUnknown', 'toggleMoveCheck', 'confirmMove', 'rejectMove'],
  manager: [
    'toggleOpeningCheck',
    'approveOpening',
    'returnOpening',
    'setHandover',
    'setDuty',
    'reviewOverride',
    'reassign',
    'recheckSource',
  ],
  practice: ['verifyFunding', 'recordArrangement', 'setTaskState'],
  surgeon: ['attest', 'setTaskState'],
  anaesthetist: ['attest', 'setTaskState'],
  pharmacy: ['recordLens', 'setTaskState'],
  finance: ['linkLedger', 'queryEntry', 'reconcile', 'setDisposition'],
  admin: ['setMemberStatus'],
}
function guard(valid) {
  if (!valid) throw new Error('This action is unavailable. Check the current record and role.')
}
export function play(d, name, ...args) {
  const [id, choice] = args,
    actor = me(d)
  if (name === 'switch') {
    guard(
      people.slice(0, 9).some((x) => x.id === id) &&
        d.members.find((x) => x.staffId === id)?.status === 'active',
    )
    return { ...d, meId: id }
  }
  guard(permits[actor.role].includes(name))
  const o = d.openings.find((x) => x.id === id),
    m = d.moves.find((x) => x.id === id)
  if (name === 'makeOffer') guard(o && eligible(d, o).some((x) => x.caseId === choice))
  if (name === 'respondOffer') guard(pending(o) && ['accepted', 'declined', 'no_answer'].includes(choice))
  if (name === 'approveOpening') guard(o.state === 'reported' && Object.values(o.checks).every(Boolean))
  if (name === 'submitMove') guard(m.state === 'prepared' && choice?.trim().length >= 5)
  if (name === 'markUnknown') guard(m.state === 'submitted')
  if (name === 'toggleMoveCheck')
    guard(['submitted', 'unknown'].includes(m.state) && Object.hasOwn(m.checks, choice))
  if (name === 'confirmMove')
    guard(['submitted', 'unknown'].includes(m.state) && Object.values(m.checks).every(Boolean))
  if (name === 'rejectMove') guard(['submitted', 'unknown'].includes(m.state))
  if (name === 'recordCall')
    guard(
      canCall(
        d,
        d.calls.find((k) => k.id === id),
      ),
    )
  if (['setTaskState', 'recordArrangement', 'verifyFunding', 'attest', 'recordLens'].includes(name))
    guard(visibleTasks(d).some((x) => x.id === id))
  if (name === 'resolveException') {
    const e = d.exceptions.find((r) => r.id === id)
    guard(
      e?.state === 'open' &&
        (choice === 'rejected' || (choice === 'matched' && e.suggestion && args[2]?.trim().length >= 8)),
    )
  }
  const task = d.tasks.find((t) => t.id === id),
    entry = d.register.find((r) => r.id === id)
  if (name === 'verifyFunding') guard(task.kind === 'funding' && choice.ref?.trim().length >= 3)
  if (name === 'recordArrangement')
    guard(['patient', 'followup'].includes(task.kind) && choice.trim().length >= 5)
  if (name === 'recordLens') guard(task.kind === 'lens')
  if (name === 'attest') guard(task.kind === choice)
  if (name === 'reconcile') guard(entry?.finance === 'linked' && entry.ledgerRef)
  if (name === 'linkLedger')
    guard(
      entry?.outcome === 'completed' &&
        entry.finance !== 'reconciled' &&
        entry.registerRef &&
        choice?.trim().length >= 3 &&
        Number.isSafeInteger(args[2]) &&
        args[2] > 0,
    )
  if (name === 'setMemberStatus') guard(id !== actor.id && ['active', 'suspended'].includes(choice))
  let next = structuredClone(d)
  const mutate = (action, object, fn) => {
    next.clock++
    fn(next, actor)
    next.audit.push({ at: next.clock, who: actor.name, role: actor.title, action, object })
  }
  demoActions(mutate, (fn) => {
    next = fn(next)
  })[name](...args)
  return next
}
