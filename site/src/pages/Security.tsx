import { Icon, type IconName } from '../components/Icon';
import { FinalCta, Page } from '../components/Layout';
import { WorkspaceImage } from '../components/Workspace';
import { Feature, PageHero } from '../components/PageHero';
import { Button, delay, Faq, Head, type FaqItem } from '../components/ui';

const controls: { icon: IconName; title: string; body: string }[] = [
  { icon: 'building', title: 'Facility access', body: 'The staff service checks the signed-in identity and the facility’s current permissions on each request.' },
  { icon: 'eye', title: 'Assigned cases', body: 'Fields are restricted by role. Shared worklists mask identity where it isn’t needed, and practices see only their assigned cases.' },
  { icon: 'file', title: 'Audit history', body: 'Review who changed a booking, recorded a decision or granted access. Staff cannot edit earlier audit entries.' },
  { icon: 'users', title: 'Hospital sign-in', body: 'Configure the hospital’s identity provider and required multi-factor authentication. Staff use individual accounts.' },
  { icon: 'lock', title: 'Data protection', body: 'Before live use, verify encrypted connections, storage, backups and key ownership with the facility. The signed-in workspace keeps case data out of local storage.' },
  { icon: 'search', title: 'Restricted views', body: 'Search results are limited to visible records. A finance reviewer can reconcile ledger entries without opening a clinical case.' },
];

const access = [
  { role: 'Theatre clerk', sees: 'Facility list, contact work, readiness summary and approved offers', needs: 'Facility grant and clerk role' },
  { role: 'Theatre manager', sees: 'Release capacity, duty assignment and exceptions', needs: 'Explicit facility duty' },
  { role: 'Hospital booker', sees: 'Booking changes and verification', needs: 'Booking privilege at the facility' },
  { role: 'Practice liaison', sees: 'Assigned practice episodes and funding references', needs: 'Facility grant plus an active relationship to the case' },
  { role: 'Clinician', sees: 'Clinically assigned cases and required attestations', needs: 'Hospital-verified identity, discipline and assignment' },
  { role: 'Finance', sees: 'Episode and ledger links, restricted aggregates', needs: 'Reconciliation assignment for any drill-down' },
];

const recovery = [
  { value: '<\u00a060', unit: 's', label: 'To a named owner', note: 'Submitted moves without a response enter the duty queue by the next sweep' },
  { value: '99.5', unit: '%', label: 'Availability', note: 'During agreed staffed hours. Downtime and stale-source minutes reported separately' },
  { value: '≤\u00a015', unit: 'min', label: 'Recovery point', note: 'Subject to restore rehearsal. A site may need a shorter objective' },
  { value: '≤\u00a04', unit: 'h', label: 'Recovery time', note: 'Restore into isolation, reconcile the gap, verify scopes, then re-enable writes' },
];

const faqs: FaqItem[] = [
  { q: 'Is CaseBaton certified?', a: <p>CaseBaton has no external certification. The facility’s information officer reviews the controls before live data is imported.</p> },
  { q: 'Who is the responsible party under POPIA?', a: <p>The facility. CaseBaton acts as an operator processing personal information on the facility’s behalf, under a written agreement, and follows the facility’s instructions for retention, access requests and disclosure.</p> },
  { q: 'What happens in a security compromise?', a: <p>Affected credentials and flows are disabled, minimal investigation evidence is preserved, and the facility and its information officer are notified immediately on reasonable grounds, as section 21 of POPIA requires of an operator. The facility then assesses notification to the Regulator and affected people under section 22.</p> },
  { q: 'Can vendor staff see patient records?', a: <p>Not by default. Administration alone grants no clinical record access. Any temporary support access must be approved by the site, scoped, time-limited, logged and reviewed.</p> },
  { q: 'Where is data hosted?', a: <p>The hosting provider, region, support access and key owners are agreed and recorded with each site before live readiness data is imported. Development and patient usability rehearsals use synthetic data only.</p> },
  { q: 'How long is data kept?', a: <p>Before import, each class of data, including staging files, logs, outcome links and backups, gets a justified retention period, an owner, a trigger and a disposal method agreed with the facility.</p> },
];

