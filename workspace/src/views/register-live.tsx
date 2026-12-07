// The theatre register records what actually happened to each operation, from the hospital's
// register. Reports and finance build on these entries. A cohort freezes which sessions and
// cases a pilot report compares.
import { useEffect, useState } from 'react';
import type { WorkspaceAPI } from '../data/api';
import { caseOutcomePath, type CaseOutcomes, type RegisterOutcomeEntry } from '../data/finance';
import type { SourceSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { recordWitness, useWitnessSources, WitnessFields } from './finance';
import { dateTime, field, OperationForm } from './operation-ui';

type SourceSession = SourceSummary['sessions'][number];
type DirectoryCaseItem = { id: string; label: string; priority: string; waitingSince: string };

function toLocalInput(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function LiveRegister() {
  const { api, state } = useStore();
  const sources = useWitnessSources(api!);
  const [sourceSessions, setSourceSessions] = useState<SourceSession[]>([]);
  const [caseId, setCaseId] = useState('');
  const [record, setRecord] = useState<CaseOutcomes>();
  const [revising, setRevising] = useState<RegisterOutcomeEntry>();
  const [saved, setSaved] = useState('');
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    api!.get<{ items: SourceSummary[] }>('/sources').then(
      (res) => setSourceSessions(res.items.flatMap((s) => s.sessions)),
      () => setSourceSessions([]),
    );
  }, [api]);
  const cases = Object.values(state.cases).sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));
  const chosen = state.cases[caseId];
  const zone = api!.session.timeZone;
  const load = async (id: string) => {
    setRecord(undefined);
    setLoadError('');
    if (!id) return;
    try {
      setRecord(await api!.get<CaseOutcomes>(caseOutcomePath(id)));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Register outcomes could not be loaded.');
    }
  };
  return (
    <>
      <PageHead title="Theatre register" sub="Record or correct each operation’s outcome from the hospital register. Reports and finance reconciliation use these entries." />
      {saved && <Notice tone="ok" icon="check">{saved}</Notice>}
      {loadError && <Notice tone="risk">{loadError}</Notice>}
      <Card>
        <Field label="Case">
          <select value={caseId} onChange={(e) => { setCaseId(e.target.value); setSaved(''); setRevising(undefined); void load(e.target.value); }}>
            <option value="">Choose a case</option>
            {cases.map((c) => <option key={c.id} value={c.id}>{c.label ?? c.id} · {c.eye} · {c.procedure}{c.slot ? '' : ' (unbooked)'}</option>)}
          </select>
        </Field>
      </Card>
      {chosen && record && <>
        <Section title="Recorded outcomes">
          {record.register?.length ? <div className="rows">{record.register.map((entry) => (
            <div key={entry.registerRevisionId} className="row">
              <span className="row-main">
                <strong className="num">{entry.operationRef}</strong>
                <small>{dateTime(entry.happenedAt, zone)}{entry.revision ? ` · revision ${entry.revision}` : ''}</small>
              </span>
              <Pill tone={entry.disposition === 'completed' ? 'ok' : entry.disposition === 'voided' ? 'risk' : 'plain'}>{entry.disposition}</Pill>
              {!!sources?.length && <Btn size="sm" onClick={() => setRevising(entry)}>Revise</Btn>}
            </div>
          ))}</div> : <Empty title="No outcome recorded for this case" />}
        </Section>
        {!record.register?.length && sources && (sources.length === 0
          ? <Notice tone="warn">Your account cannot record register evidence against any source.</Notice>
          : <Card><OperationForm key={chosen.id + ':' + record.caseVersion} label="Record outcome" onSubmit={async (values) => {
            const sessionId = field(values, 'sessionId') || chosen.slot?.sessionId || '';
            const observation = await recordWitness(api!, field(values, 'sourceId') || sources[0].sourceId, 'register', values);
            await api!.post(caseOutcomePath(chosen.id), {
              kind: 'register',
              register: {
                sourceObservationId: observation, operationRef: field(values, 'operationRef'), sessionId,
                ...(chosen.bookingId && sessionId === chosen.slot?.sessionId && { bookingId: chosen.bookingId }),
                ...(field(values, 'moveId') && { moveId: field(values, 'moveId') }),
                procedureCode: chosen.procedure, side: chosen.eye.toLowerCase(), disposition: field(values, 'disposition'),
                happenedAt: new Date(field(values, 'happenedAt')).toISOString(),
              },
            }, record.caseVersion);
            setSaved(`Outcome recorded for ${chosen.label}.`);
            await load(chosen.id);
          }}>
            <div className="form-row">
              <Field label="Outcome"><select name="disposition" required defaultValue="completed">
                <option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="deferred">Deferred</option>
              </select></Field>
              <Field label="Register operation reference"><input name="operationRef" required maxLength={200} /></Field>
              <Field label="Happened at"><input name="happenedAt" type="datetime-local" required /></Field>
            </div>
            <div className="form-row">
              <Field label="Staffed session"><select name="sessionId" required defaultValue={chosen.slot?.sessionId ?? sourceSessions[0]?.sessionId ?? ''}>
                <option value="" disabled>Choose a staffed session</option>
                {sourceSessions.map((s) => <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionRef} · {s.roomRef} · {dateTime(s.startsAt, zone)}
                </option>)}
              </select></Field>
              <Field label="Move ID (optional)"><input name="moveId" className="num" maxLength={64} /></Field>
            </div>
            <p className="body-sm">Procedure {chosen.procedure}, {chosen.eye.toLowerCase()} eye. Correct the case first if the register differs.</p>
            <WitnessFields sources={sources} what="Register record" />
          </OperationForm></Card>)}
        <Modal open={!!revising} onClose={() => setRevising(undefined)} title={revising && `Correct register entry ${revising.operationRef}`} wide>
          {revising && sources && sources.length > 0 && <OperationForm label="Save register correction" onCancel={() => setRevising(undefined)} onSubmit={async (values) => {
            const targetCaseId = field(values, 'targetCaseId') || chosen.id;
            const targetCase = state.cases[targetCaseId] ?? chosen;
            const reassigning = targetCaseId !== chosen.id;
            const targetVersion = reassigning
              ? (await api!.get<CaseOutcomes>(caseOutcomePath(targetCaseId))).caseVersion
              : record.caseVersion;
            const observation = await recordWitness(api!, field(values, 'sourceId') || sources[0].sourceId, 'register', values);
            const sessionId = field(values, 'sessionId') || revising.sessionId || chosen.slot?.sessionId || '';
            await api!.post(caseOutcomePath(targetCaseId), {
              kind: 'register',
              register: {
                sourceObservationId: observation,
                operationRef: revising.operationRef,
                previousRevisionId: revising.registerRevisionId,
                ...(reassigning && { previousCaseId: chosen.id, caseCorrectionRef: field(values, 'caseCorrectionRef') }),
                sessionId,
                procedureCode: targetCase.procedure,
                side: targetCase.eye.toLowerCase(),
                disposition: field(values, 'disposition'),
                happenedAt: new Date(field(values, 'happenedAt')).toISOString(),
              },
            }, targetVersion);
            setRevising(undefined);
            setSaved(`Register correction saved for ${revising.operationRef}.`);
            await load(chosen.id);
          }}>
            <div className="form-row">
              <Field label="Corrected outcome"><select name="disposition" required defaultValue={revising.disposition}>
                <option value="completed">Completed</option><option value="cancelled">Cancelled</option>
                <option value="deferred">Deferred</option><option value="voided">Voided</option>
              </select></Field>
              <Field label="Happened at"><input name="happenedAt" type="datetime-local" required defaultValue={toLocalInput(revising.happenedAt)} /></Field>
            </div>
            <div className="form-row">
              <Field label="Staffed session"><select name="sessionId" required defaultValue={revising.sessionId ?? chosen.slot?.sessionId ?? ''}>
                {sourceSessions.map((s) => <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionRef} · {s.roomRef} · {dateTime(s.startsAt, zone)}
                </option>)}
              </select></Field>
              <Field label="Assigned case"><select name="targetCaseId" defaultValue={chosen.id}>
                {cases.map((c) => <option key={c.id} value={c.id}>{c.label ?? c.id} · {c.eye}</option>)}
              </select></Field>
            </div>
            <Field label="Case correction reference (required only if changing the assigned case)">
              <input name="caseCorrectionRef" maxLength={200} />
            </Field>
            <WitnessFields sources={sources} what="Register correction" />
          </OperationForm>}
        </Modal>
      </>}
    </>
  );
}

