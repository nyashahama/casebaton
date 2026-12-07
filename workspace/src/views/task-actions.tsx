import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../data/api';
import type { CaseFacts } from '../data/live';
import { useStore } from '../data/store';
import type { Task } from '../data/types';
import { Btn, Card, Check, Field, KV, Notice, Section } from '../ui/ui';
import { ObservedAt, sentence } from './operation-ui';

export function LiveTaskActions({ task, evidence = true }: { task: Task; evidence?: boolean }) {
  const { api } = useStore();
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState('');
  if (!api || !task.live || !['open', 'in_progress', 'awaiting_evidence'].includes(task.state)) return null;
  const details = task.live;
  const review = details.clinicalReview;
  const followUp = ['displacement_follow_up', 'patient_follow_up', 'move_follow_up', 'move_withdrawal_follow_up'].includes(details.kind);
  const command = async (action: string, fields: Record<string, string> = {}) => {
    setBusy(true);
    setMessage('');
    setSaved(false);
    try {
      await api.post(`/tasks/${task.id}/actions`, { action, reason: reason.trim() || 'Reviewed assigned work', ...fields }, details.version);
      setSaved(true);
      api.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The task could not be updated.');
    } finally {
      setBusy(false);
    }
  };
  return <>
    {evidence && ['funding', 'clinical', 'anaesthesia', 'resources'].includes(details.kind) &&
      <EvidenceForm key={task.id + ':' + details.version} task={task} />}
    <Section title="Task actions">
      <Card>
        <div className="form">
          {review && <KV items={[
            ['Published list', `${review.listedProcedure} · ${review.listedSide}`],
            ['Operative case', `${review.caseProcedure} · ${review.caseSide}`],
          ]} />}
          {review && !review.canConfirm && <Notice tone="warn">The current list is not ready for confirmation.</Notice>}
          {message && <Notice tone="risk">{message} <Btn onClick={api.refresh}>Refresh</Btn></Notice>}
          {saved && <Notice tone="ok">Task updated.</Notice>}
          <Field label={followUp ? 'Witnessed follow-up reference' : 'Action reason'}><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
          <div className="actions">
            {task.state === 'open' && <Btn disabled={busy} onClick={() => void command('acknowledge')}>Accept task</Btn>}
            {(followUp || review?.canConfirm) && <Btn variant="primary" disabled={busy || !reason.trim()}
              onClick={() => void command('resolve', review ? { bookingObservationId: review.bookingObservationId } : {})}>
              {review ? 'Confirm current list' : 'Resolve follow-up'}
            </Btn>}
            {task.escalation !== '—' && <Btn disabled={busy || !reason.trim()} onClick={() => void command('escalate')}>Escalate</Btn>}
          </div>
          {details.assignees && (details.assignees.length ? <div className="form-row">
            <Field label="Hand over to" hint="People who can see this case and manage its tasks.">
              <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
                <option value="">Choose a person</option>
                {details.assignees.map((person) => <option key={person.staffId} value={person.staffId}>{person.name}</option>)}
              </select>
            </Field>
            <div className="field"><Btn disabled={busy || !assignee || !reason.trim()} onClick={() => void command('handover', { ownerStaffId: assignee })}>Hand over</Btn></div>
          </div> : <p className="body-sm">Nobody else can take this task over.</p>)}
        </div>
      </Card>
    </Section>
  </>;
}

type EvidenceState = { facts: CaseFacts } | { error: string };

