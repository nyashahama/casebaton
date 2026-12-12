# 09 User interaction

See [17-frontend.md](17-frontend.md) for the exact `workspace/` 9-role router tree,
`staffweb/` `/staff` routes, demo-vs-live data architecture, DST-safe facility wall-clock
inputs, and design-system tokens.

## Principles for hospital workstations

- **Never hide source age or uncertainty:** every list and case shows its published revision,
  source observation timestamp (in facility time), and any active hold or stale banner.
- **Zero patient data left on shared terminals:** live workspaces hold protected records in
  React memory only (`Cache-Control: no-store`, zero `localStorage`/`sessionStorage` patient
  fields), revalidate on window `focus`, `pageshow`, `visibilitychange` and every 30 s, and
  scrub the screen instantly on logout or grant revocation.
- **Explicit, deliberate commands:** navigation and focus refresh only read state. Every
  write carries `If-Match` and `Idempotency-Key`; a stale save (`412`) reloads and shows
  what changed before allowing a fresh confirmation; a lost reply offers explicit receipt
  recovery without double-submitting.
- **No dead-end buttons and no colour-only status:** navigation items and actions filter to
  the actor's live `grants`; every warning or state badge pairs colour with text and shape.
- **Accessible across roles and patients:** keyboard-navigable (skip links, native `<dialog>`,
  visible focus rings), zero horizontal overflow from 390 px to 1440 px, WCAG 2.2 AA;
  patients never need a portal account and communicate over a staffed verified phone or
  in-person channel in their preferred language.

## Role workspaces (`workspace/`, served at `/`)

One role workspace per hospital discipline; staff holding multiple roles switch cleanly via
the workspace switcher (`UserMenu`), and direct URL access to an unauthorized workspace
redirects back to their home role.

| Workspace & route | Role | Discover | Complete | Recognise success | Recover from a mistake |
| --- | --- | --- | --- | --- | --- |
| **Theatre clerk** (`/clerk`) | `theatre_clerk` | Landing `Today` + sidebar: `Worklist`, `Openings`, `Moves`, `Calls`, `Theatre lists`, `Import list`, `Intake`, `Exceptions`, `Reserve`, `Reviews` | Upload CSV lists; register intake; record reserve opt-ins; screen candidates & place one expiring offer; record responses; authorise & witness patient calls | Published revision chip updates; offer shows live expiry countdown; call outcome logged | Rejected CSV highlights exact row/field while prior revision stays live; lost upload reply recovers via `/command-receipt` |
| **Theatre manager** (`/manager`) | `theatre_lead` | `Decisions`, `Releases`, `Duty`, `Reviews`, `Reports`, `Register`, `Worklist`, `Exceptions`, `Lists`, `Moves` | Record displaced follow-up; approve/withdraw staffed openings; assign duty & handover; decide priority departures (dual control); run reports | Opening flips to `staffed`; departure decision shows reviewer & note | Withdrawing an opening atomically closes open offers and flags submitted moves; handover `412` forces reload |
| **Hospital booker** (`/booker`) | `hospital_booker` | `Booking queue`, `History`, `Lists` | Submit prepared moves; request one-time journal-marked handoff; execute in hospital system; record dual-end readback (`confirmed`/`not_applied`/`unknown`/`conflict`) | Move badge flips to `confirmed` and opening marks `filled`; claims clear | Lost reply or refresh shows **Verify hospital record** (never replays instruction); `unknown`/`conflict` stays pinned across shifts |
| **Practice / funding** (`/practice`) | `funding_liaison` | `Inbox`, `Patients`, `Resolved` | Open assigned funding task; verify scheme approval for facility, plan, surgeon, procedure, eye & local date; save evidence | Task moves to `Resolved`; case displays `Funding verified for <date>` (clerk never sees restricted scheme ref) | Stale surgeon/date save returns `412` → `Review updated booking`; lost save recovers via `Recover funding receipt`; wrong-date approval records evidence while keeping task open |
| **Surgeon** (`/surgeon`) | `surgeon` | `Inbox`, `Lists`, `Patients` | Attest `clinical` readiness; confirm corrected `bookingObservationId` on `clinical_list_review` mismatches | Task resolves; readiness badge updates | Adverse attestation (`withdrawn`/`denied`) immediately invalidates readiness and blocks offers |
| **Anaesthetist** (`/anaesthetist`) | `anaesthetist` | `Inbox`, `Lists` | Attest `anaesthesia` readiness scoped to procedure, side, surgeon & dates | Readiness pill shows verified with verifier & timestamp | Updated booking scope automatically reopens expired/mismatched check |
| **Pharmacy & stock** (`/pharmacy`) | `pharmacy` | `Requests`, `Lens schedule` | Verify special IOL/lens & resource availability for assigned case & interval | Resource check verified against case ref (clinical notes restricted) | Room or date change reopens resource task automatically |
| **Finance** (`/finance`) | `finance_reviewer` | `Reconciliation`, `Former slots`, `Reports` | Record collections, costs, partial/full reversals & settlements; trace vacated-slot dispositions; raise/answer finance queries; inspect suppressed reports | Settlement date & net minor-unit totals update; slot disposition chained | Reversal exceeding remaining balance rejected; closed query immutable |
| **Site admin** (`/admin`) | `site_administrator` | `Members`, `Audit`, `Connectors` | Invite staff by email; assign/remove role bundles; suspend/restore accounts; edit profiles; inspect newest-first audit trail | Invited member receives zero-PII email; suspended member immediately loses active sessions | Self-role edit / self-suspension blocked (`403 own_membership`); invitation can be withdrawn before acceptance |

