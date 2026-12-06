# Backend API integration

Use the existing staff session for these requests. Send the session cookie and `X-CSRF-Token` on POST. Unless stated otherwise, the routes below are relative to `/v1/facilities/{facility}`. Keep `/v1` on the same browser origin as the frontend. Use a new `Idempotency-Key` for a new intent. Resend the original key and payload when a reply is lost. Read a receipt with `GET /command-receipt`, the same key and the operation in `Command-Operation`.

For a configured hospital, open `/` or `/auth/login` to start facility sign-in. Use `GET /v1/session` to obtain the CSRF token, facility code and default visible theatre session. Facility sign-in is bound to the issuer, subject and approved MFA class. [Facility setup](facility-backend.md)

The workspace uses the active roles and capabilities in the session to show staff navigation. `GET /workspace` under the facility prefix lists case references and current booked rows visible under `view_case`. The optional `after` parameter takes the last case UUID from `nextCursor`. `GET /tasks?state=closed` lists resolved and withdrawn assigned tasks. Use `state=all` for both open and closed work. `GET /moves?state=closed` lists completed moves within a booker’s case scope.

Staff can register new sessions and patients through verified intake, correct mismatches through the assigned clinical task, and reconcile patient and theatre results in separate reporting measures. [Verified intake](backend-intake.md) · [Clinical list review](backend-clinical-review.md) · [Reporting definitions](backend-reporting.md)

For the synthetic database, run `make setup`, then `make staff`. In a second terminal run `make staff-accounts`. POST a local username and password to `/v1/login`, keep the cookie, and use `GET /v1/session` to get the CSRF token. The facility is `F1`. Use `booker` for release, opening and move commands, `clerk` for reserve and contact, `liaison` for funding, and `supervisor` for clinical review, reporting and recovery. The sample booking is `00000000-0000-4000-8000-000000000060` and its case is `00000000-0000-4000-8000-000000000040`.

Use the quoted `ETag` as `If-Match` on versioned writes. Errors return a JSON `code`. A `401` prompts sign-in, `403` means current authority rejected the action, and `404` can mean the record is outside the caller's scope. A `412` calls for a fresh read before another attempt. Booking and contact instructions appear only on first issuance. Their receipts direct staff to verify the hospital record.

Run `make test-api` to see the observed HTTP statuses for every route. It checks each route with a signed-in synthetic workflow over loopback HTTP, then verifies the signed-out response against the running staff binary. `make test` also checks the database schema, restore, concurrent claims and receipt recovery.

## Publish a theatre list

