# The CaseBaton database

A patient changes from Wednesday to Monday. The patient keeps the same `person.id`. The planned operation keeps its `operative_case.id`. The hospital booking can acquire a new observation or a different booking ID. Only a reviewed entry in the operative register can establish that the operation took place.

That distinction runs through the schema. Each facility owns its people, cases, sources and history. A foreign key from a booking to a case includes the facility, so even two facilities using the same local identifier cannot link their records by accident. The records diagram shows the path from a case to a completed operation. [Data model](../docs/design/06-data.md)

## Find the tables for a change

| If you are changing… | Start here | Why |
| --- | --- | --- |
| Who can act, which source supplied a record or which list is current | [Facilities and lists](migrations/001_facilities_and_lists.sql) | Staff and service identities, session digests, scoped grants and site controls. Source epochs, reviewed identity links, sessions, staged imports, booking observations and source issues. |
| Who owes the next action or what evidence covers a booking | [Cases and readiness](migrations/002_cases_and_readiness.sql) | Case history, approved funding authorities, evidence, tasks and task history. A task keeps its identity across corrections. |
| Whether an offer, booking change or contact may proceed, or what actually happened | [Booking and outcomes](migrations/003_booking_and_outcomes.sql) | Reserve permission, capacity, claims, move attempts, readback, contact, the operative register, the displaced patient, ledger postings and dated cohort reports. |
| Whether an action was recorded or dispatched, or who owns an exception | [Delivery and governance](migrations/004_delivery_and_governance.sql) | Command receipts, audit, inbox, outbox, delivery attempts, unmatched outcomes, exports, retention, holds, erasure and recovery records. |
| Which funding tasks are actionable and which rows a service can see | [Funding and access](migrations/005_funding_and_access.sql) | The funding worklist checks the current booking and source evidence. Every facility table gets row security for both reads and writes. |

An accepted upload keeps the original CSV bytes so the worker can resume after a restart. Staff reads and writes hold the grant that authorised the request until the transaction ends. [List uploads](migrations/006_list_uploads.sql) · [Staff authority](migrations/007_staff_authority.sql) · [Funding review](migrations/008_funding_review.sql)

Terminal move reconciliation checks every current booking for the operative case. Assigned work evaluates expiring proof when staff read it. Booking releases reconcile earlier follow-up tasks and suspend readiness work on the released booking. Apply the migrations and runtime grants when updating the API and worker together. [Move readback](migrations/014_move_arrangement.sql) · [Task state](migrations/015_effective_task_state.sql) · [Released booking work](migrations/017_released_booking_work.sql)

Evidence requested for a staffed opening is withdrawn when the opening is filled or withdrawn, so owners only see work that can still change an offer. [Opening work](migrations/025_close_opening_work.sql)

A collection or reversal may settle after the ledger first records it. The database appends a dated settlement witness and keeps the original posting. Reports can reproduce what staff knew at an earlier cutoff. [Finance settlement](migrations/016_finance_settlement.sql)

## Trace one decision

1. **Publish the list.** A clerk stages a complete session or an ordered delta in `roster_import`. Its booking observations stay off the current list until the file passes publication checks. Publication advances the session pointer and the affected bookings in one transaction. A rejected file keeps its outcome and the previous list stays visible. A missing booking opens a `source_issue` for the source owner.
2. **Verify cover.** The worklist finds a task by facility, case, requirement and the kind and ID of its local context. When a corrected list names a different surgeon, the same task can reopen. Its earlier decision remains in `task_revision`. The worklist evaluates funding against the current provider, procedure, side, plan, date, issuer, source age and any open source issue.
3. **Protect both days.** A verified capacity release can create an `opening`. An offer uses a dated eligibility decision and pins its evidence. PostgreSQL claims the person and the affected room and named surgeon intervals. Adjacent intervals can coexist. A lost reply leaves the claims in force until staff reconcile the move. The booking protocol explains the two hospital observations needed to close it. [Booking protocol](../docs/design/07-rules.md)
4. **Count the operation once.** A register entry has one identity in its source epoch. Revisions record the actual procedure and side. Relinking a later revision to another case requires a review reference. Finance postings belong to the reconciled episode. Refunds reference the original posting and can come in parts. Unmatched source rows have a named owner in `outcome_discrepancy`.
5. **Reproduce the report.** Freeze eligible sessions and cases in a `reporting_cohort`, including sessions with zero completions. Use the latest verified register revision known at the report’s source cutoff. Count completed register entries. Each `report_run` keeps its method and cutoff. Each `report_measure` keeps the numerator, denominator, exclusions and missing count. A late correction gets a new report revision. [Pilot measures](../docs/design/04-feasibility.md#evaluation-and-baseline-method)

## Connect as the application

Give each environment a migration owner and a dedicated runtime identity. The migration owner owns the database and schema. A non-superuser owner can install the trusted `btree_gist` extension. After applying the migrations, run the grant file as the owner against that environment’s pre-created runtime role. [Runtime grants](grant_runtime.sql)

```sh
psql -X -v ON_ERROR_STOP=1 -v runtime_role=casebaton_app -f db/grant_runtime.sql
```

On each request, the Go service must resolve the facility from the signed-in user’s live grants, then bind it inside a transaction. Try the database part with `make app-sql`, which opens the local database as the restricted service role. This example uses a synthetic facility. A new database returns an empty worklist.

```sql
BEGIN;
-- true keeps the facility setting in this transaction. COMMIT clears it.
SELECT set_config('app.facility', '00000000-0000-4000-8000-000000000001', true);
SELECT task_id, task_state, funding_status, due_at
FROM casebaton.funding_worklist
-- Show the next task due first. The ID breaks a tie.
ORDER BY due_at, task_id;
COMMIT;
```

A runtime connection sees no facility rows before the service sets its context. Commit or rollback clears the transaction-local setting. The API must also check the reader’s practice, case assignment, purpose and capability. For a command, lock the case, check its expected version and current authority, and write the evidence, receipt, audit and any queued work in that transaction. Check authority again before returning a stored receipt. The facility setting is supplied by trusted service code. The database cannot authenticate a staff member from a UUID.

The runtime role can append audit entries. Audit reading, grant administration, policy changes and retention actions need separately authorised identities. Site controls gate imports, new offers, booking submissions and handoffs, contact and exports. A manager can also pause new offers for one case or session. Readback is available after a booking pause. Staff authentication belongs to the identity provider. Keep contact details and clinical documents in the approved source or protected store.

## Restore and verify

The primary database holds references to possible booking and contact effects. Their write-once markers, the facility recovery generation and the erasure suppression register must survive loss of this database. Restore into isolation, compare the independently held records and review possible effects before releasing work. The site chooses and tests the independent store. [Recovery procedure](../docs/design/11-operations.md#backups-and-disaster-recovery)

Run `make test` for the shipped migration set, real role permissions, clerk and booker workflows, conflicting writes and a dump restored into a second database. The restore check compares the contents of every application table and the migration ledger, then checks access again. The fixtures use synthetic identifiers. Staff authentication, hospital readback and live recovery remain separate acceptance checks. [Developer workflow](../DEVELOPMENT.md) · [Verification](../docs/design/11-operations.md#verification-matrix)
