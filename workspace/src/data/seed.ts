// One fictional working day at one facility: Friday 13 March 2026, 14:08.
// Patients appear as a case reference and initials, as the shared
// worklists mask identity in the product design.
import { at } from './time.ts';
import type { Case, Member, ReqKind, Requirement, Session, Staff, State } from './types';

export const FACILITY = 'Kestrel Park Day Hospital';
export const NOW = at(0, '14:08');

export const staff: Staff[] = [
  { id: 'thandi', name: 'Thandi M.', initials: 'TM', role: 'clerk', title: 'Theatre clerk' },
  { id: 'lerato', name: 'Lerato N.', initials: 'LN', role: 'manager', title: 'Theatre manager' },
  { id: 'sipho', name: 'Sipho K.', initials: 'SK', role: 'booker', title: 'Hospital booker' },
  { id: 'anele', name: 'Anele D.', initials: 'AD', role: 'practice', title: 'Practice coordinator', team: 'Botha Ophthalmology' },
  { id: 'botha', name: 'Dr L. Botha', initials: 'LB', role: 'surgeon', title: 'Ophthalmic surgeon' },
  { id: 'pillay', name: 'Dr R. Pillay', initials: 'RP', role: 'anaesthetist', title: 'Anaesthetist' },
  { id: 'joseph', name: 'Joseph T.', initials: 'JT', role: 'pharmacy', title: 'Pharmacy and stock' },
  { id: 'marike', name: 'Marike V.', initials: 'MV', role: 'finance', title: 'Finance reviewer' },
  { id: 'kabelo', name: 'Kabelo R.', initials: 'KR', role: 'admin', title: 'Site administrator' },
  // Colleagues who appear in records but don't sign in here.
  { id: 'naidoo', name: 'Dr A. Naidoo', initials: 'AN', role: 'surgeon', title: 'Ophthalmic surgeon' },
  { id: 'nomsa', name: 'Nomsa Z.', initials: 'NZ', role: 'clerk', title: 'Theatre clerk' },
  { id: 'priya', name: 'Priya S.', initials: 'PS', role: 'practice', title: 'Practice coordinator', team: 'Naidoo Eye Practice' },
];

export const person = (id: string) => staff.find((s) => s.id === id) ?? { id, name: id || '—', initials: '', role: 'clerk' as const, title: '' };

const PHACO = 'Phacoemulsification with lens implant';

const owners: Record<ReqKind, string> = {
  clinical: 'Surgeon',
  anaesthesia: 'Anaesthesia team',
  funding: 'Funding liaison',
  lens: 'Pharmacy and stock',
  team: 'Theatre manager',
  patient: 'Theatre clerk',
};

function reqs(surgeon: string, day: string, overrides: Partial<Record<ReqKind, Partial<Requirement>>> = {}, n = 0): Requirement[] {
  const base: Record<ReqKind, Requirement> = {
    clinical: { kind: 'clinical', state: 'verified', summary: 'Procedure and side attested', owner: owners.clinical, verifier: surgeon, at: at(-6, '11:20') + n, source: `Clinical record CR-${4100 + n}`, validFor: day },
    anaesthesia: { kind: 'anaesthesia', state: 'verified', summary: 'Day-case anaesthetic plan attested', owner: owners.anaesthesia, verifier: 'Dr R. Pillay', at: at(-4, '09:05') + n, source: `Anaesthesia note AN-${2200 + n}`, validFor: day },
    funding: { kind: 'funding', state: 'verified', summary: 'Scheme approval covers this admission', owner: owners.funding, verifier: 'Anele D.', at: at(-3, '15:40') + n, source: `AUTH-88${310 + n}`, validFor: `${day} ± 14 days` },
    lens: { kind: 'lens', state: 'verified', summary: 'Specified lens in stock and reserved', owner: owners.lens, verifier: 'Joseph T.', at: at(-1, '10:12') + n, source: `Stock reservation SR-${610 + n}`, validFor: day },
    team: { kind: 'team', state: 'verified', summary: 'Room, staff and recovery confirmed', owner: owners.team, verifier: 'Lerato N.', at: at(-1, '16:30'), source: 'Theatre roster v7', validFor: day },
    patient: { kind: 'patient', state: 'verified', summary: 'Patient confirmed date and arrangements', owner: owners.patient, verifier: 'Thandi M.', at: at(-2, '10:00') + n, source: 'Call record', validFor: day },
  };
  for (const [k, v] of Object.entries(overrides)) Object.assign(base[k as ReqKind], v);
  return Object.values(base);
}

type CaseSeed = Omit<Case, 'requirements' | 'history' | 'version' | 'procedure' | 'language' | 'phone' | 'lens'> &
  Partial<Pick<Case, 'language' | 'phone' | 'lens' | 'version'>> & {
    reqOver?: Partial<Record<ReqKind, Partial<Requirement>>>;
    dayText: string;
    history?: Case['history'];
  };

const languages = ['English', 'isiZulu', 'Afrikaans', 'Sesotho', 'isiXhosa', 'English', 'Setswana'];

