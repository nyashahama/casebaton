import { useEffect, useState } from 'react';
import type { ApiResult, WorkspaceAPI } from '../data/api';
import { formatReportMeasure, readCohorts, reportMeasureUnit, type ReportCohort, type SessionReport } from '../data/finance';
import { Btn, Card, Empty, Field, KV, Notice, PageHead, Pill, Section, TableWrap } from '../ui/ui';
import { labelOf } from './finance';
import { dateTime } from './operation-ui';
import { CohortForm } from './register-live';
import '../styles/reporting.css';

type ReportRun = ApiResult<'post', '/reports/sessions'>;
type ReportDirectory = { cohorts: ReportCohort[]; error?: string };

function showError(error: unknown) {
  return error instanceof Error ? error.message : 'The staff service could not complete the request.';
}

export function LiveReports({ api }: { api: WorkspaceAPI }) {
  const [directory, setDirectory] = useState<ReportDirectory>();
  const [selected, setSelected] = useState('');
  const [defining, setDefining] = useState(false);
  const canDefine = api.session.capabilities.includes('manage_report_cohort');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void readCohorts(api).then((cohorts) => {
      if (active) setDirectory({ cohorts });
    }, (error: unknown) => {
      if (active) setDirectory({ cohorts: [], error: showError(error) });
    });
    return () => { active = false; };
  }, [api, revision]);

  const cohorts = directory?.cohorts ?? [];
  const cohort = cohorts.find((item) => item.cohortId === selected) ?? cohorts[0];

  return (
    <>
      <PageHead title="Reports" sub="Review results for an approved group of cases and staffed sessions."
        aside={canDefine && !defining && <Btn icon="plus" onClick={() => setDefining(true)}>Define a cohort</Btn>} />
      {canDefine && defining ? <CohortForm api={api} onCancel={() => setDefining(false)} onSaved={id => {
        setDefining(false);
        setSelected(id);
        setDirectory(undefined);
        setRevision(n => n + 1);
      }} /> : !directory ? <p role="status">Loading report cohorts…</p> : directory.error
        ? <Notice tone="risk">{directory.error}</Notice>
        : cohort ? <CohortReport key={cohort.cohortId} api={api} cohort={cohort} cohorts={cohorts} onSelect={setSelected} onPrepared={(run) => setDirectory((current) => ({
            cohorts: (current?.cohorts ?? []).map((item) => item.cohortId === cohort.cohortId
              ? { ...item, latestRunId: run.runId, latestRevision: run.revision, latestSourceAsOf: run.sourceAsOf }
              : item),
          }))} /> : <Empty title="No report cohorts available" />}
    </>
  );
}

