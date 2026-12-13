# CaseBaton documentation

[Run the application](../README.md#run-the-application), [try the staff API](api/README.md#try-it-locally) or [follow a booking change](overview.md). The [engineering reference](design/README.md) covers the workflow rules, architecture and operations. [handbook.html](handbook.html) holds all chapters, with all nine diagrams, as one page you can read offline. It is generated from these files with `make handbook`.

## Design v2.0

| Page | Question it answers |
| --- | --- |
| [Design index](design/README.md) | Status, open site inputs, 16-point engineering checklist traceability and reading guide |
| [01 · Context and scope](design/01-context.md) | What is the theatre recovery problem, system boundary, release sequence and regulatory scope? |
| [02 · Use cases and stories](design/02-use-cases.md) | What are the 24 end-to-end workflows (`UC1`–`UC24`) and failure stories across all roles? |
| [03 · Quality attributes](design/03-quality.md) | What are the load model, latency targets, availability, RPO/RTO and zero-double-booking bounds? |
| [04 · Feasibility, evaluation and economics](design/04-feasibility.md) | Why start with staff-mediated moves, how do we measure pilot impact (`session-report/v3`) and unit economics? |
| [05 · Architecture](design/05-architecture.md) | What are the containers, package DAG, 15 decision records (`ADR-1`–`ADR-15`) and pinned stack? |
| [06 · Data model](design/06-data.md) | What do all 80 PostgreSQL tables, 2 views, triggers, exclusion constraints and POPIA deletion rules enforce? |
| [07 · Domain rules and booking protocol](design/07-rules.md) | When can the coordinator tell a patient to come in, what happens on lost readback, and what are `T1`–`T16`? |
| [08 · Interfaces and contracts](design/08-interfaces.md) | How do `/v1` conventions, v1 CSV/manifest uploads, OIDC/SMTP/journal and future hospital adapters work? |
| [09 · Interaction and workstations](design/09-interaction.md) | What does each of the 9 role workspaces look like and how does the synthetic rehearsal run? |
| [10 · Security, privacy and clinical safety](design/10-security.md) | Who may see or change a case (11-role matrix), POPIA / GN 7198 / NHA compliance and threat mitigations? |
| [11 · Operations, failure and verification](design/11-operations.md) | How does the duty team deploy, monitor, restore across journal generations and run `V01`–`V13`? |
| [12 · Events, receipts and audit](design/12-events.md) | What are all 44 command receipt operations, outbox envelopes, audit records and journal markers? |
| [13 · Flows](design/13-flows.md) | How do today vs. CaseBaton flows, visual lifecycles and 11 sequence diagrams work end to end? |
| [14 · Domain specifications](design/14-domain.md) | Exact scalar formats, all 179 error codes, SQL predicates, transition guards and `session-report/v3` algebra |
| [15 · Background jobs and workers](design/15-jobs.md) | Exact specifications for the import, offer-expiry and outbox email workers and the journal protocol |
| [16 · Web service implementation](design/16-web.md) | Exact 10-step HTTP middleware stack, `core.RunCommand` and complete 77-route dispatch map |
| [17 · Frontend implementation](design/17-frontend.md) | `workspace/` (9-role SPA), `staffweb/` (upload & funding app) and `site/` build gates |
| [18 · Runtime, deployment and test harness](design/18-runtime.md) | CLI flags, environment variables, PostgreSQL privilege checks, `deploy/` topology and load-test spec |
| [OpenAPI 3.1 contract](design/openapi.yaml) | Machine-checked OpenAPI 3.1.0 contract covering all 77 `/v1` routes and 71 components |
| [Repository layout](design/repo-layout.md) | Directory tree, `TestPackageBoundaries` dependency DAG and `Makefile` targets |
| [Site setup and qualification](design/setup.md) | Hospital decisions, secret files, pinned toolchain and first-time single-host deployment checklist |
| [Source notes](design/sources.md) | Published records, South African legal sources, standards and verified references |

## Building against the API

| Page | Covers |
| --- | --- |
| [Staff API](api/README.md) | Sign-in, idempotency, versions, errors, paging and the index of every route |
| [Lists and sources](api/lists-and-sources.md) | List uploads, sources, source issues and identity replacement |
| [Verified intake](api/intake.md) | Registering sessions, patients, cases and booking identities |
| [Work and evidence](api/work-and-evidence.md) | Queues, tasks and readiness and funding evidence |
| [Clinical list review](api/clinical-review.md) | Resolving a procedure or side mismatch on the list |
| [Openings and offers](api/openings-and-offers.md) | Released bookings, openings, reserve permission, candidates, priority departures and offers |
| [Moves and contact](api/moves-and-contact.md) | Submitting, instructing, reconciling and contacting the patient |
| [Outcomes and reports](api/outcomes-and-reports.md) | Register, finance postings/queries, slot dispositions, cohorts and reports |
| [Recovery and export](api/recovery-and-export.md) | Restore review and restricted case export |
| [Site administration](api/site-administration.md) | Members, invitations, audit log, duty roster and handover notes |
| [Functional requirements](requirements.md) | What the backend must do (`FR-01`–`FR-18`) and how each requirement is accepted |

## Running and changing it

| Page | Covers |
| --- | --- |
| [Developer workflow](../DEVELOPMENT.md) | Setup, the local rehearsal, the checks and tool versions |
| [Contributing](../CONTRIBUTING.md) | Review, conventions, adding a route and changing the schema |
| [Database guide](../db/README.md) | Where each rule lives in the schema and how the runtime role connects |
| [Facility setup](facility-setup.md) | Provisioning a hospital, sign-in and supervised operation |
| [Glossary](glossary.md) | Epoch, observation, claim, readback and the other terms used here |

Diagram sources (9 Graphviz `.dot` diagrams) are in [diagrams/](diagrams/). Edit a `.dot` file and run `make handbook` to regenerate the SVG.