function EvidenceForm({ task }: { task: Task }) {
  const { api } = useStore();
  const [read, setRead] = useState<EvidenceState>();
  const [review, setReview] = useState(0);
  const live = task.live!;
  const casePath = `/cases/${task.caseId}`;
  const target = live.openingId ? `?openingId=${live.openingId}` : live.bookingId ? `?bookingId=${live.bookingId}` : '';
  useEffect(() => {
    if (!api) return;
    let current = true;
    setRead(undefined);
    api.get<CaseFacts>(casePath + target).then((facts) => {
      if (current) setRead({ facts });
    }, (error) => {
      if (current) setRead({ error: error instanceof Error ? error.message : 'Evidence target unavailable.' });
    });
    return () => { current = false; };
  }, [api, casePath, target, review]);
  if (!api) return null;
  if (!read) return <Notice tone="info">Loading current evidence target.</Notice>;
  if ('error' in read) return <Notice tone="warn">Evidence target unavailable. {read.error}</Notice>;
  const facts = read.facts;
  const funding = live.kind === 'funding';
  const permitted = funding ? facts.permittedActions.includes('verify_funding') : api.session.capabilities.includes(`verify_${live.kind}`);
  if (!permitted) return <Notice tone="warn">Your current grant does not allow this evidence to be recorded.</Notice>;
  if (facts.holdReason && funding) return <Notice tone="warn">Funding verification is on hold. {facts.holdReason.replaceAll('_', ' ')}.</Notice>;
  return <EvidenceFields key={review} title={task.title} facts={facts} funding={funding} onReview={() => setReview(review + 1)}
    save={async (fields) => {
      await api.post(casePath + '/evidence', {
        kind: live.kind, status: fields.status,
        ...(facts.openingId ? { openingId: facts.openingId, openingVersion: facts.openingVersion } : { bookingId: facts.bookingId }),
        issuer: fields.issuer, sourceRef: fields.reference, observedAt: fields.observedAt,
        scope: { facilityId: api.session.facilityId, ...(funding ? { planId: facts.planId } : {}),
          providerId: facts.providerId, procedure: facts.procedure, side: facts.side,
          validFrom: fields.from, validThrough: fields.through },
      }, facts.caseVersion);
      api.refresh();
    }} />;
}

type EvidenceInput = { issuer: string; reference: string; observedAt: string; status: string; from: string; through: string };

function EvidenceFields({ title, facts, funding, save, onReview }: {
  title: string; facts: CaseFacts; funding: boolean; save(fields: EvidenceInput): Promise<void>; onReview(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ content: ReactNode; ok: boolean }>();
  const [stale, setStale] = useState(false);
  const [checked, setChecked] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const observedAt = field('observedAt');
    setBusy(true);
    setResult(undefined);
    try {
      await save({ issuer: field('issuer'), reference: field('reference'), observedAt, status: field('status'),
        from: field('from'), through: field('through') });
      setResult({ ok: true, content: 'Evidence saved.' });
    } catch (error) {
      setStale(error instanceof ApiError && error.status === 412);
      setResult({ ok: false, content: error instanceof Error ? error.message : 'Evidence could not be saved.' });
    } finally {
      setBusy(false);
    }
  }

  return <Section title={title} note={`Case version ${facts.caseVersion}`}>
    <Card><form className="form" onSubmit={submit}>
      <KV items={[
        [facts.openingId ? 'Opening date' : 'Booking date', facts.bookingDate], ['Provider', facts.providerId ?? '—'],
        ['Procedure and side', `${facts.procedure} · ${facts.side}`],
        ...(funding ? [['Plan', facts.planId ?? '—'] as [string, string]] : []),
      ]} />
      {result && <Notice tone={result.ok ? 'ok' : 'risk'}>{result.content} {stale && <Btn onClick={onReview}>Review updated booking</Btn>}</Notice>}
      <div className="form-row">
        <Field label="Source issuer"><input name="issuer" required /></Field>
        <Field label="Source record reference"><input name="reference" required /></Field>
        <ObservedAt />
      </div>
      <div className="form-row">
        <Field label="Decision"><select name="status">{(funding ? ['approved'] : ['verified', 'needs_review', 'unavailable', 'denied', 'withdrawn'])
          .map((status) => <option key={status} value={status}>{sentence(status)}</option>)}</select></Field>
        <Field label="Valid from"><input type="date" name="from" defaultValue={facts.bookingDate} required /></Field>
        <Field label="Valid through"><input type="date" name="through" defaultValue={facts.bookingDate} required /></Field>
      </div>
      <Check checked={checked} onChange={() => setChecked(!checked)}>I checked that the source record applies to these booking details.</Check>
      <div><Btn variant="primary" type="submit" disabled={busy || stale || !checked || result?.ok}>Save evidence</Btn></div>
    </form></Card>
  </Section>;
}
