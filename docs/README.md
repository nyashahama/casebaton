# CaseBaton documentation

Start with the [overview](overview.md) for the problem and the design in one minute. Each page below answers one question. [handbook.html](handbook.html) holds all of them, with the diagrams, as one page you can read offline. It is generated from these files with `make handbook`.

## Design

| Page | Question it answers |
| --- | --- |
| [Booking protocol](design/booking-protocol.md) | When can the coordinator tell a patient to come in, and what if the hospital reply is lost? |
| [Service and workstations](design/service.md) | What does each role see and do? |
| [List imports and funding](design/list-and-funding.md) | Which list is current after a rejected upload, and when is funding verified? |
| [System architecture](design/architecture.md) | What are the system's boundaries and containers? |
| [Records and invariants](design/records.md) | Which record follows the patient when the date changes? |
| [Interfaces and contracts](design/interfaces.md) | What does a site need to connect, and how do commands behave? |
| [Access and clinical safety](design/access-safety.md) | Who may see or change a case? |
| [Deployment and operations](design/operations.md) | How does the duty team deploy, monitor and recover? |
| [Evaluation and delivery](design/evaluation.md) | Did moving the patient actually add an operation? |
| [Reporting method](design/reporting-method.md) | How are the report's populations and measures defined? |
| [Architecture decisions](design/decisions.md) | Why these choices, and when should they be revisited? |
| [Verification and risks](design/verification.md) | What still needs to be demonstrated at a site? |
| [Source notes](design/sources.md) | Where does the evidence come from? |

## Building against the API

| Page | Covers |
| --- | --- |
| [Staff API](api/README.md) | Sign-in, idempotency, versions, errors, paging and the index of every route |
| [Lists and sources](api/lists-and-sources.md) | List uploads, sources, source issues and identity replacement |
| [Verified intake](api/intake.md) | Registering sessions, patients, cases and booking identities |
| [Work and evidence](api/work-and-evidence.md) | Queues, tasks and readiness and funding evidence |
| [Clinical list review](api/clinical-review.md) | Resolving a procedure or side mismatch on the list |
| [Openings and offers](api/openings-and-offers.md) | Released bookings, openings, reserve permission, candidates and offers |
| [Moves and contact](api/moves-and-contact.md) | Submitting, instructing, reconciling and contacting the patient |
| [Outcomes and reports](api/outcomes-and-reports.md) | Register, finance, slot dispositions, cohorts and reports |
| [Recovery and export](api/recovery-and-export.md) | Restore review and restricted case export |
| [Functional requirements](requirements.md) | What the backend must do and how each requirement is accepted |

## Running and changing it

| Page | Covers |
| --- | --- |
| [Developer workflow](../DEVELOPMENT.md) | Setup, the local rehearsal, the checks and tool versions |
| [Contributing](../CONTRIBUTING.md) | Review, conventions, adding a route and changing the schema |
| [Database guide](../db/README.md) | Where each rule lives in the schema and how the runtime role connects |
| [Facility setup](facility-setup.md) | Provisioning a hospital, sign-in and supervised operation |
| [Glossary](glossary.md) | Epoch, observation, claim, readback and the other terms used here |

Diagram sources are in [diagrams/](diagrams/). Edit the `.dot` file and run `make handbook` to regenerate the SVG.
