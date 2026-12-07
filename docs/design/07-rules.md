# 07 Rules and algorithms

## Where rules live

| Kind of rule | Lives in | Example |
| --- | --- | --- |
| Hard structural invariants, claim exclusion, immutability, RLS, dual-end readback guards | `db/migrations/001–023` (PostgreSQL triggers, CHECKs, `btree_gist`, `SECURITY DEFINER` helpers) | `offer_resource_claim` GiST overlap exclusion, `check_move_readback()`, `funding_applies()`, `effective_task_state()`, `require_site_action()` |
| Facility isolation & session/CSRF/recovery-fence gates | `internal/staff/{server,session,facility_login}.go`, `internal/staff/core/` | `BeginFacility`, `FOR SHARE OF staff_session`, `EffectsFenced`, `RunCommand`, `HoldCaseAccess` |
| Workflow orchestration, validation, eligibility ranking, reporting math & journal fencing | `internal/staff/{admin,sources,cases,offers,outcomes,outbox}` | `offers/opening_candidates.go`, `offers/move_handoff.go`, `outcomes/session_reporting.go`, `sources/import_worker.go` |
| External restore-safe effect markers | Independent effect journal (`offers/booking_journal.go`, `recovery_journal.go`) | `O_CREAT\|O_EXCL` marker files + `generation` counter outside PostgreSQL rollback |
| Client presentation, form sanity & DST-safe facility clock | `workspace/src/data/`, `staffweb/src/` | `zonedInstant()`, `minorUnits()`, `412` stale-form reload prompt (never authoritative over server) |

## State machines

### Offer and move lifecycle

![An offer can expire or lead to a hospital move. The booker checks both bookings. An unresolved move returns to verification when new evidence arrives.](../diagrams/move.svg "The hospital list can change at the handoff. Follow the dashed arrow from an unresolved move to see what the next clerk checks.")

| Record and state | Permitted event and resulting state | Effect on local claims |
| --- | --- | --- |
| Offer **open** | Valid accept (`response_at < expires_at`) → **accepted** + one **prepared** move. Decline → **declined**. Expiry → **expired**. Withdrawal/invalidation → **withdrawn** | Acceptance transfers claims atomically in the same transaction; other terminal states release them |
| Move **prepared** | Authorised booker submits → **submitted** (+ `move_attempt`). Pre-submission invalidation → **withdrawn** (+ follow-up task) | Retained until submission or explicit pre-submission withdrawal |
| Move **submitted** | Matching dual-end readback → **confirmed**. Definitive refusal with both ends unchanged → **not_applied**. Ambiguous delivery/reply → **unknown**. Split/contradictory readback → **conflict** | Retained through investigation; released ONLY on terminal reconciliation |
| Move **unknown** or **conflict** | Fresh dual-end proof → **confirmed** or **not_applied**; supervisor-verified third arrangement → **superseded**; developing evidence → **unknown** ↔ **conflict** | **Never expires.** Duty owner retains protection across shifts |
| Move **confirmed**, **not_applied**, **superseded** or **withdrawn** | Terminal. Later external hospital change creates a new observation and follow-up/review task | Released atomically with opening update (`filled`/`withdrawn`) and projections |

### Supporting entity state machines

![State machines for openings, roster imports, work tasks, priority departures and outbox email.](../diagrams/states.svg "Every workflow entity moves through database-checked transitions. Work tasks preserve their five-field identity across reopening and reinstatement.")

