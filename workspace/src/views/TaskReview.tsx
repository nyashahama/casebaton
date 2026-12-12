import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../data/store';
import type { Task } from '../data/types';
import { guardNavigation, replaceSearch, useSearch } from '../router';
import { Btn, Icon, Modal } from '../ui/ui';

const currentRow = () => document.querySelector<HTMLButtonElement>('main button[aria-current="true"]');

// The form owns its fields. Only the presence of an edit leaves the form.
const EditContext = createContext<((edited: boolean) => void) | null>(null);
export function useTaskEdits(edited: boolean) {
  const report = useContext(EditContext);
  useLayoutEffect(() => {
    if (!edited || !report) return;
    report(true);
    return () => report(false);
  }, [edited, report]);
}

/** Resolve saved selections against the active queue. Keep case data and drafts out of the URL. */
export function useTaskReview(tasks: Task[]) {
  const { state } = useStore();
  const query = useSearch();
  const id = query.get('task');
  const index = tasks.findIndex(task => task.id === id);
  const lastVisible = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (index >= 0 || !id) lastVisible.current = id;
  }, [id, index]);
  // A successful write can remove a task from the open queue. Show the result until
  // dismissal only if the server still returns the task to this user.
  const selected = tasks[index] ?? (id && id === lastVisible.current ? state.tasks.find(task =>
    task.id === id && (task.state === 'resolved' || task.state === 'withdrawn')) : undefined);
  const [edited, setEdited] = useState(false);
  const [pending, setPending] = useState<() => void>();
  useLayoutEffect(() => {
    if (!edited) return;
    const release = guardNavigation((to, proceed) => {
      if (to.split('?')[0] === '/') proceed(); // Never delay sign-out.
      else setPending(() => proceed);
    });
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      release();
      window.removeEventListener('beforeunload', warn);
      setPending(undefined);
    };
  }, [edited, id]);
  function leave(proceed: () => void) {
    if (edited) setPending(() => proceed);
    else proceed();
  }
  function open(taskId: string) {
    if (taskId === id) return;
    leave(() => {
      query.set('task', taskId);
      replaceSearch(query);
    });
  }
  function close() {
    const row = currentRow();
    query.delete('task');
    replaceSearch(query);
    requestAnimationFrame(() => {
      const target = row?.isConnected ? row : document.getElementById('main');
      target?.focus({ preventScroll: true });
      if (row?.isConnected) row.scrollIntoView({ block: 'nearest' });
    });
  }
  function step(offset: number) {
    const next = tasks[index + offset];
    if (next) open(next.id);
  }
  return {
    selected, open, close, step, index, total: tasks.length, setEdited, pending,
    dismiss: () => leave(close), clearPrompt: () => setPending(undefined),
  };
}

export type Review = ReturnType<typeof useTaskReview>;

/** Dock the same form next to the queue when it fits, preserving inputs across resizes. */
export function TaskReview({ review, title, sub, children, footer }: {
  review: Review; title: string; sub: ReactNode; children: ReactNode; footer: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const label = useId();
  const { index, total, selected, dismiss: close, step, pending } = review;
  useLayoutEffect(() => {
    // Keep the fields mounted, but only one dialog in the top layer. Resizing
    // must never put the narrow review sheet above the discard question.
    if (pending) return;
    const dialog = ref.current!;
    const wide = window.matchMedia('(min-width: 1160px)');
    function dock() {
      const focus = dialog.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
      if (dialog.open) dialog.close();
      if (wide.matches) dialog.show();
      else dialog.showModal();
      focus?.focus({ preventScroll: true });
    }
    dock();
    wide.addEventListener('change', dock);
    return () => {
      wide.removeEventListener('change', dock);
      dialog.close();
    };
  }, [pending]);
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0);
    if (!ref.current?.matches(':modal')) currentRow()?.scrollIntoView({ block: 'nearest' });
  }, [selected?.id]);
  useLayoutEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || ref.current?.matches(':modal')) return;
      if (event.target === document.body || event.target === currentRow() || ref.current?.contains(event.target as Node)) {
        // The same keystroke would also cancel a discard dialog opened by close().
        event.preventDefault();
        close();
      }
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [close]);

  function keepEditing() {
    review.clearPrompt();
    requestAnimationFrame(() => {
      const fields = ref.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select');
      const field = fields && [...fields].find(item => item.value);
      const group = field?.closest('details');
      if (group) group.open = true;
      field?.focus();
    });
  }

  return <><dialog ref={ref} className="task-review" aria-labelledby={label}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === ref.current && ref.current?.matches(':modal')) close(); }}>
    <header className="review-toolbar">
      <span>{sub}</span>
      {index >= 0 && total > 1 && <div className="stepper">
        <span aria-live="polite">{index + 1} of {total}</span>
        <button aria-label="Previous task" disabled={index === 0} onClick={() => step(-1)}><Icon name="back" /></button>
        <button aria-label="Next task" disabled={index + 1 === total} onClick={() => step(1)}><Icon name="chevron" /></button>
      </div>}
      <button className="modal-x" aria-label="Close" onClick={close}><Icon name="x" size={16} /></button>
    </header>
    <div ref={body} className="review-body">
      <h2 id={label} aria-live="polite">{title}</h2>
      <EditContext.Provider value={review.setEdited}>{children}</EditContext.Provider>
    </div>
    {footer && <footer>{footer}</footer>}
  </dialog>
  {pending && <Modal open title="Discard task changes?" onClose={keepEditing}
    footer={<><Btn onClick={keepEditing}>Keep editing</Btn>
      <Btn variant="danger" onClick={() => { review.clearPrompt(); pending(); }}>Discard changes</Btn></>}>
    <p className="body-sm">Leaving will clear your unsaved changes to this task.</p>
  </Modal>}</>;
}
