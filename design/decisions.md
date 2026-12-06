# Architecture decisions

These decisions form the proposed baseline. A facility can review the stated assumptions without having to infer the alternatives from a diagram. Record a superseding decision when field evidence changes the choice.

## ADR 1 · The hospital owns the official booking

**Decision.** Maintain a versioned local observation of the hospital list. Own tasks, offers, intents and evidence of reconciliation locally. Compare this with replacing the scheduler or building a read-only dashboard. Replacing it would require control of every external booking path. A dashboard could show risks without giving staff durable ownership of a change.

**Cost and revisit condition.** Staff must confirm the hospital result and reconcile disagreements. Consider a different authority only if a facility contracts for the product to be its official scheduler and grants control over every competing write path. A safe adapter can improve execution without transferring authority.

## ADR 2 · Start with staff-mediated execution

**Why start with a booker?** Moving one patient changes two places on the hospital list. An interface that updates only one appointment can leave the patient booked twice or without a place.

**Decision.** An authorised booker uses the hospital’s approved procedure and verifies the result at both ends. A site that can only read the list can use CaseBaton to coordinate readiness.

**Cost and revisit condition.** Measure clerk time and transcription errors during the pilot. Switch to electronic execution at a facility when its adapter protects capacity, detects stale bookings, returns the decision for each operation key and passes the [dropped-reply and competing-edit checks](booking-protocol.md#what-a-site-must-demonstrate-before-electronic-writes). Verify that it improves the work at that site.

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

## Staff application stack

**ADR 10.** Use Go for the API and worker. The team expects to ship and support Go more comfortably and has no established frontend preference. Django offered ready-made forms and transaction helpers. With Go, the team owns the HTTP session and CSRF integration, versioned SQL migrations and command transaction boundaries. PostgreSQL still enforces overlapping claims.

**Frontend recommendation.** Use React, TypeScript, TanStack Router and Vite. A clerk must be able to reopen a link to a case booked that morning. The router resolves the case identifier at runtime and Go serves its authorised data. This gives the existing two-process release a browser UI without a production JavaScript server. TanStack Router supplies navigation. TanStack Start adds server rendering and server functions, which the pilot does not require. A separate query cache would need a demonstrated use and an explicit lifetime for patient data. [Router data loading](https://tanstack.com/router/latest/docs/guide/data-loading) · [TanStack Start](https://tanstack.com/start/latest/docs/framework/react/overview)

**Alternative and revisit condition.** Next.js App Router with a rendering server can also serve new case URLs. Its static export supports a fixed client shell. Native dynamic routes in that export require parameters known at build time. A rendering server adds a service to operate. The client-rendered choice makes the first useful screen depend on JavaScript and a Go API response. Measure that first load on hospital hardware and the actual network. Revisit Next.js if the team adopts a supported Next.js platform or measurements show server rendering would materially improve that screen. Either frontend calls the same Go API. The hospital owns the official booking. [Next.js static export](https://nextjs.org/docs/app/guides/static-exports) · [Next.js deployment options](https://nextjs.org/docs/app/getting-started/deploying)

The C4 views in the architecture chapter show structure. The runtime traces and verification cases explain how these choices behave under pressure. [C4 diagrams](https://c4model.com/diagrams) · [ADR examples](https://github.com/architecture-decision-record/architecture-decision-record) · [SEI architecture trade-off method](https://www.sei.cmu.edu/library/atam-method-for-architecture-evaluation/)
