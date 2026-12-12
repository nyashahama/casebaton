# Hospital lists and sources

Publish the hospital's theatre list, find source and session IDs, resolve source issues and replace verified identifiers. Patient and session intake has [its own page](intake.md). Paths start after `/v1/facilities/{facility}`. The [API conventions](README.md) cover sign-in, idempotency, versions, errors and receipts.

## Publish a theatre list

Send `POST /imports` with the source's `import_list` grant and a multipart form containing `manifest` (JSON) and `roster` (CSV). In a browser, append the roster as its original `File`, or as a `Blob` built from the exact bytes used for the manifest's SHA-256 digest. A string form field can change the line endings and produce `digest_mismatch`. The roster accepts `booked`, `cancelled` and `deferred`. [Manifest and roster fields](../design/08-interfaces.md#file-contract-v1-full-session-theatre-list-post-imports)

A `202` means the service saved the upload. Poll the returned `statusUrl` until `state` is `published` or `rejected`. A rejected revision leaves the last published list in place. Recover the submission with `Command-Operation: import_list`.

On `GET /imports/{import}`, `sessionId` is the hospital reference. Use `sessionUuid` and `sourceId` to open the exact list and source. Published revisions include `visibleRows` and `releasedRows` (cancelled or deferred) within the reader’s case access.

## Find source and session IDs

`GET /sources` returns source IDs, source references, active epoch IDs and keys, and the scheduled sessions in the caller's source scope. Session entries include the UUID and source reference, dates, room and provider references. Use the source UUID in source-review paths and the session UUID in report cohorts. The default session window runs from 14 days ago through 60 days ahead in facility time. Send both `from` and `through` as dates to pick another window of up to 366 days.

For `GET /worklist`, omit `sessionId` to choose the current visible staffed session, then the next or most recently ended session. An empty facility returns `sourceStatus: "no_session"` and an empty item list to authorized worklist users. Use `sessionUuid` to select one of several local sessions with the same hospital reference. On a facility session, `GET /v1/session` includes `sessionRef` and `sessionUuid`. Its `sessionId` uses the UUID when the hospital reference is ambiguous.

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

## Witness outcome source evidence

Send `POST /sources/{sourceId}/outcome-observations` with an `Idempotency-Key` and the current `record_outcome_observation` grant for that source. The body identifies the witness kind as `register`, `finance` or `slot`. Supply `reference` as an opaque record reference and `observedAt` as the RFC 3339 time you checked it. Use a source record ID or revision reference in the `reference` field.

The service holds the active source epoch until the write commits. A `201` returns `sourceObservationId`, `sourceId`, `epochId`, `kind`, `observedAt` and `commandId`. Recover the receipt using `Command-Operation: record_outcome_observation`. Use the observation ID in the corresponding outcome command. New outcome commands require a matching witness kind. Historical records and their receipts remain readable. Register corrections require a witness from the original operation's epoch.
