import { useState } from 'react';
import { canOperate, createScreenedOffer, type OpeningCandidate, type OfferSummary, type PriorityDeparture } from '../data/operations';
import { useStore } from '../data/store';
import { Link } from '../router';
import { Btn, Card, Empty, Field, KV, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { CaseVerificationPanel } from './task-actions';
import { dateTime, field, fieldChoice, OperationForm, Referenced, sentence, words } from './operation-ui';

export function LiveOpenings() {
  const { state, api } = useStore();
  const { openings, offers } = state.operations ?? {};
  const showDate = (value: string) => dateTime(value, api!.session.timeZone);
  const detached = offers?.filter((offer) => !openings?.some((opening) => opening.openingId === offer.openingId)) ?? [];
  return <>
    <PageHead title="Openings" sub="Review staffed openings and record responses to provisional offers." />
    {openings === undefined ? <Empty title="The staffed opening queue is unavailable for this account" /> :
      openings.length === 0 ? <Empty title="No staffed openings" /> :
        <div className="cards">{openings.map((opening) => {
          const pending = offers?.find((offer) => offer.openingId === opening.openingId);
          return <Link key={opening.openingId} to={`/clerk/openings/${opening.openingId}`} className="ocard">
            <span className="ocard-top"><Pill tone={pending ? 'signal' : 'ok'}>{pending ? 'Offer out' : 'Staffed'}</Pill></span>
            <strong className="ocard-title num">{showDate(opening.startsAt)}</strong>
            <span className="ocard-foot">Usable until {showDate(opening.usableUntil)}</span>
          </Link>;
        })}</div>}
    {!!detached.length && <Section title="Offers awaiting a response"><div className="rows">{detached.map((offer) =>
      <Link className="row row-btn" key={offer.offerId} to={`/clerk/openings/${offer.openingId}`}>
        <span className="row-main"><strong>{state.cases[offer.caseId]?.label ?? offer.caseId}</strong><small>Expires {showDate(offer.expiresAt)}</small></span>
        <Pill tone="signal">Offer out</Pill>
      </Link>,
    )}</div></Section>}
  </>;
}

/** Opening evidence a candidate lacks, read from blockers such as clinical_required. */
const evidenceKinds = ['funding', 'clinical', 'anaesthesia', 'resources'] as const;
const missingEvidence = (candidate: OpeningCandidate) =>
  evidenceKinds.filter((kind) => candidate.blockers?.includes(`${kind}_required`));

export function LiveOpeningDetail({ id }: { id: string }) {
  const { state, api } = useStore();
  const { openings, opening: detail, offers, candidates, candidatesError, departures } = state.operations ?? {};
  const summary = openings?.find((item) => item.openingId === id);
  const opening = summary ?? (detail?.openingId === id ? detail : undefined);
  const offer = offers?.find((item) => item.openingId === id);
  const [selected, select] = useState<OpeningCandidate>();
  const [asking, ask] = useState<OpeningCandidate>();
  const [verifying, verify] = useState<OpeningCandidate>();
  const [responseNotice, setResponseNotice] = useState<{ text: string; moveId?: string }>();
  const canVerifyAny = canOperate(api!, 'verify_funding', 'verify_clinical', 'verify_anaesthesia', 'verify_resources');
  // The latest review for a candidate at this opening version, if any.
  const departureFor = (candidate: OpeningCandidate): PriorityDeparture | undefined =>
    departures?.find((d) => d.caseId === candidate.caseId && d.openingVersion === candidates?.openingVersion && !d.offerId);
  const [responding, respond] = useState(false);
  const [requestError, setRequestError] = useState('');
  async function requestEvidence(candidate: OpeningCandidate) {
    const kinds = missingEvidence(candidate).filter((kind) => !candidate.requests?.some((request) => request.kind === kind));
    try {
      await api!.post('/openings/{opening}/readiness-requests', { path: { opening: id }, body: { caseId: candidate.caseId, kinds } });
      setRequestError('');
      api!.refresh();
    } catch (failure) {
      setRequestError(failure instanceof Error ? failure.message : 'The evidence request could not be recorded.');
    }
  }
  const showDate = (value: string) => dateTime(value, api!.session.timeZone);
  const first = candidates?.items.find((candidate) => candidate.eligible);
  const canOffer = canOperate(api!, 'create_offer') && offers !== undefined && !offer &&
    !!candidates?.offersEnabled && !candidates.holdReason && Date.parse(candidates.usableUntil) > Date.now();
  const stateTone = opening?.state === 'staffed' ? 'ok' : opening?.state === 'filled' ? 'info' : 'plain';

  return <>
    <PageHead back={{ to: '/clerk/openings', label: 'Openings' }}
      title={summary ? showDate(summary.startsAt) : 'Opening'}
      sub={candidates?.serviceDate} aside={opening && <Pill tone={stateTone}>{words(opening.state)}</Pill>} />
    {responseNotice && <Notice tone="ok" icon="check">
      {responseNotice.text}{' '}
      {responseNotice.moveId && <Link to={`/clerk/moves/${responseNotice.moveId}`} className="link">Open move</Link>}
    </Notice>}
    <div className="split">
      <div className="split-main">
        {offer && <Card className="offer-card">
          <div className="offer-top"><Pill tone="signal">Offer out</Pill><span className="num muted">Expires {showDate(offer.expiresAt)}</span></div>
          <p className="offer-who">{state.cases[offer.caseId]?.label ?? offer.caseId}</p>
          <p className="body-sm">The offer is provisional. Record an acceptance or decline only after verifying who responded and their authority.</p>
          {canOperate(api!, 'record_offer_response') && <div className="actions">
            <Btn variant="primary" onClick={() => respond(true)}>Record response</Btn>
          </div>}
        </Card>}
        <Section title="Screened reserve list">
          {candidates?.holdReason && <Notice tone="warn">{sentence(candidates.holdReason)}</Notice>}
          {candidates && !candidates.offersEnabled && <Notice>Offers are paused for this facility.</Notice>}
          {requestError && <Notice tone="risk">{requestError}</Notice>}
          {candidatesError ? <Notice tone="warn">{candidatesError}</Notice> :
            candidates === undefined ? <Empty title="Candidate screening is unavailable for this account" /> :
            candidates.items.length === 0 ? <Empty title="No candidates to screen" /> :
            <div className="rows">{candidates.items.map((candidate, index) => {
              const departure = departureFor(candidate);
              const canVerify = canVerifyAny && !candidate.eligible && opening?.state === 'staffed';
              return <div key={candidate.caseId} className="row cand">
                <span className="cand-rank num">{index + 1}</span>
                <span className="row-main">
                  <strong>{candidate.caseLabel}</strong>
                  <small>{sentence(candidate.blockers?.length ? candidate.blockers.map(words).join(' · ') : candidate.priority)}</small>
                  {departure?.decision === 'declined' && departure.decisionNote && <small>Review declined: {departure.decisionNote}</small>}
                  {!!candidate.requests?.length && <small>Requested: {candidate.requests.map((request) =>
                    `${words(request.kind)} from ${request.ownerName} by ${showDate(request.dueAt)}`).join(' · ')}</small>}
                </span>
                <div className="actions">
                  {canVerify && <Btn size="sm" variant="ghost" onClick={() => verify(candidate)}>Verify</Btn>}
                  {(() => {
                    if (canOffer && candidate.eligible && candidate.originObservationId && (first?.caseId === candidate.caseId || departure?.decision === 'approved')) {
                      return <Btn size="sm" variant="primary" onClick={() => select(candidate)}>Offer</Btn>;
                    }
                    if (departure && !departure.decision) return <Pill tone="warn">Priority review pending</Pill>;
                    if (canOffer && candidate.eligible && candidate.originObservationId && departures !== undefined) {
                      return <Btn size="sm" onClick={() => ask(candidate)}>{departure?.decision === 'declined' ? 'Ask again' : 'Ask to offer out of order'}</Btn>;
                    }
                    if (departure?.decision === 'declined') return <Pill tone="plain">Review declined</Pill>;
                    const unrequested = missingEvidence(candidate).filter((kind) => !candidate.requests?.some((request) => request.kind === kind));
                    if (canOperate(api!, 'create_offer') && unrequested.length) {
                      return <Btn size="sm" onClick={() => void requestEvidence(candidate)}>Request {unrequested.map(words).join(', ')}</Btn>;
                    }
                    if (candidate.requests?.length) return <Pill tone="info">Evidence requested</Pill>;
                    return <Pill tone={candidate.eligible ? 'ok' : 'plain'}>{candidate.eligible ? 'Screened' : 'Excluded'}</Pill>;
                  })()}
                </div>
              </div>;
            })}</div>}
        </Section>
      </div>
      {(candidates || opening) && <aside className="split-side"><Card>
        <KV items={[
          ...(candidates ? [['Service date', candidates.serviceDate] as [string, string]] : []),
          ['Usable until', showDate(candidates?.usableUntil ?? opening!.usableUntil)],
          ...(opening ? [['Status', words(opening.state)] as [string, string]] : []),
        ]} />
      </Card></aside>}
    </div>
    <Modal open={!!selected} title={selected && `Offer to ${selected.caseLabel}`} onClose={() => select(undefined)}
      sub="The patient can decline and keep their existing place. Confirm the new booking only after the hospital verifies it.">
      {selected && candidates && <OperationForm label="Make provisional offer" onCancel={() => select(undefined)}
        onSubmit={async () => {
          await createScreenedOffer(api!, candidates, selected);
          select(undefined);
          api!.refresh();
        }}>
        <p className="body-sm">This records a provisional offer for the staffed opening. Use the authorised source to contact the patient and verify the recipient.</p>
      </OperationForm>}
    </Modal>
    <Modal open={!!asking} title={asking && `Ask to offer ${asking.caseLabel} out of order`} onClose={() => ask(undefined)}
      sub="A higher-priority patient is eligible for this time. A theatre manager reviews the reason before you can make this offer.">
      {asking && candidates && <OperationForm label="Request priority review" onCancel={() => ask(undefined)}
        onSubmit={async (values) => {
          await api!.post('/openings/{opening}/priority-departures', {
            path: { opening: candidates.openingId }, body: { caseId: asking.caseId, reason: field(values, 'reason') }, version: candidates.openingVersion,
          });
          ask(undefined);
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
    {offer && responding && <OfferResponse offer={offer} onClose={() => respond(false)} onDone={(reply) => {
      setResponseNotice(reply.decision === 'accepted'
        ? { text: 'Offer accepted. A booking move has been prepared for the hospital booker.', moveId: reply.moveId }
        : { text: 'Offer declined. The patient keeps their existing place.' });
    }} />}
  </>;
}

function OfferResponse({ offer, onClose, onDone }: {
  offer: OfferSummary; onClose: () => void; onDone: (reply: { decision: string; moveId?: string }) => void;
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
