import { useState } from 'react';
import { canOperate, createScreenedOffer, type OpeningCandidate, type OfferSummary } from '../data/operations';
import { useStore } from '../data/store';
import { Link } from '../router';
import { Btn, Card, Empty, Field, KV, Modal, Notice, PageHead, Pill, Section } from '../ui/ui';
import { dateTime, field, OperationForm, Referenced, words } from './operation-ui';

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

export function LiveOpeningDetail({ id }: { id: string }) {
  const { state, api } = useStore();
  const { openings, offers, candidates } = state.operations ?? {};
  const opening = openings?.find((item) => item.openingId === id);
  const offer = offers?.find((item) => item.openingId === id);
  const [selected, select] = useState<OpeningCandidate>();
  const [responding, respond] = useState(false);
  const showDate = (value: string) => dateTime(value, api!.session.timeZone);
  const first = candidates?.items.find((candidate) => candidate.eligible);
  const canOffer = canOperate(api!, 'create_offer') && offers !== undefined && !offer &&
    !!candidates?.offersEnabled && !candidates.holdReason && Date.parse(candidates.usableUntil) > Date.now();

  return <>
    <PageHead back={{ to: '/clerk/openings', label: 'Openings' }}
      title={opening ? showDate(opening.startsAt) : 'Opening'}
      sub={candidates?.serviceDate} aside={opening && <Pill tone="ok">Staffed</Pill>} />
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
          {candidates?.holdReason && <Notice tone="warn">{words(candidates.holdReason)}</Notice>}
          {candidates && !candidates.offersEnabled && <Notice>Offers are paused for this facility.</Notice>}
          {candidates === undefined ? <Empty title="Candidate screening is unavailable for this account" /> :
            candidates.items.length === 0 ? <Empty title="No candidates to screen" /> :
            <div className="rows">{candidates.items.map((candidate, index) => <div key={candidate.caseId} className="row cand">
              <span className="cand-rank num">{index + 1}</span>
              <span className="row-main">
                <strong>{candidate.caseLabel}</strong>
                <small>{candidate.blockers?.length ? candidate.blockers.map(words).join(' · ') : words(candidate.priority)}</small>
              </span>
              {canOffer && first?.caseId === candidate.caseId && candidate.originObservationId
                ? <Btn size="sm" variant="primary" onClick={() => select(candidate)}>Offer</Btn>
                : <Pill tone={candidate.eligible ? 'ok' : 'plain'}>{candidate.eligible ? 'Screened' : 'Excluded'}</Pill>}
            </div>)}</div>}
        </Section>
      </div>
      {candidates && <aside className="split-side"><Card>
        <KV items={[[ 'Service date', candidates.serviceDate ], ['Usable until', showDate(candidates.usableUntil)]]} />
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
    {offer && responding && <OfferResponse offer={offer} onClose={() => respond(false)} />}
  </>;
}

function OfferResponse({ offer, onClose }: { offer: OfferSummary; onClose: () => void }) {
  const { api } = useStore();
  return <Modal open onClose={onClose} title="Record offer response">
    <OperationForm label="Record response" onCancel={onClose} onSubmit={async (values) => {
      await api!.post(`/offers/${offer.offerId}/responses`, {
        decision: field(values, 'decision'), respondentRef: field(values, 'respondentRef'), authorityRef: field(values, 'authorityRef'),
      }, offer.version);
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
