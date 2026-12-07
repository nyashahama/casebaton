import { useState } from 'react';
import { useStore } from '../data/store';
import { Btn, Card, Field, KV, Notice, PageHead, Section } from '../ui/ui';

type Permission = {
  caseVersion: number;
  decision: string;
  channel?: string;
  preferredFrom?: string;
  preferredThrough?: string;
};

export function LiveReserve() {
  const { api, state } = useStore();
  const [id, setId] = useState('');
  const [view, setView] = useState<{ id: string; permission: Permission }>();
  const [decision, setDecision] = useState('opted_in');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const permitted = api?.session.capabilities.includes('record_reserve_permission');
  const cases = Object.values(state.cases).sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));
  const resource = (caseId: string) => `/cases/${encodeURIComponent(caseId)}/reserve-permissions`;

  async function load(caseId: string) {
    setBusy(true);
    setMessage('');
    setView(undefined);
    try {
      const permission = await api!.get<Permission>(resource(caseId));
      setView({ id: caseId, permission });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Reserve permission is unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageHead title="Reserve list" sub="Review and record earlier-date permission. Eligibility for a specific time is checked on that opening." />
    {!permitted ? <Notice tone="warn">This account cannot record reserve permissions.</Notice> : <Section title="Find a case">
      <Card><form className="form" onSubmit={(event) => { event.preventDefault(); setSaved(false); void load(id); }}>
        <Field label="Case"><select aria-label="Case" value={id} required onChange={(event) => { setId(event.target.value); setView(undefined); setSaved(false); }}>
          <option value="">Select a case</option>
          {cases.map((c) => <option key={c.id} value={c.id}>{c.label ?? c.id}</option>)}
        </select></Field>
        <div><Btn type="submit" disabled={!id || busy}>Review permission</Btn></div>
      </form></Card>
    </Section>}
    {message && <Notice tone="risk">{message}</Notice>}
    {saved && <Notice tone="ok">Permission recorded.</Notice>}
    {view && <Section title="Current permission">
      <Card>
        <KV items={[
          ['Decision', view.permission.decision.replaceAll('_', ' ')],
          ['Channel', view.permission.channel?.replaceAll('_', ' ') ?? '—'],
          ['Preferred dates', view.permission.preferredFrom ? `${view.permission.preferredFrom} to ${view.permission.preferredThrough}` : '—'],
        ]} />
        <form className="form" key={view.permission.caseVersion} onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setSaved(false);
          setMessage('');
          const data = new FormData(event.currentTarget);
          const fields = Object.fromEntries(Array.from(data.entries(), ([key, value]) => [key, String(value).trim()]));
          try {
            await api!.post(resource(view.id), fields, view.permission.caseVersion);
            setSaved(true);
            api!.refresh();
            await load(view.id);
          } catch (error) {
            setMessage(error instanceof Error ? error.message : 'Permission could not be saved.');
          } finally {
            setBusy(false);
          }
        }}>
          <Field label="Decision"><select name="decision" value={decision} onChange={(event) => setDecision(event.target.value)}>
            <option value="opted_in">Opt in to earlier dates</option><option value="withdrawn">Withdraw permission</option>
          </select></Field>
          <div className="form-row">
            <Field label="Respondent reference"><input name="respondentRef" required /></Field>
            <Field label="Authority reference"><input name="authorityRef" required /></Field>
          </div>
          {decision === 'opted_in' && <>
            <div className="form-row">
              <Field label="Verified channel"><select name="channel"><option value="phone">Phone</option><option value="in_person">In person</option><option value="approved_message">Approved message</option></select></Field>
              <Field label="Verified channel reference"><input name="verifiedChannelRef" required /></Field>
              <Field label="Restrictions reference"><input name="restrictionsRef" /></Field>
            </div>
            <div className="form-row">
              <Field label="Preferred from"><input name="preferredFrom" type="date" /></Field>
              <Field label="Preferred through"><input name="preferredThrough" type="date" /></Field>
            </div>
          </>}
          <div><Btn variant="primary" type="submit" disabled={busy}>Record permission</Btn></div>
        </form>
      </Card>
    </Section>}
  </>;
}
