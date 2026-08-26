# Release Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task with review checkpoints.

**Goal:** Close tenant self-registration, make development-safe production deployment with deterministic image rollback, unify MIT licensing, and complete the agreed CI, documentation, and bundle hardening.

**Architecture:** Keep the existing NestJS/Prisma tenant and RBAC boundaries intact. Remove only the public registration surface, make Compose backend/frontend images explicitly release-tagged, and isolate deployment/rollback state in ignored files on the deployment host. Update CI and docs to reflect the existing SystemMenu grant model without deleting legacy schema.

**Tech Stack:** NestJS 11, Prisma 7, Vue 3, Vite 8, Docker Compose, GitHub Actions, Node test runner, Jest.

## Global Constraints

- Tenant accounts are provisioned by operations; no public self-registration is exposed.
- `main` remains the development/testing branch; production is manually dispatched until a release branch/tag process is introduced.
- Rollback is application-image-only and never deletes PostgreSQL/Redis/MinIO/observability volumes or reverses additive migrations.
- The repository license is MIT; historical audit enum values and database migrations remain compatible.
- Full observability remains opt-in and basic mode behavior must not regress.

### Task 1: Remove public registration and its frontend client path

**Files:**
- Modify: `backend/src/domains/auth/auth.controller.ts`
- Modify: `backend/src/domains/auth/auth.service.ts`
- Modify: `backend/src/domains/auth/auth.service.spec.ts`
- Create: `backend/src/domains/auth/auth.controller.spec.ts`
- Modify: `frontend/src/api/auth.ts`
- Modify: `frontend/src/store/modules/auth/index.ts`
- Modify: `frontend/src/types/api/auth.api.ts`
- Modify: `frontend/src/types/api/index.ts`

**Interfaces:**
- Produces no public `AuthController.register` method and no frontend `register` API/store export.
- Preserves `UsersService.create` for authenticated administration and `LoginLogType.REGISTER` for historical records.

- [ ] **Step 1: Write the failing regression test**

Add a controller unit test that constructs `AuthController` with typed stubs and asserts `typeof controller.register === 'undefined'`; also assert the remaining public methods are login, refresh, public-key, and authenticated logout/me methods.

- [ ] **Step 2: Run the focused test and verify it fails**

Run from `backend`: `./node_modules/.bin/jest --runInBand src/domains/auth/auth.controller.spec.ts`.
Expected: FAIL because the current controller still defines `register`.

- [ ] **Step 3: Remove the public route and dead client path**

Delete the controller method and its `CreateUserDto` import. Remove `AuthService.register) and only its now-unused imports/branches. Remove `register` from the frontend API, auth store action/import, and `RegisterParams`/`AuthApi.Register` type exports. Do not remove the database enum value or login-log UI type.

- [ ] **Step 4: Run focused and type tests**

```bash
cd backend && ./node_modules/.bin/jest --runInBand src/domains/auth/auth.controller.spec.ts src/domains/auth/auth.service.spec.ts
cd ../frontend && ./node_modules/.bin/vue-tsc --noEmit
```

Expected: PASS with no `/auth/register` client references.

- [ ] **Step 5: Commit**

```bash
git add backend/src/domains/auth frontend/src/api/auth.ts frontend/src/store/modules/auth/index.ts frontend/src/types/api
git commit -m "security: close tenant self-registration"
```

### Task 2: Add immutable Compose image tags and release state helpers

**Files:**
- Modify: `docker-compose.yaml`
- Modify: `.gitignore`
- Create: `scripts/deploy-production.sh`
- Create: `scripts/rollback-production.sh`
- Create: `scripts/verify-deployment-contract.test.mjs`
- Modify: `package.json`

**Interfaces:**
- Compose consumes `IMAGE_TAG` and resolves `platform-backend:${IMAGE_TAG:-local}` and `platform-frontend:${IMAGE_TAG:-local}`.
- `scripts/deploy-production.sh) consumes `DEPLOY_REF`, `TARGET_DIR`, and optional `IMAGE_TAG`; it writes `<TARGET_DIR>/.deploy/current-release` only after a healthy deployment.
- `scripts/rollback-production.sh [release-tag]` restores a recorded or explicitly supplied release tag.

- [ ] **Step 1: Write deployment contract tests**

Test that Compose declares explicit backend/frontend image templates, `.gitignore` ignores `.deploy/`, the deploy script captures a prior release before updating state, and the rollback script uses `--no-build --no-deps` and never `down -v`.

- [ ] **Step 2: Run the contract test and verify it fails**