```text
Opening:            staffed ──confirmed move──▶ filled
                    staffed ──withdraw / superseded non-vacant──▶ withdrawn
Roster import:      received ──valid full/delta──▶ published
                    received ──problem_code──▶ rejected (prior publication preserved)
Work task:          open ──ack──▶ in_progress ──wait──▶ awaiting_evidence ──proof──▶ resolved
                    resolved ──booking/case change or evidence expiry──▶ open (same 5-field task ID)
                    open/in_progress/awaiting/resolved ──booking released──▶ withdrawn ──reinstated──▶ open
Priority departure: pending (v1) ──other reviewer──▶ approved (v2, consumed by 1 offer) | declined (v2)
Outbox email:       pending ──SKIP LOCKED──▶ leased (2m) ──accepted──▶ done
                    leased ──fail <8 (n² min) or lease expired──▶ pending · 8th fail ──▶ quarantined
Recovery gate:      generation N+1 open (EffectsFenced=true) ──all reviews resolved──▶ released (EffectsFenced=false)
Restricted export:  open (expires_at > now) ──revoke──▶ revoked · ──clock >= expires_at──▶ expired (410)
```

*(Note: exact transition guard tables are fixed in [14-domain.md](14-domain.md#5-state-machine-transition-tables).)*

## What happens together (16 authoritative transactions)

Every HTTP command runs inside one `READ COMMITTED` PostgreSQL transaction bound to
`app.facility`. Replies are written only **after** `tx.Commit()` succeeds.

| # | Operation | One PostgreSQL transaction contains |
| --- | --- | --- |
| **T1** | OIDC sign-in callback | Consume `staff_login_challenge` (`DELETE ... RETURNING nonce`, tx 1 before IdP call); verify token; optional `accept_invitation()` (tx 2); insert `staff_session` bound to current `recovery_generation` (tx 3) |
| **T2** | Verified intake (`UC2`) | `require_site_action('import')`; `lock_intake_source()`; insert `source_observation` + target (`theatre_session`, or `person` + `operative_case` + `case_assignment` + `source_entity`/`identity_link_revision`, or waiting `booking_endpoint`, or `booking`) + `command_receipt` + `audit_event` |
| **T3** | Stage list upload (`POST /imports`) | `require_site_action('import')`; advisory/unique reservation of `(epoch, session, file_key)` & `(epoch, session, revision)`; insert `roster_import` (`received`) + `roster_upload` (raw CSV bytes) + `command_receipt` + `audit_event` |
| **T4** | Publish/reject queued import (worker) | `FOR UPDATE OF roster_import SKIP LOCKED`; `require_site_action('import')`; `lock_import_session()`; `lock_import_links()`; lock `operative_case` rows `ORDER BY id FOR UPDATE`; on valid: insert `source_observation` + `booking_observation` + `source_issue` (clinical mismatch/missing booking) + upsert `work_task` (`funding`, `clinical_list_review`) + `UPDATE roster_import SET state='published'` (trigger updates `theatre_session.published_import_id` & `booking.current_observation_id`) + `audit_event`; on invalid: `state='rejected'` + `source_issue` + `audit_event` |
| **T5** | Record funding/readiness evidence (`UC6`) | `HoldCaseAccess`; lock `operative_case` (`If-Match`) + `lock_funding_list()` / `lock_opening_funding()` / `lock_readiness_source()`; insert `source_observation` + `readiness_evidence` (trigger bumps `operative_case.version`); if proof applies, update `work_task` → `resolved` (trigger appends `task_revision`); insert `command_receipt` + `audit_event` |
| **T6** | Resolve clinical list review (`UC5`) | `HoldCaseAccess` + `verify_clinical`; verify `clinical_list_review_ready(obs)`; insert `readiness_evidence` (`kind='clinical_list_review'`); update `work_task` → `resolved`; insert `command_receipt` + `audit_event` |
| **T7** | Release follow-up & approve opening (`UC7`–`UC8`) | Lock booking/session; `ensure_release_follow_up()` creates/reopens `displacement_follow_up` task; `approve_opening` inserts `source_observation` + vacant `booking_endpoint` + `capacity_release` + `opening` (`staffed`, v1) + `command_receipt` + `audit_event` |
| **T8** | Create expiring offer (`UC11`) | Verify `!EffectsFenced`; `lock_offer_context()` (locks opening `FOR UPDATE`, sessions/controls/epochs `FOR SHARE`); lock `operative_case` (`If-Match` / `caseVersion`); check priority order (or consume approved `priority_departure`); insert `eligibility_decision` + `eligibility_evidence` + `offer` (`open`) — `AFTER INSERT` trigger atomically inserts `offer_person_claim` + `offer_resource_claim` (GiST) in sorted resource order — + `command_receipt` + `audit_event` |
| **T9** | Respond to offer (`UC12`) | Lock opening + offer (`If-Match`) + case; verify `response_at < expires_at`; insert `offer_response`; update `offer` (`accepted` or `declined`); if `accepted`, insert `booking_move` (`prepared`, v1, claims stay enforcing); if `declined`, trigger releases claims; insert `command_receipt` + `audit_event` |
| **T10** | Expire due offers (worker) | `SELECT ... FROM offer WHERE state='open' AND expires_at <= statement_timestamp() ORDER BY expires_at,id LIMIT 20 FOR UPDATE SKIP LOCKED`; update `state='expired'` (trigger releases claims); insert `audit_event` under `urn:casebaton:service/offer-expiry` |
| **T11** | Submit prepared move (`UC13`) | Verify `!EffectsFenced`; lock opening + offer + move (`If-Match`) + case; `require_site_action('booking', mode)`; insert fresh origin/destination `source_observation` + `booking_endpoint` + `submit`-gate `eligibility_decision`/`eligibility_evidence`; update `booking_move` → `submitted` (immutable `operation_key`, `executor_staff_id`); insert `move_attempt` + `command_receipt` + `audit_event` |
| **T12** | Issue one-time booking handoff (`UC13`) | Lock move (`If-Match`) + offer + opening; recheck `validateHandoff` + cutoff; **call external `Journal.MarkBooking` (`O_CREAT\|O_EXCL` + `fsync`)**; recheck authority & eligibility; insert `effect_marker_reference` + `move_handoff`; save **verify-only** receipt in `command_receipt` + `audit_event`; return `instructionStatus: "issued"` ONLY in the newly committed HTTP reply |
| **T13** | Reconcile hospital readback (`UC14`) | Lock move (`If-Match`) + offer + opening + case; insert readback `source_observation` + `booking_endpoint` (and optional `final_arrangement`) + `move_reconciliation`; update `booking_move.state` (triggers `check_move_readback()`, `check_move_arrangement()`, `release_offer_claims()` + `opening` → `filled`/`withdrawn`); insert `command_receipt` + `audit_event` |
| **T14** | Authorise patient contact (`UC15`) | Lock move (`If-Match`) + case; check `contact_enabled`, confirmed move, current booking observation, permission & holds; if held/changed → create 30-min callback `work_task` and save `suppressed`; else call external `Journal.MarkContact`, insert `effect_marker_reference` + `contact_attempt`, save verify-only receipt, return one-time `instruction` on first commit |
| **T15** | Register/finance outcomes & report run (`UC16`–`UC18`) | `lock_outcome_source_epoch()`; lock case (`If-Match`); insert `operative_register_entry`/`revision`, `finance_posting` (trigger updates `finance_reversal_balance`), `finance_settlement`, or `slot_disposition`; `POST /reports/sessions` locks cohort, runs `session-report/v3`, inserts `report_run` + `report_measure` rows + receipt + audit |
| **T16** | Site administration & outbox (`UC20`, `UC24`) | Call `SECURITY DEFINER` membership function (e.g. `invite_member`, `set_member_active` revoking live `staff_session` rows); enqueue `outbox_event` (`email.invitation`) in same tx + `command_receipt` + `audit_event` |

## Duplicates and idempotency

- Every state-changing `POST` requires `Idempotency-Key` (1–200 UTF-8 bytes). `core.RunAuthorizedCommand`
  acquires a transaction-scoped advisory lock on `(facility_id, staff_id, operation, key)`
  and checks `command_receipt`:
  - Existing key + matching SHA-256 intent digest → re-checks caller's current authorization,
    audits `command_receipt` read, and returns the exact saved JSON result (even if the
    underlying record version has since advanced).
  - Existing key + different intent digest → `409 key_reused`.
- **Lost reply without original body:** call `GET /command-receipt` with `Idempotency-Key`
  and `Command-Operation`. Every one of the 42 command operations routes through
  `internal/staff/command_receipt.go`, which re-checks current facility, source, or case
  authority before returning the receipt.
- **One-time instruction safety:** `command_receipt` for `issue_booking_instruction` and
  `authorise_patient_contact` **never** stores the actionable instruction—it always stores
  `verify_hospital_record` / `verify_contact_record` so a replay can never instruct a
  second human action.
- **Duplicate source files under a new key:** `roster_import` enforces unique `(epoch_id,
  session_id, file_key)` and `(epoch_id, session_id, revision)` on non-conflicting rows;
  identical bytes share the existing `importId`, while different bytes record a `rejected`
  import with `source_conflict` and open a `source_issue`.

## Simultaneous edits

| Case | Behaviour |
| --- | --- |
| Two clerks offer overlapping room/surgeon intervals or the same patient | `lock_offer_context()` and PostgreSQL `btree_gist` / `UNIQUE` claims serialize them; one commits `201`, the loser rolls back cleanly with `409 resource_claimed` and zero partial claims |
| Liaison saves funding while a new list revision changes the surgeon | List publication locks session then cases `ORDER BY id FOR UPDATE`; liaison's CAS sees stale `If-Match` and returns `412 version_changed` with zero writes (`tools/schema_races.py`) |
| Patient accepts an offer at the exact expiry boundary | Server-side CAS + `check_offer()` require `response_at < expires_at AND clock_timestamp() < expires_at`; `offer_expiry` worker uses `FOR UPDATE SKIP LOCKED`; exactly one transition wins |
| Two administrators or concurrent sign-out vs API call | `actor()` locks `staff_session FOR SHARE`; `logout` / `set_member_active` lock `staff_session` for update; concurrent revocation completes before or after the request deterministically |
| Two clerks save a shift handover note simultaneously | Optimistic check on `baseRevision`; loser gets `412 version_changed` and merges manually |

## Interrupted operations and lost acknowledgements

### What to do after the acknowledgement is lost

A clerk must be able to leave the screen, hand over the shift and return without guessing
whether to submit again. A fresh observation of one endpoint can be true while the overall
move is still incomplete.

| Authoritative readback | What the app records | What happens next |
| --- | --- | --- |
| B is on Monday, Wednesday’s old allocation is disposed of as expected, and the source links these observations to this move | **Confirmed.** Save the source proof and update both booking projections atomically. | Release local claims, check current permission and safety before relaying the date, and evaluate Wednesday as a separate opening if it is genuinely available. |
| The hospital definitively rejected or voided the attempt, B still has Wednesday and Monday’s disposition is verified | **Not applied.** Save the definitive decision and both endpoint observations. | Release local claims, explain that the change did not go through and re-evaluate Monday from current evidence. |
| B appears on both lists, neither list, or another clerk made an incompatible change | **Conflict.** Keep both endpoints and the patient protected locally. | Assign the hospital booking owner to resolve the official record. Record what they changed. Read back both ends again before releasing anything. |
| The source is offline, one endpoint is missing, or the original request could still commit | **Unknown.** Preserve the attempted action, owner and time. | Continue authoritative readback or the site’s formal reconciliation procedure. Give B a staffed callback. A timeout, duplicate click or empty search cannot release the claims. |
| The list owner verifies a different final arrangement, both interval dispositions and that the old request cannot still execute | **Superseded.** A supervisor records the official alternative and its evidence. | Update projections, suppress the old message, assign patient follow-up and release the claims. Record this separately from a successful move. |

| Other interruption | Recovery |
| --- | --- |
| HTTP reply lost after DB commit | Client retries identical command with same `Idempotency-Key` or calls `GET /command-receipt`; returns original receipt without duplicating writes (`staffweb/test/rehearsal.mjs`) |
| Process dies mid-import | `roster_import` (`received`) + raw CSV in `roster_upload` stay durable; next `ProcessNextImport` resumes atomically |
| Process dies during email send | `outbox_event` 2-minute lease expires; next `DeliverNextEmail` marks the open `delivery_attempt` as `ambiguous` and requeues |
| Database restored to point before a booking handoff or patient call | Operator bumps `journal/generation` (`N → N+1`); old cookies return `401`; new sessions are `EffectsFenced = true`; `POST /recovery/reviews` scans orphan markers and holds effects until reconciled (`UC22`) |

## Six clinical and booking safety invariants

Enforced deterministically in SQL triggers and Go command handlers (never by UI alone):

1. **No unverified identity or procedure/side mismatch (`check_booking_endpoint`, `matched_clinical_list_row`, `clinical_list_review_ready`):** an endpoint cannot be created if `booking_observation.(listed_procedure, listed_side)` disagrees with `operative_case.(procedure_code, side)`. Mismatches open both a `source_issue` and a clinician-owned `clinical_list_review` task.
2. **No stale, wrong-scope, or superseded evidence (`funding_applies`, `effective_task_state`, `opening_review`):** funding and clinical readiness must match facility, plan, surgeon, procedure, side, local service date, active epoch, active policy and freshness window at offer time AND again at move submission.
3. **No overlapping claims or silent double-offers (`offer_one_enforcing_claim_per_person`, `offer_resource_claim` GiST, `check_claim`):** one enforcing claim per patient and per overlapping room/surgeon `[start, end)` interval; claims never expire on a submitted/unknown/conflict move.
4. **No single-endpoint or contradictory reconciliation (`check_move_readback`, `check_move_arrangement`):** terminal move closure requires post-submission authoritative observations of BOTH endpoints plus `finality_ref` and zero contradictory active bookings on the operative case.
5. **No un-fenced or replayed real-world action (`DirectoryBookingJournal`, `effect_marker_reference`, `move_handoff`, `contact_attempt`):** an independent write-once `O_CREAT|O_EXCL` `fsync`ed marker at the active recovery generation must succeed before any booking handoff or patient-contact instruction is shown, and instructions are never replayed from receipts.
6. **No premature or held patient confirmation (`check_contact_attempt`, `has_contact_hold`):** routine confirmation requires `move.state = 'confirmed'`, `NOT confirmation_suppressed`, live opt-in, current booking observation and zero unreleased `contact_hold`s; post-submission withdrawals suppress confirmation and open a 30-minute staffed callback.

## Core algorithms

- **Candidate screening & priority tie-breaking (`offers/opening_candidates.go`):** loads
  opted-in cases matching procedure/side/date preferences, evaluates policy requirements
  (`clinical`, `anaesthesia`, `resources`, `funding`), flags active claims/holds/missing
  proof as structured blockers, and orders eligible candidates strictly by
  `policy.rules.candidateReview.priorityOrder`, then `operative_case.waiting_since ASC`,
  then `operative_case.id ASC`.
- **Vacated-slot chain closure & `session-report/v3` (`outcomes/session_reporting*.go`):**
  evaluates frozen cohorts as of `source_as_of`, counts distinct reconciled completed
  register entries per eligible staffed session, follows confirmed moves' booked origins
  through `slot_disposition` (`staffed_opening` → successor move's former slot) to terminal
  `completed`/`idle`/`closed`/`censored` (counting each chain tail once), computes verified
  date advancement and displaced-case delay, and suppresses any cell or partition with count
  `< reportingMinimumCellSize`.
