import type { ApiBody, ApiResult } from '../data/api';
import { useEffect, useState } from 'react';
import { canOperate, type BookingObservation, type MoveSummary } from '../data/operations';
import { useStore } from '../data/store';
import { useBase } from '../roles';
import { Link } from '../router';
import { Btn, Card, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section, Stats } from '../ui/ui';
import { ContactPanel } from './operation-contact';
import { dateTime, field, ObservedAt, OperationForm, Referenced, sentence, useOperation, words } from './operation-ui';
import { procedureName } from '../data/words';

type Instruction = NonNullable<ApiResult<'post', '/moves/{move}/execution-instructions'>['instruction']>;

function moveText(state: string) {
  if (state === 'prepared') return 'Ready for booker';
  if (state === 'submitted') return 'Checking both ends';
  if (state === 'unknown') return 'Reply missing';
  return sentence(state);
}

export function LiveMoveRow({ move }: { move: MoveSummary }) {
  const { state } = useStore();
  const base = useBase();
  return <Link to={`${base}/moves/${move.moveId}`} className="row row-btn">
    <span className="row-icon"><Icon name="handoff" size={14} /></span>
    <span className="row-main">
      <strong className="ref num">{state.cases[move.caseId]?.label ?? move.caseId}</strong>
      {move.work === 'patient_contact' && <small>Confirmed · awaiting patient contact</small>}
    </span>
    <Pill tone={move.state === 'confirmed' ? 'ok' : move.state === 'unknown' || move.state === 'conflict' ? 'warn' : 'info'}>{moveText(move.state)}</Pill>
    <Icon name="chevron" size={13} className="row-go" />
  </Link>;
}

export function LiveMovesList({ title = 'Moves', filter = 'active' }: { title?: string; filter?: 'active' | 'done' | 'all' }) {
  const { state } = useStore();
  const queue = state.operations?.moves;
  const show = filter === 'all' ? queue : queue?.filter((move) => filter === 'active' ? move.work !== 'history' : move.work === 'history');
  return <>
    <PageHead title={title} sub={filter === 'done' ? 'Outcomes for booking changes within your case access.' : 'Track booking changes against the official hospital record.'} />
    {show === undefined ? <Empty title="The move queue is unavailable for this account" /> :
      show.length ? <div className="rows">{show.map((move) => <LiveMoveRow key={move.moveId} move={move} />)}</div> :
        <Empty title={filter === 'done' ? 'No completed moves within your case access' : 'No active moves visible to your account'} />}
  </>;
}

export function LiveBookingQueue() {
  const { state } = useStore();
  const queue = state.operations?.moves?.filter((move) => move.work === 'booking');
  const groups = [
    { title: 'Reply missing or conflicting', moves: queue?.filter((move) => ['unknown', 'conflict'].includes(move.state)) },
    { title: 'Ready for booker', moves: queue?.filter((move) => move.state === 'prepared') },
    { title: 'Checking both ends', moves: queue?.filter((move) => move.state === 'submitted') },
  ];
  return <>
    <PageHead title="Booking queue" sub="Record hospital checks before requesting a booking instruction. Verify both ends before confirming a move." />
    {queue && <Stats items={groups.map(({ title, moves }) => ({ label: title, value: moves?.length ?? 0 }))} />}
    {queue === undefined ? <Empty title="The booking queue is unavailable for this account" /> :
      queue.length === 0 ? <Empty title="No moves in progress" /> : groups.map(({ title, moves }) => !!moves?.length &&
        <Section key={title} title={title}><div className="rows">{moves.map((move) => <LiveMoveRow key={move.moveId} move={move} />)}</div></Section>)}
  </>;
}

