# Booking moves and patient contact

Submit an accepted move, hand the instruction to the named hospital booker, reconcile both ends against the hospital record and then contact the patient. Paths start after `/v1/facilities/{facility}`. The [API conventions](README.md) cover sign-in, idempotency, versions, errors and receipts.

## Find move work

Use `GET /moves` for open work in the caller's facility and case scope. Booking rows include prior origin and destination observations, the current owner, and whether the hospital record needs verification after issue. If a booking review is open, the row includes its due time as `nextReviewAt`. A contact row includes that time when the latest attempt has an open callback and the caller owns or supervises the attempt.

## Submit a prepared move

Use `GET /moves/{moveId}` to read the move and its `ETag`. Its `origin` and `destination` describe both places so the booker can check them in the hospital system. Each has a `disposition`, `observedAt` and either a `sessionRef` with `start` and `end`, or a `waitingListRef`. Before submission they come from the offer; afterwards, from the endpoints the move was checked against. The saved readback is under `reconciliation`. It includes `verifiedAt` and the disposition and observation time for each end the reviewer recorded. A missing end means the latest readback did not establish that end. A current facility grant to submit or reconcile moves and case access are required. The signed-in booker sends `POST /moves/{moveId}/submit` with the quoted move version in `If-Match` and an `Idempotency-Key`.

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

A fresh `201` with `instructionStatus: issued` includes `instruction` with the case, slots and a cutoff. Observe the cutoff and make the move in the hospital's own booking system. A repeat or a reply with `verify_hospital_record` gives the operation reference for readback. The recoverable receipt under `issue_booking_instruction` always gives that safe guidance. Preserve both local claims while you verify the hospital record. On reopening, `instructionVerificationRequired: true` directs the booker to check the hospital record using the operation reference. The detail response carries no actionable instruction.

For the synthetic rehearsal, provision an existing mode-`0700` directory outside `.casebaton`, with a mode-`0600` file named `generation` containing `1`. Point `CASEBATON_BOOKING_JOURNAL` at its absolute path when starting `make staff`. Keep the directory across database restores and process restarts. Use the same directory for every process serving the rehearsal. A missing journal or a mismatched generation gives verify-only guidance. The local directory proves restart and rollback behaviour in the rehearsal. A hospital deployment needs the independent journal and controlled recovery process described in [the booking protocol](../design/07-rules.md#interrupted-operations-and-lost-acknowledgements) and [the journal protocol](../design/15-jobs.md#3-independent-booking-effect-journal-protocol-offersbooking_journalgo-recovery_journalgo).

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

## Withdraw a prepared move

To withdraw before submission, send `POST /moves/{moveId}/withdrawals` with the move version, an idempotency key and a `reason`. Staff with `withdraw_prepared_move` and case access can close the prepared move, release the claims and assign follow-up. Recover it using `Command-Operation: withdraw_prepared_move`. Submitted moves go through hospital readback.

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
