// What each page renders inside the shared layout. Every page loads only
// its own code, so the privacy notice doesn't ship the theatre calendar.
// Used by both the browser (main.jsx) and the prerender (entry-server.jsx).
import { h } from 'preact';

export const pages = {
  home: () => import('./app/home.jsx').then(({ Home }) => (watch) => <Home watch={watch} />),
  product: () => import('./app/product.jsx').then(({ Product }) => () => <Product />),
  teams: () => import('./app/team.jsx').then(({ Teams }) => (_, role) => <Teams initial={role} standalone />),
  pilot: () => import('./app/pilot.jsx').then(({ Pilot }) => () => <Pilot />),
  security: () => import('./app/security.jsx').then(({ Security }) => () => <Security />),
  contact: () => import('./app/contact.jsx').then(({ Contact }) => () => <Contact />),
  notes: () => import('./app/notes.jsx').then(({ Notes }) => () => <Notes />),
  note: () =>
    import('./app/notes.jsx').then(({ Article, notes }) => (_, slug) => (
      <Article index={notes.findIndex((n) => n.slug === slug)} />
    )),
  privacy: () => import('./app/legal.jsx').then(({ Legal }) => () => <Legal kind="privacy" />),
  terms: () => import('./app/legal.jsx').then(({ Legal }) => () => <Legal kind="terms" />),
  'not-found': () => import('./app/missing.jsx').then(({ Missing }) => () => <Missing />),
};

// The invitation at the foot of the page, and which agenda it opens.
export const closing = (page) =>
  ['contact', 'privacy', 'terms'].includes(page) ? null : ['pilot', 'security'].includes(page) ? page : 'walkthrough';
