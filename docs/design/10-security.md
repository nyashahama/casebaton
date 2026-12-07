# 10 Security, privacy and clinical safety

A person who can see a name on a theatre list does not automatically have authority to
read anaesthetic history, confirm funding or move a booking. CaseBaton enforces the staff
member's role, active facility, care assignment, purpose and current grant on every read,
command, receipt lookup and export.

## Identity and sessions

- **Production / facility mode (`-facility <uuid>`):** federated OpenID Connect
  Authorization Code Flow with PKCE (`S256`), `nonce`, `state`, and mandatory MFA
  (`acr_values = CASEBATON_OIDC_REQUIRED_ACR`).
  - Discovery, token exchange and JWKS endpoints must all be strict HTTPS URLs with
    backchannel HTTP redirects disabled (`http.ErrUseLastResponse`).
  - Login challenge stored in `staff_login_challenge` (`sha256(state)`, `sha256(verifier)`,
    `nonce`, 5-minute TTL) paired with browser cookie `__Host-casebaton_login`
    (`HttpOnly; Secure; SameSite=Lax; Path=/; MaxAge=300`), consumed (`DELETE ... RETURNING`)
    before token exchange.
  - ID token verified for signature, `aud`, `azp`, non-empty `sub`, constant-time `nonce`,
    and exact `acr == CASEBATON_OIDC_REQUIRED_ACR` (else `mfa_required`).
  - Staff identity matches `(facility_id, issuer, subject)` — never display name.
  - First sign-in with verified `email` claim (`email_verified = true`) can accept an open
    14-day invitation (`accept_invitation()`) ONLY if the original inviter still holds active
    `manage_membership`.
  - Session cookie: `__Host-casebaton_staff` (`HttpOnly; Secure; SameSite=Lax; Path=/`),
    random high-entropy token (`crypto/rand.Text()`), stored as `sha256(token)` in
    `staff_session`, bound to current journal `recovery_generation`, expiring at
    `min(id_token.Expiry, now + 8h)`.
- **Local rehearsal mode (`-facility ""`):** loopback-only `POST /v1/login` against a
  mode-`0600` JSON file and `casebaton_rehearsal` DB over a private Unix socket; cookie
  `casebaton_staff` (`HttpOnly; SameSite=Strict; Path=/v1/`). Never compiled or reachable
  in facility mode.
- **CSRF & cross-origin defence:** `http.NewCrossOriginProtection()` wraps the mux on all
  routes; every non-`GET`/`HEAD` `/v1` request additionally verifies `X-CSRF-Token` via
  `subtle.ConstantTimeCompare` against `staff_session.csrf_digest`
  (`sha256(hex(sha256("staff form " + token)))`).
- **Immediate revocation:** `POST /v1/logout`, `set_member_active(..., false)`, or a
  journal generation bump invalidates sessions on the very next request (`actor()` holds
  `FOR SHARE OF staff_session`).

## Authorization

### Complete 11-role capability matrix (`role_capabilities()` in `023_role_case_access.sql`)

All standard workspace roles map to explicit `staff_grant` capabilities; `funding_liaison`
is scoped to `practice` (requiring an active `case_assignment` with `duty = 'funding'`),
while facility roles carry `facility` scope (plus `source` grants on specific sources where
provisioned in `site.json`):

| Role (`role_code`) | Scope | Exact capabilities granted |
| --- | --- | --- |
| `theatre_clerk` | `facility` (+ source `theatre`) | `view_worklist`, `view_case`, `import_list`, `record_reserve_permission`, `review_opening_candidates`, `create_offer`, `record_offer_response`, `authorise_patient_contact`, `record_patient_contact`, `register_intake_session`, `register_intake_case`, `register_booking_identity`, `record_waiting_observation` |
| `theatre_lead` | `facility` | `view_worklist`, `view_case`, `manage_task`, `record_release_follow_up`, `approve_opening`, `withdraw_opening`, `manage_duty`, `review_priority_departure` |
| `hospital_booker` | `facility` (+ source `theatre`) | `view_case`, `submit_booking_move`, `issue_booking_instruction`, `reconcile_booking_move`, `withdraw_prepared_move`, `register_intake_case`, `register_booking_identity`, `link_existing_intake_identity` |
| `funding_liaison` | `practice` (+ `case_assignment`) | `view_worklist`, `view_case`, `verify_funding`, `manage_task` |
| `surgeon` | `facility` / practice | `view_case`, `manage_task`, `verify_clinical` |
| `anaesthetist` | `facility` / practice | `view_case`, `manage_task`, `verify_anaesthesia` |
| `pharmacy` | `facility` | `view_case`, `manage_task`, `verify_resources` |
| `finance_reviewer` | `facility` | `view_case`, `record_finance_posting`, `record_slot_disposition`, `manage_finance_query`, `record_outcome_observation` |
| `register_reviewer` | `facility` | `view_case`, `record_register_outcome`, `record_outcome_observation`, `record_slot_disposition` |
| `report_reviewer` | `facility` | `view_case`, `manage_report_cohort`, `prepare_session_report`, `view_session_report` |
| `site_administrator` | `facility` | `manage_membership`, `view_audit` *(grants zero clinical/case access)* |

