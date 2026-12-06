# Deployment and operations

A hospital can keep running its theatre list during a coordination-service outage. Safe recovery depends on knowing which proposed changes might already have reached the hospital.

## Deployment and release

Deploy the staff web process and worker from the same immutable release. Put PostgreSQL and the approved identity and secret services behind restricted network boundaries. Use separate development, test and live identities, credentials and databases. Synthetic cases supply non-live environments. Terminate TLS at the approved ingress, require encrypted service connections, encrypted backups and role-controlled key access. Keep secrets out of source, traces and error bodies.

Use Node.js during the frontend build. Bundle Vite's output in the Go web binary with `embed.FS`. Serve the HTML shell and API on the same origin. Revalidate the shell on each load and allow long-lived caching only for fingerprinted public assets. During a rolling release, keep the previous version’s assets available to open tabs through the compatibility window. If a client must reload after a submitted command, recover its status from the server before enabling another submission. [Go embedded files](https://pkg.go.dev/embed)

Record application version, schema version, active site-policy versions and connector versions per release. Expand the schema first, roll out readers that accept both record versions, then writers, backfill idempotently and remove the old representation only after checking all consumers. Use versioned event envelopes and retain compatibility with outstanding offers and moves created before a release. Pause new submissions for a risky migration. Drain outbound work while preserving uncertain operations. Roll back to a compatible release or leave the affected site in readiness-only mode. Reverting the app cannot undo changes already accepted by the hospital.

Each facility has independent switches for imports, new offers, booking submission, patient communication and outcome export. Turning off booking submission prevents new handoffs and dispatches. An instruction already issued can still be acted on in the hospital. Contact outstanding executors, retain their claims and reconcile their actions. Keep readback, work assignment and the unresolved-move queue available whenever the integrity of those data permits.

## Pilot engineering targets

These are design and acceptance targets, not measured operating performance. The facility agrees service hours and source-specific cutoffs before activation.

| Scenario | Proposed target or rule | How to evaluate |
| --- | --- | --- |
| Staff worklist during a staffed session | 95th percentile within 2 seconds for both the normal filtered list and interactive local commands, excluding external I/O | Use representative records, 30 concurrent staff sessions, mixed roles and an active import. Measure a cold first view and repeat navigation on the pilot device and network. Record browser, API and database timings separately |
| Feed becomes stale | Show observation time on every case. Stop the affected booking action as soon as its freshness limit is exceeded | Advance the test clock across each site threshold. Verify the gate in the command path even if the dashboard has not refreshed |
| Lost hospital acknowledgement | Persist an accountable reconciliation item immediately on detected ambiguity. Submitted attempts without a response enter the duty queue by the next sweep, target under 60 seconds | Inject failure before dispatch, after remote commit and during readback. Measure time to visible ownership. Outstanding cases are handed over at shift end |
| Service availability | Proposed 99.5% during agreed staffed hours per month. Downtime, stale-source minutes and frozen-booking minutes are reported separately | Exercise the staff workflow from a synthetic monitor. Validate a manual downtime path with the facility |
| Recover the coordination service | Proposed RPO ≤15 minutes and RTO ≤4 hours, subject to restore rehearsal. A shorter recovery objective may be necessary for a particular site | Restore to an isolated environment, reconcile the gap and verify scopes before re-enabling writes. Report actual data loss and time to safe service separately |

## Sizing assumptions and pressure points

An illustrative busy site with five rooms, two sessions per room per operating day, six cases per session and 250 operating days produces **15,000 planned cases per year**. At 100 equally busy sites this becomes **1.5 million cases**. At 20 stored events per case, the planning volume is 30 million events per year before access logs. A burst of 100 daily lists of 60 rows over five minutes averages 20 rows per second during the burst. These numbers are design inputs for testing. They are independent of the Discovery facility count and any sales forecast.

Index on facility first for the worklist, due-task queue and source identifiers. Index active guards separately from historical records. Use bounded batches, cursor pagination and per-facility worker quotas. Prioritise interactive commands and reconciliation above bulk reports. Measure storage, index growth, locks, peak import delay and backup duration using the pilot workload before introducing partitioning or separate infrastructure. A monthly report is allowed to lag if its coverage timestamp is visible.

## What the duty team sees

