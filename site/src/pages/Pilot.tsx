import { Icon, type IconName } from '../components/Icon';
import { FinalCta, Page } from '../components/Layout';
import { WorkspaceImage } from '../components/Workspace';
import { Feature, PageHero } from '../components/PageHero';
import { Button, Checks, delay, Faq, Head, Pill, type FaqItem } from '../components/ui';

const stages = [
  { n: '0', title: 'Qualify', body: 'Meet the people who own the list, confirm funding and record operations. Find out when they usually hear about a cancellation.', exit: 'Agree how to match bookings to the register, what to measure and which privacy controls the facility needs.' },
  { n: '1', title: 'Rehearse', body: 'Try a complete case, a declined offer, duplicate identities, conflicting dates and a missing hospital reply on fictional records.', exit: 'Check that people with low vision, language barriers or shared phones can understand the offer and arrange a callback.' },
  { n: '2', title: 'Shadow', body: 'Import real authorised lists read-only and track readiness beside normal hospital practice.', exit: 'Match bookings and register entries to hospital records. Resolve differences without changing the live list.' },
  { n: '3', title: 'Supervised operation', body: 'One clinical team handles offers and callbacks with a named duty lead and an agreed recovery plan.', exit: 'Check booking changes, calls and follow-up for both patients. Pause new offers if a move is unsafe.' },
  { n: '4', title: 'Extend', body: 'Include similar lists and agree which lists to use for comparison.', exit: 'Compare waiting times, completed operations, staffing hours and settled payments. Identify any extra resources used.' },
  { n: '5', title: 'Integrate, if proven', body: 'Decide whether a direct connection to a hospital system would help this facility. This step is optional.', exit: 'Test conflicting dates, lost replies and recovery in a separate environment. Supervise the first live changes.' },
];

const decisions = [
  { decision: 'List source and booking identity', who: 'Hospital list owner and integration lead', test: 'Trace two revisions of one session, a replacement booking ID and a missing row on an authorised sample.' },
  { decision: 'Funding policy and staff grants', who: 'Funding lead, practice sponsor and identity administrator', test: 'Test hospital sign-in and multi-factor authentication. Remove a liaison’s access and check that the case disappears.' },
  { decision: 'Hosting, keys and retention', who: 'Platform operator and the site’s information officer', test: 'Record provider, region and key owners. Restore a backup in isolation with holds and erasures applied.' },
  { decision: 'Recovery before patient contact', who: 'Platform operator, theatre lead and information officer', test: 'Rehearse a missing booking handoff and a patient call, and measure time to safe service.' },
];

const measures: { icon: IconName; title: string; body: string }[] = [
  { icon: 'chart', title: 'Operations per staffed session', body: 'Count each verified procedure once. Include staffed sessions with no completed operations.' },
  { icon: 'clock', title: 'Patient waiting and disruption', body: 'Days to operation, earlier or later than the original date, repeat cancellations and time to communicate.' },
  { icon: 'calendar', title: 'Recovered openings', body: 'Count openings, offers, acceptances, confirmed moves and completed operations separately.' },
  { icon: 'users', title: 'Staff burden', body: 'Coordinator minutes, extra calls, overtime, overruns, failed contact, priority bypasses and delays for displaced cases.' },
  { icon: 'layers', title: 'Financial contribution', body: 'Reconciled collections less consumables, lens, overtime and coordination costs over comparable periods.' },
  { icon: 'shield', title: 'Data quality', body: 'Matched register outcomes, staffed-time evidence, unresolved move chains and late source revisions.' },
];

const faqs: FaqItem[] = [
  { q: 'What does a pilot cost?', a: <p>Pilots are scoped per facility. The cost depends on the stages you choose, the sources we connect and the support your team needs. We agree it in writing after the qualification call.</p> },
  { q: 'How much staff time does it take?', a: <p>Qualification needs the list owner, an integration lead and a clinical sponsor for a few sessions. Rehearsal needs coordinators and clinicians to walk fictional cases. We record baseline staff effort so the pilot can show whether coordination time went up or down.</p> },
  { q: 'Do we need to integrate with our booking system?', a: <p>No. Your booker makes each change using their own hospital account. You can consider a direct connection later, after testing conflicts and recovery.</p> },
  { q: 'What if our site has very few openings?', a: <p>Readiness tracking can still be valuable on its own. We can measure how many cases have outstanding checks before each session.</p> },
  { q: 'Can we stop a pilot?', a: <p>Yes. The team agrees when to pause and how to return to the usual hospital process. New offers stop if a move is unsafe or if a recurring discrepancy remains unresolved.</p> },
];

