# 12 Commands, receipts, outbox events and audit

CaseBaton's durability rests on four append-only / lease-managed ledgers committed inside
the same PostgreSQL transaction as every domain change, plus write-once external effect
markers that survive database restore:

1. **`command_receipt`** — idempotent command deduplication and lost-reply recovery across all 42 state-changing operations.
2. **`outbox_event` & `delivery_attempt`** — transactional staff email queue (and future outbound hospital events) with 2-minute leases and quadratic retry backoff.
3. **`inbox_event`** — consumer-side at-most-once deduplication for inbound external events (`(facility_id, source_id, consumer, event_key)` unique + SHA-256 payload digest).
4. **`audit_event`** — tamper-resistant (`INSERT`-only for runtime role, `keep_history` trigger) record of every command, sensitive read and access denial.
5. **`effect_marker_reference` + independent journal files** — durable proof of possible external hospital or patient-contact effects across DB rollback.

## 1. Command receipt contract (`command_receipt`, `internal/staff/command_receipt.go`)

Every state-changing `POST` executes through `core.RunAuthorizedCommand` (`core/command.go`):
1. Validates `Idempotency-Key` (1–200 UTF-8 bytes, no control chars).
2. Computes `request_sha256 = sha256(json.Marshal(intent))`.
3. Acquires transaction-local advisory lock `pg_advisory_xact_lock(hashtextextended(jsonb_build_array(facility, staff, operation, key)::text, 89))`.
4. Queries `command_receipt` on `(facility_id, principal_id, operation, idempotency_key)`:
   - Found + `request_sha256` matches → runs `authorizeReplay()`, writes `audit_event` (`command_receipt`, `allowed`), returns exact saved JSON.
   - Found + digest differs → `409 key_reused`.
   - Not found → runs domain `write()`, generates `commandId`, inserts `command_receipt` and `audit_event` in the same tx.
5. **Lost-reply lookup:** `GET /v1/facilities/{facility}/command-receipt` with headers
   `Idempotency-Key` and `Command-Operation` dispatches through `command_receipt.go`,
   re-checking live caller authorization before returning the saved receipt.

### Complete 42-operation command receipt catalog