Additional site-provisioned supervisor/source/export capabilities: `review_source_identity`
(source owner/deputy), `supervise_booking_move`, `supervise_patient_contact`,
`manage_recovery`, `export_case`.

### Five-layer enforcement stack

1. **Host & cross-origin boundary (`server.go`):** strict `Host` match against
   `CASEBATON_PUBLIC_ORIGIN` (or loopback in rehearsal) + `http.NewCrossOriginProtection()`.
2. **Session, CSRF & recovery generation (`session.go`):** `actor()` locks active
   `staff_session FOR SHARE`, verifies `issuer`, `inactive_at IS NULL`, `recovery_generation`,
   and `X-CSRF-Token`.
3. **Facility code & site switches (`server.go`, `require_site_action`):** URL `{facility}`
   must equal `actor.FacilityCode` (else `404 not_found`); `site_control` switches gate
   `import`, `offer`, `booking`, `contact`, `export` with `FOR SHARE` row lock.
4. **Live grant & assignment lock (`staff_allowed()`, `HoldCaseAccess()`):** checks
   `staff_grant` (`revoked_at IS NULL`, validity window) and `case_assignment` inside the
   command transaction with `FOR SHARE`, preventing TOCTOU races with concurrent revocation
   or reassignment. Receipts re-run the same checks before returning saved data.
5. **PostgreSQL forced RLS (`005`–`021`):** all 80 tables enable and `FORCE ROW LEVEL
   SECURITY` on `current_facility()`; runtime login `casebaton_app` is verified non-owner,
   `NOBYPASSRLS`, and stripped of direct writes to `staff`, `staff_grant`, `site_policy`,
   `site_control` and `audit_event` reads.

## Clinical and patient safeguards

- **No algorithmic matching or fitness inference:** software never merges patients by name
  or DOB and never derives clinical fitness from a completed form. Discrepancies block
  offers and route to the hospital identity officer or responsible clinician.
- **Separation of consent:** reserve opt-in (`reserve_permission`), individual offer
  acceptance (`offer_response`), and informed surgical consent (hospital clinical record)
  are strictly separate.
