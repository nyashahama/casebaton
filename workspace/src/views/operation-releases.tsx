// Releases: booked time the hospital list now shows as cancelled or deferred. The released
// patient's follow-up comes first; then a manager can approve the time as a staffed opening,
// and the clerk offers it from Openings. See docs/api/openings-and-offers.md.
import { useState } from 'react';
import { canOperate, needsOpeningApproval, type OpeningSummary, type ReleasedBooking } from '../data/operations';
import { Link, useSearch } from '../router';
import { useStore } from '../data/store';
import { Btn, Empty, Field, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { dateTime, field, ObservedAt, OperationForm, Referenced, sentence, ZonedTime } from './operation-ui';

const openingTone = { staffed: 'ok', filled: 'info', withdrawn: 'plain' } as const;

export function LiveReleases() {
  const { api, state } = useStore();
  const target = useSearch().get('release');
  const { openings, releases: all } = state.operations ?? {};
  const releases = target === null ? all : all?.filter(release => release.bookingId === target);
  const queue = target === null ? openings : openings?.filter(item => item.openingId === releases?.[0]?.openingId);
  const [withdraw, setWithdraw] = useState<OpeningSummary>();
  const [approval, setApproval] = useState<ReleasedBooking>();
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const zone = api!.session.timeZone;
  const canFollowUp = canOperate(api!, 'record_release_follow_up');
  const canApprove = canOperate(api!, 'approve_opening');
  const done = (message: string) => {
    setConfirmation(message);
    setError('');
    api!.refresh();
  };

  async function recordFollowUp(release: ReleasedBooking) {
    try {
      await api!.post('/bookings/{booking}/release-follow-up', { path: { booking: release.bookingId }, body: { bookingObservationId: release.bookingObservationId } });
      done(`Follow-up recorded for ${release.caseLabel}.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The follow-up could not be recorded.');
    }
  }

  return <>
    <PageHead title="Releases" sub="Booked time the hospital list no longer uses. Follow up with the released patient, then approve the time as a staffed opening." />
    {target !== null && <Link className="link" to="/manager/releases">Show all releases</Link>}
    {confirmation && <Notice tone="ok">{confirmation}</Notice>}
    {error && <Notice tone="risk">{error}</Notice>}
    {canFollowUp && <Section title="Released bookings" note="From the latest published hospital lists">
      {releases === undefined ? <Empty title="The released booking queue is unavailable for this account" /> : !releases.length ? <Empty icon="calendar" title={target !== null ? 'This release is no longer available' : 'No released bookings'} /> :
        <div className="rows">{releases.map((release) => <div className="row" key={release.bookingId}>
          <span className="row-main">
            <strong>{release.sessionRef} · {dateTime(release.startsAt, zone)}</strong>
            <small>{release.caseLabel} {release.disposition} on the list checked {dateTime(release.observedAt, zone)}</small>
            <small>{release.followUpTaskId ? `Follow-up with ${release.followUpOwnerName}: ${sentence(release.followUpState ?? '').toLowerCase()}` : 'No follow-up recorded yet'}</small>
          </span>
          <div className="actions">
            {release.openingState && <Pill tone={openingTone[release.openingState as keyof typeof openingTone] ?? 'plain'}>{sentence(`opening ${release.openingState}`)}</Pill>}
            {needsOpeningApproval(release) && (
              !release.followUpTaskId ? <Btn size="sm" onClick={() => void recordFollowUp(release)}>Record follow-up</Btn>
                : release.followUpState === 'withdrawn' ? <Pill tone="warn">Follow-up withdrawn</Pill>
                  : canApprove ? <Btn size="sm" variant="primary" onClick={() => setApproval(release)}>Approve staffed time</Btn>
                    : <Pill tone="warn">Awaiting approval</Pill>
            )}
          </div>
        </div>)}</div>}
    </Section>}
    {(target === null || !!queue?.length) && <Section title={target === null ? 'Staffed openings' : 'Staffed time for this release'}>
      {queue === undefined ? <Empty title="The staffed opening queue is unavailable for this account" /> :
        !queue.length ? <Empty title="No staffed openings" /> :
          <div className="rows">{queue.map((opening) => <div className="row" key={opening.openingId}>
            <span className="row-main"><strong>{dateTime(opening.startsAt, zone)}</strong><small>Usable until {dateTime(opening.usableUntil, zone)}</small></span>
            <Pill tone="ok">Staffed</Pill>
            {canOperate(api!, 'withdraw_opening') && <Btn size="sm" onClick={() => setWithdraw(opening)}>Withdraw</Btn>}
          </div>)}</div>}
    </Section>}
    <Modal open={!!approval} onClose={() => setApproval(undefined)} title="Approve staffed opening">
      {approval && <OperationForm label="Approve opening" onCancel={() => setApproval(undefined)} onSubmit={async (values) => {
        if (!approval.followUpTaskId) throw new Error('Record the released patient’s follow-up before approving an opening.');
        await api!.post('/openings', { body: {
          followUpTaskId: approval.followUpTaskId, bookingObservationId: approval.bookingObservationId,
          resourceCheckRef: field(values, 'resourceCheckRef'), observedAt: field(values, 'observedAt'),
          usableUntil: field(values, 'usableUntil'),
        } });
        setApproval(undefined);
        done(`Staffed opening approved for ${approval.sessionRef}, ${dateTime(approval.startsAt, zone)}. The clerk can now offer it.`);
      }}>
        <p className="body-sm">{approval.sessionRef}, {dateTime(approval.startsAt, zone)} to {dateTime(approval.endsAt, zone)}, released by {approval.caseLabel}.</p>
        <Referenced label="Staffing and resource check reference" name="resourceCheckRef" />
        <ObservedAt />
        <ZonedTime label="Usable until" name="usableUntil" defaultValue={approval.startsAt}
          hint="Offers stop at this time, which can be no later than the start of the released time." />
      </OperationForm>}
    </Modal>
    <Modal open={!!withdraw} onClose={() => setWithdraw(undefined)} title="Withdraw staffed opening">
      {withdraw && <OperationForm label="Withdraw opening" onCancel={() => setWithdraw(undefined)} onSubmit={async (values) => {
        await api!.post('/openings/{opening}/withdrawals', { path: { opening: withdraw.openingId }, body: { reason: field(values, 'reason') }, version: withdraw.version });
        setWithdraw(undefined);
        done('Opening withdrawn.');
      }}>
        <p className="body-sm">Withdraw the staffed time on {dateTime(withdraw.startsAt, zone)}. The release and its patient follow-up stay on record.</p>
        <Field label="Withdrawal reason"><textarea name="reason" required maxLength={512} /></Field>
      </OperationForm>}
    </Modal>
  </>;
}
