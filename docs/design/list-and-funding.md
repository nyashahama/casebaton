# From a list upload to a verified funding decision

On Thursday the theatre clerk finds a funding problem on Monday’s list. Case D has approval for Wednesday. While the funding liaison checks with the scheme, the hospital sends a revised list.

At this fictional facility, the clerk coordinates the whole session and can import its list. The liaison has a practice assignment for case D and can verify its cover.

1. **Monday 11 January · Revision 7.** Case D has one open funding check, owned by the liaison.
2. **Checking revision 8. You’re viewing revision 7.** The clerk has submitted the next file. The visible list still carries revision 7’s source time.
3. **Revision 8 was rejected. You’re viewing revision 7.** The upload page says “End time must follow start time (record 2).” The clerk asks the list owner for a corrected export.
4. **Monday 11 January · Revision 9.** The corrected list names a different surgeon. The same task is still open. The liaison has to review the new provider before saving.

## What the clerk uploads

The clerk uploads the full list for session S11 at facility F1. Hospital booking B440 and episode C731 already link to local booking B17 and case D. The patient has Plan A. The first request is `POST /imports` with an `Idempotency-Key` and two multipart form parts. Paths in this chapter use the prefix `/v1/facilities/F1`. The `manifest` part is JSON.

```json
{
  "schemaVersion": 1, "kind": "full", "facilityId": "F1",
  "source": "theatre", "epoch": "E1", "sessionId": "S11",
  "fileId": "S11-7", "revision": 7,
  "windowStart": "2027-01-11T08:00:00+02:00",
  "windowEnd": "2027-01-11T12:00:00+02:00",
  "extractedAt": "2027-01-07T09:00:00+02:00", "rowCount": 1,
  "sha256": "dceebeaf2d010f65a2303d5dd52ac5c0f7876017c4b65e571b746d4a05fbf5d4"
}
```

The `roster` part is a UTF-8 CSV.

```csv
bookingId,caseId,patientIssuer,patientId,roomId,surgeonId,startsAt,endsAt,procedure,side,state
B440,C731,H1,P4,R1,DR4,2027-01-11T08:00:00+02:00,2027-01-11T08:40:00+02:00,CATARACT,left,booked
```

Use the CSV header as printed. All shown fields are required. Identifiers and procedure codes are non-empty, case-sensitive source strings. The issuer qualifies the patient ID. The cataract profile accepts mapped sides `left` or `right` and booking states `booked`, `cancelled` or `deferred`. An explicit cancellation or deferral creates patient follow-up. The theatre lead still has to verify capacity. Times carry UTC offsets. Each interval has a positive duration and fits inside the session window. The row count excludes the header. Hash the uploaded CSV bytes, including line endings. The example uses LF after both lines.

The approved source supplies a positive integer revision ordered within facility, source, epoch and session. Check the facility, source, full session window and identity links. An invalid row or a missing or ambiguous required link rejects the whole upload. Keep the last publication. The list or identity owner reconciles the link before the next full export. Hold decisions that rely on disputed facts. If the affected rows cannot be identified, hold the covered session. A site unable to supply ordered exports can qualify its authorised manual observation route.

The procedure and side in the CSV describe the hospital booking. Clinicians own the intended procedure and side. A mismatch preserves both observations and goes to the booking and clinical owners before staff can rely on either for the affected decision. A booking missing from a valid snapshot also needs reconciliation. Preserve the prior observation and assign the list owner to establish what happened.

## When an upload becomes the visible list

After access and envelope checks, store the upload and its receipt before returning `202 Accepted`. This is the receipt for revision 8.

```json
{"commandId":"CMD8","importId":"I8","statusUrl":"/v1/facilities/F1/imports/I8"}
```

The clerk can refresh **Upload status** or reopen that URL. With a current importer grant, `GET /imports/I8` returns `200 OK` and the outcome below. If the upload reply was lost, call `GET /command-receipt` with `Command-Operation: import_list` and the original `Idempotency-Key`.

