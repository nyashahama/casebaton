import { useEffect, useState } from 'react';
import { canOperate, contactHold, recordContactOutcome, type ContactDetail } from '../data/operations';
import { useStore } from '../data/store';
import { ApiError } from '../data/api';
import { dayTime } from '../data/time';
import { shiftReturn } from '../roles';
import { Link, navigate, useSearch } from '../router';
import { Btn, Card, Empty, Field, Icon, KV, Notice, PageHead, Pill } from '../ui/ui';
import { dateTime, field, fieldChoice, OperationForm, Referenced, sentence } from './operation-ui';

export function LiveCalls() {
  const { api, state } = useStore();
  const list = state.operations?.moves?.filter((move) => move.work === 'patient_contact');
  const query = useSearch().get('c');
  const id = query ?? list?.[0]?.moveId;
  const receiptOnly = id && !list?.some(move => move.moveId === id);
  const back = <Link className="link" to="/clerk/calls">Back to calls</Link>;
  const callPath = (moveId: string) => '/clerk/calls?c=' + encodeURIComponent(moveId);
  return <>
    <PageHead title="Calls" back={shiftReturn('/clerk')} sub="Check the authorised booking, recipient and contact channel before confirming the move." />
    {list === undefined ? <Empty title="The contact queue is unavailable for this account" /> :
      !list.length && !id ? <Empty title="No confirmed moves awaiting patient contact" /> :
        <div className={receiptOnly ? "stack" : "md"}>
          {receiptOnly ? back : <div className="md-list">
            {list.map((move) => <Link key={move.moveId} className={`row row-btn ${move.moveId === id ? 'is-sel' : ''}`}
              to={callPath(move.moveId)} aria-current={move.moveId === id ? 'page' : undefined}>
              <span className="row-icon"><Icon name="phone" size={14} /></span>
              <span className="row-main"><strong>{state.cases[move.caseId]?.label ?? 'Assigned case'}</strong><small>{move.nextReviewAt ? `Review ${dateTime(move.nextReviewAt, api!.session.timeZone)}` : 'Confirmed move · Check contact'}</small></span>
            </Link>)}
          </div>}
          {id && api && <ContactPanel key={id} id={id} onRecorded={() => navigate(callPath(id))} />}
        </div>}
  </>;
}