### During a shift

- **Today** for clerks and **Decisions** for managers separate the next actions from replies that someone else owes. A team view appears when other visible team tasks exist. A hold names the affected case and sits above the queue.
- Selecting a row opens a review. It cannot save, approve or authorise a call. The clock uses the facility time zone. The source timestamp and last successful work refresh have separate labels.
- A provisional offer replaces the open time in the queue. After acceptance the place stays held until hospital readback. A reopened instruction with uncertain delivery directs the booker to verify both places in the hospital record.
- Intake, checks, booking and register links keep the selected case. A register entry can refer to a confirmed move for the same case and session. The register still requires its own witnessed outcome.
- After an interrupted evidence or handover save, use **Check saved result**. A changed booking forces a fresh review of the current details, including any provider or date change.

### Legacy clerk & liaison screens (`staffweb/`, served at `/staff`)

Retained for the minimal upload-and-funding rehearsal workflow (`/staff` worklist,
`/staff/upload`, `/staff/cases/$caseId`), sharing the exact same `/v1` API, `If-Match`,
`Idempotency-Key` and receipt-recovery rules.

## Key screen layouts

### Coordinator worklist (`/clerk/worklist` & `/staff`)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ CaseBaton · F1 (Africa/Johannesburg)       [Search case ref]   Clerk · 09:15 │
├──────────────────────────────────────────────────────────────────────────────┤
│ Session S11 · Monday 11 Jan 2027 · Published Rev 9 (1 row) · Source 10:00    │
│ Status: CURRENT  [Outstanding ▾] [All]                     [Upload list]     │
├──────────────┬───────────┬────────────┬────────────────────┬─────────────────┤
│ Case / Book  │ Procedure │ Funding    │ Task & owner       │ Due (local)     │
├──────────────┼───────────┼────────────┼────────────────────┼─────────────────┤
│ D / B17 (v4) │ CATARACT  │ ● Needs    │ T1 · open          │ Fri 08 Jan      │
│              │ left      │   check    │ funding-liaison    │ 13:00   [Open]  │
└──────────────┴───────────┴────────────┴────────────────────┴─────────────────┘
```

### Funding stale-save & lost-reply recovery (`/practice/tasks/{id}` & `/staff/cases/{id}`)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ ⚠ The booking changed. Review the current provider before saving.  (HTTP 412)│
│   Previous form: DR4 (v3)  →  Current list (Rev 9): DR5 (v4)                 │
│   [ Review updated booking ]                                                 │
├──────────────────────────────────────────────────────────────────────────────┤
│ Case D · Booking B17 · Mon 11 Jan 08:00–08:40 · Surgeon: DR5 · Plan A        │
│ Issuer: [ SCHEME1       ]  Source ref: [ APP-91            ]                 │
│ Valid:  [ 2027-01-11 ] to [ 2027-01-11 ]   Observed: [ 2027-01-07 11:00 ]    │
│ [ Save funding verification ]     (if reply drops → [ Recover receipt ])     │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Dual-end move reconciliation (`/booker` & `/clerk/moves/{id}`)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Move M7 · State: UNKNOWN (claims held — no expiry) · Op key: OP7             │
│ Owner: Booker Sipho · Submitted: Fri 08 Jan 11:05 · Journal marker: verified │
├──────────────────────────────────┬───────────────────────────────────────────┤
│ ORIGIN (expected: B on Wed 13)   │ DESTINATION (expected: Mon 11 08:00–08:40)│
│ Session S13 · OR-1 · DR5         │ Session S11 · OR-1 · DR5                  │
│ Readback: [ released ▾ ]         │ Readback: [ booked ▾ ]                    │
│ Ref: [ HOSP-WED-991          ]   │ Ref: [ HOSP-MON-442                 ]     │
├──────────────────────────────────┴───────────────────────────────────────────┤
│ Outcome: (•) Confirmed  ( ) Not applied  ( ) Unknown  ( ) Conflict           │
│ Finality ref: [ HOSP-AUDIT-8812 ]           [ Record dual-end readback ]     │
└──────────────────────────────────────────────────────────────────────────────┘
```

