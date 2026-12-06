import { Icon, type IconName } from '../components/Icon';
import { Page } from '../components/Layout';
import { PageHero } from '../components/PageHero';
import { Button, Checks, delay, Faq, Head, Pill, type FaqItem } from '../components/ui';

const stages = [
  { n: '0', title: 'Qualify', body: 'Identify the list authority, the funded queue, named roles, source identifiers, when releases become known and a credible completion source.', exit: 'Signed-off sample mapping, baseline definitions, privacy agreements and facility risks.' },
  { n: '1', title: 'Rehearse', body: 'Staff walk a complete case, a decline, duplicate identities, conflicting dates and a lost hospital reply, all on fictional cases.', exit: 'Patients with low vision, other languages, shared phones or transport limits can explain the offer and reach a callback.' },
  { n: '2', title: 'Shadow', body: 'Import real authorised lists read-only and track readiness beside normal hospital practice.', exit: 'Identifiers, freshness, blockers and register outcomes reconcile with the source. No proposed move changes the live list.' },
  { n: '3', title: 'Supervised operation', body: 'One clinical team uses the full staff-mediated workflow with a duty owner and a recovery plan.', exit: 'Readbacks, patient communication, exceptions and displaced-case follow-up verified. New offers pause on any unsafe move.' },
  { n: '4', title: 'Extend', body: 'More comparable lists use the same protocol, with an explicit comparison group.', exit: 'Patient benefit, net throughput, guardrails and mature economics reported. Gains from extra staff or hours called out.' },
  { n: '5', title: 'Integrate, if proven', body: 'Optional. Each integration and new facility shows its own capability and safe operating conditions.', exit: 'Conflict, lost-acknowledgement and restore drills pass in the site sandbox, then a supervised rollout.' },
];

const decisions = [
  { decision: 'List source and booking identity', who: 'Hospital list owner and integration lead', test: 'Trace two revisions of one session, a replacement booking ID and a missing row on an authorised sample.' },
  { decision: 'Funding policy and staff grants', who: 'Funding lead, practice sponsor and identity administrator', test: 'Configure the approved OIDC issuer and MFA. Rehearse a revoked liaison losing access.' },
  { decision: 'Hosting, keys and retention', who: 'Platform operator and the site’s information officer', test: 'Record provider, region and key owners. Restore a backup in isolation with holds and erasures applied.' },
  { decision: 'Recovery before patient contact', who: 'Platform operator, theatre lead and information officer', test: 'Rehearse a missing booking handoff and a patient call, and measure time to safe service.' },
];

const measures: { icon: IconName; title: string; body: string }[] = [
  { icon: 'chart', title: 'Operations per staffed session', body: 'Distinct reconciled register procedures over staffed sessions, including sessions with no completions.' },
  { icon: 'clock', title: 'Patient waiting and disruption', body: 'Days to operation, earlier or later than the original date, repeat cancellations and time to communicate.' },
  { icon: 'calendar', title: 'Recovered openings', body: 'Verified openings, offers, acceptances, confirmed moves and completed replacements, each with its own denominator.' },
  { icon: 'users', title: 'Staff burden', body: 'Coordinator minutes, extra calls, overtime, overruns, failed contact, priority bypasses and delays for displaced cases.' },
  { icon: 'layers', title: 'Incremental contribution', body: 'Reconciled collections less consumables, lens, overtime and coordination costs over comparable periods.' },
  { icon: 'shield', title: 'Data quality', body: 'Matched register outcomes, staffed-time evidence, unresolved move chains and late source revisions.' },
];

const faqs: FaqItem[] = [
  { q: 'What does a pilot cost?', a: <p>Pilots are scoped per facility. The cost depends on the stages you choose, the sources we connect and the support your team needs. We agree it in writing after the qualification call.</p> },
  { q: 'How much staff time does it take?', a: <p>Qualification needs the list owner, an integration lead and a clinical sponsor for a few sessions. Rehearsal needs coordinators and clinicians to walk fictional cases. We record baseline staff effort so the pilot can show whether coordination time went up or down.</p> },
  { q: 'Do we need to integrate with our booking system?', a: <p>No. The first release works with a staff-mediated route: your booker changes the hospital booking with their own identity. An electronic adapter is optional, later, and only after it passes conflict and recovery drills.</p> },
  { q: 'What if our site has very few openings?', a: <p>Readiness tracking can still be valuable on its own. We treat that as a separate proposition and measure it separately.</p> },
  { q: 'Can we stop a pilot?', a: <p>Yes. Every stage has exit evidence and a fallback. Supervised operation includes a pause rule: new offers stop on any unsafe move or unresolved systemic discrepancy.</p> },
];

