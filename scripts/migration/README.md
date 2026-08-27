# Data migration runner

`migrate.mjs` is intentionally dry-run by default. Configure
`SOURCE_DATABASE_URL`, `TARGET_DATABASE_URL`, `TARGET_TENANT_ID`,
`FILE_BASE_URL`, and `FILE_PROXY_SIGNING_SECRET` through a deployment
secret/one-shot job environment. `FILE_PROXY_SIGNING_SECRET` must be the same
stable value used by the target backend because migrated file references are
persisted as signed proxy URLs. Set `DRY_RUN=false` only during a
reviewed staging or production cutover. The runner validates the source and
target tenant, processes every business model in dependency order, and uses
`peach_migration_id_map` plus `peach_migration_checkpoint` for tenant-aware
idempotent resume. Each batch is committed as one transaction, sensitive
values are redacted in logs, and count/sum/status reconciliation reports are
written to the artifact directory. A failed row is recorded during dry-run;
live migration fails and rolls back the current batch so incomplete data cannot
be presented as a successful cutover.

Object storage is handled by `migrate-objects.mjs` as a separate manifest step.
It extracts legacy keys from business records, writes
`tenants/{tenantId}/...` targets, resumes from the manifest, skips
matching existing objects, and never deletes source objects. Reconcile its
counts and checksums in the staging runbook.
After both live steps, `verify-object-references.mjs` scans the migrated business
fields and fails unless every signed proxy URL has the expected tenant prefix,
signature shape, and a successful matching `targetKey` in the object manifest.

Examples:

```sh
node scripts/migration/migrate.mjs --dry-run
DRY_RUN=false SOURCE_DATABASE_URL=... TARGET_DATABASE_URL=... TARGET_TENANT_ID=42 \
  FILE_BASE_URL=https://api.example.test FILE_PROXY_SIGNING_SECRET=... \
  node scripts/migration/migrate.mjs
TARGET_DATABASE_URL=... TARGET_TENANT_ID=42 MIGRATION_OBJECT_MANIFEST=... \
  node scripts/migration/verify-object-references.mjs
```