## UI states

| State | Treatment |
| --- | --- |
| Empty: no list published (`publishedRevision == null`) | Show **"No list published"** (distinct from zero-row list) with link to `Import list` for importers |
| Empty: published list with zero rows (`publishedRowCount == 0`) | Show **"Published list has no rows"** alongside any open `missing_booking` source issues |
| Empty: populated list with zero matching tasks | Show **"No outstanding tasks in this view"** (and keep published revision & source timestamp visible) |
| Stale source (`sourceStatus == "stale"` or > 12 h) | Persistent warning banner naming source age & owner; affected write buttons explain why blocked |
| Disputed source (`sourceStatus == "needs_review"`) | Show hold reason & owner; reading/routing allowed, funding/offer confirmation blocked |
| Stale version (`412 version_changed`) | Preserve zero stale writes; banner explains what moved on with one-click reload |
| Interrupted command (network drop / `5xx`) | Lock duplicate submit; preserve `Idempotency-Key` in memory; offer explicit **Recover receipt** (`GET /command-receipt`) |
| Lost instruction reply (`issue_booking_instruction` / `authorise_patient_contact`) | Show **"Verify hospital record"** / **"Verify contact record"** with operation key; never replay one-time instruction |
| Effects fenced (`409 effects_fenced`) | Banner announces post-restore recovery fence; link supervisors to `/recovery` |
| Access revoked / session ended (`401` / `403`) | Scrub restricted fields and evidence references from DOM immediately; display `"Your session has ended"` with top-level `/auth/login` link (never silent auto-SSO loop on sign-out) |
| Validation (`422 requirements_unmet`) | Inline plain-language reason + accountable owner (e.g., `funding_observation_stale`, `source_issue`); focus shifts to banner |

## Usability test and synthetic rehearsal (Slice 1)

Automated in `make test-staff-browser` (`workspace/test/shift.mjs`, `workspace/test/live.mjs` and `staffweb/test/rehearsal.mjs`)
and run live with hospital staff before Slice 2:

- **Two-staff rehearsal (Clerk + Funding Liaison, starting at Rev 7 published):**
  1. Clerk submits Rev 8 (bad `endsAt` on row 2), refreshes, names Rev 7 as still live, identifies record 2 and escalates.
  2. Clerk publishes Rev 9 (`DR4` → `DR5`); Liaison attempts to save the open Rev 7 form, observes `412`, reloads `DR5`, and saves `APP-91` while the HTTP reply is dropped after commit.
  3. Liaison recovers the receipt (`Recover funding receipt`), reloads Case D, and verifies single evidence `E2` and single closure; Clerk confirms verified Monday cover without seeing `APP-91`; Liaison's grant is revoked and restricted fields scrub immediately on focus.
  4. Liaison tests an expired observation (`422`) and names who can re-verify it.
- **Additional Slice 1 checks:** keyboard-only pass; 390 px mobile & 1440 px desktop; two
  synthetic patients with identical names & DOBs, shared phone, decline, post-accept
  withdrawal, and low-vision / non-English patient wording verification.
- **Pass criteria:** authorised staff name the exact live revision and safe next action
  unaided; patients explain provisional vs confirmed dates and decline without fear of
  losing their original date; zero restricted references leak to unprivileged roles.
