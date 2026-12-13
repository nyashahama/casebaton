import type { ReactNode } from 'react';
import { contactEmail, formEndpoint } from '../contact';
import { Page } from '../components/Layout';

function LegalPage({ title, updated, children, current }: { title: string; updated: string; children: ReactNode; current: string }) {
  return (
    <Page current={current} final={false}>
      <article className="legal wrap-narrow">
        <header className="legal-head">
          <p className="eyebrow">Legal · Draft</p>
          <h1 className="h1">{title}</h1>
          <p className="small muted">Last updated {updated}</p>
        </header>
        <p className="notice small">This is a working draft. It will be reviewed by counsel before CaseBaton processes any live personal information.</p>
        <div className="prose">{children}</div>
      </article>
    </Page>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy notice" updated="13 December 2026" current="/legal/privacy/">
      <h2>This website</h2>
      <p>The CaseBaton website sets no advertising or analytics cookies and loads no third-party trackers. Fonts and images are served from the same origin as the pages.</p>
      <p>If you request a walkthrough, we use your name, work email, facility, role and message only to reply to that request and arrange the session. Please leave patient information out of the form.</p>
      <p>{formEndpoint ? 'The form sends your details to the configured enquiry service.' : 'The form prepares a draft in your email app. You choose whether to send it.'} For questions about your details, write to <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>
      <h2>CaseBaton the product</h2>
      <p>When a facility uses CaseBaton, the facility is the responsible party under the <a href="https://www.gov.za/documents/protection-personal-information-act">Protection of Personal Information Act (POPIA)</a>. CaseBaton acts as its operator, processing personal information only on the facility’s documented instructions and under a written agreement.</p>
      <ul>
        <li>Health information is special personal information. Access is scoped by facility, role and assignment.</li>
        <li>Retention, access requests, corrections and objections follow the facility’s instructions.</li>
        <li>CaseBaton notifies the facility immediately on reasonable grounds of a security compromise (section 21). The facility assesses further notification (section 22).</li>
      </ul>
      <p>Patients should direct requests about their information to the facility that holds their booking. Read more on the <a href="/security/">security and privacy page</a>.</p>
      <h2>Your rights</h2>
      <p>You may ask what personal information we hold about you from this website, ask us to correct or delete it, or object to its use. You may also lodge a complaint with the Information Regulator of South Africa.</p>
    </LegalPage>
  );
}

export function Terms() {
  return (
    <LegalPage title="Website terms" updated="13 December 2026" current="/legal/terms/">
      <h2>About this site</h2>
      <p>This site describes CaseBaton, coordination software for elective theatre lists. Screens and demonstrations use fictional cases. The figures illustrate examples or proposed targets. They do not describe results at a hospital.</p>
      <h2>No clinical advice</h2>
      <p>Nothing on this site is clinical, legal or financial advice. Clinicians make and record their own clinical decisions.</p>
      <h2>Use of content</h2>
      <p>You may share links to this site and quote it with attribution. The theatre illustration was generated with AI for CaseBaton. Inter and Newsreader are used under the SIL Open Font License.</p>
      <h2>Changes</h2>
      <p>We may update these terms as the service changes. The date above shows the latest revision.</p>
    </LegalPage>
  );
}