Run from repository root: `node --test scripts/verify-deployment-contract.test.mjs`.
Expected: FAIL because the image/state/script contract does not exist.

- [ ] **Step 3: Add explicit image tags and deployment scripts**

Add `image: platform-backend:${IMAGE_TAG:-local}` and `image: platform-frontend:${IMAGE_TAG:-local}` beside the existing build definitions. Ignore `.deploy/`.

Implement `deploy-production.sh) with these phases: fetch and validate `origin/${DEPLOY_REF:-main}`; detached checkout; compute `<short-sha>-<utc-timestamp>`; read the previous state; build and migrate with `IMAGE_TAG=<release>`; start with `--no-build); poll `/health/ready); atomically write state only after success. On health failure stop only backend/frontend and restart the validated previous tag with `--no-build --no-deps`. If no previous tag exists, fail with an actionable manual-recovery message. Never delete volumes.

Implement `rollback-production.sh) to validate the target image exists, start only backend/frontend with the selected tag, poll `/health/ready), then atomically update `.deploy/current-release`.

- [ ] **Step 4: Run contract and shell syntax checks**

```bash
node --test scripts/verify-deployment-contract.test.mjs
bash -n scripts/deploy-production.sh scripts/rollback-production.sh
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.yaml .gitignore scripts package.json
git commit -m "ops: add immutable release rollback tooling"
```

### Task 3: Make production deployment manual and document rollback

**Files:**
- Modify: `.github/workflows/deploy-production.yml`
- Modify: `docs/observability/rollback.md`
- Modify: `README.md`
- Modify: `scripts/verify-deployment-contract.test.mjs`

**Interfaces:**
- Workflow dispatch input `deploy_ref` defaults to `main) and passes `DEPLOY_REF) to the remote host.
- Runbook documents automatic failure recovery and `bash scripts/rollback-production.sh <release-tag>`.

- [ ] **Step 1: Add workflow contract assertions**

Assert production has no `push` trigger, defines `workflow_dispatch` with `deploy_ref` default `main`, and invokes `scripts/deploy-production.sh`.

- [ ] **Step 2: Run the contract test and verify it fails**

Run: `node --test scripts/verify-deployment-contract.test.mjs`.
Expected: FAIL because the workflow still listens to `master) and embeds the old best-effort tagging path.

- [ ] **Step 3: Update workflow and runbook**

Replace the production `push` trigger with manual dispatch. Keep environment approval and SSH secrets. Pass `TARGET_DIR`, `REPO_URL), and `DEPLOY_REF) to the remote host, invoke the checked-in deploy script, and remove the invalid `docker tag "$img") loop.

Document release-state location, previous-tag restoration, health-check behavior, manual rollback, and the invariant that migrations/volumes are not reversed. State that production is manually operated during development/testing.

- [ ] **Step 4: Run static checks**

```bash
node --test scripts/verify-deployment-contract.test.mjs scripts/verify-observability-docs.test.mjs
git diff --check
```

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/deploy-production.yml docs/observability/rollback.md README.md scripts/verify-deployment-contract.test.mjs
git commit -m "ops: make production deployment manual and reversible"
```

### Task 4: Unify MIT licensing

**Files:**
- Create: `LICENSE`
- Modify: `README.md`
- Modify: `package.json`
- Modify: `backend/package.json`
- Create: `scripts/verify-license.test.mjs`

- [ ] **Step 1: Add standard MIT license and metadata**

Create `LICENSE) with the standard MIT text and copyright holder `Platform Template contributors`. Add `"license": "MIT"` to the root package and change backend `ISC` to `MIT). State MIT in README.

- [ ] **Step 2: Add and run license consistency test**

Assert `LICENSE) contains `Permission is hereby granted, free of charge` and no tracked package declares `ISC`.

Run: `node --test scripts/verify-license.test.mjs`.

- [ ] **Step 3: Commit**

```bash
git add LICENSE README.md package.json backend/package.json scripts/verify-license.test.mjs
git commit -m "chore: standardize project license to MIT"
```

### Task 5: Correct local bootstrap and canonical menu documentation

**Files:**
- Modify: `README.md`
- Modify: `docs/add-module.md`
- Modify: `scripts/generate-module.mjs`
- Modify: `scripts/generate-module.test.mjs`
- Modify: `start-local.sh`
- Modify: `start-local.ps1`

- [ ] **Step 1: Update generator tests first**

Add assertions that generated next steps mention `SystemMenu), `TenantMenuGrant), and `RoleMenuGrant), and do not instruct adding a `Menu` row. Add a static assertion that quick-start explains required local credentials.

