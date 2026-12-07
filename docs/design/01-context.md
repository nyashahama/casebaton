# 01 Context, boundary and constraints

## Current situation

**Who is involved at a typical South African private eye or day hospital (1–5 operating rooms, recurring elective cataract lists)**

| Person | Goal | How they do it today |
| --- | --- | --- |
| Theatre clerk / coordinator | Keep the theatre list full and patients informed | Works across the hospital booking diary, emails, spreadsheets and phone calls; chases missing authorisations and special-lens confirmations manually |
| Theatre manager / lead | Ensure every slot has room, team, kit and safe handovers | Reviews cancellations ad hoc; has no single view linking released time, displaced-patient follow-up and confirmed replacement readiness |
| Named hospital booker | Change the official hospital list accurately | Enters booking moves directly in the hospital scheduler; if a screen disconnects or two clerks call different patients, double-bookings or dropped slots happen silently |
| Practice coordinator / funding liaison | Secure date-, facility- and provider-specific medical scheme approval | Calls schemes or checks portals against spreadsheets; a surgeon or date change on the hospital list can silently invalidate approval |
| Surgeon & anaesthetist | Confirm intended procedure, side, priority and clinical fitness | Attest in separate clinical notes; list-entry typos (wrong eye or procedure) risk late detection |
| Pharmacy / theatre stock | Ensure the clinician-specified IOL/lens is on hand for the operating date | Tracks special-lens orders separately from last-minute booking moves |
| Finance & operations reviewer | Know whether scheduling effort actually increased completed operations and margin | Sees headline booking changes, not vacated-slot chains or settled collections less reversals |
| Patient or verified delegate | Know their true surgery date and choose freely whether to take an earlier place | Receives ad hoc phone calls; risks confusion between a provisional offer and a confirmed booking |

