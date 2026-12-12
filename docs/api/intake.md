# Verified intake into the staff workflow

Use verified intake to register a staffed theatre session, introduce a patient and case, or attach a newly issued booking identity to a known case. Staff check the hospital’s own records and record an opaque reference to what they checked. The service records the signed-in verifier, source, active epoch and observation time. Publication still uses the full-session CSV and its normal checks.

The paths below start after `/v1/facilities/{facility}`. Use the source UUID and active epoch from the source directory. A site administrator configures the source, practice, named staff, and room and surgeon references. Imports must be enabled. Send a current session cookie, CSRF token, JSON body and `Idempotency-Key` with each POST. Each body includes `epochId` (the active source epoch UUID), `reference` (an opaque source record locator) and `observedAt` (the actual check time as RFC 3339 with an offset). Keep names, diagnoses, financial documents and contact details out of reference fields. The observation must fall within the source’s configured freshness interval and at or before the current time.

## Select approved intake references

Use `GET /sources` to find a source and active epoch. An intake grant can reveal its source and epoch. The existing source-directory grants govern access to that source’s session list.

In the local `make staff` rehearsal, sign in as `clerk` to register a session, a new case, a waiting-list observation or a booking identity for the `theatre` source. Choose `supervisor` as the clinical owner and `liaison` as the funding liaison. Use `booker` when the verified source record belongs to an existing patient or case and needs an explicit identity link.

Use `GET /sources/{source}/intake-options` to check the current source. The response includes `sourceId`, `activeEpochId`, `canRegisterSession`, `canRegisterCase`, `canRecordWaiting` and `canRegisterBooking`. A grant to record waiting observations or booking identities by itself returns no roster of staff, rooms or surgeons. Case access still applies to every save.

- With `register_intake_session`, read the configured `roomRefs` and `surgeonRefs`. To check availability for a proposed interval, send both `startsAt` and `endsAt` with RFC 3339 offsets. The response omits any room or surgeon with an overlapping registered session in the facility. The registration command checks availability again when it saves.
- With `register_intake_case` for the source and facility-wide `view_case`, read `practices`. Each entry has `practiceId`, `practiceRef`, `clinicalOwners` and `fundingLiaisons`. Each staff option has only `staffId` and the configured sign-in `subject`. The directory lists active human staff with the applicable practice or facility grants for that duty. The intake operator cannot assign themselves. Verify the actual responsible staff against the hospital record.
- The option lists for a permission you do not hold are empty. If neither permission applies, the request returns `403`. If imports are paused or source configuration is incomplete, it returns `409`.

## Register the staffed session

Send `POST /sources/{source}/sessions` with a `register_intake_session` grant for that source. Add `sessionRef`, `roomRef`, `surgeonRef`, `startsAt` and `endsAt`. Use the exact hospital references that will appear in the roster. The room and surgeon must be configured, and the interval must be positive and free of overlapping registered sessions for either resource.

A `201` returns `sessionId`, `sessionRef`, `sourceId`, `epochId`, `sourceObservationId` and `commandId`. The roster manifest uses the external `sessionRef` as its `sessionId` and uses the same full interval.

## Register the verified case

Send `POST /sources/{source}/cases` with `register_intake_case` for that source and facility-wide `view_case`. Include these fields in addition to the common source evidence.

| Field | Verified value |
| --- | --- |
| `patientIssuer`, `patientId` | Exact issuer-qualified hospital patient key |
| `caseRef` | Exact hospital clinical episode key within the source namespace |
| `practiceId`, `clinicalOwnerId`, `fundingLiaisonId` | UUIDs of the configured practice and the people responsible for the case and its funding |
| `procedureCode`, `side`, `planRef` | Intended procedure, `left` or `right`, and an optional plan reference |
| `priority`, `waitingSince`, `waitingListRef` | Reviewed clinical priority, the original list entry time and the waiting-list record reference |

