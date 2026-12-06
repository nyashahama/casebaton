# Backend API integration

Use the existing staff session for these requests. Send the session cookie and `X-CSRF-Token` on POST. These routes are relative to `/v1/facilities/{facility}`. Use a new `Idempotency-Key` for a new intent. Resend the original key and payload when a reply is lost. Read a receipt with `GET /command-receipt`, the same key and the operation in `Command-Operation`.

## Record follow-up for a released booking

`POST /bookings/{bookingId}/release-follow-up` requires the facility's `record_release_follow_up` grant. Send the ID of the booking observation the staff member reviewed.

```json
{"bookingObservationId":"00000000-0000-4000-8000-000000000260"}
```

A `201` returns `commandId`, `taskId`, `ownerStaffId`, `state`, `bookingId`, `bookingObservationId` and `disposition`. The source owner gets the task and the deputy is the escalation owner. The task stays attached to the booking across subsequent reviews. Receipt operation is `record_release_follow_up`.

Expect `412 version_changed` if the observation has been replaced, `422 booking_unreleased` if the booking was not cancelled or deferred, and `422 release_needs_review` if source freshness, procedure or side needs review. The command records follow-up. Capacity needs a separate decision.