| `Command-Operation` | Route (`POST`) | Replay authorization reader (`command_receipt.go`) | Special replay rule |
| --- | --- | --- | --- |
| `register_intake_session` | `/sources/{source}/sessions` | `sources.ReadIntakeReceipt` (source grant) | — |
| `register_intake_case` | `/sources/{source}/cases` | `sources.ReadIntakeReceipt` (source + `view_case`) | — |
| `record_waiting_observation` | `/sources/{source}/cases/{case}/waiting-observations` | `sources.ReadIntakeReceipt` (source + case access) | — |
| `register_booking_identity` | `/sources/{source}/cases/{case}/booking-identities` | `sources.ReadIntakeReceipt` (source + case access) | — |
| `record_outcome_observation` | `/sources/{source}/outcome-observations` | `sources.ReadOutcomeObservationReceipt` (source grant) | — |
| `import_list` | `/imports` | `sources.ImportReceipt` (source `import_list`) | Returns `202` receipt (`importId`, `statusUrl`) |
| `record_source_issue_action` | `/sources/{source}/issues/{issue}/actions` | `sources.SourceReviewReceipt` (source reviewer) | — |
| `replace_source_identity` | `/sources/{source}/identity-links/{entity}/replacements` | `sources.SourceReviewReceipt` (source reviewer) | — |
| `record_case_evidence` | `/cases/{case}/evidence` (funding) | `cases.FundingReceipt` (`verify_funding` + assignment) | Revoked grant → `403` |
| `record_readiness_evidence` | `/cases/{case}/evidence` (clinical/anaesthesia/resources) | `cases.ReadinessReceipt` (matching verify grant + case) | — |
| `record_task_action` | `/tasks/{task}/actions` | `cases.TaskReceipt` (`view_case` + `manage_task`) | — |
| `record_release_follow_up` | `/bookings/{booking}/release-follow-up` | `core.ReadReceipt` (facility grant) | — |
| `approve_opening` | `/openings` | `core.ReadReceipt` (facility grant) | — |
| `withdraw_opening` | `/openings/{opening}/withdrawals` | `core.ReadReceipt` (facility grant) | — |
| `record_reserve_permission` | `/cases/{case}/reserve-permissions` | `offers.ReserveReceipt` (facility grant + case access) | — |
| `request_opening_readiness` | `/openings/{opening}/readiness-requests` | `core.ReadScopedCaseReceipt` (`create_offer` + case) | — |
| `create_offer` | `/openings/{opening}/offers` | `core.ReadCaseReceipt` (`create_offer` + case) | — |
| `record_offer_response` | `/offers/{offer}/responses` | `core.ReadCaseReceipt` (`record_offer_response` + case) | — |
| `request_priority_departure` | `/openings/{opening}/priority-departures` | `core.ReadReceiptWithGrant` (`create_offer`) | — |
| `decide_priority_departure` | `/priority-departures/{departure}/decisions` | `core.ReadReceiptWithGrant` (`review_priority_departure`) | — |
| `submit_booking_move` | `/moves/{move}/submit` | `core.ReadCaseReceipt` (`submit_booking_move` + case) | — |
| `issue_booking_instruction` | `/moves/{move}/execution-instructions` | `core.ReadCaseReceipt` (`issue_booking_instruction` + case) | **Never replays instruction**; always stores `instructionStatus: "verify_hospital_record"` |
| `reconcile_booking_move` | `/moves/{move}/reconciliations` | `offers.ReadMoveReconciliationReceipt` (reconcile/supervise + case) | — |
| `withdraw_prepared_move` | `/moves/{move}/withdrawals` | `core.ReadCaseReceipt` (`withdraw_prepared_move` + case) | — |
| `authorise_patient_contact` | `/moves/{move}/patient-contact` | `core.ReadCaseReceipt` (`authorise_patient_contact` + case) | **Never replays instruction**; stores `verify_contact_record` or `suppressed` |
| `record_patient_contact` | `/moves/{move}/patient-contact/{attempt}/outcomes` | `offers.ReadPatientContactOutcomeReceipt` (contact + case) | — |
| `record_register_outcome` | `/cases/{case}/outcomes` (`kind:"register"`) | `outcomes.CaseOutcomeReceipt` (register grant + case) | — |
| `record_finance_posting` | `/cases/{case}/outcomes` (`kind:"finance"`) | `outcomes.CaseOutcomeReceipt` (finance grant + case) | — |
| `record_finance_settlement` | `/cases/{case}/outcomes` (`kind:"finance_settlement"`) | `outcomes.CaseOutcomeReceipt` (finance grant + case) | — |
| `record_slot_disposition` | `/moves/{move}/slot-dispositions` | `core.ReadCaseReceipt` (`record_slot_disposition` + case) | — |
| `manage_report_cohort` | `/reports/cohorts` | `core.ReadReceipt` (`manage_report_cohort`) | — |
| `prepare_session_report` | `/reports/sessions` | `outcomes.ReadSessionReportReceipt` (`prepare_session_report`) | — |
| `raise_finance_query` | `/finance/queries` | `core.ReadReceiptWithGrant` (`manage_finance_query`) | — |
| `answer_finance_query` | `/finance/queries/{query}/answers` | `core.ReadReceiptWithGrant` (`manage_finance_query`) | — |
| `manage_member` | `/members/{staff}/actions` | `core.ReadReceiptWithGrant` (`manage_membership`) | — |
| `invite_member` | `/invitations` | `core.ReadReceiptWithGrant` (`manage_membership`) | — |
| `withdraw_invitation` | `/invitations/{invitation}/withdrawals` | `core.ReadReceiptWithGrant` (`manage_membership`) | — |
| `assign_duty` | `/duty` | `core.ReadReceiptWithGrant` (`manage_duty`) | — |
| `save_handover` | `/handover` | `core.ReadReceiptWithGrant` (`manage_duty`) | — |
| `scan_recovery` | `/recovery/reviews` | `core.ReadReceiptWithGrant` (`manage_recovery`) | — |
| `resolve_recovery_review` | `/recovery/reviews/{review}/resolutions` | `core.ReadReceiptWithGrant` (`manage_recovery`) | — |
| `release_recovery` | `/recovery/releases` | `core.ReadReceiptWithGrant` (`manage_recovery`) | — |
| `export_case` | `/cases/{case}/exports` | `core.ReadScopedCaseReceipt` (`export_case` + case) | — |
| `revoke_case_export` | `/exports/{export}/revocations` | `core.ReadScopedCaseReceipt` (`export_case` + case) | — |

*(Note: 44 distinct `Command-Operation` strings across 41 state-changing POST endpoints because `POST /cases/{case}/evidence` dispatches 2 operations and `POST /cases/{case}/outcomes` dispatches 3 operations; an unrecognised `Command-Operation` returns `400 unknown_operation`.)*

## 2. Outbox event envelope (`outbox_event` & `delivery_attempt`)

