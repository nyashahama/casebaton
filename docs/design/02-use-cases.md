# 02 Use cases

Roles follow the 11 standard capability bundles in `role_capabilities()`
([10-security.md](10-security.md#authorization)): **Theatre Clerk**, **Theatre Lead**,
**Hospital Booker**, **Funding Liaison**, **Surgeon**, **Anaesthetist**, **Pharmacy**,
**Finance Reviewer**, **Register Reviewer**, **Report Reviewer**, and **Site Administrator**
(plus **Supervisor** grants for `supervise_booking_move`, `supervise_patient_contact`,
`manage_recovery`, and **System** background workers). Every use case runs inside one
facility transaction bound to `app.facility`. Release in brackets (`[R0]` or `[R1]`).

Failure behaviour shared by every command: malformed JSON/header → `400` (nothing saved);
signed out / expired / wrong recovery generation → `401 sign_in_required`; missing CSRF →
`403 csrf_required`; missing grant → `403 not_permitted` (audited in a separate transaction);
out-of-scope facility or case → non-enumerating `404 not_found` (audited as `unavailable`);
missing `If-Match` on a versioned command → `428 version_required`; stale version → `412
version_changed`; same `Idempotency-Key` + identical payload → replays original receipt;
same key + different payload → `409 key_reused`.

---

### UC1 Sign in, accept invitation and sign out [R0]
| | |
| --- | --- |
| Actor | Any active or invited staff member |
| Inputs | Hospital OIDC login (`GET /auth/login` → provider MFA → `GET /auth/callback`); or loopback rehearsal `POST /v1/login {username, password}` |
| Rules | Facility mode enforces HTTPS issuer/token/JWKS endpoints, browser-bound 5-minute PKCE challenge (`__Host-casebaton_login`), `nonce`, `aud`/`azp`, and exact MFA `acr == CASEBATON_OIDC_REQUIRED_ACR`. First sign-in with verified `email` claim accepts an open unexpired invitation (`accept_invitation`) if the inviter is still an active administrator. Session binds to current journal `recovery_generation` and expires at `min(id_token.Expiry, now + 8h)`. |
| Result | Sets `__Host-casebaton_staff` (`HttpOnly; Secure; SameSite=Lax`) or rehearsal `casebaton_staff` cookie; `GET /v1/session` returns `facilityId`, `csrfToken`, `timeZone`, active `grants`, and default visible session. `POST /v1/logout` revokes `staff_session` immediately (`204`). |
| Failure | Refused OIDC redirects to `/?signin={expired\|mfa_required\|not_registered\|failed}`; sign-out lands on `/?signin=signed_out` (never auto-retriggers SSO). |

Examples:
- Given an invited surgeon whose hospital IdP returns `acr = urn:hospital:mfa` and `email_verified = true`, when they complete `/auth/callback`, then `staff`, `staff_profile` and `surgeon` grants are created atomically and the browser lands on `/`.
- Given the operator bumps `journal/generation` from `1` to `2`, when a clerk calls `GET /v1/session` with a gen-1 cookie, then the server returns `401 sign_in_required` with `signInUrl: "/auth/login"`.

### UC2 Register verified sessions, patients, cases and booking identities (intake) [R0]
| | |
| --- | --- |
| Actor | Theatre Clerk, Hospital Booker (scoped intake grants) |
| Inputs | `GET /sources/{source}/intake-options`; `POST /sources/{source}/sessions`; `POST /sources/{source}/cases`; `POST …/waiting-observations`; `POST …/booking-identities` |
| Rules | Requires `imports_enabled = true`, active `source_epoch`, and fresh `observedAt` (`<= now` and within `list_max_age`). `intake-options` omits rooms/surgeons overlapping an optional `[startsAt, endsAt)` window and omits the caller from assignees (`intake_self_assignment` blocked). Linking to `existingPersonId`/`existingCaseId` requires `link_existing_intake_identity`. |
| Result | Creates `theatre_session`, `person` + `operative_case` + initial `case_assignment` + verified `source_entity` / `identity_link_revision`, waiting `booking_endpoint`, or `booking` identity link in one transaction with receipt and audit. |
| Failure | Stale `observedAt` → `422 source_observation_not_current`; assignee lacking practice authority → `422 intake_assignment_without_authority`; duplicate active source key → `409 identity_conflict`. |

Example: given an empty provisioned facility, when the clerk registers session `S11`, patient+case `D` (left cataract, `urgent`), and booking identity `B440`, then a subsequent CSV list naming `B440`/`C731`/`P4` publishes cleanly against those verified links.

### UC3 Upload and publish a full theatre list [R0]
| | |
| --- | --- |
| Actor | Theatre Clerk (`import_list` on source) + System import worker |
| Inputs | `POST /imports` multipart `manifest` (JSON ≤ 8 KiB) + `roster` (UTF-8 CSV ≤ 2 MiB, ≤ 1,000 rows); poll `GET /imports/{import}` |
| Rules | Validates manifest schema v1, `kind = "full"`, facility match, SHA-256 digest of exact CSV bytes, and reserves `(epoch_id, session_id, file_key)` and `(epoch_id, session_id, revision)` atomically before returning `202`. Background worker locks session (`lock_import_session`) and source links (`lock_import_links`), validates every row and verified identity link, then either publishes all `booking_observation` rows + updates `theatre_session.published_import_id` + updates `booking.current_observation_id` + opens funding/clinical-review tasks + detects missing bookings in one commit, OR rejects the whole file leaving the previous publication visible. |
| Result | `202` receipt (`commandId`, `importId`, `statusUrl`); `GET /imports/{import}` transitions `received` → `published` or `rejected` (with `problem: {code, record, field}`, never raw patient values) alongside current `publishedRevision`. |
| Failure | Reused `fileId`/`revision` with different bytes → `rejected` with `source_conflict` + `source_issue`; bad interval on row 2 → `rejected` with `invalid_interval`, record `2`, field `endsAt`; prior revision stays live. |

Examples:
- Given Rev 7 is published on `S11`, when the clerk uploads Rev 8 with `endsAt == startsAt` on record 2, then `GET /imports/I8` reports `state: "rejected"`, `publishedRevision: 7`, `problem: {code: "invalid_interval", record: 2, field: "endsAt"}`.
- Given Rev 9 fixes the time and changes surgeon `DR4` → `DR5`, when uploaded, then Rev 9 publishes, Case D advances to version 4, and the earlier `invalid_interval` issue auto-resolves while `T1` keeps its task ID.

### UC4 Review source issues and replace verified source identifiers [R0]
| | |
| --- | --- |
| Actor | Source Owner or Deputy (`review_source_identity`) |
| Inputs | `GET /sources/{source}/issues`; `POST …/issues/{issue}/actions` (`handover` or `reconcile`); `POST …/identity-links/lookup`; `POST …/identity-links/{entity}/replacements` |
| Rules | Missing bookings, clinical mismatches and rejected-file disputes create `source_issue` rows that hold dependent funding/offer decisions. `replace_source_identity` locks active epoch + entity (`lock_source_identity`), verifies `If-Match` revision, retracts the old entity link and inserts the replacement `source_entity` + `identity_link_revision` keeping the same local `person`/`case`/`booking` ID. |
| Result | Issue handed over or reconciled (with `resolution_ref`), or source key cleanly replaced without losing case history. |
| Failure | Reconciling a booking mismatch without a matching replacement publication → `422 verified_replacement_publication_required`; existing replacement key → `409 replacement_key_already_exists`; stale revision → `412 version_changed`. |

Example: given hospital booking ID `B440` was renumbered to `B441` on the hospital system, when the source owner replaces `B440` with `B441` against `If-Match: "1"`, then local booking `B17` and case `D` keep their identity and task history.

### UC5 Work the queue, manage tasks and resolve clinical list mismatches [R0]
| | |
| --- | --- |
| Actor | Theatre Clerk, Funding Liaison, Surgeon, Anaesthetist, Pharmacy, Theatre Lead |
| Inputs | `GET /worklist`; `GET /workspace`; `GET /tasks`; `GET /tasks/{task}`; `POST /tasks/{task}/actions` (`acknowledge`, `handover`, `escalate`, `resolve`) |
| Rules | Every task has an immutable 5-field key `(facility_id, case_id, requirement_kind, context_kind, context_id)`. `effective_task_state()` recomputes expiry on read so stale evidence surfaces as `open` even without a background sweep. Workflow actions alone cannot resolve a funding task (requires valid evidence). Resolving a `clinical_list_review` task requires the assigned clinician (`verify_clinical`) confirming the corrected `bookingObservationId` after the source issue is cleared (`clinical_list_review_ready()`). |
| Result | Task state/owner advances, `task_revision` appends, and case `version` increments on reassignment. |
| Failure | Resolving a funding task via `POST /tasks/{task}/actions` → `422`; stale `If-Match` → `412 version_changed`. |

Example: given Rev 7 listed `right` eye while Case D's intended side is `left`, when published, both a `source_issue` (`booking_clinical_mismatch`) and a `clinical_list_review` task open; only after a corrected full list publishes `left` and the source owner reconciles the issue can the surgeon resolve `clinical_list_review`.

### UC6 Verify funding or clinical/anaesthesia/resource readiness (with stale-save & lost-reply recovery) [R0]
| | |
| --- | --- |
| Actor | Assigned Funding Liaison (`verify_funding`), Surgeon (`verify_clinical`), Anaesthetist (`verify_anaesthesia`), Pharmacy (`verify_resources`) |
| Inputs | `GET /cases/{case}[?bookingId=\|openingId=]`; `POST /cases/{case}/evidence` (`If-Match`, `Idempotency-Key`); `GET /command-receipt` |
| Rules | Locks booking/opening, policy and active source epoch (`lock_funding_list` / `lock_opening_funding` / `lock_readiness_source`), checks current grant/assignment and `If-Match` case version (and `openingVersion` for opening checks). Appends immutable `readiness_evidence`, advances case version, and resolves the matching task ONLY if `funding_applies()` / readiness scope covers the current booking or opening. Recording valid approval for the *wrong* date still saves the evidence (`200`) while keeping the task `open` and `fundingStatus: "needs_verification"`. |
| Result | Returns `evidenceId`, `caseVersion`, `taskId`, `taskState`, `fundingStatus`/`status`, `commandId`. Lost reply recovered via `GET /command-receipt` (`Command-Operation: record_case_evidence` or `record_readiness_evidence`) or identical retry. |
| Failure | Surgeon changed from `DR4` to `DR5` while form was open → `412 version_changed`; expired observation or open source hold → `422 requirements_unmet` (with `reason` and `owner`, zero writes); revoked grant on receipt lookup → `403 not_permitted`. |

Examples:
- Given Case D advanced to v4 on Rev 9 (`DR5`), when the liaison saves the old form with `If-Match: "3"`, then `412 version_changed` returns with `currentVersion: 4` and zero writes.
- Given the liaison reloads v4, saves `APP-91` for `DR5` on Monday, and the HTTP response drops after commit, when they call `GET /command-receipt` with the same `Idempotency-Key`, then the saved v5 receipt returns with one `readiness_evidence` row and one `task_revision` closure.

### UC7 Record follow-up for a released (cancelled or deferred) booking [R0/R1]
| | |
| --- | --- |
| Actor | Theatre Lead / Hospital Booker (`record_release_follow_up`) |
| Inputs | `GET /released-bookings`; `GET /bookings/{booking}/release-follow-up`; `POST /bookings/{booking}/release-follow-up {bookingObservationId}` |
| Rules | Triggered only by an explicit published `cancelled` or `deferred` observation (a missing row creates a `source_issue`, never an automatic release). `ensure_release_follow_up()` creates/reopens one `displacement_follow_up` task owned by the source owner with deputy escalation, and `booking_release_work` withdraws obsolete readiness tasks on the released booking. |
| Result | `201` with `taskId`, `ownerStaffId`, `bookingObservationId`, `disposition`. |
| Failure | Booking still `booked` → `422 booking_unreleased`; stale observation → `412 version_changed`; open source issue → `422 release_needs_review`. |

Example: given Patient A cancels Monday 08:00–08:40 on the published list, when the theatre lead records release follow-up, then Patient A gets an owned `displacement_follow_up` task even if an emergency later takes the room.

### UC8 Approve or withdraw a staffed opening [R1]
| | |
| --- | --- |
| Actor | Theatre Lead / Hospital Booker (`approve_opening`, `withdraw_opening`) |
| Inputs | `POST /openings {followUpTaskId, bookingObservationId, resourceCheckRef, observedAt, usableUntil}`; `GET /openings[/{opening}]`; `POST /openings/{opening}/withdrawals` (`If-Match`, `{reason}`) |
| Rules | Approval requires a verified vacant endpoint, a linked `displacement_follow_up` task (when a case was displaced), non-overlapping live bookings on the room/surgeon, fresh observation, and `now < usableUntil <= lower(slot)`. Withdrawal (`staffed` → `withdrawn`) closes open offers (releasing claims) and flags any submitted moves for review. |
| Result | `201` staffed `opening` (`version: 1`) or `201` withdrawn opening with counts `{offersClosed, movesToReview}`. |
| Failure | Overlapping active booking → `409 capacity_occupied`; cutoff after slot start → `422 invalid_cutoff`; withdrawing non-staffed opening → `409 opening_not_staffed`. |

Example: given Monday 08:00–08:40 is released and the theatre lead verifies room `OR-1`, surgeon `DR5` and staffed recovery until `07:30`, when approved, a `staffed` opening exists; if an emergency later takes `OR-1`, withdrawing the opening closes any open offer cleanly.

### UC9 Record or withdraw patient reserve permission [R1]
| | |
| --- | --- |
| Actor | Theatre Clerk (`record_reserve_permission` + case access) |
| Inputs | `GET /cases/{case}/reserve-permissions`; `POST /cases/{case}/reserve-permissions` (`If-Match` case version, `{decision, respondentRef, authorityRef, channel?, verifiedChannelRef?, preferredFrom?, preferredThrough?, restrictionsRef?}`) |
| Rules | Separate from consent to surgery and individual offer responses. `opted_in` requires `channel` (`phone`/`in_person`/`approved_message`) and `verifiedChannelRef`. Appends chained `reserve_permission` revision (`version = prev + 1`). `withdrawn` immediately blocks new offers and triggers follow-up on any active offer/move without affecting the patient's ordinary queue or existing booking. |
| Result | `201 {caseVersion, permissionId, permissionVersion, decision}`. |
| Failure | Missing `channel` on `opted_in` → `422 permission_evidence_required`; stale case version → `412 version_changed`. |

Example: given Patient B opts in by verified phone for 10–15 January, then `permissionVersion: 1` is stored; if B withdraws later, `permissionVersion: 2` blocks any new offer while Wednesday stays booked.

### UC10 Screen reserve candidates, request opening evidence and approve priority departures [R1]
| | |
| --- | --- |
| Actor | Theatre Clerk (`review_opening_candidates`, `create_offer`), Theatre Lead (`review_priority_departure`) |
| Inputs | `GET /openings/{opening}/candidates`; `POST /openings/{opening}/readiness-requests`; `POST /openings/{opening}/priority-departures`; `GET /priority-departures`; `POST /priority-departures/{departure}/decisions` |
| Rules | Candidates are ordered strictly by site `policy.rules.candidateReview.priorityOrder` (e.g., `urgent` → `routine`), then `waiting_since ASC`, then `case.id ASC`. Each row shows eligibility, exact blockers (e.g., Wednesday funding does not cover Monday), and active opening readiness requests. Offering a lower-priority candidate ahead of an eligible higher-priority one is blocked (`409 higher_priority_candidate`) unless a **different** authorised reviewer (`decided_by <> requested_by`) approves a `priority_departure` bound to that exact `opening_version` (usable once). |
| Result | Ranked candidate list + requested opening readiness tasks + audited dual-control departure decision. |
| Failure | Requester trying to approve their own departure → `403 separate_reviewer_required`; duplicate pending departure → `409 departure_pending`. |

Example: given urgent Patient U and routine Patient B are both opted in for Monday, when the clerk tries to offer B first without an approved departure, `409 higher_priority_candidate` blocks it until the theatre lead approves a documented departure reason.

### UC11 Make an expiring offer and acquire PostgreSQL claims [R1]
| | |
| --- | --- |
| Actor | Theatre Clerk (`create_offer` + case access) |
| Inputs | `POST /openings/{opening}/offers` (`If-Match` opening version, `{caseId, caseVersion, policyId, permissionVersion, originObservationId, destinationObservationId}`); `GET /offers[/{offer}]` |
| Rules | Requires `offers_enabled = true`, no `EffectsFenced`, no open `offer_pause` on case or session, valid opening & candidate eligibility (`eligibility_decision` + `eligibility_evidence`), and disjoint origin/destination slots. In one transaction (`lock_offer_context`), inserts `offer` (`expires_at = min(now + offerWindowMinutes, opening.usable_until)`); `AFTER INSERT` trigger atomically inserts `offer_person_claim` (`UNIQUE`) and `offer_resource_claim` (`btree_gist EXCLUDE`) for room and surgeon on both endpoints in deterministic lock order. |
| Result | `201 {offerId, caseId, openingId, state: "open", version: 1, expiresAt, commandId}`. |
| Failure | Competing clerk claiming same patient or overlapping room/surgeon → `409 resource_claimed` (zero partial claims); higher-priority candidate waiting → `409 higher_priority_candidate`; fenced after restore → `409 effects_fenced`. |

Example: given two clerks concurrently offer Monday 08:00–08:40 and an overlapping 08:20–09:00 slot in `OR-1`, one commits `201` and the other rolls back cleanly with `409 resource_claimed`.

### UC12 Record an offer response or expire unanswered offers [R1]
| | |
| --- | --- |
| Actor | Theatre Clerk (`record_offer_response` + case access); System offer-expiry worker (`ExpireDueOffers`, 1 s sweep) |
| Inputs | `POST /offers/{offer}/responses` (`If-Match`, `{decision: "accepted"\|"declined", respondentRef, authorityRef}`) |
| Rules | Server-side CAS requires `state = 'open'` and `response_at < expires_at` and `clock_timestamp() < expires_at`. `accepted` re-checks opening capacity and live opt-in, transitions offer to `accepted`, creates one `booking_move` (`state: 'prepared'`) in the same transaction (enforced by deferred `CONSTRAINT TRIGGER offer_acceptance_creates_move`), and transfers all existing person/resource claims to the move. `declined` or system `expired` releases all claims immediately and leaves the patient's existing booking intact. |
| Result | `201 {offerId, state, version, moveId?}` (or background expiry audited as `offer-expiry`). |
| Failure | Late acceptance at or after `expires_at` → `409 offer_expired`; race loser against expiry worker → `409 offer_state_changed` / `412 version_changed`. |

Example: given Patient B declines Monday's offer before expiry, the offer closes as `declined`, claims release atomically, and B keeps Wednesday untouched.

### UC13 Submit a prepared move and issue one journal-marked booking handoff [R1]
| | |
| --- | --- |
| Actor | Named Hospital Booker (`submit_booking_move`, `issue_booking_instruction`, `withdraw_prepared_move` + case access) |
| Inputs | `POST /moves/{move}/submit` (`If-Match`, `{origin:{reference,observedAt}, destination:{reference,observedAt}}`); `POST /moves/{move}/execution-instructions` (`If-Match`, `{}`); `POST /moves/{move}/withdrawals` (`If-Match`, `{reason}`) |
| Rules | Pre-submission `withdrawals` transitions `prepared` → `withdrawn`, opens a follow-up task and releases claims. `submit` requires `booking_enabled = true`, `booking_mode IN ('staff_mediated','adapter_mediated')`, fresh re-read of both endpoints (`observed_at >= move.created_at`), fresh `submit`-gate eligibility, and commits `state = 'submitted'`, immutable `operation_key`, named `executor_staff_id`, and `move_attempt` in one tx. `execution-instructions` requires the named executor and a live `BookingEffectJournal`: writes a create-only (`O_CREAT|O_EXCL`) `fsync`ed marker outside PostgreSQL BEFORE inserting `effect_marker_reference` and `move_handoff` (`usable_until <= min(opening.usable_until, now+2m, observed+5m, observed+list_max_age)`). **Only the first newly committed reply** receives `instructionStatus: "issued"` + `instruction`; any replay, receipt lookup, pre-existing marker, journal error, or fence returns `instructionStatus: "verify_hospital_record"`. |
| Result | `201` submitted receipt (`operationKey`, `nextAction`), then `201` one-time actionable instruction (or safe verify-only guidance). |
| Failure | Evidence changed since acceptance → `409 move_evidence_changed`; cutoff passed → `409 move_instruction_expired`; effects fenced → `verify_hospital_record`. |

Example: given Booker Sipho requests the instruction and the response drops after the journal marker commits, when Sipho retries with the same `Idempotency-Key` or reads `/command-receipt`, CaseBaton returns `instructionStatus: "verify_hospital_record"` instead of issuing a second instruction.

### UC14 Reconcile hospital readback (dual-end proof) [R1]
| | |
| --- | --- |
| Actor | Hospital Booker (`reconcile_booking_move`) or Supervisor (`supervise_booking_move` for `superseded`) |
| Inputs | `GET /moves[/{move}]`; `POST /moves/{move}/reconciliations` (`If-Match`, `{outcome, finalityRef?, origin, destination, finalArrangement?}`) |
| Rules | `unknown` and `conflict` retain all enforcing claims indefinitely with no expiry and assign a duty owner across shifts. Terminal outcomes require fresh authoritative observations (`observed_at >= submitted_at`) of BOTH endpoints plus `finalityRef` AND `check_move_arrangement()` verifying no contradictory current booking exists for the case: `confirmed` (destination `booked` for case + origin `released` or waiting-list `placed` with `noDuplicateBooking: true`) marks the opening `filled` and releases claims; `not_applied` (both ends unchanged + definitive refusal) releases claims so the opening can be re-evaluated; `superseded` (supervisor verifies an official third arrangement, patient + displacement follow-up tasks, `confirmation_suppressed = true`) marks the destination withdrawn if no longer vacant and releases claims. |
| Result | `201 {moveId, state, version, reconciliationId, commandId, task?, deadline?}`. |
| Failure | Single-endpoint proof or contradicting other current booking → `422 move_readback_does_not_match`; non-supervisor attempting `superseded` → `403 not_permitted`. |

Example: given the hospital screen froze mid-move and Sipho records `unknown`, both Monday and Wednesday stay locked across shift handover until the next booker verifies Monday `booked` + Wednesday `released` and records `confirmed`.

### UC15 Authorise and record post-confirmation patient contact [R1]
| | |
| --- | --- |
| Actor | Theatre Clerk (`authorise_patient_contact`, `record_patient_contact`), Supervisor (`supervise_patient_contact`) |
| Inputs | `GET /moves/{move}/patient-contact`; `POST /moves/{move}/patient-contact` (`If-Match`, proof refs); `POST /moves/{move}/patient-contact/{attempt}/outcomes` (`If-Match`, `{outcome, resultRef}`) |
| Rules | Requires `contact_enabled = true`, `move.state = 'confirmed'`, matching current `bookingObservationId` and `permissionId`, and a live `ContactEffectJournal` marker (`O_CREAT|O_EXCL`). If any `contact_hold` exists, confirmation is suppressed, or fresh checks fail (e.g., later booking conflict or post-submit withdrawal), returns `contactStatus: "suppressed"` and opens a 30-minute callback task rather than authorising confirmation. Outcomes `not_reached`, `wrong_recipient`, and `ambiguous` require `nextReviewAt` and open a follow-up task. |
| Result | `201` with `contactStatus: "authorised"` + one-time `instruction` (≤ 2 min `usableUntil`), OR `suppressed` / `verify_contact_record`; then `201` witnessed `contact_outcome`. |
| Failure | Move not confirmed → `409 move_not_confirmed`; booking changed since readback → `412 booking_observation_changed`; duplicate outcome on attempt → `409 contact_outcome_already_recorded`. |

Example: given Patient B withdrew after move submission and the hospital readback still confirmed Monday, `POST /patient-contact` suppresses routine confirmation and opens an urgent clinician/booker callback task.

### UC16 Witness outcome sources and record operative register, finance postings & settlements [R0/R1]
| | |
| --- | --- |
| Actor | Register Reviewer (`record_register_outcome`), Finance Reviewer (`record_finance_posting`), Source Witness (`record_outcome_observation`) |
| Inputs | `POST /sources/{source}/outcome-observations {kind: "register"\|"finance"\|"slot", reference, observedAt}`; `GET /cases/{case}/outcomes`; `POST /cases/{case}/outcomes` (`If-Match`, `kind: "register"\|"finance"\|"finance_settlement"`) |
| Rules | `operative_register_entry` is unique per `(epoch_id, register_namespace, operation_ref)`; corrections append `operative_register_revision` (`revision = prev + 1`); changing the linked `case_id` requires a `caseCorrectionRef` and access to both cases. `finance_posting` stores integer minor currency units (`amountMinor != 0`, 3-letter ISO currency); `reversal` requires `amountMinor < 0` and updates `finance_reversal_balance` atomically so partial refunds can never exceed the original posting. `finance_settlement` appends a dated settlement witness for an unsettled collection posting without mutating `finance_posting`. |
| Result | `201` immutable observation, register revision, ledger posting, or settlement witness. |
| Failure | Over-reversing a collection → `422` / `409`; missing `caseCorrectionRef` on relink → `422 invalid_case_correction`; stale case version → `412 version_changed`. |

Example: given register entry `REG-1` was linked to the wrong case, revision 2 relinks it with `caseCorrectionRef` while preserving revision 1 and ensuring the single operation is never counted twice.

### UC17 Record vacated-slot and destination dispositions [R1]
| | |
| --- | --- |
| Actor | Finance Reviewer / Register Reviewer / Hospital Booker (`record_slot_disposition`) |
| Inputs | `GET /moves/{move}/slot-dispositions`; `POST /moves/{move}/slot-dispositions` (`If-Match` move version, `{endpointKind, sourceObservationId, disposition, successorOpeningId?, registerRevisionId?, previousRevisionId?}`) |
| Rules | Tracks what happened to both the vacated origin and destination slots (`unresolved`, `staffed_opening`, `completed`, `idle`, `closed`, `censored`). `staffed_opening` requires a successor opening whose capacity observation occurred *after* terminal move reconciliation (`check_slot_disposition()`). `completed` requires a completed register revision in the same session. Append-only revision chain. |
| Result | `201` chained `slot_disposition` revision. |
| Failure | Linking a successor opening observed before reconciliation → `422`; mismatched session on completion → `422`. |

Example: after Patient B moves from Wednesday to Monday, Wednesday's origin slot is recorded as `idle` (no extra operation added) or `staffed_opening` → `completed` when waiting Patient C completes on Wednesday.

### UC18 Freeze reporting cohorts and prepare suppressed staffed-session reports [R0/R1]
| | |
| --- | --- |
| Actor | Report Reviewer (`manage_report_cohort`, `prepare_session_report`, `view_session_report`) |
| Inputs | `GET /reports/cohorts`; `POST /reports/cohorts`; `POST /reports/sessions {cohortId, sourceAsOf, previousRunId?}`; `GET /reports/sessions?cohortId=&revision=` |
| Rules | `reporting_cohort` freezes eligible sessions (including zero-completion sessions) and cases BEFORE `analysis_cutoff_at` (`defined_at < analysis_cutoff_at`). `POST /reports/sessions` runs `session-report/v3` using only register/finance/slot revisions known at `sourceAsOf`, following vacated-slot chains to closure and censoring unresolved tails. `GET /reports/sessions` suppresses any measure whose denominator or partition cell count falls below `policy.rules.reportingMinimumCellSize` (`suppressed: true`, omitting values). Later source corrections create a new revision leaving earlier runs immutable. |
| Result | `201` frozen cohort or versioned `report_run` (`revision: 1, 2, …`); `200` dated measures with numerator, denominator, exclusions, missing counts, or suppression flags. |
| Failure | Missing policy reporting keys → `422`; cohort cutoff in the past → `422`. |

Example: given 1 completed operation across 2 sessions with `reportingMinimumCellSize = 5`, Run 1 suppresses the cell; after 5+ completions arrive, Run 2 reports the updated totals while Run 1 retains its original snapshot.

### UC19 Work the finance queue and raise/answer finance queries [R0/R1]
| | |
| --- | --- |
| Actor | Finance Reviewer (`record_finance_posting`, `record_slot_disposition`, `manage_finance_query`) |
| Inputs | `GET /finance/queue`; `POST /finance/queries {caseId, question}`; `POST /finance/queries/{query}/answers {answer}` |
| Rules | Finance queue surfaces register outcomes, collections, settlements, confirmed moves needing slot dispositions, and open queries using opaque IDs/refs/amounts (no clinical narratives). A query can be answered once (`answered_at IS NULL`). |
| Result | `200` finance queue; `201` opened or answered `finance_query`. |
| Failure | Answering an already-closed query → `409 query_closed`. |

Example: given a completed case lacks a remittance settlement after 30 days, finance raises a query on the case; once answered by the billing clerk, the query closes immutably.

### UC20 Administer site members, invitations and read the audit log [R0]
| | |
| --- | --- |
| Actor | Site Administrator (`manage_membership`, `view_audit`) |
| Inputs | `GET /members`; `POST /members/{staff}/actions` (`assign_role`, `remove_role`, `suspend`, `restore`, `save_profile`); `POST /invitations`; `POST /invitations/{invitation}/withdrawals`; `GET /audit` |
| Rules | All membership mutations execute via `SECURITY DEFINER` SQL functions (`assign_member_role`, `remove_member_role`, `set_member_active`, `save_member_profile`, `invite_member`, `withdraw_invitation`) so the runtime DB role never holds direct write access to `staff` or `staff_grant`. An administrator **cannot** modify their own roles or suspend themselves (`403 own_membership`). Suspending a member immediately revokes all their `staff_session` rows. Inviting enqueues a zero-PII `email.invitation` outbox event (14-day expiry). `GET /audit` pages newest first (`limit <= 200`, `before` cursor) via `read_audit()`. |
| Result | Updated membership/roles/profile, queued invitation email, or newest-first audit page. |
| Failure | Self-role change or self-suspension → `403 own_membership`; duplicate active email → `409 already_member`. |

Example: when an administrator suspends a departing funding liaison, every open browser session for that liaison fails immediately on its next request with `401 sign_in_required`.

### UC21 Manage duty roster and shift handover notes [R1]
| | |
| --- | --- |
| Actor | Theatre Lead (`manage_duty`) and operational staff (`view_worklist`) |
| Inputs | `GET /duty`; `POST /duty {dutyCode, staffId, until}`; `POST /handover {body, baseRevision}` |
| Rules | Four canonical duty codes: `duty_coordinator`, `clinical_lead`, `theatre_lead`, `booker_on_call`; `until` must be in the future and ≤ 14 days ahead. Handover saves append a numbered `handover_note` revision (`body <= 4000` chars) guarded by optimistic concurrency on `baseRevision` (not `If-Match`). |
| Result | `201` duty assignment or handover revision. |
| Failure | Stale `baseRevision` → `412 version_changed`; `until > 14d` → `422 invalid_duty`. |

Example: before shift end, the outgoing coordinator saves handover revision 4 noting an `unknown` move; if a colleague saved revision 4 first, the second save returns `412` so nothing is overwritten.

### UC22 Fence, scan, reconcile and release recovery after a database restore [R1]
| | |
| --- | --- |
| Actor | Operator (journal generation bump) + Supervisor (`manage_recovery`) |
| Inputs | `GET /recovery`; `POST /recovery/reviews` (`If-Match` generation, `{commonPoint}`); `POST /recovery/reviews/{review}/resolutions` (`If-Match` review version, `{dispositionRef}`); `POST /recovery/releases` (`If-Match` generation, `{sourceReviewRef}`) |
| Rules | After restoring PostgreSQL to time `commonPoint`, the operator increments `journal/generation` (`N → N+1`). All gen-`N` sessions immediately fail (`401`), and gen-`N+1` sessions start with `EffectsFenced = true` (blocking offers, move submit, handoff and contact). `scan_recovery` inspects every marker file in the independent journal for the facility, creates a `recovery_gate` and one `recovery_review` per marker missing from the restored DB (or created after `commonPoint`). `release_recovery` succeeds ONLY when zero unresolved `recovery_review` rows remain for that generation. |
| Result | `recovery_gate.released_at` set, `effectsFenced: false`, normal supervised operation resumes. |
| Failure | Attempting release while pending reviews exist → `409`; stale generation `If-Match` → `412 generation_changed`. |

Example: given a booking handoff and patient call occurred after the nightly dump, after restore and generation bump `1 → 2`, `POST /recovery/reviews` surfaces both orphan markers and blocks all new offers until both are verified against hospital records and resolved.

### UC23 Open, read and revoke a restricted case export [R1]
| | |
| --- | --- |
| Actor | Authorised staff (`export_case` + case access) |
| Inputs | `POST /cases/{case}/exports {purpose}`; `GET /exports/{export}`; `POST /exports/{export}/revocations` (`If-Match: "1"`, `{reason}`) |
| Rules | Requires `export_enabled = true` AND an active `retention_rule` (`data_class = 'case_export'`, `start_event = 'created'`, `disposal_method = 'expire_access'`). `GET /exports/{export}` serves current case facts directly (no unencrypted export file written to disk) ONLY to the original requester while their grant is active, before `expires_at`, and while `revoked_at IS NULL`. Every open and read is audited. |
| Result | `201 {exportId, caseId, expiresAt, version: 1, commandId}`; `200` scoped export view; `201` revoked export. |
| Failure | Missing retention rule → `409 export_retention_required`; expired or revoked export → `410 export_unavailable`; different user → `403`/`404`. |

Example: given an export is created under a 24-hour retention rule and revoked 10 minutes later, any subsequent `GET /exports/{export}` returns `410 export_unavailable`.

### UC24 Deliver staff invitations and work-waiting email notices [R0, System]
| | |
| --- | --- |
| Actor | System email outbox worker (`QueueWorkNotices` + `DeliverNextEmail`) |
| Inputs | Pending `outbox_event` rows (`email.invitation`, `email.work_waiting`) + `staff_profile` + open `work_task` revisions |
| Rules | Every minute, `QueueWorkNotices` acquires a per-facility advisory lock, counts new open tasks assigned by another actor since `staff_profile.work_noticed_until`, queues a zero-PII summary (`email.work_waiting`) and advances `work_noticed_until`. `DeliverNextEmail` leases 1 pending row (`FOR UPDATE SKIP LOCKED`, 2-minute lease), sends over TLS 465 / STARTTLS (or `.eml` files in rehearsal), retries on quadratic backoff (`attempt^2` minutes: 1, 4, 9, 16, 25, 36, 49 min), and quarantines after 8 attempts. Never includes patient names, procedures or clinical details. |
| Result | `outbox_event.state = 'done'` and `delivery_attempt.outcome = 'delivered'`. |
| Failure | Crash mid-send → lease expires after 2 minutes, attempt marked `ambiguous`, event returns to `pending`; 8th failure → `quarantined`. |

Example: when a surgeon is assigned 2 new clinical reviews, within 1 minute the outbox queues one plain-text email reading `"2 new items of work have been assigned to you"` with a link to `/`.
