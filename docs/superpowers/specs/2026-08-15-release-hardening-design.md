# Release Hardening and Tenant Provisioning Design

## Context

The template is in development/testing and currently has only the `main` branch. Tenant accounts are provisioned by operations rather than by end users. The repository already has strong tenant isolation, RBAC, audit logging, and tiered observability, but a few defaults and deployment paths still reflect a general-purpose template.

## Goals

1. Disable self-registration completely. Tenant users may only be created by authenticated tenant/platform administration or operations provisioning.
2. Keep `main` as the development/testing branch. Production deployment must not trigger automatically from `main` while the product is not live.
3. Replace the current best-effort image tagging with an immutable release-tag deployment and a deterministic previous-release rollback path.
4. Make licensing consistently MIT in repository metadata and documentation.
5. Complete the previously identified hardening work: local Compose bootstrap clarity, migration-based CI, runtime tenant/isolation coverage, canonical system-menu documentation, and frontend bundle splitting.

## Non-goals

- No production branch is created now.
- No database tables or historical migrations are removed.
- No redesign of the tenant, RBAC, or observability architecture.
- No automatic production deployment from development commits.

## Design

### Registration closure

Remove the public `POST /auth/register` controller route and its unused frontend store/API path. Keep the internal user-creation service used by authenticated administration. Preserve the historical `REGISTER` login-log enum so old audit records remain readable. Add a controller-level regression test asserting that the public registration route is absent.

### Development and production deployment

The production workflow becomes manually dispatched only. It accepts a deployment ref input, defaulting to `main`, so current development/testing environments can be operated explicitly without pretending that `main` is a production release branch. The remote script validates and checks out that ref.

Each deployment computes a release tag from the checked-out commit and timestamp. Backend and frontend Compose services receive explicit image names containing that release tag. Before replacement, the deployment records the currently running release tag in a small deployment-state file. Health checks run after migration and startup. If checks fail, the script stops the failed application containers, restores the recorded previous release tag, and starts the previous release without deleting volumes or rolling back additive migrations.

The rollback runbook documents both automatic failure recovery and an operator command for selecting a recorded release. Database changes remain forward-compatible: rollback never drops columns/tables, deletes queues, or deletes MinIO/Grafana volumes.

### MIT licensing

Add a root `LICENSE` containing the standard MIT text. Change backend package metadata from ISC to MIT and state MIT consistently in README and package metadata.

### Local Compose bootstrap

Document that local startup requires development MinIO credentials and provide a safe local example path. The documented `start-local.sh`/PowerShell entrypoints remain the preferred one-command path; direct Compose instructions explicitly require the corresponding environment file instead of implying that required variables are optional.

### CI and integration coverage

Use `prisma migrate deploy` against the CI PostgreSQL service rather than `db push`, so migration ordering is tested. Add explicit opt-in runtime test commands for tenant isolation and observability integration suites, and invoke the tenant isolation suite in CI while preserving the existing unit-test run. Runtime observability tests remain conditional on their external stack variables.

### Canonical menu model

Update module-generation instructions and README guidance to use `SystemMenu`, `TenantMenuGrant`, and `RoleMenuGrant`. Explain that tenant `Menu` creation/update is intentionally disabled and remove instructions that tell developers to seed the legacy tenant menu table. No schema deletion is included in this change.

### Frontend bundle splitting

Extend Vite manual chunking for the largest optional dependencies (XLSX/export, TinyMCE, and observability/full-mode code where applicable). Keep route-level dynamic imports intact and verify that basic production builds do not pull full observability initialization into the entry chunk. The success criterion is a clean build with materially smaller initial chunks, not a framework rewrite.

## Error handling and safety

- A request to the removed registration endpoint returns the framework's normal 404 response.
- Missing deployment state prevents destructive rollback and exits with an actionable error.
- Failed health checks trigger application-image rollback only; database, Redis, MinIO, and observability volumes are retained.
- Production workflow is manual until a deliberate release process is introduced.
- Basic and full observability behavior remains unchanged.

## Testing and acceptance

- Backend build passes.
- Frontend type check and production build pass.
- Existing backend unit tests and frontend/script tests pass.
- Registration route regression test passes.
- CI workflow contains `prisma migrate deploy` and tenant-isolation execution.
- Static observability/Compose contract tests pass.
- Rollback documentation includes release-state capture, health-check failure recovery, and manual previous-release restoration.
- `git grep` confirms no ISC license metadata and no active public registration client path.