| Column | Type / Constraint | Notes |
| --- | --- | --- |
| `id` | `uuid` | Unique event ID |
| `event_type` | `nonblank` | Currently `email.invitation`, `email.work_waiting`; future domain events `EvidenceWithdrawn`, `OfferAccepted`, `MoveSubmitted`, `MoveConfirmed`, `OperationRecorded` |
| `envelope_version` | `integer > 0` | Currently `1`; additive changes keep `1`, breaking payloads increment version |
| `aggregate_kind` / `aggregate_id` / `aggregate_version` | `nonblank` / `uuid` / `bigint` | Source aggregate (e.g., `staff_invitation`, `staff`) |
| `correlation_id` / `causation_id` / `command_id` | `uuid` | End-to-end trace back to originating `command_receipt` |
| `payload` | `jsonb` object | Minimal zero-PII payload; never contains patient names, diagnoses or scheme refs |
| `state` | `pending \| leased \| done \| quarantined` | Transitioned by `outbox.DeliverNextEmail` (2-min lease, `SKIP LOCKED`, quadratic backoff `attempt^2` min, quarantined on 8th failure) |

### Current outbox payload schemas (`envelope_version = 1`)

| `event_type` | Written by | Payload JSON fields | Zero-PII rule |
| --- | --- | --- | --- |
| `email.invitation` | `admin.InviteMember` (`T16`) | `{"to": "<email>", "name": "<displayName>", "inviter": "<inviterName>", "role": "<role_code>"}` | Staff invitation only; no secret token sent (IdP verifies email) |
| `email.work_waiting` | `outbox.QueueWorkNotices` (1-min sweep) | `{"to": "<email>", "name": "<displayName>", "count": "<N>"}` | Count of newly assigned open items only; zero case IDs or patient facts |

`delivery_attempt` records every attempt (`attempt_number = 1..8`, `started_at`, `ended_at`,
`outcome IN ('started','delivered','failed','ambiguous','suppressed')`, sanitized
`result_ref IN ('accepted','timeout','recipient','authentication','invalid_message','send_failed')`).
Once `ended_at IS NOT NULL`, `keep_delivery_outcome` blocks any update or delete.

## 3. Audit event contract (`audit_event`)

| Column | Value / Source |
| --- | --- |
| `facility_id` | Bound transaction facility |
| `principal_id` | Signed-in `staff.id` or service principal (`urn:casebaton:service/offer-expiry`) |
| `purpose` | `'theatre coordination'` or `'site administration'` |
| `action` | Command operation name, `'read'`, `'submit'`, `'validate'`, `'publish'`, `'expire_offer'`, `'accept_invitation'` |
| `object_kind` | Resource kind passed to `withStaff(kind, ...)` (e.g., `case`, `booking_move`, `command_receipt`, `session_report`, `worklist`) |
| `object_ref` | Target UUID, `'other_facility'` (cross-facility probe), or `hex(sha256(key))` for caller-supplied `Idempotency-Key` / `sessionId` so raw input never enters audit |
| `outcome` | `'recorded'`, `'allowed'`, `'denied'` (`403`), `'unavailable'` (`404`), `'published'`, `'rejected'` |
| `request_id` | Server-issued HTTP request ID shared with the response and service log. Older records and background events have a null value. |
| `command_id` / `correlation_id` | Links directly to `command_receipt.id` for commands, or fresh UUID for reads/denials |

**Separate-transaction denial auditing (`server.go:180-216`):** when a handler returns `403`
or `404` for an authenticated staff member, the main transaction rolls back cleanly and
`s.auditDenied()` opens a fresh facility transaction to commit the `denied` / `unavailable`
`audit_event`. If that audit commit fails, the response upgrades to `500 request_failed` so
an un-audited denial can never slip through.

## 4. Independent effect journal markers (`effect_marker_reference`)

Before `move_handoff` or `contact_attempt` inserts into PostgreSQL, `DirectoryBookingJournal`
(`internal/staff/offers/booking_journal.go`) creates a write-once file outside the database
restore boundary:

- **Filename:** `{facilityID}-{effectKey}.{booking|contact}` (both IDs validated against canonical `UUIDPattern`).
- **Creation flags:** `os.O_WRONLY | os.O_CREATE | os.O_EXCL`, mode `0600` inside mode `0700` `os.Root`.
- **Content:** `<recovery_generation>\n`, `file.Sync()`, `file.Close()`, `dir.Sync()`, plus pre- and post-write check of the `generation` file.
- **Durability rule:** even a partial marker file is left in place so a crash or uncertain
  write always causes subsequent attempts to see `os.ErrExist` (`fresh = false`) and fall
  back to safe `verify_hospital_record` / `verify_contact_record` guidance.
