import { PanelBody, SideTitle, Icon, useDesk, due } from './ui.jsx'
import { queue } from './model.js'
import { Opening, Candidate } from './opening.jsx'
import { Move, Call } from './moves.jsx'
import { CaseFile, Released, Exception, Task } from './records.jsx'
import { Override } from './coordination.jsx'
import { Entry, Slot, Member, Source } from './register.jsx'
const records = {
  source: Source,
  entry: Entry,
  slot: Slot,
  member: Member,
  override: Override,
  case: CaseFile,
  released: Released,
  exception: Exception,
  task: Task,
  opening: Opening,
  candidate: Candidate,
  move: Move,
  call: Call,
}
function CallReminder() {
  const { d, who } = useDesk()
  if (who.role !== 'clerk') return null
  const call = queue(d).find((item) => item.type === 'call' && item.due <= d.clock + 60)
  if (!call) return null
  return (
    <div className={'call-reminder' + (call.due < d.clock ? ' overdue' : '')}>
      <Icon name="Phone" size={14} />
      <span>Next call · {d.cases[call.caseId].initials} · {call.due < d.clock ? 'overdue' : 'due'} {due(call.due)}</span>
    </div>
  )
}
export function Detail({ panel }) {
  const Record = records[panel.kind]
  return (
    <PanelBody>
      {['opening', 'candidate'].includes(panel.kind) && <CallReminder />}
      {Record ? <Record {...panel} /> : <SideTitle title={panel.kind} />}
    </PanelBody>
  )
}
export { Popups } from './utility.jsx'
