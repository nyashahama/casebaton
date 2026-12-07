# Staff API

The staff API is a JSON API over HTTPS. The staff browser app calls it from the same origin. Each process serves one facility. Facility routes start with `/v1/facilities/{facility}`, where `{facility}` is the `facilityId` code from `GET /v1/session`. The tables below leave that prefix out.

Read the conventions on this page first, then use the [endpoint index](#endpoint-index) to find the page for a route. `make test-docs` checks that the index lists every route the server registers, and nothing else.

## Try it locally

Run `make setup` and then `make staff`. In a second terminal, run `make staff-accounts` for the passwords. The facility code is `F1`.

```sh
curl -c jar -H 'Content-Type: application/json' \
  -d '{"username":"clerk","password":"<from make staff-accounts>"}' \
  http://127.0.0.1:8090/v1/login
curl -b jar http://127.0.0.1:8090/v1/session
curl -b jar http://127.0.0.1:8090/v1/facilities/F1/tasks
```

| Account | Use it for |
| --- | --- |
| `clerk` | List uploads, reserve permission, offers and patient contact |
| `liaison` | Funding evidence |
| `booker` | Released bookings, openings and booking moves |
| `supervisor` | Clinical review, readiness evidence, reports and recovery |
| `manager`, `surgeon`, `anaesthetist`, `pharmacy`, `finance`, `admin` | The other workspaces, each with its role's standard bundle |

The sample booking is `00000000-0000-4000-8000-000000000060` and its case is `00000000-0000-4000-8000-000000000040`. Run `make test-api` to call every route through a signed-in synthetic workflow over loopback HTTP and print the statuses it saw.

## Conventions

### Sign-in and sessions

The rehearsal signs in with `POST /v1/login` and a local username and password, and only answers on a loopback address. A hospital deployment signs in through the hospital's OpenID Connect provider: open `/staff` or `/auth/login` as a top-level navigation. [Facility setup](../facility-setup.md)

`GET /v1/session` returns `facilityId` (the facility code), `csrfToken`, `timeZone`, the default visible theatre session and whether the user can upload lists or verify funding. Send the session cookie on every request and the token as `X-CSRF-Token` on every POST. `POST /v1/logout` ends the session and returns `204`.

A signed-out or expired request returns `401` with `{"code":"sign_in_required"}`. On a facility deployment the reply also carries `signInUrl`. Open it as a top-level navigation to sign in again.

### Commands and idempotency

A command is a POST that changes state. Send a new `Idempotency-Key` for each new intent. If the reply is lost, send the same key and the same body again to get the saved result. Reusing a key with a different body returns `409 key_reused`.

To recover a lost reply without the original body, call `GET /command-receipt` with the original `Idempotency-Key` and the command's operation name in `Command-Operation`. The [endpoint index](#endpoint-index) gives each command's operation. The service checks the caller's current authority before it returns a saved receipt, so a receipt can be refused once access has been withdrawn.

A command reply includes the IDs of what it saved and a `commandId`. Booking and contact instructions appear only in the first reply. Their receipts tell staff to check the hospital record instead.

```sh
curl -b jar -H 'Content-Type: application/json' -H "X-CSRF-Token: $CSRF" \
  -H 'Idempotency-Key: 6c1d4f0e-offer-response' -H 'If-Match: "1"' \
  -d '{"decision":"declined","respondentRef":"patient-verified","authorityRef":"hospital-identity-check"}' \
  http://127.0.0.1:8090/v1/facilities/F1/offers/$OFFER/responses
```

### Versions

A versioned read returns a quoted `ETag`, such as `"3"`. Send it back as `If-Match` on the write. A missing version returns `428 version_required`. A version that has moved on returns `412 version_changed`, so read the record again before retrying.

### Errors

An error body has one field, `code`, such as `{"code":"offer_expired"}`. The status gives the kind of failure. Each page lists the codes its routes return.

| Status | Meaning |
| --- | --- |
| `400` | Malformed body, key or version header |
| `401` | Sign in again |
| `403` | Current authority does not allow the action |
| `404` | Not found, or outside the caller's scope |
| `409` | Conflicts with current state, such as a claimed slot or a reused key |
| `410` | No longer available, such as an expired export |
| `412` | The record changed after it was read |
| `415` | The body must be `application/json` |
| `422` | The evidence or input does not satisfy the rule |
| `428` | `If-Match` is required |

### Queues and paging

Queues return `items` and `nextCursor`. Pass `limit` from 1 to 100 (default 50), and pass the returned cursor back as `cursor` until it is `null`. Report cohorts page with `nextAfter` instead.

### Times and references

Send times as RFC 3339 with an offset, such as `2027-01-08T10:00:00+02:00`. Dates without a time use the facility calendar. A field ending in `Ref` holds an opaque reference to a record in the hospital's own system, such as `hospital-review-42`. Never put names, diagnoses, contact details or documents in a reference. The [glossary](../glossary.md) defines terms such as epoch, observation and readback.

## Endpoint index

### Session

| Route | Purpose |
| --- | --- |
| `POST /v1/login` | Sign in to the local rehearsal |
| `GET /v1/session` | Read the session, CSRF token and default theatre session |
| `POST /v1/logout` | End the session |
| `GET /command-receipt` | Recover a lost command reply by key and operation |

### [Hospital lists and sources](lists-and-sources.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `POST /imports` | [Upload a full theatre list](lists-and-sources.md#publish-a-theatre-list) | `import_list` |
| `GET /imports/{import}` | Poll an upload until it is published or rejected | |
| `GET /sources` | [List sources, epochs and sessions](lists-and-sources.md#find-source-and-session-ids) | |
| `GET /sources/{source}/issues` | [List missing and conflicting source records](lists-and-sources.md#review-missing-and-conflicting-source-records) | |
| `POST /sources/{source}/issues/{issue}/actions` | Hand over or reconcile a source issue | `record_source_issue_action` |
| `POST /sources/{source}/identity-links/lookup` | [Look up a verified source key](lists-and-sources.md#replace-a-verified-source-identifier) without changing it | |
| `POST /sources/{source}/identity-links/{entity}/replacements` | Replace a verified source key | `replace_source_identity` |
| `POST /sources/{source}/outcome-observations` | [Witness a register, finance or slot record](lists-and-sources.md#witness-outcome-source-evidence) | `record_outcome_observation` |

### [Verified intake](intake.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /sources/{source}/intake-options` | [Read approved rooms, surgeons, practices and staff](intake.md#select-approved-intake-references) | |
| `POST /sources/{source}/sessions` | [Register a staffed theatre session](intake.md#register-the-staffed-session) | `register_intake_session` |
| `POST /sources/{source}/cases` | [Register a verified patient and case](intake.md#register-the-verified-case) | `register_intake_case` |
| `POST /sources/{source}/cases/{case}/waiting-observations` | [Verify a waiting-list entry](intake.md#verify-the-waiting-list-entry) | `record_waiting_observation` |
| `POST /sources/{source}/cases/{case}/booking-identities` | [Register a new booking identity](intake.md#register-the-booking-identity-and-publish-the-roster) | `register_booking_identity` |

### [Assigned work and case evidence](work-and-evidence.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /worklist` | [Funding worklist for a theatre session](lists-and-sources.md#find-source-and-session-ids) | |
| `GET /workspace` | [Case directory for the workspace](work-and-evidence.md#read-the-workspace-directory-and-closed-work) | |
| `GET /tasks` | [List assigned tasks](work-and-evidence.md#read-and-route-assigned-work) | |
| `GET /tasks/{task}` | Read one task, including its [clinical review](clinical-review.md) | |
| `POST /tasks/{task}/actions` | Acknowledge, hand over, escalate or resolve a task | `record_task_action` |
| `GET /cases/{case}` | Read case facts for a booking or a proposed opening | |
| `POST /cases/{case}/evidence` | Record [readiness evidence](work-and-evidence.md#record-clinical-anaesthesia-or-resource-evidence) or [funding evidence](work-and-evidence.md#verify-funding-for-a-proposed-opening) | `record_readiness_evidence` or `record_case_evidence` |

### [Openings and offers](openings-and-offers.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /bookings/{booking}/release-follow-up` | [Read a released booking and its follow-up](openings-and-offers.md#record-follow-up-for-a-released-booking) | |
| `POST /bookings/{booking}/release-follow-up` | Give the displaced patient a follow-up owner | `record_release_follow_up` |
| `GET /released-bookings` | [List released bookings and their follow-up](openings-and-offers.md#list-released-bookings) | |
| `POST /openings` | [Approve a staffed opening](openings-and-offers.md#approve-a-staffed-opening) | `approve_opening` |
| `GET /openings` | [Queue of staffed openings](work-and-evidence.md#pick-up-work-from-another-staff-member) | |
| `GET /openings/{opening}` | Read an opening and its version | |
| `POST /openings/{opening}/withdrawals` | [Withdraw lost capacity](openings-and-offers.md#withdraw-a-staffed-opening) | `withdraw_opening` |
| `GET /cases/{case}/reserve-permissions` | [Read the patient's reserve choice](openings-and-offers.md#record-the-patients-reserve-choice) | |
| `POST /cases/{case}/reserve-permissions` | Record an opt-in or a withdrawal | `record_reserve_permission` |
| `GET /openings/{opening}/candidates` | [Review reserve candidates](openings-and-offers.md#review-reserve-candidates-for-an-opening) | |
| `POST /openings/{opening}/offers` | [Make one expiring offer](openings-and-offers.md#create-a-provisional-offer) | `create_offer` |
| `GET /offers` | [Queue of open offers](work-and-evidence.md#pick-up-work-from-another-staff-member) | |
| `GET /offers/{offer}` | Read an offer and its version | |
| `POST /offers/{offer}/responses` | [Record an acceptance or decline](openings-and-offers.md#record-an-offer-response) | `record_offer_response` |
| `POST /openings/{opening}/readiness-requests` | [Ask owners for a candidate's opening evidence](openings-and-offers.md#request-a-candidates-opening-evidence) | `request_opening_readiness` |
| `POST /openings/{opening}/priority-departures` | [Ask to offer out of priority order](openings-and-offers.md#ask-to-depart-from-priority-order) | `request_priority_departure` |
| `GET /priority-departures` | List departure requests | |
| `POST /priority-departures/{departure}/decisions` | Approve or decline a request as a second person | `decide_priority_departure` |

### [Booking moves and patient contact](moves-and-contact.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /moves` | [Queue of booking and contact work](work-and-evidence.md#pick-up-work-from-another-staff-member) | |
| `GET /moves/{move}` | Read a move, its version and its readback | |
| `POST /moves/{move}/submit` | [Submit a prepared move](moves-and-contact.md#submit-a-prepared-move) | `submit_booking_move` |
| `POST /moves/{move}/execution-instructions` | [Issue the instruction to the hospital booker](moves-and-contact.md#issue-the-hospital-booking-instruction) | `issue_booking_instruction` |
| `POST /moves/{move}/reconciliations` | [Record the hospital result](moves-and-contact.md#reconcile-the-hospital-result) | `reconcile_booking_move` |
| `POST /moves/{move}/withdrawals` | [Withdraw a move before submission](moves-and-contact.md#withdraw-a-prepared-move) | `withdraw_prepared_move` |
| `GET /moves/{move}/patient-contact` | [Read the contact status](moves-and-contact.md#authorise-and-record-patient-contact) | |
| `POST /moves/{move}/patient-contact` | Authorise one contact attempt | `authorise_patient_contact` |
| `POST /moves/{move}/patient-contact/{attempt}/outcomes` | Record the witnessed contact result | `record_patient_contact` |

### [Outcomes and reports](outcomes-and-reports.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /cases/{case}/outcomes` | [Read register revisions and ledger postings](outcomes-and-reports.md#record-operative-register-and-finance-outcomes) | |
| `POST /cases/{case}/outcomes` | Record a register entry, finance posting or settlement | `record_register_outcome`, `record_finance_posting` or `record_finance_settlement` |
| `GET /moves/{move}/slot-dispositions` | [Read what happened to a move's slots](outcomes-and-reports.md#record-a-move-slots-disposition) | |
| `POST /moves/{move}/slot-dispositions` | Record a slot's reviewed disposition | `record_slot_disposition` |
| `GET /reports/cohorts` | [List report cohorts](outcomes-and-reports.md#define-and-list-report-cohorts) | |
| `POST /reports/cohorts` | Freeze a cohort of sessions and cases | `manage_report_cohort` |
| `POST /reports/sessions` | [Prepare a staffed-session report](outcomes-and-reports.md#prepare-and-read-comparable-staffed-session-reports) | `prepare_session_report` |
| `GET /reports/sessions` | Read the latest or a saved report revision | |
| `GET /finance/queue` | [Finance work without record IDs](outcomes-and-reports.md#work-the-finance-queue) | |
| `POST /finance/queries` | Raise a finance query on a case | `raise_finance_query` |
| `POST /finance/queries/{query}/answers` | Answer a finance query once | `answer_finance_query` |

### [Site administration, duty and staff email](site-administration.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /members` | [Members, roles, invitations and practices](site-administration.md#manage-site-membership) | |
| `POST /members/{staff}/actions` | Assign or remove a role, suspend, restore or correct a profile | `manage_member` |
| `POST /invitations` | Invite someone by email | `invite_member` |
| `POST /invitations/{invitation}/withdrawals` | Withdraw an invitation | `withdraw_invitation` |
| `GET /audit` | Read the audit log, newest first | |
| `GET /duty` | [Duty roster and handover note](site-administration.md#keep-the-duty-roster-and-handover) | |
| `POST /duty` | Assign a duty until a time | `assign_duty` |
| `POST /handover` | Save a new handover revision | `save_handover` |

### [Recovery and restricted export](recovery-and-export.md)

| Route | Purpose | Receipt operation |
| --- | --- | --- |
| `GET /recovery` | [Read the recovery generation and reviews](recovery-and-export.md#review-a-restored-database) | |
| `POST /recovery/reviews` | Scan for possible hospital effects after a restore | `scan_recovery` |
| `POST /recovery/reviews/{review}/resolutions` | Resolve one review | `resolve_recovery_review` |
| `POST /recovery/releases` | Lift the fence once every review is resolved | `release_recovery` |
| `POST /cases/{case}/exports` | [Open a time-limited case export](recovery-and-export.md#open-a-restricted-case-export) | `export_case` |
| `GET /exports/{export}` | Read an open export | |
| `POST /exports/{export}/revocations` | Revoke an export | `revoke_case_export` |

## Related

- [Functional requirements](../requirements.md) lists what the backend must do (`FR-01`–`FR-18`) and how each requirement is accepted.
- [Interfaces and contracts](../design/08-interfaces.md) and the [OpenAPI 3.1 contract](../design/openapi.yaml) explain why the API is shaped this way.
- [Domain rules and booking protocol](../design/07-rules.md) follows an offer, move and readback from start to finish.
