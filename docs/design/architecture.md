# System architecture

The coordinator has two records open. CaseBaton shows that the patient accepted Monday. The hospital list shows where the patient is booked. A clerk can use both even at a hospital that offers no scheduling API.

## System context

![Patients, clinical teams, funders and outcome records supply different evidence to CaseBaton. The named booker changes the official list.](../diagrams/context.svg "The booker changes the official list. The dashed path becomes available only when the hospital has qualified an adapter. Arrows into CaseBaton identify who supplies each fact. Staff can record that evidence manually.")

The patient speaks to an authorised staff member through the hospital’s existing contact process. Staff use the coordination service and the hospital booking system. Practices, clinicians and funding staff provide scoped attestations from their source records. The operating register and finance ledger supply later evidence of performance and collections. Direct interfaces to those systems depend on the site’s capabilities.

| Authority | Owns | What the coordination service may claim |
| --- | --- | --- |
| Hospital scheduler and theatre lead | Official bookings, revisions, staffed capacity, changes to operating list | What was observed, when and by whom. The hospital’s acceptance must be verified |
| Clinical teams | Procedure, side, priority, fitness, consent to treatment and final safety checks | A scoped attestation with an attributable source. Only qualified authorised people can revise it |
| Scheme or facility finance authority | Cover and conditions for the proposed booking | The scope and currency of the approval that staff verified |
| Patient or authorised delegate | Willingness to join the reserve list and acceptance of an individual offer | The actual response, respondent, verification method and time |
| Coordination service | Work ownership, recorded evidence, offers, local claims, move intents and reconciliation history | A durable local decision and an audit trail of external effects |
| Operating register and financial ledger | Completed operations, receipts, reversals and variable costs | An attributed outcome or an explicit unresolved discrepancy |

## Containers and trust boundaries

![Container diagram showing the staff browser, web application, worker, database, independent effect journal, identity provider and hospital systems](../diagrams/containers.svg "Both Go processes share the workflow database. Before either can set a hospital change in motion, it must record the attempt in a journal that survives a database restore.")

