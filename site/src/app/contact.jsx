import MEDIA from './media.js';
import { h, Fragment } from 'preact';
import { useState, useRef } from 'preact/hooks';
import { useLayoutEffect } from 'preact/hooks';
import { I, Link, Button, Stack, Mark, contact, useMotion, setView } from './ui.jsx';
import { Enquiry } from './enquiry.jsx';

const plans = {
  walkthrough: {
    label: 'Theatre workflow',
    icon: 'CalendarClock',
    title: 'Follow an earlier offer',
    invite: 'Theatre manager, clerk and booker',
    team: ['lerato', 'thandi', 'sipho'],
    steps: [
      [
        'Check a Monday cancellation',
        'Find the task for the person who cancelled. Check the team, room and recovery.',
      ],
      [
        'Offer the date and verify both slots',
        'Check who can come earlier. Try a decline, an acceptance and a missing hospital reply.',
      ],
      [
        'Assign both calls',
        'Name the person who will confirm the move and the practice contact who will arrange a new date.',
      ],
    ],
    decision: 'Name the owner of each call and the person who verifies the official booking.',
  },
  pilot: {
    label: 'Hospital pilot',
    icon: 'Hospital',
    title: 'Plan the first rehearsal',
    invite: 'List owner, clinical sponsor and finance lead',
    team: ['lerato', 'botha', 'marike'],
    steps: [
      ['Choose one cataract list', 'Agree the facility, lead, list source and decision to make.'],
      [
        'Rehearse a change and a hold',
        'Use fictional records to review the schedule, staffing, offers and a missing reply.',
      ],
      [
        'Agree what to measure',
        'Compare staffed sessions, waiting times, completed operations and verified payments.',
      ],
    ],
    decision: 'Choose one team to rehearse, what would stop the pilot and how to decide whether to expand.',
  },
  security: {
    label: 'Access and privacy',
    icon: 'ShieldCheck',
    title: 'Review staff access',
    invite: 'Information officer, IT lead and theatre manager',
    team: ['kabelo', 'lerato'],
    steps: [
      ['Compare staff permissions', 'Review an example of a clerk, finance reviewer and site administrator.'],
      [
        'Trace a booking change',
        'Inspect the audit trail, the missing-reply hold and the checks needed before contact.',
      ],
      [
        'Review hosting and recovery',
        'Identify decision owners for storage, retention, restore tests and return to service.',
      ],
    ],
    decision: 'Identify the facility reviewers and the evidence they need before considering real records.',
  },
};
const durations = [10, 20, 15];
function download(topic) {
  const plan = plans[topic];
  const doc = `<!doctype html><html lang="en-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CaseBaton · ${plan.label}</title>
 <style>
  *{box-sizing:border-box}body{font:16px/1.5 Arial,sans-serif;margin:clamp(18px,5.5vw,47px) auto;padding:0 22px;max-width:742px;color:#09362e}
  header,section{border-bottom:1px solid #c4d5c9;padding:19px 0}header{display:flex;justify-content:space-between;gap:18px;align-items:center;font-weight:500;font-size:14px}
  header img{width:clamp(120px,31vw,155px);height:auto}header span{text-align:right}
  h1,h2,h3{letter-spacing:-.025em;line-height:1.14;margin:0 0 8px}h1{font:normal clamp(32px,6.5vw,53px)/1.05 Georgia,serif;letter-spacing:-.04em;margin-top:38px}
  h2{font-size:19px}h3{font:normal 26px/1.1 Georgia,serif;margin-top:34px}p{margin:3px 0 12px;color:#3c554d}section p{margin:0}
  a,b{color:#0b5c4a}aside{margin-top:28px;font-size:14px}section{display:grid;grid-template-columns:clamp(60px,12vw,96px) 1fr;break-inside:avoid}
  header+ h1+p{border-bottom:2px solid #09362e;padding-bottom:22px;margin:12px 0 0}
  section:last-of-type{border-bottom:1px dashed #608976}section b{font-size:14px}
  @media(max-width:420px){body{padding:0 16px;font-size:15px}header span{font-size:12px}h2{font-size:17px}}
  @media print{body{margin:0;padding:0;font-size:11pt;max-width:none}a{color:inherit}aside{font-size:10pt}h1{font-size:30pt}}
  @page{size:A4;margin:19mm}
 </style></head>
 <body><header><img width="155" height="25" alt="CaseBaton" src="${location.origin + MEDIA.ink}"><span>${plan.label} · 45 minutes</span></header>
 <h1>${plan.title}</h1><p>Invite the ${plan.invite.toLowerCase().replace('it lead', 'IT lead')}.</p>
 ${plan.steps.map(([title, sub], j) => `<section><b>${durations[j]} min</b><div><h2>${title}</h2><p>${sub}</p></div></section>`).join('')}
 <h3>At the end of the walkthrough</h3><p>${plan.decision}</p>
 <aside>Use fictional cases only. Keep patient information out of the session and any enquiry.</aside>
 <p><a href="${contact(topic)}">Request a walkthrough at CaseBaton</a></p></body></html>`;
  const url = URL.createObjectURL(new Blob([doc], { type: 'text/html;charset=utf-8' }));
  const a = document.createElement('a');
  a.download = 'CaseBaton-' + topic + '-agenda.html';
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function Contact() {
  const [topic, set] = useState('walkthrough'),
    plan = plans[topic],
    body = useRef(null);
  // The page is prerendered with the first topic. A link such as
  // /contact/?topic=pilot opens its own agenda before the first paint.
  useLayoutEffect(() => {
    const asked = new URLSearchParams(location.search).get('topic');
    if (Object.hasOwn(plans, asked)) set(asked);
  }, []);
  useMotion(body, topic, 'li');
  const choose = (t) => {
    setView('/contact/?topic=' + t);
    set(t);
  };
  return (
    <>
      <section class="split-hero booking">
        <div class="wrap split-inner">
          <div class="split-copy">
            <span class="kicker">
              <I name="Video" size={19} />
              45-minute session
            </span>
            <h1>
              Book a <em>walkthrough.</em>
            </h1>
            <p>Choose what your team wants to see. We’ll work through a fictional theatre list together.</p>
            <div class="plan-pick" role="group" aria-label="Walkthrough topic">
              {Object.entries(plans).map(([id, x]) => (
                <button aria-pressed={topic === id} onClick={() => choose(id)} type="button" key={id}>
                  <I name={x.icon} size={18} />
                  {x.label}
                  <span class="index-tab" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
          <div class="agenda-unit">
            <div class="shell">
              <div class="agenda" data-plan={topic}>
                <div class="agenda-heading">
                  <Mark size={32} />
                  <h2>{plan.label}</h2>
                  <span>45 min</span>
                </div>
                <div class="invite">
                  <Stack ids={plan.team} size={34} />
                  <p>{plan.invite}</p>
                </div>
                <ol ref={body}>
                  {plan.steps.map(([title], i) => (
                    <li key={i}>
                      <span>{durations[i]} min</span>
                      <b>{title}</b>
                    </li>
                  ))}
                </ol>
                <div class="agenda-actions">
                  <Link href="#enquiry" cls="go primary" icon="ArrowDown">
                    Request this session
                  </Link>
                  <Button cls="link download" icon="Download" lead onClick={() => download(topic)}>
                    Download agenda
                  </Button>
                </div>
              </div>
            </div>
            <p class="widget-note">
              <I name="LockKeyhole" size={15} />
              Please leave patient details out of your enquiry.
            </p>
          </div>
        </div>
      </section>
      <Enquiry topic={topic} choose={choose} />
      <section class="paper-session">
        <div class="wrap">
          <img
            width="1536"
            height="1024"
            src={MEDIA.walkthrough}
            alt="Before the list, an illustrated walkthrough booklet on a green folder."
          />
          <div>
            <h2>
              Before <em>the list.</em>
            </h2>
            <p>
              Try the exercise with your team. Start with Monday’s cancellation and decide who will call each
              patient.
            </p>
            <a href={MEDIA.handout} download="CaseBaton-Before-the-list.pdf">
              Download the handout <I name="Download" size={17} />
            </a>
            <small>4 pages &nbsp;·&nbsp; A5 PDF &nbsp;·&nbsp; Fictional cases</small>
          </div>
        </div>
      </section>
    </>
  );
}
