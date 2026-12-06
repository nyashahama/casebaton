# Clinical review of a theatre-list mismatch

A publication with a different procedure or side from the operative case opens a source issue for the list owner and a booking task for the case's clinical owner. These are two separate staff decisions.

1. The source owner publishes a corrected full list, then reconciles the source issues. A mismatch issue can close when a newer, fresh publication from the active epoch contains the booking and agrees with the operative case.
2. The assigned clinician opens `GET /v1/facilities/{facility}/tasks/{taskId}`. The `clinicalReview` object shows the listed and case procedure and side, `bookingObservationId`, `publicationId`, and `canConfirm`. Resolving the task requires current case access, task assignment, and the `verify_clinical` capability.
3. The clinician posts to `/v1/facilities/{facility}/tasks/{taskId}/actions` with the task version in `If-Match` and an `Idempotency-Key`.

```json
{
  "action": "resolve",
  "reason": "Confirmed that the theatre list agrees with the operative case",
  "bookingObservationId": "f0058248-ca9f-4f85-80c6-c85c24d4c03b"
}
```

The action records the clinician, task revision, source and exact booking observation. The response includes the evidence ID and booking observation ID. A stale task version or changed observation returns HTTP 412. A mismatch, an expired or inactive publication, or an applicable source hold blocks confirmation with HTTP 422. A concurrent booking update or a command key reused with a different request returns HTTP 409. An identical replay returns the recorded receipt to the original authorized actor.

The assigned queue shows the task again if the cited publication is no longer current or fresh, the case facts disagree, or a source hold applies. A recurring mismatch from a new import advances the same task's version and keeps the earlier confirmation in its history. Confirmation covers roster consistency for that booking. The separate clinical readiness workflow still governs readiness for a procedure or offer.
