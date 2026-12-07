# Assigned work and case evidence

Read the queues, act on assigned tasks and record the clinical, anaesthesia, resource and funding evidence a booking or opening needs. A clinical mismatch on the list has [its own page](clinical-review.md). Paths start after `/v1/facilities/{facility}`. The [API conventions](README.md) cover sign-in, idempotency, versions, errors and receipts.

## Read and route assigned work

`GET /tasks?limit=50` returns `items` and `nextCursor` for unresolved work assigned to the signed-in person or an authorised role. Pass `nextCursor` as `cursor` for the next page. The limit is 1 to 100. Each item has `taskId`, `caseId`, `kind`, `context`, `bookingId`, `openingId`, `version`, `state`, `ownerStaffId`, `ownerRole`, `escalationOwnerId`, `dueAt` and `evidenceId`. Use `GET /tasks/{taskId}` for the current assigned task, including resolved tasks. The detail adds `ownerName` and `escalationOwnerName`, and `assignees`: up to 50 people, each with `staffId` and `name`, who can see the case and manage its tasks and so can take a handover. For funding, clinical, anaesthesia and resource work they must also be able to record that evidence.

Send `POST /tasks/{taskId}/actions` and put its quoted version in `If-Match`. Task reads and actions require `view_case` and `manage_task` for the case. The selected assignee must have both grants. Escalation uses the task's designated escalation owner.

| Action | Body |
| --- | --- |
| Acknowledge and begin an open task | `{"action":"acknowledge","reason":"reviewed the assigned work"}` |
| Assign to another staff member | `{"action":"handover","ownerStaffId":"00000000-0000-4000-8000-000000000012","reason":"named cover"}` |
| Route to the escalation owner | `{"action":"escalate","reason":"source response overdue"}` |
| Close a displaced patient's follow-up, or the follow-up for a withdrawn or superseded move | `{"action":"resolve","reason":"hospital-follow-up/FU-62"}` |

A `200` returns `commandId`, `taskId`, `caseId`, `version`, `state`, `ownerStaffId`, `evidenceId` and `action`. Handover and escalation reopen the task with its new owner. For `resolve`, give the reference to the witnessed hospital follow-up in `reason`. Funding, clinical readiness, move readback and official contact require their own evidence commands. A stale `If-Match` returns `412 version_changed`. The receipt operation is `record_task_action`.

The inbox and task detail show an expired or superseded approval as open, even between worker runs. `evidenceId` can identify the earlier proof while staff obtain a new one. A booking time change moves a readiness deadline that was set to the booking start. A room or session change also reopens a verified equipment check.

## Pick up work from another staff member

Each queue returns `items` and `nextCursor`. Use `limit` from 1 to 100 (default 50). Pass the returned cursor as `cursor` to continue. Staff can start a new session and find their work without another person's receipt.

| Request | Rows and order | What to open next |
| --- | --- | --- |
| `GET /openings` | Staffed openings before their cutoff, earliest cutoff first. Requires `review_opening_candidates` or `approve_opening`. Each row includes `openingId`, `sessionId`, `state`, `version`, `startsAt` and `usableUntil`. | Review candidates at `/openings/{openingId}/candidates`, or inspect capacity at `/openings/{openingId}` with the approval grant. |
| `GET /offers` | Open, unexpired offers for cases the caller may view, earliest expiry first. Requires `create_offer` or `record_offer_response`. | Use `offerId` at `/offers/{offerId}`. The row includes `caseId`, `openingId`, `state`, `version` and `expiresAt`. |
| `GET /moves` | Outstanding booking or patient-contact work for cases the caller may view, oldest move first. Booking requires `submit_booking_move` or `reconcile_booking_move`. Contact requires `authorise_patient_contact` or `record_patient_contact`. | For `work: "booking"`, open `/moves/{moveId}`. For `work: "patient_contact"`, open `/moves/{moveId}/patient-contact`. Each row includes `moveId`, `caseId`, `openingId`, `state` and `version`. |

The contact queue includes confirmed moves until staff record delivery or cancellation and settle any outstanding callback. Read the detail before acting. The command checks the current grants, version and hospital evidence.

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

## Read the workspace directory and closed work

The workspace uses the active roles and capabilities in the session to show staff navigation. `GET /workspace` lists case references and current booked rows visible under `view_case`. The optional `after` parameter takes the last case UUID from `nextCursor`. `GET /tasks?state=closed` lists resolved and withdrawn assigned tasks. Use `state=all` for both open and closed work. `GET /moves?state=closed` lists completed moves within a booker’s case scope.