export function LiveMoveDetail({ id }: { id: string }) {
  const { state, api } = useStore();
  const base = useBase();
  const { move, contact } = state.operations ?? {};
  const record = move?.moveId === id ? move : contact?.moveId === id ? contact : undefined;
  const [withdraw, setWithdraw] = useState(false);
  const [instruction, setInstruction] = useState<Instruction>();
  const [instructionStatus, setInstructionStatus] = useState('');
  const issue = useOperation();
  const zone = api!.session.timeZone;
  useEffect(() => {
    if (!instruction) return;
    const timer = window.setTimeout(() => setInstruction(undefined), Math.max(0, Date.parse(instruction.usableUntil) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [instruction]);
  if (!record) return <Empty title="This move is unavailable for this account" />;
  const current = ['submitted', 'unknown', 'conflict'].includes(record.state);
  const observations = move?.bookingObservations ?? [];
  const readback = canOperate(api!, 'reconcile_booking_move') && current;
  const steps: { label: string; state: 'done' | 'warn' | 'next' | 'risk' }[] = [
    { label: 'Prepared', state: 'done' },
    ...(record.state === 'withdrawn'
      ? [{ label: 'Withdrawn', state: 'risk' as const }]
      : [
        { label: 'Submitted', state: record.state === 'prepared' ? 'next' as const : 'done' as const },
        ...(record.state === 'unknown' ? [{ label: 'Reply missing', state: 'warn' as const }] : []),
        ...(record.state === 'conflict' ? [{ label: 'Conflict', state: 'warn' as const }] : []),
        record.state === 'not_applied' ? { label: 'Not applied', state: 'risk' as const }
          : record.state === 'superseded' ? { label: 'Superseded', state: 'warn' as const }
          : { label: 'Confirmed', state: record.state === 'confirmed' ? 'done' as const : 'next' as const },
      ]),
  ];
  return <>
    <PageHead title={<>Move <span className="ref">{state.cases[record.caseId]?.label ?? record.caseId}</span></>}
      back={{ to: base === '/booker' ? base : `${base}/moves`, label: base === '/booker' ? 'Booking queue' : 'Moves' }}
      sub={move?.submittedAt && `Submitted ${dateTime(move.submittedAt, zone)}`}
      aside={<Pill tone={record.state === 'confirmed' ? 'ok' : ['unknown', 'conflict', 'superseded'].includes(record.state) ? 'warn' : ['not_applied', 'withdrawn'].includes(record.state) ? 'risk' : 'info'}>{moveText(record.state)}</Pill>} />
    <ol className="track">{steps.map((s) => <li key={s.label} className={`is-${s.state}`}><span className="track-dot" />{s.label}</li>)}</ol>
    <div className="split">
      <div className="split-main">
        {(record.state === 'unknown' || record.state === 'conflict') && <Notice tone="warn">
          {record.state === 'unknown' ? 'The hospital reply is missing. Both places stay held until verified.' : 'The hospital observations conflict. Both places stay held until reconciled.'}
          {record.nextReviewAt && ` Next review ${dateTime(record.nextReviewAt, zone)}.`}
        </Notice>}
        {move?.moveId === id && move.origin && move.destination && <Section title="The change">
          <div className="held">{([['Original place', move.origin], ['New place', move.destination]] as const).map(([label, end]) =>
            <div className="held-slot" key={label}>
              <span className="held-label">{label}</span>
              <strong>{end.start ? dateTime(end.start, zone) : end.disposition === 'waiting' ? 'On the waiting list' : sentence(end.disposition)}</strong>
              <span className="held-sub">{end.sessionRef ?? ('waitingListRef' in end ? end.waitingListRef : undefined)}{end.start && ` · ${words(end.disposition)}`}</span>
            </div>)}</div>
        </Section>}
        {record.state === 'prepared' && canOperate(api!, 'submit_booking_move') && <Section title="Hospital preflight checks">
          <Preflight onSubmit={async (payload) => {
            await api!.post('/moves/{move}/submit', { path: { move: id }, body: payload, version: record.version });
            api!.refresh();
          }} />
        </Section>}
        {record.state === 'prepared' && canOperate(api!, 'withdraw_prepared_move') &&
          <div className="actions"><Btn onClick={() => setWithdraw(true)}>Withdraw prepared move</Btn></div>}
        {record.state === 'submitted' && canOperate(api!, 'issue_booking_instruction') && <Section title="Booking instruction">
          {issue.error && <Notice tone="risk">{issue.error}</Notice>}
          {!!instructionStatus && !instruction && <Notice tone="warn">Verify the hospital record before any further action.</Notice>}
          {!instructionStatus && <Btn variant="primary" disabled={issue.busy} onClick={() => {
            void issue.run(async () => {
              const reply = await api!.post('/moves/{move}/execution-instructions', { path: { move: id }, body: {}, version: record.version });
              setInstructionStatus(reply.instructionStatus);
              setInstruction(reply.instruction);
            });
          }}>{issue.busy ? 'Requesting…' : 'Request booking instruction'}</Btn>}
          {instruction && <Card>
            <KV items={[
              ['Case', instruction.endpoints.caseRef],
              ['Procedure', `${procedureName(instruction.endpoints.procedure)} · ${instruction.endpoints.side}`],
              ['Use by', dateTime(instruction.usableUntil, zone)],
            ]} />
            <div className="held">{(['origin', 'destination'] as const).map((key) => {
              const slot = instruction.endpoints.slots[key];
              return <div className="held-slot" key={key}>
                <span className="held-label">{key === 'origin' ? 'Original place' : 'New place'}</span>
                <strong>{slot.start ? dateTime(slot.start, zone) : sentence(slot.disposition)}</strong>
                <span className="held-sub">{slot.sessionRef ?? ('waitingListRef' in slot ? slot.waitingListRef : undefined)}</span>
              </div>;
            })}</div>
          </Card>}
        </Section>}
        {readback && <Section title="Verify both ends in the hospital record">
          <ReadbackForm observations={observations} zone={zone} supervises={canOperate(api!, 'supervise_booking_move')}
            allowSuperseded={record.state !== 'submitted'} onSubmit={async (payload) => {
              await api!.post('/moves/{move}/reconciliations', { path: { move: id }, body: payload, version: record.version });
              api!.refresh();
            }} />
        </Section>}
        {record.state === 'confirmed' && <Notice tone="ok">The hospital booking has been confirmed.</Notice>}
        {record.state === 'confirmed' && contact && <>
          {api!.session.roles.includes('clerk') && <div className="actions"><Link to={`/clerk/calls?c=${id}`} className="link">Open in Calls queue</Link></div>}
          <Section title="Patient contact"><ContactPanel id={id} /></Section>
        </>}
        {record.state === 'not_applied' && <Notice>The hospital record shows the original arrangement.</Notice>}
        {record.state === 'superseded' && <Notice tone="warn">This move was superseded by another hospital arrangement.</Notice>}
        {record.state === 'withdrawn' && <Notice>This prepared move was withdrawn before submission.</Notice>}
      </div>
      <aside className="split-side">
        <Section title="Published observations">{observations.length ? <div className="rows">{observations.map((observation) =>
          <div className="row" key={observation.bookingObservationId}>
            <span className="row-main"><strong>{observation.sessionRef} · {words(observation.disposition)}</strong><small>{dateTime(observation.startsAt, zone)}</small></span>
          </div>,
        )}</div> : <Empty title="No published observations shown" />}</Section>
      </aside>
    </div>
    <Modal open={withdraw} onClose={() => setWithdraw(false)} title="Withdraw prepared move">
      {withdraw && <OperationForm label="Withdraw move" onCancel={() => setWithdraw(false)} onSubmit={async (values) => {
        await api!.post('/moves/{move}/withdrawals', { path: { move: id }, body: { reason: field(values, 'reason') }, version: record.version });
        setWithdraw(false);
        api!.refresh();
      }}>
        <Field label="Withdrawal reason"><textarea name="reason" required maxLength={512} /></Field>
      </OperationForm>}
    </Modal>
  </>;
}

function Preflight({ onSubmit }: { onSubmit: (payload: ApiBody<'/moves/{move}/submit'>) => Promise<void> }) {
  return <OperationForm label="Record hospital checks" onSubmit={(values) => onSubmit({
    origin: { reference: field(values, 'originRef'), observedAt: field(values, 'originTime') },
    destination: { reference: field(values, 'destinationRef'), observedAt: field(values, 'destinationTime') },
  })}>
    <Section title="Original arrangement">
      <Referenced label="Original arrangement reference" name="originRef" />
      <ObservedAt name="originTime" precision="milliseconds" />
    </Section>
    <Section title="New place">
      <Referenced label="Destination vacancy reference" name="destinationRef" />
      <ObservedAt name="destinationTime" precision="milliseconds" />
    </Section>
  </OperationForm>;
}

function EndpointReadback({ label, name, dispositions, observations, zone }: {
  label: string; name: string; dispositions: string[]; observations: BookingObservation[]; zone: string;
}) {
  const [disposition, setDisposition] = useState('');
  const matching = observations.filter((item) => disposition === 'released' ? ['cancelled', 'deferred'].includes(item.disposition) : item.disposition === 'booked');
  return <Section title={label}>
    <Field label="Hospital result">
      <select name={`${name}-disposition`} value={disposition} required onChange={(event) => setDisposition(event.target.value)}>
        <option value="" disabled>Choose one</option>
        {dispositions.map((value) => <option key={value} value={value}>{value === 'placed' ? 'Placed with no duplicate booking' : sentence(value)}</option>)}
      </select>
    </Field>
    {['booked', 'released'].includes(disposition) && <Field label="Published booking observation">
      <select name={`${name}-observation`} required defaultValue={matching.length === 1 ? matching[0].bookingObservationId : ''}>
        <option value="" disabled>{matching.length ? 'Choose an observation' : 'No matching observations published'}</option>
        {matching.map((item) => <option key={item.bookingObservationId} value={item.bookingObservationId}>
          {item.sessionRef} · {dateTime(item.startsAt, zone)} · {item.disposition}
        </option>)}
      </select>
    </Field>}
    <Referenced label="Readback reference" name={`${name}-reference`} />
    <ObservedAt name={`${name}-time`} precision="milliseconds" />
  </Section>;
}

function ReadbackForm({ observations, zone, supervises, allowSuperseded, onSubmit }: {
  observations: BookingObservation[]; zone: string; supervises: boolean; allowSuperseded: boolean;
  onSubmit: (payload: ApiBody<'/moves/{move}/reconciliations'>) => Promise<void>;
}) {
  type Outcome = ApiBody<'/moves/{move}/reconciliations'>['outcome'];
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const outcomes: { value: Outcome; label: string }[] = [
    { value: 'confirmed', label: 'Confirmed' },
    { value: 'not_applied', label: 'Hospital did not apply the change' },
    { value: 'unknown', label: 'Reply missing' },
    { value: 'conflict', label: 'Conflicting observations' },
  ];
  if (supervises && allowSuperseded) outcomes.push({ value: 'superseded', label: 'Superseded by another arrangement' });
  const final = ['confirmed', 'not_applied', 'superseded'].includes(outcome);
  const origin = outcome === 'confirmed' ? ['released', 'placed'] : outcome === 'not_applied' ? ['booked', 'waiting'] : ['booked', 'released', 'waiting', 'placed'];
  const destination = outcome === 'confirmed' ? ['booked'] : outcome === 'not_applied' ? ['vacant'] : ['booked', 'vacant', 'unavailable'];
  return <OperationForm label="Record hospital result" onSubmit={(values) => {
    const read = (name: string) => {
      const disposition = field(values, `${name}-disposition`);
      return {
        disposition, reference: field(values, `${name}-reference`), observedAt: field(values, `${name}-time`),
        bookingObservationId: field(values, `${name}-observation`) || undefined,
        noDuplicateBooking: disposition === 'placed' || undefined,
      };
    };
    if (!outcome) throw new Error('Choose a move outcome.');
    return onSubmit({
      outcome,
      ...(final ? { origin: read('origin'), destination: read('destination'), finalityRef: field(values, 'finalityRef') } : {}),
      ...(outcome === 'superseded' ? { finalArrangement: read('final') } : {}),
    });
  }}>
    <Field label="Move outcome">
      <select required value={outcome} onChange={(event) => setOutcome(outcomes.find((item) => item.value === event.target.value)?.value ?? '')}>
        <option value="" disabled>Choose an outcome</option>
        {outcomes.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </Field>
    {final && <div key={outcome}>
      <EndpointReadback label="Original arrangement" name="origin" dispositions={origin} observations={observations} zone={zone} />
      <EndpointReadback label="Destination" name="destination" dispositions={destination} observations={observations} zone={zone} />
      {outcome === 'superseded' && <EndpointReadback label="Final arrangement" name="final" dispositions={['booked', 'waiting']} observations={observations} zone={zone} />}
      <Referenced label="Hospital finality reference" name="finalityRef" />
    </div>}
  </OperationForm>;
}