export default function Pilot() {
  return (
    <Page current="/pilot/" final={false}>
      <PageHero
        eyebrow="Pilot programme"
        title={<>Start with one team <span className="dim">and a fictional list.</span></>}
        lede="Rehearse a cancellation in CaseBaton. Check how your staff would handle an earlier offer, a missing hospital reply and the next shift’s calls. No patient data is needed for the rehearsal."

      >
        <Button href="/contact/?topic=pilot" arrow>Discuss a pilot</Button>
      </PageHero>

      <section className="wrap-wide evidence-row">
        <Feature flip eyebrow="Example report · fictional figures" title={<>Did more patients <span className="dim">have surgery?</span></>}
          body={<p>A patient can have surgery sooner even if the original place stays empty. Compare completed procedures per staffed session with the minutes used again. Track each patient’s waiting time separately.</p>}
          visual={<WorkspaceImage id="report" alt="Theatre manager report comparing five fictional weeks of completions and released time." />} />
      </section>

      <section className="section-tight" aria-labelledby="stages-title">
        <div className="wrap">
          <Head id="stages-title" title={<>From rehearsal <span className="dim">to supervised use.</span></>} />
          <ol className="stages">
            {stages.map((s, i) => (
              <li className="stage" key={s.n} data-reveal style={delay((i % 2) * 60)}>
                <div className="stage-n"><span className="num">{s.n}</span></div>
                <div className="stage-body">
                  <h3 className="h3">{s.title}</h3>
                  <p className="body small">{s.body}</p>
                  <p className="stage-exit small"><span>Before moving on</span>{s.exit}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="decisions-title">
        <div className="wrap">
          <Head id="decisions-title" align="split" title={<>What your facility <span className="dim">decides.</span></>} lede="Agree who owns each decision and how the team will test it before live use." />
          <div className="table table-3" role="table" aria-label="Facility decisions" data-reveal>
            <div className="table-row table-head" role="row">
              <span role="columnheader">Decision</span><span role="columnheader">Who decides</span><span role="columnheader">How we check</span>
            </div>
            {decisions.map((d) => (
              <div className="table-row" role="row" key={d.decision}>
                <span role="cell" className="table-key">{d.decision}</span>
                <span data-label="Who decides" role="cell" className="muted">{d.who}</span>
                <span data-label="How we check" role="cell">{d.test}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="measures-title">
        <div className="wrap">
          <Head id="measures-title" title={<>What the pilot <span className="dim">measures.</span></>} lede="Vacated slots are followed across the next full booking cycle, with a proposed six-week minimum." />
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
              <p className="body small">Work with one clinical team from the first review to supervised use.</p>
              <Checks items={['Baseline reconstructed from your records', 'Rehearsal with coordinators and patients', 'Read-only shadow of the real list', 'Supervised operation with a duty owner', 'Pilot report on patients, throughput and cost']} />
              <Button href="/contact/?topic=pilot" variant="light" arrow className="plan-cta">Discuss a pilot</Button>
            </article>
            <article className="plan" data-reveal style={delay(90)}>
              <Pill tone="plain">Agreed from pilot results</Pill>
              <h3 className="plan-title">Extension</h3>
              <p className="body small">Extend to comparable lists at the same facility, with a comparison group and time for payments to settle.</p>
              <Checks items={['More lists under the same protocol', 'Explicit comparison group', 'Optional integration after recovery tests', 'Further facilities, one at a time']} />
              <Button href="/contact/?topic=pilot" variant="glass" className="plan-cta">Talk to us</Button>
            </article>
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="pilot-faq-title">
        <div className="wrap faq-layout">
          <div className="faq-intro" data-reveal>
            <h2 id="pilot-faq-title" className="h2">Pilot <span className="dim">questions.</span></h2>
            <p className="body small">If your theatre lists have recurring short cases and funded, assessed patients waiting, we’d like to talk.</p>
            <div className="faq-more"><Button href="/handbook.html#04-feasibility" variant="glass" size="sm">Read the evaluation chapter</Button></div>
          </div>
          <div data-reveal style={delay(100)}><Faq items={faqs} /></div>
        </div>
      </section>
      <FinalCta topic="pilot" title={<>Choose a list <span className="dim">to rehearse.</span></>} body="Tell us how your facility handles cancellations. We’ll work through the same steps with fictional cases." />
    </Page>
  );
}
