import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useStore } from '../data/store';
import { zonedInstant, zonedLocal, type TimePrecision } from '../data/zoned';
import { Btn, Field, Notice } from '../ui/ui';

export const words = (value: string) => value.replaceAll('_', ' ').replaceAll('-', ' ');
/** A code such as ready_for_verification as a label: "Ready for verification". */
export const sentence = (value: string) => words(value).replace(/^./, (initial) => initial.toUpperCase());
export const dateTime = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value));
export const nowIsoSeconds = () => new Date().toISOString();

export function Referenced({ label, name = 'reference' }: { label: string; name?: string }) {
  return <Field label={label}><input name={name} required maxLength={512} /></Field>;
}

/**
 * A date and time in the facility's zone. The picker shows wall-clock time; the form submits
 * the exact instant under `name`, so a browser in another zone still records the right moment.
 */
export function ZonedTime({ label, name, hint, now = false, defaultValue, required = true, withSeconds = false, precision = withSeconds ? 'seconds' : 'minutes' }: {
  label: string; name: string; hint?: ReactNode; now?: boolean; defaultValue?: string; required?: boolean; withSeconds?: boolean; precision?: TimePrecision;
}) {
  const zone = useStore().api!.session.timeZone;
  const [local, setLocal] = useState(() => defaultValue ? zonedLocal(defaultValue, zone, precision) : now ? zonedLocal(Date.now(), zone, precision) : '');
  const instant = zonedInstant(local, zone);
  const echo = instant ? dateTime(instant, zone) : local ? 'Check this time' : '';
  return <Field label={label} hint={<>{hint && <>{hint} </>}{echo && <strong>{echo} · </strong>}{zone === 'Africa/Johannesburg' ? 'SAST' : zone}</>}>
    <input type="datetime-local" step={{ minutes: 60, seconds: 1, milliseconds: 0.001 }[precision]} required={required} value={local} onChange={(event) => setLocal(event.target.value)} />
    <input type="hidden" name={name} value={instant} />
  </Field>;
}

/** When the person looked at the source record. Defaults to now. */
export function ObservedAt({ name = 'observedAt', label = 'Checked at', precision }: {
  name?: string; label?: string; precision?: TimePrecision;
}) {
  return <ZonedTime label={label} name={name} now precision={precision} hint="When you looked at the source record, in facility time." />;
}

export const field = (values: FormData, name: string) => String(values.get(name) ?? '').trim();

export function fieldChoice<T extends string>(values: FormData, name: string, choices: readonly T[]): T {
  const value = field(values, name);
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) throw new Error(`Choose a valid ${name}.`);
  return choice;
}

export function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'The request could not be completed.');
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, error, run };
}

export function OperationForm({ children, label, onSubmit, onCancel, onBusy }: {
  children: ReactNode; label: string; onSubmit: (values: FormData) => Promise<void>; onCancel?: () => void; onBusy?: (busy: boolean) => void;
}) {
  const { busy, error, run } = useOperation();
  const failure = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) failure.current?.focus(); }, [error]);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void run(async () => {
      onBusy?.(true);
      try { await onSubmit(values); }
      finally { onBusy?.(false); }
    });
  };
  return <form className="form" onSubmit={submit} aria-busy={busy}>
    {error && <div ref={failure} tabIndex={-1}><Notice tone="risk">{error}</Notice></div>}
    {children}
    <div className="actions">
      {onCancel && <Btn variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Btn>}
      <Btn type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : label}</Btn>
    </div>
  </form>;
}
