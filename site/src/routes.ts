// Every page of the site. scripts/pages.ts writes one HTML file per
// route from this table, and vite.config.ts builds each of them.

export type PageId =
  | 'home' | 'product' | 'teams' | 'security' | 'pilot' | 'notes' | 'note'
  | 'contact' | 'privacy' | 'terms' | 'not-found';

export type Route = {
  path: string;          // served path, always with a trailing slash
  file: string;          // HTML file relative to site/
  page: PageId;
  title: string;
  description: string;
  slug?: string;         // field-note slug for 'note', role for 'teams'
  preload?: string;      // hero image to preload
};

export const SITE = 'CaseBaton';

export const notes = [
  {
    slug: 'the-hospital-owns-the-booking',
    title: 'Why the hospital owns the booking',
    description: 'The patient said yes. The clerk still has one question: which date can I confirm? Why the hospital’s record decides.',
  },
  {
    slug: 'when-the-reply-never-comes-back',
    title: 'When the reply never comes back',
    description: 'A booking change was submitted and the hospital went quiet. How CaseBaton holds both places and keeps the patient call waiting.',
  },
  {
    slug: 'a-moved-date-is-not-an-extra-operation',
    title: 'Did an earlier date add an operation?',
    description: 'N.D. had surgery two days sooner. Why a moved date isn’t an extra operation, and what the register and ledger each have to show.',
  },
] as const;

// The nine desks in the team examples (src/app/departments.js).
export const teams = [
  ['clerk', 'Theatre clerk'], ['manager', 'Theatre manager'], ['booker', 'Hospital booker'],
  ['practice', 'Practice coordinator'], ['surgeon', 'Surgeon'], ['anaesthetist', 'Anaesthetist'],
  ['pharmacy', 'Pharmacy and stock'], ['finance', 'Finance reviewer'], ['admin', 'Site administrator'],
] as const;

export const routes: Route[] = [
  {
    path: '/', file: 'index.html', page: 'home',
    title: 'CaseBaton | Elective theatre coordination',
    description: 'A theatre slot opens. Who gets the call? CaseBaton helps cataract teams offer an earlier date, check the hospital booking and follow up with both patients.',
    preload: '/media/pass.webp',
  },
  {
    path: '/product/', file: 'product/index.html', page: 'product',
    title: 'Theatre workspace | CaseBaton',
    description: 'Inside the theatre workspace: the screens a team uses to manage an opening, verify a booking change and track payment.',
  },
  ...teams.map(([role, name]): Route => ({
    path: `/teams/${role}/`, file: `teams/${role}/index.html`, page: 'teams', slug: role,
    title: `${name} | Teams | CaseBaton`,
    description: 'Follow the same theatre list from nine different desks, from the theatre clerk to the site administrator.',
  })),
  {
    path: '/security/', file: 'security/index.html', page: 'security',
    title: 'Security and privacy | CaseBaton',
    description: 'Who can see a patient’s case? Facility-scoped staff access, an append-only audit and rehearsed recovery, designed for POPIA.',
  },
  {
    path: '/pilot/', file: 'pilot/index.html', page: 'pilot',
    title: 'Hospital pilot | CaseBaton',
    description: 'What happened to Wednesday? Plan a pilot on one cataract list and separate a moved date from an extra operation and a verified payment.',
  },
  {
    path: '/notes/', file: 'notes/index.html', page: 'notes',
    title: 'Field notes | CaseBaton',
    description: 'Three decisions a theatre team faces after a cancellation: who owns the booking, what to do when the hospital goes quiet, and what counts as an extra operation.',
  },
  ...notes.map((note): Route => ({
    path: `/notes/${note.slug}/`, file: `notes/${note.slug}/index.html`, page: 'note', slug: note.slug,
    title: `${note.title} | CaseBaton`, description: note.description,
  })),
  {
    path: '/contact/', file: 'contact/index.html', page: 'contact',
    title: 'Book a walkthrough | CaseBaton',
    description: 'Choose what your team wants to see, then work through a fictional theatre list with us in 45 minutes.',
  },
  {
    path: '/legal/privacy/', file: 'legal/privacy/index.html', page: 'privacy',
    title: 'Privacy notice | CaseBaton',
    description: 'How this website handles information, and how CaseBaton processes personal information for facilities under POPIA.',
  },
  {
    path: '/legal/terms/', file: 'legal/terms/index.html', page: 'terms',
    title: 'Website terms | CaseBaton',
    description: 'The terms that apply to using the CaseBaton website.',
  },
  {
    path: '/404', file: '404.html', page: 'not-found',
    title: 'Page not found | CaseBaton',
    description: 'This page doesn’t exist.',
  },
];
