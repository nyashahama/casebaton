# 11 Operations, failure and recovery

A hospital can keep running its theatre list during a CaseBaton outage. Safe recovery
depends on knowing which proposed booking changes or patient calls might already have
reached the hospital before the database stopped or rolled back.

## Deployment and release

1. **CI gate (`.github/workflows/test.yml`):** every PR and push to `main` runs `make setup
   && make test` as non-root user `ci` on Ubuntu 26.04 (pinned Go 1.26.11, PG 18.6, Node
   24.15.0, Python 3.14.4, Graphviz 14.1.2): builds `staffweb`, live `workspace`,
   `casebaton-migrate`, `casebaton-staff`; runs `go vet`, JS unit tests, Go integration
   tests (`TestQueriesMatchSchema`, `TestPackageBoundaries`), schema/race/restore suite,
   claims & protocol proofs, and docs/OpenAPI/handbook parity checks.
2. **Immutable build (`deploy/Dockerfile`):** 4-stage multi-target Docker build produces
   `casebaton-setup` (`postgres:18-bookworm` + `casebaton-migrate` + SQL grant/control
   scripts) and `casebaton-staff` (`gcr.io/distroless/static-debian12` with embedded React
   assets, `CGO_ENABLED=0`, commit revision stamped via `-ldflags`).
3. **Release step (`setup` container):** `docker compose -f deploy/compose.yaml run --rm
   setup` runs `casebaton-migrate up`, reapplies `db/grant_runtime.sql` as `casebaton_owner`,
   and idempotently checks/applies `site.json` (preserving subsequent grant revocations and
   site-control switches).
4. **Start / rolling restart (`staff` + `caddy`):** `docker compose -f deploy/compose.yaml
   up -d --build`. `casebaton-staff` validates DB privileges (`facilityCode`), OIDC HTTPS
   discovery, and booking journal `0700` + `generation` before binding `127.0.0.1:8090`.
   `SIGINT`/`SIGTERM` gracefully drains HTTP requests (5 s timeout) and stops all three
   background workers cleanly.
5. **Rollback & release compatibility:** migrations are forward-only and expand-first.
   Rolling back the binary never undoes changes already accepted by the hospital; pause
   `booking_enabled` via `db/set_site_controls.sql` for risky upgrades while keeping
   readback and unresolved moves accessible. Record deployments in `release_record`.
6. **Shadow-to-supervised promotion (`db/set_site_controls.sql`):** facilities start in `R0`
   (`imports_enabled = true`, all other switches `false`). Enabling `offers`, `booking`,
   `contact`, or `exports` requires an optimistic-locked (`expected_changed_at`,
   `policy_revision`) signed SQL update by `casebaton_owner` recording approver and
   `approval_ref` in `audit_event`.

## Monitoring, duty signals and logging

The staff process emits one JSON record per HTTP request. `X-Request-ID` is a fresh
server-generated UUID. The record includes the facility code, matched route template,
status, elapsed milliseconds and, after authentication, the staff UUID. Failures may
include a stable code, SQLSTATE or Go error type. Restrict access to these records.
Bodies, raw URLs, cookies, names, patient references and email addresses stay out of
service logs. A client that disconnects before its response is logged with
`outcome=client_disconnected` and no HTTP status. Authorized investigators can join the ID to `audit_event.request_id`
even when each retry refers to the same command.

Caddy checks `GET /readyz` every ten seconds. Readiness checks that staff can read the current journal generation and that the
runtime database role can read the configured facility within two seconds. A valid
recovery fence keeps the service available for reconciliation. `GET /livez` checks
the process. The private service listener serves three Prometheus gauges at
`GET /internal/metrics`. The public Caddy route denies access to that path. From the
Compose host, run the following command with the configured site hostname.

```sh
docker compose -f deploy/compose.yaml exec -T caddy wget -qO- \
  --header 'Host: theatre.example.org' http://127.0.0.1:8090/internal/metrics
```

`casebaton_outbox_waiting` counts this facility's due email jobs and expired leases.
`casebaton_outbox_oldest_waiting_seconds` measures from creation and returns zero
for an empty queue. `casebaton_outbox_quarantined` counts failed jobs awaiting
operator intervention. Delayed retries join the waiting count when they become due.

