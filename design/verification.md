# Verification and open risks

The repository includes two executable design checks. One exercises PostgreSQL behaviour. The other explores a bounded model of a lost acknowledgement. A separate stack experiment exercised Go, PostgreSQL and the staff browser together. The acceptance matrix records what a production implementation and a participating hospital must demonstrate. All design checks used synthetic data.

## Checks performed during design

**Database experiment.** Two independent clients connected to a disposable PostgreSQL 18.6 instance. The first held an uncommitted claim on F1/R1, Monday 08:00–08:40. The second used a different logical slot identifier to request 08:20–09:00 for the same resource. The test observed the second client waiting on a database lock. After the first committed, the second received exclusion violation `23P01`. An adjacent interval starting at 08:40 and an identical room code at F2 succeeded. A second active claim on the same facility patient failed with `23505`. Explicit release allowed reacquisition.

A restricted, non-owner reader saw the two F1 rows, zero F2 rows and zero rows after its transaction-scoped facility context cleared. As a negative control, removing the exclusion constraint allowed both overlapping rows to persist. These experiments establish local database behaviour under these constraints. They do not exercise the clinical access policy, a production connection pool or an external hospital clerk.

**Bounded protocol model.** The model explores one existing offer, one alternative patient, one destination, one move and the hospital’s hidden outcome. It enumerated **20 reachable states** under the proposed rules and found no path where the second patient is offered the interval while the hospital can still commit, has committed or has a partial result for the first. It reached confirmation, definitive non-application, expiry, conflict and uncertainty, and permitted a second offer after a definitive rejection. Two deliberately weakened variants found short counterexamples:

- Release the guard on timeout. The patient accepts, the clerk submits, the acknowledgement is lost, then a second patient can be offered the same slot while the first move is pending.
- Treat an empty read as a final rejection. The patient accepts, the clerk submits, an early empty read clears the guard, then the second offer can go out before a delayed hospital commit.

The model assumes accurate authoritative readback. It abstracts away the independent effect journal, a supervisor closing a superseded move, withdrawal during handoff, patient identity, hospital queue latency, later external edits, interleavings across rooms and vendor transaction semantics. These require separate implementation and site checks. Indefinite uncertainty can remain safe but operationally unusable. That distinction is a site qualification question.

**Go and browser experiment, 6 December 2026.** A disposable fixture built React 19.3.1 and TanStack Router 1.171.0 with Vite 8.4.1. A Go 1.26.3 binary embedded the output and served a synthetic case API from PostgreSQL 18.6 with pgx 5.10.0. After the build, the experiment inserted a case with a fresh identifier. Chrome opened its case URL directly and reloaded it. A signed-out API read returned 401, a read outside the fixture’s facility returned 404, and a missing API route returned a JSON 404. Protected responses carried `Cache-Control: no-store`. With the pool limited to one connection, PostgreSQL reported the same backend process ID and an empty facility setting after both commit and rollback. This exercised packaging, routing and transaction scope. Production OIDC, site permissions, browser history after logout, accessibility and hospital-network performance require separate checks.

From the project directory, run the following commands. The database check starts and removes its own private Unix-socket cluster. It requires PostgreSQL server binaries and the supplied `btree_gist` extension. Set `THEATRE_PG_BIN` if the binaries are outside the location reported by `pg_config`.

```sh
python3 tools/check_claims.py
python3 tools/check_protocol.py
python3 tools/render_handbook.py --check
```

[Database experiment](../tools/check_claims.py) · [Finite protocol model](../tools/check_protocol.py)

## Acceptance matrix for implementation and site sign-off

