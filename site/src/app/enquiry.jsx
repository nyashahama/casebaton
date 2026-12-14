// The walkthrough request form. It posts JSON to VITE_FORM_ENDPOINT, or
// opens a pre-filled email to VITE_CONTACT_EMAIL when no endpoint is set
// (see src/contact.ts). Nothing is sent until the visitor submits.
import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { contactEmail, formEndpoint } from '../contact.ts';
import { I } from './ui.jsx';

export const topics = {
  walkthrough: 'A walkthrough on a fictional list',
  pilot: 'A pilot at our facility',
  security: 'A security and privacy review',
};
const roles = [
  'Theatre manager',
  'Theatre coordinator',
  'Hospital booker',
  'Practice or funding',
  'Clinician',
  'Information officer',
  'Hospital leadership',
  'Other',
];

function check(data, role) {
  const errors = {};
  const email = data.email;
  if (!data.name) errors.name = 'Enter your name.';
  if (!email) errors.email = 'Enter your work email.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    errors.email = 'Enter an email address like name@hospital.co.za.';
  if (!data.facility) errors.facility = 'Enter your hospital, facility or practice.';
  if (!role) errors.role = 'Choose the role closest to yours.';
  if (!data.consent) errors.consent = 'Confirm you’ve read the privacy notice.';
  return errors;
}

