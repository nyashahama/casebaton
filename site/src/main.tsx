import { StrictMode, type ReactElement } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import type { PageId } from './routes';
import './styles/index.css';

declare global { interface Window { __casebaton?: boolean } }

// Each page loads only its own code, so the privacy notice doesn't ship
// the field notes or the product screens.
const pages: Record<PageId, (slug?: string) => Promise<ReactElement>> = {
  home: async () => { const { default: P } = await import('./pages/Home'); return <P />; },
  product: async () => { const { default: P } = await import('./pages/Product'); return <P />; },
  security: async () => { const { default: P } = await import('./pages/Security'); return <P />; },
  pilot: async () => { const { default: P } = await import('./pages/Pilot'); return <P />; },
  notes: async () => { const { NoteIndex } = await import('./pages/Notes'); return <NoteIndex />; },
  note: async (slug) => { const { NotePage } = await import('./pages/Notes'); return <NotePage slug={slug ?? ''} />; },
  contact: async () => { const { default: P } = await import('./pages/Contact'); return <P />; },
  privacy: async () => { const { Privacy } = await import('./pages/Legal'); return <Privacy />; },
  terms: async () => { const { Terms } = await import('./pages/Legal'); return <Terms />; },
  'not-found': async () => { const { default: P } = await import('./pages/NotFound'); return <P />; },
};

const root = document.getElementById('root')!;
const page = (document.body.dataset.page ?? 'not-found') as PageId;

pages[page](document.body.dataset.slug).then((element) => {
  const app = <StrictMode>{element}</StrictMode>;
  window.__casebaton = true;
  if (root.firstElementChild) hydrateRoot(root, app);
  else createRoot(root).render(app);
});
