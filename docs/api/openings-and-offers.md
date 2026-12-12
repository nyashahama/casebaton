# Openings and offers

Follow a released booking to a staffed opening, record the patient's reserve choice, review candidates and make one expiring offer. Paths start after `/v1/facilities/{facility}`. The [API conventions](README.md) cover sign-in, idempotency, versions, errors and receipts.

## Record follow-up for a released booking

`GET /bookings/{bookingId}/release-follow-up` returns the current `bookingObservationId`, `disposition`, `sessionId`, `observedAt`, `startsAt`, `endsAt` and `followUpTaskId` if one exists. Both GET and POST require the facility's `record_release_follow_up` grant. Send the reviewed observation ID on POST.

```json
{"bookingObservationId":"00000000-0000-4000-8000-000000000260"}
```

A published cancellation or deferral assigns one follow-up to the source owner, with the deputy as escalation owner. Booker confirmation returns that task. A `201` includes `commandId`, `taskId`, `ownerStaffId`, `state`, `bookingId`, `bookingObservationId` and `disposition`. Its receipt operation is `record_release_follow_up`. Repeated observations preserve a completed follow-up. A new release after reinstatement reopens it. Staff can still verify capacity after the displaced patient's follow-up is complete.

Release also withdraws funding, clinical, anaesthesia and resource work tied to that booking. Reinstatement reopens work that the release withdrew. Earlier evidence and task revisions remain available. Opening-specific work keeps its own state.

Expect `412 version_changed` if the observation has been replaced, `422 booking_unreleased` if the booking was not cancelled or deferred, and `422 release_needs_review` if source freshness, procedure or side needs review. The command records follow-up. Capacity needs a separate decision.

### List released bookings

`GET /released-bookings` is the release queue, with the same `record_release_follow_up` grant. Use `limit` (1–100) and pass `nextCursor` back as `cursor` until it is null. Each page lists future bookings whose current list row is cancelled or deferred, within the caller's case access, in slot order. Each item has `bookingId`, `bookingObservationId`, `caseId`, `caseLabel`, `disposition`, `sessionRef`, `startsAt`, `endsAt` and `observedAt`. It also has the follow-up's `followUpTaskId`, `followUpState` and `followUpOwnerName`, and `openingState` once a staffed opening covers the released time. Callers with `approve_opening` also receive the corresponding `openingId` so they can review only that opening. Fields without a value are null.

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

## Review reserve candidates for an opening

`GET /openings` lists current staffed times in cutoff order. Only staff with `review_opening_candidates` receive `sessionRef`, `roomRef` (where recorded) and `waitingChecks` on each opening. Use the hospital session and room to distinguish openings at the same time. Each outstanding check includes `caseId`, `kind`, `ownerName`, `requestedAt` (when the task most recently opened) and `dueAt`. The case must be visible to the caller and have current reserve permission. This summary does not rank candidates or establish eligibility. Open the candidate screen to check eligibility before acting.

`GET /openings/{openingId}/candidates?limit=50` requires the facility's `review_opening_candidates` grant. Case access still applies to each row. The response includes `openingId`, `openingVersion`, `policyId`, `serviceDate`, `usableUntil`, `holdReason`, `offersEnabled`, `items` and `nextCursor`. Pass `nextCursor` as `cursor` until it is null. The limit is 1 to 100. A changed policy or opening version returns `409 candidate_context_changed` for an older page cursor.

The screen lists the policy’s required checks in `requiredChecks`. When configured, `offerWindowMinutes` is the maximum time to reply. The saved offer determines the exact expiry.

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

Each item also has `requests`: the evidence already asked for at this opening and not yet recorded, each with `kind`, `taskId`, `state`, `ownerName` and `dueAt`.

### Request a candidate's opening evidence

A candidate blocked by `funding_required`, `clinical_required`, `anaesthesia_required` or `resources_required` needs evidence for this opening's date. A clerk with `create_offer` sends `POST /openings/{openingId}/readiness-requests` with an `Idempotency-Key` and the kinds to ask for.

```json
{"caseId":"00000000-0000-4000-8000-000000000040","kinds":["clinical","anaesthesia"]}
```

Each kind becomes an opening task due when the opening stops being usable. Funding goes to the case's current funding liaison and clinical work to its clinical owner. Anaesthesia and resources go to the `anaesthetist` and `pharmacy` roles. The clinical owner is the escalation owner for anaesthesia and resources. A `201` returns `caseId`, `openingId` and `requests`. The owner records the evidence with `POST /cases/{caseId}/evidence` and the `openingId`, which resolves the task. When the opening is filled or withdrawn, its unfinished tasks are withdrawn with the reason `opening filled` or `opening withdrawn`. An opening still staffed when its usable time passes is withdrawn by the offer-expiry service with the reason `window_closed`, unless an offer on it is still open or a move from it has yet to be reconciled. Those stay with staff. Asking again leaves open work alone and reopens a resolved or withdrawn task. Expect `409 opening_unavailable` once the opening is no longer staffed or usable, and `422 invalid_readiness_request` for an unknown kind. The receipt operation is `request_opening_readiness`.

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

## Record an offer response

The default `GET /offers` queue shows open offers. Use `GET /offers?state=handoff` for accepted offers that still hold a patient reservation. Use `GET /offers?state=history&openingId={openingId}` for closed offers on one opening. These reads use the same grants, case access, pagination and expiry ordering as the open queue. The response includes `respondedAt` when an answer was recorded. A receipt confirms the offer decision only. It carries no contact proof, booking instruction or booking outcome.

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

## Ask to depart from priority order

The offer command refuses a candidate while a higher-priority patient is still eligible. A clerk with `create_offer` can ask to offer the opening out of order. Send `POST /openings/{openingId}/priority-departures` with the screened `openingVersion` as `If-Match` and a body of `caseId` and a `reason` of 10–500 characters. A `201` returns `departureId`. A second live request for the same opening and case returns `409 departure_pending`.

Someone else with `review_priority_departure` decides it. Send `POST /priority-departures/{departureId}/decisions` with `If-Match: "1"` and `{"decision": "approved" | "declined", "note": "..."}`. A decline needs a note. The requester gets `403 separate_reviewer_required`. `GET /priority-departures?state=open` lists undecided requests and `state=all` adds decided ones, with `canReview` and `canRequest`.

An approval lets one offer go ahead for that case at the opening version it named. The offer records `approved_priority_departure` as its eligibility reason and links the approval, so the approval cannot be used twice. A changed opening needs a new request. Recover receipts with `request_priority_departure` or `decide_priority_departure`.
