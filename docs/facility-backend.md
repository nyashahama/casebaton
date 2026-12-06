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

The session expires with the ID token or after eight hours, whichever comes first. Facility session responses include `signInUrl`. A signed-out or expired staff API request returns HTTP 401 with `code: "sign_in_required"` and the same `signInUrl`. After logout or expiry, open that path as a top-level browser navigation to sign in with the hospital. For immediate offboarding, revoke the site's staff grants or deactivate the local staff identity as well as withdrawing provider access. Each backend request checks the local identity.

## Authorize supervised operation

The site first reconciles authorized lists with its own records in shadow operation. Before enabling assisted moves, agree the operating roles, evidence freshness, recovery drill, protected journal and contact procedure. The hospital booker continues to execute changes in the hospital system.

Read the site's current `site_control.changed_at`, policy revision and approving staff UUID under the facility's database scope. The schema owner can apply the signed decision with the following command. Use the same command with the appropriate switches set to false to pause activity. An outdated timestamp or revision leaves all settings in place. A successful change records the approver, decision reference and resulting switches in the audit trail.

```sh
psql -X -v ON_ERROR_STOP=1 -v facility_id="$FACILITY_ID" -v approver_id="$APPROVER_ID" \
  -v expected_changed_at="$CONTROL_CHANGED_AT" -v policy_revision="$POLICY_REVISION" \
  -v approval_ref="$APPROVAL_REF" -v imports=true -v offers=true -v booking=true \
  -v contact=true -v exports=false -f db/set_site_controls.sql
```

The export switch also requires an active retention policy. The facility supplies its retention and data-rights procedures, the independent journal storage and the evidence for hospital acceptance. Compare reconciled operations, delays and costs with usual practice before attributing a gain to CaseBaton. [Site verification](../design/verification.md) · [Pilot evaluation](../design/evaluation.md)
