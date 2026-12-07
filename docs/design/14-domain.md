# 14 Domain contract (invariants, error codes, transitions and math)

CaseBaton enforces its pure domain rules across two cooperating layers: PostgreSQL 18
constraints/triggers/functions (`db/migrations/001`–`024`) and pure validation/orchestration
logic inside `internal/staff/{core,sources,cases,offers,outcomes,admin}`. Every rule below
is verified by `db/tests/*.sql`, `tools/check_claims.py`, `tools/check_protocol.py`, and
`internal/staff/*_test.go`.

## 1. Scalar validation and identifier formats (`internal/staff/core/`)

| Type / Concept | Exact rule | Where enforced |
| --- | --- | --- |
| UUID (`UUIDPattern`) | Canonical hyphenated 36-char UUID (`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`), lowercased via `core.NormalizeID` | `core/request.go`, `core/format.go` |
| `Idempotency-Key` | Single header; 1–200 UTF-8 bytes; non-blank after trim; zero ASCII control chars (`< 0x20` or `0x7f`) | `core.IdempotencyKey` → `400 invalid_idempotency_key` |
| `If-Match` version | Single header; exact quoted base-10 positive integer (`"1"`, `"2"`, …; `strconv.Quote(n) == header`) | `core.ExpectedVersion` → `428 version_required` or `400 invalid_version` |
| Client key (`ValidKey`) | Non-empty, `<= 128` bytes (`MaxKeyLength`), no leading/trailing whitespace, zero Unicode control chars | `core/format.go` |
| Free-text reference (`ValidReference`) | Non-empty after trim, `<= 512` bytes, zero NUL bytes (`\x00`) | `core/format.go` |
| RFC 3339 timestamp (`core.Instant`) | Must carry explicit UTC offset: `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z\|[+-]([01][0-9]\|2[0-3]):[0-5][0-9])$`, parsed to UTC (`year 1..9999`) | `core/format.go` |
| Time interval (`finite_slot`) | `NOT isempty(v) AND NOT lower_inf(v) AND NOT upper_inf(v) AND isfinite(lower(v)) AND isfinite(upper(v)) AND lower_inc(v) AND NOT upper_inc(v)` (`[start, end)`) | `db/migrations/001` |
| SQL non-blank text (`nonblank`) | `DOMAIN nonblank AS text CHECK (btrim(VALUE) <> '')` | `db/migrations/001` |
| Money (`finance_posting`) | `currency ~ '^[A-Z]{3}$'`, `amount_minor bigint NOT NULL CHECK (amount_minor <> 0)` (`< 0` iff `kind = 'reversal'`) | `db/migrations/003` |
| Email (`ValidAddress`) | `local@domain`, `<= 254` bytes, domain contains `.`, no whitespace/quotes/angle brackets/commas/semicolons, no leading/trailing `.` | `outbox/email.go`, `staff_profile`/`staff_invitation` CHECK |
| Procedure side (cataract profile) | `'left'` or `'right'` | `sources/import_input.go`, `sources/intake_case.go` |
| Queue cursor (`TaskCursor`) | Base64url (unpadded) JSON `{"dueAt":"<RFC3339>","taskId":"<uuid>"}`, `<= 256` chars; `limit` `1..100` (default `50`) | `core/page.go` → `400 invalid_cursor` / `invalid_limit` |

## 2. Complete error-code catalog (`core.Problem`)

Every handled failure returns `core.RequestError{Status, Code}` encoded as `{"code": "..."}`
(plus `signInUrl` on facility `401`, `caseId`/`currentVersion` on stale funding `412`, or
`reason`/`owner` on funding `422 requirements_unmet`). Any unhandled error logs only the
route and PostgreSQL `SQLSTATE` or Go `%T` and returns `500 {"code": "request_failed"}`.

