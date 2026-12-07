# 04 Feasibility, evaluation and delivery

## Options

Costs are relative for a small engineering team operating hospital pilots: L(ow), M(edium),
H(igh).

| Option | Build | Run | Support | Change | Replace | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| A. Spreadsheets, phone calls & hospital diary (status quo) | L | L | H (manual) | L | L | Baseline comparator in prospective evaluation; breaks down on stale funding, double-offers and lost replies |
| B. Replace the hospital's official theatre scheduler | H | H | H | H | H | Reject: requires owning every competing emergency, ward and external booking write path before delivering any value |
| C. Read-only BI / cancellation dashboard | L | L | L | M | L | Reject: surfaces blockers without accountable task ownership, single-winner claims or safe booking reconciliation |
| D. Generic FHIR R4 Appointment-update integration | M | M | M | H | M | Reject as sole execution path: single-Appointment versioned updates do not guarantee atomic two-slot moves, capacity protection or dropped-reply finality |
| E. **Single-facility coordination layer with staff-mediated moves & dual-end readback (CaseBaton)** | M | L | M | L | L | **Chosen**: delivers immediate readiness value in shadow mode (`R0`) and safe manual moves (`R1`) without waiting for hospital write APIs; qualifies an electronic adapter later |

Buy-versus-build inside option E:

| Capability | Choice | Instead of |
| --- | --- | --- |
| Database, locks, claims & outbox | PostgreSQL 18 + `btree_gist` + forced RLS | External lock server (Redis/ZooKeeper) + message broker (Kafka/RabbitMQ) |
| Staff authentication & MFA | Hospital OIDC IdP via `coreos/go-oidc/v3` + `golang.org/x/oauth2` | Local password database or third-party SaaS auth broker holding hospital staff identities |
| HTTP router & CSRF/cross-origin guard | Go 1.26 stdlib `net/http` `ServeMux` + `http.NewCrossOriginProtection()` | Heavy web frameworks with large CVE surface |
| TLS termination & compression | Caddy 2 (`deploy/Caddyfile`) | Hand-managed nginx + certbot cron |
| Role workspaces & SPA routing | React 19 + TypeScript + Vite embedded in Go binary (`embed.FS`); zero-dep History router in `workspace/`, TanStack Router in `/staff` | Production Node/Next.js SSR server (adds a runtime service to secure and patch) |
| Marketing site | Preact MPA prerendered at build time (`site/`) | Runtime CMS or SPA marketing bundle |
| Independent effect journal | Write-once filesystem markers (`os.Root` + `O_CREAT\|O_EXCL` + `fsync`) behind `BookingEffectJournal` interface; regionally hosted object-lock store for multi-host production | Relying solely on primary PostgreSQL outbox (rolls back on PITR restore) |

## Unit economics

The patient outcome is an appropriate operation completed sooner with reliable
communication. The hospital operating outcome is additional completed operations per
comparable staffed session. Commercial viability requires verified incremental facility
contribution exceeding total coordination and service cost.

| Component | Definition | Boundary / caveat |
| --- | --- | --- |
| Incremental facility revenue | Reconciled facility collections less full/partial reversals across comparable periods | Surgeon's separate professional fee never belongs in hospital income |
| Incremental direct costs | Additional consumables, special IOL/lens, incremental staffing/overtime | Priced from the hospital's actual ledger after normal remittance/settlement lag (`reportingSettlementLagDays`, e.g., 30 days) |
| Coordination & service cost | Staff coordination minutes + CaseBaton hosting/licence fee | Earlier illustrative figures (R20,000/month licence, R4,000/case contribution) are **illustrations only**; buying decisions use the site's reconciled margins |