```json
{
  "importId": "I8", "sessionId": "S11", "submittedRevision": 8,
  "state": "rejected", "publishedRevision": 7,
  "problem": {"code": "invalid_interval", "record": 2, "field": "endsAt"}
}
```

The import moves from `received` to `published` or `rejected` and keeps that outcome. `problem` is null until rejection. The header counts as record 1. Expose only the code and location to the importer. Keep raw values out of errors and logs. `publishedRevision` reports the session’s publication at read time. After revision 9 publishes, I8 will still say `rejected`, now with `publishedRevision: 9`. The worklist always labels its own rows with their publication and source time. A delayed status reply cannot replace that label.

| Input or interruption | Stored result |
| --- | --- |
| Same command key | After checking current access, return the original caller’s receipt for identical intent. Changed intent under that key returns `409 key_reused`. |
| Same source file under a new command key | Within the source’s facility, epoch and session, reserve the file ID and revision atomically before returning receipts. Compare all parsed manifest fields and the actual CSV digest. Exact replays share one import ID, even if validation is pending. Reuse of either identifier for different data records a rejected attempt with `source_conflict` and sends the dispute to the list owner. |
| Revision 9 finishes before an older full snapshot | Lock the registered session even for the first publication. Check the active source epoch and latest published revision under that lock. Reject a previously unseen older snapshot with `older_revision`. A higher, verified full snapshot covering the whole session can replace revision 7 after revision 8 failed. A new epoch needs an approved mapping. |
| Worker stops during validation or publication | Resume the durable received import. Commit the observations, case and task updates, audit, publication revision and final import state together. A retry sees the committed result or resumes from the previous publication. |

To reproduce revision 8, copy revision 7 and set `endsAt` equal to `startsAt`. For revision 9, start with revision 7’s valid row and change DR4 to DR5. Set the file IDs to `S11-8` and `S11-9`, revisions to 8 and 9, and extraction times to 09:15 and 10:00 on 7 January at the same offset. Run `sha256sum roster.csv` for each manifest. Use a fresh command key for each distinct submission.

## The case on the worklist

The clerk opens **Monday 11 January → Outstanding tasks**. The request is `GET /worklist?sessionId=S11&taskState=unresolved`. It includes tasks that are open, in progress or awaiting evidence. Read the publication and rows from the same database snapshot. After revision 7 the clerk sees this response. The deadline is a fictional site setting.

```json
{
  "sessionId": "S11", "publishedRevision": 7, "sourceObservedAt": "2027-01-07T09:00:00+02:00",
  "publishedRowCount": 1, "sourceStatus": "current",
  "items": [{
    "caseId": "D", "bookingId": "B17", "caseVersion": 3, "fundingStatus": "needs_verification",
    "taskId": "T1", "taskState": "open", "owner": "funding-liaison", "holdReason": null,
    "dueAt": "2027-01-08T13:00:00+02:00", "permittedActions": ["view_case"]
  }],
  "nextCursor": null
}
```

The whole-session clerk sees **No list published** when the revision, row count and source time are null. A published row count of zero shows **Published list has no rows**. Show any outstanding reconciliation for prior bookings alongside it. A populated list with an empty filtered result shows **No outstanding tasks in this view**. Only staff who can see the whole session receive its row count.

Staff without an import grant see the published revision, source age and any hold that affects their work. A rejected upload never refreshes the source time. A disputed source shows `needs_review`, and an expired one shows `stale`. Each affected row carries a reason. Staff can read and route a task during a hold. Verifying cover for a booking requires current, reconciled facts.