export default function Security() {
  return (
    <Page current="/security/" final={false}>
      <PageHero
        eyebrow="Security and privacy"
        title={<>Who can see <span className="dim">a patient’s case?</span></>}
        lede="A practice sees its own cases. Pharmacy sees case references and lens requests. Administrators can manage access without seeing clinical records."

      >
        <Button href="/contact/?topic=security" arrow>Request a security review</Button>
      </PageHero>

      <section className="wrap-wide evidence-row">
        <Feature eyebrow="Access history" title={<>Trace a change <span className="dim">back to a person.</span></>}
          body={<p>The site administrator can filter the audit log by staff member. In this fictional shift, a clerk reports a release and the hospital import publishes a new list. The log shows when each happened.</p>}
          visual={<WorkspaceImage id="audit" alt="Fictional audit log with staff names, actions and facility times." />} />
      </section>

      <section className="section-tight" aria-labelledby="controls-title">
        <div className="wrap">
          <Head id="controls-title" title={<>How staff access <span className="dim">works.</span></>} />
          <div className="controls">
            {controls.map((c, i) => (
              <article className="control" key={c.title} data-reveal style={delay((i % 3) * 70)}>
                <span className="role-icon"><Icon name={c.icon} size={16} /></span>
                <h3 className="role-title">{c.title}</h3>
                <p className="body small">{c.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="access-title">
        <div className="wrap">
          <Head id="access-title" align="split" title={<>Permissions <span className="dim">by role.</span></>} lede="Any temporary access is site-approved, scoped, time-limited and logged." />
          <div className="table" role="table" aria-label="Access by role" data-reveal>
            <div className="table-row table-head" role="row">
              <span role="columnheader">Role</span><span role="columnheader">Sees</span><span role="columnheader">Requires</span>
            </div>
            {access.map((a) => (
              <div className="table-row" role="row" key={a.role}>
                <span role="cell" className="table-key">{a.role}</span>
                <span data-label="Sees" role="cell">{a.sees}</span>
                <span data-label="Requires" role="cell" className="muted">{a.needs}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="popia-title">
        <div className="wrap">
          <Head id="popia-title" title={<>The facility decides. <span className="dim">We process on its behalf.</span></>} lede="Under the proposed POPIA agreement, the facility is the responsible party. CaseBaton acts as the operator." />
          <div className="duo">
            <article className="duo-card" data-reveal>
              <p className="eyebrow">Responsible party · section 22</p>
              <h3 className="h3">The facility</h3>
              <ul className="feature-points">
                <li>Sets purpose, retention and disclosure rules</li>
                <li>Answers access and correction requests</li>
                <li>Decides on notification to the Regulator and affected people</li>
              </ul>
            </article>
            <article className="duo-card" data-reveal style={delay(90)}>
              <p className="eyebrow">Operator · section 21</p>
              <h3 className="h3">CaseBaton</h3>
              <ul className="feature-points">
                <li>Processes only on the facility’s documented instructions</li>
                <li>Keeps security safeguards in place and tested</li>
                <li>Notifies the facility immediately on reasonable grounds of a compromise</li>
              </ul>
            </article>
          </div>
          <div className="mini-grid">
            {[
              ['Retention agreed before import', 'Every data class has a period, owner, trigger and disposal method, backups included.'],
              ['Access and correction requests', 'Agree how to verify identity, log disclosures and apply corrections.'],
              ['Objections respected after restore', 'Test that restrictions on use still apply after restoring a backup.'],
              ['Report privacy', 'Reports aggregate at facility level and suppress revealing breakdowns.'],
            ].map(([t, b], i) => (
              <div className="mini-item" key={t} data-reveal style={delay(i * 60)}>
                <strong>{t}</strong>
                <p className="small muted">{b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="recovery-title">
        <div className="wrap">
          <Head id="recovery-title" title={<>What happens <span className="dim">during an outage?</span></>} lede="The team restores into isolation and checks uncertain bookings and calls before resuming work. Each hospital must test these targets in its own environment." />
          <div className="readout" data-reveal>
            <div className="readout-head">
              <p><span className="readout-live" aria-hidden="true" />Proposed targets · subject to facility testing</p>
            </div>
            <dl className="readout-grid">
              {recovery.map((t) => (
                <div className="readout-cell" key={t.label}>
                  <dt className="readout-label">{t.label}</dt>
                  <dd className="readout-value ref">{t.value}<small>{t.unit}</small></dd>
                  <dd className="readout-note">{t.note}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="section-tight" aria-labelledby="sec-faq-title">
        <div className="wrap faq-layout">
          <div className="faq-intro" data-reveal>
            <h2 id="sec-faq-title" className="h2">For your <span className="dim">information officer.</span></h2>
            <p className="body small">Review the access rules, privacy requirements and recovery steps with your facility’s information officer.</p>
            <div className="faq-more">
              <Button href="/handbook.html#10-security" variant="glass" size="sm">Read the handbook</Button>
            </div>
          </div>
          <div data-reveal style={delay(100)}><Faq items={faqs} /></div>
        </div>
      </section>

      <FinalCta topic="security" title={<>Bring your <span className="dim">information officer.</span></>} body="Book a session to review access, retention and recovery with your IT and privacy leads." />
    </Page>
  );
}
