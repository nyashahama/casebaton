# Security Policy

## Reporting a vulnerability

Please do not open a public GitHub issue for a suspected security or privacy vulnerability.

Report vulnerabilities privately through GitHub's [Security Advisories](https://github.com/nyashahama/casebaton/security/advisories/new) for this repository. Include a clear description of the issue, the affected component or endpoint, and minimal steps to reproduce using synthetic data only. Never include real patient, staff or hospital records in a report.

## Scope and architecture

CaseBaton is designed for single-facility hospital deployments with role-based access control, PostgreSQL row/constraint enforcement, command receipts and audit logging. See [docs/facility-setup.md](docs/facility-setup.md) and [db/README.md](db/README.md) for facility identity, runtime role isolation and deployment requirements.

## Supported versions

Security fixes are applied to the `main` branch.
