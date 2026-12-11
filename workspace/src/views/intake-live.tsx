import type { ApiBody, ApiResult } from '../data/api';
// Verified intake: register a staffed session, a new patient and case, a waiting-list check
// or a newly issued booking identity. Each form records what the clerk checked in the
// hospital's own system. See docs/api/intake.md.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { SourceSummary } from '../data/operations';
import { useStore } from '../data/store';
import { useBase } from '../roles';
import { Btn, Card, Empty, Field, LinkBtn, Notice, PageHead, Segmented } from '../ui/ui';
import { field, fieldChoice, ObservedAt, OperationForm, ZonedTime } from './operation-ui';

type Options = ApiResult<'get', '/sources/{source}/intake-options'>;
type Saved = { label: string; detail: ReactNode; caseId?: string };
type Tab = 'session' | 'case' | 'waiting' | 'booking';

function Evidence() {
  return <div className="form-row">
    <Field label="Source record reference" hint="An opaque locator for what you checked. No names, diagnoses or contact details.">
      <input name="reference" required maxLength={512} />
    </Field>
    <ObservedAt />
  </div>;
}

export function LiveIntake() {
  const { api, state } = useStore();
  const base = useBase();
  const [sources, setSources] = useState<SourceSummary[]>();
  const [sourceId, setSourceId] = useState('');
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('case');
  const [saved, setSaved] = useState<Saved>();

  useEffect(() => {
    api!.get('/sources').then((value) => {
      const usable = value.items.filter((s) => s.activeEpochId);
      setSources(usable);
      setSourceId((current) => current || usable[0]?.sourceId || '');
    }, (failure: unknown) => setError(failure instanceof Error ? failure.message : 'Sources could not be loaded.'));
  }, [api]);
  const loadOptions = useCallback(() => {
    if (!sourceId) return;
    api!.get('/sources/{source}/intake-options', { path: { source: sourceId } }).then((value) => { setOptions(value); setError(''); },
      (failure: unknown) => { setOptions(undefined); setError(failure instanceof Error ? failure.message : 'Intake is unavailable.'); });
  }, [api, sourceId]);
  useEffect(loadOptions, [loadOptions]);

  const source = sources?.find((s) => s.sourceId === sourceId);
  const evidence = (values: FormData) => {
    if (!options?.activeEpochId) throw new Error('This source has no active epoch.');
    return { epochId: options.activeEpochId, reference: field(values, 'reference'), observedAt: field(values, 'observedAt') };
  };
  // Each save remounts the forms, so the next entry starts from empty fields and a fresh check time.
  const [generation, setGeneration] = useState(0);
  const done = (label: string, detail: ReactNode, caseId?: string) => {
    setSaved({ label, detail, caseId });
    setGeneration((value) => value + 1);
    api!.refresh();
    loadOptions();
  };
  const cases = Object.values(state.cases).sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));

  return (
    <>
      <PageHead title="Register from the hospital record" back={{ to: `${base}/lists`, label: 'Theatre lists' }}
        sub="Introduce sessions, patients and bookings after checking the hospital’s own system. Lists are still published from the full roster file." />
      {error && <Notice tone="risk">{error}</Notice>}
      {sources && sources.length === 0 && <Empty title="No hospital source with an active epoch is configured for your account" />}
      {sources && sources.length > 1 && <Card><Field label="Hospital source">
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
          {sources.map((s) => <option key={s.sourceId} value={s.sourceId}>{s.sourceRef} · epoch {s.activeEpochKey}</option>)}
        </select>
      </Field></Card>}
      {saved && <Notice tone="ok" icon="check" action={<Btn size="sm" variant="ghost" onClick={() => setSaved(undefined)}>Dismiss</Btn>}>
        <strong>{saved.label}.</strong> {saved.detail}
        {saved.caseId && <div className="actions">
          <LinkBtn size="sm" to={`${base}/cases/${saved.caseId}`}>Open case</LinkBtn>
          <LinkBtn size="sm" to={`${base}/cases/${saved.caseId}/tasks`}>View assigned tasks</LinkBtn>
        </div>}
      </Notice>}
      {options && <>
        <div className="filters"><Segmented label="What to register" value={tab} onChange={(next) => { setTab(next); setSaved(undefined); }} options={[
          { value: 'case', label: 'Patient and case' }, { value: 'session', label: 'Staffed session' },
          { value: 'waiting', label: 'Waiting-list check' }, { value: 'booking', label: 'Booking identity' },
        ]} /></div>

        {tab === 'session' && (options.canRegisterSession ? <Card>
          <OperationForm key={`session-${generation}`} label="Register session" onSubmit={async (values) => {
            const result = await api!.post('/sources/{source}/sessions', { path: { source: sourceId }, body: {
              ...evidence(values), sessionRef: field(values, 'sessionRef'), roomRef: field(values, 'roomRef'),
              surgeonRef: field(values, 'surgeonRef'), startsAt: field(values, 'startsAt'), endsAt: field(values, 'endsAt'),
            } });
            done('Session registered', <>Publish its roster with session reference <strong>{field(values, 'sessionRef')}</strong>. ID {result.sessionId.slice(0, 8)}.</>);
          }}>
            <div className="form-row">
              <Field label="Session reference" hint="Exactly as the roster will name it."><input name="sessionRef" required maxLength={120} /></Field>
              <Field label="Room"><select name="roomRef" required>{options.roomRefs.map((r) => <option key={r}>{r}</option>)}</select></Field>
              <Field label="Surgeon"><select name="surgeonRef" required>{options.surgeonRefs.map((r) => <option key={r}>{r}</option>)}</select></Field>
            </div>
            <div className="form-row">
              <ZonedTime label="Starts" name="startsAt" />
              <ZonedTime label="Ends" name="endsAt" />
            </div>
            <Evidence />
          </OperationForm>
        </Card> : <Empty title="Your account cannot register sessions for this source" />)}

        {tab === 'case' && (options.canRegisterCase ? <CaseForm key={generation} options={options} evidence={evidence} post={(body) => api!.post('/sources/{source}/cases', { path: { source: sourceId }, body })} done={done} /> :
          <Empty title="Your account cannot register cases for this source" />)}

        {tab === 'waiting' && <Card>
          <OperationForm key={`waiting-${generation}`} label="Record waiting-list check" onSubmit={async (values) => {
            const c = state.cases[field(values, 'caseId')];
            await api!.post('/sources/{source}/cases/{case}/waiting-observations', { path: { source: sourceId, case: c.id }, body: {
              ...evidence(values), caseRef: field(values, 'caseRef'), waitingListRef: field(values, 'waitingListRef'),
            }, version: c.version });
            done('Waiting-list entry verified', <>{c.label} can now be screened for an earlier date.</>);
          }}>
            <p className="body-sm">Confirm the patient is still on the hospital waiting list and has no current booking.</p>
            <div className="form-row">
              <Field label="Case"><select name="caseId" required defaultValue="">
                <option value="" disabled>Choose a case</option>
                {cases.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select></Field>
              <Field label="Hospital episode reference"><input name="caseRef" required maxLength={120} /></Field>
              <Field label="Waiting-list reference"><input name="waitingListRef" required maxLength={120} /></Field>
            </div>
            <Evidence />
          </OperationForm>
        </Card>}

        {tab === 'booking' && <Card>
          <OperationForm key={`booking-${generation}`} label="Register booking identity" onSubmit={async (values) => {
            const c = state.cases[field(values, 'caseId')];
            const result = await api!.post('/sources/{source}/cases/{case}/booking-identities', { path: { source: sourceId, case: c.id }, body: {
              ...evidence(values), caseRef: field(values, 'caseRef'), bookingRef: field(values, 'bookingRef'),
            }, version: c.version });
            done('Booking identity registered', <>Use booking reference <strong>{field(values, 'bookingRef')}</strong> in the roster for {c.label}. ID {result.bookingId.slice(0, 8)}.</>);
          }}>
            <p className="body-sm">Record a new appointment key the hospital issued for a known case.</p>
            <div className="form-row">
              <Field label="Case"><select name="caseId" required defaultValue="">
                <option value="" disabled>Choose a case</option>
                {cases.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select></Field>
              <Field label="Hospital episode reference"><input name="caseRef" required maxLength={120} /></Field>
              <Field label="Booking reference"><input name="bookingRef" required maxLength={120} /></Field>
            </div>
            <Evidence />
          </OperationForm>
        </Card>}
        {source && <p className="foot">Source {source.sourceRef} · active epoch {source.activeEpochKey}. A stale or future check time is refused.</p>}
      </>}
    </>
  );
}

function CaseForm({ options, evidence, post, done }: {
  options: Options;
  evidence: (values: FormData) => { epochId: string; reference: string; observedAt: string };
  post: (body: ApiBody<'/sources/{source}/cases'>) => Promise<ApiResult<'post', '/sources/{source}/cases'>>;
  done: (label: string, detail: ReactNode, caseId: string) => void;
}) {
  const [practiceId, setPracticeId] = useState(options.practices[0]?.practiceId ?? '');
  useEffect(() => {
    if (!options.practices.some((p) => p.practiceId === practiceId)) {
      setPracticeId(options.practices[0]?.practiceId ?? '');
    }
  }, [options.practices, practiceId]);
  const practice = options.practices.find((p) => p.practiceId === practiceId);
  if (!options.practices.length) return <Empty title="No practice has both a clinical owner and a funding liaison you can assign" />;
  return <Card>
    <OperationForm key="case" label="Register patient and case" onSubmit={async (values) => {
      const result = await post({
        ...evidence(values),
        patientIssuer: field(values, 'patientIssuer'), patientId: field(values, 'patientId'), caseRef: field(values, 'caseRef'),
        practiceId, clinicalOwnerId: field(values, 'clinicalOwnerId'), fundingLiaisonId: field(values, 'fundingLiaisonId'),
        procedureCode: field(values, 'procedureCode'), side: fieldChoice(values, 'side', ['left', 'right']),
        ...(field(values, 'planRef') && { planRef: field(values, 'planRef') }),
        priority: field(values, 'priority'), waitingSince: field(values, 'waitingSince'), waitingListRef: field(values, 'waitingListRef'),
      });
      done('Case registered', <>Waiting-list reference <strong>{field(values, 'waitingListRef')}</strong>. Clinical and funding owners are assigned.</>, result.caseId);
    }}>
      <div className="form-row">
        <Field label="Patient number issuer" hint="For example the hospital’s MRN namespace."><input name="patientIssuer" required maxLength={120} /></Field>
        <Field label="Patient number"><input name="patientId" required maxLength={120} autoComplete="off" /></Field>
        <Field label="Hospital episode reference"><input name="caseRef" required maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Procedure code"><input name="procedureCode" required maxLength={60} defaultValue="CATARACT" /></Field>
        <Field label="Side"><select name="side" required defaultValue=""><option value="" disabled>Choose</option><option value="left">Left</option><option value="right">Right</option></select></Field>
        <Field label="Funding plan reference" hint="Optional"><input name="planRef" maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Clinical priority"><select name="priority" required defaultValue="routine"><option value="urgent">Urgent</option><option value="routine">Routine</option></select></Field>
        <ZonedTime label="On the waiting list since" name="waitingSince" />
        <Field label="Waiting-list reference"><input name="waitingListRef" required maxLength={120} /></Field>
      </div>
      <div className="form-row">
        <Field label="Practice"><select value={practiceId} onChange={(e) => setPracticeId(e.target.value)}>
          {options.practices.map((p) => <option key={p.practiceId} value={p.practiceId}>{p.practiceRef}</option>)}
        </select></Field>
        <Field label="Clinical owner"><select name="clinicalOwnerId" required key={`o-${practiceId}`}>
          {practice?.clinicalOwners.map((s) => <option key={s.staffId} value={s.staffId}>{s.subject}</option>)}
        </select></Field>
        <Field label="Funding liaison"><select name="fundingLiaisonId" required key={`l-${practiceId}`}>
          {practice?.fundingLiaisons.map((s) => <option key={s.staffId} value={s.staffId}>{s.subject}</option>)}
        </select></Field>
      </div>
      <Evidence />
    </OperationForm>
  </Card>;
}