- [ ] **Step 2: Run focused tests and verify the new assertions fail**

Run: `node --test scripts/generate-module.test.mjs`.
Expected: FAIL against the current legacy-menu output.

- [ ] **Step 3: Update docs and startup help**

Change generator output and docs to use the platform system-menu catalog and tenant/role grant APIs. Update README to make `start-local.sh)/PowerShell the preferred path and explicitly require `MINIO_ROOT_USER)/`MINIO_ROOT_PASSWORD) for direct Compose. Make both scripts print the required local environment setup before `compose config).

- [ ] **Step 4: Run focused tests and commit**

```bash
node --test scripts/generate-module.test.mjs
bash -n start-local.sh
git add README.md docs/add-module.md scripts/generate-module.mjs scripts/generate-module.test.mjs start-local.sh start-local.ps1
git commit -m "docs: align bootstrap and system menu guidance"
```

### Task 6: Make CI validate migrations and tenant isolation explicitly

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `backend/package.json`
- Modify: `scripts/verify-deployment-contract.test.mjs`

- [ ] **Step 1: Add CI contract assertions**

Assert the workflow contains `prisma migrate deploy), does not use `prisma db push), and includes `src/infrastructure/prisma/tenant-isolation.integration.spec.ts) in a named Jest invocation.

- [ ] **Step 2: Run the contract test and verify it fails**

Run: `node --test scripts/verify-deployment-contract.test.mjs`.
Expected: FAIL because CI currently uses `db push) and relies on broad test discovery.

- [ ] **Step 3: Update CI commands**

Replace `pnpm prisma db push` with `pnpm prisma migrate deploy). Add a named backend step with `CI: "true"), the test database URL, and `pnpm jest --runInBand src/infrastructure/prisma/tenant-isolation.integration.spec.ts). Add a backend package script `test:tenant-isolation) for local parity.

- [ ] **Step 4: Run local validation and commit**

Run the focused Jest suite outside CI to confirm it skips without a database, run the contract test, then commit the workflow and package-script changes.

### Task 7: Split frontend vendor chunks without changing route behavior

**Files:**
- Modify: `frontend/vite.config.ts`
- Create: `frontend/src/build/bundle-chunks.ts`
- Create: `frontend/src/build/bundle-contract.test.mjs`

- [ ] **Step 1: Write the build configuration test**

Test that representative module IDs map to `naive-vendor), `xlsx-vendor), `tinymce-vendor), and `faro-vendor), while unrelated IDs return `undefined).

- [ ] **Step 2: Run the focused test and verify it fails**

Run: `node --experimental-strip-types frontend/src/build/bundle-contract.test.mjs).
Expected: FAIL because the resolver is currently inline and only handles TinyMCE.

- [ ] **Step 3: Implement the minimal chunk split**

Export a named resolver from `bundle-chunks.ts), import it from Vite, and match `naive-ui), `xlsx), TinyMCE, and both Faro packages. Do not alter routes or observability mode logic.

- [ ] **Step 4: Build and inspect output**

```bash
node --experimental-strip-types frontend/src/build/bundle-contract.test.mjs
cd frontend && ./node_modules/.bin/vue-tsc && ./node_modules/.bin/vite build --mode production
```

Expected: PASS with named vendor chunks and no type errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/vite.config.ts frontend/src/build
git commit -m "perf: split frontend vendor bundles"
```

### Task 8: Run the complete regression suite and review the diff

**Files:** Existing project test/build files; no intentional source changes.

- [ ] **Step 1: Run backend build and tests**

```bash
cd backend
./node_modules/.bin/nest build
./node_modules/.bin/jest --runInBand --passWithNoTests
```

- [ ] **Step 2: Run frontend build and focused tests**

```bash
cd frontend
./node_modules/.bin/vue-tsc
./node_modules/.bin/vite build --mode production
```

Run the existing root Node tests covering generator, tenant, platform permissions, token refresh, observability, and table utilities.

- [ ] **Step 3: Run static contracts and inspect changes**

```bash
cd ..
node --test scripts/*.test.mjs
git diff --check
git grep -n '"license": "ISC"' -- ':!*.lock' || true
git grep -n '/auth/register\|AuthApi.Register\|RegisterParams' -- frontend backend || true
git status --short
```

Expected: all applicable tests pass; no active registration client or ISC metadata remains.

- [ ] **Step 4: Commit only concrete verification corrections**

If a regression is found, fix it in the owning task's files, rerun the focused test and complete suite, then commit with a focused message. Do not broaden scope during this final pass.


