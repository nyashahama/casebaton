import { useLayoutEffect, useRef } from 'react'
import { canFocus, SideTitle } from './ui.jsx'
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
export function Detail({ panel }) {
  const Record = records[panel.kind]
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el.closest('dialog')) {
      el.parentNode.scrollTop = 0
      if (canFocus()) el.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div className="panel-body" ref={ref} tabIndex={-1} data-autofocus>
      {Record ? <Record {...panel} /> : <SideTitle title={panel.kind} />}
    </div>
  )
}
export { Popups } from './utility.jsx'