function CohortReport({ api, cohort, cohorts, onSelect, onPrepared }: {
  api: WorkspaceAPI;
  cohort: ReportCohort;
  cohorts: ReportCohort[];
  onSelect: (id: string) => void;
  onPrepared: (run: ReportRun) => void;
}) {
  const latest = cohort.latestRevision;
  const [selectedRevision, setSelectedRevision] = useState<number | null>(latest);
  const revision = selectedRevision != null && latest != null && selectedRevision <= latest ? selectedRevision : latest;
  const [report, setReport] = useState<SessionReport>();
  const [loadError, setLoadError] = useState<{ revision: number; message: string }>();
  const [commandError, setCommandError] = useState('');
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const zone = api.session.timeZone;
  useEffect(() => {
    const remaining = Date.parse(cohort.analysisCutoff) - Date.now();
    if (remaining <= 0 || remaining > 86_400_000) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining + 150);
    return () => window.clearTimeout(timer);
  }, [cohort.analysisCutoff]);
  useEffect(() => {
    if (revision == null) return;
    let active = true;
    const query = { cohortId: cohort.cohortId, revision };
    void api.get('/reports/sessions', { query }).then((result) => {
      if (active) { setReport(result); setLoadError(undefined); }
    }, (error: unknown) => {
      if (active) setLoadError({ revision, message: showError(error) });
    });
    return () => { active = false; };
  }, [api, cohort.cohortId, revision]);

  async function prepare() {
    const sourceAsOf = new Date().toISOString();
    setSaving(true);
    setCommandError('');
    try {
      const run = await api.post('/reports/sessions', { body: {
        cohortId: cohort.cohortId,
        sourceAsOf,
        ...(cohort.latestRunId && { previousRunId: cohort.latestRunId }),
      } });
      setSelectedRevision(run.revision);
      onPrepared(run);
    } catch (error) {
      setCommandError(showError(error));
    } finally {
      setSaving(false);
    }
  }

  const cutoffPassed = Date.parse(cohort.analysisCutoff) <= now;
  const currentReport = report?.revision === revision ? report : undefined;
  const canPrepare = cutoffPassed && api.session.capabilities.includes('prepare_session_report');
  return (
    <>
      <Card className="report-selection">
        <Field label="Cohort"><select disabled={saving} value={cohort.cohortId} onChange={event => onSelect(event.target.value)}>
          {cohorts.map(item => <option key={item.cohortId} value={item.cohortId}>{item.cohortKey} · {item.windowStart} to before {item.windowEndExclusive}</option>)}
        </select></Field>
        {latest != null && latest > 1 && <Field label="Report revision">
          <select disabled={saving} value={String(revision ?? latest)} onChange={event => setSelectedRevision(Number(event.target.value))}>
            {Array.from({ length: latest }, (_, index) => latest - index).map(rev => (
              <option key={rev} value={String(rev)}>Revision {rev}{rev === latest ? ' (latest)' : ''}</option>
            ))}
          </select>
        </Field>}
        {canPrepare && <Btn variant="primary" disabled={saving} onClick={() => void prepare()}>
          {saving ? 'Preparing…' : latest ? 'Prepare new revision' : 'Prepare report'}
        </Btn>}
      </Card>
      {!currentReport && revision == null && <Card className="quick-facts"><KV items={[
        ['Definition reference', cohort.definitionRef],
        ['First included date', cohort.windowStart],
        ['End date (exclusive)', cohort.windowEndExclusive],
        ['Analysis cutoff', dateTime(cohort.analysisCutoff, zone)],
      ]} /></Card>}
      {commandError && <Notice tone="risk">{commandError}</Notice>}
      {revision == null ? <Empty title="No report revision prepared">{!cutoffPassed && 'This cohort’s analysis cutoff has not passed.'}</Empty>
        : loadError?.revision === revision ? <Notice tone="risk">{loadError.message}</Notice>
        : currentReport ? <ReportSummary key={currentReport.runId} report={currentReport} zone={zone} />
        : <p role="status">Loading revision {revision}…</p>}
    </>
  );
}

const reportDefinitions = {
  'Operations': {
    completed_operations_per_staffed_session: ['Completed operations per staffed session', 'Completed register operations divided by included staffed sessions.'],
    completed_operations_per_staffed_hour: ['Completed operations per staffed hour', 'Completed register operations divided by included staffed hours.'],
    cases_without_register_outcome: ['Cases without a register outcome', 'Included cases with no linked register outcome.'],
    unresolved_register_links: ['Unresolved register links', 'Register source records still awaiting a case link.'],
  },
  'Waiting': {
    verified_date_advancement_days: ['Days brought forward per case', 'Average verified time gained by cases moved earlier.'],
    completed_patient_wait_days: ['Wait in days per completed case', 'Average time waited for cases with a recorded completion and known wait.'],
    censored_patient_wait_days: ['Follow-up in days per censored case', 'Average observed wait for cases with no recorded completion by the cutoff.'],
    completed_displaced_cases: ['Completed displaced cases', 'Displaced cases with a completion recorded in the follow-up period.'],
    censored_displaced_cases: ['Censored displaced cases', 'Displaced cases with no completion recorded in the follow-up period.'],
    displaced_case_delay_days: ['Delay in days per completed displaced case', 'Average delay recorded for displaced cases that completed.'],
  },
  'Slot outcomes': {
    unresolved_move_slot_dispositions: ['Unresolved slot outcomes', 'Former or destination slots with a result still due.'],
    completed_vacated_slot_chains: ['Completed vacated slot chains', 'Follow-up on a vacated slot ended in a completed operation.'],
    idle_vacated_slot_chains: ['Unused vacated slot chains', 'Follow-up on a vacated slot ended with unused staffed capacity.'],
    closed_vacated_slot_chains: ['Closed vacated slot chains', 'Follow-up on a vacated slot ended with capacity removed.'],
    censored_vacated_slot_chains: ['Censored vacated slot chains', 'Follow-up on a vacated slot ended before an outcome was confirmed.'],
  },
  'Money': {
    settled_facility_collections: ['Settled facility collections', 'Facility collections with settlement recorded by the evidence cutoff.'],
    posted_facility_costs: ['Posted facility costs', 'Costs recorded in the facility ledger by the evidence cutoff.'],
    unresolved_finance_links: ['Unresolved finance links', 'Finance source records still awaiting a case link.'],
  },
} satisfies Record<string, Record<string, [label: string, definition: string]>>;