| Signal | Immediate owner | Action / alert threshold |
| --- | --- | --- |
| Service liveness (`GET /livez`) and readiness (`GET /readyz`) | Platform operator | Alert on 2 consecutive probe failures during staffed hours |
| HTTP 5xx rate / `SQLSTATE` error logs | Platform operator | Alert > 1% over 5 min; investigate DB or journal health |
| `source_issue` count, stale `source_observation` age, rejected `roster_import` | Site integration owner / theatre clerk | Isolate bad export, keep last published revision live, resolve missing rows or conflicts |
| Count & oldest age of `booking_move` in `unknown` / `conflict` | Theatre lead / hospital booker | Prioritise by time to session cutoff; verify both ends in hospital; carry explicitly across shift handover (`POST /handover`) |
| Open `offer` past `expires_at` (> 5 s lag) | Platform operator | Inspect `expireOffers` worker health; **never** bulk-release move claims |
| `outbox_event` rows in `quarantined` or oldest `pending` > 15 min | Platform operator | Check SMTP TLS/credentials (`delivery_attempt.result_ref`); emails hold zero patient data |
| `recovery_gate` open (`EffectsFenced = true`) | Supervisor & platform operator | Complete `POST /recovery/reviews` reconciliation before releasing fence |
| `audit_event` denied bursts (`outcome = 'denied'`), unusual `restricted_export` volume | Site administrator & information officer | Verify grants/revocations; trigger POPIA ss. 21–22 incident response if suspicious |
| Database disk usage / backup job failure | Platform operator | Alert at 70% (email) / 85% (urgent); failed backup is an immediate incident |

## Failure handling

| Failure | Automatic behaviour | Needs a person when |
| --- | --- | --- |
| Hospital list export bad or stale | Whole bad CSV rejected leaving prior revision live; stale source blocks funding/offer commands (`422`) | Source owner supplies corrected full export or manual observation |
| Hospital booking screen disconnects mid-move | Claims persist indefinitely; move moves to `unknown`; one-time handoff never replays | Booker verifies both ends in hospital and posts `POST /moves/{id}/reconciliations` |
| HTTP reply lost after command commit | Client holds `Idempotency-Key`; `GET /command-receipt` or identical retry returns saved receipt | Only if access was revoked before recovery |
| `casebaton-staff` restarts mid-import or mid-email | `roster_import` (`received`) + `roster_upload` resume on restart; `outbox_event` 2-min lease expires and retries | Email reaches `quarantined` after 8 attempts |
| Hospital OIDC IdP unavailable | Active sessions continue until expiry (≤ 8 h); new logins fail cleanly (`500` logged) | Over 15 min during staffed hours: coordinate with hospital IT |
| SMTP provider unavailable | Invitations & work notices queue durably in `outbox_event` and retry (`attempt^2` min) | Over 1 h: check credentials/provider |
| Booking journal storage unreadable | `StaffGeneration()` returns `503 recovery_journal_unavailable`; zero new handoffs or contacts issue | Immediate operator intervention |
| PostgreSQL unavailable | Requests fail `500`/`503`; hospital continues on native scheduler/downtime process | Immediate operator incident / failover |
| Database restored to earlier timestamp | Operator bumps `journal/generation`; old sessions `401`; `EffectsFenced = true` blocks offers/moves/contact | Supervisor reconciles all orphan markers via `UC22` |

## Backups and disaster recovery

Install the backup schedule and run the fresh-cluster drill using the [backup and restore runbook](../backup-restore.md).

| Asset | Backup mechanism | Retention | Protection |
| --- | --- | --- | --- |
| PostgreSQL 18 (`deploy/data/postgres`) | WAL upload every 5 minutes for point-in-time recovery (RPO target ≤ 15 min), nightly physical base and encrypted `pg_dump -Fc` every 10 minutes | Site-approved retention (e.g., 35 days) | Separate encrypted backup boundary with separate credentials |
| Independent booking journal (`deploy/data/journal`) | Independently protected filesystem / regional object-lock storage surviving DB rollback | Covers full reconciliation & audit window | Write-once markers (`0600` in `0700` dir); separate key/storage owner |
| Erasure suppression register | Replicated outside primary DB | Permanent suppression digest | Reapplied immediately on any restore before opening writes |
| Configuration & secrets | `deploy/compose.yaml`, `Caddyfile`, `env.example` in Git; `secrets/*` & `site.json` in operator secret store | Versioned on change | Owner-only (`0600`), never committed |

