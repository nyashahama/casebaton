# Run a single facility

The facility server runs the staff API, import worker and offer-expiry worker. It uses a hospital-approved OpenID Connect issuer. A schema owner initializes the facility and records its sources, resources, funding authorities, policy and staff grants. Staff then register sessions, patients and bookings through the API.

## Initialize the database

1. Set `PGHOST`, `PGPORT`, `PGDATABASE` and `PGUSER` explicitly for the schema owner. Use a private Unix socket or a verified TLS connection. Supply the PostgreSQL password through the platform's secret configuration. Use a dedicated, unprivileged login for the running service.
2. Run `bin/casebaton-migrate up`. As the owner, run `psql -X -v ON_ERROR_STOP=1 -v runtime_role=casebaton_app -f db/grant_runtime.sql`. Reapply the runtime grants after upgrading an existing installation.
3. Copy `db/example_site.json` into restricted site configuration. Replace the example identifiers, OIDC issuer and subjects, room and surgeon references, source owners, grants, funding authority and policy values with the approved site mappings. `approvedBy` is the responsible staff subject. `approvalRef` identifies the signed decision. Keep passwords and patient details outside the profile.
4. Run `bin/casebaton-migrate provision /path/to/site.json`. The command can also read JSON on standard input with `provision -`. It applies the profile atomically. Repeating the initial profile preserves subsequent staff revocations and site-control changes. A different profile for an existing facility requires an explicit administrative change. Initial controls enable list imports for read-only shadow operation.

## Start the service

Register `https://<facility-origin>/auth/callback` as an exact callback URL at the identity provider. Configure the provider to require MFA and supply the signed `acr` value agreed with the hospital. Staff identities are matched on issuer and subject.

| Runtime setting | Value |
| --- | --- |
| `CASEBATON_PUBLIC_ORIGIN` | Exact public HTTPS origin of the staff application |
| `CASEBATON_OIDC_ISSUER` | Approved HTTPS issuer with discovery, token and signing-key endpoints |
| `CASEBATON_OIDC_CLIENT_ID` | Confidential client registered for this facility |
| `CASEBATON_OIDC_CLIENT_SECRET_FILE` | Owner-readable private file containing the client secret |
| `CASEBATON_OIDC_REQUIRED_ACR` | Exact authentication class the provider issues after the approved MFA check |
| `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` | Explicit database target and restricted runtime login. Use `PGSSLMODE=verify-full` and the approved CA for TCP. |

Provision a mode-`0700` journal directory on an independently protected filesystem. Its `generation` file contains the facility's current recovery generation and has mode `0600`. Start a new installation at generation 1. Retain the journal across database restores and demonstrate that the storage operator can preserve its markers during a restore.

```sh
bin/casebaton-staff -facility <facility-uuid> -listen 127.0.0.1:8090 -booking-journal /srv/casebaton-journal
```

Terminate HTTPS at the local reverse proxy and forward requests to the loopback listener with the public `Host` preserved. Restrict the upstream listener to the trusted host. Open `/staff` or `/auth/login` to sign in. After login, `GET /v1/session` returns the current facility, CSRF token and default visible theatre session. The worklist gives an empty result until a visible staffed session exists. The source directory and intake options supply the identifiers used to register the first case.

