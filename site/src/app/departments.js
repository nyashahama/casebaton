// The nine desks, grouped as the site's navigation and team examples show
// them. Kept apart from team.jsx so the header and footer don't pull the
// team examples into every page.
export const departments = [
  { title: 'Theatre team', icon: 'CalendarDays', roles: ['clerk', 'manager', 'booker', 'practice'] },
  { title: 'Clinical team', icon: 'Stethoscope', roles: ['surgeon', 'anaesthetist', 'pharmacy'] },
  { title: 'Business office', icon: 'Building2', roles: ['finance', 'admin'] },
];

// What each desk does in the example, shared by the team examples, the
// product screens and the security page.
export const roles = {
  clerk: {
    id: 'thandi',
    name: 'Theatre clerk',
    tag: 'Make the right call',
    title: 'Who do I call next?',
    description:
      'Thandi can confirm K.M.’s new date. J.R. needs a different call about a cancellation. Both tasks have an owner and a deadline.',
    short: 'clerk',
  },
  manager: {
    id: 'lerato',
    name: 'Theatre manager',
    tag: 'Check the team is in place',
    title: 'Can we use the 11:15 opening?',
    description:
      'The room is available. Lerato still needs to check the surgeon, anaesthesia team and recovery before the clerk can offer Tuesday.',
    short: 'manager',
  },
  booker: {
    id: 'sipho',
    name: 'Hospital booker',
    tag: 'Verify a change of date',
    title: 'Which date belongs to the patient?',
    description:
      'Sipho checked K.M.’s new booking, the old slot and the link between them. Only then could the clerk confirm Monday.',
    short: 'booker',
  },
  practice: {
    id: 'anele',
    name: 'Practice coordinator',
    tag: 'Follow up a cancellation',
    title: 'Who will find J.R. a new date?',
    description:
      'J.R. gave up Monday but kept a place on the waiting list. Anele’s follow-up stays open even if someone else takes that slot.',
    short: 'practice',
  },
  surgeon: {
    id: 'botha',
    name: 'Surgeon',
    tag: 'Review procedure and side',
    title: 'Has the surgeon checked the side?',
    description:
      'The imported list says left eye. Dr Botha still needs to check the clinical record and attach a reference for this case.',
    short: 'surgeon',
  },
  anaesthetist: {
    id: 'pillay',
    name: 'Anaesthetist',
    tag: 'Check the review date',
    title: 'Does the review cover Monday?',
    description:
      'The booking moved. Dr Pillay sees which date the earlier review covered and which case needs a fresh check.',
    short: 'anaesthesia',
  },
  pharmacy: {
    id: 'joseph',
    name: 'Pharmacy and stock',
    tag: 'Track the reserved lens',
    title: 'Will the lens arrive in time?',
    description:
      'Joseph can see the lens order and the time of the operation. A supplier estimate still needs a stock check.',
    short: 'stock',
  },
  finance: {
    id: 'marike',
    name: 'Finance reviewer',
    tag: 'Match operations to payments',
    title: 'Which completed cases were paid?',
    description:
      'Marike matches the theatre register to the ledger. An operation can be complete while its payment is still pending.',
    short: 'finance',
  },
  admin: {
    id: 'kabelo',
    name: 'Site administrator',
    tag: 'Review the audit history',
    title: 'Who changed the booking?',
    description:
      'Kabelo can trace the booking change and its verification in the audit history. The administrator role gives no access to the clinical record.',
    short: 'admin',
  },
};
