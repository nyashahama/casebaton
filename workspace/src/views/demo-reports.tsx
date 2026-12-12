import { Bars } from '../ui/Bars';
import { Card, Dot, PageHead, Section, Stats } from '../ui/ui';

export function DemoReports({ audience = 'manager' }: { audience?: 'manager' | 'finance' }) {
  const weeks = ['9 Feb', '16 Feb', '23 Feb', '2 Mar', '9 Mar'];
  const completed = [5.4, 5.6, 5.2, 5.8, 6.1];
  const weekly = weeks.map((label, i) => {
    const value = completed[i];
    const change = value - (completed[i - 1] ?? value);
    const note = i === 0 ? 'First week shown' : change === 0 ? 'No change'
      : `${Math.abs(change).toFixed(1)} ${change > 0 ? 'more' : 'fewer'} per session than ${weeks[i - 1]}`;
    return { label, value, note };
  });
  const reused = [45, 90, 0, 135, 180];
  const released = [90, 135, 45, 180, 225];
  const filled = weeks.map((label, i) => ({
    label, value: reused[i], note: `${reused[i]} of ${released[i]} released minutes refilled`,
  }));
  const latest = weeks.length - 1;
  const reuseRate = released[latest] ? `${Math.round(100 * reused[latest] / released[latest])}%` : '—';
  return (
    <>
      <PageHead title="Reports" sub={audience === 'finance' ? 'Facility-level aggregates. Collections are reported after the normal remittance period.' : 'Comparable staffed sessions in Theatre 2. Fictional figures, five weeks.'} />
      <div className="grid-2">
        <Card><Bars title="Completed operations per staffed session" unit="Per session" data={weekly} max={8} /></Card>
        <Card><Bars title="Released minutes used again" unit="Minutes" data={filled} summary={reuseRate} max={240} /></Card>
      </div>
      <Section title="Guardrails" note="watched alongside throughput">
        <Stats items={[
          { label: 'Day-of-surgery cancellations', value: '1', note: 'Same as the previous four-week average', tone: 'plain' },
          { label: 'Offers declined', value: '3 of 7', note: 'Everyone who declined kept their place', tone: 'info' },
          { label: 'Moves without a reply over 2 h', value: '0', note: 'Target: none at handover', tone: 'ok' },
          { label: 'Released patients without follow-up', value: '0', note: 'Each has a named owner', tone: 'ok' },
        ]} />
      </Section>
      {audience === 'finance' && (
        <Section title="Collections">
          <Stats items={[
            { label: 'Episodes this period', value: '38' },
            { label: 'Reconciled', value: '29', tone: 'ok' },
            { label: 'Awaiting remittance', value: '7', tone: 'info' },
            { label: 'Queries open', value: '2', tone: 'warn' },
          ]} />
        </Section>
      )}
      <p className="foot"><Dot tone="plain" />An earlier appointment does not imply an extra operation or a prevented cancellation.</p>
    </>
  );
}