| HTTP | Exact `code` values in `internal/staff/` (179 distinct codes) |
| --- | --- |
| **400** | `invalid_action`, `invalid_body`, `invalid_booking_observation`, `invalid_cursor`, `invalid_funding_target`, `invalid_idempotency_key`, `invalid_identity_key`, `invalid_limit`, `invalid_login`, `invalid_move_state`, `invalid_offer_context`, `invalid_opening_approval`, `invalid_operation`, `invalid_practice`, `invalid_report_cohort_cursor`, `invalid_report_query`, `invalid_report_revision`, `invalid_session`, `invalid_session_window`, `invalid_state`, `invalid_task_state`, `invalid_version`, `unknown_operation` |
| **401** | `invalid_login`, `mfa_required`, `sign_in_required` |
| **403** | `csrf_required`, `facility_host_required`, `local_host_required`, `not_permitted`, `own_membership`, `separate_reviewer_required` |
| **404** | `follow_up_unavailable`, `identity_or_epoch_not_found`, `not_found`, `session_not_found` |
| **409** | `already_member`, `booking_disabled`, `booking_update_in_progress`, `candidate_context_changed`, `capacity_occupied`, `case_identity_conflict`, `case_identity_or_assignment_conflict`, `common_point_changed`, `contact_disabled`, `contact_no_longer_authorised`, `contact_outcome_already_recorded`, `contact_result_reference_reused`, `departure_pending`, `effects_fenced`, `export_already_revoked`, `export_retention_required`, `exports_disabled`, `follow_up_changed`, `higher_priority_candidate`, `identity_conflict`, `imports_paused`, `key_reused`, `move_evidence_changed`, `move_instruction_expired`, `move_no_longer_eligible`, `move_not_confirmed`, `move_not_pending`, `move_not_prepared`, `move_readback_does_not_match` *(also 422)*, `move_review_required`, `newer_readiness_observation_exists`, `offer_closed`, `offer_expired`, `offer_no_longer_eligible`, `offer_state_changed`, `offers_disabled`, `opening_not_staffed`, `opening_unavailable`, `outcome_already_recorded`, `query_closed`, `recovery_already_released`, `recovery_intents_pending`, `recovery_not_active`, `recovery_reviews_pending`, `recovery_scan_required`, `replacement_key_already_exists`, `report_cohort_changed`, `reporting_policy_required`, `resource_claimed`, `review_already_resolved`, `session_ambiguous`, `session_conflict`, `source_epoch_unavailable`, `source_issue_closed`, `task_already_acknowledged`, `task_closed`, `task_withdrawn`, `waiting_list_conflict` |
| **410** | `export_unavailable` |
| **412** | `booking_context_changed`, `booking_observation_changed`, `generation_changed`, `opening_version_changed`, `register_revision_changed`, `report_revision_changed`, `slot_revision_changed`, `version_changed` |
| **413** | `upload_too_large` |
| **415** | `json_required` |
| **422** | `booking_not_current`, `booking_observation_required`, `booking_unreleased`, `candidate_not_eligible`, `candidate_policy_required`, `capacity_needs_review`, `common_point_required`, `contact_outcome_required`, `contact_proof_does_not_match`, `contact_proof_required`, `disposition_reference_required`, `escalation_owner_required`, `event_after_observation`, `export_purpose_required`, `facility_mismatch`, `intake_assignment_without_authority`, `intake_self_assignment`, `invalid_answer`, `invalid_case_correction`, `invalid_cutoff`, `invalid_decision`, `invalid_duty`, `invalid_handover`, `invalid_identity_proof`, `invalid_intake_case`, `invalid_intake_observation`, `invalid_intake_session`, `invalid_invitation`, `invalid_manifest`, `invalid_offer_response`, `invalid_outcome`, `invalid_outcome_observation`, `invalid_profile`, `invalid_query`, `invalid_readiness_proof`, `invalid_readiness_request`, `invalid_report_request`, `invalid_reporting_cohort`, `invalid_role`, `invalid_slot_disposition`, `invalid_source_cutoff`, `invalid_source_issue_action`, `invalid_source_owner`, `invalid_task_action`, `invalid_task_owner`, `move_checks_required`, `move_checks_stale`, `move_readback_does_not_match`, `move_readback_required`, `observation_in_future`, `offer_window_required`, `outcome_evidence_mismatch`, `outcome_source_unavailable`, `permission_evidence_required`, `posting_after_observation`, `readiness_date_mismatch`, `readiness_observation_stale`, `readiness_policy_or_provider_missing`, `readiness_scope_changed`, `reason_required`, `release_needs_review`, `report_cohort_scope_or_dates`, `requirements_unmet`, `response_evidence_required`, `revocation_reason_required`, `source_observation_not_current`, `source_review_required`, `task_requires_workflow_evidence`, `unapproved_readiness_issuer`, `unknown_list_scope`, `unknown_session_resource`, `verified_identity_proof_required`, `verified_replacement_publication_required`, `withdrawal_reason_required` |
| **428** | `version_required` |
| **500** | `request_failed` |
| **503** | `recovery_journal_unavailable` |

