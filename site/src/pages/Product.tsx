import { Icon, type IconName } from '../components/Icon';
import { Page } from '../components/Layout';
import { Feature, PageHero } from '../components/PageHero';
import { AppFrame, CallScreen, MoveScreen, ReserveScreen, WorklistScreen } from '../screens/Screens';
import { Button, delay, Dot, Head, Pill } from '../components/ui';

const evidence = [
  { item: 'Funding authorisation', owner: 'Funding liaison', state: 'Verified', tone: 'ok', when: 'Checked 11:20 · for Mon 16 Mar' },
  { item: 'Lens model and power', owner: 'Pharmacy and stock', state: 'Reserved', tone: 'ok', when: 'Checked 12:05 · right eye' },
  { item: 'Surgeon and team', owner: 'Theatre manager', state: 'Staffed', tone: 'ok', when: 'Checked 13:40 · Theatre 2' },
  { item: 'Anaesthesia review', owner: 'Anaesthesia team', state: 'Recheck', tone: 'warn', when: 'Date changed · needs attestation' },
] as const;

function EvidencePanel() {
  return (
    <div className="panel">
      <div className="panel-head">
        <span><strong>CB-024 · N.D.</strong><small>Readiness for Monday 16 March</small></span>
        <Pill tone="warn">3 of 4 verified</Pill>
      </div>
      <div className="panel-rows">
        {evidence.map((row) => (
          <div className="panel-row" key={row.item}>
            <Dot tone={row.tone} />
            <span className="panel-row-main"><strong>{row.item}</strong><small>{row.owner} · {row.when}</small></span>
            <span className={`panel-state is-${row.tone}`}>{row.state}</span>
          </div>
        ))}
      </div>
      <p className="panel-foot"><Icon name="file" size={12} />CaseBaton stores the status, the verifier, the time and a source reference. Detail stays in the authorised record.</p>
    </div>
  );
}

function OfferPanel() {
  const states = [
    { label: 'Open', note: 'Offer sent to one patient', on: true },
    { label: 'Accepted', note: 'Move is prepared', on: true },
    { label: 'Declined', note: 'Existing place kept' },
    { label: 'Expired', note: 'Existing place kept' },
  ];
  return (
    <div className="panel">
      <div className="panel-head">
        <span><strong>Offer to CB-024 · N.D.</strong><small>Made by Lerato P., theatre clerk · expires 16:00</small></span>
        <Pill tone="ok">Accepted 14:04</Pill>
      </div>
      <div className="offer-states">
        {states.map((s) => (
          <div key={s.label} className={`offer-state ${s.on ? 'is-on' : ''}`}>
            <strong>{s.label}</strong><small>{s.note}</small>
          </div>
        ))}
      </div>
      <p className="panel-foot"><Icon name="lock" size={12} />Only one offer for this opening can be open at a time.</p>
    </div>
  );
}

function OutcomesPanel() {
  const rows = [
    { label: 'Register outcome', value: 'Procedure verified', note: 'Mon 16 Mar, Theatre 2', tone: 'ok' },
    { label: 'Vacated slot', value: 'Followed 6 weeks', note: 'Wed 18 Mar 10:30 · refilled', tone: 'info' },
    { label: 'Facility collections', value: 'Awaiting remittance', note: 'Reconciled after normal period', tone: 'plain' },
  ] as const;
  return (
    <div className="panel">
      <div className="panel-head">
        <span><strong>Move CB-024 · outcomes</strong><small>Each reconciled on its own</small></span>
      </div>
      <div className="panel-rows">
        {rows.map((r) => (
          <div className="panel-row" key={r.label}>
            <Dot tone={r.tone} />
            <span className="panel-row-main"><strong>{r.label}</strong><small>{r.note}</small></span>
            <span className={`panel-state is-${r.tone}`}>{r.value}</span>
          </div>
        ))}
      </div>
      <p className="panel-foot"><Icon name="chart" size={12} />A moved date only counts as an extra operation if the vacated slot is used.</p>
    </div>
  );
}