A hospital can improve patient waiting time without increasing total completed volume (for
example, moving B earlier while B's vacated Wednesday slot stays empty). Reporting keeps
both outcomes separate so commercial claims stay honest.

## Site qualification spikes (Slice 0)

Before moving any participating hospital from synthetic rehearsal to live moves, five
site-specific assumptions must be tested on real authorised material (time-boxed in Slice 0–2):

| # | Assumption | Exact test | Proceed | Change direction | Stop / rethink |
| --- | --- | --- | --- | --- | --- |
| S1 | Hospital can prove both endpoints & definitive rejection on a move | Execute controlled test move, simulated dropped acknowledgement, native audit check and dual-end readback | Named booker or adapter uniquely proves `confirmed` vs `not_applied` at both ends | Tighten controlled single-booker procedure or require list-owner sign-off | Keep `booking_enabled = false`; run facility in `R0` readiness-only mode |
| S2 | Meaningful recoverable cancellations exist and are not already filled | 8-week retrospective audit of booking revisions, staffed rosters, register & funded reserves | Sufficient verified usable openings with lead time > cutoff to justify coordination effort | Focus first on funding/lens readiness blockers that prevent late cancellations | Select another facility or specialty |
| S3 | Medical scheme approvals can be verified for a changed date or provider in time | Sample real approvals from dominant schemes (e.g., Discovery, GEMS) across date/surgeon changes | Clear issuer scope & freshness window verified well inside offer cutoff | Restrict offers to pre-verified date windows or same-surgeon moves | Disable offers for schemes whose approval turnaround exceeds notice window |
| S4 | Hospital list exports have stable identifiers and freshness within threshold | Trace 2 revisions of one session, 1 replacement booking ID, and 1 missing row on an authorised sample | Stable epoch IDs, monotonic revisions, extraction timestamps within `list_max_age` | Use approved manual verified-intake route (`UC2`) instead of bulk CSV | Hold affected sessions until hospital IT fixes export integrity |
| S5 | Independent journal & restore drill fence pre-restore effects inside RTO | Run V09 restore drill with 1 booking handoff + 1 patient call inside the data-loss window | Both orphan markers detected, old commands blocked, restored to safe service ≤ 4 h | Fix storage isolation, backup cadence or runbook and re-drill | Do not enable `booking_enabled` or `contact_enabled` until drill passes |

## Evaluation and baseline method

### Count cases without counting moves twice

**Worked example.** Patient A's Monday case drops off. Patient B moves forward from
Wednesday and completes on Monday. Wednesday stays empty. Patient B benefited from an
earlier date, **but the register shows one completed operation across two staffed sessions**—the
same volume had B stayed on Wednesday. Only if waiting Patient C (or a chain terminating
with an unbooked waiting patient) subsequently completes on Wednesday does total completed
volume rise.

| Measure | Definition and source | Interpretation |
| --- | --- | --- |
| Completed operations per staffed session | Distinct reconciled `operative_register_revision` completions in the frozen session cohort ÷ eligible staffed sessions (including zero-completion sessions) | Compare within facility, specialty, surgeon, session length, case mix and comparable calendar periods; also report per staffed hour |
| Patient waiting & date advancement | Days from waiting-list entry to verified operation; verified date advance (destination earlier than former booked interval in an eligible session) | Follow all cohort cases to `analysis_cutoff_at`; report censored waits and missing dates separately |
| Vacated-slot chains | Follow confirmed moves with a booked origin in the session cohort through `slot_disposition` (`staffed_opening` → successor's former slot) until `completed`, `idle`, `closed` or `censored` | Count the latest supported tail once when two included moves belong to the same chain; never claim an accepted move equals an extra operation |
| Displaced-case follow-up & delay | Distinct cases whose former staffed slot links to a `capacity_release` in the cohort; total elapsed delay days to verified operation anywhere in register | Censored cases stay in the displaced population and outside the delay average |
| Staff burden, safety & fair access | Coordinator minutes, extra calls, overtime, overruns, holds, failed contacts, declines, priority departures | All clinically eligible patients form the access denominator; a decline never penalises ordinary queue order |
| Incremental facility contribution | Reconciled collections less reversals and posted variable/coordination costs after `reportingSettlementLagDays` | Evaluated on frozen case cohort; no estimates without verified ledger records |
| Data quality & coverage | Matched register outcomes ÷ expected cases; sessions with staffed-time evidence; unresolved chains; unmatched/reversed ledger lines | Displayed alongside every report; cells below `reportingMinimumCellSize` return `suppressed: true` |

### Baseline & prospective comparison

1. **Freeze definitions before analysis:** approve `reporting_cohort` (sessions, cases,
   `inclusion_window`, `analysis_cutoff_at`, `definition_ref`) before outcomes occur
   (`defined_at < analysis_cutoff_at`).
2. **Retrospective baseline:** reconstruct consecutive eligible lists (8-week planning
   example) from booking revisions, staffed rosters, register and ledger; audit a sample
   against hospital originals.
3. **Prospective comparison:** compare the same protocol with existing coordinator tools
   versus CaseBaton, phasing comparable surgeon/session groups where feasible and retaining
   contemporaneous controls. Follow vacated slots across a full booking cycle (6-week
   proposed pilot minimum) and match finance only after the site's settlement/reversal lag.
   Public evaluations (Scottish Health Technologies Group; Kent reserve-list study) show
   effects vary by specialty and preassessment bottlenecks ([sources.md](sources.md#evaluation-and-safety)).
4. **Immutable report revisions:** `POST /reports/sessions` computes `session-report/v3` as
   of `sourceAsOf`; late register or ledger corrections produce a new revision (`revision + 1`)
   leaving prior runs untouched.

## First usable increment and delivery slices

The first engineering increment (built and verified in this repository) covers the complete
list-upload → funding-check → stale-save → lost-reply receipt recovery loop (`UC3`, `UC6`)
and extends through the full single-facility backend and 9-role workspace (`UC1`–`UC24`).

| Slice | Smallest complete outcome | Exit evidence and fallback |
| --- | --- | --- |
| **0. Site qualification** | Hospital authority, funded queue, named roles, source identifiers, release lead time & completion source verified | Signed-off sample mapping, baseline definitions, POPIA/GN 7198 agreements, Spikes S1–S4. Fallback: readiness-only proposition if cancellations are rare |
| **1. Synthetic rehearsal** | Staff walk through Rev 7→8→9, stale funding save, lost reply, decline, duplicate identities, conflicting readback (`make test-staff-browser`, `09-interaction.md`) | Representative staff & low-vision/multilingual patient wording checks pass without live patient data |
| **2. Read-only shadow (`R0`)** | Real authorised lists imported (`imports_enabled = true`); readiness, clinical review & register outcomes tracked beside hospital practice | Identifiers, freshness, blockers & register coverage reconciled under supervision; zero live booking changes |
| **3. Supervised manual operation (`R1`)** | One clinical team runs full staff-mediated offers, moves, readback & patient contact (`set_site_controls.sql`) after passing V09 restore drill | Verified dual-end readbacks, patient contact, displaced follow-up & staff-burden review; immediate pause switch on any unsafe discrepancy |
| **4. Controlled site rollout** | Additional comparable lists added with explicit contemporaneous comparison group | Reconciled net throughput, patient waiting benefit, safety guardrails & mature economics |
| **5. Electronic adapter or further sites** | Qualified hospital adapter (`adapter_mediated`) or second isolated facility | Independent conflict, lost-reply & restore drills in site sandbox; staff-mediated path retained |

## Decision to expand

Agree safety and commercial thresholds before Slice 4. Any unsafe move or repeated
identity/priority failure halts offers pending clinical review. Unreconciled outcomes above
site tolerance preclude performance claims. Expand only when patient benefit and fair access
hold, staff operate within normal hours, and verified incremental contribution exceeds cost.

## Working in small batches and feedback loop

- Each pull request makes one reviewable change, adds failing-first tests, updates matching
  docs and `docs/handbook.html`, and passes `make test` in CI ([../../CONTRIBUTING.md](../../CONTRIBUTING.md)).
- Weekly site reviews during Slices 2–4 triage data discrepancies, workflow friction,
  reconciliation age and fairness metrics directly into tracked issues before expanding scope.
