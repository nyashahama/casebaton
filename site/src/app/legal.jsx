import { h, Fragment } from 'preact';
import { I } from './ui.jsx';

// The approved legal text, set in the field-note layout.
export function Legal({ kind }) {
  const privacy = kind === 'privacy';
  return (
    <article class="notice feature-wash">
      <div class="note-body">
        <span class="kicker">
          <I name={privacy ? 'ShieldCheck' : 'FileText'} />
          Legal · Last updated 14 December 2026
        </span>
        <h1>{privacy ? 'Privacy notice' : 'Website terms'}</h1>
        {privacy ? (
          <>
            <h2>This website</h2>
            <p>
              The CaseBaton website sets no advertising or analytics cookies and loads no third-party trackers.
              Fonts, images and the film are served from the same origin as the pages. The calendar, team
              examples and calculator run in your browser and send nothing anywhere.
            </p>
            <p>
              If you request a walkthrough, we use your name, work email, facility, role and message only to
              reply to that request and arrange the session. Fly.io hosts the form. Resend delivers your request
              to our Gmail inbox. We don’t sell these details. Please don’t include patient information in the
              form.
            </p>
            <h2>CaseBaton the product</h2>
            <p>
              When a facility uses CaseBaton, the facility is the responsible party under the Protection of
              Personal Information Act (POPIA). CaseBaton acts as its operator, processing personal
              information only on the facility’s documented instructions and under a written agreement.
            </p>
            <ul>
              <li>Health information is special personal information. Access is scoped by facility, role and assignment.</li>
              <li>Retention, access requests, corrections and objections follow the facility’s instructions.</li>
              <li>
                CaseBaton notifies the facility immediately on reasonable grounds of a security compromise
                (section 21). The facility assesses further notification (section 22).
              </li>
            </ul>
            <p>
              Patients should direct requests about their information to the facility that holds their booking.
              Read more on the <a href="/security/">security and privacy page</a>.
            </p>
            <h2>Your rights</h2>
            <p>
              You may ask what personal information we hold about you from this website, ask us to correct or
              delete it, or object to its use. You may also lodge a complaint with the Information Regulator of
              South Africa.
            </p>
          </>
        ) : (
          <>
            <h2>About this site</h2>
            <p>
              This site describes CaseBaton, coordination software for elective theatre lists. The calendar,
              team examples and product screens use fictional records. Choosing an answer here leaves hospital
              bookings, work queues and patient contact unchanged. Performance figures are targets agreed with
              each site, not measured results, and the capacity calculator uses the assumptions you enter.
            </p>
            <h2>No clinical advice</h2>
            <p>
              Nothing on this site is clinical, legal or financial advice. CaseBaton doesn’t make clinical
              decisions; clinicians attest their own decisions in the clinical record.
            </p>
            <h2>Use of content</h2>
            <p>
              You may share links to this site and quote it with attribution. The illustrations and staff
              portraits are generated artwork of fictional people and places. Workspace images show the public
              demo with fictional records. Inter and Newsreader are used under the SIL Open Font License.
            </p>
            <p>
              <a href="/notices.txt">Open-source notices</a> list the software this site ships and its licences.
            </p>
            <h2>Changes</h2>
            <p>We may update these terms as CaseBaton moves from design to pilot. The date above shows the latest revision.</p>
          </>
        )}
      </div>
    </article>
  );
}
