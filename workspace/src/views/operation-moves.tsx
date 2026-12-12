import type { ApiBody, ApiResult } from '../data/api';
import { useEffect, useState } from 'react';
import { canOperate, type BookingObservation, type MoveSummary } from '../data/operations';
import { useStore } from '../data/store';
import { shiftReturn, useBase } from '../roles';
import { Link, returnLink } from '../router';
import { Btn, Card, Empty, UnavailablePage, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { ContactPanel } from './operation-contact';
import { BookingBoard, MoveProgress } from './booking-board';
import { localMinute } from '../data/live';
import { when } from '../data/time';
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
  const { state, api } = useStore();
  const base = useBase();
  const zone = api!.session.timeZone;
  const owner = move.ownerStaffId === api!.session.staffId ? 'You' : move.ownerStaffId ? 'Assigned booker' : '';
  const held = move.state === 'unknown' || move.state === 'conflict';
  return <Link rememberOrigin to={`${base}/moves/${move.moveId}`} className="row row-btn">
    <span className="row-icon"><Icon name="handoff" size={14} /></span>
    <span className="row-main">
      <strong className="ref num">{state.cases[move.caseId]?.label ?? 'Assigned case'}</strong>
      {move.origin && move.destination && <small className="move-places">
        <span>Original · {move.origin.start ? `${move.origin.sessionRef} · ${dateTime(move.origin.start, zone)}` : 'Waiting list'}</span>
        <span>{move.state === 'confirmed' ? 'Confirmed' : 'Proposed'} · {move.destination.sessionRef} · {dateTime(move.destination.start, zone)}</span>
      </small>}
      {move.work === 'booking' && <small className={held || move.instructionVerificationRequired ? 'move-caution' : undefined}>{owner && owner + ' · '}
        {held ? 'Keep both places held. Check the hospital record. Do not call to confirm.' :
          move.instructionVerificationRequired ? 'Verify the hospital record before any further action. Do not call to confirm.' :
            move.state === 'prepared' ? 'Check both places before submission' : 'Review the submitted change'}
      </small>}
      {move.nextReviewAt && <small>Next review {dateTime(move.nextReviewAt, zone)}</small>}
      {move.work === 'patient_contact' && <small>Confirmed · awaiting patient contact</small>}
    </span>
    <Pill tone={move.state === 'confirmed' ? 'ok' : move.state === 'unknown' || move.state === 'conflict' ? 'warn' : 'info'}>{moveText(move.state)}</Pill>
    <Icon name="chevron" size={13} className="row-go" />
  </Link>;
}

export function LiveMovesList({ title = 'Moves', filter = 'active' }: { title?: string; filter?: 'active' | 'done' | 'all' }) {
  const { state } = useStore();
  const queue = state.operations?.moves;
  const needsCheck = (move: MoveSummary) => move.work === 'booking' &&
    (move.state === 'unknown' || move.state === 'conflict' || move.instructionVerificationRequired);
  const show = filter === 'all' ? queue : queue?.filter((move) => filter === 'active' ? move.work !== 'history' : move.work === 'history')
    .sort((a, b) => Number(!!needsCheck(b)) - Number(!!needsCheck(a)));
  return <>
    <PageHead title={title} sub={filter === 'done' ? 'Outcomes for booking changes within your case access.' : 'Track booking changes against the official hospital record.'} />
    {show === undefined ? <Empty title="The move queue is unavailable for this account" /> :
      show.length ? <div className="rows">{show.map((move) => <LiveMoveRow key={move.moveId} move={move} />)}</div> :
        <Empty title={filter === 'done' ? 'No completed moves within your case access' : 'No active moves visible to your account'} />}
  </>;
}