function DutyPanel() {
  const rows = [
    { what: 'Move CB-024 has no hospital reply', who: 'Duty: Sipho K.', age: '00:41', tone: 'warn' },
    { what: 'Monday release not yet confirmed staffed', who: 'Duty: Theatre manager', age: '12:30', tone: 'risk' },
    { what: 'Theatre list source last checked 26 min ago', who: 'Integration lead', age: '26:00', tone: 'info' },
  ] as const;
  return (
    <div className="panel">
      <div className="panel-head">
        <span><strong>Duty queue</strong><small>Unresolved work carried across shifts</small></span>
        <Pill tone="signal">3 open</Pill>
      </div>
      <div className="panel-rows">
        {rows.map((r) => (
          <div className="panel-row" key={r.what}>
            <Dot tone={r.tone} />
            <span className="panel-row-main"><strong>{r.what}</strong><small>{r.who}</small></span>
            <span className="panel-state num">{r.age}</span>
          </div>
        ))}
      </div>
      <p className="panel-foot"><Icon name="clock" size={12} />Shift handover reassigns ownership. Nothing expires quietly.</p>
    </div>
  );
}

const moveStates = [
  { label: 'Prepared', note: 'Intent recorded before anything changes', tone: 'plain' },
  { label: 'Submitted', note: 'Booker sends the change to the hospital', tone: 'info' },
  { label: 'Confirmed', note: 'Both ends seen in the hospital record', tone: 'ok' },
  { label: 'Not applied', note: 'Hospital refused; original place stands', tone: 'plain' },
  { label: 'Unknown', note: 'No reply; both places stay held', tone: 'warn' },
  { label: 'Conflict', note: 'Record disagrees; duty owner resolves', tone: 'risk' },
  { label: 'Superseded', note: 'A later change replaced this one', tone: 'plain' },
] as const;

const roles: { icon: IconName; role: string; does: string }[] = [
  { icon: 'list', role: 'Theatre clerk', does: 'Works the worklist, makes the single offer and records the patient’s answer.' },
  { icon: 'building', role: 'Theatre manager', does: 'Confirms a release is staffed, assigns duty and settles exceptions.' },
  { icon: 'handoff', role: 'Hospital booker', does: 'Changes the official booking with their own identity, then verifies both ends.' },
  { icon: 'users', role: 'Practice and funding liaison', does: 'Sees assigned episodes only, and records funding against a booking and date.' },
  { icon: 'stethoscope', role: 'Surgeon and anaesthesia', does: 'Attests clinical decisions in the clinical record. CaseBaton keeps the reference.' },
  { icon: 'chart', role: 'Finance reviewer', does: 'Reconciles collections and costs from restricted, facility-level aggregates.' },
];