For a new patient and case, omit `existingPersonId` and `existingCaseId`. A collision in the exact source identity, waiting-list reference, or an existing patient’s procedure and side needs review. For a distinct procedure or side for an already known patient, supply an explicitly verified `existingPersonId` with `link_existing_intake_identity` for this source. To register a new source key for a pre-existing local episode, supply both IDs and the same fixed clinical facts and assigned funding liaison. This also requires `link_existing_intake_identity`. The service checks the current and historical identity records and refuses conflicting targets. For a known active key that the hospital has replaced, use the [source identity replacement command](lists-and-sources.md#replace-a-verified-source-identifier).

New cases receive `clinical` and `funding` case assignments. Choose active staff accounts. Both assignees need current `view_case` and `manage_task` grants for the facility or practice. The clinical owner also needs `verify_clinical`, and the funding liaison needs `verify_funding`. Staff with both sets of grants can hold both duties. An assignment without the required authority returns `422 intake_assignment_without_authority`. The signed-in intake clerk cannot assign themselves. Linking an existing case preserves its established assignments.

A `201` returns `caseId`, `personId`, `caseVersion`, `linkedExistingIdentity`, `sourceId`, `epochId`, `sourceObservationId` and `commandId`.

The workspace receipt links to **Open case** and **View assigned tasks** in the current role. The task view lists the case's active clinical and funding owners. Registering the case does not create booking or opening tasks. Existing task grants determine which task details the reader can see.

For this view, add `includeWork=true` to `GET /cases/{case}` with facility-wide `view_case`. The optional `work` object contains the active `assignments` as duty and display name pairs and a `hasTasks` flag. A malformed flag returns `400 invalid_case_work_request`. A reader with case access but without facility-wide `view_case` receives `403 not_permitted` when requesting this field.

## Verify the waiting-list entry

Send `POST /sources/{source}/cases/{case}/waiting-observations` with `record_waiting_observation` for the source and current access to the case. Add `caseRef` and `waitingListRef` to the source evidence and send the current case version in `If-Match`. Use the version returned from intake, reserve permission detail or the current candidate review. Check the hospital’s waiting entry and absence of an existing booking before attesting. For refresh, check the source again and send a strictly later observation time with a fresh key. The service rejects an inconsistent waiting-list reference, a current booked arrangement or a check older than or equal to the most recent waiting or placement observation.

A `201` returns `endpointId`, `caseId`, `caseVersion`, `sourceId`, `epochId`, `sourceObservationId` and `commandId`. It supplies the waiting origin for first-date eligibility. The existing reserve permission, clinical, funding, resource and offer rules still apply.

## Register the booking identity and publish the roster

Send `POST /sources/{source}/cases/{case}/booking-identities` with `register_booking_identity` for the source and current access to the case. Send the current case version in `If-Match` and include the verified `caseRef` and new external `bookingRef` in the body with the source evidence. The current epoch must contain verified case and patient links for that case. A `201` returns `bookingId`, `caseId`, `caseVersion`, `sourceId`, `epochId`, `sourceObservationId` and `commandId`. Each newly issued appointment key gets its own local booking identity.

Send the full roster to `POST /imports` using `bookingRef`, `caseRef`, `patientIssuer` and `patientId` as the CSV booking, case, issuer and patient fields. Read the import status and the assigned work after publication. If a move has a new destination booking key, publish its destination as booked and explicitly publish the origin release where there was a prior booking. Read both published observations from move detail and use their observation IDs in the existing reconciliation command. For a first placement, reconcile the original waiting entry as placed with no duplicate booking and use the destination's published booking observation.

## Recover or correct an intake command

Repeat an identical request with its original key to recover the saved response, or use `GET /command-receipt` with the key and the corresponding grant name as `Command-Operation`. Replays require current authority. A different request under the same key yields `409 key_reused`. A new key for a registered identity or conflicting source fact yields `409`. A stale case version yields `412 version_changed`. Future or stale source evidence yields `422 source_observation_not_current`. Session registration, case intake, the source witness, assignments and receipt each commit atomically within their command.
