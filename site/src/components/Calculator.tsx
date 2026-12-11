import { useId, useState } from 'react';

// What a site's unfilled short-notice openings add up to, from the
// visitor's own figures. Nothing is claimed about CaseBaton here: the
// numbers are theirs, and they never leave the browser.

const WEEKS = 48; // list weeks in a year, stated beside the result

const whole = (n: number) => Math.round(n).toLocaleString('en-ZA');

function NumberField({ label, hint, value, onChange, prefix, placeholder }: {
  label: string; hint: string; value: string; onChange: (v: string) => void; prefix?: string; placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="calc-field">
      <label htmlFor={id}>{label}</label>
      <span className="calc-input">
        {prefix && <span className="calc-prefix" aria-hidden="true">{prefix}</span>}
        <input id={id} type="number" inputMode="decimal" min="0" step="any" value={value} placeholder={placeholder}
          aria-describedby={`${id}-hint`} onChange={(e) => onChange(e.target.value)} />
      </span>
      <small id={`${id}-hint`}>{hint}</small>
    </div>
  );
}

export function EmptySlotCalculator() {
  const [openings, setOpenings] = useState('2');
  const [minutes, setMinutes] = useState('45');
  const [rand, setRand] = useState('');

  const perYear = Math.max(0, Number(openings) || 0) * Math.max(0, Number(minutes) || 0) * WEEKS;
  const hours = perYear / 60;
  const value = Number(rand) > 0 ? perYear * Number(rand) : null;

  return (
    <div className="calc">
      <div className="calc-inputs">
        <NumberField label="Openings that go unfilled" hint="In a typical week, on your lists" value={openings} onChange={setOpenings} />
        <NumberField label="Minutes in each" hint="The released time, including turnover" value={minutes} onChange={setMinutes} />
        <NumberField label="Value of a theatre minute" hint="Your own figure, if you have one" prefix="R" placeholder="Optional" value={rand} onChange={setRand} />
      </div>
      <div className="calc-result" aria-live="polite">
        <p className="calc-label">Unused theatre time, over {WEEKS} list weeks</p>
        <p className="calc-value ref">{whole(hours)}<small>hours</small></p>
        <p className="calc-sub">{whole(perYear)} minutes a year{value !== null ? <>, worth about <strong>R{' '}{whole(value)}</strong></> : ''}.</p>
        <p className="calc-note">Your figures stay in your browser.</p>
      </div>
    </div>
  );
}
