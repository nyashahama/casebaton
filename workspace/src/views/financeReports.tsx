import { useEffect, useState } from 'react';
import type { WorkspaceAPI } from '../data/api';
import { formatReportMeasure, readCohorts, type ReportCohort, type ReportMeasure, type SessionReport } from '../data/finance';
import { Btn, Card, Empty, Field, KV, Notice, PageHead, Pill, Section } from '../ui/ui';
import { labelOf } from './finance';
import { dateTime } from './operation-ui';
import { CohortForm } from './register-live';

type ReportRun = { runId: string; revision: number; sourceAsOf: string };
type ReportDirectory = { cohorts: ReportCohort[]; error?: string };

function showError(error: unknown) {
  return error instanceof Error ? error.message : 'The staff service could not complete the request.';
}

export function LiveReports({ api }: { api: WorkspaceAPI }) {
  const [directory, setDirectory] = useState<ReportDirectory>();
  const [selected, setSelected] = useState('');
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
      <PageHead title="Reports" sub="Facility aggregates for approved cohorts. Each revision uses a fixed source cutoff." />
      {api.session.capabilities.includes('manage_report_cohort') && <CohortForm api={api} onSaved={() => setRevision((n) => n + 1)} />}
      {!directory ? <p role="status">Loading report cohorts…</p> : directory.error
        ? <Notice tone="risk">{directory.error}</Notice>
        : cohort ? <>
          <Card><Field label="Cohort"><select value={cohort.cohortId} onChange={(event) => setSelected(event.target.value)}>
            {cohorts.map((item) => <option key={item.cohortId} value={item.cohortId}>{item.cohortKey} · {item.windowStart} to {item.windowEndExclusive}</option>)}
          </select></Field></Card>
          <CohortReport key={cohort.cohortId} api={api} cohort={cohort} onPrepared={(run) => setDirectory((current) => ({
            cohorts: (current?.cohorts ?? []).map((item) => item.cohortId === cohort.cohortId
              ? { ...item, latestRunId: run.runId, latestRevision: run.revision, latestSourceAsOf: run.sourceAsOf }
              : item),
          }))} />
        </> : <Empty title="No report cohorts available" />}
    </>
  );
}

function CohortReport({ api, cohort, onPrepared }: {
  api: WorkspaceAPI;
  cohort: ReportCohort;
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
    const query = new URLSearchParams({ cohortId: cohort.cohortId, revision: String(revision) });
    void api.get<SessionReport>(`/reports/sessions?${query}`).then((result) => {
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
      const run = await api.post<ReportRun>('/reports/sessions', {
        cohortId: cohort.cohortId,
        sourceAsOf,
        ...(cohort.latestRunId && { previousRunId: cohort.latestRunId }),
      });
      setSelectedRevision(run.revision);
      onPrepared(run);
    } catch (error) {
      setCommandError(showError(error));
    } finally {
      setSaving(false);
    }
  }

  const cutoffPassed = Date.parse(cohort.analysisCutoff) <= now;
  const canPrepare = cutoffPassed && api.session.capabilities.includes('prepare_session_report');
  return (
    <>
      <Section title="Cohort details" aside={canPrepare && <Btn disabled={saving} onClick={() => void prepare()}>
        {saving ? 'Preparing…' : latest ? 'Prepare new revision' : 'Prepare report'}
      </Btn>}>
        <Card><KV items={[
          ['Definition reference', cohort.definitionRef],
          ['First included date', cohort.windowStart],
          ['End date (exclusive)', cohort.windowEndExclusive],
          ['Analysis cutoff', dateTime(cohort.analysisCutoff, zone)],
          ['Source cutoff', report?.sourceAsOf ? dateTime(report.sourceAsOf, zone) : cohort.latestSourceAsOf ? dateTime(cohort.latestSourceAsOf, zone) : '—'],
        ]} /></Card>
        {latest != null && latest > 1 && <Card><Field label="Report revision">
          <select value={String(revision ?? latest)} onChange={(event) => setSelectedRevision(Number(event.target.value))}>
            {Array.from({ length: latest }, (_, index) => latest - index).map((rev) => (
              <option key={rev} value={String(rev)}>Revision {rev}{rev === latest ? ' (latest)' : ''}</option>
            ))}
          </select>
        </Field></Card>}
        {commandError && <Notice tone="risk">{commandError}</Notice>}
      </Section>
      {revision == null ? <Empty title="No report revision prepared">{!cutoffPassed && 'This cohort’s analysis cutoff has not passed.'}</Empty>
        : loadError?.revision === revision ? <Notice tone="risk">{loadError.message}</Notice>
        : report?.revision === revision ? <ReportTable report={report} />
        : <p role="status">Loading revision {revision}…</p>}
    </>
  );
}

const metricLabels: Record<string, string> = {
  settled_facility_collections: 'Settled facility collections',
  verified_date_advancement_days: 'Days brought forward per case',
  completed_patient_wait_days: 'Wait in days per completed case',
  censored_patient_wait_days: 'Follow-up in days per censored case',
  displaced_case_delay_days: 'Delay in days per completed displaced case',
};

function reportLabel(measure: ReportMeasure) {
  return metricLabels[measure.metric] ?? labelOf(measure.metric);
}

function ReportTable({ report }: { report: SessionReport }) {
  return (
    <Section title={`Report revision ${report.revision}`}>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Measure</th><th>Unit</th><th className="r">Value</th><th className="r">Excluded</th><th className="r">Missing</th></tr></thead>
          <tbody>{report.measures.map((measure) => <tr key={measure.metric}>
            <td>{reportLabel(measure)}</td><td>{measure.unit}</td>
            <td className="num r">{measure.suppressed ? <Pill tone="plain">Suppressed</Pill> : formatReportMeasure(measure)}</td>
            <td className="num r">{measure.suppressed ? '—' : measure.excludedCount}</td>
            <td className="num r">{measure.suppressed ? '—' : measure.missingCount}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </Section>
  );
}

type Connector = { sourceId: string; sourceRef: string; activeEpochKey: string | null };

export function LiveConnectors({ api }: { api: WorkspaceAPI }) {
  const [directory, setDirectory] = useState<{ items: Connector[]; error?: string }>();
  useEffect(() => {
    let active = true;
    void api.get<{ items: Connector[] }>('/sources').then((items) => {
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
