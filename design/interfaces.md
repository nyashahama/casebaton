# Interfaces and contracts

These are proposed contracts for the coordination service. Public South African materials establish a booking workflow. They do not establish that a particular hospital exposes these routes, supports FHIR or has granted write access.

## Site capability profile

| Mode | Inputs and actions | Minimum evidence for activation |
| --- | --- | --- |
| Readiness only | Approved roster and list import, or a structured observation entered by an authorised clerk. Track blockers and outcomes | Issued identifiers, source ownership, capture time, lawful access, record-linkage samples and someone accountable for discrepancies |
| Staff-mediated moves | Add reserve, offers, claims, immutable intent and dual-end readback. Staff execute in the hospital system using their own identity | Hospital’s native move procedure, genuine capacity release, named roles, recoverable evidence for both outcomes, and an approved downtime and patient communication process |
| Adapter-mediated moves | Connector performs the electronic action after a staff member approves it | All manual evidence plus atomic conditional execution, stable request identity and definitive lookup, tested under conflict and loss of response. Separate facility feature switch and credentials |

A site profile lists system owner, facility namespace, available source identifiers, supported event/snapshot modes, revision semantics, publishing cadence, freshness threshold by source, timezone, cutoffs, clinician attestation policy, reconciliation contact and licensed access. Freshness values require a site-specific rehearsal. Missing mandatory settings disable the affected action. A manual recheck can refresh a particular fact only when the authorised person can inspect its actual source.

## Inbound observations

For a file-based pilot accept a staff-uploaded, allowlisted CSV with a manifest over an authenticated channel. A connector can later consume equivalent events. The hospital supplies a file identifier, facility, source namespace and epoch, schema version, extraction timestamp, full/delta flag, coverage window, row count and content digest. A delta also needs a reliable cursor or predecessor. File names and arrival time provide no ordering guarantee. Reject an unexpected schema, facility mismatch, duplicate source identifier with conflicting values, invalid range or broken manifest. Persist the exception and preserve the last good view.

| Feed | Required fields beyond the envelope | Consumer and failure handling |
| --- | --- | --- |
| Operating list | Booking and case/episode reference, issuer-qualified patient reference, session, room, staff identifiers, local time/zone or offset, interval, procedure/side, state and revision or observation evidence | Stage the whole declared scope. Publish a consistent snapshot and watermark atomically. In the first full-session profile an ambiguous required link rejects the file and sends the affected identities for review |
| Release/capacity | Interval, session, release reason, authority, time observed and staffed resource confirmation | Theatre lead reviews or attests capacity. A blank line or an absent booking in a new file cannot establish a usable opening |
| Readiness and funding | Case reference, evidence type, scope, issuer, status, validity and source reference | Verify assignment and provenance. Newer adverse evidence immediately invalidates affected checks. Manual and electronic facts that disagree require owner review |
| Operative register | Unique operation reference, case/booking match, actual date/session, procedure/side, performed/cancelled/deferred disposition, source revision | Reconcile duplicates, missing matches and corrections before counting a case |
| Financial ledger | Facility episode reference, unique posting, type, currency, amount, posted date and reversal link | Assign the posting to one facility episode. Unmatched or disputed amounts remain separate from recognised collections |

A validated full roster may establish that a previous row is absent within the declared scope. It does not establish why it disappeared. Keep the old observation and create a reconciliation task. Deduplicate by source event identity and compare payload digests. Quarantine an event ID reused with different contents. For ordered deltas, a missing predecessor suspends affected decisions until the covered scope is refreshed. A newer, independently validated full snapshot can cover a gap for its entire session. If the source uses opaque ETags, fetch its current representation on disagreement. Cursor advance, data and audit commit together. Use a second source epoch and an explicit mapping review after vendor identifier resets.

## Staff and service commands

