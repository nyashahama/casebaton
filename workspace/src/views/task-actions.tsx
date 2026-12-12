import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, holdMessage, isUncertainReply, type ApiBody, type ApiResult } from '../data/api';
import type { CaseFacts } from '../data/live';
import { collect, evidenceChanges, type OpeningSummary } from '../data/operations';
import { useStore } from '../data/store';
import type { Task } from '../data/types';
import { Btn, Card, Check, Field, KV, Notice, Section } from '../ui/ui';
import { dayTime } from '../data/time';
import { dateTime, ObservedAt, sentence } from './operation-ui';
import { procedureName } from '../data/words';
import { useTaskEdits } from './TaskReview';

type ClinicalReview = NonNullable<NonNullable<Task['live']>['clinicalReview']>;

export function LiveTaskActions({ task, evidence = true }: { task: Task; evidence?: boolean }) {
  const { api } = useStore();
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState('');
  const [loadedReview, setLoadedReview] = useState<ClinicalReview>();

  const details = task.live;
  const actionable = ['open', 'in_progress', 'awaiting_evidence'].includes(task.state);
  useTaskEdits(actionable && !busy && (!!reason.trim() || !!assignee));
  useEffect(() => {
    if (!api || !details || details.kind !== 'clinical_list_review' || details.clinicalReview) return;
    let active = true;
    api.get('/tasks/{task}', { path: { task: task.id } }).then((detail) => {
      if (active && detail.clinicalReview) setLoadedReview(detail.clinicalReview);
    }, () => undefined);
    return () => { active = false; };
  }, [api, task.id, details]);

  if (!api || !details || !actionable) return null;
  const review = details.clinicalReview ?? loadedReview;
  const followUp = ['displacement_follow_up', 'patient_follow_up', 'move_follow_up', 'move_withdrawal_follow_up'].includes(details.kind);
  const command = async (action: ApiBody<'/tasks/{task}/actions'>['action'],
    fields: Pick<ApiBody<'/tasks/{task}/actions'>, 'ownerStaffId' | 'bookingObservationId'> = {}) => {
    setBusy(true);
    setMessage('');
    setSaved(false);
    try {
      await api.post('/tasks/{task}/actions', { path: { task: task.id }, body: { action, reason: reason.trim() || 'Reviewed assigned work', ...fields }, version: details.version });
      setReason('');
      setAssignee('');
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
          <Field label={followUp ? 'Witnessed follow-up reference' : 'Action reason'}><input value={reason} disabled={busy} onChange={(event) => { setSaved(false); setReason(event.target.value); }} /></Field>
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
              <select value={assignee} disabled={busy} onChange={(event) => { setSaved(false); setAssignee(event.target.value); }}>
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
export type EvidenceKind = 'funding' | 'clinical' | 'anaesthesia' | 'resources';

const allEvidenceKinds: { kind: EvidenceKind; cap: string; label: string }[] = [
  { kind: 'funding', cap: 'verify_funding', label: 'Funding verification' },
  { kind: 'clinical', cap: 'verify_clinical', label: 'Clinical verification' },
  { kind: 'anaesthesia', cap: 'verify_anaesthesia', label: 'Anaesthesia verification' },
  { kind: 'resources', cap: 'verify_resources', label: 'Resources verification' },
];

export function CaseEvidenceRecorder({ caseId, kind, bookingId, openingId, title, onSaved }: {
  caseId: string; kind: EvidenceKind; bookingId?: string | null; openingId?: string | null; title: string; onSaved?: () => void;
}) {
  const { api } = useStore();
  const [read, setRead] = useState<EvidenceState>();
  const [review, setReview] = useState(0);
  const [previous, setPrevious] = useState<CaseFacts>();
  useEffect(() => {
    if (!api) return;
    let current = true;
    setRead(undefined);
    const query = openingId ? { openingId } : { bookingId: bookingId || undefined };
    api.get('/cases/{case}', { path: { case: caseId }, query }).then((facts) => {
      if (current) setRead({ facts });
    }, (error) => {
      if (current) setRead({ error: error instanceof Error ? error.message : 'Evidence target unavailable.' });
    });
    return () => { current = false; };
  }, [api, caseId, bookingId, openingId, review]);
  if (!api) return null;
  if (!read) return <Notice tone="info">Loading current evidence target.</Notice>;
  if ('error' in read) return <Notice tone="warn">Evidence target unavailable. {read.error}</Notice>;
  const facts = read.facts;
  const funding = kind === 'funding';
  const permitted = funding ? facts.permittedActions.includes('verify_funding') : api.session.capabilities.includes(`verify_${kind}`);
  if (!permitted) return <Notice tone="warn">Your current grant does not allow this evidence to be recorded.</Notice>;
  if (facts.holdReason && funding) return <Notice tone="warn">Funding verification is on hold. {holdMessage(facts.holdReason)}</Notice>;
  const complete = (saved: ApiResult<'post', '/cases/{case}/evidence'>) => {
    if (saved.caseId !== caseId) throw new Error('The receipt does not match this case. Check the source again.');
    setRead((current) => current && 'facts' in current && current.facts === facts
      ? { facts: { ...facts, caseVersion: saved.caseVersion } }
      : current);
    api.refresh();
    onSaved?.();
  };
  return <EvidenceFields key={`${caseId}:${kind}:${openingId ?? bookingId ?? 'case'}:${review}`} title={title} facts={facts} funding={funding}
    previous={previous} onReview={(stale) => {
      setPrevious(stale ? facts : undefined);
      setRead(undefined);
      setReview(review + 1);
    }}
    recover={async (key) => complete(await api.receipt(funding ? 'record_case_evidence' : 'record_readiness_evidence', key))}
    save={async (fields, key) => {
      const providerId = facts.providerId ?? fields.providerId;
      if (!providerId) throw new Error('Enter the provider reference for this evidence.');
      const scope = {
        facilityId: api.session.facilityId,
        ...(funding ? { planId: facts.planId } : {}),
        providerId,
        procedure: facts.procedure,
        side: facts.side,
        validFrom: fields.from,
        validThrough: fields.through,
      };
      const saved = await api.post('/cases/{case}/evidence', {
        path: { case: caseId }, version: facts.caseVersion, key,
        body: {
          kind, status: fields.status,
          ...(facts.openingId ? { openingId: facts.openingId, openingVersion: facts.openingVersion }
            : facts.bookingId ? { bookingId: facts.bookingId } : {}),
          issuer: fields.issuer, sourceRef: fields.reference, observedAt: fields.observedAt, scope,
        },
      });
      complete(saved);
    }} />;
}

export function CaseVerificationPanel({ caseId, bookingId, fixedOpeningId, allowedKinds, onSaved }: {
  caseId: string; bookingId?: string | null; fixedOpeningId?: string; allowedKinds?: EvidenceKind[]; onSaved?: () => void;
}) {
  const { api, state } = useStore();
  const [openings, setOpenings] = useState<OpeningSummary[]>(state.operations?.openings ?? []);
  const [openingError, setOpeningError] = useState('');
  const permittedKinds = allEvidenceKinds.filter((item) =>
    api?.session.capabilities.includes(item.cap) && (!allowedKinds || allowedKinds.includes(item.kind)));
  const [kind, setKind] = useState<EvidenceKind>(permittedKinds[0]?.kind ?? 'funding');
  const [target, setTarget] = useState<string>(fixedOpeningId ? `opening:${fixedOpeningId}` : bookingId ? 'booking' : '');
  useEffect(() => {
    if (!api || fixedOpeningId || !permittedKinds.length) return;
    if (state.operations?.openings) { setOpenings(state.operations.openings); return; }
    let active = true;
    collect((cursor) => api.get('/openings', { query: { cursor } })).then((items) => {
      if (active) setOpenings(items);
    }, () => {
      if (active) { setOpenings([]); setOpeningError('The current openings could not be loaded. Refresh before choosing a proposed date.'); }
    });
    return () => { active = false; };
  }, [api, fixedOpeningId, state.operations?.openings, permittedKinds.length]);
  if (!api || !permittedKinds.length) return null;
  const activeKind = permittedKinds.some((k) => k.kind === kind) ? kind : permittedKinds[0].kind;
  const effectiveTarget = fixedOpeningId ? `opening:${fixedOpeningId}`
    : target === 'case' && activeKind === 'funding' ? '' : target;
  const selectedOpening = fixedOpeningId ?? (effectiveTarget.startsWith('opening:') ? effectiveTarget.slice(8) : undefined);
  const selectedBooking = !selectedOpening && effectiveTarget === 'booking' ? bookingId : undefined;
  const zone = api.session.timeZone;
  return <Section title={fixedOpeningId ? 'Record opening readiness evidence' : 'Record verification evidence'}
    note="Choose the readiness check and whether it applies to the current booking or a staffed opening.">
    {openingError && <Notice tone="warn">{openingError}</Notice>}
    <Card>
      <div className="form-row">
        {permittedKinds.length > 1 && <Field label="Verification kind">
          <select value={activeKind} onChange={e => { setKind(e.target.value as EvidenceKind); setTarget(''); }}>
            {permittedKinds.map((item) => <option key={item.kind} value={item.kind}>{item.label}</option>)}
          </select>
        </Field>}
        {!fixedOpeningId && <Field label="Target">
          <select value={effectiveTarget} onChange={(e) => setTarget(e.target.value)}>
            <option value="" disabled>Choose a booking or staffed opening</option>
            {bookingId && <option value="booking">Current booking</option>}
            {!bookingId && activeKind !== 'funding' && <option value="case">Waiting-list case (unbooked)</option>}
            {openings.map((o) => <option key={o.openingId} value={`opening:${o.openingId}`}>
              Staffed opening · {dateTime(o.startsAt, zone)}
            </option>)}
          </select>
        </Field>}
      </div>
    </Card>
    {(selectedOpening || selectedBooking || (effectiveTarget === 'case' && activeKind !== 'funding')) ? (
      <CaseEvidenceRecorder key={activeKind + effectiveTarget} caseId={caseId} kind={activeKind} bookingId={selectedBooking} openingId={selectedOpening}
        title={`${sentence(activeKind)} evidence`} onSaved={onSaved} />
    ) : <p className="body-sm">{!openings.length && !bookingId && activeKind === 'funding' ? 'No staffed opening is currently available for this unbooked case.' : 'Choose a target to see the details to verify.'}</p>}
  </Section>;
}

function EvidenceForm({ task }: { task: Task }) {
  const live = task.live!;
  return <CaseEvidenceRecorder key={task.id} caseId={task.caseId!} kind={live.kind as EvidenceKind}
    bookingId={live.bookingId} openingId={live.openingId} title="Source evidence" />;
}

type EvidenceInput = { issuer: string; reference: string; observedAt: string; status: string; from: string; through: string; providerId?: string };

function EvidenceFields({ title, facts, previous, funding, save, recover, onReview }: {
  title: string; facts: CaseFacts; previous?: CaseFacts; funding: boolean;
  save(fields: EvidenceInput, key: string): Promise<void>; recover(key: string): Promise<void>; onReview(stale: boolean): void;
}) {
  const [busy, setBusy] = useState(false);
  const [receiptKey, setReceiptKey] = useState<string>();
  const [result, setResult] = useState<{ content: ReactNode; ok: boolean }>();
  const [stale, setStale] = useState(false);
  const [checked, setChecked] = useState(false);
  const [decision, setDecision] = useState('');
  const { api, state } = useStore();
  const zone = api!.session.timeZone;
  const changes = previous && evidenceChanges(previous, facts, funding, value => dateTime(value, zone));
  const opening = state.operations?.openings?.find(item => item.openingId === facts.openingId);
  const current = state.cases[facts.caseId]?.slot;
  const proposed = facts.startsAt ?? opening?.startsAt;
  const serviceDate = facts.bookingDate ? new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(facts.bookingDate)) : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked || !decision || busy || stale || result?.ok) return;
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    const observedAt = field('observedAt');
    const key = crypto.randomUUID();
    setBusy(true);
    setResult(undefined);
    try {
      await save({ issuer: field('issuer'), reference: field('reference'), observedAt, status: field('status'),
        from: field('from'), through: field('through'), providerId: field('providerId') || undefined }, key);
      setResult({ ok: true, content: `${facts.caseLabel} · ${sentence(decision)} saved for ${facts.openingId ? 'the proposed opening' : facts.bookingId ? 'the current booking' : 'the waiting-list case'}.` });
    } catch (error) {
      if (isUncertainReply(error)) {
        setReceiptKey(key);
        return;
      }
      setStale(error instanceof ApiError && error.status === 412);
      setResult({ ok: false, content: error instanceof Error ? error.message : 'Evidence could not be saved.' });
    } finally {
      setBusy(false);
    }
  }

  if (receiptKey) return <Section title={title}>
    <Notice tone="warn">
      The reply for {facts.caseLabel} was interrupted. Check whether the evidence was saved before starting another check.
      {result && <p role="alert">{result.content}</p>}
      <div className="actions">
        <Btn disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            await recover(receiptKey);
            setReceiptKey(undefined);
            setResult({ ok: true, content: `Evidence saved for ${facts.caseLabel}. Receipt recovered.` });
          } catch {
            setResult({ ok: false, content: 'No receipt could be confirmed. Check your access and the current case.' });
          } finally {
            setBusy(false);
          }
        }}>{busy ? 'Checking…' : 'Check saved result'}</Btn>
        {result && <Btn disabled={busy} onClick={() => onReview(true)}>Review current case</Btn>}
      </div>
    </Notice>
  </Section>;

  return <Section title={title} note={`Case version ${facts.caseVersion}`}>
    <Card><form className="form evidence-form" onSubmit={submit}>
      {changes && !result?.ok && <Notice tone="warn">
        <div role="status">
          {changes.length ? changes.map(change => <div key={change}>{change}</div>) : 'The record changed. The displayed booking details are unchanged.'}
          <div>Check the current source again before recording a decision.</div>
        </div>
      </Notice>}
      <div className="quick-facts evidence-facts"><KV items={[
        ['Case', facts.caseLabel],
        [facts.openingId ? 'Proposed opening' : facts.bookingId ? 'Current booking' : 'Waiting-list case', proposed ? dateTime(proposed, zone) : serviceDate ?? 'No booked date'],
        ...(facts.openingId && current ? [['Current booking', dayTime(current.start)] as [string, string]] : []),
        ['Provider', facts.providerId ?? 'Check the source record'],
        ['Procedure and side', `${procedureName(facts.procedure)} · ${facts.side}`],
        ...(funding ? [['Plan', facts.planId ?? '—'] as [string, string]] : []),
      ]} /></div>
      {result && <Notice tone={result.ok ? 'ok' : 'risk'}>
        {result.content}
        {stale && <Btn onClick={() => onReview(true)}>Review updated booking</Btn>}
        {result.ok && <Btn onClick={() => onReview(false)}>Record another check</Btn>}
      </Notice>}
      <div className="form-row evidence-source">
        <Field label="Source issuer"><input name="issuer" required placeholder={funding ? 'SCHEME1' : 'theatre'} /></Field>
        <Field label="Source record reference"><input name="reference" required /></Field>
        <ObservedAt />
      </div>
      {!facts.providerId && !funding && <Field label="Provider reference" hint="Surgeon source reference (e.g. DR4)."><input name="providerId" required /></Field>}
      <div className="form-row evidence-validity">
        <Field label="Decision"><select name="status" required value={decision} onChange={e => { setDecision(e.target.value); setChecked(false); }}>
          <option value="" disabled>Choose a decision</option>{(funding ? ['approved'] : ['verified', 'needs_review', 'unavailable', 'denied', 'withdrawn'])
          .map((status) => <option key={status} value={status}>{sentence(status)}</option>)}</select></Field>
        <Field label="Valid from"><input type="date" name="from" defaultValue={facts.bookingDate} required /></Field>
        <Field label="Valid through"><input type="date" name="through" defaultValue={facts.bookingDate} required /></Field>
      </div>
      <Check checked={checked} onChange={() => setChecked(!checked)}>I checked that the source record applies to these booking details.</Check>
      <div><Btn variant="primary" type="submit" disabled={busy || stale || !decision || !checked || result?.ok}>Save evidence</Btn></div>
    </form></Card>
  </Section>;
}
