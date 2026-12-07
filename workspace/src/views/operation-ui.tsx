import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Btn, Field, Notice } from '../ui/ui';

export const words = (value: string) => value.replaceAll('_', ' ').replaceAll('-', ' ');
export const dateTime = (value: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value));
export const nowIsoSeconds = () => new Date().toISOString();

export function Referenced({ label, name = 'reference' }: { label: string; name?: string }) {
  return <Field label={label}><input name={name} required maxLength={512} /></Field>;
}

export function ObservedAt({ name = 'observedAt', defaultValue }: { name?: string; defaultValue?: string }) {
  return <Field label="Observed at" hint="Include the time zone offset, for example 2026-12-06T14:25:00+02:00.">
    <input name={name} required defaultValue={defaultValue ?? nowIsoSeconds()} placeholder="YYYY-MM-DDThh:mm:ss+02:00" pattern="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+\-]\d{2}:\d{2})" />
  </Field>;
}

export const field = (values: FormData, name: string) => String(values.get(name) ?? '').trim();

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

export function OperationForm({ children, label, onSubmit, onCancel }: {
  children: ReactNode; label: string; onSubmit: (values: FormData) => Promise<void>; onCancel?: () => void;
}) {
  const { busy, error, run } = useOperation();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void run(() => onSubmit(values));
  };
  return <form className="form" onSubmit={submit}>
    {error && <Notice tone="risk">{error}</Notice>}
    {children}
    <div className="actions">
      {onCancel && <Btn variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Btn>}
      <Btn type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : label}</Btn>
    </div>
  </form>;
}