/** Define a reporting cohort from the sessions and cases this account can see. */
export function CohortForm({ api, onSaved }: { api: WorkspaceAPI; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [sourceSessions, setSourceSessions] = useState<SourceSession[]>();
  const [directoryCases, setDirectoryCases] = useState<DirectoryCaseItem[]>();
  const [loadError, setLoadError] = useState('');
  const [sessions, setSessions] = useState<string[]>([]);
  const [cases, setCases] = useState<string[]>([]);
  const [eligibility, setEligibility] = useState<'included' | 'excluded' | 'missing_evidence'>('included');
  const toggle = (list: string[], set: (next: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadError('');
    Promise.all([
      api.get<{ items: SourceSummary[] }>('/sources'),
      api.get<{ cases: DirectoryCaseItem[] }>('/workspace'),
    ]).then(([sourcesRes, workspaceRes]) => {
      if (!active) return;
      setSourceSessions(sourcesRes.items.flatMap((s) => s.sessions));
      setDirectoryCases(workspaceRes.cases);
    }, (error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : 'Sessions and cases could not be loaded.');
    });
    return () => { active = false; };
  }, [api, open]);

  if (!open) return <div className="actions"><Btn icon="plus" onClick={() => setOpen(true)}>Define a cohort</Btn></div>;
  const zone = api.session.timeZone;
  return (
    <Section title="Define a reporting cohort" note="Approved before analysis. Membership cannot be edited afterwards.">
      <Card>
        {loadError && <Notice tone="risk">{loadError}</Notice>}
        {(!sourceSessions || !directoryCases) && !loadError ? <p role="status">Loading sessions and cases…</p> : (
          <OperationForm label="Save cohort" onCancel={() => setOpen(false)} onSubmit={async (values) => {
            if (!sessions.length || !cases.length) throw new Error('Select at least one staffed session and one case.');
            const reason = field(values, 'definitionRef');
            await api.post('/reports/cohorts', {
              cohortKey: field(values, 'cohortKey'), definitionRef: reason,
              windowStart: field(values, 'windowStart'), windowEndExclusive: field(values, 'windowEnd'),
              analysisCutoff: new Date(field(values, 'analysisCutoff')).toISOString(),
              sessions: sessions.map((sessionId) => ({ sessionId, eligibility, reasonRef: reason })),
              cases: cases.map((caseId) => ({ caseId, eligibility, reasonRef: reason })),
            });
            setOpen(false);
            setSessions([]);
            setCases([]);
            onSaved();
          }}>
            <div className="form-row">
              <Field label="Cohort key" hint="Lowercase letters, digits and dashes."><input name="cohortKey" required pattern="[a-z0-9][a-z0-9-]*" maxLength={80} /></Field>
              <Field label="Approved definition reference"><input name="definitionRef" required maxLength={200} /></Field>
              <Field label="Membership eligibility"><select value={eligibility} onChange={(e) => setEligibility(e.target.value as 'included')}>
                <option value="included">Included</option><option value="excluded">Excluded</option><option value="missing_evidence">Missing evidence</option>
              </select></Field>
            </div>
            <div className="form-row">
              <Field label="Window starts"><input name="windowStart" type="date" required /></Field>
              <Field label="Window ends (exclusive)"><input name="windowEnd" type="date" required /></Field>
              <Field label="Analysis cutoff" hint="Must be in the future and at or after the selected sessions."><input name="analysisCutoff" type="datetime-local" step="1" required /></Field>
            </div>
            <Field label={`Staffed sessions (${sessions.length})`}>
              {!sourceSessions?.length ? <Empty title="No staffed sessions in the current window" /> : (
                <div className="rows">{sourceSessions.map((s) => (
                  <label key={s.sessionId} className="row"><input type="checkbox" checked={sessions.includes(s.sessionId)} onChange={() => toggle(sessions, setSessions, s.sessionId)} />
                    <span className="row-main"><strong>{s.sessionRef} · {s.roomRef}</strong><small>{dateTime(s.startsAt, zone)}</small></span></label>
                ))}</div>
              )}
            </Field>
            <Field label={`Cases (${cases.length})`}>
              {!directoryCases?.length ? <Empty title="No visible cases" /> : (
                <div className="rows">{directoryCases.map((c) => (
                  <label key={c.id} className="row"><input type="checkbox" checked={cases.includes(c.id)} onChange={() => toggle(cases, setCases, c.id)} />
                    <span className="row-main"><strong>{c.label}</strong><small>{c.priority} · waiting since {c.waitingSince.slice(0, 10)}</small></span></label>
                ))}</div>
              )}
            </Field>
            <p className="foot">Times show in {zone}. Select at least one session and one case.</p>
          </OperationForm>
        )}
      </Card>
    </Section>
  );
}
