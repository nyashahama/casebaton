import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { Page } from '../components/Layout';
import { Button, delay } from '../components/ui';

import { contactEmail, formEndpoint as endpoint } from '../contact';

const roles = ['Theatre manager', 'Theatre coordinator', 'Hospital booker', 'Practice or funding', 'Clinician', 'Information officer', 'Hospital leadership', 'Other'];
const topics = [
  { id: 'walkthrough', label: 'A walkthrough on a fictional list' },
  { id: 'pilot', label: 'A pilot at our facility' },
  { id: 'security', label: 'A security and privacy review' },
] as const;

type TopicId = (typeof topics)[number]['id'];
type Errors = Partial<Record<'name' | 'email' | 'facility' | 'role' | 'consent', string>>;

const steps: { icon: IconName; title: string; body: string }[] = [
  { icon: 'mail', title: 'Choose a focus', body: 'Ask about a cancellation, a facility pilot or a security review.' },
  { icon: 'calendar', title: 'A 45-minute session', body: 'Follow a fictional case from a released slot to a settled payment.' },
  { icon: 'shield', title: 'No patient data', body: 'Please don’t include any patient details in this form.' },
];

export default function Contact() {
  const [topic, setTopic] = useState<TopicId>('walkthrough');
  const [role, setRole] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'draft' | 'failed'>('idle');
  const [ready, setReady] = useState(false);
  const done = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setReady(true);
    const requested = new URLSearchParams(window.location.search).get('topic');
    if (topics.some((t) => t.id === requested)) setTopic(requested as TopicId);
  }, []);

  useEffect(() => {
    if (status === 'sent' || status === 'draft') done.current?.focus();
  }, [status]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const next: Errors = {};
    const name = String(data.get('name') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    const facility = String(data.get('facility') ?? '').trim();
    if (!name) next.name = 'Enter your name.';
    if (!email) next.email = 'Enter your work email.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = 'Enter an email address like name@hospital.co.za.';
    if (!facility) next.facility = 'Enter your hospital, facility or practice.';
    if (!role) next.role = 'Choose the role closest to yours.';
    if (!data.get('consent')) next.consent = 'Confirm you’ve read the privacy notice.';
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      form.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    const message = String(data.get('message') ?? '');
    if (!endpoint) {
      const topicLabel = topics.find((t) => t.id === topic)?.label ?? topic;
      const body = [`Request: ${topicLabel}`, `Name: ${name}`, `Role: ${role}`, `Facility: ${facility}`, `Email: ${email}`, '', message].join('\n');
      const url = `mailto:${contactEmail}?subject=${encodeURIComponent(`CaseBaton — ${topicLabel} — ${facility}`)}&body=${encodeURIComponent(body)}`;
      setDraft(url);
      setStatus('draft');
      window.location.href = url;
      return;
    }
    setStatus('sending');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, role, name, email, facility, message }),
      });
      setStatus(response.ok ? 'sent' : 'failed');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <Page current="/contact/" final={false}>
      <section className="contact">
        <div className="wrap contact-grid">
          <div className="contact-intro">
            <p className="eyebrow rise">Contact</p>
            <h1 className="h1 rise" style={delay(60)}>Book a <span className="dim">walkthrough.</span></h1>
            <p className="lead rise" style={delay(120)}>Tell us how your team handles an opening at short notice. We’ll use that scenario in the application.</p>
            <ul className="contact-steps rise" style={delay(180)}>
              {steps.map((s) => (
                <li key={s.title}>
                  <span className="role-icon"><Icon name={s.icon} size={16} /></span>
                  <span><strong>{s.title}</strong><small>{s.body}</small></span>
                </li>
              ))}
            </ul>
            <p className="small muted contact-email rise" style={delay(220)}>Email us directly at <a className="link" href={`mailto:${contactEmail}`}>{contactEmail}</a></p>
          </div>

          <div className="contact-card" data-reveal style={delay(120)}>
            {status === 'sent' || status === 'draft' ? (
              <div ref={done} className="contact-done" role="status" tabIndex={-1}>
                <span className="contact-done-icon"><Icon name="check" size={20} /></span>
                <h2 className="h3">{status === 'sent' ? 'Request sent' : 'Send your email to finish'}</h2>
                <p className="body small">
                  {status === 'sent'
                    ? 'We’ll reply to your work email to arrange a time.'
                    : <>Check the details in your email app, then press Send. If the draft didn’t open, <a className="link" href={draft}>open it again</a> or write to {contactEmail}.</>}
                </p>
                <Button href="/" variant="glass" size="sm">Back to home</Button>
              </div>
            ) : (
              <form className="form" method="post" onSubmit={submit} noValidate>
                <fieldset className="field">
                  <legend>What would you like?</legend>
                  <div className="choices choices-col">
                    {topics.map((t) => (
                      <label key={t.id} className="choice">
                        <input type="radio" name="topic" value={t.id} checked={topic === t.id} onChange={() => setTopic(t.id)} />
                        <span>{t.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div className="field-row">
                  <Field name="name" label="Name" autoComplete="name" error={errors.name} />
                  <Field name="email" label="Work email" type="email" autoComplete="email" error={errors.email} />
                </div>
                <Field name="facility" label="Hospital, facility or practice" autoComplete="organization" error={errors.facility} />

                <fieldset className="field" aria-describedby={errors.role ? 'role-error' : undefined}>
                  <legend>Your role</legend>
                  <div className="choices">
                    {roles.map((r, i) => (
                      <label key={r} className="choice choice-chip">
                        <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} data-field={i === 0 ? 'role' : undefined} />
                        <span>{r}</span>
                      </label>
                    ))}
                  </div>
                  {errors.role && <p id="role-error" className="field-error">{errors.role}</p>}
                </fieldset>

                <div className="field">
                  <label htmlFor="message">Anything we should know? <span className="muted">Optional</span></label>
                  <textarea id="message" name="message" rows={3} maxLength={500} placeholder="How your theatre lists and short-notice changes work today. No patient details, please." />
                </div>

                <div className="field">
                  <label className="consent">
                    <input type="checkbox" name="consent" data-field="consent" aria-invalid={!!errors.consent} aria-describedby={errors.consent ? 'consent-error' : undefined} />
                    <span>I’ve read the <a className="link" href="/legal/privacy/">privacy notice</a>. CaseBaton may use these details to reply to this request.</span>
                  </label>
                  {errors.consent && <p id="consent-error" className="field-error">{errors.consent}</p>}
                </div>

                <button className="btn btn-light btn-lg form-submit" type="submit" disabled={!ready || status === 'sending'}>
                  <span>{status === 'sending' ? 'Sending…' : endpoint ? 'Send request' : 'Continue to email'}</span>
                </button>
                {status === 'failed' && <p className="field-error" role="alert">We couldn’t send your request. Try again or write to <a className="link" href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>}
                {!endpoint && <p className="small muted">Your email app will open a draft for you to check and send.</p>}
              </form>
            )}
          </div>
        </div>
      </section>
    </Page>
  );
}

function Field({ name, label, type = 'text', autoComplete, error }: { name: string; label: string; type?: string; autoComplete?: string; error?: string }) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input
        id={name} name={name} type={type} autoComplete={autoComplete} data-field={name}
        aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined}
      />
      {error && <p id={`${name}-error`} className="field-error">{error}</p>}
    </div>
  );
}
