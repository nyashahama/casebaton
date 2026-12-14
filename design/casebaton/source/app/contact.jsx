import { setView } from './preview-link.mjs';
import { h } from 'preact';
import { useState, useRef } from 'preact/hooks';
import { I, Link, Button, Stack, contact, useMotion } from './ui.jsx';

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
 <style>body{font:16px/1.5 Inter,Arial,sans-serif;margin:clamp(20px,6vw,65px) auto;padding:0 22px;max-width:680px;color:#132139}header,section{border-bottom:1px solid #d9e1ef;padding:15px 0}header{display:flex;justify-content:space-between;font-weight:bold}h1,h2,h3{letter-spacing:-.035em;line-height:1.14;margin:0 0 10px}h1{font-size:clamp(29px,7vw,42px);margin-top:30px}h2{font-size:20px}h3{margin-top:25px}p{margin:5px 0 10px;color:#435572}b,a{color:#1354df}aside{margin-top:27px;font-size:14px}section{display:grid;grid-template-columns:75px 1fr;break-inside:avoid}@media print{body{margin:0;padding:0;font-size:11pt}a{color:inherit}aside{font-size:10pt}}@page{size:A4;margin:19mm}</style></head>
 <body><header><b>CaseBaton</b><span>${plan.label} · 45 minutes</span></header>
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
export function Contact({ initial }) {
  const [topic, set] = useState(Object.hasOwn(plans, initial) ? initial : 'walkthrough'),
    plan = plans[topic],
    body = useRef(null);
  useMotion(body, topic, 'li');
  const choose = (t) => {
    setView('#/contact/?topic=' + t);
    set(t);
  };
  return (
    <section class="split-hero booking">
      <div class="wrap split-inner">
        <div class="split-copy">
          <span class="kicker">
            <I name="Video" size={19} />
            45-minute session
          </span>
          <h1>Book a walkthrough.</h1>
          <p>Choose what your team wants to see. We’ll work through the same fictional list together.</p>
          <div class="plan-pick" role="group" aria-label="Walkthrough topic">
            {Object.entries(plans).map(([id, x]) => (
              <button aria-pressed={topic === id} onClick={() => choose(id)} type="button" key={id}>
                <I name={x.icon} size={18} />
                {x.label}
              </button>
            ))}
          </div>
        </div>
        <div class="agenda-unit">
          <div class="shell">
            <div class="agenda" data-plan={topic}>
              <div class="agenda-heading">
                <I name="CalendarRange" size={24} />
                <h2>Your walkthrough</h2>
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
                <Link href={contact(topic)} cls="go blue">
                  Open enquiry form
                </Link>
                <Button cls="link download" icon="Download" lead onClick={() => download(topic)}>
                  Download agenda
                </Button>
              </div>
            </div>
          </div>
          <p class="widget-note">
            <I name="LockKeyhole" size={15} />
            The form opens on casebaton.com. Please leave patient details out of your enquiry.
          </p>
        </div>
      </div>
    </section>
  );
}