### Proving restores work (V09 restore drill)

![Disaster restore and independent effect journal fencing flow.](../diagrams/recovery.svg "Bumping the independent journal generation immediately invalidates pre-restore sessions and fences all new offers, booking handoffs and patient contacts until every orphan marker is reconciled against hospital records.")

Run before enabling `booking_enabled` in Slice 3 and periodically on the site-agreed
schedule:

1. **Freeze external effects:** advance `journal/generation` (`N → N+1`) on the independent
   storage; pause `site_control` switches if needed; contact outstanding bookers directly.
2. **Restore into isolation:** restore PostgreSQL backup + WAL to point `T0`, run
   `casebaton-migrate up`, verify grants, policies, active `legal_hold`s and reapply
   `erasure_suppression`.
3. **Include synthetic in-gap effects (drill proof):** ensure at least one booking handoff
   and one patient call occurred *after* `T0` so both are absent from the restored database
   while their markers survive in the journal.
4. **Scan & reconcile (`UC22`):** verify pre-restore cookies return `401`, new gen-`N+1`
   sessions have `EffectsFenced = true`, replay of the old command cannot re-issue either
   instruction, `POST /recovery/reviews` flags both orphan markers, and supervisor resolves
   each against hospital records before calling `POST /recovery/releases`.
5. **Record evidence:** log date, backup age (actual RPO), time to safe service (actual
   RTO ≤ 4 h), row-count parity, and sign-off.

## Verification matrix

### Design checks already automated in this repository

1. **PostgreSQL claim exclusion & RLS (`tools/check_claims.py`):** proves two live PG 18
   clients attempting overlapping room claims under different slot IDs serialize and reject
   with `23P01`, adjacent intervals succeed, duplicate `person_claim` fails `23505`, non-owner
   RLS returns zero outside tx context, and removing the guard allows overlap.
2. **Bounded 20-state protocol model (`tools/check_protocol.py`):** proves zero reachable
   unsafe second offers across all 20 states, while weakened variants (`release_on_timeout`,
   `empty_means_rejected`) find immediate counterexamples.
3. **Schema, 6 SQL suites, two-client races & dump/restore (`tools/check_schema.py`, `tools/schema_races.py`):**
   exercises migrations `001`–`024`, `grant_runtime.sql`, concurrent first publications,
   5-field task contention, stale funding CAS, and `pg_dump`/`pg_restore` SHA-256 table parity.
4. **Go, HTTP contract & browser E2E (`make test-go`, `make test-api`, `make test-staff-browser`):**
   proves ≥ 250 prepared SQL queries, package boundaries, all 77 routes over loopback HTTP
   (2xx + signed-out 401), OIDC MFA flow, Rev 7→8→9 upload/rejection, `412` stale save,
   dropped-reply receipt recovery and live grant revocation in real Chromium.
5. **Journal restore isolation check (`internal/staff/recovery_test.go`):** verifies orphan
   booking & contact markers survive DB rollback, fence new effects, and require explicit
   reconciliation before release.

### Site acceptance matrix (`V01`–`V13`)