function Field({ name, label, type = 'text', autoComplete, error }) {
  return (
    <div class="field">
      <label for={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        data-field={name}
        aria-invalid={error ? 'true' : null}
        aria-describedby={error ? name + '-error' : null}
      />
      {error && (
        <p id={name + '-error'} class="field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function Enquiry({ topic, choose }) {
  const [role, setRole] = useState(''),
    [errors, setErrors] = useState({}),
    [status, setStatus] = useState('idle'),
    // The form arrives in the prerendered HTML. Until this script runs it
    // stays disabled, so a browser without JavaScript can never submit it
    // natively (which would put the details in the address).
    [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget,
      raw = new FormData(form);
    const value = (k) => String(raw.get(k) ?? '').trim();
    const data = {
      name: value('name'),
      email: value('email'),
      facility: value('facility'),
      message: value('message'),
      consent: raw.get('consent'),
    };
    const next = check(data, role);
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      form.querySelector(`[data-field="${first}"]`)?.focus();
      return;
    }
    const request = { topic, role, name: data.name, email: data.email, facility: data.facility, message: data.message };
    if (!formEndpoint) {
      if (!contactEmail) return setStatus('unavailable');
      const body = [
        'Request: ' + topics[topic],
        'Name: ' + data.name,
        'Role: ' + role,
        'Facility: ' + data.facility,
        'Email: ' + data.email,
        '',
        data.message,
      ].join('\n');
      location.href = `mailto:${contactEmail}?subject=${encodeURIComponent('Walkthrough request: ' + data.facility)}&body=${encodeURIComponent(body)}`;
      return setStatus('mailed');
    }
    setStatus('sending');
    try {
      const response = await fetch(formEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      setStatus(response.ok ? 'sent' : 'failed');
    } catch {
      setStatus('failed');
    }
  }

  const mail = contactEmail && <a href={'mailto:' + contactEmail}>{contactEmail}</a>;
  return (
    <section class="enquiry" id="enquiry" tabIndex="-1">
      <div class="wrap enquiry-inner">
        <div class="enquiry-copy">
          <h2>
            Request a <em>walkthrough.</em>
          </h2>
          <ul>
            <li>
              <I name="CircleCheck" size={18} />
              <span>
                <b>A reply within two working days</b>From a named person, not a sequence.
              </span>
            </li>
            <li>
              <I name="CalendarClock" size={18} />
              <span>
                <b>A 45-minute session</b>We work through a fictional list with your team.
              </span>
            </li>
            <li>
              <I name="LockKeyhole" size={18} />
              <span>
                <b>No patient details</b>Please leave them out of this form.
              </span>
            </li>
          </ul>
          {mail && <p class="enquiry-mail">Prefer email? {mail}</p>}
        </div>
        <div class="shell">
          <div class="enquiry-card">
            {status === 'sent' || status === 'mailed' ? (
              <div class="enquiry-done" role="status">
                <span>
                  <I name="Check" size={22} />
                </span>
                <h3>Thanks. We’ll be in touch.</h3>
                <p>
                  {status === 'sent' ? (
                    'Your request has been sent. Expect a reply from a named person within two working days.'
                  ) : (
                    <>
                      Your email app should open with the request filled in. Send it from there. If nothing
                      opened, write to {mail}.
                    </>
                  )}
                </p>
              </div>
            ) : (
              <form method="post" onSubmit={submit} noValidate>
                <fieldset class="enquiry-fields" disabled={!ready}>
                <fieldset class="field">
                  <legend>What would you like?</legend>
                  <div class="enquiry-topics">
                    {Object.entries(topics).map(([id, label]) => (
                      <label key={id}>
                        <input
                          type="radio"
                          name="topic"
                          value={id}
                          checked={topic === id}
                          onChange={() => choose(id)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div class="field-row">
                  <Field name="name" label="Name" autoComplete="name" error={errors.name} />
                  <Field name="email" label="Work email" type="email" autoComplete="email" error={errors.email} />
                </div>
                <Field
                  name="facility"
                  label="Hospital, facility or practice"
                  autoComplete="organization"
                  error={errors.facility}
                />
                <fieldset class="field" aria-describedby={errors.role ? 'role-error' : null}>
                  <legend>Your role</legend>
                  <div class="enquiry-roles">
                    {roles.map((r, i) => (
                      <label key={r}>
                        <input
                          type="radio"
                          name="role"
                          value={r}
                          checked={role === r}
                          onChange={() => setRole(r)}
                          data-field={i === 0 ? 'role' : null}
                        />
                        <span>{r}</span>
                      </label>
                    ))}
                  </div>
                  {errors.role && (
                    <p id="role-error" class="field-error">
                      {errors.role}
                    </p>
                  )}
                </fieldset>
                <div class="field">
                  <label for="message">
                    Anything we should know? <small>Optional</small>
                  </label>
                  <textarea
                    id="message"
                    name="message"
                    rows={4}
                    placeholder="How your theatre lists and short-notice changes work today. No patient details, please."
                  />
                </div>
                <div class="field">
                  <label class="consent">
                    <input
                      type="checkbox"
                      name="consent"
                      data-field="consent"
                      aria-invalid={errors.consent ? 'true' : null}
                      aria-describedby={errors.consent ? 'consent-error' : null}
                    />
                    <span>
                      I’ve read the <a href="/legal/privacy/">privacy notice</a>. CaseBaton may use these details
                      to reply to this request.
                    </span>
                  </label>
                  {errors.consent && (
                    <p id="consent-error" class="field-error">
                      {errors.consent}
                    </p>
                  )}
                </div>
                <button class="go primary" type="submit" disabled={status === 'sending'}>
                  {status === 'sending' ? 'Sending…' : 'Request a walkthrough'}
                  <I name="ArrowRight" size={18} stroke={2} />
                </button>
                {status === 'failed' && (
                  <p class="field-error" role="alert">
                    Something went wrong sending your request. Please try again{mail ? <>, or write to {mail}</> : null}.
                  </p>
                )}
                {status === 'unavailable' && (
                  <p class="field-error" role="alert">
                    This site can’t send requests yet. Nothing has left your browser.
                  </p>
                )}
                </fieldset>
                {!ready && (
                  <p class="enquiry-waiting">
                    The form needs JavaScript to send.{' '}
                    {mail ? <>If it stays unavailable, write to {mail}.</> : 'If it stays unavailable, please try again later.'}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