## 3. SQL-enforced readiness, clinical review and booking predicates

Every predicate runs directly in PostgreSQL so concurrent commands and read views obey the
exact same truth:

- **`funding_applies(t work_task, evidence_key uuid)` (`005`):** returns `true` iff target
  booking (`disposition = 'booked'`) or opening (`state = 'staffed' AND usable_until > now()`)
  is covered by `readiness_evidence e` with `kind = 'funding'`, `status IN ('approved','verified')`,
  matching current `site_control.policy_id`, active `funding_authority`, active proof & list
  epochs, matching `(plan_ref, provider_id, procedure_code, side)`, `listed_(procedure,side) == case.(procedure,side)`,
  `e.valid_dates @> (lower(slot) AT TIME ZONE facility.timezone)::date`, both `proof.observed_at`
  and `list.observed_at` fresh (`<= now()` and within `max_age` / `list_max_age`), no
  superseding `readiness_evidence`, and zero open `source_issue` rows for that session/booking.
- **`matched_clinical_list_row(o booking_observation)` & `clinical_list_review_ready(o)` (`019`):**
  requires `o` to be the booking's `current_observation_id` from a `published`, `full`
  `roster_import` in an active epoch within `list_max_age`, with `(o.listed_procedure, o.listed_side) = (c.procedure_code, c.side)`
  AND zero unresolved `source_issue`s on the session/booking AND no `booking_clinical_mismatch`
  issue opened after the import's `extracted_at`.
- **`effective_task_state(t work_task)` (`019`):** returns `t.state`, EXCEPT a `'resolved'`
  task dynamically evaluates to `'open'` whenever: (a) `funding` fails `funding_applies()`,
  (b) `clinical_list_review` fails `clinical_list_review_ready()`, or (c) `clinical`/
  `anaesthesia`/`resources` evidence has expired past `policy.rules.candidateReview.requirements[*].maxAgeHours`
  (`1..8760`), lost active epoch/policy, or been superseded.
- **`opening_review` view (`009`):** computes live `hold_reason` per opening in priority
  order: `'opening_unavailable'` → `'source_stale'` → `'capacity_needs_review'` →
  `'source_issue'` → `'capacity_occupied'` → `NULL` (clear).
- **`check_move_readback(m booking_move)` & `check_move_arrangement()` (`003`, `014`):**
  terminal reconciliation requires `read_origin` and `read_destination` matching the
  expected scopes, `observed_at >= m.submitted_at`, `verified_at >= greatest(...)`,
  `current_booking_endpoint()`, `NOT has_other_current_booking(facility, case, expected_booking)`,
  plus outcome-specific proofs (`confirmed`: destination `booked` + origin `released` or
  `placed` with `no_duplicate_booking = true`; `not_applied`: both ends match pre-submit
  dispositions; `superseded`: supervisor + `final_arrangement` + patient & displacement
  follow-up tasks + `confirmation_suppressed = true`).
- **`check_contact_attempt()` (`003`):** requires `contact_enabled`, zero active
  `contact_hold`, and for `official_confirmation`: `move.state = 'confirmed'`, active
  `submit` eligibility, `NOT confirmation_suppressed`, and current destination booking
  observation.

## 4. Handoff and contact instruction expiry math

Both `offers/move_handoff.go` (`readInstruction`) and `offers/patient_contact.go` clamp
`usableUntil` strictly to the earliest of four bounds (failing with `409 move_instruction_expired`
if `<= clock_timestamp()`):

```text
usableUntil = min(
  opening.usable_until,
  clock_timestamp() + 2 minutes,
  min(origin.observed_at, destination.observed_at) + 5 minutes,
  min(origin.observed_at + origin_src.list_max_age, destination.observed_at + dest_src.list_max_age)
)
```

## 5. State machine transition tables

