# Outcomes and reports

Record what actually happened in theatre and in the ledger, then freeze a cohort and prepare comparable staffed-session reports. The [reporting method](../design/04-feasibility.md#evaluation-and-baseline-method) and [report algebra](../design/14-domain.md#6-candidate-ranking-and-session-reportv3-algebra) explain the measures. Paths start after `/v1/facilities/{facility}`. The [API conventions](README.md) cover sign-in, idempotency, versions, errors and receipts.

## Record operative register and finance outcomes

Use `GET /cases/{caseId}/outcomes` to read the current register revisions and ledger postings. The response includes the case version and its `ETag`. The caller sees the `register` or `finance` list only when they hold that case's corresponding review grant. A register writer also receives `confirmedMoves` for this case. Each choice gives `moveId`, `sessionId`, `sessionRef`, the session's `startsAt` and the move's `confirmedAt`. Use the choices for the selected register session. A register entry can still omit the move link.

Send `POST /cases/{caseId}/outcomes` with the current **case** version in `If-Match` and an `Idempotency-Key`. The signed-in reviewer needs current case access and the relevant command grant. Each input uses a facility `sourceObservationId` of the matching witness kind to establish the authority namespace, epoch and observation time.

- For an operative-register entry, send `kind: "register"` and a `register` object with `sourceObservationId`, `operationRef`, `sessionId`, `procedureCode`, `side`, `happenedAt` and `disposition`. Use `completed`, `cancelled`, `deferred` or `voided`. The completion must fall in its stated session. `bookingId` and `moveId` are optional corroborating links. The command returns `registerEntryId` and `registerRevisionId`. A correction adds a new source observation and `previousRevisionId` to the same operation reference. A reviewed case-link correction also sends `previousCaseId` and `caseCorrectionRef` and requires current access and command grants for both cases.
- For a finance entry, send `kind: "finance"` and a `finance` object with `sourceObservationId`, `postingRef`, `kind`, `currency`, integer `amountMinor` and date `postedOn`. `settledOn` is optional. Collections and costs use positive amounts. A `reversal` uses a negative amount and `reversesPostingId` from the same case, ledger and currency. Its amount cannot exceed the outstanding balance. A reversal keeps the original posting and gets a separate `postingId`.
- When the ledger later settles a collection or its reversal, send `{"kind":"finance_settlement","financeSettlement":{"postingId":"…","sourceObservationId":"…","settledOn":"2027-01-14"}}`. Use the current case version, the existing `record_finance_posting` grant and a distinct finance observation from the same ledger. The date must fall between posting and observation. The response adds `settlementId`. Case outcome detail returns `settledOn`, `settlementId` and `settlementSourceObservationId` alongside the original posting.

A `201` returns the record IDs, `caseVersion` and `commandId`. Use the receipt operation `record_register_outcome`, `record_finance_posting` or `record_finance_settlement` for the corresponding command. Use a fresh key for a new command. A duplicate source record under a new key returns `409`. A stale case or register revision returns `412`.

## Record a move slot's disposition

Use `GET /moves/{moveId}/slot-dispositions` with the same grant and case scope to read the move version and the latest revision for each endpoint. Its `choices` describe the former slot (`formerSlot`), the staffed `openings` that reuse exactly that time, and the `completions` registered within it, so a reviewer can choose them instead of typing record IDs. The database still checks the choice on save.

Send `POST /moves/{moveId}/slot-dispositions` with the current **move** version in `If-Match`, an `Idempotency-Key`, `endpointKind` (`origin` or `destination`), `sourceObservationId` and `disposition`. The reviewer needs `record_slot_disposition` at facility scope, current access to the move's case and a `slot` source witness.

Use `unresolved`, `idle`, `closed` or `censored` for a reviewed state. For `staffed_opening`, include `successorOpeningId` for fresh evidence in the same slot. For `completed`, include the current `registerRevisionId` for a recorded operation in that slot. A slot disposition always records evidence against the selected endpoint and has its own revision. To correct it, pass the current `slotRevisionId` as `previousRevisionId`. A move or slot disposition cannot create a completed register operation. Recover a `201` with `Command-Operation: record_slot_disposition`.

## Define and list report cohorts

`POST /reports/cohorts` and `GET /reports/cohorts` require the facility-wide `manage_report_cohort` grant. To define a cohort, add an `Idempotency-Key` and send the reviewed cohort reference, window, analysis cutoff and explicit members.

```json
{
  "cohortKey": "day-theatre-baseline",
  "definitionRef": "theatre/baseline-approval",
  "windowStart": "2027-01-11",
  "windowEndExclusive": "2027-01-18",
  "analysisCutoff": "2027-01-18T00:00:00+02:00",
  "sessions": [
    {"sessionId": "00000000-0000-4000-8000-000000000050", "eligibility": "included", "reasonRef": "approved-roster"}
  ],
  "cases": [
    {"caseId": "00000000-0000-4000-8000-000000000040", "eligibility": "included", "reasonRef": "approved-waitlist"}
  ]
}
```

Supply 1–100 unique sessions and 1–100 unique cases. Each member needs a reviewed `reasonRef` and `eligibility` of `included`, `excluded` or `missing_evidence`. The API reads session slots and patient entry times from the facility records. The signed-in user needs current access to each selected case. Each session starts inside the site-local date window and ends by the future analysis cutoff. The cohort and its membership commit together. Use a new cohort key for a different definition or membership.

A `201` returns `cohortId`, `cohortKey`, `definitionRef`, the date window, `analysisCutoff` and `commandId`. Recover the receipt using `Command-Operation: manage_report_cohort`. The index lists cohort metadata and the latest available run for each cohort. It returns `nextAfter` if more than 50 cohorts are available. Pass that value as `?after={cohortId}` to read the next page.

## Prepare and read comparable staffed-session reports

A supervisor with facility-wide `prepare_session_report` and `view_session_report` can send `POST /reports/sessions` with an `Idempotency-Key` and an object containing `cohortId` and `sourceAsOf`. [Define the cohort](#define-and-list-report-cohorts) first to capture the planned staffed sessions and eligible cases before analysis. The source cutoff uses RFC 3339 and must fall between the cohort's analysis cutoff and the current time. A new revision also needs `previousRunId` and a later source cutoff. A changed cohort membership requires a new cohort.

A `201` returns `runId`, `cohortId`, `revision`, `sourceAsOf` and `commandId`. Recover the metadata with `Command-Operation: prepare_session_report`. Use `GET /reports/sessions?cohortId={id}` for the latest run and add `&revision={number}` to read a saved revision. Report viewing requires facility-wide `view_session_report`.

The report includes the frozen cohort key, definition, date window, analysis cutoff, source cutoff, run revision, method and site policy. Each released measure has a unit, decimal-string numerator and denominator, plus applicable exclusion and missing counts. A protected row has `suppressed: true` and omits its values. The report applies the stricter disclosure threshold across the original and current site policy.

- The throughput measures count distinct completed register entries inside the frozen eligible staffed sessions, including replacements whose cases are outside the frozen patient cohort. Eligible zero-completion sessions remain in the denominator. Throughput is reported per staffed session and per staffed hour.
- Wait measures follow each frozen eligible patient case across all sessions through the analysis cutoff. The numerator is total days and the denominator is cases with dates. Patients with no verified operation by the cutoff remain censored. Missing entry dates are counted separately.
- Slot measures distinguish verified completion, idle time, removal from staffed capacity and censored tails. Opening or filling an offer cannot establish an operation. Displaced-patient outcomes and verified date advancement are tracked separately.
- Data quality includes cases without a register outcome, unresolved move slots and facility-wide register or finance references still awaiting a link. The facility counts distinct references by kind and source epoch across witnessed records and recorded discrepancies.
- Finance measures report settled collections and posted costs separately in the approved currency. A collection reversal reduces the total once both it and its original collection have settled. Settlement must be recorded and witnessed by the run's source cutoff. The policy controls the maturity lag in calendar days after the analysis cutoff. Immature postings and other currencies appear in coverage counts.

New runs identify these calculations as `session-report/v3`. Saved v1 and v2 revisions retain their methods and measures. A new run can continue the same frozen cohort from its last saved v1 or v2 revision. See [Evaluation and baseline method](../design/04-feasibility.md#evaluation-and-baseline-method) and [Session report algebra](../design/14-domain.md#6-candidate-ranking-and-session-reportv3-algebra) for denominators, slot evidence and interpretation.

The active site policy must define `reportingMinimumCellSize`, `reportingCurrency` and `reportingSettlementLagDays`. New synthetic rehearsals include policy values and supervisor grants. Report preparation needs a defined cohort.

## Work the finance queue

`GET /finance/queue` lists what needs finance work without asking for record IDs: register outcomes with their collections and settlements (`record_finance_posting`), confirmed moves with each end's slot disposition (`record_slot_disposition`), and finance queries (`manage_finance_query`). Each list is empty unless the caller holds its grant. Every item carries `caseId` and `caseRef`, the hospital waiting-list reference, so finance can match the case in hospital billing without clinical detail. The queue keeps partially refunded collections open until the balance is exhausted or settled. A reversal of a cost affects that cost. Slot rows include `hasOriginSlot` and `hasDestinationSlot`. The slot-dispositions read provides those flags and the evidence choices for each end in `choices` and `destinationChoices`.

With `manage_finance_query`, `POST /finance/queries` raises `{"caseId": "...", "question": "..."}` and `POST /finance/queries/{queryId}/answers` answers it once with `{"answer": "..."}`. A second answer returns `409 query_closed`. Recover receipts with `raise_finance_query` or `answer_finance_query`.
