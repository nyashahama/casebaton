import { useEffect, useState } from 'react';
import { canOperate, recordContactOutcome, type ContactDetail } from '../data/operations';
import { useStore } from '../data/store';
import { useSearch } from '../router';
import { Card, Empty, Field, Icon, KV, Notice, PageHead, Pill } from '../ui/ui';
import { dateTime, field, fieldChoice, OperationForm, Referenced, sentence } from './operation-ui';

export function LiveCalls() {
  const { api, state } = useStore();
  const list = state.operations?.moves?.filter((move) => move.work === 'patient_contact');
  const query = useSearch().get('c');
  const [selected, select] = useState<string>();
  const id = selected ?? query ?? list?.[0]?.moveId;
  return <>
    <PageHead title="Calls" sub="Check the authorised booking, recipient and contact channel before confirming the move." />
    {list === undefined ? <Empty title="The contact queue is unavailable for this account" /> :
      !list.length && !id ? <Empty title="No confirmed moves awaiting patient contact" /> :
        <div className="md">
          <div className="md-list">
            {list.map((move) => <button type="button" key={move.moveId} className={`row row-btn ${move.moveId === id ? 'is-sel' : ''}`}
              onClick={() => select(move.moveId)}>
              <span className="row-icon"><Icon name="phone" size={14} /></span>
              <span className="row-main"><strong>{state.cases[move.caseId]?.label ?? move.caseId}</strong><small>Confirmed move</small></span>
            </button>)}
          </div>
          {id && api && <ContactPanel key={id} id={id} />}
        </div>}
  </>;
}

export function ContactPanel({ id }: { id: string }) {
  const { api, state } = useStore();
  const path = '/moves/{move}/patient-contact';
  const [contact, setContact] = useState<ContactDetail>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void api!.get(path, { path: { move: id } }).then((value) => {
      if (current) setContact(value);
    }, (failure: unknown) => {
      if (current) setError(failure instanceof Error ? failure.message : 'The contact record could not be loaded.');
    });
    return () => { current = false; };
  }, [api, id]);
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
  if (error) return <Notice tone="risk">{error}</Notice>;
  if (!contact) return <p role="status">Loading contact record…</p>;
  const { bookingId, bookingObservationId, permissionId, attemptId } = contact;
  const canAuthorise = contact.contactStatus === 'ready_for_verification' && canOperate(api!, 'authorise_patient_contact');
  const final = contact.outcome === 'delivered' || contact.outcome === 'cancelled';
  const ownsAttempt = !contact.attemptOwnerStaffId || contact.attemptOwnerStaffId === api!.session.staffId || canOperate(api!, 'supervise_patient_contact');
  const canRecord = !final && canOperate(api!, 'record_patient_contact') && ownsAttempt;
  const zone = api!.session.timeZone;
  return <Card className="call">
    <div className="call-head">
      <h2 className="call-title">{state.cases[contact.caseId]?.label ?? contact.caseId}</h2>
      <Pill tone={contact.contactStatus === 'authorised' || final ? 'ok' : 'info'}>{sentence(contact.contactStatus)}</Pill>
    </div>
    {contact.reason && <Notice tone="warn">{sentence(contact.reason)}</Notice>}
    {contact.nextReviewAt && <Notice tone="info">Next contact review {dateTime(contact.nextReviewAt, zone)}.</Notice>}
    {contact.contactStatus === 'verify_contact_record' && <Notice tone="warn">Check the hospital contact record before making another attempt.</Notice>}
    {canAuthorise && contact.channel && <KV items={[['Channel to verify', sentence(contact.channel)]]} />}
    {canAuthorise && bookingId && bookingObservationId && permissionId && <OperationForm label="Authorise contact" onSubmit={async (values) => {
      const result = await api!.post(path, {
        path: { move: id }, version: contact.version,
        body: {
          bookingId, bookingObservationId, permissionId,
          recipientRef: field(values, 'recipientRef'), recipientAuthorityRef: field(values, 'recipientAuthorityRef'),
          verifiedChannelRef: field(values, 'verifiedChannelRef'),
        },
      });
      setContact(result);
    }}>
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