| ID | Exercise at the real boundary | Passing observation and owner |
| --- | --- | --- |
| **V01 · Source replay** | Submit full roster twice, then older, conflicting-payload, and missing-row exports | Exactly one accepted version per source identity; disputes quarantined; missing row opens `source_issue`; prior list preserved. *(Integration owner)* |
| **V02 · Identity** | Same local number at two facilities, identical name+DOB, replaced booking ID, two eyes for one patient | Zero cross-facility matches; ambiguity holds contact; replacement preserves case/task history; distinct eye cases survive. *(Identity officer)* |
| **V03 · Scoped authority** | Switch facilities, navigate Back after logout, expire assignment, revoke grant, reuse pooled connection | Zero leaked records; revoked grant denies saved receipts; site admin cannot attest clinical readiness. *(Security lead)* |
| **V04 · Readiness** | Change side, lens, funding date or surgeon after verification; withdraw clinical attestation; run two-staff rehearsal with lost reply | Affected tasks reopen under same 5-field ID; stale save returns `412`; recovered receipt leads to current state. *(Clinical & funding leads)* |
| **V05 · Offer race & fairness** | Two clerks claim overlapping ranges; two cases for same patient; race acceptance vs expiry; offer out of priority order | One atomic winner, zero partial claims; single CAS winner at expiry; priority departure requires second reviewer. *(Clinic & engineering leads)* |
| **V06 · Lost reply** | Drop reply on submit/handoff, advance offer clock, restart process; test pending vs refusal vs revoked executor | No second instruction, no premature contact/release; claims stay held until dual-end readback. *(Booker & engineering lead)* |
| **V07 · Outside edit & split** | Hospital user takes destination after selection; partial move; reordered notifications | Surfaces `conflict`, preserves claims, verifies both ends, suppresses stale contact; `superseded` needs supervisor finality proof. *(Theatre lead)* |
| **V08 · Patient choice** | Decline, no response, unverified proxy, shared phone, post-submit withdrawal, low-vision & preferred language | Zero ordinary queue penalty; verified accessible communication; post-submit withdrawal suppresses routine confirmation. *(Patient & clinical reps)* |
| **V09 · Downtime & restore** | Complete manual booking & call during backup gap; restore DB before both effects; bump generation | Effects fenced, old commands blocked, orphan markers reconciled, measured RPO ≤ 15 m & RTO ≤ 4 h. *(Platform operator & theatre lead)* |
| **V10 · Outcome attribution** | Move B forward leaving Wednesday idle, then replay with C completing on Wednesday + register correction + partial reversal | One count per actual procedure; vacated chain & revised finance visible; moved booking never counted as extra operation. *(Finance & ops leads)* |
| **V11 · Load & release** | Run 30-session mixed workload + active import; interrupt import; upgrade schema with an `unknown` move open | p95 ≤ 2 s worklist/commands; interrupted import resumes cleanly; open move survives upgrade. *(Platform lead)* |
| **V12 · Privacy lifecycle** | Open/revoke export, process rights request, expire retention, restore backup, rehearse compromise notice | Scope enforced, suppression reapplied after restore, zero patient data in logs/alerts, POPIA ss. 21–22 rehearsed. *(Information officer)* |
| **V13 · Accessibility & handover** | Keyboard-only clerk resolves task; second clerk picks up `unknown` move at shift change | Zero colour-only states; successor identifies authority, cutoff, evidence and one safe next action. *(Theatre coordinator)* |

### Risk and evidence register

| Decision-changing uncertainty | Evidence required | Owner and consequence |
| --- | --- | --- |
| Hospital cannot distinguish pending move from definitive rejection | Controlled move + dropped-reply readback test (Spike S1) | Theatre lead & integration owner; keep `booking_enabled = false` (`R0` readiness-only) |
| Usable cancellations are rare or already filled manually | 8-week retrospective baseline audit (Spike S2) | Operations lead; pivot to readiness value or select another site |
| Scheme approval does not survive date/provider change in time | Sample approvals & turnaround timings (Spike S3) | Funding lead; restrict offer eligibility accordingly |
| Source data too stale or unstable for reliable linkage | Sample revisions & reconciliation test (Spike S4) | Site data owner; hold affected sessions or use manual intake |
| Staff cannot sustain safe handover or accessible patient calls | Live staffing rehearsal (Slice 1 & 3) | Clinical lead; adjust staffed hours or pause rollout |
| POPIA / GN 7198 role, lawful ground or hosting location unresolved | Signed operator agreement, DPIA & retention schedule | Information officer; restrict processing to approved scope |
| Additional coordination adds no net completed operations or margin | Prospective comparison & mature settled ledger (Slice 4) | Operations & finance leads; guides commercial renewal/expansion |