The clerk can see T1 and its owner. The assigned liaison opens **Case D → Funding** to see the date, procedure, side, plan and provider, inspect restricted evidence and record a verification. Acknowledging or reassigning T1 keeps it on the outstanding worklist. [How T1 keeps its identity](records.md#which-funding-task-survives-a-list-revision)

## What happens when the liaison saves

Revision 9 changes the provider to DR5. Case D advances to version 4. T1 keeps its identity. A save from the old form with `If-Match: "3"` returns `412` to the authorised liaison. It records no evidence or closure.

```json
{"code":"version_changed","caseId":"D","currentVersion":4}
```

Show **The booking changed. Review the current provider before saving.** Reload `GET /cases/D`. The authorised liaison sees booking B17, provider DR5 and `ETag: "4"`. They check the scheme record for DR5 and enter a fresh decision.

```http
POST /v1/facilities/F1/cases/D/evidence
If-Match: "4"
Idempotency-Key: verify-D-9
Content-Type: application/json

{
  "kind": "funding", "bookingId": "B17", "status": "approved",
  "issuer": "SCHEME1", "sourceRef": "APP-91", "observedAt": "2027-01-07T11:00:00+02:00",
  "scope": {"facilityId": "F1", "planId": "A", "providerId": "DR5",
            "procedure": "CATARACT", "side": "left",
            "validFrom": "2027-01-11", "validThrough": "2027-01-11"}
}
```

The dates include both endpoints in the facility’s local calendar. The server identifies the verifier from the signed-in session and records its own time. In one transaction, check the current grant and assignment, case version, booking, source hold and freshness. Serialize the save with grant revocation, reassignment and relevant case updates. If revocation or reassignment commits first, the former liaison loses write access. On this successful save, append evidence E2, resolve T1, advance D to version 5, and record the audit and receipt together. Earlier evidence keeps its original scope.

```json
{"commandId":"CMD-F","caseId":"D","caseVersion":5,"evidenceId":"E2",
 "taskId":"T1","taskState":"resolved","fundingStatus":"verified",
 "caseUrl":"/v1/facilities/F1/cases/D"}
```

The example returns `200 OK`. For each submission, apply these rules in order.

1. **Check current access.** A case outside the caller’s scope returns `404`. A caller who can see D but lacks the grant or assignment returns `403`. The same checks protect receipt lookup.
2. **Recover an existing save.** After a lost reply, the liaison can look up the receipt using `Command-Operation: record_case_evidence` and the original key, or retry with the same key, target, expected version and body. Return the original receipt even if the case has since changed. Reuse of the key for changed intent returns `409 key_reused`. The receipt describes version 5. Read its case URL before displaying current funding, since T1 may already have reopened.
3. **Check a new save.** A missing expected version returns `428`. A stale version returns `412`. Missing required proof, an expired source observation or an unresolved booking hold returns `422 requirements_unmet` without writing. Show the reason and its owner. The liaison can obtain a fresh observation or escalate to the source owner or deputy.
4. **Record what the issuer actually approved.** If APP-91 instead covers only Wednesday, that valid and fresh observation can be recorded. Return `200` with its evidence ID and new case version. T1 stays open and D stays `needs_verification`. With Monday cover as shown, the clerk’s refreshed worklist drops T1 and the case reads **Funding verified for Monday 11 January**. The clerk sees the outcome and the liaison retains access to its restricted reference.

## A rehearsal for two staff members

Start with revision 7 published. Give the import-enabled clerk revisions 8 and 9. Give the assigned funding liaison the Wednesday approval and the Monday scheme record APP-91. Have the liaison open **Case D → Funding** while revision 7 is current.

1. Ask the clerk to open **Upload list**, submit revision 8, refresh and explain which list is visible. They should identify revision 7, find the error on record 2 and ask the list owner for the correction.
2. Ask the clerk to submit revision 9, then have the liaison save the old form. Watch for the stale-form message, a fresh check of DR5 and a save using APP-91. Drop the reply to that successful save.
3. Have the liaison recover the receipt with the same key and reload D. Look for one E2 and one closure. Ask the clerk to find the result. They should see Monday cover without seeing APP-91. Revoke the liaison’s grant and repeat the lookup. It should deny access and clear the restricted view.
4. With an authorised liaison and an open T1, try an expired observation. They should be able to identify who can recheck it while the task stays outstanding.

Run the rehearsal with representative staff, including a keyboard-only pass. Record the revision each person named, the next action they chose and any help they needed. Staff and site sign-off are still open. [What a pilot site must supply](operations.md#what-a-pilot-site-must-supply)