export function ContactPanel({ id, onRecorded }: { id: string; onRecorded?: () => void }) {
  const { api, state } = useStore();
  const path = '/moves/{move}/patient-contact';
  const [contact, setContact] = useState<ContactDetail>();
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [revision, reread] = useState(0);
  const [recordedAt, setRecordedAt] = useState<string>();
  useEffect(() => {
    let current = true;
    setError('');
    setContact(undefined);
    void api!.get(path, { path: { move: id } }).then((value) => {
      if (current) setContact(value);
    }, (failure: unknown) => {
      if (current) setError(failure instanceof Error ? failure.message : 'The contact record could not be loaded.');
    });
    return () => { current = false; };
  }, [api, id, revision]);
  const instruction = contact?.instruction;
  useEffect(() => {
    if (!instruction) return;
    const timer = window.setTimeout(() => {
      setContact((current) => current?.instruction === instruction
        ? { ...current, instruction: undefined, contactStatus: 'verify_contact_record' }
        : current);
    }, Math.max(0, Date.parse(instruction.usableUntil) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [instruction]);
  const check = <Btn size="sm" onClick={() => reread(n => n + 1)}>Check saved result</Btn>;
  if (error) return <Notice tone="risk" action={check}>{error}</Notice>;
  if (!contact) return <p role="status">Loading contact record…</p>;
  const { bookingId, bookingObservationId, permissionId, attemptId } = contact;
  const canAuthorise = !uncertain && contact.contactStatus === 'ready_for_verification' && canOperate(api!, 'authorise_patient_contact');
  const final = contact.outcome === 'delivered' || contact.outcome === 'cancelled';
  const held = contact.contactStatus === 'suppressed' || contact.contactStatus === 'move_not_confirmed';
  const ownsAttempt = !contact.attemptOwnerStaffId || contact.attemptOwnerStaffId === api!.session.staffId || canOperate(api!, 'supervise_patient_contact');
  const canRecord = !final && canOperate(api!, 'record_patient_contact') && ownsAttempt;
  const zone = api!.session.timeZone;
  const c = state.cases[contact.caseId];
  return <Card className="call">
    <div className="call-head">
      <h2 className="call-title">{c?.label ?? 'Assigned case'}</h2>
      <Pill tone={held ? 'warn' : contact.contactStatus === 'authorised' || final ? 'ok' : 'info'}>{held ? 'Contact on hold' : sentence(contact.contactStatus)}</Pill>
    </div>
    {c?.slot && <p className="body-sm">Published booking · {dayTime(c.slot.start)} · {c.eye} eye</p>}
    {uncertain && !final && <Notice tone="warn" action={check}>The authorisation reply is uncertain. Do not contact the patient. Check the hospital contact record and ask the supervisor to reconcile any attempt.</Notice>}
    {held && !final && !uncertain && <Notice tone="warn" action={check}>{contactHold(contact.reason)}</Notice>}
    {contact.nextReviewAt && <Notice tone="info">Next contact review {dateTime(contact.nextReviewAt, zone)}.</Notice>}
    {contact.contactStatus === 'verify_contact_record' && !uncertain && <Notice tone="warn" action={check}>Check the hospital contact record before making another attempt.</Notice>}
    {canAuthorise && contact.channel && <KV items={[['Channel to verify', sentence(contact.channel)]]} />}
    {canAuthorise && bookingId && bookingObservationId && permissionId && <OperationForm label="Authorise contact" onSubmit={async (values) => {
      const result = await api!.post(path, {
        path: { move: id }, version: contact.version,
        body: {
          bookingId, bookingObservationId, permissionId,
          recipientRef: field(values, 'recipientRef'), recipientAuthorityRef: field(values, 'recipientAuthorityRef'),
          verifiedChannelRef: field(values, 'verifiedChannelRef'),
        },
      }).catch((failure: unknown) => {
        if (!(failure instanceof ApiError) || failure.status >= 500) setUncertain(true);
        throw failure;
      });
      setContact(result);
    }}>
      <p className="body-sm">Check the recipient, authority and channel in the hospital record. Only a current authorisation permits a confirmation call.</p>
      <Referenced label="Verified recipient reference" name="recipientRef" />
      <Referenced label="Recipient authority reference" name="recipientAuthorityRef" />
      <Referenced label="Verified contact channel reference" name="verifiedChannelRef" />
    </OperationForm>}
    {contact.instruction && <KV items={[
      ['Confirmed booking', dateTime(contact.instruction.startsAt, zone)],
      ['Authorised channel', sentence(contact.instruction.channel)],
      ['Hospital channel reference', contact.instruction.verifiedChannelRef],
      ['Use by', dateTime(contact.instruction.usableUntil, zone)],
    ]} />}
    {contact.outcome && <Notice tone={final ? 'ok' : 'info'}>Recorded outcome · {sentence(contact.outcome)}</Notice>}
    {final && <p className="body-sm">{recordedAt && `Saved ${dateTime(recordedAt, zone)} · `}This contact attempt is closed. No further call is due for it.</p>}
    {attemptId && !final && !ownsAttempt && <Notice tone="info">Another staff member owns this attempt. Only that staff member or a supervisor can record its outcome.</Notice>}
    {attemptId && canRecord && <OperationForm label="Record contact outcome" onSubmit={async (values) => {
      const result = await api!.post('/moves/{move}/patient-contact/{attempt}/outcomes', {
        path: { move: id, attempt: attemptId }, version: contact.version,
        body: {
          outcome: fieldChoice(values, 'outcome', ['delivered', 'cancelled', 'not_reached', 'wrong_recipient', 'ambiguous']),
          resultRef: field(values, 'resultRef'),
        },
      });
      setContact(recordContactOutcome(contact, result));
      setRecordedAt(new Date().toISOString());
      onRecorded?.();
      api!.refresh();
    }}>
      <Field label="Contact outcome"><select name="outcome" required defaultValue="">
        <option value="" disabled>Choose an outcome</option>
        <option value="delivered">Delivered</option><option value="cancelled">Cancelled</option>
        {!contact.outcome && <><option value="not_reached">Not reached</option>
          <option value="wrong_recipient">Wrong recipient</option><option value="ambiguous">Ambiguous</option></>}
      </select></Field>
      <Referenced label="Hospital contact result reference" name="resultRef" />
    </OperationForm>}
  </Card>;
}