export function LiveBookingQueue() {
  const { state, api } = useStore();
  const { timeZone, staffId } = api!.session;
  const entries = state.operations?.moves?.filter(move => move.work === 'booking').map(move => ({
    id: move.moveId,
    reference: state.cases[move.caseId]?.label ?? 'Assigned case',
    state: move.state,
    owner: move.ownerStaffId === staffId ? 'You' : move.ownerStaffId ? 'Assigned booker' : undefined,
    verificationRequired: move.instructionVerificationRequired,
    origin: move.origin && {
      time: move.origin.start ? dateTime(move.origin.start, timeZone)
        : move.origin.disposition === 'waiting' ? 'Waiting list' : sentence(move.origin.disposition),
      source: move.origin.sessionRef ?? move.origin.waitingListRef,
    },
    destination: move.destination && { time: dateTime(move.destination.start, timeZone), source: move.destination.sessionRef },
    timing: move.nextReviewAt ? 'Next review ' + when(localMinute(move.nextReviewAt, timeZone), state.clock) : undefined,
  }));
  return <BookingBoard entries={entries} />;
}

export function LiveMoveDetail({ id }: { id: string }) {
  const { state, api } = useStore();
  const base = useBase();
  const { move, contact } = state.operations ?? {};
  const record = move?.moveId === id ? move : contact?.moveId === id ? contact : undefined;
  const [withdraw, setWithdraw] = useState(false);
  const [instruction, setInstruction] = useState<Instruction>();
  const [attempted, setAttempted] = useState(false);
  const issue = useOperation();
  const zone = api!.session.timeZone;
  useEffect(() => {
    if (!instruction) return;
    const timer = window.setTimeout(() => setInstruction(undefined), Math.max(0, Date.parse(instruction.usableUntil) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [instruction]);
  if (!record) return <UnavailablePage title="This move is unavailable for this account" />;
  const current = ['submitted', 'unknown', 'conflict'].includes(record.state);
  const observations = move?.bookingObservations ?? [];
  const proof = move?.reconciliation;
  const verify = move?.instructionVerificationRequired || attempted;
  const needsVerification = record.state === 'submitted' && verify && !instruction && !issue.busy;
  const confirmed = record.state === 'confirmed';
  const readback = canOperate(api!, 'reconcile_booking_move') && current;
  const stamp = (iso: string) => when(localMinute(iso, zone), state.clock);
  return <>
    <PageHead title={<>Move <span className="ref">{state.cases[record.caseId]?.label ?? 'Assigned case'}</span></>}
      back={shiftReturn(base) ?? returnLink({
        [`${base}/cases/${record.caseId}`]: 'Back to case',
        [`${base}/moves`]: 'Back to moves',
        [`${base}/history`]: 'Back to completed moves',
      }) ??
        { to: base === '/booker' ? base : `${base}/moves`, label: base === '/booker' ? 'Booking queue' : 'Moves' }}
      sub={proof ? `Verified ${dateTime(proof.verifiedAt, zone)}` : move?.submittedAt && `Submitted ${dateTime(move.submittedAt, zone)}`}
      aside={<Pill tone={record.state === 'confirmed' ? 'ok' : ['unknown', 'conflict', 'superseded'].includes(record.state) ? 'warn' : ['not_applied', 'withdrawn'].includes(record.state) ? 'risk' : 'info'}>{moveText(record.state)}</Pill>} />
    {needsVerification && <Notice tone="warn">Verify the hospital record before any further action. A one-time instruction may already have been used. Do not repeat the booking change or call to confirm.</Notice>}
    <MoveProgress state={record.state} start={move && { label: 'Prepared', at: stamp(move.createdAt) }}
      submitted={move?.submittedAt && stamp(move.submittedAt)} outcome={proof && stamp(proof.verifiedAt)} />
    {!move && !confirmed && <Notice tone="warn">The hospital booker must verify this move. Do not call to confirm. Check Calls for authorised contact work.</Notice>}
    <div className={move ? 'split' : 'stack'}>
      <div className="split-main">
        {(record.state === 'unknown' || record.state === 'conflict') && <Notice tone="warn">
          {record.state === 'unknown' ? 'The hospital reply is missing. Both places stay held until verified.' : 'The hospital observations conflict. Both places stay held until reconciled.'} Do not call to confirm.
          {record.nextReviewAt && ` Next review ${dateTime(record.nextReviewAt, zone)}.`}
        </Notice>}
        {confirmed && <Notice tone="ok">The hospital booking has been confirmed.</Notice>}
        {proof && move && <Section title={confirmed ? 'Verified hospital result' : 'Hospital readback'} note={dateTime(proof.verifiedAt, zone)}>
          <div className="held">{(['origin', 'destination'] as const).map(key => {
            const end = proof[key];
            const place = move[key];
            return <div className="held-slot" key={key}>
              <span className="held-label">{key === 'origin' ? 'Original arrangement' : 'Destination'}</span>
              {end ? <>
                <strong>{place.sessionRef ?? 'Waiting list'} · {words(end.disposition)}</strong>
                {place.start && <span className="held-sub">{dateTime(place.start, zone)}</span>}
                {end.noDuplicateBooking && <span className="ok-text">No duplicate booking</span>}
                <small className="muted">Observed {dateTime(end.observedAt, zone)}</small>
              </> : <strong>No result recorded</strong>}
            </div>;
          })}</div>
          {confirmed && <p className="body-sm">Patient contact requires a separate authorisation. The contact team checks the permitted channel in Calls.</p>}
        </Section>}
        {move?.moveId === id && move.origin && move.destination && <Section title={proof ? 'Before the move' : needsVerification ? 'Original instruction' : 'Proposed change'}>
          <div className="held">{([['Original place', move.origin], [proof ? 'Destination before the move' : 'Proposed place', move.destination]] as const).map(([label, end]) =>
            <div className="held-slot" key={label}>
              <span className="held-label">{label}</span>
              <strong>{end.start ? dateTime(end.start, zone) : end.disposition === 'waiting' ? 'On the waiting list' : sentence(end.disposition)}</strong>
              <span className="held-sub">{end.sessionRef ?? ('waitingListRef' in end ? end.waitingListRef : undefined)}{end.start && ` · ${words(end.disposition)}`}</span>
              <small className="muted">Observed {dateTime(end.observedAt, zone)}</small>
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
        {record.state === 'submitted' && issue.error && <Notice tone="risk">{issue.error}</Notice>}
        {record.state === 'submitted' && !needsVerification && canOperate(api!, 'issue_booking_instruction') && <Section title="Booking instruction">
          {!verify && <Btn variant="primary" disabled={issue.busy} onClick={() => {
            void issue.run(async () => {
              // A lost response may mean the instruction already left the service.
              setAttempted(true);
              const reply = await api!.post('/moves/{move}/execution-instructions', { path: { move: id }, body: {}, version: record.version });
              setInstruction(reply.instruction);
            });
          }}>{issue.busy ? 'Requesting…' : 'Request booking instruction'}</Btn>}
          {issue.busy && <p role="status">Requesting one-time instruction…</p>}
          {instruction && <Card>
            <Notice tone="warn">One-time instruction. Check both places before changing the hospital record. If the reply is missing, verify the result before trying anything else.</Notice>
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
        {record.state === 'confirmed' && contact && <>
          {api!.session.roles.includes('clerk') && <div className="actions"><Link to={`/clerk/calls?c=${id}`} className="link">Open in Calls queue</Link></div>}
          <Section title="Patient contact"><ContactPanel id={id} /></Section>
        </>}
        {record.state === 'not_applied' && <Notice>The hospital record shows the original arrangement.</Notice>}
        {record.state === 'superseded' && <Notice tone="warn">This move was superseded by another hospital arrangement.</Notice>}
        {record.state === 'withdrawn' && <Notice>This prepared move was withdrawn before submission.</Notice>}
      </div>
      {move && <aside className="split-side">
        <Section title="Published observations" note="Hospital list">{observations.length ? <div className="rows">{observations.map((observation) =>
          <div className="row" key={observation.bookingObservationId}>
            <span className="row-main"><strong>{observation.sessionRef} · {words(observation.disposition)}</strong><small>{dateTime(observation.startsAt, zone)}</small><small>Observed {dateTime(observation.observedAt, zone)}</small></span>
          </div>,
        )}</div> : <Empty title="No published observations shown" />}</Section>
      </aside>}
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
      <select name={`${name}-observation`} required defaultValue="">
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