function makeCase(seed: CaseSeed, index: number): Case {
  const surgeon = person(seed.surgeonId).name;
  const { reqOver, dayText, history, ...rest } = seed;
  return {
    procedure: PHACO,
    language: languages[index % languages.length],
    phone: `08${index % 4} ••• ${String(1000 + index * 377).slice(-4)}`,
    lens: index % 3 === 0 ? 'Toric acrylic IOL' : 'Monofocal acrylic IOL',
    version: 3 + (index % 3),
    ...rest,
    requirements: reqs(surgeon, dayText, reqOver, index),
    history: history ?? [
      { at: at(-24, '09:00') + index * 13, who: 'Hospital list import', what: 'Case created from the hospital waiting list' },
      { at: at(-6, '11:20') + index, who: surgeon, what: 'Procedure and side attested' },
      { at: at(-1, '17:30'), who: 'Hospital list import', what: 'Booking matched to the published list' },
    ],
  };
}

// Day numbers: Wed 11 = −2, Thu 12 = −1, Fri 13 = 0, Mon 16 = 3, Tue 17 = 4, Wed 18 = 5, Thu 19 = 6, Fri 20 = 7.
const caseSeeds: CaseSeed[] = [
  { id: 'CB-012', initials: 'J.R.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 2, waitingSince: '3 Nov 2025', optIn: true, dayText: 'Mon 16 Mar', reqOver: { patient: { state: 'needed', summary: 'Patient asked to release Monday (unwell)', verifier: undefined, source: 'Call 12 Mar 16:31' } } },
  { id: 'CB-015', initials: 'Z.M.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Baobab Medical · Core', tier: 2, waitingSince: '12 Nov 2025', optIn: false, dayText: 'Mon 16 Mar', slot: { sessionId: 'mon', start: at(3, '08:45') } },
  { id: 'CB-031', initials: 'L.K.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 2, waitingSince: '20 Oct 2025', optIn: true, dayText: 'Mon 16 Mar', slot: { sessionId: 'mon', start: at(3, '09:30') }, reqOver: { funding: { state: 'needed', summary: 'Approval on file covers 23 March only', verifier: undefined, at: at(-1, '16:02'), source: 'AUTH-88207 (23 Mar)', validFor: 'Mon 16 Mar' } } },
  { id: 'CB-019', initials: 'P.S.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Umoya Medical · Essential', tier: 1, waitingSince: '2 Sep 2025', optIn: true, dayText: 'Mon 16 Mar', slot: { sessionId: 'mon', start: at(3, '10:15') }, reqOver: { anaesthesia: { state: 'recheck', summary: 'Review dated 2 Mar was for 25 Mar', validFor: 'Mon 16 Mar' } } },
  { id: 'CB-022', initials: 'T.B.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Self-funded · facility quote Q-1182', tier: 3, waitingSince: '8 Jan 2026', optIn: false, dayText: 'Mon 16 Mar', slot: { sessionId: 'mon', start: at(3, '11:00') } },
  { id: 'CB-026', initials: 'R.A.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Baobab Medical · Core', tier: 2, waitingSince: '28 Nov 2025', optIn: true, dayText: 'Mon 16 Mar', slot: { sessionId: 'mon', start: at(3, '11:45') }, reqOver: { clinical: { state: 'needed', summary: 'Side imported as Left; clinical record not referenced', verifier: undefined, source: undefined } } },
  { id: 'CB-016', initials: 'K.M.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 2, waitingSince: '15 Oct 2025', optIn: true, dayText: 'Mon 16 Mar', slot: { sessionId: 'mon', start: at(3, '12:30') }, reqOver: { patient: { summary: 'Accepted Monday 12:30 by phone', at: at(-1, '11:12'), source: 'Offer O-0412' } },
    history: [
      { at: at(-30, '09:00'), who: 'Hospital list import', what: 'Case created from the hospital waiting list' },
      { at: at(-1, '11:12'), who: 'Thandi M.', what: 'Patient accepted the Monday 12:30 offer' },
      { at: at(0, '12:06'), who: 'Sipho K.', what: 'Changed the hospital booking: Thu 19 Mar → Mon 16 Mar' },
      { at: at(0, '12:22'), who: 'Sipho K.', what: 'Both ends verified in the hospital record · move confirmed' },
    ] },
  { id: 'CB-027', initials: 'M.V.', eye: 'Right', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Umoya Medical · Essential', tier: 2, waitingSince: '30 Sep 2025', optIn: true, dayText: 'Tue 17 Mar', slot: { sessionId: 'tue', start: at(4, '08:00') }, lens: 'Toric acrylic IOL, +21.5 D, cyl 2.25 D', reqOver: { lens: { state: 'blocked', summary: 'Toric lens on order, supplier ETA Tue 07:00', verifier: undefined, source: 'PO-55821' } } },
  { id: 'CB-033', initials: 'S.G.', eye: 'Left', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Aloe Health · Classic', tier: 3, waitingSince: '19 Dec 2025', optIn: false, dayText: 'Tue 17 Mar', slot: { sessionId: 'tue', start: at(4, '08:45') }, reqOver: { anaesthesia: { state: 'needed', summary: 'Pre-operative review not yet attested', verifier: undefined, source: undefined } } },
  { id: 'CB-034', initials: 'H.K.', eye: 'Right', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Baobab Medical · Core', tier: 2, waitingSince: '5 Dec 2025', optIn: true, dayText: 'Tue 17 Mar', slot: { sessionId: 'tue', start: at(4, '09:30') }, reqOver: { patient: { state: 'needed', summary: 'Escort for discharge not yet arranged', verifier: undefined } } },
  { id: 'CB-037', initials: 'A.M.', eye: 'Left', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Aloe Health · Classic', tier: 2, waitingSince: '1 Dec 2025', optIn: false, dayText: 'Tue 17 Mar', slot: { sessionId: 'tue', start: at(4, '10:15') } },
  { id: 'CB-028', initials: 'D.L.', eye: 'Right', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Umoya Medical · Essential', tier: 3, waitingSince: '10 Jan 2026', optIn: false, dayText: 'Tue 17 Mar', reqOver: { patient: { state: 'needed', summary: 'Patient chose to postpone; new date to agree', verifier: undefined } } },
  { id: 'CB-021', initials: 'W.S.', eye: 'Right', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Baobab Medical · Core', tier: 1, waitingSince: '22 Aug 2025', optIn: true, dayText: 'Tue 17 Mar', slot: { sessionId: 'fri20', start: at(7, '10:00') } },
  { id: 'CB-029', initials: 'E.F.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 1, waitingSince: '25 Aug 2025', optIn: true, dayText: 'Wed 18 Mar', slot: { sessionId: 'wed', start: at(5, '08:00') }, reqOver: { anaesthesia: { state: 'needed', summary: 'Anaesthesia review not yet attested', verifier: undefined, source: undefined } } },
  { id: 'CB-030', initials: 'C.O.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Umoya Medical · Essential', tier: 2, waitingSince: '14 Oct 2025', optIn: false, dayText: 'Wed 18 Mar', slot: { sessionId: 'wed', start: at(5, '08:45') }, lens: 'Monofocal acrylic IOL, +22.0 D', reqOver: { lens: { state: 'needed', summary: 'Lens not yet reserved', verifier: undefined, source: undefined } } },
  { id: 'CB-032', initials: 'B.N.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Baobab Medical · Core', tier: 1, waitingSince: '29 Aug 2025', optIn: true, dayText: 'Wed 18 Mar', slot: { sessionId: 'wed', start: at(5, '09:30') }, reqOver: { patient: { state: 'needed', summary: 'Transport only after 09:00; arrangement not recorded', verifier: undefined } } },
  { id: 'CB-024', initials: 'N.D.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 1, waitingSince: '18 Aug 2025', optIn: true, dayText: 'Wed 18 Mar', slot: { sessionId: 'wed', start: at(5, '10:30') }, language: 'isiZulu', reqOver: { funding: { validFor: 'Mon 16 – Fri 27 Mar' }, lens: { validFor: 'Mon 16 or Wed 18 Mar' }, anaesthesia: { validFor: 'Mon 16 or Wed 18 Mar' }, clinical: { validFor: 'Any date before 31 Mar' } } },
  { id: 'CB-038', initials: 'Y.T.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 3, waitingSince: '2 Feb 2026', optIn: false, dayText: 'Wed 18 Mar', slot: { sessionId: 'wed', start: at(5, '11:15') } },
  { id: 'CB-018', initials: 'G.P.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Baobab Medical · Core', tier: 2, waitingSince: '6 Oct 2025', optIn: true, dayText: 'Wed 18 Mar', slot: { sessionId: 'thu19', start: at(6, '09:00') } },
  { id: 'CB-039', initials: 'O.K.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Umoya Medical · Essential', tier: 3, waitingSince: '20 Jan 2026', optIn: false, dayText: 'Thu 19 Mar', slot: { sessionId: 'thu19', start: at(6, '10:30') } },
  { id: 'CB-040', initials: 'Q.D.', eye: 'Right', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Aloe Health · Classic', tier: 2, waitingSince: '9 Nov 2025', optIn: true, dayText: 'Fri 20 Mar', slot: { sessionId: 'fri20', start: at(7, '10:45') }, reqOver: { funding: { validFor: 'Mon 16 – Fri 27 Mar' }, anaesthesia: { validFor: 'Any date in March' } } },
  { id: 'CB-035', initials: 'F.H.', eye: 'Right', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Aloe Health · Classic', tier: 1, waitingSince: '4 Sep 2025', optIn: true, dayText: 'Not yet booked', reqOver: { funding: { state: 'blocked', summary: 'Approval covers April admissions only', validFor: '1 – 30 Apr' }, patient: { state: 'needed', summary: 'Waiting for a first date', verifier: undefined } } },
  { id: 'CB-036', initials: 'I.W.', eye: 'Left', surgeonId: 'botha', practice: 'Botha Ophthalmology', scheme: 'Baobab Medical · Core', tier: 2, waitingSince: '11 Sep 2025', optIn: false, dayText: 'Not yet booked', reqOver: { patient: { state: 'needed', summary: 'Waiting for a first date', verifier: undefined } } },
  { id: 'CB-041', initials: 'U.P.', eye: 'Left', surgeonId: 'naidoo', practice: 'Naidoo Eye Practice', scheme: 'Umoya Medical · Essential', tier: 2, waitingSince: '16 Sep 2025', optIn: true, dayText: 'Not yet booked', reqOver: { clinical: { state: 'recheck', summary: 'Biometry older than six months', validFor: 'Surgeon review needed' }, patient: { state: 'needed', summary: 'Waiting for a first date', verifier: undefined } } },
];

const sessions: Session[] = [
  { id: 'mon', theatre: 'Theatre 2', day: 3, start: at(3, '08:00'), end: at(3, '13:15'), surgeonId: 'botha', version: 14, checkedAt: at(0, '14:08'), slots: [
    { start: at(3, '08:00'), minutes: 45, released: { caseId: 'CB-012', reason: 'Released at the patient’s request (unwell)' } },
    { start: at(3, '08:45'), minutes: 45, caseId: 'CB-015' },
    { start: at(3, '09:30'), minutes: 45, caseId: 'CB-031' },
    { start: at(3, '10:15'), minutes: 45, caseId: 'CB-019' },
    { start: at(3, '11:00'), minutes: 45, caseId: 'CB-022' },
    { start: at(3, '11:45'), minutes: 45, caseId: 'CB-026' },
    { start: at(3, '12:30'), minutes: 45, caseId: 'CB-016' },
  ] },
  { id: 'tue', theatre: 'Theatre 2', day: 4, start: at(4, '08:00'), end: at(4, '12:45'), surgeonId: 'naidoo', version: 9, checkedAt: at(0, '13:55'), slots: [
    { start: at(4, '08:00'), minutes: 45, caseId: 'CB-027' },
    { start: at(4, '08:45'), minutes: 45, caseId: 'CB-033' },
    { start: at(4, '09:30'), minutes: 45, caseId: 'CB-034' },
    { start: at(4, '10:15'), minutes: 60, caseId: 'CB-037' },
    { start: at(4, '11:15'), minutes: 45, released: { caseId: 'CB-028', reason: 'Patient chose to postpone' } },
    { start: at(4, '12:00'), minutes: 45, caseId: 'CB-021', held: 'destination' },
  ] },
  { id: 'wed', theatre: 'Theatre 2', day: 5, start: at(5, '08:00'), end: at(5, '12:45'), surgeonId: 'botha', version: 11, checkedAt: at(0, '14:08'), slots: [
    { start: at(5, '08:00'), minutes: 45, caseId: 'CB-029' },
    { start: at(5, '08:45'), minutes: 45, caseId: 'CB-030' },
    { start: at(5, '09:30'), minutes: 60, caseId: 'CB-032' },
    { start: at(5, '10:30'), minutes: 45, caseId: 'CB-024' },
    { start: at(5, '11:15'), minutes: 45, caseId: 'CB-038' },
    { start: at(5, '12:00'), minutes: 45, caseId: 'CB-018', held: 'destination' },
  ] },
  { id: 'thu19', theatre: 'Theatre 2', day: 6, start: at(6, '09:00'), end: at(6, '11:15'), surgeonId: 'botha', version: 6, checkedAt: at(-1, '17:30'), slots: [
    { start: at(6, '09:00'), minutes: 45, caseId: 'CB-018', held: 'origin' },
    { start: at(6, '09:45'), minutes: 45, released: { caseId: 'CB-016', reason: 'Moved to Mon 16 Mar 12:30 · disposition pending' } },
    { start: at(6, '10:30'), minutes: 45, caseId: 'CB-039' },
  ] },
  { id: 'fri20', theatre: 'Theatre 2', day: 7, start: at(7, '10:00'), end: at(7, '11:30'), surgeonId: 'naidoo', version: 4, checkedAt: at(0, '13:55'), slots: [
    { start: at(7, '10:00'), minutes: 45, caseId: 'CB-021', held: 'origin' },
    { start: at(7, '10:45'), minutes: 45, caseId: 'CB-040' },
  ] },
];

const allGrants: Record<string, Member['grants']> = {
  clerk: ['view_case', 'publish_list', 'manage_task', 'create_offer', 'authorise_patient_contact'],
  manager: ['view_case', 'manage_task', 'approve_opening', 'publish_list'],
  booker: ['view_case', 'execute_booking'],
  practice: ['view_case', 'verify_funding', 'manage_task'],
  surgeon: ['view_case', 'attest_clinical'],
  anaesthetist: ['view_case', 'attest_anaesthesia'],
  pharmacy: ['record_resource'],
  finance: ['reconcile_finance', 'record_outcome'],
  admin: ['manage_members'],
};

const members: Member[] = [
  ...staff.map((s, i): Member => ({
    staffId: s.id,
    name: s.name,
    title: s.team ? `${s.title} · ${s.team}` : s.title,
    role: s.role,
    grants: allGrants[s.role],
    mfa: true,
    status: 'active',
    lastActive: i < 9 ? (i === 0 ? 'Now' : `Today ${['13:52', '14:01', '13:40', '12:15', '11:58', '14:05', '09:30', '14:08'][i - 1]}`) : ['Today 07:12', 'Thu 18:04', 'Today 10:20'][i - 9],
  })),
  { staffId: 'support', name: 'CaseBaton support', title: 'Vendor support · time-limited', role: 'other', grants: [], mfa: true, status: 'suspended', lastActive: 'Expired Tue 10 Mar 17:00' },
  { staffId: 'invite', name: 'Zanele P.', title: 'Theatre clerk', role: 'clerk', grants: ['view_case', 'manage_task'], mfa: false, status: 'invited', lastActive: 'Invite sent Thu 09:14' },
];

export function initialState(meId = 'thandi'): State {
  const cases = Object.fromEntries(caseSeeds.map((c, i) => [c.id, makeCase(c, i)]));
  return {
    clock: NOW,
    meId,
    cases,
    sessions,
    tasks: [
      { id: 'T-101', kind: 'release', title: 'Confirm Tuesday 11:15 release is staffed', detail: 'D.L. postponed their Tuesday operation. Verify the room, team and recovery can still use the 45 minutes before the clerk offers it.', ownerRole: 'manager', ownerId: 'lerato', due: at(0, '14:00'), state: 'open', escalation: 'Duty coordinator · Thandi M.', history: [{ at: at(0, '13:52'), who: 'Thandi M.', what: 'Release reported from the hospital list' }] },
      { id: 'T-102', kind: 'funding', caseId: 'CB-031', title: 'Verify funding for Monday’s admission', detail: 'The scheme approval on file is for 23 March. Monday 16 March is outside its dates, so the booking needs a new approval or an authorised facility decision.', ownerRole: 'practice', ownerTeam: 'Botha Ophthalmology', ownerId: 'anele', due: at(0, '14:30'), state: 'in_progress', escalation: 'Duty coordinator · Thandi M.', history: [{ at: at(-1, '16:02'), who: 'Hospital list import', what: 'Funding check marked needs verification' }, { at: at(0, '09:14'), who: 'Anele D.', what: 'Accepted the task' }] },
      { id: 'T-103', kind: 'lens', caseId: 'CB-027', title: 'Confirm toric lens arrives before Tuesday', detail: 'Toric acrylic IOL, +21.5 D, cyl 2.25 D. Supplier ETA Tue 07:00 against an 08:00 start.', ownerRole: 'pharmacy', ownerId: 'joseph', due: at(0, '15:00'), state: 'awaiting_evidence', escalation: 'Theatre manager · Lerato N.', history: [{ at: at(-1, '10:40'), who: 'Joseph T.', what: 'Ordered from supplier · PO-55821' }] },
      { id: 'T-104', kind: 'anaesthesia', caseId: 'CB-019', title: 'Recheck anaesthesia review for the new date', detail: 'The review dated 2 March was for 25 March. The booking is now Monday 16 March.', ownerRole: 'anaesthetist', ownerId: 'pillay', due: at(0, '16:15'), state: 'open', escalation: 'Clinical lead · Dr L. Botha', history: [{ at: at(-1, '17:30'), who: 'Hospital list import', what: 'Date change invalidated the anaesthesia review' }] },
      { id: 'T-105', kind: 'clinical', caseId: 'CB-026', title: 'Attest procedure and side', detail: 'The hospital list records the left eye. No clinical record reference is attached for this booking yet.', ownerRole: 'surgeon', ownerId: 'botha', due: at(0, '17:00'), state: 'open', escalation: 'Clinical lead · Dr L. Botha', history: [{ at: at(-1, '17:30'), who: 'Hospital list import', what: 'Requested surgeon attestation' }] },
      { id: 'T-106', kind: 'identity', title: 'Resolve two rows in Wednesday’s import', detail: 'Version 11 of the Wednesday list has a date-of-birth mismatch and a row without a booking reference.', ownerRole: 'clerk', ownerId: 'thandi', due: at(0, '15:30'), state: 'open', escalation: 'Theatre manager · Lerato N.', history: [{ at: at(0, '14:08'), who: 'Hospital list import', what: 'Two rows sent to the exception queue' }] },
      { id: 'T-107', kind: 'anaesthesia', caseId: 'CB-029', title: 'Anaesthesia review for Wednesday', detail: 'First review for this booking. Tier 1 clinical priority.', ownerRole: 'anaesthetist', ownerId: 'pillay', due: at(3, '12:00'), state: 'open', escalation: 'Clinical lead · Dr L. Botha', history: [{ at: at(-2, '09:00'), who: 'Hospital list import', what: 'Requested anaesthesia review' }] },
      { id: 'T-108', kind: 'anaesthesia', caseId: 'CB-033', title: 'Pre-operative anaesthesia review', detail: 'Tuesday list, 08:45.', ownerRole: 'anaesthetist', ownerId: 'pillay', due: at(3, '16:00'), state: 'open', escalation: 'Clinical lead · Dr A. Naidoo', history: [{ at: at(-1, '09:00'), who: 'Hospital list import', what: 'Requested anaesthesia review' }] },
      { id: 'T-109', kind: 'lens', caseId: 'CB-030', title: 'Reserve monofocal lens for Wednesday', detail: 'Monofocal acrylic IOL, +22.0 D. Wednesday 08:45.', ownerRole: 'pharmacy', ownerId: 'joseph', due: at(3, '12:00'), state: 'open', escalation: 'Theatre manager · Lerato N.', history: [{ at: at(-1, '17:30'), who: 'Hospital list import', what: 'Lens request created' }] },
      { id: 'T-110', kind: 'patient', caseId: 'CB-034', title: 'Arrange an escort for discharge', detail: 'The patient lives alone and needs an escort home after a day-case operation.', ownerRole: 'practice', ownerTeam: 'Naidoo Eye Practice', ownerId: 'priya', due: at(3, '10:00'), state: 'open', escalation: 'Duty coordinator · Thandi M.', history: [{ at: at(-1, '11:00'), who: 'Priya S.', what: 'Accepted the task' }] },
      { id: 'T-111', kind: 'followup', caseId: 'CB-012', title: 'Agree a new date with J.R.', detail: 'Monday 08:00 was released at the patient’s request because they are unwell. J.R. keeps their place on the waiting list.', ownerRole: 'practice', ownerTeam: 'Botha Ophthalmology', ownerId: 'anele', due: at(3, '12:00'), state: 'open', escalation: 'Duty coordinator · Thandi M.', history: [{ at: at(-1, '16:40'), who: 'Thandi M.', what: 'Booking released · follow-up kept open' }] },
      { id: 'T-112', kind: 'priority', caseId: 'CB-035', title: 'Review clinical priority', detail: 'Waiting since 4 September 2025. Priority last set on 2 December 2025.', ownerRole: 'surgeon', ownerId: 'botha', due: at(3, '17:00'), state: 'open', escalation: 'Clinical lead · Dr L. Botha', history: [{ at: at(0, '08:00'), who: 'CaseBaton', what: 'Priority review due after 90 days' }] },
      { id: 'T-113', kind: 'patient', caseId: 'CB-032', title: 'Record the transport arrangement', detail: 'The patient’s transport arrives after 09:00. Record what has been arranged for the Wednesday 09:30 start.', ownerRole: 'practice', ownerTeam: 'Botha Ophthalmology', ownerId: 'anele', due: at(4, '12:00'), state: 'open', escalation: 'Duty coordinator · Thandi M.', history: [{ at: at(-1, '14:20'), who: 'Thandi M.', what: 'Asked the practice to confirm transport' }] },
      { id: 'T-114', kind: 'followup', caseId: 'CB-028', title: 'Agree a new date with D.L.', detail: 'Tuesday 11:15 was released because the patient chose to postpone.', ownerRole: 'practice', ownerTeam: 'Naidoo Eye Practice', ownerId: 'priya', due: at(4, '12:00'), state: 'open', escalation: 'Duty coordinator · Thandi M.', history: [{ at: at(0, '13:52'), who: 'Thandi M.', what: 'Booking released · follow-up kept open' }] },
      { id: 'T-100', kind: 'lens', caseId: 'CB-015', title: 'Reserve monofocal lens for Monday', detail: 'Monofocal acrylic IOL, +23.0 D.', ownerRole: 'pharmacy', ownerId: 'joseph', due: at(0, '12:00'), state: 'resolved', escalation: 'Theatre manager · Lerato N.', history: [{ at: at(0, '11:31'), who: 'Joseph T.', what: 'Reserved · SR-618' }] },
    ],
    openings: [
      {
        id: 'O-1', sessionId: 'mon', start: at(3, '08:00'), minutes: 45, releasedCaseId: 'CB-012', reason: 'J.R. released Monday at their request (unwell)', reportedBy: 'Thandi M.', reportedAt: at(-1, '16:40'),
        state: 'approved', approvedBy: 'Lerato N.', approvedAt: at(-1, '17:05'), latestOffer: at(1, '12:00'),
        checks: { room: true, surgeon: true, anaesthesia: true, recovery: true },
        candidates: [
          { caseId: 'CB-024', fit: 'ready', reason: 'Funding, lens, team and anaesthesia verified for Monday' },
          { caseId: 'CB-035', fit: 'blocked', reason: 'Funding approval covers April admissions only' },
          { caseId: 'CB-029', fit: 'blocked', reason: 'Anaesthesia review not yet attested' },
          { caseId: 'CB-032', fit: 'blocked', reason: 'Transport arrives after 09:00; the opening starts at 08:00' },
          { caseId: 'CB-036', fit: 'not_opted_in', reason: 'Has not opted in to earlier dates' },
        ],
        offers: [],
      },
      {
        id: 'O-2', sessionId: 'tue', start: at(4, '11:15'), minutes: 45, releasedCaseId: 'CB-028', reason: 'D.L. chose to postpone their Tuesday operation', reportedBy: 'Thandi M.', reportedAt: at(0, '13:52'),
        state: 'reported', latestOffer: at(3, '12:00'),
        checks: { room: true, surgeon: false, anaesthesia: false, recovery: false },
        candidates: [
          { caseId: 'CB-040', fit: 'ready', reason: 'Funding, lens, team and anaesthesia verified for Tuesday' },
          { caseId: 'CB-041', fit: 'blocked', reason: 'Biometry older than six months; surgeon review needed' },
          { caseId: 'CB-021', fit: 'blocked', reason: 'Already moving to Tuesday 12:00' },
        ],
        offers: [],
      },
    ],
    moves: [
      { id: 'M-3', caseId: 'CB-016', from: { sessionId: 'thu19', start: at(6, '09:45') }, to: { sessionId: 'mon', start: at(3, '12:30') }, state: 'confirmed', acceptedAt: at(-1, '11:12'), submittedAt: at(0, '12:06'), bookerId: 'sipho', checks: { destination: true, origin: true, linked: true }, hospitalRef: 'HB-55120',
        history: [{ at: at(-1, '11:12'), who: 'Thandi M.', what: 'Patient accepted · move prepared' }, { at: at(0, '12:06'), who: 'Sipho K.', what: 'Hospital booking changed · HB-55120' }, { at: at(0, '12:22'), who: 'Sipho K.', what: 'Both ends verified · confirmed' }] },
      { id: 'M-1', caseId: 'CB-018', from: { sessionId: 'thu19', start: at(6, '09:00') }, to: { sessionId: 'wed', start: at(5, '12:00') }, state: 'prepared', acceptedAt: at(0, '13:40'), bookerId: 'sipho', checks: { destination: false, origin: false, linked: false },
        history: [{ at: at(0, '13:40'), who: 'Thandi M.', what: 'Patient accepted the Wednesday 12:00 offer · both places held' }] },
      { id: 'M-2', caseId: 'CB-021', from: { sessionId: 'fri20', start: at(7, '10:00') }, to: { sessionId: 'tue', start: at(4, '12:00') }, state: 'unknown', acceptedAt: at(0, '10:51'), submittedAt: at(0, '13:27'), bookerId: 'sipho', checks: { destination: true, origin: false, linked: false }, hospitalRef: 'HB-55131',
        history: [{ at: at(0, '10:51'), who: 'Nomsa Z.', what: 'Patient accepted · move prepared' }, { at: at(0, '13:27'), who: 'Sipho K.', what: 'Booking instruction submitted · HB-55131' }, { at: at(0, '13:58'), who: 'CaseBaton', what: 'No hospital reply after 30 minutes · outcome unknown' }] },
    ],
    calls: [
      { id: 'C-1', caseId: 'CB-016', purpose: 'confirmed_move', due: at(0, '14:30'), state: 'due', title: 'Call K.M. about Monday', context: 'Move confirmed 12:22 · both ends verified by Sipho K.', script: 'The hospital has confirmed your operation on Monday 16 March. Please arrive at 11:30. Your Thursday 19 March booking has been released.', attempts: [], moveId: 'M-3' },
      { id: 'C-2', caseId: 'CB-012', purpose: 'released', due: at(0, '16:00'), state: 'due', title: 'Call J.R. about the released booking', context: 'Monday 08:00 released Thursday 16:40 at the patient’s request', script: 'We have released your Monday operation as you asked. You keep your place on Dr Botha’s list, and the practice will call you to agree a new date.', attempts: [{ at: at(-1, '16:45'), by: 'Thandi M.', outcome: 'no_answer' }] },
    ],
    exceptions: [
      { id: 'E-1', sessionId: 'wed', row: 7, source: 'Y. Thomas · born 1951-04-02 · right eye · 11:15', problem: 'Date of birth differs from CB-038 (1951-02-04)', suggestion: 'CB-038', state: 'open' },
      { id: 'E-2', sessionId: 'wed', row: 9, source: 'Dr L. Botha · 12:45 · 30 min · no booking reference', problem: 'Row has no hospital booking reference', state: 'open' },
    ],
    register: [
      { id: 'R-1', sessionLabel: 'Wed 11 Mar · Theatre 2', day: -2, caseId: 'CB-001', outcome: 'completed', registerRef: 'REG-0311-01', episodeRef: 'EP-7710', ledgerRef: 'LG-30211', amountMinor: 1845000, finance: 'reconciled' },
      { id: 'R-2', sessionLabel: 'Wed 11 Mar · Theatre 2', day: -2, caseId: 'CB-002', outcome: 'completed', registerRef: 'REG-0311-02', episodeRef: 'EP-7711', ledgerRef: 'LG-30212', amountMinor: 1845000, finance: 'linked', note: 'Awaiting remittance' },
      { id: 'R-3', sessionLabel: 'Wed 11 Mar · Theatre 2', day: -2, caseId: 'CB-003', outcome: 'completed', registerRef: 'REG-0311-03', episodeRef: 'EP-7712', finance: 'pending', moved: 'Moved in from Fri 13 Mar 08:45' },
      { id: 'R-4', sessionLabel: 'Wed 11 Mar · Theatre 2', day: -2, caseId: 'CB-004', outcome: 'cancelled_day', registerRef: 'REG-0311-04', episodeRef: 'EP-7713', finance: 'reconciled', note: 'Cancelled on the day · no charge raised' },
      { id: 'R-5', sessionLabel: 'Wed 11 Mar · Theatre 2', day: -2, caseId: 'CB-005', outcome: 'completed', registerRef: 'REG-0311-05', episodeRef: 'EP-7714', finance: 'pending' },
      { id: 'R-6', sessionLabel: 'Thu 12 Mar · Theatre 2', day: -1, caseId: 'CB-006', outcome: 'completed', registerRef: 'REG-0312-01', episodeRef: 'EP-7720', finance: 'pending' },
      { id: 'R-7', sessionLabel: 'Thu 12 Mar · Theatre 2', day: -1, caseId: 'CB-007', outcome: 'completed', registerRef: 'REG-0312-02', episodeRef: 'EP-7721', ledgerRef: 'LG-30240', amountMinor: 1612000, finance: 'query', note: 'Remittance below the quoted tariff' },
      { id: 'R-8', sessionLabel: 'Thu 12 Mar · Theatre 2', day: -1, caseId: 'CB-008', outcome: 'not_recorded', episodeRef: 'EP-7722', finance: 'pending', note: 'No register entry received' },
      { id: 'R-9', sessionLabel: 'Thu 12 Mar · Theatre 2', day: -1, caseId: 'CB-009', outcome: 'completed', registerRef: 'REG-0312-04', episodeRef: 'EP-7723', finance: 'pending', moved: 'Filled a released opening' },
    ],
    dispositions: [
      { id: 'D-1', moveLabel: 'CB-016 moved to Mon 16 Mar', slotLabel: 'Thu 19 Mar · 09:45', state: 'pending', note: 'Former place released to the hospital at 12:22' },
      { id: 'D-2', moveLabel: 'CB-003 moved to Wed 11 Mar', slotLabel: 'Fri 13 Mar · 08:45', state: 'refilled', note: 'Refilled from the reserve list by CB-011' },
      { id: 'D-3', moveLabel: 'CB-009 filled an opening', slotLabel: 'Mon 23 Mar · 10:00', state: 'returned', note: 'Returned to the hospital; used by Theatre 4' },
    ],
    members,
    audit: [
      { at: at(0, '07:12'), who: 'Nomsa Z.', role: 'Theatre clerk', action: 'Signed in', object: 'Theatre 2' },
      { at: at(0, '09:14'), who: 'Anele D.', role: 'Practice coordinator', action: 'Accepted task', object: 'T-102 · CB-031' },
      { at: at(0, '10:51'), who: 'Nomsa Z.', role: 'Theatre clerk', action: 'Recorded offer accepted', object: 'CB-021 · Tue 12:00' },
      { at: at(0, '11:31'), who: 'Joseph T.', role: 'Pharmacy and stock', action: 'Recorded lens reserved', object: 'CB-015 · SR-618' },
      { at: at(0, '12:06'), who: 'Sipho K.', role: 'Hospital booker', action: 'Changed hospital booking', object: 'CB-016 · HB-55120' },
      { at: at(0, '12:22'), who: 'Sipho K.', role: 'Hospital booker', action: 'Confirmed move', object: 'M-3 · CB-016' },
      { at: at(0, '13:27'), who: 'Sipho K.', role: 'Hospital booker', action: 'Submitted booking instruction', object: 'M-2 · CB-021' },
      { at: at(0, '13:40'), who: 'Thandi M.', role: 'Theatre clerk', action: 'Recorded offer accepted', object: 'CB-018 · Wed 12:00' },
      { at: at(0, '13:52'), who: 'Thandi M.', role: 'Theatre clerk', action: 'Reported release', object: 'Tue 17 Mar 11:15' },
      { at: at(0, '14:08'), who: 'Hospital list import', role: 'Connector', action: 'Published list version 11', object: 'Wed 18 Mar · Theatre 2' },
    ],
    overrides: [
      { id: 'OV-1', at: at(-1, '15:20'), by: 'Nomsa Z.', opening: 'Wed 18 Mar · 12:00', chosen: 'CB-018 · rank 2', skipped: 'CB-017 · rank 1', reason: 'CB-017 asked not to be offered dates before 23 March (call recorded 10 Mar 11:02).', state: 'open' },
      { id: 'OV-2', at: at(-8, '10:05'), by: 'Thandi M.', opening: 'Thu 5 Mar · 09:00', chosen: 'CB-009 · rank 3', skipped: 'CB-005, CB-006 · ranks 1–2', reason: 'Both patients unreachable after two attempts each before the latest safe offer time.', state: 'accepted', reviewNote: 'Attempts verified in the call log. — Lerato N.' },
    ],
    duty: [
      { id: 'D1', duty: 'Duty coordinator', staff: 'thandi', until: 'Today 18:00' },
      { id: 'D2', duty: 'Duty booker', staff: 'sipho', until: 'Today 18:00' },
      { id: 'D3', duty: 'Clinical lead on call', staff: 'botha', until: 'Mon 07:00' },
      { id: 'D4', duty: 'Weekend coordinator', staff: 'nomsa', until: 'Sat 07:00 – 13:00' },
    ],
    handover: 'M-2 (CB-021) has no hospital reply. Both places are held. Sipho is checking the hospital record before 15:00. Do not call W.S. until the move is confirmed.',
  };
}