export default function Product() {
  return (
    <Page current="/product/">
      <PageHero
        eyebrow="Product"
        title={<>One shared record,<br /><span className="dim">from opening to callback.</span></>}
        lede="CaseBaton sits beside the hospital booking system. It tracks who is ready, who owns each task, and whether a change the hospital made has really landed."
      >
        <Button href="/contact/" arrow>Book a walkthrough</Button>
        <Button href="/#how-it-works" variant="glass">See how it works</Button>
      </PageHero>

      <div className="wrap-wide product-stage" data-reveal>
        <div className="product-stage-glow" aria-hidden="true" />
        <AppFrame active="worklist"><WorklistScreen /></AppFrame>
      </div>

      <div className="wrap-wide features-list">
        <Feature
          id="worklist"
          eyebrow="Coordinator worklist"
          title={<>The next thing to do, <span className="dim">and who does it.</span></>}
          body={<p>Overdue work first, then upcoming deadlines, then list order. Every row shows its owner and when the hospital list was last checked, so stale information is visible instead of trusted.</p>}
          points={['Ordered by due time, not by who shouted last', 'Source freshness on every row', 'Duty owner for anything unresolved across shifts']}
          visual={<DutyPanel />}
        />
        <Feature
          id="evidence"
          flip
          eyebrow="Readiness evidence"
          title={<>Ready means verified, <span className="dim">for this date.</span></>}
          body={<p>Funding, lens, team and clinical facts are recorded by the person accountable for each, against this booking and this date. Change the date, side or procedure and the affected evidence asks for a recheck.</p>}
          points={['Status, verifier, time and source reference', 'No clinical fitness derived from a completed form', 'Rechecks flagged when the plan changes']}
          visual={<EvidencePanel />}
        />
        <Feature
          id="reserve"
          eyebrow="Screened reserve list"
          title={<>Every exclusion, <span className="dim">explained.</span></>}
          body={<p>Opted-in patients appear in clinical priority and waiting-list order, screened against fit, funding, resources, staff and the new date. Anyone skipped has a plain-language reason. Changing the order needs an attributable reason.</p>}
          points={['Clinical priority stays the starting point', 'Plain reasons for every exclusion', 'Departures from order are recorded']}
          visual={<AppFrame active="reserve"><ReserveScreen /></AppFrame>}
        />
        <Feature
          id="offers"
          flip
          eyebrow="One offer at a time"
          title={<>One clerk. One offer. <span className="dim">One patient.</span></>}
          body={<p>Only one offer for an opening can be open at once, so two patients are never told the same slot is theirs. A decline, an expiry or a failed call keeps the patient’s existing place.</p>}
          points={['Open, accepted, declined or expired', 'Nobody loses a place by saying no', 'The clerk who made the offer is on record']}
          visual={<OfferPanel />}
        />
        <Feature
          id="verify"
          eyebrow="Dual-end verification"
          title={<>Official when both ends <span className="dim">are seen.</span></>}
          body={<p>A move is confirmed only when the hospital record shows the new booking and the released original, linked to the same change. If the reply goes missing, the move is <strong>unknown</strong>: both places stay held and a duty owner is assigned within a minute.</p>}
          points={['Claims persist until reconciled', 'A timeout never releases a place', 'No patient call until confirmed']}
          visual={<AppFrame active="move"><MoveScreen /></AppFrame>}
        />
        <Feature
          id="call"
          flip
          eyebrow="The patient call"
          title={<>Say only what the hospital <span className="dim">has confirmed.</span></>}
          body={<p>After checking the recipient and any contact holds, the coordinator reads scripted wording for exactly what the hospital record shows: confirmed, pending, or not applied. Every outcome is logged with its owner.</p>}
          points={['Wording for each hospital response', 'Recipient and contact holds checked first', 'Preferred language recorded']}
          visual={<AppFrame active="call"><CallScreen /></AppFrame>}
        />
        <Feature
          id="outcomes"
          eyebrow="Linked outcomes"
          title={<>A moved date isn’t <span className="dim">an extra operation.</span></>}
          body={<p>Register outcomes, the vacated slot and facility collections are reconciled separately. If a patient moves forward and their old slot stays empty, the patient benefits but the theatre hasn’t gained a case, and the report says so.</p>}
          points={['Register-verified procedures only', 'Vacated slots followed across the booking cycle', 'Contribution net of lens, consumables and overtime']}
          visual={<OutcomesPanel />}
        />
      </div>

      <section className="section" aria-labelledby="states-title">
        <div className="wrap">
          <Head id="states-title" title={<>Every move has a state. <span className="dim">None of them is a guess.</span></>} lede="The hospital owns the booking. CaseBaton records the intended change first, then follows it until the hospital record settles it." />
          <div className="states-groups" data-reveal>
            {[
              { title: 'The expected path', items: moveStates.slice(0, 3) },
              { title: 'When it isn’t simple', items: moveStates.slice(3) },
            ].map((group) => (
              <div key={group.title} className="states-group">
                <p className="eyebrow">{group.title}</p>
                <ol className={`states states-${group.items.length}`}>
                  {group.items.map((s) => (
                    <li key={s.label} className="state">
                      <span className="state-label"><Dot tone={s.tone} />{s.label}</span>
                      <span className="state-note">{s.note}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="roles-title">
        <div className="wrap">
          <Head id="roles-title" align="split" title={<>Built for every role <span className="dim">on the list.</span></>} lede="Each person sees what their role needs. Practices see only their own assigned cases; shared worklists mask identity where it isn’t needed." />
          <div className="roles">
            {roles.map((r, i) => (
              <article className="role" key={r.role} data-reveal style={delay(i * 50)}>
                <span className="role-icon"><Icon name={r.icon} size={16} /></span>
                <h3 className="role-title">{r.role}</h3>
                <p className="body small">{r.does}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="beside-title">
        <div className="wrap">
          <Head id="beside-title" title={<>Works beside your <span className="dim">hospital system.</span></>} lede="No rip-and-replace. The first release needs no write access to the hospital system at all." />
          <div className="beside">
            {[
              { n: '01', title: 'Read the list', body: 'Authorised theatre lists are imported read-only, with the time each source was last checked.' },
              { n: '02', title: 'Staff make the change', body: 'A named booker changes the hospital booking with their own identity. CaseBaton records the intent and checks the result.' },
              { n: '03', title: 'Adapters later, if proven', body: 'An electronic adapter is optional and site-specific, and only after it passes conflict and recovery drills.' },
            ].map((b, i) => (
              <article className="beside-card" key={b.n} data-reveal style={delay(i * 80)}>
                <span className="num beside-n">{b.n}</span>
                <h3 className="h3">{b.title}</h3>
                <p className="body small">{b.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </Page>
  );
}
