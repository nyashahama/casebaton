# 06 Data

The three identifiers people are most likely to confuse are the **patient** (`person.id`),
the **intended operation** (`operative_case.id`) and its **hospital appointment**
(`booking.id`). CaseBaton keeps all three distinct. A patient may need both eyes treated
(two separate operative cases). One planned operation can move dates several times, and a
hospital may issue a new booking number each time while `operative_case.id` stays fixed.

## Conventions

- **Schema & isolation:** every application object lives in schema `casebaton` (plus
  `public.schema_migrations` for the migrator ledger and `btree_gist` in `public`). Every
  facility-owned table carries `facility_id uuid NOT NULL` as the leading primary-key and
  composite foreign-key column, with `ENABLE` + `FORCE ROW LEVEL SECURITY` comparing
  against `current_facility()` (`nullif(current_setting('app.facility', true), '')::uuid`).
- **Identifiers:** UUID primary keys (`DEFAULT gen_random_uuid()`). Opaque external
  references use domain `nonblank` (`text CHECK (btrim(VALUE) <> '')`).
- **Optimistic concurrency:** mutable workflow tables carry `version bigint/integer NOT NULL
  DEFAULT 1 CHECK (version > 0)` advanced by triggers (`advance_version()` / `prepare_task_change()`)
  or explicit CAS guards. Source revisions are stored separately in `source_observation.native_revision`.
- **Time & intervals:** all instants are `timestamptz` stored in UTC and displayed in
  `facility.timezone` (pilot `Africa/Johannesburg`). Calendar coverage and ledger dates use
  `date` / `daterange`. Every staffed interval is `tstzrange` checked by `finite_slot()`
  (non-empty, finite, half-open `[start, end)`).
- **Money:** `amount_minor bigint NOT NULL CHECK (amount_minor <> 0)` with 3-letter ISO
  `currency` (`^[A-Z]{3}$`); never floating point.
- **Immutability:** 41 history/evidence/receipt/audit tables have `BEFORE UPDATE OR DELETE`
  triggers (`keep_history` → `reject_change()`, SQLSTATE `55000`); `opening`, `offer`,
  `booking_move`, `offer_person_claim`, `offer_resource_claim`, and `delivery_attempt` also
  block `DELETE`.

## Records (80 tables and 2 views across migrations `001`–`023`)