function ReportSummary({ report, zone }: { report: SessionReport; zone: string }) {
  const allSuppressed = report.measures.length > 0 && report.measures.every((measure) => measure.suppressed);
  const someSuppressed = report.measures.some((measure) => measure.suppressed);
  const groups = Object.entries(reportDefinitions).map(([name, definitions]) => ({
    name, definitions: definitions as Record<string, [string, string]>,
    measures: report.measures.filter((measure) => Object.hasOwn(definitions, measure.metric)),
  }));
  const ungrouped = report.measures.filter((measure) => !groups.some((group) => Object.hasOwn(group.definitions, measure.metric)));
  if (ungrouped.length) groups.push({ name: 'Other measures', measures: ungrouped, definitions: {} });
  return (
    <Section title={`Report revision ${report.revision}`} className="reporting-page">
      <Card>
        <p className="reporting-summary" data-suppressed={allSuppressed || someSuppressed || undefined}>{allSuppressed
          ? 'All measure values are hidden under the small-group privacy rule.'
          : someSuppressed ? 'Some measure values are hidden under the small-group privacy rule.' : 'Report prepared.'}</p>
        <dl className="reporting-facts">
          <div><dt>Included period</dt><dd>{report.windowStart} to before {report.windowEndExclusive}</dd></div>
          <div><dt>Evidence cutoff</dt><dd>{dateTime(report.sourceAsOf, zone)}</dd></div>
          <div><dt>Analysis cutoff</dt><dd>{dateTime(report.analysisCutoff, zone)}</dd></div>
          <div><dt>Definition reference</dt><dd>{report.definitionRef}</dd></div>
        </dl>
      </Card>
      <p className="reporting-explainer">
        Suppressed means a value is hidden for privacy. Unavailable means the available evidence cannot produce a value. A displayed 0 is a measured zero.
      </p>
      <div className="reporting-list">
        {groups.filter((group) => group.measures.length > 0).map(({ name, measures, definitions }) => {
          const hidden = measures.every((measure) => measure.suppressed);
          return <details key={name} open={!hidden} className="reporting-details">
            <summary><strong>{name}</strong>{hidden && <small>Values hidden under the small-group privacy rule. Expand for definitions.</small>}</summary>
            <TableWrap>
              <table className="table" aria-label={`${name} measures`}>
                <thead><tr><th>Measure</th><th>Unit</th><th className="r">Value</th><th className="r">Excluded</th><th className="r">Missing</th></tr></thead>
                <tbody>{measures.map((measure) => {
                  const [label, definition] = definitions[measure.metric] ?? [labelOf(measure.metric)];
                  return <tr key={measure.metric}>
                    <td>{label}{definition && <small className="cell-note">{definition}</small>}</td>
                    <td>{reportMeasureUnit(measure.unit)}</td>
                    <td className="num r">{measure.suppressed ? <Pill tone="plain">Suppressed</Pill> : formatReportMeasure(measure)}</td>
                    <td className="num r">{measure.suppressed ? '—' : measure.excludedCount}</td>
                    <td className="num r">{measure.suppressed ? '—' : measure.missingCount}</td>
                  </tr>;
                })}</tbody>
              </table>
            </TableWrap>
          </details>;
        })}
      </div>
    </Section>
  );
}

type Connector = ApiResult<'get', '/sources'>['items'][number];

export function LiveConnectors({ api }: { api: WorkspaceAPI }) {
  const [directory, setDirectory] = useState<{ items: Connector[]; error?: string }>();
  useEffect(() => {
    let active = true;
    void api.get('/sources').then((items) => {
      if (active) setDirectory(items);
    }, (error: unknown) => {
      if (active) setDirectory({ items: [], error: showError(error) });
    });
    return () => { active = false; };
  }, [api]);
  return (
    <>
      <PageHead title="Connectors" sub="Hospital sources visible within your facility grants." />
      {!directory ? <p role="status">Loading sources…</p> : directory.error
        ? <Notice tone="risk">{directory.error}</Notice>
        : directory.items.length === 0 ? <Empty title="No sources available under your grants" />
        : <div className="grid-2">{directory.items.map((source) => (
          <Card key={source.sourceId}>
            <div className="conn-head"><strong>{source.sourceRef}</strong></div>
            <KV items={[[ 'Active source epoch', source.activeEpochKey ?? '—' ]]} />
          </Card>
        ))}</div>}
    </>
  );
}
