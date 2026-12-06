import { useState } from 'react';
import { canOperate, type OpeningSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, Modal, PageHead, Pill, Section } from '../ui/ui';
import { dateTime, field, ObservedAt, OperationForm, Referenced } from './operation-ui';

export function LiveReleases() {
  const { api, state } = useStore();
  const queue = state.operations?.openings;
  const [withdraw, setWithdraw] = useState<OpeningSummary>();
  const [approving, setApproving] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const zone = api!.session.timeZone;
  const taskChoices = state.tasks.filter((task) => task.live?.bookingId &&
    ['patient_follow_up', 'displacement_follow_up'].includes(task.live.kind));
  return <>
    <PageHead title="Releases" sub="Approve a staffed opening against the released booking observation and the patient’s follow-up task."
      aside={canOperate(api!, 'approve_opening') && <Btn variant="primary" onClick={() => setApproving(true)}>Approve opening</Btn>} />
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
    <Modal open={approving} onClose={() => setApproving(false)} title="Approve staffed opening">
      {approving && <OperationForm label="Approve opening" onCancel={() => setApproving(false)} onSubmit={async (values) => {
        await api!.post('/openings', {
          followUpTaskId: field(values, 'taskChoice') || field(values, 'followUpTaskId'),
          bookingObservationId: field(values, 'bookingObservationId'), resourceCheckRef: field(values, 'resourceCheckRef'),
          observedAt: field(values, 'observedAt'), usableUntil: field(values, 'usableUntil'),
        });
        setConfirmation('Staffed opening approved.');
        setApproving(false);
        api!.refresh();
      }}>
        {!!taskChoices.length && <Field label="Assigned release follow-up task"><select name="taskChoice" defaultValue="">
          <option value="">Enter a verified follow-up task ID below</option>
          {taskChoices.map((task) => <option key={task.id} value={task.id}>{task.detail} · {task.title}</option>)}
        </select></Field>}
        <Field label="Follow-up task ID" hint="Use the ID from the release follow-up record if it is not listed.">
          <input name="followUpTaskId" required={!taskChoices.length} />
        </Field>
        <Referenced label="Released booking observation ID" name="bookingObservationId" />
        <Referenced label="Staffing and resource check reference" name="resourceCheckRef" />
        <ObservedAt />
        <Field label="Usable until" hint="Include the time zone offset, for example 2026-12-06T15:00:00+02:00.">
          <input name="usableUntil" required placeholder="YYYY-MM-DDThh:mm:ss+02:00" />
        </Field>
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
    {canOperate(api!, 'record_release_follow_up') && <Section title="Release follow-up"><Card><ReleaseFollowUp /></Card></Section>}
  </>;
}

type Release = {
  bookingId: string; bookingObservationId: string; disposition: string; startsAt: string; followUpTaskId: string | null;
};

function ReleaseFollowUp() {
  const { api, state } = useStore();
  const [release, setRelease] = useState<Release>();
  const [taskId, setTaskId] = useState('');
  const booked = Object.values(state.cases).filter((record) => record.bookingId);
  return <>
    <OperationForm label="Read hospital release" onSubmit={async (values) => {
      const bookingId = field(values, 'bookingChoice') || field(values, 'bookingId');
      setRelease(undefined);
      setTaskId('');
      setRelease(await api!.get<Release>(`/bookings/${encodeURIComponent(bookingId)}/release-follow-up`));
    }}>
      {!!booked.length && <Field label="Booking"><select name="bookingChoice" defaultValue="">
        <option value="">Enter a booking ID below</option>
        {booked.map((record) => <option key={record.id} value={record.bookingId}>{record.label ?? record.id}</option>)}
      </select></Field>}
      <Field label="Booking ID"><input name="bookingId" required={!booked.length} /></Field>
    </OperationForm>
    {release && <p className="body-sm">{dateTime(release.startsAt, api!.session.timeZone)} · {release.disposition} · observation <span className="mono">{release.bookingObservationId}</span></p>}
    {(taskId || release?.followUpTaskId) && <p role="status">Follow-up task <span className="mono">{taskId || release?.followUpTaskId}</span></p>}
    {release && !taskId && !release.followUpTaskId && ['cancelled', 'deferred'].includes(release.disposition) &&
      <OperationForm label="Record follow-up" onSubmit={async () => {
        const saved = await api!.post<{ taskId: string }>(`/bookings/${release.bookingId}/release-follow-up`, { bookingObservationId: release.bookingObservationId });
        setTaskId(saved.taskId);
      }}>
        <p className="body-sm">Record the released patient’s follow-up before offering the time to another patient.</p>
      </OperationForm>}
  </>;
}