| Domain group | Tables / views | Identity & key constraints | Authoritative source |
| --- | --- | --- | --- |
| **Facility, staff & policy** (13) | `facility`, `staff`, `staff_profile`, `staff_invitation`, `staff_session`, `staff_login_challenge`, `staff_grant`, `site_policy`, `site_control`, `practice`, `facility_resource`, `duty_assignment`, `handover_note` | `(facility_id, issuer, subject)` unique on `staff`; `one_open_invitation` on lowercase email; `site_policy(facility_id, revision)` unique; `site_control` 1 row/facility | Hospital IdP (identity), facility administration (grants, policy, switches) |
| **Sources, lists & identity** (10) | `source_system`, `source_epoch`, `source_observation`, `source_entity`, `identity_link_revision`, `theatre_session`, `roster_import`, `roster_upload`, `booking`, `booking_observation`, `source_issue` *(11)* | `one_active_epoch` per source; `source_entity(facility, epoch, kind, issuer, key)` unique; `import_file_identity` & `import_revision_identity` partial unique; `one_missing_booking` partial unique | Hospital list & identity owners; CaseBaton holds immutable dated snapshots |
| **Cases & readiness** (8 + 1 view) | `person`, `operative_case`, `case_revision`, `case_assignment`, `funding_authority`, `readiness_evidence`, `work_task`, `task_revision`, view `funding_worklist` | `work_task` 5-field immutable key `(facility_id, case_id, requirement_kind, context_kind, context_id)` unique across all states; `active_assignment` partial unique; `readiness_evidence` supersedes chain | Clinicians, funding liaisons & pharmacy attestations |
| **Openings, offers & moves** (17 + 1 view) | `reserve_permission`, `booking_endpoint`, `capacity_release`, `opening`, `eligibility_decision`, `eligibility_evidence`, `offer_pause`, `priority_departure`, `offer`, `offer_response`, `offer_person_claim`, `offer_resource_claim`, `booking_move`, `move_attempt`, `effect_marker_reference`, `move_handoff`, `move_reconciliation`, view `opening_review` | `offer_one_enforcing_claim_per_person` unique; `offer_resource_claim` `EXCLUDE USING gist (facility_id WITH =, resource_kind WITH =, resource_id WITH =, slot WITH &&) WHERE (released_at IS NULL)`; one `booking_move` per accepted `offer`; `one_live_departure` partial unique | CaseBaton (claims/intents); hospital (booking outcome via dual-end readback); independent journal (effect markers) |
| **Patient contact** (4) | `contact_hold`, `contact_hold_release`, `contact_attempt`, `contact_outcome` | `contact_attempt` FK to `effect_marker_reference`; `contact_outcome` requires `next_review_at` + `follow_up_task_id` on failed/ambiguous calls | Verified staff contact witnesses + independent journal |
| **Outcomes, finance & reports** (12) | `operative_register_entry`, `operative_register_revision`, `case_displacement`, `slot_disposition`, `finance_posting`, `finance_reversal_balance`, `finance_settlement`, `finance_query`, `reporting_cohort`, `reporting_cohort_session`, `reporting_cohort_case`, `report_run`, `report_measure` *(13)* | `operative_register_entry(facility, epoch, namespace, operation_ref)` unique; `finance_reversal_balance.remaining_minor >= 0`; `reporting_cohort.defined_at < analysis_cutoff_at`; `report_run` chained revisions | Operative register & finance ledger; frozen reporting cohorts |
| **Delivery, audit & governance** (12) | `command_receipt`, `audit_event`, `inbox_event`, `outbox_event`, `delivery_attempt`, `outcome_discrepancy`, `restricted_export`, `retention_rule`, `rights_request`, `legal_hold`, `erasure_suppression`, `release_record`, `recovery_gate`, `recovery_review` *(14)* | `command_receipt(facility, principal, operation, idempotency_key)` unique; `inbox_event(facility, source, consumer, event_key)` unique; `recovery_gate(facility, generation)` PK | CaseBaton transactional governance + hospital information officer |

*(Exact count: 13 + 11 + 8 + 17 + 4 + 13 + 14 = **80 tables** + **2 views** `funding_worklist` and `opening_review`, plus **71 functions** across `db/migrations/001`–`023`.)*

## Entity relationships

![A patient’s operative case links to readiness evidence, bookings and offers. Accepting an offer creates a move. Register and ledger entries track what happened afterwards.](../diagrams/records.svg "A booking number can change when surgery moves. The operative case still identifies the procedure and side. Follow the dashed line from the move to see where staff account for both affected slots.")

```mermaid
erDiagram
  facility ||--o{ staff : employs
  facility ||--o{ site_policy : governs
  facility ||--|| site_control : switches
  facility ||--o{ source_system : reads
  source_system ||--o{ source_epoch : versions
  source_system ||--o{ theatre_session : schedules
  theatre_session ||--o{ roster_import : publishes
  roster_import ||--o| roster_upload : stores_csv
  roster_import ||--o{ booking_observation : stages

  facility ||--o{ person : scopes
  person ||--o{ operative_case : plans
  operative_case ||--o{ case_revision : snapshots
  operative_case ||--o{ booking : schedules_as
  booking ||--o{ booking_observation : observes
  operative_case ||--o{ readiness_evidence : proves
  operative_case ||--o{ work_task : tracks
  work_task ||--o{ task_revision : audits
  operative_case ||--o{ reserve_permission : opts_in

  booking_endpoint ||--o{ capacity_release : releases
  capacity_release ||--o| opening : creates
  opening ||--o{ offer : proposes
  opening ||--o{ priority_departure : requests_override
  offer ||--o| offer_response : answers
  offer ||--o| offer_person_claim : locks_person
  offer ||--o{ offer_resource_claim : locks_resources_gist
  offer ||--o| booking_move : becomes
  booking_move ||--o| move_attempt : commits
  move_attempt ||--o| move_handoff : issues_once
  effect_marker_reference ||--o| move_handoff : fences_booking
  effect_marker_reference ||--o| contact_attempt : fences_contact
  booking_move ||--o{ move_reconciliation : reads_back
  booking_move ||--o{ contact_attempt : notifies
  contact_attempt ||--o{ contact_outcome : records

  operative_case ||--o{ operative_register_entry : completes_as
  operative_register_entry ||--o{ operative_register_revision : corrects
  booking_move ||--o{ slot_disposition : traces_slots
  operative_case ||--o{ finance_posting : bills
  finance_posting ||--o| finance_settlement : settles
  reporting_cohort ||--o{ report_run : evaluates
  report_run ||--o{ report_measure : reports
```