A South African private hospital clerk specification explicitly assigns the booking diary,
changes and patient communications to this role, and Sandton Eye Clinic lists funding,
theatre time, special-lens delivery and patient availability among the dependencies for
cataract surgery ([sources.md](sources.md#south-african-operating-context)).

**Existing systems:** a hospital patient administration / theatre diary system (official
bookings, rooms, rosters); separate clinical records at affiliated ophthalmic practices;
medical scheme authorisation portals (e.g., Discovery, GEMS); an operating theatre register;
and a hospital billing/finance ledger. Readiness facts, offers, displaced-patient follow-ups
and vacated-slot outcomes are tracked nowhere consistently.

**Problems to remove:** late-discovered funding or lens blockers, wasted short-notice
cancellations, double-offered slots and lost acknowledgements when moving a booking,
patients mistakenly told a provisional date is confirmed, displaced patients falling through
the cracks, and misleading metrics that count a moved date as an additional operation.

## Baseline

Starting numbers at a candidate hospital are unknown until Slice 0 measures them
([04-feasibility.md](04-feasibility.md#evaluation-and-baseline-method)). Public
cancellation studies cannot establish a specific private facility's recoverable volume.

| Metric | Definition | Source | Method |
| --- | --- | --- | --- |
| Completed operations per staffed session | Distinct reconciled register procedures ÷ eligible staffed sessions (incl. zero-completion sessions) | Operative register + staffed roster | Reconstruct 8 consecutive weeks of eligible lists; audit a sample against hospital source |
| Usable cancellation yield | Cancelled/deferred bookings known early enough with verified staffed time & funded reserve | Booking revisions + release log | Measure elapsed notice window before operating time and whether existing team already filled it |
| Patient waiting time | Days from decision-to-operate / waiting-list entry to verified operation | Waiting list + operative register | Cohort defined at entry; report censored waits and missing dates separately |
| Displaced-patient delay | Elapsed days from original cancelled booking to eventual verified operation | Releases + operative register | Follow every displaced patient, including outside the observation window |
| Coordinator effort & disruption | Staff minutes per list, extra calls, overtime, overruns, failed contacts | Staff time log + call log | 2-week observation alongside normal coordinator tools |
| Marginal facility contribution | Reconciled facility collections less consumables, lens, incremental staffing and service cost | Finance ledger (after settlement lag) | Excludes separate surgeon fee; includes partial/full reversals |

Method and anonymised aggregates are recorded in the facility's baseline dossier during
Slice 0. Raw patient and commercial hospital records stay in restricted site storage.

## System boundary

![Patients, clinical teams, funders and outcome records supply different evidence to CaseBaton. The named booker changes the official list.](../diagrams/context.svg "The booker changes the official list. The dashed path becomes available only when the hospital has qualified an adapter. Arrows into CaseBaton identify who supplies each fact. Staff can record that evidence manually.")

```text
               ┌──────────────────────── CaseBaton owns ─────────────────────────┐
  Staff upload │ facility worklists · scoped readiness & funding attestations    │
  hospital     │ 5-field work tasks · reserve permissions · staffed openings     │
  lists &      │ single-winner offers · PG person/resource claims · move intents │
  witnesses ──▶│ dual-end readback · contact holds & logs · cohorts & audit      │
               └───────▲───────────────▲───────────────────▲──────────────────┬──┘
    staff control      │               │ manual readback   │ OIDC + PKCE      │ plain-text
    every hospital     │               │ (adapter later)   │ + MFA (acr)      │ no-PII email
    write, clinical    │               ▼                   ▼                  ▼
    attestation &   ┌──┴────────┐  ┌──────────────┐   ┌──────────┐      ┌──────────┐
    patient call    │ Hospital  │  │ Hospital     │   │ Hospital │      │ SMTP     │
                    │ staff &   │─▶│ scheduler,   │   │ OIDC IdP │      │ mail     │
                    │ practices │  │ register &   │   └──────────┘      │ provider │
                    └───────────┘  │ ledger       │                     └──────────┘
                                   └──────────────┘
```

| Area | Owner | Notes |
| --- | --- | --- |
| Official theatre bookings, rooms, staffed capacity & changes | Hospital scheduler & theatre lead | CaseBaton holds versioned observations only; hospital acceptance must be read back |
| Intended procedure, side, priority, clinical fitness & consent | Clinical teams (surgeon, anaesthetist) | CaseBaton stores scoped attestations with verifier identity; never derives fitness from forms |
| Medical scheme cover & facility financial decisions | Medical scheme / facility finance authority | Staff verify and record date-, facility-, plan- and provider-scoped references |
| Reserve opt-in & individual offer acceptance | Patient or verified delegate | Captured through a staffed verified channel; decline never penalises ordinary queue order |
| Work ownership, tasks, offers, claims, move intents, journal & audit | CaseBaton | Durable local decisions and crash-/restore-safe evidence of external effects |
| Actual completed operations & settled revenue | Operating register & financial ledger | Linked by reviewed epoch references; a move never counts as a completed operation |
| Staff identity & MFA | Hospital-approved OIDC provider | Matched on `(issuer, subject)` + required `acr`; CaseBaton stores no staff passwords |

**Information crossing the boundary**

| Flow | Direction | Form | Release |
| --- | --- | --- | --- |
| Theatre operating lists (full snapshots) | Hospital → CaseBaton | Staff-uploaded CSV + SHA-256 JSON manifest (`POST /imports`) | R0 |
| Verified session, patient, case, waiting & booking intake | Hospital → CaseBaton | Authenticated staff commands (`/sources/{source}/*`) | R0 |
| Readiness, funding, register, finance & slot witnesses | Staff / Practices → CaseBaton | Scoped JSON commands with opaque `*Ref` pointers | R0–R1 |
| Booking change instructions | CaseBaton → Named hospital booker | One-time JSON/UI handoff backed by write-once journal marker | R1 |
| Hospital dual-end readback | Hospital → CaseBaton | Verified staff observation of both origin and destination | R1 |
| Electronic booking writes & readback | CaseBaton ↔ Hospital scheduler | Qualified atomic adapter (feature-flagged per site) | Later |
| Staff authentication & invitations | CaseBaton ↔ OIDC IdP / SMTP | HTTPS OIDC Authorization Code + PKCE + MFA; TLS/STARTTLS email | R0 |

## Releases

| Release | Contents | Leaves out |
| --- | --- | --- |
| **R0: Read-only shadow** (first live hospital mode; initial `site_control` defaults) | Provisioned single facility; OIDC + MFA sign-in; staff administration & audit; verified intake; full-session CSV list uploads (`imports_enabled = true`); source issues & identity-link replacement; clinical list mismatch review; funding & clinical/anaesthesia/resource readiness tracking; released-booking follow-up; register, finance & cohort reporting. All live booking, offer, contact and export switches start `false`. | Live offers, hospital booking handoffs, patient contact instructions, restricted exports |
| **R1: Supervised single-facility operation** | R0 + staffed opening approval & withdrawal; patient reserve permissions; candidate screening & dual-control priority departures; single-winner expiring offers with PostgreSQL claims; staff-mediated move submission, independent journal-marked one-time handoff and dual-end readback reconciliation; hold-gated patient contact; shift duty & handover; post-restore recovery fencing; restricted case exports (when retention rule active). Enabled per switch via signed `set_site_controls.sql`. | Electronic hospital booking adapter, patient portal, cross-facility pooling, multi-specialty policies |
| **Later** | Qualified electronic hospital booking adapter (`booking_mode = 'adapter_mediated'`); read-only FHIR R4 observation ingestion; additional surgical specialties under versioned clinical policies; multi-facility group deployments with explicit legal/identity linkage | — |

## Constraints

| Constraint | Value | Consequence |
| --- | --- | --- |
| First-release clinical scope | Adult elective cataract surgery at one private hospital and its affiliated practices | One case = one procedure + one eye (`left`/`right`); second eye is a distinct case; emergencies remain outside CaseBaton |
| Single-facility process isolation | One `casebaton-staff` binary serves exactly one facility UUID, listening on loopback behind Caddy | Zero cross-facility memory sharing; Postgres forced RLS enforces a second isolation wall |
| Pinned toolchain & zero runtime bloat | Go 1.26.11 (`CGO_ENABLED=0`, 3 direct modules), PostgreSQL 18.6 (`btree_gist`), React 19 + Vite 8 embedded via `embed.FS`, Python 3.14 (`Markdown` only) | Single distroless container + Postgres Unix socket; reproducible builds on Ubuntu 26.04 |
| No patient data in logs, emails, URLs or browser storage | Opaque `*Ref` fields; zero `localStorage`/`sessionStorage` patient data in live mode; `Cache-Control: no-store`; SQLSTATE-only error logs | Protects POPIA special personal information across shared hospital workstations |
| Legal & regulatory (South Africa) | POPIA (ss. 10, 13–14, 19–24, 26–32, 57, 71–72), final Health Information Regulations GN 7198 (commenced 6 March 2026), National Health Act (ss. 6–8, 13–17), OHSC theatre inspection standards, SAHPRA SaMD boundary | CaseBaton coordinates human attestations; it makes no clinical judgement, automated patient-affecting decision (s. 71) or clinical diagnosis |
| External hospital autonomy | External hospital staff can edit the list at any time outside CaseBaton | Every booking change requires dual-end readback; lost replies keep local claims locked indefinitely |

## Resolving conflicts

- **Decision owner:** the site's clinical/operations sponsor owns clinical and facility-policy
  decisions; the repository/product owner owns software architecture decisions and records
  expensive-to-reverse choices as ADRs in [05-architecture.md](05-architecture.md#decision-records).
- **Priority order when goals collide:** (1) patient & clinical safety (never double-book,
  never strand a patient, never relay an unconfirmed date, never bypass clinical authority),
  (2) data integrity, tenant isolation & POPIA compliance, (3) honest outcome measurement
  (never inflate throughput claims), (4) schedule / rollout date, (5) feature scope.
- Example: if a hospital cannot supply reliable dual-end readback proof before a target
  go-live date, `booking_enabled` stays `false` and the site runs `R0` readiness-only
  operation rather than relaxing reconciliation guards.