| Signal | Immediate owner and response |
| --- | --- |
| Source age, cursor gaps, unexpected row counts or rapid changes in cancellations | Site integration owner isolates the feed, preserves the last good snapshot, verifies the issuer and restores from a trusted full scope |
| Count and oldest age of unknown/conflict moves, current duty owner and time to session cutoff | Theatre lead prioritises by time remaining, verifies both ends in the hospital, assigns a successor at shift change and arranges patient contact |
| Active claims beyond offer expiry, rejected overlapping claims, retries and outbox age | Service operator distinguishes an expired open offer from a protected unresolved move. Investigate contention or worker failure without bulk-releasing guards |
| Missing register links, clinical priority bypasses, repeat offers, unresolved displaced cases and patient-contact failures | Clinical/operations lead reviews named records within their scope. An overdue case is assigned for follow-up |
| Database health, backup age, restore results, command latency, denied access anomalies and export volume | Platform operator follows service or privacy incident procedure. Logs and alerts carry opaque correlation references, with restricted drill-down |

## Downtime and disaster recovery

1. **Freeze external effects.** Advance the site recovery generation in the independently controlled journal service, disable dispatch and new offers for affected scopes, invalidate pre-recovery browser action tokens and suppress queued effects. An outstanding human instruction requires direct duty-team follow-up. When the service or hospital is unavailable, the facility uses its official booking/downtime procedure. During a source outage, label the last good server projection and any already-open page with their age. Offline editing and new booking authority are unavailable.
2. **Restore into isolation.** Restore the database from encrypted backups and transaction logs. Validate recovery time, tenant policies, identity grants, active legal holds, erasure suppressions, policy versions and credential rotation. Treat external systems as having continued independently. [PostgreSQL point-in-time recovery](https://www.postgresql.org/docs/current/continuous-archiving.html)
3. **Establish the uncertainty window.** Enumerate the independent write-once markers since the last verified common point, including markers for earlier unresolved operations. Compare them against hospital records and manual contact logs. A marker may exist even if no instruction reached the clerk. A restored outbox row alone confers no right to dispatch. Include possible operations missing entirely from the restored database. Quarantine all affected facilities, cases and time windows if the exact set is unknown.
4. **Reconcile before replay.** Refresh authoritative snapshots and register evidence. Reconstruct orphan intents under supervisor review. Investigate each possible dispatch, delivered message and booking change with both endpoints. Suppress duplicate notifications. Lost proof keeps the affected move unresolved. Retain the rest of the facility in a mode its evidence supports.
5. **Resume deliberately.** The operator verifies data health and the theatre lead verifies the live list and patient communication queue. Enable read-only work, then coordination and booking site by site. Record residual discrepancies, owners, measured RTO/RPO and incident follow-up.

Run a restore and reconciliation drill before live moves and periodically on the site-agreed schedule. Include a staff-mediated booking and a patient call made during the data-loss window, both absent from the restored database. Demonstrate that replay of the original browser command cannot recreate either effect. A database that starts successfully is only the first recovery checkpoint.

## Operational ownership

The hospital theatre lead owns the actual list, shift coverage, manual exceptions and patient communication. The practice and clinicians own their evidence and changes. The platform operator owns software, backups, incidents and connector isolation. The site information officer owns privacy governance and rights requests with the relevant responsible parties. The finance lead validates ledger definitions. Before a rollout the named people, deputies, contact routes, hours and escalation deadlines must be recorded in the site profile.

## What a pilot site must supply

The first [list and funding rehearsal](list-and-funding.md) uses fictional settings. The following choices belong to the participating facility. Record the named owner, value, evidence and review date in its site profile. A decision applies to the activities that depend on it.

| Decision | Who supplies it | How the team checks it |
| --- | --- | --- |
| List source, session coverage and booking identity | Hospital list owner and integration lead | Trace two revisions of the same session, one replacement booking ID and one missing row on an authorised sample. Verify ordering, extraction times, cutoffs and who resolves ambiguity. Use the approved manual observation route if the source can only support that mode. |
| Funding policy and staff grants | Facility funding lead, practice sponsor and site identity administrator | Identify which issuer can confirm cover, how long its evidence is current and who may record it. Configure the approved OIDC issuer, MFA and facility/case assignments. Rehearse a clerk viewing the status, a liaison recording evidence and a revoked liaison losing access. |
| Hosting and retention for live readiness data | Platform operator and site information officer | Record the approved provider and region, support access and key owners for the database and backups. Assign retention and disposal per data class, including uploaded files and audit. Restore a backup in isolation and apply the approved holds and erasure records. |
| Journal and recovery before issuing booking instructions or patient contact | Platform operator and theatre lead, with the information officer | Approve separate journal storage, access, retention and key ownership. Demonstrate that its markers and recovery generation survive database rollback. Rehearse a missing booking handoff and a patient call, fence old instructions, and measure data loss and time to safe service before enabling these actions. [Restore exercise](verification.md#acceptance-matrix-for-implementation-and-site-sign-off) |