## PostgreSQL 18 schema guarantees

**The authoritative DDL lives in `db/migrations/001`–`023` + [db/grant_runtime.sql](../../db/grant_runtime.sql).**
Verified on every `make test` by `tools/check_schema.py` (6 SQL test suites in `db/tests/`,
two-client races in `tools/schema_races.py`, `pg_dump -Fc` / `pg_restore` with per-table
SHA-256 checksum parity), `tools/check_claims.py`, and `TestQueriesMatchSchema` (preparing
≥ 250 Go queries as `casebaton_app`).

Key invariants enforced in PostgreSQL:

- **Facility-consistent foreign keys & forced RLS:** every child references its parent via
  `(facility_id, id)` so cross-facility links fail at the constraint layer even before RLS.
  All 80 tables enable and `FORCE ROW LEVEL SECURITY` with `current_facility()`; without
  `app.facility` set in the transaction, every query returns zero rows (fails closed).
- **Atomic claim acquisition & overlap exclusion (`003`):** `offer_claim_acquisition`
  inserts `offer_person_claim` (partial `UNIQUE` index) and `offer_resource_claim`
  (`btree_gist EXCLUDE` on `(facility_id, resource_kind, resource_id, slot) WHERE released_at IS NULL`)
  in deterministic `(resource.kind, resource.id, slot, endpoint.id)` lock order. Claims
  cannot be deleted or released until the offer or move reaches a valid terminal state.
- **Deferred acceptance/submission integrity (`003`):** `CONSTRAINT TRIGGER offer_acceptance_creates_move`
  (`DEFERRABLE INITIALLY DEFERRED`) guarantees an accepted offer can never commit without a
  prepared `booking_move`; `booking_move_submission_attempt` guarantees `submitted` never
  commits without `move_attempt`.
- **Dual-end readback & arrangement consistency (`003`, `014`):** `check_move_readback()`
  and `check_move_arrangement()` prevent terminal reconciliation unless both endpoints match
  scope, timestamps postdate submission, and `has_other_current_booking()` finds no
  contradictory active booking for the case.
- **Read-time evidence freshness (`005`, `009`, `015`, `019`):** `funding_applies()`,
  `effective_task_state()`, `clinical_list_review_ready()` and view `opening_review`
  (`security_invoker = true`) recompute source age, policy revision, supersedes chains and
  open `source_issue` holds on read, so expired proof immediately reads as `open` / stale.
- **Least-privilege `SECURITY DEFINER` helpers (`006`–`023`):** the runtime role cannot
  directly edit `staff`, `staff_grant`, `site_policy`, `site_control`, `source_epoch` or
  `theatre_session.published_import_id`. Narrow `SECURITY DEFINER` functions
  (`staff_allowed`, `require_site_action`, `lock_import_session`, `lock_import_links`,
  `lock_funding_list`, `lock_opening_funding`, `lock_offer_context`, `lock_source_identity`,
  `lock_readiness_source`, `lock_intake_source`, `lock_outcome_source_epoch`,
  `assign_member_role`, `remove_member_role`, `set_member_active`, `save_member_profile`,
  `invite_member`, `withdraw_invitation`, `accept_invitation`, `read_audit`) enforce lock
  ordering, admin self-modification guards and facility isolation.

## How records change over time

### Which funding task survives a list revision?