| ID | Exercise at the real boundary | Passing observation and owner |
| --- | --- | --- |
| V01 · Source replay | Submit a full roster twice, then old, duplicate-with-different-payload and gapped updates. Drop a row from a full snapshot | Exactly one accepted version per source identity. Quarantine discrepancies, hold affected decisions, surface missing rows and retain last good state. Integration owner demonstrates on site samples |
| V02 · Identity | Same local number in two facilities, two patients with the same name and birthday, a newly merged ID and two eyes for one patient | Zero cross-facility matches. Ambiguity blocks patient contact, preserves links and routes to the hospital identity owner. Distinct eye episodes survive the correction |
| V03 · Scoped authority | Switch a multi-site surgeon between facilities while a case read is in flight. Navigate Back after logout, expire a practice assignment, revoke a grant and reuse a pooled connection | Delayed responses and history restoration cannot display the former facility’s records. Every list, detail, command, cached receipt and export applies current access. A successor lacking hospital evidence uses the named source owner/deputy. A site administrator alone cannot attest clinical readiness. Security lead exercises the browser, API and DB roles |
| V04 · Readiness | Change operation side, lens requirement, funding dates or provider after verification. Withdraw a clinical attestation while a clerk has a page open | Old evidence is invalid for affected actions, tasks reopen, action is rejected against current facts. The correct clinician or funding liaison owns resolution |
| V05 · Offer race and fairness | Two clerks claim overlapping ranges under different IDs. Include two cases for the same patient. Race an offer response against expiry. Try a later patient ahead of a suitable higher-priority patient | One atomic winner and no orphan claims. One valid transition at expiry. Priority overrides are limited, explained and reviewable. Clinic and engineering leads verify |
| V06 · Lost reply | Issue a move, drop the reply after commit, advance the offer clock and restart the worker. Repeat with a request still in flight, a definitive refusal and a revoked manual handoff followed by a second booker | No second execution with new intent, no premature contact or release. Matching readback confirms the commit. Pending stays unknown. Definitive refusal reconciles both ends |
| V07 · Outside edit and split | A hospital user takes the destination after local selection, or only one end of a two-record change appears. Reorder or duplicate notifications | App surfaces conflict, retains protections, verifies both ends and suppresses stale messages. A legitimate third arrangement can close as superseded only with supervisor evidence of finality. Electronic mode requires the hospital’s concurrency rejection to be demonstrated |
| V08 · Patient choice | Decline, no response, unverified proxy, shared phone and withdrawal after submission followed by matching hospital readback. Include low-vision and preferred-language use | No loss of ordinary queue position. Correctly verified, comprehensible communication. Preserve the true booking outcome but suppress routine confirmation after withdrawal. An uncertain booking has a named callback owner. Patient and clinical representatives review the wording |
| V09 · Downtime and restore | Stop the coordinator or scheduler during a move, complete a manual hospital booking and a patient call and restore to a point before both effects | Affected windows are fenced, old commands stay suppressed and a clerk reconciles actual hospital changes before effects resume. Measure RPO and time to safe service |
| V10 · Outcome attribution | Move B forward, leave B’s former slot idle, then replay with C completing in it and later introduce a corrected register record and reversed payment | One count per actual procedure. Old-slot chain, A’s follow-up, missing links and revised finance all remain visible. Analytics cannot report an accepted move as an additional completed operation |
| V11 · Load and release | Run the stated mixed workload, interrupt an import, retry it, and introduce a new schema version while a prior-version move is unknown | Consistent roster publication, compatible old move, visible source age and measured worklist latency. Platform lead checks live-boundary behaviour |
| V12 · Privacy lifecycle | Export an authorised record, correct it, expire its approved retention, restore an earlier backup and exercise the compromise procedure | Scope enforced, correction/audit trail available, erasure suppression reapplied, no patient data in logs or alerts, and incident roles can execute their duties |
| V13 · Accessibility and handover | A keyboard-only clerk resolves an item. A second clerk picks up an unresolved move at shift change | State never relies on colour alone. The successor can identify authority, deadline, last verified evidence and the one safe next action |

## Risk and evidence register

| Decision-changing uncertainty | Evidence still required | Owner and consequence |
| --- | --- | --- |
| The hospital cannot distinguish a pending move from a definitive rejection | Observe a controlled move, dropped acknowledgement, native booking audit and both endpoint revisions. Demonstrate how a human proves non-application | Theatre lead and integration owner. If guarantees are insufficient, keep the affected mode disabled and retain readiness work |
| A current list exists but useful cancellations are rare or already filled manually | Time-stamped original lists, releases, staffing, register and funded reserve eligibility over a consecutive baseline period | Hospital operations lead. Revise the commercial thesis or select another site |
| A scheme approval does not survive a change of date or provider | Approved examples with permitted scope and a defined re-verification route | Funding lead. Prevent offers under a policy that cannot establish cover for the proposed change |
| Source data are too stale, unstable or incomplete to match people and operations | Representative data, identifier changes and a real reconciliation owner with cutoffs | Site data owner. Hold affected scopes and keep uncertain outcomes visible |
| Staff cannot maintain safe coverage or accessible patient contact | Rehearse shift handover, declined offers, low-vision use, language needs and callbacks at actual staffing levels | Clinical lead and coordinator. Adjust hours, patient communication and staffing before expansion |
| A legal role, lawful authority or permitted location is unresolved | Purpose-by-purpose data map, signed contracts, impact assessment, retention and transfer decisions | Responsible parties and information officers. Restrict processing to the scope they can authorise |
| Additional work produces no increase in completed surgery or net benefit | Prospective comparison, successor-slot follow-up and mature collections with incremental costs | Operations and finance leads. Use measured results to decide whether to buy or expand |

A review should leave a named person responsible for each open item, its evidence, its due date and the operating mode it affects. Site-specific evidence can change a design decision. Record the change and its consequences in the [decision register](decisions.md).
