import { people, visibleTasks, casesFor, me, liveMove, incomplete } from './model.js'
export const navItems = {
  today: ['Today', 'House'],
  work: ['Worklist', 'Inbox'],
  openings: ['Openings', 'CalendarPlus'],
  moves: ['Moves', 'ArrowRightLeft'],
  calls: ['Calls', 'Phone'],
  lists: ['Theatre lists', 'CalendarDays'],
  reserve: ['Reserve list', 'UsersRound'],
  exceptions: ['Import issues', 'FileWarning'],
  decisions: ['Decisions', 'PanelsTopLeft'],
  releases: ['Releases', 'CalendarMinus'],
  duty: ['Duty & handover', 'NotebookPen'],
  reviews: ['Priority reviews', 'Flag'],
  reports: ['Reports', 'ChartNoAxesCombined'],
  bookings: ['Booking queue', 'ArrowRightLeft'],
  completed: ['Completed moves', 'CircleCheckBig'],
  inbox: ['Inbox', 'Inbox'],
  patients: ['Patients', 'UsersRound'],
  resolved: ['Resolved', 'CircleCheck'],
  schedule: ['Lens schedule', 'CalendarDays'],
  requests: ['Requests', 'Inbox'],
  reconciliation: ['Reconciliation', 'Layers'],
  slots: ['Slot outcomes', 'CalendarCheck2'],
  members: ['Members', 'UsersRound'],
  audit: ['Audit log', 'ShieldCheck'],
  connectors: ['Connectors', 'Cable'],
}
export const groups = {
  clerk: [
    ['today', 'work', 'openings', 'moves', 'calls'],
    ['lists', 'reserve', 'exceptions'],
  ],
  booker: [['bookings', 'completed'], ['lists']],
  manager: [
    ['decisions', 'releases', 'duty', 'reviews', 'reports'],
    ['work', 'lists', 'moves'],
  ],
  practice: [['inbox', 'patients', 'resolved']],
  surgeon: [['inbox', 'patients', 'resolved']],
  anaesthetist: [['inbox', 'resolved']],
  pharmacy: [['requests', 'schedule', 'resolved']],
  admin: [['members', 'audit', 'connectors']],
  finance: [['reconciliation', 'slots', 'reports']],
}
export const homes = Object.fromEntries(Object.keys(groups).map((role) => [role, groups[role][0][0]]))
// The address of each page below its workspace. A workspace's first page is its home: /clerk.
const segments = { work: 'worklist', completed: 'history', resolved: 'done' }
export const pathFor = (role, nav) => '/' + role + (nav === homes[role] ? '' : '/' + (segments[nav] || nav))
export function navFor(role, segment) {
  const pages = groups[role].flat()
  return pages.find((nav) => (segments[nav] || nav) === segment && nav !== homes[role]) || homes[role]
}
// Links use the same role and record scope as the on-screen picker. A URL cannot
// make a patient or a call appear on an unrelated workspace.
export function linkedRecord(d, page, id) {
  if (!id) return
  const { role } = me(d)
  const visible = (kind, rows) => rows.some((row) => row.id === id) ? { kind, id } : undefined
  if (page === 'cases') return visible('case', casesFor(d))
  if (page === 'tasks') return visible('task', visibleTasks(d, true))
  if (role === 'clerk') {
    if (page === 'calls') return visible('call', d.calls)
    if (page === 'exceptions') return visible('exception', d.exceptions)
  }
  if (['clerk', 'manager', 'booker'].includes(role)) {
    if (page === 'openings') return visible('opening', d.openings)
    if (page === 'moves') return visible('move', d.moves)
  }
}
export const roles = people.slice(0, 9)
export function counts(d) {
  const active = d.moves.filter(liveMove).length,
    personal = visibleTasks(d).length
  return {
    work: d.tasks.filter(incomplete).length,
    openings: d.openings.filter((o) => o.state === 'approved').length,
    moves: active,
    bookings: active,
    calls: d.calls.filter((k) => k.state !== 'done').length,
    exceptions: d.exceptions.filter((e) => e.state === 'open').length,
    releases: d.openings.filter((o) => o.state === 'reported').length,
    reviews: d.overrides.filter((t) => t.state === 'open').length,
    inbox: personal,
    requests: personal,
    reconciliation: d.register.filter((r) => r.finance !== 'reconciled').length,
    slots: d.dispositions.filter((t) => t.state === 'pending').length,
  }
}