- **Clinician-selected lens & day-of-surgery checks:** pharmacy attests availability against
  the clinician-specified item; hospital retains final OHSC handover and pre-induction
  safety checks ([OHSC theatre tool](https://ohsc.org.za/wp-content/uploads/2025/01/Operating-Theatre-Unit-Regulatory-Private-Acute-Hospital-Inspection-Tool-v1.2.1.pdf#page=9),
  [RCOphth IOL guidance](https://www.rcophth.ac.uk/guidance-resources/correct-iol-implantation-in-cataract-surgery/)).
- **Queue fairness:** declining, missing a call, or withdrawing reserve permission never
  penalises ordinary waiting-list position; offering out of clinical priority order requires
  a second person's audited `priority_departure` approval ([NSW Health standby guidance](https://www.health.nsw.gov.au/Performance/Pages/treat-in-turn-pp.aspx)).
- **Post-submission withdrawal & holds:** any clinical, patient, identity or source hold
  blocks routine confirmation even after matching hospital readback and opens a staffed
  callback.
- **Regulatory boundary:** CaseBaton coordinates human attestations; expanding into
  clinical decision support or diagnosis requires fresh SAHPRA SaMD evaluation
  ([SAHPRA MD-16](https://www.sahpra.org.za/wp-content/uploads/2025/09/SAHPGL-MD-16_v1-Guideline-on-Clinical-Evaluation-of-Medical-Devices.pdf#page=8)).

## POPIA, GN 7198 (March 2026) and National Health Act responsibilities

Map purpose, data flow and responsible-party/operator roles with the hospital's Information
Officer before any live patient import:

- **POPIA (Act 4 of 2013):** ss. 10, 13–14 (minimality, purpose specification, retention via
  `retention_rule`), ss. 19–22 (security safeguards, operator contract, immediate s. 21
  operator compromise notification and s. 22 Regulator/data-subject assessment), ss. 23–24
  (access/correction via `rights_request`), ss. 26–32 (special personal information incl.
  s. 32(1)(a) treatment/administration), s. 57 (assess identifier repurposing/linkage under
  [Information Regulator prior authorisation guidance](https://inforegulator.org.za/prior-authorisation/)),
  s. 71 (no automated patient-affecting decisions), s. 72 (cross-border transfer controls;
  South African hosting preferred), and the [POPIA Regulations Amendment (17 April 2025)](https://www.gov.za/documents/notices/protection-personal-information-act-regulations-amendment-17-apr-2025).
- **Health Information Regulations GN 7198 (commenced 6 March 2026):** Regulation 3.1 names
  covered parties (medical schemes, administrators, managed healthcare organisations and
  their operators); assess each participating entity's actual legal role and apply
  Regulations 5–6 safeguards and transfer rules where covered ([Final Gazette](https://www.gov.za/sites/default/files/gcis_document/202603/54268gon7198.pdf)).
- **National Health Act ([Act 61 of 2003, ss. 6–8, 13–17](https://www.health.gov.za/wp-content/uploads/2022/05/NHREC-NHA-of-2003.pdf#page=11)):** understandable patient
  communication, participation, consent and health-record confidentiality.

## Sensitive data inventory

| Data class | Why needed | Protection |
| --- | --- | --- |
| Staff names & work emails (`staff_profile`) | Workspace display, zero-PII work notices & invitations | Facility-scoped; emails never carry patient data; sign-in uses `(issuer, subject)` |
| Patient & episode references (`person`, `operative_case`, `source_entity`) | Link bookings across date changes | Opaque `*Ref` identifiers; no names, diagnoses, clinical notes or phone numbers in URLs, logs, metrics, emails or browser storage |
| Clinical & funding evidence (`readiness_evidence`) | Scoped readiness status & audit trail | Minimum scoped metadata + opaque `source_ref`; scheme refs masked from non-liaison roles (`staffweb/test/rehearsal.mjs` proves clerk cannot read `APP-91`) |
| Restricted case exports (`restricted_export`) | Authorised time-limited review | Requires `export_enabled` + active `retention_rule`, requester-bound, audited, zero disk file, revocable (`410`) |
| Secrets (`oidc_client_secret`, `smtp_password`, `.pgpass`) | External authentication | Owner-only (`0600`) files verified at startup (`perm & 0077 == 0`), never in Git or logs |

Not stored: staff passwords (facility mode), medical scheme member paperwork, full clinical
or anaesthetic narratives, payment cards, or device GPS.

## Audit records (`audit_event`)

Append-only table (`keep_history` trigger; `casebaton_app` has `INSERT` only, reads solely
via `SECURITY DEFINER read_audit()` requiring `view_audit`). Records every command commit
(linked by `command_id` & `correlation_id`), sensitive read, invitation acceptance,
background offer expiry, AND every `403`/`404` access denial (committed in a separate
transaction `s.auditDenied` after main rollback). The response and JSON service log share the server-generated `audit_event.request_id`. Keys/session IDs are hashed with SHA-256
(`core/audit.go`) so raw user inputs and scheme refs never enter audit logs.

## Secure development practices (NIST SSDF SP 800-218)

| SSDF group | What CaseBaton enforces |
| --- | --- |
| **PO (Prepare)** | Security & clinical safety rules live in `10-security.md`; V03/V12 acceptance checks required before live hospital sign-off |
| **PS (Protect)** | Protected `main`, reviewed PRs, distroless runtime image, `deploy/.gitignore` keeps `.env`/`secrets/`/`data/` out of Git, owner-only secret permission checks in Go startup |
| **PW (Produce)** | Parameterized SQL only (zero dynamic SQL verified by `TestQueriesMatchSchema`), strict JSON decoding (`DisallowUnknownFields`), `CrossOriginProtection` + CSRF + CSP + HSTS, hash-pinned deps, `TestPackageBoundaries`, `db/tests/{access,staff_access}.sql`, `make test-api` signed-out 401 sweep on all 77 routes |
| **RV (Respond)** | Immediate site pause switches (`site_control`), journal generation fencing, POPIA ss. 21–22 compromise escalation, 7-day critical / 30-day high patch SLA (`03-quality.md`) |

## Top threats and mitigations

| Threat | Mitigation |
| --- | --- |
| Cross-facility data leak or multi-site clinician confusion | One binary per facility + URL `{facility}` match + forced PostgreSQL RLS + `BeginFacility` tx-local `app.facility` + zero browser storage |
| Shared workstation left signed in or Back-button cache leak | `Cache-Control: no-store`, 8h/ID-token session cap, 30s/focus revalidation, instant DOM scrub on logout/revocation, `__Host-` `HttpOnly; Secure` cookie |
| Privilege escalation / admin self-lockout | `casebaton_app` cannot write `staff`/`staff_grant`; startup `facilityCode()` rejects privileged DB roles; `require_member_admin` blocks self-role/suspension (`403 own_membership`) |
| Replay of hospital booking instruction after DB restore | Independent write-once `O_CREAT\|O_EXCL` journal markers + `recovery_generation` bump invalidating all old sessions & setting `EffectsFenced = true` |
| SQL injection or schema drift | Parameterized queries verified by `TestQueriesMatchSchema` (`dynamicQueries = {}`) |
| Malicious CSV upload / DoS | Strict `8 KiB` manifest + `2 MiB` / `1,000`-row CSV caps, exact SHA-256 verification, text treated strictly as data (React escaping + strict CSP `default-src 'self'`) |