Send `POST /imports` with the source's `import_list` grant and a multipart form containing `manifest` (JSON) and `roster` (CSV). In a browser, append the roster as its original `File`, or as a `Blob` built from the exact bytes used for the manifest's SHA-256 digest. A string form field can change the line endings and produce `digest_mismatch`. The roster accepts `booked`, `cancelled` and `deferred`. [Manifest and roster fields](../design/list-and-funding.md#what-the-clerk-uploads)

A `202` means the service saved the upload. Poll the returned `statusUrl` until `state` is `published` or `rejected`. A rejected revision leaves the last published list in place. Recover the submission with `Command-Operation: import_list`.

## Find source and session IDs

`GET /sources` returns source IDs, source references, active epoch IDs and keys, and the scheduled sessions in the caller's source scope. Session entries include the UUID and source reference, dates, room and provider references. Use the source UUID in source-review paths and the session UUID in report cohorts. The default session window runs from 14 days ago through 60 days ahead in facility time. Send both `from` and `through` as dates to pick another window of up to 366 days.

For `GET /worklist`, omit `sessionId` to choose the current visible staffed session, then the next or most recently ended session. An empty facility returns `sourceStatus: "no_session"` and an empty item list to authorized worklist users. Use `sessionUuid` to select one of several local sessions with the same hospital reference. On a facility session, `GET /v1/session` includes `sessionRef` and `sessionUuid`. Its `sessionId` uses the UUID when the hospital reference is ambiguous.

## Pick up work from another staff member

Each queue returns `items` and `nextCursor`. Use `limit` from 1 to 100 (default 50). Pass the returned cursor as `cursor` to continue. Staff can start a new session and find their work without another person's receipt.

| Request | Rows and order | What to open next |
| --- | --- | --- |
| `GET /openings` | Staffed openings before their cutoff, earliest cutoff first. Requires `review_opening_candidates` or `approve_opening`. Each row includes `openingId`, `sessionId`, `state`, `version`, `startsAt` and `usableUntil`. | Review candidates at `/openings/{openingId}/candidates`, or inspect capacity at `/openings/{openingId}` with the approval grant. |
| `GET /offers` | Open, unexpired offers for cases the caller may view, earliest expiry first. Requires `create_offer` or `record_offer_response`. | Use `offerId` at `/offers/{offerId}`. The row includes `caseId`, `openingId`, `state`, `version` and `expiresAt`. |
| `GET /moves` | Outstanding booking or patient-contact work for cases the caller may view, oldest move first. Booking requires `submit_booking_move` or `reconcile_booking_move`. Contact requires `authorise_patient_contact` or `record_patient_contact`. | For `work: "booking"`, open `/moves/{moveId}`. For `work: "patient_contact"`, open `/moves/{moveId}/patient-contact`. Each row includes `moveId`, `caseId`, `openingId`, `state` and `version`. |

The contact queue includes confirmed moves until staff record delivery or cancellation and settle any outstanding callback. Read the detail before acting. The command checks the current grants, version and hospital evidence.

## Review missing and conflicting source records

A source owner or deputy with a `review_source_identity` grant for the source can read `GET /sources/{sourceId}/issues?limit=50`. The source ID is the local UUID. The queue returns `items` and `nextCursor`. Each item has `issueId`, `sessionId`, `importId`, `bookingId`, `reason`, `ownerStaffId`, `openedAt`, `resolvedAt`, `record`, `field` and `version`. A null booking ID means the issue covers the entire session. Pass `nextCursor` as `cursor` for the next page. The limit is 1 to 100.

Use `POST /sources/{sourceId}/issues/{issueId}/actions` and send the quoted issue version in `If-Match`. A handover changes the assignment to the authorised source owner or deputy and preserves the hold. The issue owner supplies a reference from the hospital review.

```json
{"action":"handover","ownerStaffId":"00000000-0000-4000-8000-000000000013","sourceRef":"source-review-79"}
```

Send `{"action":"reconcile","sourceRef":"hospital-export-correction-81"}` once a corrected full list has published for the session. The publication must come from the active epoch and cover the affected booking when the issue identifies one. A still-missing booking stays on hold. The command returns `422 verified_replacement_publication_required` if it cannot verify the replacement publication.

A `200` returns `commandId`, `sourceId`, `issueId`, `version`, `ownerStaffId`, `resolved` and `sourceRef`. The receipt operation is `record_source_issue_action`. Refresh the queue on `412 version_changed`.

## Replace a verified source identifier

The same source owner or deputy can look up an exact key in a source epoch with a read-only `POST /sources/{sourceId}/identity-links/lookup`. Keep the external key in the request body. Supply `epochId`, `kind` (`patient`, `case` or `booking`), `issuer` and `externalKey`. A successful lookup returns `entityId`, `targetId`, `revision` and `state`. The target is null for a retracted or disputed key.

Once the hospital has verified the replacement, send `POST /sources/{sourceId}/identity-links/{entityId}/replacements` with the lookup revision in a quoted `If-Match` header.

```json
{
  "epochId": "00000000-0000-4000-8000-000000000023",
  "externalKey": "B440-CORRECTED",
  "sourceRef": "hospital-identity-correction-17",
  "observedAt": "2027-01-08T10:00:00+02:00"
}
```

The new epoch must be active for the same source. The observation must fall within its source freshness limit. The command retires the previous key and attaches the new key to the same stable local person, case or booking using the same issuer. An already registered replacement key returns `409 replacement_key_already_exists`. Stale revisions return `412 version_changed`. Publish a corrected list to update booking observations and then reconcile any open issues on that session.

A `200` returns `commandId`, `sourceId`, `entityId`, `targetId`, `previousEntityId`, `previousRevision`, `revision` and `state`. The receipt operation is `replace_source_identity`.

## Read and route assigned work

`GET /tasks?limit=50` returns `items` and `nextCursor` for unresolved work assigned to the signed-in person or an authorised role. Pass `nextCursor` as `cursor` for the next page. The limit is 1 to 100. Each item has `taskId`, `caseId`, `kind`, `context`, `bookingId`, `openingId`, `version`, `state`, `ownerStaffId`, `ownerRole`, `escalationOwnerId`, `dueAt` and `evidenceId`. Use `GET /tasks/{taskId}` for the current assigned task, including resolved tasks.

Send `POST /tasks/{taskId}/actions` and put its quoted version in `If-Match`. Task reads and actions require `view_case` and `manage_task` for the case. The selected assignee must have both grants. Escalation uses the task's designated escalation owner.

| Action | Body |
| --- | --- |
| Acknowledge and begin an open task | `{"action":"acknowledge","reason":"reviewed the assigned work"}` |
| Assign to another staff member | `{"action":"handover","ownerStaffId":"00000000-0000-4000-8000-000000000012","reason":"named cover"}` |
| Route to the escalation owner | `{"action":"escalate","reason":"source response overdue"}` |
| Close a displaced patient's follow-up, or the follow-up for a withdrawn or superseded move | `{"action":"resolve","reason":"hospital-follow-up/FU-62"}` |

A `200` returns `commandId`, `taskId`, `caseId`, `version`, `state`, `ownerStaffId`, `evidenceId` and `action`. Handover and escalation reopen the task with its new owner. For `resolve`, give the reference to the witnessed hospital follow-up in `reason`. Funding, clinical readiness, move readback and official contact require their own evidence commands. A stale `If-Match` returns `412 version_changed`. The receipt operation is `record_task_action`.

The inbox and task detail show an expired or superseded approval as open, even between worker runs. `evidenceId` can identify the earlier proof while staff obtain a new one. A booking time change moves a readiness deadline that was set to the booking start. A room or session change also reopens a verified equipment check.

## Record clinical, anaesthesia or resource evidence

Read `GET /cases/{caseId}?openingId={openingId}` for the proposed date and provider. Send the quoted case version in `If-Match` on `POST /cases/{caseId}/evidence`. For a current booking, use `bookingId` instead of the opening fields. To record a case-level observation, omit both targets. Only the exact opening's proof can support an offer for it.

```json
{
  "kind": "clinical",
  "openingId": "6f5cccdd-41f1-47ef-bfc0-6147c1addc2c",
  "openingVersion": 1,
  "status": "verified",
  "issuer": "theatre",
  "sourceRef": "hospital-review-42",
  "observedAt": "2027-01-08T10:00:00+02:00",
  "scope": {
    "facilityId": "F1", "providerId": "DR4", "procedure": "CATARACT", "side": "left",
    "validFrom": "2027-01-11", "validThrough": "2027-01-11"
  }
}
```

The case grant must authorise the kind through `verify_clinical`, `verify_anaesthesia` or `verify_resources`. The site's `readinessIssuers` policy maps each kind to the approved source namespaces. The issuer needs an active epoch and a current observation within the corresponding `candidateReview.requirements` age. In the synthetic database, `supervisor` has the three verification grants. A source hold or a mismatch in procedure, side, provider or date blocks the save.

The allowed statuses are `verified`, `unavailable`, `denied`, `withdrawn` and `needs_review`. A verified observation closes its scoped task. The other statuses reopen it. Saves append a new proof revision and keep earlier proof. A change to case procedure or side reopens resolved checks. Booking-specific checks also reopen when the booking's scoped facts change.

A `200` returns `commandId`, `caseId`, `caseVersion`, `kind`, `evidenceId`, `taskId`, `taskState` and `status`. Recover it using `record_readiness_evidence`. A stale case or opening version returns `412` without adding evidence or changing the task.

## Record follow-up for a released booking

`GET /bookings/{bookingId}/release-follow-up` returns the current `bookingObservationId`, `disposition`, `sessionId`, `observedAt`, `startsAt`, `endsAt` and `followUpTaskId` if one exists. Both GET and POST require the facility's `record_release_follow_up` grant. Send the reviewed observation ID on POST.

```json
{"bookingObservationId":"00000000-0000-4000-8000-000000000260"}
```

A published cancellation or deferral assigns one follow-up to the source owner, with the deputy as escalation owner. Booker confirmation returns that task. A `201` includes `commandId`, `taskId`, `ownerStaffId`, `state`, `bookingId`, `bookingObservationId` and `disposition`. Its receipt operation is `record_release_follow_up`. Repeated observations preserve a completed follow-up. A new release after reinstatement reopens it. Staff can still verify capacity after the displaced patient's follow-up is complete.

Release also withdraws funding, clinical, anaesthesia and resource work tied to that booking. Reinstatement reopens work that the release withdrew. Earlier evidence and task revisions remain available. Opening-specific work keeps its own state.

Expect `412 version_changed` if the observation has been replaced, `422 booking_unreleased` if the booking was not cancelled or deferred, and `422 release_needs_review` if source freshness, procedure or side needs review. The command records follow-up. Capacity needs a separate decision.

## Approve a staffed opening

`POST /openings` requires `approve_opening` at facility scope. Give the follow-up task ID, the same current booking observation ID and the reference and observation time for the theatre lead's room, team and capacity check. The cutoff must be in the future and no later than the start of the released slot.

```json
{
  "followUpTaskId": "6f5cccdd-41f1-47ef-bfc0-6147c1addc2c",
  "bookingObservationId": "00000000-0000-4000-8000-000000000260",
  "resourceCheckRef": "resources-50",
  "observedAt": "2027-01-08T09:20:00+02:00",
  "usableUntil": "2027-01-11T07:30:00+02:00"
}
```

A `201` returns `commandId`, `openingId`, `releaseId`, `sessionId`, `followUpTaskId`, `state`, `version` and `usableUntil`. The first version is `1` and the state is `staffed`. Receipt operation is `approve_opening`. Use `GET /openings/{openingId}` with the same grant for current state and the version ETag.

Expect `409 capacity_occupied` for overlapping room or surgeon time, `422 capacity_needs_review` for a held source or an invalid capacity observation, and `422 invalid_cutoff` for a cutoff outside the allowed time.

## Withdraw a staffed opening

Send `POST /openings/{openingId}/withdrawals` with the ETag from the current opening in `If-Match` and a reason such as `{"reason":"emergency took the room"}`. This requires `withdraw_opening` at facility scope. The synthetic `booker` account has this grant.

The `201` receipt returns `commandId`, `openingId`, `state`, `version`, `offersClosed` and `movesToReview`. Open offers close. Prepared moves withdraw and receive a follow-up task. Both release their claims. Submitted, unknown and conflicting moves keep their claims and receive a timed review for their reconciliation owner. `movesToReview` counts those moves requiring hospital readback. If the hospital later confirms a move into withdrawn capacity, the service assigns a callback and suppresses the official confirmation. Receipt operation is `withdraw_opening`.

Expect `428 version_required` for a missing version, `412 version_changed` for an older version and `409 opening_not_staffed` when the current state cannot be withdrawn.

## Verify funding for a proposed opening

Read `GET /cases/{caseId}?openingId={openingId}` to get the proposed date, surgeon, case ETag and `openingVersion`. Use the case ETag in `If-Match` on `POST /cases/{caseId}/evidence`. Send both `openingId` and `openingVersion` with the normal funding evidence fields. The existing `bookingId` form still records evidence for a current booking.

```json
{
  "kind": "funding",
  "openingId": "6f5cccdd-41f1-47ef-bfc0-6147c1addc2c",
  "openingVersion": 1,
  "status": "approved",
  "issuer": "SCHEME1",
  "sourceRef": "approval-for-monday",
  "observedAt": "2027-01-08T10:00:00+02:00",
  "scope": {
    "facilityId": "F1", "planId": "A", "providerId": "DR4",
    "procedure": "CATARACT", "side": "left",
    "validFrom": "2027-01-11", "validThrough": "2027-01-11"
  }
}
```

The assigned liaison needs `verify_funding`. Other staff with case access see the result while the approval reference stays restricted. The first save creates one funding task for this case and opening. An approval for a different date can be recorded and leaves the task open. Cover must apply to the opening and its current facts to resolve the task.

A `200` returns the receipt, funding status, case version and the current target URL. Use `record_case_evidence` to recover it. A changed opening version returns `412 opening_version_changed`. An inactive, stale or disputed opening returns `422 requirements_unmet` with a reason and the source owner when available.

## Review reserve candidates for an opening

`GET /openings/{openingId}/candidates?limit=50` requires the facility's `review_opening_candidates` grant. Case access still applies to each row. The response includes `openingId`, `openingVersion`, `policyId`, `serviceDate`, `usableUntil`, `holdReason`, `offersEnabled`, `items` and `nextCursor`. Pass `nextCursor` as `cursor` until it is null. The limit is 1 to 100. A changed policy or opening version returns `409 candidate_context_changed` for an older page cursor.

Each item carries the case ID and waiting-list label, current booking ID if one exists, priority, waiting time, permission version, `eligible` and `blockers`. Current and withdrawn reserve choices are visible within the caller's case grants. A withdrawn choice is blocked. Results are ordered by site priority, waiting time and case ID. Use `offersEnabled` to distinguish a readiness review from a site allowed to make offers.

The site policy must supply a `candidateReview` rule. It lists priority tiers in order and names the required, opening-specific checks. These include clinical, anaesthesia and resources. The funding check is required separately. Each check needs a current verified record for the candidate's procedure, side and provider on the proposed date. Earlier booking funding, an unverified origin, a capacity or contact hold, conflicting claims and unmet preferences all block eligibility.

```json
{
  "candidateReview": {
    "priorityOrder": ["urgent", "routine"],
    "requirements": [
      {"kind": "clinical", "maxAgeHours": 24},
      {"kind": "anaesthesia", "maxAgeHours": 24},
      {"kind": "resources", "maxAgeHours": 24}
    ]
  }
}
```

These values are for the synthetic rehearsal. A site without a valid rule returns `422 candidate_policy_required`. An unmapped clinical priority blocks the affected case. Blockers such as `funding_required`, `clinical_required` and `capacity_occupied` tell the client what to show. The response keeps source references and contact details in their original records.

A fresh rehearsal database includes the example rule and lets the synthetic clerk review candidates. Use a fresh checkout for the example if your existing rehearsal already has its own policy.

## Create a provisional offer

Send `POST /openings/{openingId}/offers` with an `Idempotency-Key` and the candidate list's `openingVersion` as the quoted `If-Match` header. Use the selected candidate's `caseId`, `caseVersion`, `permissionVersion` and `originObservationId`, and the list's `policyId` and `destinationObservationId`. A booked origin uses its booking observation ID. A waiting-list origin uses its verified endpoint ID.

```json
{
  "caseId": "00000000-0000-4000-8000-000000000041",
  "caseVersion": 7,
  "policyId": "00000000-0000-4000-8000-000000000026",
  "permissionVersion": 1,
  "originObservationId": "00000000-0000-4000-8000-000000000071",
  "destinationObservationId": "00000000-0000-4000-8000-000000000084"
}
```

The command requires `create_offer`, case access, and a site with offers enabled. The active site policy must set `offerWindowMinutes` between 1 and 1440. The expiry is the earlier of this window and the opening cutoff. The command rechecks the current priority order, permission and proof. It saves the decision, its evidence, the offer and the patient and theatre claims together. A waiting-list origin claims only the destination's theatre time.

A `201` returns `offerId`, `caseId`, `openingId`, `state`, `version`, `expiresAt` and `commandId`. Recover it with `Command-Operation: create_offer`. Refresh on `412 version_changed`, `409 higher_priority_candidate` or `409 resource_claimed`. A same-key retry replays the receipt. The offer is a local reservation and the hospital booking stays in place.

## Ask to depart from priority order

The offer command refuses a candidate while a higher-priority patient is still eligible. A clerk with `create_offer` can ask to offer the opening out of order. Send `POST /openings/{openingId}/priority-departures` with the screened `openingVersion` as `If-Match` and a body of `caseId` and a `reason` of 10–500 characters. A `201` returns `departureId`. A second live request for the same opening and case returns `409 departure_pending`.

Someone else with `review_priority_departure` decides it. Send `POST /priority-departures/{departureId}/decisions` with `If-Match: "1"` and `{"decision": "approved" | "declined", "note": "..."}`. A decline needs a note. The requester gets `403 separate_reviewer_required`. `GET /priority-departures?state=open` lists undecided requests and `state=all` adds decided ones, with `canReview` and `canRequest`.

An approval lets one offer go ahead for that case at the opening version it named. The offer records `approved_priority_departure` as its eligibility reason and links the approval, so the approval cannot be used twice. A changed opening needs a new request. Recover receipts with `request_priority_departure` or `decide_priority_departure`.

## Record an offer response

Use `GET /offers/{offerId}` for its saved state, expiry and version. Send the returned `ETag` as `If-Match` with `POST /offers/{offerId}/responses` and an `Idempotency-Key`. Reading requires either `create_offer` or `record_offer_response` at facility scope. Recording requires `record_offer_response`. Both also require current case access.

```json
{
  "decision": "accepted",
  "respondentRef": "patient-verified",
  "authorityRef": "hospital-identity-check"
}
```

The supported decisions are `accepted` and `declined`. Each requires a reference to the hospital's checks of who responded and their authority. The references stay in the database. Store the response even when the person declines.

Acceptance checks the same permission, observations and evidence again. It creates one prepared move under the list source owner and keeps the existing claims. Decline releases the claims. In both cases the original booking stays in place.

A `201` returns `offerId`, `caseId`, `openingId`, `state`, `version` and `commandId`. Acceptance also returns `moveId`. Recover the saved result with `Command-Operation: record_offer_response`. Refresh on `412 version_changed` or `409 offer_state_changed`. A fresh command against an expired offer returns `409 offer_expired`. Acceptance returns `409 offer_no_longer_eligible` if the offer's permission, slots or evidence have changed.

The local staff process checks for unanswered offers on startup and every second. It marks each due offer expired, releases its claims and writes one audit event under the offer-expiry service identity. A response after the database deadline is rejected even if the worker has yet to save the expiry.

## Submit a prepared move

Use `GET /moves/{moveId}` to read the move and its `ETag`. A current facility grant to submit or reconcile moves and case access are required. The signed-in booker sends `POST /moves/{moveId}/submit` with the quoted move version in `If-Match` and an `Idempotency-Key`.

```json
{
  "origin": {"reference": "hospital/origin-check", "observedAt": "2027-01-08T09:15:00Z"},
  "destination": {"reference": "hospital/vacancy-check", "observedAt": "2027-01-08T09:15:14Z"}
}
```

Use the time and reference from each hospital check after the move was prepared. The booker confirms the origin is as agreed and the destination is vacant. CaseBaton checks that the offer's original slots and permission still apply, and evaluates current readiness under the active site policy. It saves both checks, current evidence and one attempt with the signed-in booker as executor. Submission returns `201` with `moveId`, `caseId`, `state`, `version`, `operationKey`, `submittedAt` and `commandId`. The original booking and local claims remain in place.

Recover submission using `Command-Operation: submit_booking_move`. Refresh a stale version on `412 version_changed`. A held or changed case can return `409 move_no_longer_eligible`. A site must enable its staff-mediated booking mode before accepting submissions.

## Issue the hospital booking instruction

The named executor sends `POST /moves/{moveId}/execution-instructions` with `{}`, the submitted move's `If-Match` version and an `Idempotency-Key`. They need `issue_booking_instruction` and current case access. The service rechecks permissions, source age, the two observations, the opening cutoff and the evidence saved at submission.

A fresh `201` with `instructionStatus: issued` includes `instruction` with the case, slots and a cutoff. Observe the cutoff and make the move in the hospital's own booking system. A repeat or a reply with `verify_hospital_record` gives the operation reference for readback. The recoverable receipt under `issue_booking_instruction` always gives that safe guidance. Preserve both local claims while you verify the hospital record.

For the synthetic rehearsal, provision an existing mode-`0700` directory outside `.casebaton`, with a mode-`0600` file named `generation` containing `1`. Point `CASEBATON_BOOKING_JOURNAL` at its absolute path when starting `make staff`. Keep the directory across database restores and process restarts. Use the same directory for every process serving the rehearsal. A missing journal or a mismatched generation gives verify-only guidance. The local directory proves restart and rollback behaviour in the rehearsal. A hospital deployment needs the independent journal and controlled recovery process described in [the booking protocol](../design/booking-protocol.md#who-is-allowed-to-execute-the-handoff).

## Reconcile the hospital result

Send `POST /moves/{moveId}/reconciliations` with the current `If-Match` value and an `Idempotency-Key`. The reviewer needs `reconcile_booking_move` at facility scope and current case access.

```json
{
  "outcome": "not_applied",
  "finalityRef": "hospital/definitive-refusal",
  "origin": {
    "disposition": "booked",
    "bookingObservationId": "00000000-0000-4000-8000-000000000071",
    "reference": "hospital/original-booking-verified",
    "observedAt": "2027-01-08T10:05:00Z"
  },
  "destination": {
    "disposition": "vacant",
    "reference": "hospital/destination-verified",
    "observedAt": "2027-01-08T10:06:00Z"
  }
}
```

Record `unknown` after a lost reply or unavailable source and `conflict` when the records disagree. Both can include the checks that are available. They keep the claims and create a review task under the move's owner. `GET /moves/{moveId}` includes the task, review time and the case's published booking observations for staff readback.

`confirmed`, `not_applied` and `superseded` require evidence from both endpoints after submission and a reference to the hospital's final decision for this move. The hospital list must publish the referenced booking observations before reconciliation. Booked or released endpoints require their `bookingObservationId`. For a waiting-list origin confirmed as placed, send `disposition: placed` and `noDuplicateBooking: true` with its source check. Only after validating both endpoints does CaseBaton release the claims.

A supervisor with `supervise_booking_move` can settle an unresolved move as `superseded` by including `finalArrangement` with the final booked or waiting endpoint. The result suppresses the old confirmation and links patient and displaced-case follow-up.

A terminal readback must agree with all current bookings for the operative case. A second booked place inconsistent with the stated outcome returns `409 move_readback_does_not_match` and retains the claims. Staff can record `conflict` and route the discrepancy to its owner. A conflicting booking published after confirmation suppresses an official contact request with reason `booking_conflict` and assigns a callback.

A `201` returns `moveId`, `caseId`, `operationKey`, `state`, `version`, `reconciliationId` and `commandId`, plus the task and its deadline when follow-up is due. Use `Command-Operation: reconcile_booking_move` to recover the receipt. Refresh on `412 version_changed`. A missing or mismatched observation must be checked against the hospital record again.

To withdraw before submission, send `POST /moves/{moveId}/withdrawals` with the move version, an idempotency key and a `reason`. Staff with `withdraw_prepared_move` and case access can close the prepared move, release the claims and assign follow-up. Recover it using `Command-Operation: withdraw_prepared_move`. Submitted moves go through hospital readback.

## Review a restored database

For an isolated recovery rehearsal, keep the journal outside PostgreSQL and advance its `generation` file with an atomic replacement before starting the restored service. Sign in again. Old cookies return `401 sign_in_required`. The new generation blocks offer creation, acceptance, booking submission and new booking instructions while readback remains available.

The site recovery manager uses `GET /recovery` to read the generation, fence status and review IDs. With its quoted generation in `If-Match`, send `POST /recovery/reviews` with the restore `commonPoint` as an RFC 3339 timestamp. The scan finds effects at or after the common point and older markers whose database record is missing. The response includes `generation`, `pendingReviews` and `commandId`.

Use `POST /recovery/reviews/{reviewId}/resolutions` with the quoted review version and `dispositionRef` from the authoritative source. After staff reconcile any affected offers, moves and unrecorded contact attempts, send `POST /recovery/releases` with the quoted generation and `sourceReviewRef`. A release scans the journal again and returns `effectsFenced: false` only after unresolved work clears. The receipt operations are `scan_recovery`, `resolve_recovery_review` and `release_recovery`. All three commands require an idempotency key and `manage_recovery`.

## Open a restricted case export

An information officer with `export_case` and current case access sends `POST /cases/{caseId}/exports` with `purpose` and an idempotency key. The active site policy must enable export and define a `case_export` retention rule with `start_event=created` and `disposal_method=expire_access`. The response includes `exportId`, `caseId`, `expiresAt`, `version` and `commandId`.

`GET /exports/{exportId}` returns current case facts to the same requester after checking the current grant, policy and expiry. The service creates no downloadable file on disk. Revoke access with `POST /exports/{exportId}/revocations`, `If-Match: "1"`, a new idempotency key and a `reason`. A result which has expired, been revoked or belongs to a prior site policy returns `410 export_unavailable`. Receipt operations are `export_case` and `revoke_case_export`.

## Record the patient's reserve choice

Use `GET /cases/{caseId}/reserve-permissions` for the current decision and case version. It returns `not_recorded` when no choice exists. Send the returned `ETag` in `If-Match` on `POST /cases/{caseId}/reserve-permissions`. Both routes require `record_reserve_permission` at facility scope and current access to the case.

```json
{
  "decision": "opted_in",
  "respondentRef": "patient-verified",
  "authorityRef": "choice-check-7",
  "channel": "phone",
  "verifiedChannelRef": "hospital-channel-checked",
  "preferredFrom": "2027-01-11",
  "preferredThrough": "2027-02-11"
}
```

Both preference dates are optional. When supplied, give both endpoints in the facility calendar. The supported channels are `phone`, `in_person` and `approved_message`. `restrictionsRef` can identify further preferences in the hospital record. The source references stay in the database.

To record a withdrawal, send `decision: "withdrawn"`, `respondentRef` and `authorityRef`. The original booking stays in place. A `201` returns `commandId`, `caseId`, `caseVersion`, `permissionId`, `permissionVersion` and `decision`. Receipt operation is `record_reserve_permission`. Expect `428 version_required` when the version is missing, `412 version_changed` when it has advanced and `422 permission_evidence_required` when a required check is missing.

## Authorise and record patient contact

Use `GET /moves/{moveId}/patient-contact` to see the current contact status and the move's `ETag`. The reader needs `authorise_patient_contact` or `record_patient_contact` at facility scope and current case access. A move awaiting confirmation cannot authorise an official call. A confirmed move ready for verification returns `bookingId`, `bookingObservationId`, `permissionId` and the preferred `channel`. Open reviews include `followUpTaskId`, `ownerStaffId` and `nextReviewAt`. When an attempt exists, the reader sees its ID, assigned staff member and any recorded outcome.

The authorising clerk sends `POST /moves/{moveId}/patient-contact` with that move version in `If-Match`, an idempotency key and the references they checked in the hospital system. The service requires `authorise_patient_contact`, current case access, the facility's contact switch and the journal used for booking handoffs.

```json
{
  "bookingId": "00000000-0000-4000-8000-000000000861",
  "bookingObservationId": "00000000-0000-4000-8000-000000000863",
  "permissionId": "00000000-0000-4000-8000-000000000821",
  "recipientRef": "patient",
  "recipientAuthorityRef": "checked",
  "verifiedChannelRef": "verified-phone"
}
```

A fresh `201` with `contactStatus: authorised` includes an `attemptId` and the one-time `instruction` with the booking revision, current slot, channel reference and `usableUntil`. The instruction has a maximum lifetime of two minutes. Staff use the approved hospital channel and verify the recipient before disclosing the date. The rehearsal uses synthetic references.

Use `Command-Operation: authorise_patient_contact` to recover a receipt. A retry, a second authorisation request for the same move, or a missing or uncertain journal gives `verify_contact_record` with any known attempt and callback details. The instruction appears only in the first successful response. A confirmed move with a later hold, changed permission, preference requiring review or a source change returns `suppressed`, a reason and callback details. The move's reconciliation owner gets the callback, due within 30 minutes. The callback directs staff to establish the current booking, permission or prior delivery before contacting the patient. Expect `409 move_not_confirmed` or `409 contact_disabled` when the move or facility cannot authorise contact, `412 booking_observation_changed` for a mismatched readback revision, and `422 contact_proof_does_not_match` for a mismatched recipient or channel check.

The named clerk with `record_patient_contact` sends `POST /moves/{moveId}/patient-contact/{attemptId}/outcomes` with the move version, an idempotency key and the witnessed result. A supervisor with both `record_patient_contact` and `supervise_patient_contact` can record the outcome for another staff member.

```json
{"outcome":"ambiguous","resultRef":"hospital/call-check-7"}
```

The supported outcomes are `delivered`, `not_reached`, `wrong_recipient`, `ambiguous` and `cancelled`. The `201` gives an `outcomeId`, `attemptId`, outcome, `commandId` and any remaining callback. A witnessed `delivered` or `cancelled` result settles the attempt and resolves its callback when the booking and permissions still permit confirmation. After `not_reached`, `wrong_recipient` or `ambiguous`, append a final result to the same attempt using a new key and a distinct witness reference. The original result remains in history. A new key for a repeated uncertain result or a result after settlement returns `409 contact_outcome_already_recorded`. Reusing a witness reference for settlement returns `409 contact_result_reference_reused`. Recover each receipt with its own key and `Command-Operation: record_patient_contact`. Contact detail shows the latest result. Witness references stay in the database.

## Witness outcome source evidence

Send `POST /sources/{sourceId}/outcome-observations` with an `Idempotency-Key` and the current `record_outcome_observation` grant for that source. The body identifies the witness kind as `register`, `finance` or `slot`. Supply `reference` as an opaque record reference and `observedAt` as the RFC 3339 time you checked it. Use a source record ID or revision reference in the `reference` field.

The service holds the active source epoch until the write commits. A `201` returns `sourceObservationId`, `sourceId`, `epochId`, `kind`, `observedAt` and `commandId`. Recover the receipt using `Command-Operation: record_outcome_observation`. Use the observation ID in the corresponding outcome command. New outcome commands require a matching witness kind. Historical records and their receipts remain readable. Register corrections require a witness from the original operation's epoch.

## Record operative register and finance outcomes

Use `GET /cases/{caseId}/outcomes` to read the current register revisions and ledger postings. The response includes the case version and its `ETag`. The caller sees the `register` or `finance` list only when they hold that case's corresponding review grant.

Send `POST /cases/{caseId}/outcomes` with the current **case** version in `If-Match` and an `Idempotency-Key`. The signed-in reviewer needs current case access and the relevant command grant. Each input uses a facility `sourceObservationId` of the matching witness kind to establish the authority namespace, epoch and observation time.

- For an operative-register entry, send `kind: "register"` and a `register` object with `sourceObservationId`, `operationRef`, `sessionId`, `procedureCode`, `side`, `happenedAt` and `disposition`. Use `completed`, `cancelled`, `deferred` or `voided`. The completion must fall in its stated session. `bookingId` and `moveId` are optional corroborating links. The command returns `registerEntryId` and `registerRevisionId`. A correction adds a new source observation and `previousRevisionId` to the same operation reference. A reviewed case-link correction also sends `previousCaseId` and `caseCorrectionRef` and requires current access and command grants for both cases.
- For a finance entry, send `kind: "finance"` and a `finance` object with `sourceObservationId`, `postingRef`, `kind`, `currency`, integer `amountMinor` and date `postedOn`. `settledOn` is optional. Collections and costs use positive amounts. A `reversal` uses a negative amount and `reversesPostingId` from the same case, ledger and currency. Its amount cannot exceed the outstanding balance. A reversal keeps the original posting and gets a separate `postingId`.
- When the ledger later settles a collection or its reversal, send `{"kind":"finance_settlement","financeSettlement":{"postingId":"…","sourceObservationId":"…","settledOn":"2027-01-14"}}`. Use the current case version, the existing `record_finance_posting` grant and a distinct finance observation from the same ledger. The date must fall between posting and observation. The response adds `settlementId`. Case outcome detail returns `settledOn`, `settlementId` and `settlementSourceObservationId` alongside the original posting.

A `201` returns the record IDs, `caseVersion` and `commandId`. Use the receipt operation `record_register_outcome`, `record_finance_posting` or `record_finance_settlement` for the corresponding command. Use a fresh key for a new command. A duplicate source record under a new key returns `409`. A stale case or register revision returns `412`.

## Record a move slot's disposition

Use `GET /moves/{moveId}/slot-dispositions` with the same grant and case scope to read the move version and the latest revision for each endpoint.

Send `POST /moves/{moveId}/slot-dispositions` with the current **move** version in `If-Match`, an `Idempotency-Key`, `endpointKind` (`origin` or `destination`), `sourceObservationId` and `disposition`. The reviewer needs `record_slot_disposition` at facility scope, current access to the move's case and a `slot` source witness.

Use `unresolved`, `idle`, `closed` or `censored` for a reviewed state. For `staffed_opening`, include `successorOpeningId` for fresh evidence in the same slot. For `completed`, include the current `registerRevisionId` for a recorded operation in that slot. A slot disposition always records evidence against the selected endpoint and has its own revision. To correct it, pass the current `slotRevisionId` as `previousRevisionId`. A move or slot disposition cannot create a completed register operation. Recover a `201` with `Command-Operation: record_slot_disposition`.

## Prepare and read comparable staffed-session reports

A supervisor with facility-wide `prepare_session_report` and `view_session_report` can send `POST /reports/sessions` with an `Idempotency-Key` and an object containing `cohortId` and `sourceAsOf`. Use the report cohort endpoint below to define and capture planned staffed sessions and eligible cases before analysis. The source cutoff uses RFC 3339 and must fall between the cohort's analysis cutoff and the current time. A new revision also needs `previousRunId` and a later source cutoff. A changed cohort membership requires a new cohort.

A `201` returns `runId`, `cohortId`, `revision`, `sourceAsOf` and `commandId`. Recover the metadata with `Command-Operation: prepare_session_report`. Use `GET /reports/sessions?cohortId={id}` for the latest run and add `&revision={number}` to read a saved revision. Report viewing requires facility-wide `view_session_report`.

The report includes the frozen cohort key, definition, date window, analysis cutoff, source cutoff, run revision, method and site policy. Each released measure has a unit, decimal-string numerator and denominator, plus applicable exclusion and missing counts. A protected row has `suppressed: true` and omits its values. The report applies the stricter disclosure threshold across the original and current site policy.

- The throughput measures count distinct completed register entries inside the frozen eligible staffed sessions, including replacements whose cases are outside the frozen patient cohort. Eligible zero-completion sessions remain in the denominator. Throughput is reported per staffed session and per staffed hour.
- Wait measures follow each frozen eligible patient case across all sessions through the analysis cutoff. The numerator is total days and the denominator is cases with dates. Patients with no verified operation by the cutoff remain censored. Missing entry dates are counted separately.
- Slot measures distinguish verified completion, idle time, removal from staffed capacity and censored tails. Opening or filling an offer cannot establish an operation. Displaced-patient outcomes and verified date advancement are tracked separately.
- Data quality includes cases without a register outcome, unresolved move slots and facility-wide register or finance references still awaiting a link. The facility counts distinct references by kind and source epoch across witnessed records and recorded discrepancies.
- Finance measures report settled collections and posted costs separately in the approved currency. A collection reversal reduces the total once both it and its original collection have settled. Settlement must be recorded and witnessed by the run's source cutoff. The policy controls the maturity lag in calendar days after the analysis cutoff. Immature postings and other currencies appear in coverage counts.

New runs identify these calculations as `session-report/v3`. Saved v1 and v2 revisions retain their methods and measures. A new run can continue the same frozen cohort from its last saved v1 or v2 revision. See [Reporting method and pilot evidence](backend-reporting.md) for denominators, slot evidence and interpretation.

The active site policy must define `reportingMinimumCellSize`, `reportingCurrency` and `reportingSettlementLagDays`. New synthetic rehearsals include policy values and supervisor grants. Report preparation needs a defined cohort.


## Define and list report cohorts

`POST /reports/cohorts` and `GET /reports/cohorts` require the facility-wide `manage_report_cohort` grant. To define a cohort, add an `Idempotency-Key` and send the reviewed cohort reference, window, analysis cutoff and explicit members.

```json
{
  "cohortKey": "day-theatre-baseline",
  "definitionRef": "theatre/baseline-approval",
  "windowStart": "2027-01-11",
  "windowEndExclusive": "2027-01-18",
  "analysisCutoff": "2027-01-18T00:00:00+02:00",
  "sessions": [
    {"sessionId": "00000000-0000-4000-8000-000000000050", "eligibility": "included", "reasonRef": "approved-roster"}
  ],
  "cases": [
    {"caseId": "00000000-0000-4000-8000-000000000040", "eligibility": "included", "reasonRef": "approved-waitlist"}
  ]
}
```

Supply 1–100 unique sessions and 1–100 unique cases. Each member needs a reviewed `reasonRef` and `eligibility` of `included`, `excluded` or `missing_evidence`. The API reads session slots and patient entry times from the facility records. The signed-in user needs current access to each selected case. Each session starts inside the site-local date window and ends by the future analysis cutoff. The cohort and its membership commit together. Use a new cohort key for a different definition or membership.

A `201` returns `cohortId`, `cohortKey`, `definitionRef`, the date window, `analysisCutoff` and `commandId`. Recover the receipt using `Command-Operation: manage_report_cohort`. The index lists cohort metadata and the latest available run for each cohort. It returns `nextAfter` if more than 50 cohorts are available. Pass that value as `?after={cohortId}` to read the next page.

## Manage site membership

A site administrator holds `manage_membership`. `GET /members` returns each member's `roles`, `capabilities`, `status` and `lastActive`, the open `invitations`, the `practices`, the assignable `roles` and the caller's `selfId`.

Send `POST /members/{staffId}/actions` with an `Idempotency-Key` and one action: `{"action": "assign_role", "role": "theatre_clerk"}` (add `practiceId` for `funding_liaison`), `remove_role`, `suspend`, `restore`, or `{"action": "save_profile", "name": "...", "email": "..."}`. A role assigns its standard capability bundle. Suspending revokes the member's sessions. Nobody can change their own membership: that returns `403 own_membership`.

Send `POST /invitations` with `email`, `name` and `role` to invite someone. The service emails them a sign-in link. An address that already belongs to a member returns `409`. The invitation is accepted when that person first signs in through the hospital identity provider and the provider reports the same email as verified. It expires after 14 days. `POST /invitations/{invitationId}/withdrawals` withdraws it. Recover receipts with `manage_member`, `invite_member` or `withdraw_invitation`.

`GET /audit` requires `view_audit` and lists the newest audit rows first. Pass `limit` (up to 200) and the reply's `nextCursor` as `before` to read further back.

## Keep the duty roster and handover

`GET /duty` returns the current `roster`, the latest `handover` note, the active `staff`, the `dutyCodes` and `canManage`. Anyone with `view_worklist` or a duty grant can read it. With `manage_duty`, `POST /duty` assigns `dutyCode` (`duty_coordinator`, `clinical_lead`, `theatre_lead` or `booker_on_call`) to `staffId` `until` a time in the next 14 days.

`POST /handover` saves a new note revision from `body` (up to 4000 characters) and `baseRevision`, the revision the writer started from. If someone saved first, the reply is `412 version_changed`. Read the note again before saving. Recover receipts with `assign_duty` or `save_handover`.

## Work the finance queue

`GET /finance/queue` lists what needs finance work without asking for record IDs: register outcomes with their collections and settlements (`record_finance_posting`), confirmed moves with each end's slot disposition (`record_slot_disposition`), and finance queries (`manage_finance_query`). Each list is empty unless the caller holds its grant. The reply carries only IDs, references and amounts.

With `manage_finance_query`, `POST /finance/queries` raises `{"caseId": "...", "question": "..."}` and `POST /finance/queries/{queryId}/answers` answers it once with `{"answer": "..."}`. A second answer returns `409 query_closed`. Recover receipts with `raise_finance_query` or `answer_finance_query`.

## Staff email

Commands that need to tell someone save the message in the outbox in the same transaction. A worker in the staff process sends it afterwards and retries with backoff. Invitations go out once. Work notices go to people with an email in their profile who have new assigned work since their last notice, at most one per sweep. No message includes patient details. Configure delivery in [facility setup](facility-backend.md#send-staff-email).