Ship one application release with two Go process types. The web process uses `net/http` to serve the staff app, manage the OIDC session and handle the existing `/v1` API. The worker handles imports, deadlines, reconciliation and reports. Both use the same Go domain packages and PostgreSQL. The owning package uses `database/sql` with the pgx driver. It binds the facility to a transaction and runs all command writes through that same `sql.Tx`. The independent write-once journal records possible external actions and survives a restore of PostgreSQL. [Go transactions](https://go.dev/doc/database/execute-transactions) · [pgx driver](https://pkg.go.dev/github.com/jackc/pgx/v5/stdlib)

| Boundary inside the application | Go package | Owns writes to | Interface to the rest of the system |
| --- | --- | --- | --- |
| Access and site policy | `admin` | Memberships, scoped grants, delegated duties and versioned site policy | Resolve staff identity, active facility, care scope and permitted action. Check again on every command |
| Hospital observations | `sources` | Source namespaces, identity links, imports, sessions and booking projections | Admit a verified revision, mark feeds stale, expose the last comparable observation. Other modules request reconciliation rather than editing the projection |
| Cases and readiness | `cases` | Episodes, assignment, evidence, readiness tasks and patient follow-up | Evaluate requirements for one proposed booking context. Return missing, conflicting or expired facts with owners |
| Offers and moves | `offers` | Openings, reserve consent, offers, interval and person claims, moves and external attempts | Handle eligibility, response, execution and reconciliation in a transaction with the required guard checks |
| Outcomes | `outcomes` | Register links, dispositions, replacement chains, ledger facts and reporting cohorts | Link actual completions and receipts. Compute site-level measures from versioned observations |
| Audit and delivery | `core`, `outbox` | Access audit, command receipts, inbox, outbox and delivery attempts | Persist changes atomically, dispatch after commit, record delivery/reconciliation and provide restricted review |

The Go packages sit under `internal/staff/`, and `core` holds the actor, grant, audit and command code they all share. Imports run one way, toward `core`: `outcomes` may use `offers` and `sources`, `offers` may use `cases`, and `TestPackageBoundaries` fails on any other direction. A module owns its tables and exposes operations to other modules. One database lets the offers module check effective readiness, acquire claims and record a receipt together. Read views may join across modules after the same access policy is applied. Source adapters convert transport details to a small set of observations and commands. They cannot change clinical rules, eligibility, move states or accounting logic. [Modular application reference](https://spring.io/projects/spring-modulith)

## Staff browser

React and TypeScript render the worklist and case views. TanStack Router matches routes such as `/staff/f/{facility}/cases/{id}` when a clerk opens a link or refreshes it. Use opaque identifiers and keep names and clinical details out of URLs. Vite builds a static HTML shell and versioned assets. Go serves the shell on staff page routes and the assets from their own paths. The browser reads current case data from the same-origin API. API and login paths keep their own status codes and content types. [TanStack Router path parameters](https://tanstack.com/router/latest/docs/guide/path-params) · [Vite static deployment](https://vite.dev/guide/static-deploy.html)

Use the router for navigation. Fetch protected records for the active session, facility and view. Keep them in memory only while needed. Disable speculative loading of patient data. On logout or a facility change, clear the screen, discard scoped data, cancel outstanding reads and ignore late responses from the old context. On browser history restoration, revalidate the session and facility before displaying case data. Sensitive API responses use `Cache-Control: no-store`. A clerk explicitly submits each command with the server-issued resource version and the command’s idempotency key. After a lost reply, read the receipt and current move before offering another action. [Staff API contract](interfaces.md)

## A command from click to real-world effect

1. The browser submits an authenticated, versioned command to the web process. The server binds the session to the selected facility and checks the staff member’s current assignment.
2. Inside a database transaction, the owning module locks the case, opening and affected move/offer, checks current evidence and pinned source observations, including upstream revisions where available, and acquires the required claims. The domain change, receipt, change audit and any outbox entry commit together.
3. The response gives a durable command or move reference. A repeated command with the same identity returns the recorded receipt after checking access.
4. The first release issues a single actionable handoff to the named hospital booker. A qualified adapter can later deliver it. Before an instruction is shown or a booking write leaves, an independent write-once marker must be durably acknowledged. Duplicate or ambiguous issuance returns a verify-only result.
5. The outcome returns through the observation boundary. The move module checks evidence for both bookings, records the disposition and schedules follow-up work. An outbound appointment confirmation becomes eligible only after that commit and a fresh check for later clinical or patient holds, current booking revision and verified recipient.

The internal database commit covers local state. The hospital and scheme have separate transaction boundaries. A second connection used by a staff member outside the app can still alter a booking. The [booking protocol](booking-protocol.md) specifies what happens when those worlds disagree.

## Operational placement

Use a regionally hosted, encrypted object store with conditional creation and a separately controlled retention policy for the effect journal. The application can create opaque markers and read their disposition. Storage policy protects each marker against deletion and overwrite during its required life. Keep the recovery-generation authority outside database rollback. Failure to establish a fresh marker freezes the relevant external effect. Use a single regional deployment for the pilot, with encrypted regional database backups, a separate backup security boundary and outbound access restricted to approved services. A South African location is the preferred deployment assumption for this market. Site agreements and legal transfer assessments govern actual locations, including support and telemetry. Staff connect through a TLS endpoint. The web and worker reach the database privately. Each facility adapter has a separate credential and facility binding.

Staff authenticate through an approved OIDC identity provider with MFA. A managed staff identity realm can cover affiliated practices without a hospital identity provider after the hospital sponsors each user. Store server-side sessions and scoped permissions. Keep the minimum local identifiers and contact fields in a restricted schema in the same database, with field-level encryption and keys outside the database. Use a site-approved source lookup when feasible. Keep clinical records and contact data off the browser’s persistent storage. Browser refreshes fetch the current version. A read page displays the time of its source observation.

Prefer a database-backed outbox and a bounded work queue for initial volume. Keep communication content out of infrastructure logs. The worker takes short leases on jobs and observes per-site backpressure. A worker lease confers no authority to repeat an ambiguous booking action. A new worker first reads the durable attempt. [Transactional outbox example](https://github.com/debezium/debezium-examples/tree/c0588b594e9b/outbox)

## Growth path

A second facility receives a separate namespace, roster, policies, access rules and validation run. One clinician working at two sites selects a facility explicitly. Cross-site patient moves require new identity, funding, privacy and booking agreements and a new design review. A new specialty can supply different evidence requirements and duration inputs under a versioned policy after its clinical team approves them. The core protocol remains independent of cataract-specific fields such as eye and lens.

For another country, qualify local clinical and payer terminology, lawful data flows, language and accessibility, hosting region and the authority for a booking change. Keep these choices in a region and site profile. Run independent regional data planes where the contracts or transfer assessment require them. Aggregate across regions only under an approved disclosure policy.

Scale web processes and partition background work by site when measurements show queue delay. If outcomes queries compete with booking commands, run aggregate reporting from a separately authorised replica or derived dataset with a visible freshness watermark. The primary remains authoritative for command decisions. The [operations chapter](operations.md) gives the workload assumptions and test targets.
