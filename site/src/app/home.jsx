import MEDIA from './media.js';
import { Teams } from './team.jsx';
import { h, Fragment } from 'preact';
import { useState } from 'preact/hooks';
import { screenDemo, I, Button, Link } from './ui.jsx';
import { Desk } from './desk.jsx';
import { Questions } from './shell.jsx';
import { ViewShot } from './captures.jsx';

const questions = [
  [
    'Which theatre lists can we start with?',
    'The first workflow covers adult elective cataract surgery at one South African private facility. A rehearsal only needs one theatre team and its referring practices.',
  ],
  [
    'Does this replace the booking system?',
    'Your hospital keeps the official list. The booker makes the change there and records the evidence in CaseBaton. An approved list import can support a pilot before any direct integration.',
  ],
  [
    'Who decides which patient to call?',
    'The team reviews clinical priority and waiting-list order, then checks who opted in and whose funding, clinical reviews, transport and lens fit the earlier date. Staff make the offer.',
  ],
  [
    'What happens if the patient says no?',
    'The original booking stays in place. The clerk records the answer and can review the next eligible case. The person who cancelled still needs a follow-up.',
  ],
  [
    'Can we use it with our own records?',
    'Start with the fictional demo. Real records need a separate staff environment, facility authorisation, appropriate agreements and a tested recovery plan.',
  ],
];

export function Home({ watch }) {
  const [shown, preview] = useState(false);
  return (
    <>
      <section class="hero">
        <Desk>
          <div class="headline">
            <h1>
              A theatre slot opens. <em>Who gets the call?</em>
            </h1>
            <p>
              CaseBaton helps cataract teams offer an earlier date, check the hospital booking and follow up
              with both patients.
            </p>
            <div class="cta-pair">
              <Link href={screenDemo('opening')} cls="go primary">
                Open the demo
              </Link>
              <Button icon="CirclePlay" lead onClick={watch}>
                Watch the tour
              </Button>
            </div>
          </div>
        </Desk>
      </section>
      <Teams />
      <section class="wrap overview-band">
        <div class="overview-copy">
          <span class="kicker">
            <I name="PanelTop" size={18} />
            The workspace
          </span>
          <h2>See what the clerk sees.</h2>
          <p>
            It’s Friday at 14:08. Thandi can call K.M. to confirm Monday’s booking. A second case is on hold
            until the hospital checks both dates.
          </p>
          <Link href="/product/?view=today" cls="link">
            Explore the workspace
          </Link>
        </div>
        <div class="today-paper">
          <div class="shell">
            <button
              type="button"
              class="workspace-preview"
              aria-haspopup="dialog"
              aria-label="Enlarge the clerk workspace"
              onClick={() => preview(true)}
            >
              <picture>
                <source media="(max-width: 600px)" srcset={MEDIA['today-mobile']} width="390" height="738" />
                <img
                  src={MEDIA.today}
                  alt="Theatre clerk workspace showing a callback due at 14:30 and a second case on hold."
                  width="1440"
                  height="900"
                />
              </picture>
              <span>
                <I name="Maximize2" size={18} />
              </span>
            </button>
          </div>
        </div>
      </section>
      <Questions
        title="Before your first list"
        sub="Start with a rehearsal. Work out how CaseBaton fits your hospital’s booking process."
        href="/pilot/"
        action="See how a pilot works"
        items={questions}
      />
      {shown && <ViewShot name="today" close={() => preview(false)} />}
    </>
  );
}
