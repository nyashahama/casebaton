import { useDesk } from './ui.jsx'
import { Worklist, Calls, Openings, Moves, Exceptions } from './lists.jsx'
import { Decisions, Duty, Reviews, Patients, Schedule } from './coordination.jsx'
import { Administration, Finance, Reports } from './register.jsx'
const views = {
  members: Administration,
  audit: Administration,
  connectors: Administration,
  reconciliation: Finance,
  slots: Finance,
  reports: Reports,
  decisions: Decisions,
  duty: Duty,
  reviews: Reviews,
  patients: Patients,
  schedule: Schedule,
  work: Worklist,
  calls: Calls,
  openings: Openings,
  moves: Moves,
  bookings: Moves,
  completed: Moves,
  reserve: Openings,
  releases: Openings,
  exceptions: Exceptions,
  inbox: Worklist,
  resolved: Worklist,
  requests: Worklist,
}
export function Page() {
  const { nav } = useDesk()
  const View = views[nav]
  return <View />
}
