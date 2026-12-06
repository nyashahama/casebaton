import { useState } from 'react';
import { canOperate, type OpeningSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, Modal, PageHead, Pill, Section } from '../ui/ui';
import { dateTime, field, ObservedAt, OperationForm, Referenced } from './operation-ui';

export function LiveReleases() {
  const { api, state } = useStore();
  const queue = state.operations?.openings;
  const [withdraw, setWithdraw] = useState<OpeningSummary>();
  const [approval, setApproval] = useState<Release>();
  const [confirmation, setConfirmation] = useState('');
  const zone = api!.session.timeZone;
  return <>
    <PageHead title="Releases" sub="Review the latest hospital release before approving staffed time." />
    {confirmation && <p role="status">{confirmation}</p>}
    <Section title="Staffed openings">
      {queue === undefined ? <Empty title="The staffed opening queue is unavailable for this account" /> :
        !queue.length ? <Empty title="No staffed openings" /> :
          <div className="rows">{queue.map((opening) => <div className="row" key={opening.openingId}>
            <span className="row-main"><strong>{dateTime(opening.startsAt, zone)}</strong><small>Usable until {dateTime(opening.usableUntil, zone)}</small></span>
            <Pill tone="ok">Staffed</Pill>
            {canOperate(api!, 'withdraw_opening') && <Btn size="sm" onClick={() => setWithdraw(opening)}>Withdraw</Btn>}
          </div>)}</div>}
    </Section>
    <Modal open={!!approval} onClose={() => setApproval(undefined)} title="Approve staffed opening">
      {approval && <OperationForm label="Approve opening" onCancel={() => setApproval(undefined)} onSubmit={async (values) => {
        await api!.post('/openings', {
          followUpTaskId: approval.followUpTaskId, bookingObservationId: approval.bookingObservationId,
          resourceCheckRef: field(values, 'resourceCheckRef'), observedAt: field(values, 'observedAt'),
          usableUntil: field(values, 'usableUntil'),
        });
        setConfirmation('Staffed opening approved.');
        setApproval(undefined);
        api!.refresh();
      }}>
        <p>{dateTime(approval.startsAt, zone)} · {approval.disposition}</p>
        <Referenced label="Staffing and resource check reference" name="resourceCheckRef" />
        <ObservedAt />
        <Field label="Usable until" hint="Include the time zone offset."><input name="usableUntil" required /></Field>
      </OperationForm>}
    </Modal>
    <Modal open={!!withdraw} onClose={() => setWithdraw(undefined)} title="Withdraw staffed opening">
      {withdraw && <OperationForm label="Withdraw opening" onCancel={() => setWithdraw(undefined)} onSubmit={async (values) => {
        await api!.post(`/openings/${withdraw.openingId}/withdrawals`, { reason: field(values, 'reason') }, withdraw.version);
        setConfirmation('Opening withdrawn.');
        setWithdraw(undefined);
        api!.refresh();
      }}>
        <Field label="Withdrawal reason"><textarea name="reason" required maxLength={512} /></Field>
      </OperationForm>}
    </Modal>
    {canOperate(api!, 'record_release_follow_up') && <Section title="Release follow-up"><Card><ReleaseFollowUp onApprove={canOperate(api!, 'approve_opening') ? setApproval : undefined} /></Card></Section>}
  </>;
}

type Release = {
  bookingId: string; bookingObservationId: string; disposition: string; startsAt: string; followUpTaskId: string | null;
};

function ReleaseFollowUp({ onApprove }: { onApprove?: (release: Release) => void }) {
  const { api, state } = useStore();
  const [release, setRelease] = useState<Release>();
  const [taskId, setTaskId] = useState('');
  const booked = new Map(Object.values(state.cases).flatMap((record) => record.bookingId ? [[record.bookingId, record.label ?? record.id] as const] : []));
  for (const task of state.tasks) {
    if (task.kind === 'followup' && task.live?.bookingId) booked.set(task.live.bookingId, task.detail);
  }
  return <>
    <OperationForm label="Read hospital release" onSubmit={async (values) => {
      const bookingId = field(values, 'bookingChoice') || field(values, 'bookingId');
      setRelease(undefined);
      setTaskId('');
      setRelease(await api!.get<Release>(`/bookings/${encodeURIComponent(bookingId)}/release-follow-up`));
    }}>
      {!!booked.size && <Field label="Booking"><select name="bookingChoice" defaultValue="">
        <option value="">Enter a booking ID below</option>
        {[...booked].map(([bookingId, label]) => <option key={bookingId} value={bookingId}>{label}</option>)}
      </select></Field>}
      <Field label="Booking ID"><input name="bookingId" required={!booked.size} /></Field>
    </OperationForm>
    {release && <p className="body-sm">{dateTime(release.startsAt, api!.session.timeZone)} · {release.disposition} · observation <span className="mono">{release.bookingObservationId}</span></p>}
    {(taskId || release?.followUpTaskId) && <p role="status">Follow-up task <span className="mono">{taskId || release?.followUpTaskId}</span></p>}
    {release && ['cancelled', 'deferred'].includes(release.disposition) && (taskId || release.followUpTaskId) && onApprove &&
      <Btn onClick={() => onApprove({ ...release, followUpTaskId: taskId || release.followUpTaskId })}>Approve staffed time</Btn>}
    {release && !taskId && !release.followUpTaskId && ['cancelled', 'deferred'].includes(release.disposition) &&
      <OperationForm label="Record follow-up" onSubmit={async () => {
        const saved = await api!.post<{ taskId: string }>(`/bookings/${release.bookingId}/release-follow-up`, { bookingObservationId: release.bookingObservationId });
        setTaskId(saved.taskId);
      }}>
        <p className="body-sm">Record the released patient’s follow-up before offering the time to another patient.</p>
      </OperationForm>}
  </>;
}