Keep one `work_task` row and append `task_revision` rows. Its five immutable non-null key
fields are `(facility_id, case_id, requirement_kind, context_kind, context_id)` where
`context_id = coalesce(booking_id, opening_id, case_id)`. For Monday's booking `B17` on
Case `D`, the tuple is `(F1, D, funding, booking, B17)` → task `T1`.

- Uniqueness spans **every** task state, so concurrent imports discovering the same
  requirement converge on one task ID (`ON CONFLICT DO NOTHING` / `DO UPDATE`).
- A verified source-ID replacement (`B440` → `B441`) keeps the same local `booking.id = B17`,
  preserving `T1` and its full revision history.
- Before an offer, checking funding for a *proposed* opening uses `context_kind = 'opening'`
  and `opening_id`, keeping Monday's proposed check separate from Wednesday's booked check.
- When surgeon, date, procedure, side or plan changes, triggers (`apply_booking_change`,
  `recheck_booking`, `recheck_case`, `reopen_booking_readiness`, `reopen_case_readiness`)
  bump `operative_case.version` and reopen affected tasks to `open` while keeping every
  prior `readiness_evidence` and `task_revision` intact. Reassignment bumps both
  `work_task.version` and `operative_case.version` (`prepare_task_change()`).

## Existing data and migrations

- **Forward-only hash-checked migrations:** `db/migrations/NNN_lowercase_name.sql` (`001`–`023`),
  embedded in `casebaton-migrate` (`db/embed.go`). `internal/migrate.Apply` acquires
  advisory lock `0x434153454241544f`, verifies every previously applied filename and
  SHA-256 digest against `public.schema_migrations`, executes pending SQL inside quoted
  `DO` blocks so migrations cannot break transaction atomicity, and commits all pending
  files together.
- **Zero-downtime discipline:** expand schema → roll out dual-compatible readers/writers →
  reapply `db/grant_runtime.sql` → contract only in a later release after draining in-flight
  imports and verifying open moves.
- **Customer data:** no legacy database migration; hospitals onboard via `casebaton-migrate
  provision site.json`, verified intake (`UC2`) and approved full-session CSV lists (`UC3`).

## Retention, POPIA rights and deletion

| Data class | Governed by | Lifecycle & disposal |
| --- | --- | --- |
| `case_export` (`restricted_export`) | `retention_rule` (`start_event = 'created'`, `disposal_method = 'expire_access'`) | Enforced in code: exports cannot be created without an active rule; reads after `expires_at` or `revoked_at` return `410 export_unavailable` |
| `roster_upload` CSV bytes | Facility `retention_rule` | Retained until publication/dispute window closes; immutable while retained |
| `staff_session` & `staff_login_challenge` | Code + periodic cleanup | Sessions expire at `min(id_token.Expiry, 8h)`; login challenges pruned on next `/auth/login` after 5 min |
| Cases, evidence, moves, readbacks, register, ledger & `audit_event` | Facility POPIA `retention_rule` + `legal_hold` | Append-only during operational & statutory clinical/financial retention window; `rights_request` tracks access/correction/erasure/disclosure; lawful erasure writes a digest to `erasure_suppression` (replicated outside primary DB and reapplied after any restore) |
| Database backups | Site backup policy (encrypted) | Age out on site-approved schedule; restore drills verify suppression & legal holds reapply |

## Database roles

| Role | Privileges | Purpose |
| --- | --- | --- |
| `casebaton_owner` (dev: `casebaton_migrator`) | Non-superuser owner of database and schema `casebaton`; can install trusted `btree_gist` | Runs `casebaton-migrate up`, `db/grant_runtime.sql`, `provision`, and `set_site_controls.sql` |
| `casebaton_app` | Non-owner, `NOSUPERUSER`, `NOBYPASSRLS`, no `CREATE` on `casebaton`, no direct writes to `staff`/`staff_grant`/`site_policy`/`site_control`/`audit_event` reads; verified by `grant_runtime.sql` AND on every startup by `cmd/casebaton-staff` (`facilityCode()`) | Runtime login for `casebaton-staff` API and workers |
| Separate audit / backup roles | Read-only audit reader or backup dump role provisioned by operator | Incident investigation, compliance review, encrypted `pg_dump` |