The HTTP namespace is `/v1/facilities/{facility}`. The facility in the path must match the current authenticated grant. All state-changing POST commands require an idempotency key. Existing-resource mutations also require a local expected version. A move additionally pins immutable observations for both endpoints and any provider-issued revisions. Staff-mediated sites may lack a provider revision. Record who checked which authoritative facts, where and when. Electronic mode also requires enforceable native preconditions. Receipts are scoped to the caller or integration identity and the command. Authenticate and authorise before returning any cached result.

| Endpoint relative to the namespace | Input and enforcement | Durable result |
| --- | --- | --- |
| `GET /worklist`, `GET /cases/{id}` | Permitted assignments, session/date window and cursor, with output masked by role | Rows with owner, source age, local version and permitted next actions |
| `POST /imports` | Manifest and file or declared connector job. Restricted site role, size limit and digest | Import ID and accepted-for-validation receipt. Separate validation outcome and watermark |
| `GET /imports/{id}` | Current importer grant for this facility and source | Submitted revision, processing outcome, safe validation error and the revision currently published for the covered session |
| `GET /tasks`, `POST /tasks/{id}/actions` | Assigned work and scoped action such as acknowledge, hand over or escalate. Use task version and reason | New task version and audit. A workflow action alone cannot satisfy a clinical or funding requirement |
| `GET /openings/{id}/candidates`, `POST /openings/{id}/withdrawals` | Current session, site policy, clinical tier and opt-in for candidate view. Theatre lead records loss of usable capacity | Explain eligibility within caller scope. Withdrawal closes open offers or freezes submitted moves for reconciliation |
| `POST /cases/{id}/evidence` | Evidence kind, scoped facts, issuer, source reference, validity and expected case version. The server identifies the verifier from the authorised session | New immutable evidence revision and the resulting task and readiness states |
| `POST /cases/{id}/reserve-permissions` | Opt-in/withdrawal, respondent authority, contact channel, date preferences and case version | New permission revision. Withdrawal blocks offers and triggers any necessary follow-up |
| `POST /openings` | Release reference, session, interval and expected hospital observations. Authorised list owner | Opening and current capacity status |
| `POST /openings/{id}/offers` | Case, opening version, origin/destination observation IDs, available native revisions, evidence and permission versions | Offer ID and expiry after the claims commit, or a conflict with no partial claims |
| `POST /offers/{id}/responses` | Offer version, response, verified respondent and staff witness | Accepted offer and prepared move in one commit, or a recorded decline. A late response cannot restore the offer |
| `POST /moves/{id}/submit` | Move version, current hospital observations, authorised executor, expected evidence scope | Durable submitted receipt before handoff. Display the operation reference |
| `POST /moves/{id}/execution-instructions` | Named booker, active generation, fresh source observations, current checks and move version | First authorised issuance returns a time-bounded actionable instruction only after an independently durable marker. Duplicates, interruptions and handovers yield verify-only guidance |
| `POST /moves/{id}/reconciliations` | Move version, outcome class, evidence for both ends and any final refusal/void reference | Confirmed, not applied, superseded, conflict or unknown. Guards follow the booking protocol |
| `GET /command-receipt` | `Command-Operation` names the submitted operation. Send its original `Idempotency-Key` under the same currently authorised principal/client | Recover the durable receipt when a client lost the response before learning its command ID |
| `GET /commands/{id}`, `GET /moves/{id}` | Same facility and permitted role/case scope | Current operation status, source age and next permitted action |
| `POST /cases/{id}/outcomes`, `GET /reports/sessions` | Register or finance grant, provenance and restricted report scope | Reconciled register outcome or a dated aggregate with coverage and exclusions |

The [list and funding walkthrough](list-and-funding.md) gives the v1 full-session file, import receipt and status, worklist response, stale save and verified evidence receipt for the first staff workflow.

**Synthetic response example.** The authenticated clerk submits an already prepared move. The proposed interface uses `If-Match` for the local version. `202 Accepted` means the service has recorded the handoff. The hospital’s booking may still be pending.

