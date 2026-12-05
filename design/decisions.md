# Architecture decisions

These decisions form the proposed baseline. A facility can review the stated assumptions without having to infer the alternatives from a diagram. Record a superseding decision when field evidence changes the choice.

## ADR 1 · The hospital owns the official booking

**Decision.** Maintain a versioned local observation of the hospital list. Own tasks, offers, intents and evidence of reconciliation locally. Compare this with replacing the scheduler or building a read-only dashboard. Replacing it would require control of every external booking path. A dashboard could show risks without giving staff durable ownership of a change.

**Cost and revisit condition.** Staff must confirm the hospital result and reconcile disagreements. Consider a different authority only if a facility contracts for the product to be its official scheduler and grants control over every competing write path. A safe adapter can improve execution without transferring authority.

## ADR 2 · Start with staff-mediated execution

**Decision.** An authorised booker uses the hospital’s normal transaction and verifies both ends. A read-only site can use the readiness workflow. Electronic execution requires version checks, capacity protection and durable operation lookup proven at that facility. A one-sided appointment update would be cheaper to integrate and would leave a split move possible.

**Cost and revisit condition.** Manual steps consume clerk time and can introduce transcription errors. Measure that burden. Replace execution at a facility only after its adapter passes the partial-failure scenarios and improves observed work.

## ADR 3 · Keep the transactional core together

**Decision.** One modular web application, one worker process type and PostgreSQL support atomic local claims, state, audit and delivery intent. A spreadsheet is a credible baseline for assigning calls. Distributed services would introduce several commit boundaries before there is evidence of independent scaling needs.

**Cost and revisit condition.** Modules share a release cadence and database resources. Enforce ownership through module APIs, access tests and an operational workload benchmark. Split reporting or a connector only when measurements show contention, release isolation or a distinct security boundary makes it worthwhile.

## ADR 4 · One offer at a time with protected uncertain moves

**Decision.** For an individual case and interval, make one offer at a time. Persist resource and patient claims in PostgreSQL. Transfer claims atomically on acceptance. Expire unanswered offers under a server-clock transition. Once execution may have occurred, retain claims until authoritative reconciliation. Mass notifications and expiring locks alone would create races outside staff control.

**Cost and revisit condition.** A slow response or uncertain move can temporarily hold useful time. Measure lost opportunities and reconciliation age. Improve response windows or staffing before changing the invariant. Parallel offers would require a separate patient fairness, wording and capacity design.

## ADR 5 · Facility is the tenant and identity boundary

**Decision.** Each facility issues local patient, source and grant namespaces. Cross-site staff select an explicit facility. Store only the evidence and identity needed for coordination. A group-wide patient identity or shared clinical inbox would make cross-site pooling easier but raises unresolved authority, matching and disclosure questions.

**Cost and revisit condition.** Cross-site transfers and patient-centred longitudinal reporting need a separately governed design. Revisit when a group establishes a lawful identity linkage, named operating authority and an evidence-backed need. Group aggregates need their own access and disclosure controls.

## ADR 6 · Record evidence, keep clinical judgement human

**Decision.** Derive an operational readiness summary from typed, scoped, current attestations. The responsible clinicians decide fitness, priority and required equipment. The scheme or financial authority confirms funding. A prediction-only ranking could score incomplete records confidently without anyone owning the missing decision.

**Cost and revisit condition.** People must provide and renew evidence. Measure capture burden and false alerts. Where a site offers a reliable structured source, ingest that evidence with its provenance. New diagnostic or prioritisation claims require a separate clinical and regulatory assessment.

## ADR 7 · Keep operation, booking, patient benefit and revenue separate

**Decision.** Preserve immutable episode-and-slot lineage, reconcile the operative register and follow the patient’s former slot. Report earlier service, additional operations and net facility contribution separately. Counting accepted offers would produce a fast metric that can rise even if total completed operations stays flat.

**Cost and revisit condition.** Results arrive later, and poorly linked register or finance data create missing outcomes. Reporting may mature in stages. Maintain explicit coverage and cohort definitions whenever metrics or reporting systems change.

## ADR 8 · Use a transactional outbox and scoped local receipts

**Decision.** Record the change, audit and outbound intent together. Use stable operation identities, an inbox for deduplication, version-aware commands and a readback-first rule for uncertain writes. A synchronous request alone cannot distinguish a lost request from a lost reply. A message broker still would not decide what the hospital committed.

**Cost and revisit condition.** Workers and operators must handle stale jobs, backpressure and reconciliation. Adopt another delivery mechanism only when measured volume or an upstream requirement justifies it. Preserve operation identity and hospital-outcome semantics when transport changes.

## ADR 9 · Fence possible external actions across database restore

**Decision.** An outbox in the primary database can roll back during disaster recovery. Before an actionable manual handoff, an adapter write or a patient contact, persist a small write-once marker under a stable key in an independent regional journal. Record a possible action and require readback when issuance or delivery is uncertain. Maintain a separately controlled facility recovery generation so restored browser sessions cannot replay old permissions.

**Cost and revisit condition.** The extra acknowledgement can delay a handoff and can create an orphan marker before any action occurs. This conservative failure mode is recoverable through reconciliation. A verified equivalent hospital audit and durable contact register might later replace some markers if an actual restore drill demonstrates equal coverage and permits safe recovery of operations missing from the restored application database.

The C4 views in the architecture chapter show structure. The runtime traces and verification cases explain how these choices behave under pressure. [C4 diagrams](https://c4model.com/diagrams) · [ADR examples](https://github.com/architecture-decision-record/architecture-decision-record) · [SEI architecture trade-off method](https://www.sei.cmu.edu/library/atam-method-for-architecture-evaluation/)
