# Recovery and restricted export

Fence and review possible hospital effects after a database restore, and open a time-limited case export. Paths start after `/v1/facilities/{facility}`. The [API conventions](README.md) cover sign-in, idempotency, versions, errors and receipts.

## Review a restored database

For an isolated recovery rehearsal, keep the journal outside PostgreSQL and advance its `generation` file with an atomic replacement before starting the restored service. Sign in again. Old cookies return `401 sign_in_required`. The new generation blocks offer creation, acceptance, booking submission and new booking instructions while readback remains available.

The site recovery manager uses `GET /recovery` to read the generation, fence status and review IDs. With its quoted generation in `If-Match`, send `POST /recovery/reviews` with the restore `commonPoint` as an RFC 3339 timestamp. The scan finds effects at or after the common point and older markers whose database record is missing. The response includes `generation`, `pendingReviews` and `commandId`.

Use `POST /recovery/reviews/{reviewId}/resolutions` with the quoted review version and `dispositionRef` from the authoritative source. After staff reconcile any affected offers, moves and unrecorded contact attempts, send `POST /recovery/releases` with the quoted generation and `sourceReviewRef`. A release scans the journal again and returns `effectsFenced: false` only after unresolved work clears. The receipt operations are `scan_recovery`, `resolve_recovery_review` and `release_recovery`. All three commands require an idempotency key and `manage_recovery`.

## Open a restricted case export

An information officer with `export_case` and current case access sends `POST /cases/{caseId}/exports` with `purpose` and an idempotency key. The active site policy must enable export and define a `case_export` retention rule with `start_event=created` and `disposal_method=expire_access`. The response includes `exportId`, `caseId`, `expiresAt`, `version` and `commandId`.

`GET /exports/{exportId}` returns current case facts to the same requester after checking the current grant, policy and expiry. The service creates no downloadable file on disk. Revoke access with `POST /exports/{exportId}/revocations`, `If-Match: "1"`, a new idempotency key and a `reason`. A result which has expired, been revoked or belongs to a prior site policy returns `410 export_unavailable`. Receipt operations are `export_case` and `revoke_case_export`.