| Entity | From | Event / Action | To | Mandatory guard |
| --- | --- | --- | --- | --- |
| `roster_import` | `received` | Valid full/delta check | `published` | Active epoch, exact session slot, SHA-256 match, monotonic revision, row count match |
| `roster_import` | `received` | Any validation error | `rejected` | Non-null `problem_code`; opens `source_issue` unless older/inactive |
| `opening` | `staffed` | Confirmed move (`T13`) | `filled` | `filled_by_move_id` references a `confirmed` move to this opening |
| `opening` | `staffed` | `withdraw_opening` or superseded non-vacant | `withdrawn` | Non-empty reason; closes open offers & flags submitted moves |
| `offer` | `open` | Timely accept (`T9`) | `accepted` | `response_at < expires_at`, opening `staffed`, opt-in live; creates `booking_move(prepared)` in same tx |
| `offer` | `open` | Timely decline (`T9`) | `declined` | Releases person & resource claims |
| `offer` | `open` | `clock_timestamp() >= expires_at` (`T10`) | `expired` | Releases person & resource claims |
| `offer` | `open` | Opening withdrawn / invalidation | `withdrawn` | Releases person & resource claims |
| `booking_move` | `prepared` | `submit_booking_move` (`T11`) | `submitted` | `booking_enabled`, fresh endpoints (`>= created_at`), fresh `submit` eligibility + `move_attempt` |
| `booking_move` | `prepared` | `withdraw_prepared_move` | `withdrawn` | Creates follow-up task; releases claims |
| `booking_move` | `submitted` | Readback (`T13`) | `confirmed \| not_applied \| unknown \| conflict` | Terminal states enforce `check_move_readback()` + `check_move_arrangement()` |
| `booking_move` | `unknown \| conflict` | Readback (`T13`) | `unknown \| conflict \| confirmed \| not_applied \| superseded` | Claims never expire; `superseded` requires `supervise_booking_move` |
| `priority_departure` | `pending` (`v1`) | `decide_priority_departure` | `approved \| declined` (`v2`) | `decided_by <> requested_by`; `approved` consumed once by `offer_id` at matching `opening_version` |
| `work_task` | `open` | `acknowledge` / `resolve` | `in_progress` / `resolved` | `funding` requires `funding_applies()`; `clinical_list_review` requires `clinical_list_review_ready()` |
| `work_task` | `resolved` | Fact change / evidence expiry | `open` | Keeps same 5-field task ID; appends `task_revision` |
| `work_task` | `open\|in_progress\|awaiting\|resolved` | Booking `cancelled`/`deferred` | `withdrawn` | `reason = 'booking_released'`; reinstated to `open` if booking returns `booked` |
| `outbox_event` | `pending` | Worker lease (`SKIP LOCKED`) | `leased` (2m) | Expired leases mark open `delivery_attempt` `'ambiguous'` and return to `'pending'` |
| `outbox_event` | `leased` | SMTP ok / fail (<8) / fail (8th) | `done` / `pending` / `quarantined` | Retry delay = `attempt^2` minutes |

## 6. Candidate ranking and `session-report/v3` algebra

- **Candidate sort order (`offers/opening_candidates_sql.go`):**
  1. `array_position(policy.rules.candidateReview.priorityOrder, operative_case.priority)` ascending (unlisted priority excluded).
  2. `operative_case.waiting_since` ascending (longest waiting first within same clinical tier).
  3. `operative_case.id` ascending (deterministic tie-breaker).
- **Reporting policy validation (`outcomes/session_reporting.go`):** requires
  `reportingMinimumCellSize >= 2`, `reportingSettlementLagDays` in `0..3660`, and 3-letter
  uppercase `reportingCurrency`.
- **Report revision & concurrency (`saveSessionReport`):** acquires advisory lock
  `hashtextextended(jsonb_build_array(facility, cohort)::text, 190)`; requires
  `source_as_of >= analysis_cutoff_at`, `source_as_of <= now()`, and strictly advancing
  `source_as_of > previous.source_as_of`.
- **Suppression rule:** any measure (or complete chain/displaced outcome partition) whose
  count/denominator falls below `reportingMinimumCellSize` sets `suppressed: true` and
  omits numeric `numerator`/`denominator` values on `GET /reports/sessions`.
- **Legacy method compatibility:** `GET /reports/sessions` reads `session-report/v1`,
  `session-report/v2` and `session-report/v3` revisions unchanged while new runs write
  `session-report/v3`.