A refused sign-in returns the browser to `/?signin={reason}` instead of an error page, and the staff page explains it: `expired` (the five-minute sign-in link was stale or reused), `mfa_required` (the provider's `acr` was not the required class), `not_registered` (no active staff member has that issuer and subject) or `failed` (any other provider refusal). Sign-out lands on `/?signin=signed_out`. Neither address starts a new provider sign-in by itself, so a sign-out is not undone by single sign-on. A database or provider outage still returns the logged error reply.

The session expires with the ID token or after eight hours, whichever comes first. Facility session responses include `signInUrl`. A signed-out or expired staff API request returns HTTP 401 with `code: "sign_in_required"` and the same `signInUrl`. After logout or expiry, open that path as a top-level browser navigation to sign in with the hospital. For immediate offboarding, revoke the site's staff grants or deactivate the local staff identity as well as withdrawing provider access. Each backend request checks the local identity.

## Add staff and send staff email

Put the first site administrator in the profile's `staff`, `profiles` and `grants` (see the `admin` entries in `db/example_site.json`), with their provider subject and work email. After that, add people in the workspace under **Members → Invite**. An invitation is accepted when the invited person first signs in and the provider reports the same email address as verified, so request the `email` scope and release a verified `email` claim. The administrator can then adjust roles, suspend or restore members and read the audit log.

### Send staff email

The staff process delivers invitations and work notices from the outbox. Messages carry no patient details. Configure a mail provider with these settings. Without them, messages wait in the outbox and the service logs that email is not configured.

| Runtime setting | Value |
| --- | --- |
| `CASEBATON_SMTP_ADDR` | Provider host and port. Port 465 uses TLS from the start; any other port must offer STARTTLS. |
| `CASEBATON_SMTP_USERNAME` | SMTP login, if the provider needs one |
| `CASEBATON_SMTP_PASSWORD_FILE` | Owner-only file containing the SMTP password or API key |
| `CASEBATON_MAIL_FROM` | Sender, such as `CaseBaton <no-reply@staff.example.org>`. Publish SPF, DKIM and DMARC records for its domain with the mail provider. |

Links in messages use `CASEBATON_PUBLIC_ORIGIN`. A failed delivery is retried with growing delays and set aside after eight attempts. The local rehearsal writes each message to `.casebaton/mail/` instead.

## Deploy on one host

`deploy/` runs one facility on a single Linux host with Docker Compose: PostgreSQL reachable only through a shared Unix socket, the staff service on loopback, and Caddy obtaining and renewing the HTTPS certificate for the domain.

1. Point the domain's DNS `A` (and `AAAA`) record at the host and open ports 80 and 443.
2. Run `deploy/make-secrets.sh`. It creates random database passwords, the private `deploy/secrets` and `deploy/data` folders, a journal at recovery generation 1 and `deploy/.env`. Rerunning keeps what exists.
3. Fill in `deploy/.env`: the domain, the `facilityId` from the profile, the provider issuer, client ID and required `acr`, and the mail settings. Put the provider's client secret in `deploy/secrets/oidc_client_secret` and the SMTP password in `deploy/secrets/smtp_password`. At the provider, register `https://<domain>/auth/callback`.
4. Edit `deploy/secrets/site.json` from the example as described in [Initialize the database](#initialize-the-database), including the first administrator.
5. Run `docker compose -f deploy/compose.yaml run --rm setup` to migrate, apply the runtime grants and provision the site. Rerun it after each upgrade.
6. Run `docker compose -f deploy/compose.yaml up -d --build` and open `https://<domain>/`.

Schedule encrypted PostgreSQL backups, archive WAL and rehearse a restore before enabling site effects. Keep the journal on independently protected storage. [Backup and restore runbook](backup-restore.md) Keep `deploy/.env` and `deploy/secrets` out of version control.

## Authorize supervised operation

The site first reconciles authorized lists with its own records in shadow operation. Before enabling assisted moves, agree the operating roles, evidence freshness, recovery drill, protected journal and contact procedure. The hospital booker continues to execute changes in the hospital system.

Read the site's current `site_control.changed_at`, policy revision and approving staff UUID under the facility's database scope. The schema owner can apply the signed decision with the following command. Use the same command with the appropriate switches set to false to pause activity. An outdated timestamp or revision leaves all settings in place. A successful change records the approver, decision reference and resulting switches in the audit trail.

```sh
psql -X -v ON_ERROR_STOP=1 -v facility_id="$FACILITY_ID" -v approver_id="$APPROVER_ID" \
  -v expected_changed_at="$CONTROL_CHANGED_AT" -v policy_revision="$POLICY_REVISION" \
  -v approval_ref="$APPROVAL_REF" -v imports=true -v offers=true -v booking=true \
  -v contact=true -v exports=false -f db/set_site_controls.sql
```

The export switch also requires an active retention policy. The facility supplies its retention and data-rights procedures, the independent journal storage and the evidence for hospital acceptance. Compare reconciled operations, delays and costs with usual practice before attributing a gain to CaseBaton. [Site verification](design/11-operations.md#verification-matrix) · [Pilot evaluation](design/04-feasibility.md#evaluation-and-baseline-method)