export default function Pilot() {
  return (
    <Page current="/pilot/">
      <PageHero
        eyebrow="Pilot programme"
        title={<>Prove it on your list <span className="dim">before it touches a patient.</span></>}
        lede="A CaseBaton pilot moves through stages, each with its own exit evidence. Nothing changes the live list until your team has rehearsed with fictional cases and shadowed the real list."
        art="dawn"
      >
        <Button href="/contact/?topic=pilot" arrow>Start with a qualification call</Button>
      </PageHero>

      <section className="section-tight" aria-labelledby="stages-title">
        <div className="wrap">
          <Head id="stages-title" title={<>Six stages. <span className="dim">Each one earns the next.</span></>} />
          <ol className="stages">
            {stages.map((s, i) => (
              <li className="stage" key={s.n} data-reveal style={delay((i % 2) * 60)}>
                <div className="stage-n"><span className="num">{s.n}</span></div>
                <div className="stage-body">
                  <h3 className="h3">{s.title}</h3>
                  <p className="body small">{s.body}</p>
                  <p className="stage-exit small"><span>Exit evidence</span>{s.exit}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="decisions-title">
        <div className="wrap">
          <Head id="decisions-title" align="split" title={<>Four decisions only <span className="dim">your facility can make.</span></>} lede="We check each one with a concrete rehearsal, not a checkbox." />
          <div className="table table-3" role="table" aria-label="Facility decisions" data-reveal>
            <div className="table-row table-head" role="row">
              <span role="columnheader">Decision</span><span role="columnheader">Who decides</span><span role="columnheader">How we prove it</span>
            </div>
            {decisions.map((d) => (
              <div className="table-row" role="row" key={d.decision}>
                <span role="cell" className="table-key">{d.decision}</span>
                <span role="cell" className="muted">{d.who}</span>
                <span role="cell">{d.test}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="measures-title">
        <div className="wrap">
          <Head id="measures-title" title={<>Evidence your clinical and <span className="dim">finance leads will accept.</span></>} lede="Vacated slots are followed across the next full booking cycle, with a proposed six-week minimum." />
          <div className="controls">
            {measures.map((m, i) => (
              <article className="control" key={m.title} data-reveal style={delay((i % 3) * 70)}>
                <span className="role-icon"><Icon name={m.icon} size={16} /></span>
                <h3 className="role-title">{m.title}</h3>
                <p className="body small">{m.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="engage-title">
        <div className="wrap">
          <Head id="engage-title" title={<>Two ways <span className="dim">to work together.</span></>} />
          <div className="plans plans-2">
            <article className="plan plan-feature" data-reveal>
              <Pill>Pilot</Pill>
              <h3 className="plan-title">One facility, one team</h3>
              <p className="body small">Stages 0 to 3 at one facility with one clinical team, from qualification to supervised operation.</p>
              <Checks items={['Baseline reconstructed from your records', 'Rehearsal with coordinators and patients', 'Read-only shadow of the real list', 'Supervised operation with a duty owner', 'Pilot report on patients, throughput and cost']} />
              <Button href="/contact/?topic=pilot" variant="light" arrow className="plan-cta">Start with a qualification call</Button>
            </article>
            <article className="plan" data-reveal style={delay(90)}>
              <Pill tone="plain">Agreed from pilot results</Pill>
              <h3 className="plan-title">Extension</h3>
              <p className="body small">Extend to comparable lists at the same facility, with a comparison group and mature economics.</p>
              <Checks items={['More lists under the same protocol', 'Explicit comparison group', 'Optional adapter after drills pass', 'Further facilities, one at a time']} />
              <Button href="/contact/" variant="glass" className="plan-cta">Talk to us</Button>
            </article>
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="pilot-faq-title">
        <div className="wrap faq-layout">
          <div className="faq-intro" data-reveal>
            <h2 id="pilot-faq-title" className="h2">Pilot <span className="dim">questions.</span></h2>
            <p className="body small">If your theatre lists have recurring short cases and funded, assessed patients waiting, we’d like to talk.</p>
            <div className="faq-more"><Button href="/handbook.html" variant="glass" size="sm">Read the evaluation chapter</Button></div>
          </div>
          <div data-reveal style={delay(100)}><Faq items={faqs} /></div>
        </div>
      </section>
    </Page>
  );
}
