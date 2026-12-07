// Recovery gate management after a database restore (FR-13).
import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../data/store';
import { Btn, Card, Empty, Field, KV, Notice, PageHead, Pill, Section } from '../ui/ui';
import { field, OperationForm, Referenced, words } from './operation-ui';

type RecoveryReview = {
  reviewId: string;
  kind: string;
  effectKey: string;
  version: number;
  resolved: boolean;
};

type RecoveryState = {
  generation: number;
  effectsFenced: boolean;
  reviews: RecoveryReview[];
};

const nowLocal = () => {
  const now = new Date(Date.now() - 60_000);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function LiveRecovery() {
  const { api } = useStore();
  const [state, setState] = useState<RecoveryState>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const load = useCallback(() => {
    if (!api) return;
    api.get<RecoveryState>('/recovery').then(
      (data) => { setState(data); setError(''); },
      (failure: unknown) => setError(failure instanceof Error ? failure.message : 'Recovery status could not be loaded.'),
    );
  }, [api]);

  useEffect(load, [load]);

  if (!api) return null;
  const pending = state?.reviews.filter((r) => !r.resolved) ?? [];
  return <>
    <PageHead title="Recovery gate" sub="Reconcile external booking and patient-contact effect markers after a restore before resuming external effects."
      aside={state && <Pill tone={state.effectsFenced ? 'warn' : 'ok'}>{state.effectsFenced ? 'Effects fenced' : 'Effects open'}</Pill>} />
    {error && <Notice tone="risk">{error}</Notice>}
    {status && <Notice tone="ok" icon="check">{status}</Notice>}
    {!state && !error ? <p role="status">Loading recovery status…</p> : state && <>
      <Card>
        <KV items={[
          ['Recovery generation', String(state.generation)],
          ['External effects', state.effectsFenced ? 'Fenced until reconciled and released' : 'Open'],
          ['Pending marker reviews', String(pending.length)],
        ]} />
      </Card>
      {state.generation === 1 && !state.effectsFenced && (
        <Notice tone="info">No restore recovery is active (generation 1). Recovery scan and release apply after a restore advances the generation.</Notice>
      )}
      {state.generation > 1 && state.effectsFenced && <>
        <Section title="1. Scan external effect journal" note="Finds markers written at or after the common restore point, or missing locally.">
          <Card>
            <OperationForm label="Scan journal markers" onSubmit={async (values) => {
              const res = await api.post<{ pendingReviews: number }>('/recovery/reviews',
                { commonPoint: new Date(field(values, 'commonPoint')).toISOString() }, state.generation);
              setStatus(`Journal scanned. ${res.pendingReviews} review(s) pending.`);
              load();
            }}>
              <Field label="Common restore point"><input name="commonPoint" type="datetime-local" required defaultValue={nowLocal()} /></Field>
            </OperationForm>
          </Card>
        </Section>
        <Section title="2. Reconcile possible external effects">
          {!state.reviews.length ? <Empty title="No recovery reviews recorded for this generation" /> : (
            <div className="stack">{state.reviews.map((review) => (
              <Card key={review.reviewId}>
                <KV items={[
                  ['Effect kind', words(review.kind)],
                  ['Effect key', <span className="mono">{review.effectKey}</span>],
                  ['Status', <Pill tone={review.resolved ? 'ok' : 'warn'}>{review.resolved ? 'Resolved' : 'Pending'}</Pill>],
                ]} />
                {!review.resolved && <OperationForm label="Record resolution" onSubmit={async (values) => {
                  await api.post(`/recovery/reviews/${review.reviewId}/resolutions`,
                    { dispositionRef: field(values, 'dispositionRef') }, review.version);
                  setStatus(`Resolved ${review.kind} marker ${review.effectKey.slice(0, 8)}.`);
                  load();
                }}>
                  <Referenced label="Hospital verification / disposition reference" name="dispositionRef" />
                </OperationForm>}
              </Card>
            ))}</div>
          )}
        </Section>
        <Section title="3. Release recovery fence" note="Available once all pending reviews and prior open intents are closed.">
          <Card>
            <OperationForm label="Release recovery fence" onSubmit={async (values) => {
              await api.post('/recovery/releases', { sourceReviewRef: field(values, 'sourceReviewRef') }, state.generation);
              setStatus('Recovery fence released. External effects are open again.');
              load();
            }}>
              <Referenced label="Source review sign-off reference" name="sourceReviewRef" />
            </OperationForm>
          </Card>
        </Section>
      </>}
      <div className="actions"><Btn size="sm" variant="ghost" icon="refresh" onClick={load}>Refresh status</Btn></div>
    </>}
  </>;
}