```http
POST /v1/facilities/F1/moves/M7/submit
If-Match: "3"
Idempotency-Key: F1-clerk7-request19
Content-Type: application/json

{"originObservationId":"OBS-W17","destinationObservationId":"OBS-M42","mode":"staff"}
```

```json
{
  "commandId": "CMD19",
  "moveId": "M7",
  "state": "submitted",
  "version": 4,
  "operationKey": "OP7",
  "nextAction": "request_named_handoff"
}
```

The server sets the acting staff identity and receipt time from the authenticated session and server clock. A client cannot choose its own authorisation or verifier identity. Staff can name a different issuer of source evidence while recording their own verification. The next action in a submit receipt names a separate authorisation step. Never replay an actionable execution instruction from a receipt cache. A repeated key and identical intent returns the original receipt and a link to current status, even if the original expected version has since advanced. A different payload under that key returns a conflict. A new key for a move already submitted cannot dispatch it again. Denied access is checked before either response.

If a tab reload loses its in-memory key before a reply arrives, reopen the authorised case and review its current move and outstanding work on the server. An ambiguous result goes to reconciliation. Navigation, reconnect and automatic data refresh may read status. Only a deliberate staff action can start a new command.

| Response | Client behaviour |
| --- | --- |
| 401 / 403 or scoped 404 | Reauthenticate or request the proper assignment. Use a non-enumerating 404 for a record outside the caller’s scope |
| 409 `resource_claimed`, `state_conflict`, `key_reused` | Refresh current state or look up the previous operation. Do not resubmit blindly |
| 412 `version_changed` / 428 `version_required` | Read the current resource and show what changed before allowing a fresh decision |
| 422 `requirements_unmet` | Show the authorised user which requirement/owner needs attention. Offer no clinical override to the clerk |
| 503 before local acceptance or interrupted client response | On reconnect look up by scoped idempotency key or repeat the identical command. Local receipt lookup and hospital outcome lookup answer different questions |

## Outbound delivery

Use a versioned envelope with event ID, facility, aggregate ID and version, event type, correlation/causation IDs, occurrence time and a minimal payload. Example events include `EvidenceWithdrawn`, `OfferAccepted`, `MoveSubmitted`, `MoveConfirmed` and `OperationRecorded`. A consumer applies an event at most once to its own state using an inbox unique key. At-least-once transport and duplicate callbacks are expected. Unknown event versions go to a restricted review queue.

The coordination database persists an outbox entry in the same transaction as the change. A worker holds a job lease and records its attempt before I/O. Before giving staff an actionable booking instruction, dispatching a hospital mutation or authorising an outbound patient contact, create a unique marker in the independent effect journal. Use the stable operation/contact key across retries and recovery generations. The marker records possible issuance. It never establishes patient delivery or hospital commitment. Ordinary transient read or notification jobs use bounded exponential backoff with jitter and a per-site cap. Before delivering or prompting a call, recheck the intended booking revision, patient/clinical holds, verified channel and recorded delivery history. Current clinical or patient withdrawal suppresses routine confirmation even after a matching readback. If delivery is ambiguous and the provider offers no reliable lookup, assign human follow-up. No patient notification contains an irreversible booking action. In the pilot, staff contact patients and record the result.

A booking adapter has explicit operations to read both endpoints, submit one immutable move against expected versions and look up its definitive disposition. A timeout after possible dispatch goes to unknown and readback. A transport retry budget, job redelivery or expiring lease cannot authorise a new write. A read-only FHIR adapter might map Schedule, Slot and Appointment to projections and Task to assigned work. Verify the site’s CapabilityStatement, profiles, scope and transaction semantics with real samples before relying on any mapping. [FHIR R4 Appointment](https://hl7.org/fhir/R4/appointment.html) · [Task](https://hl7.org/fhir/R4/task.html) · [HTTP transactions](https://hl7.org/fhir/R4/http.html)
