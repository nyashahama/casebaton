import { useEffect, useState } from 'react';
import { canOperate, createScreenedOffer, openingPlace, openingQueue, sameScreening, type CandidateScreen, type OpeningCandidate, type OfferSummary, type PriorityDeparture } from '../data/operations';
import { useStore } from '../data/store';
import { dayTime } from '../data/time';
import { Link, returnLink, useSearch } from '../router';
import { shiftReturn } from '../roles';
import { Btn, Card, Empty, Field, Icon, KV, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { CaseVerificationPanel } from './task-actions';
import { dateTime, field, fieldChoice, OperationForm, Referenced, sentence } from './operation-ui';

export function LiveOpenings() {
  const { state, api } = useStore();
  const rows = openingQueue(state.operations);
  const showDate = (value: string) => dateTime(value, api!.session.timeZone);
  const passed = (value: string) => Date.parse(value) <= (state.instant ?? Date.now());
  return <>
    <PageHead title="Openings" sub="Review staffed openings and record responses to provisional offers." />
    {state.operations?.openings === undefined
      ? <Notice>The staffed opening queue is unavailable for this account.</Notice>
      : !rows.size && <Empty title="No staffed openings" />}
    {!!rows.size && <div className="cards">{[...rows].map(([id, { opening, offer, handoff }]) => {
      const person = handoff ?? offer;
      const who = person && (state.cases[person.caseId]?.label ?? 'Assigned case');
      const expired = !handoff && (offer ? passed(offer.expiresAt) : opening && passed(opening.usableUntil));
      const status = handoff ? 'Accepted · held' : expired ? 'Deadline passed' : offer ? 'Offer out' : 'Staffed';
      return <Link key={id} to={`/clerk/openings/${id}`} className="ocard" data-active={(!expired && !handoff) || undefined}>
        <span className="ocard-top"><strong>{openingPlace(opening) || 'Hospital opening'}</strong>
          <Pill tone={expired ? 'warn' : offer ? 'signal' : 'ok'}>{status}</Pill></span>
        <strong className="ocard-title num">{opening ? showDate(opening.startsAt) : who}</strong>
        <span className="ocard-foot">
          <span>{opening && who && <>{who} · </>}
          {handoff ? 'Check hospital handoff' : expired ? 'Check current status' :
            offer ? 'Expires ' + showDate(offer.expiresAt) : opening && 'Usable until ' + showDate(opening.usableUntil)}</span>
          <span className="ocard-go">{handoff ? 'View receipt' : expired ? 'View details' : offer ? 'Review offer' : 'Review opening'}<Icon name="chevron" size={15} /></span>
        </span>
      </Link>;
    })}</div>}
  </>;
}

/** Opening evidence a candidate lacks, read from blockers such as clinical_required. */
const evidenceKinds = ['funding', 'clinical', 'anaesthesia', 'resources'] as const;
const missingEvidence = (candidate: OpeningCandidate) =>
  evidenceKinds.filter((kind) => candidate.blockers?.includes(`${kind}_required`));

const recipients: Record<string, string> = { funding: 'Funding liaison', clinical: 'Clinical owner', anaesthesia: 'Anaesthesia team', resources: 'Pharmacy team' };
const reasons: Record<string, string> = {
  patient_claimed: 'Patient reserved for another offer',
  resource_claimed: 'Theatre time already reserved',
  contact_hold: 'Contact on hold. Do not call.',
  origin_unverified: 'Check the current booking or waiting-list entry',
  reserve_withdrawn: 'Reserve permission withdrawn',
  origin_ambiguous: 'More than one booking matches',
  origin_needs_review: 'Review the current booking',
  opening_not_earlier: 'This time is no earlier than the current booking',
  preferences_need_review: 'Check recorded contact restrictions',
};
const unrequested = (candidate: OpeningCandidate) =>
  missingEvidence(candidate).filter(kind => !candidate.requests?.some(request => request.kind === kind));

function CandidateChecks({ candidate, checks, zone }: { candidate: OpeningCandidate; checks: string[]; zone: string }) {
  return <ul className="candidate-checks" aria-label={`Opening checks for ${candidate.caseLabel}`}>
    {checks.map(kind => {
      const request = candidate.requests?.find(r => r.kind === kind);
      const missing = candidate.blockers?.includes(kind + '_required');
      return <li className="check-line" key={kind}>
        <strong>{sentence(kind)}</strong>
        <span>{request ? request.ownerName : missing ? recipients[kind] ?? 'Assigned team' : 'For this opening'}</span>
        <span>{request ? 'Due ' + dateTime(request.dueAt, zone) : missing ? 'No request sent' : 'Applies to this date'}</span>
        <Pill tone={request ? 'info' : missing ? 'warn' : 'ok'}>{request ? request.state === 'open' ? 'Requested' : sentence(request.state) : missing ? 'Needed' : 'Verified'}</Pill>
      </li>;
    })}
  </ul>;
}

function OfferFacts({ caseId, startsAt, expiresAt }: { caseId: string; startsAt?: string; expiresAt?: string }) {
  const { state, api } = useStore();
  const c = state.cases[caseId];
  const zone = api!.session.timeZone;
  const screen = state.operations?.candidates;
  const destination = openingPlace(state.operations?.openings?.find(entry => entry.openingId === screen?.openingId));
  return <KV items={[
    ['Case', c ? [c.label, c.eye && c.eye + ' eye'].filter(Boolean).join(' · ') : 'Check the case reference with the clerk'],
    ['Current arrangement', c?.slot ? dayTime(c.slot.start) : c ? 'Waiting list' : 'Check the hospital source'],
    ...(destination ? [['Session and theatre', destination] as [string, string]] : []),
    ['Proposed time', startsAt ? dateTime(startsAt, zone) : screen?.serviceDate ?? 'Check the opening'],
    ...(expiresAt ? [['Offer expires', dateTime(expiresAt, zone)] as [string, string]] : screen ? [
      ['Reply window', `Up to ${screen.offerWindowMinutes} min · no later than ${dateTime(screen.usableUntil, zone)}`] as [string, string],
    ] : []),
  ]} />;
}

export function LiveOpeningDetail({ id }: { id: string }) {
  const { state, api } = useStore();
  const { opening: detail, offers, candidates, candidatesError, departures, handoffs, offerHistory } = state.operations ?? {};
  const target = useSearch().get('candidate');
  const { opening: summary, offer, handoff: accepted } = openingQueue(state.operations).get(id) ?? {};
  const opening = summary ?? (detail?.openingId === id ? detail : undefined);
  const [review, setReview] = useState<{ action: 'request' | 'offer' | 'priority'; screen: CandidateScreen; candidate: OpeningCandidate }>();
  const dismiss = () => setReview(undefined);
  const changed = review && !sameScreening(review.screen, candidates, review.candidate.caseId);
  const requesting = !changed && review?.action === 'request' ? review.candidate : undefined;
  const selected = !changed && review?.action === 'offer' ? review.candidate : undefined;
  const asking = !changed && review?.action === 'priority' ? review.candidate : undefined;
  const [verifying, verify] = useState<OpeningCandidate>();
  const [responseNotice, setResponseNotice] = useState<{ text: string; caseId: string; moveId?: string }>();
  const canVerifyAny = canOperate(api!, 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources');
  // The latest review for a candidate at this opening version, if any.
  const departureFor = (candidate: OpeningCandidate): PriorityDeparture | undefined =>
    departures?.find((d) => d.caseId === candidate.caseId && d.openingVersion === candidates?.openingVersion && !d.offerId);
  const [responding, respond] = useState<string>();
  const [expired, expire] = useState<string>();
  const deadline = accepted ? undefined : offer?.expiresAt ?? candidates?.usableUntil;
  useEffect(() => {
    if (!deadline || expired === deadline) return;
    const left = Date.parse(deadline) - Date.now();
    if (left > 2_147_483_647) return;
    const timer = window.setTimeout(() => {
      expire(deadline);
      respond(undefined);
      api!.refresh();
    }, Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [api, deadline, expired]);
  const showDate = (value: string) => dateTime(value, api!.session.timeZone);
  const first = candidates?.items.find((candidate) => candidate.eligible);
  const held = accepted || (responseNotice?.moveId && !offer);
  const canOffer = canOperate(api!, 'create_offer') && offers !== undefined && handoffs !== undefined &&
    !offer && !held && !!candidates?.offerWindowMinutes &&
    !!candidates?.offersEnabled && !candidates.holdReason && Date.parse(candidates.usableUntil) > Date.now();
  const stateTone = opening?.state === 'staffed' ? 'ok' : opening?.state === 'filled' ? 'info' : 'plain';
  const showAvailability = !held && !offer;
  const place = openingPlace(summary) || 'Staffed time';

  return <>
    <PageHead back={shiftReturn('/clerk') ??
      (accepted && returnLink({ [`/clerk/cases/${accepted.caseId}`]: 'Back to case' })) ??
      { to: '/clerk/openings', label: 'Openings' }}
      title={summary ? showDate(summary.startsAt) : 'Opening'}
      sub={summary ? (showAvailability ? `${place} · Usable until ${showDate(summary.usableUntil)}` : place) : candidates?.serviceDate}
      aside={opening && showAvailability && <Pill tone={stateTone}>{sentence(opening.state)}</Pill>} />
    {responseNotice && !offer && <Notice tone="ok" icon="check">
      {responseNotice.text}{' '}
      {responseNotice.moveId && canOperate(api!, 'submit_booking_move', 'reconcile_booking_move', 'record_patient_contact', 'authorise_patient_contact') &&
        <Link to={`/clerk/moves/${responseNotice.moveId}`} className="link">Open move</Link>}
    </Notice>}
    {accepted && <Card className="offer-card">
      <div className="offer-top"><Pill tone="info">Offer accepted</Pill>
        <span className="muted">{accepted.respondedAt && showDate(accepted.respondedAt)}</span></div>
      <p className="offer-who">{state.cases[accepted.caseId]?.label ?? 'Assigned case'} · With the hospital booker</p>
      <p className="body-sm">The place is held. Do not call to confirm. Wait for the hospital check and a separate contact authorisation.</p>
      {canOperate(api!, 'register_booking_identity') && <div className="actions">
        <Link className="b b-secondary" to={`/clerk/lists/intake?step=booking&case=${accepted.caseId}`}>Register booking identity</Link>
        <small className="muted">Only after the hospital issues a booking reference.</small>
      </div>}
    </Card>}
    {offer && <Card className="offer-card">
      <div className="offer-top"><Pill tone="signal">Provisional offer</Pill><span className="num muted">Expires {showDate(offer.expiresAt)}</span></div>
      <p className="offer-who">{state.cases[offer.caseId]?.label ?? 'Assigned case'} · Reserved for this offer</p>
      <p className="body-sm">The hospital booking has not changed. Verify the respondent and their authority before recording an answer.</p>
      {Date.parse(offer.expiresAt) <= Date.now() ? <Notice tone="warn">Offer deadline passed. Check the opening again.</Notice> :
        canOperate(api!, 'record_offer_response') && <div className="actions">
          <Btn variant="primary" onClick={() => respond(offer.offerId)}>Record response</Btn>
        </div>}
    </Card>}
    {!held && <Section title={target ? 'Requested checks' : 'Screened reserve list'} note={target
      ? <Link className="link" to={`/clerk/openings/${id}`}>Show all candidates</Link>
      : 'In clinical priority and waiting-time order'}>
          {candidates?.offersEnabled && !candidates.offerWindowMinutes && <Notice tone="warn">An offer window must be configured before making an offer.</Notice>}
          {candidates?.holdReason && <Notice tone="warn">{sentence(candidates.holdReason)}</Notice>}
          {candidates && !candidates.offersEnabled && <Notice>Offers are paused for this facility.</Notice>}
          {candidatesError ? <Notice tone="warn">{candidatesError}</Notice> :
            candidates === undefined ? <Empty title="Candidate screening is unavailable for this account" /> :
            target && !candidates.items.some(item => item.caseId === target && item.caseId !== offer?.caseId) ? <p className="body-sm">This candidate is no longer in the reserve list for this opening.</p> :
            candidates.items.every(item => item.caseId === offer?.caseId) ? <p className="body-sm">{offer ? 'No other candidates for this opening.' : 'No candidates to screen.'}</p> :
            <div className="rows">{candidates.items.map((candidate, index) => {
              if (candidate.caseId === offer?.caseId || (target && candidate.caseId !== target)) return null;
              const departure = departureFor(candidate);
              const checks = unrequested(candidate);
              const blockers = candidate.blockers?.filter(reason => !candidates.requiredChecks.some(kind => kind + '_required' === reason));
              const count = candidate.requests?.length ?? 0;
              const canVerify = canVerifyAny && !candidate.eligible && opening?.state === 'staffed';
              return <div key={candidate.caseId} className="row cand candidate">
                <div className="candidate-id">
                  <span className="cand-rank num">{index + 1}</span>
                  <span className="row-main">
                    <strong>{candidate.caseLabel}</strong>
                    <small>{sentence(candidate.priority)} priority · Waiting since {candidate.waitingSince.slice(0, 10)}</small>
                  </span>
                  <Pill tone={candidate.eligible ? 'ok' : blockers?.length ? 'warn' : 'info'}>
                    {candidate.eligible ? 'Eligible' : blockers?.length ? 'On hold' : count ? `${count} ${count === 1 ? 'check' : 'checks'} requested` : 'Checks needed'}
                  </Pill>
                </div>
                {!!blockers?.length && <p className="body-sm">{blockers.map(reason => reasons[reason] ?? sentence(reason)).join(' · ')}</p>}
                {departure?.decision === 'declined' && departure.decisionNote && <p className="body-sm">Review declined · {departure.decisionNote}</p>}
                <CandidateChecks candidate={candidate} checks={candidates.requiredChecks} zone={api!.session.timeZone} />
                <div className="actions">
                  {canVerify && <Btn size="sm" variant="ghost" onClick={() => verify(candidate)}>Verify</Btn>}
                  {(() => {
                    if (target && candidate.eligible) return <Link className="b b-secondary" to={`/clerk/openings/${id}`}>Review full priority order</Link>;
                    if (canOffer && candidate.eligible && candidate.originObservationId && (first?.caseId === candidate.caseId || departure?.decision === 'approved')) {
                      return <Btn size="sm" variant="primary" onClick={() => setReview({ action: 'offer', screen: candidates, candidate })}>Offer</Btn>;
                    }
                    if (departure && !departure.decision) return <Pill tone="warn">Priority review pending</Pill>;
                    if (canOffer && candidate.eligible && candidate.originObservationId && departures !== undefined) {
                      return <Btn size="sm" onClick={() => setReview({ action: 'priority', screen: candidates, candidate })}>{departure?.decision === 'declined' ? 'Ask again' : 'Ask to offer out of order'}</Btn>;
                    }
                    if (departure?.decision === 'declined') return <Pill tone="plain">Review declined</Pill>;
                    if (canOperate(api!, 'create_offer') && checks.length) {
                      return <Btn size="sm" onClick={() => setReview({ action: 'request', screen: candidates, candidate })}>Review {checks.length} {checks.length === 1 ? 'request' : 'requests'}</Btn>;
                    }
                    return null;
                  })()}
                </div>
              </div>;
            })}</div>}
    </Section>}
    {!!offerHistory?.some(entry => entry.offerId !== accepted?.offerId) && <Section title="Earlier offers">
      <div className="rows">{offerHistory.filter(entry => entry.offerId !== accepted?.offerId).map(entry =>
        <div key={entry.offerId} className="row">
          <span className="row-main"><strong>{state.cases[entry.caseId]?.label ?? 'Assigned case'} · {sentence(entry.state)}</strong>
            <small>{entry.respondedAt ? showDate(entry.respondedAt) : 'Reply deadline ' + showDate(entry.expiresAt)}
              {entry.state === 'declined' ? ' · Original arrangement kept' : entry.state === 'expired' ? ' · No response recorded' : ''}</small></span>
        </div>)}</div>
    </Section>}
    <Modal open={!!changed} title="The opening changed" onClose={dismiss}>
      <p className="body-sm">Check the patient, time, evidence and priority order again before continuing.</p>
      <Btn onClick={dismiss}>Review current list</Btn>
    </Modal>
    <Modal open={!!requesting} title={requesting && `Request checks for ${requesting.caseLabel}`} onClose={dismiss}>
      {requesting && candidates && <OperationForm label={`Send ${unrequested(requesting).length} ${unrequested(requesting).length === 1 ? 'request' : 'requests'}`}
        onCancel={dismiss} onSubmit={async () => {
          const current = candidates.items.find(c => c.caseId === requesting.caseId);
          const kinds = unrequested(requesting);
          if (!current || current.caseVersion !== requesting.caseVersion || unrequested(current).join() !== kinds.join()) {
            throw new Error('The required checks changed. Close this review and check the current list.');
          }
          await api!.post('/openings/{opening}/readiness-requests', { path: { opening: id }, body: { caseId: requesting.caseId, kinds } });
          dismiss();
          api!.refresh();
        }}>
        <p className="body-sm">For {[openingPlace(summary), summary ? showDate(summary.startsAt) : candidates.serviceDate].filter(Boolean).join(' · ')} · Due by {showDate(candidates.usableUntil)}</p>
        <KV items={unrequested(requesting).map(kind => [sentence(kind), recipients[kind]])} />
        <p className="body-sm">The service assigns the current owners. Sending these requests does not reserve a place or contact the patient.</p>
      </OperationForm>}
    </Modal>
    <Modal open={!!selected} title={selected && `Offer to ${selected.caseLabel}`} onClose={dismiss}
      sub="The patient can decline and keep their existing place. Confirm the new booking only after the hospital verifies it.">
      {selected && candidates && <OperationForm label="Make provisional offer" onCancel={dismiss}
        onSubmit={async () => {
          if (!canOffer || target || (first?.caseId !== selected.caseId && departureFor(selected)?.decision !== 'approved')) {
            throw new Error('This offer is no longer available. Close this review and check the current opening.');
          }
          await createScreenedOffer(api!, candidates, selected);
          setResponseNotice(undefined);
          dismiss();
          api!.refresh();
        }}>
        <OfferFacts caseId={selected.caseId} startsAt={summary?.startsAt} />
        <p className="body-sm">This records a provisional offer for the staffed opening. Use the authorised source to contact the patient and verify the recipient.</p>
      </OperationForm>}
    </Modal>
    <Modal open={!!asking} title={asking && `Ask to offer ${asking.caseLabel} out of order`} onClose={dismiss}
      sub="A higher-priority patient is eligible for this time. A theatre manager reviews the reason before you can make this offer.">
      {asking && candidates && <OperationForm label="Request priority review" onCancel={dismiss}
        onSubmit={async (values) => {
          await api!.post('/openings/{opening}/priority-departures', {
            path: { opening: candidates.openingId }, body: { caseId: asking.caseId, reason: field(values, 'reason') }, version: candidates.openingVersion,
          });
          dismiss();
          api!.refresh();
        }}>
        <Field label="Reason" hint="For example: the higher-priority patient cannot attend at this time, confirmed by their practice.">
          <textarea name="reason" rows={3} required minLength={10} maxLength={500} />
        </Field>
      </OperationForm>}
    </Modal>
    <Modal open={!!verifying} title={verifying && `Record opening evidence for ${verifying.caseLabel}`} onClose={() => verify(undefined)} wide>
      {verifying && <CaseVerificationPanel caseId={verifying.caseId} fixedOpeningId={id} onSaved={() => verify(undefined)} />}
    </Modal>
    {offer && responding === offer.offerId && <OfferResponse offer={offer} startsAt={summary?.startsAt} onClose={() => respond(undefined)} onDone={(reply) => {
      setResponseNotice(reply.decision === 'accepted'
        ? { caseId: offer.caseId, text: 'Offer accepted. A booking move has been prepared for the hospital booker.', moveId: reply.moveId }
        : { caseId: offer.caseId, text: 'Offer declined. The patient keeps their existing place.' });
    }} />}
  </>;
}

function OfferResponse({ offer, startsAt, onClose, onDone }: {
  offer: OfferSummary; startsAt?: string; onClose: () => void; onDone: (reply: { decision: string; moveId?: string }) => void;
}) {
  const { api } = useStore();
  return <Modal open onClose={onClose} title="Record offer response">
    <OperationForm label="Record response" onCancel={onClose} onSubmit={async (values) => {
      const decision = fieldChoice(values, 'decision', ['accepted', 'declined']);
      const reply = await api!.post('/offers/{offer}/responses', {
        path: { offer: offer.offerId }, body: {
          decision, respondentRef: field(values, 'respondentRef'), authorityRef: field(values, 'authorityRef'),
        }, version: offer.version,
      });
      onDone({ decision, moveId: reply.moveId });
      onClose();
      api!.refresh();
    }}>
      <OfferFacts caseId={offer.caseId} startsAt={startsAt} expiresAt={offer.expiresAt} />
      <Field label="Response">
        <select name="decision" required defaultValue="">
          <option value="" disabled>Choose a response</option>
          <option value="accepted">Accepted</option><option value="declined">Declined</option>
        </select>
      </Field>
      <Referenced label="Verified respondent reference" name="respondentRef" />
      <Referenced label="Recipient authority reference" name="authorityRef" />
      <p className="body-sm">An unanswered offer expires at its recorded deadline.</p>
    </OperationForm>
  </Modal>;
}
