# Tiered Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make five-container CRUD mode the default while retaining the complete 14-service observability stack behind an explicit full-mode Compose overlay.

**Architecture:** A shared `basic | full` mode contract controls Nest module registration, Vue routes/navigation, Faro startup, and Nginx proxy generation. Core logging and reliable operation/login auditing remain always on; access/error/metrics/alert/archive providers and their routes only exist in full mode. Compose is split into core, common observability, and environment-specific observability overlays without deleting Prisma models or migrations.

**Tech Stack:** NestJS 11, TypeScript 5.9, Vue 3, Vue Router 4, Pinia 3, Prisma 7, Docker Compose, Nginx, Node test runner, Jest 30.

## Global Constraints

- `OBSERVABILITY_MODE` and `VITE_OBSERVABILITY_MODE` accept exactly `basic` or `full`; both default to `basic`.
- Basic mode starts exactly `frontend`, `backend`, `db`, `redis`, and `minio`.
- Basic mode retains tenant/platform operation logs, login logs, request IDs, sanitization, structured stdout, reliable audit delivery, and the unified error response.
- Basic mode must not instantiate access/error/frontend-error/metrics HTTP/job/alert/archive/export/retention providers or register their HTTP routes.
- Full mode must retain all current observability behavior and all nine optional observability services.
- Do not delete Prisma models, migrations, existing data, Redis audit delivery, or critical audit outbox semantics.
- Observability infrastructure failure must never block the business API from starting.

---

### Task 1: Define the Basic/Full Mode Contract

**Files:**
- Create: `backend/src/common/observability/observability-mode.ts`
- Create: `backend/src/common/observability/observability-mode.spec.ts`
- Create: `frontend/src/observability/observability-mode.ts`
- Create: `frontend/src/observability/observability-mode.test.mjs`
- Modify: `frontend/src/vite-env.d.ts`
- Modify: `package.json`

**Interfaces:**
- Produces backend `ObservabilityMode`, `parseObservabilityMode(value?)`, `getObservabilityMode(env?)`, and `isFullObservabilityMode(env?)`.
- Produces frontend `ObservabilityMode`, `parseObservabilityMode(value?)`, `OBSERVABILITY_MODE`, `isFullObservabilityEnabled(mode?)`, and `isObservabilityPathAvailable(path, mode?)`.
- Later tasks consume these functions; neither implementation may read mutable environment state at module test time except when initializing the exported frontend constant.

- [ ] **Step 1: Write backend mode parsing tests**

```ts
import {
  getObservabilityMode,
  isFullObservabilityMode,
  parseObservabilityMode,
} from './observability-mode';

describe('observability mode', () => {
  it('defaults to basic', () => {
    expect(parseObservabilityMode(undefined)).toBe('basic');
    expect(getObservabilityMode({})).toBe('basic');
  });

  it.each(['basic', 'full'] as const)('accepts %s', (mode) => {
    expect(parseObservabilityMode(mode)).toBe(mode);
  });

  it('rejects unsupported values', () => {
    expect(() => parseObservabilityMode('enabled')).toThrow(/OBSERVABILITY_MODE/);
  });

  it('reports full mode from an explicit environment', () => {
    expect(isFullObservabilityMode({ OBSERVABILITY_MODE: 'full' })).toBe(true);
    expect(isFullObservabilityMode({ OBSERVABILITY_MODE: 'basic' })).toBe(false);
  });
});
```

- [ ] **Step 2: Run the backend test and verify it fails**

Run: `cd backend && pnpm jest --runInBand src/common/observability/observability-mode.spec.ts`

Expected: FAIL because `observability-mode.ts` does not exist.

- [ ] **Step 3: Implement the backend contract**

```ts
export type ObservabilityMode = 'basic' | 'full';
type Environment = Record<string, string | undefined>;

export function parseObservabilityMode(value: string | undefined): ObservabilityMode {
  const normalized = value?.trim().toLowerCase() || 'basic';
  if (normalized === 'basic' || normalized === 'full') return normalized;
  throw new Error('OBSERVABILITY_MODE 必须是 basic 或 full');
}

export function getObservabilityMode(env: Environment = process.env): ObservabilityMode {
  return parseObservabilityMode(env.OBSERVABILITY_MODE);
}

export function isFullObservabilityMode(env: Environment = process.env): boolean {
  return getObservabilityMode(env) === 'full';
}
```

- [ ] **Step 4: Write frontend mode and path-policy tests**

Test `parseObservabilityMode`, `isFullObservabilityEnabled`, and these exact path expectations:

```js
assert.equal(isObservabilityPathAvailable('/system/logs', 'basic'), true)
assert.equal(isObservabilityPathAvailable('/system/logs/operations', 'basic'), true)
assert.equal(isObservabilityPathAvailable('/system/logs/logins', 'basic'), true)
assert.equal(isObservabilityPathAvailable('/system/logs/errors', 'basic'), false)
assert.equal(isObservabilityPathAvailable('/platform/logs/operations', 'basic'), true)
assert.equal(isObservabilityPathAvailable('/platform/logs/archives', 'basic'), false)
assert.equal(isObservabilityPathAvailable('/system/logs/errors', 'full'), true)
```

- [ ] **Step 5: Run the frontend test and verify it fails**

Run: `node --experimental-strip-types frontend/src/observability/observability-mode.test.mjs`

Expected: FAIL because `observability-mode.ts` does not exist.

- [ ] **Step 6: Implement the frontend contract and type declaration**

Implement the same strict parser, export `OBSERVABILITY_MODE` from `import.meta.env.VITE_OBSERVABILITY_MODE`, and define basic allowed log paths as `/system/logs`, `/system/logs/operations`, `/system/logs/logins`, `/platform/logs/operations`, and `/platform/logs/logins`. Non-log paths always remain available. Add this declaration to `vite-env.d.ts`:

```ts
readonly VITE_OBSERVABILITY_MODE?: 'basic' | 'full'
```

Add root script:

```json
"test:observability-mode": "node --experimental-strip-types frontend/src/observability/observability-mode.test.mjs"
```

- [ ] **Step 7: Run both tests and commit**

Run: `cd backend && pnpm jest --runInBand src/common/observability/observability-mode.spec.ts`

Run: `cd .. && pnpm test:observability-mode`

Expected: PASS.

```bash
git add backend/src/common/observability/observability-mode.ts backend/src/common/observability/observability-mode.spec.ts frontend/src/observability/observability-mode.ts frontend/src/observability/observability-mode.test.mjs frontend/src/vite-env.d.ts package.json
git commit -m "feat: add tiered observability mode contract"
```

---

### Task 2: Separate Always-On Logging from Full HTTP Metrics and Error Persistence

**Files:**
- Create: `backend/src/common/observability/core-exception.filter.ts`
- Create: `backend/src/common/observability/core-exception.filter.spec.ts`
- Create: `backend/src/common/observability/observability-http.module.ts`
- Modify: `backend/src/common/observability/observability-core.module.ts`
- Modify: `backend/src/common/observability/global-exception.filter.ts`
- Modify: `backend/src/main.ts`
- Modify: `backend/src/app.module.ts`
- Modify: `backend/src/app.module.spec.ts`

**Interfaces:**
- Produces `CoreExceptionFilter`, which depends only on `RequestContextService` and `StructuredLoggerService`.
- `ObservabilityCoreModule` continues exporting request context, sanitizer, logger, audit delivery, audit helpers, `MetricsService`, and the Prometheus registry because reliable audit code consumes the in-memory counters.
- `ObservabilityHttpModule` exclusively owns `MetricsController` and the `APP_INTERCEPTOR` binding for `HttpMetricsInterceptor`.
- `AppModule` imports `ObservabilityHttpModule` only in full mode.
- `main.ts` installs `CoreExceptionFilter` in basic mode and the existing persisted `GlobalExceptionFilter` in full mode.

- [ ] **Step 1: Write the core exception filter test**

Use the existing `global-exception.filter.spec.ts` host/response pattern and assert that a thrown `Error('database detail')` produces status 500, response message `服务器内部错误`, a request ID, and one structured logger error call. Construct the filter with only request-context and logger mocks; there must be no metrics or Prisma error-log mock.

- [ ] **Step 2: Run the new filter test and verify it fails**

Run: `cd backend && pnpm jest --runInBand src/common/observability/core-exception.filter.spec.ts`

Expected: FAIL because `CoreExceptionFilter` does not exist.

- [ ] **Step 3: Implement `CoreExceptionFilter` and share pure formatting helpers**

Move reusable exception classification, client message, request path, status normalization, and response construction into exported pure helpers in `global-exception.filter.ts`. Implement `CoreExceptionFilter.catch()` with this flow:

```ts
const event = buildExceptionEvent(exception, request, this.requestContext.get());
this.logger.error(event);
writeExceptionResponse(response, event);
```

Do not inject or call `ApiErrorLogService` or `MetricsService` from the core filter. Keep `GlobalExceptionFilter` behavior unchanged by making it call the same helpers before persistence, metrics, and logging.

- [ ] **Step 4: Move HTTP metrics registration out of `ObservabilityCoreModule`**

Keep the `Registry`, `MetricsService`, audit providers, and `OperationLogInterceptor` in the global core module. Create:

```ts
@Module({
  imports: [ObservabilityCoreModule],
  controllers: [MetricsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: HttpMetricsInterceptor }],
})
export class ObservabilityHttpModule {}
```

Remove `MetricsController` and `HttpMetricsInterceptor` registration from `ObservabilityCoreModule`.

- [ ] **Step 5: Make `AppModule` mode-aware and select the exception filter at bootstrap**

Add a pure exported function for tests:

```ts
export function optionalObservabilityImports(mode: ObservabilityMode) {
  return mode === 'full' ? [ObservabilityHttpModule] : [];
}
```

Spread it into `AppModule.imports`. In `main.ts`, resolve `getObservabilityMode()` during runtime validation and install:

```ts
app.useGlobalFilters(
  mode === 'full'
    ? app.get(GlobalExceptionFilter)
    : app.get(CoreExceptionFilter),
);
```

Log the selected mode at startup. Ensure invalid mode fails before `NestFactory.create()`.

- [ ] **Step 6: Extend `app.module.spec.ts`**

Assert:

```ts
expect(optionalObservabilityImports('basic')).toEqual([]);
expect(optionalObservabilityImports('full')).toEqual([ObservabilityHttpModule]);
```

Compile `AppModule` with `OBSERVABILITY_MODE=basic`. Restore the original environment value in `afterEach`.

- [ ] **Step 7: Run focused and full backend tests**

Run: `cd backend && pnpm jest --runInBand src/common/observability/core-exception.filter.spec.ts src/common/observability/global-exception.filter.spec.ts src/common/observability/metrics.controller.spec.ts src/app.module.spec.ts`

Run: `pnpm build`

Expected: all tests and build PASS.

- [ ] **Step 8: Commit**

```bash
git add backend/src/common/observability/core-exception.filter.ts backend/src/common/observability/core-exception.filter.spec.ts backend/src/common/observability/observability-http.module.ts backend/src/common/observability/observability-core.module.ts backend/src/common/observability/global-exception.filter.ts backend/src/main.ts backend/src/app.module.ts backend/src/app.module.spec.ts
git commit -m "refactor: split core logging from full observability"
```

---

### Task 3: Split Basic Audit APIs from Full Log Management Providers

**Files:**
- Create: `backend/src/domains/system-logs/system-audit-logs.controller.ts`
- Create: `backend/src/domains/system-logs/full-system-logs.controller.ts`
- Create: `backend/src/domains/system-logs/system-logs-core.module.ts`
- Create: `backend/src/domains/system-logs/system-logs-full.module.ts`
- Modify: `backend/src/domains/system-logs/system-logs.module.ts`
- Modify: `backend/src/domains/system-logs/system-logs.controller.spec.ts`
- Delete: `backend/src/domains/system-logs/system-logs.controller.ts`
- Create: `backend/src/domains/platform-logs/platform-audit-logs.controller.ts`
- Create: `backend/src/domains/platform-logs/full-platform-logs.controller.ts`
- Create: `backend/src/domains/platform-logs/platform-logs-core.module.ts`
- Create: `backend/src/domains/platform-logs/platform-logs-full.module.ts`
- Modify: `backend/src/domains/platform-logs/platform-logs.module.ts`
- Modify: `backend/src/domains/platform-logs/platform-logs.controller.spec.ts`
- Delete: `backend/src/domains/platform-logs/platform-logs.controller.ts`
- Modify: `backend/src/main.ts`

**Interfaces:**
- `SystemLogsCoreModule` provides/exports `SystemLogsService` and `LoginSecurityLogService`, and registers only operation/login endpoints.
- `SystemLogsFullModule` imports and exports `SystemLogsCoreModule`, and exclusively registers all advanced system-log providers, controllers, the access interceptor, scheduler, and persisted `GlobalExceptionFilter`.
- `SystemLogsModule` is a compatibility wrapper that imports/exports exactly one selected module based on `getObservabilityMode()`.
- Platform log modules follow the same wrapper pattern and continue exporting `PlatformLoginLogService` and `PlatformLogsService` for `PlatformAuthModule`.

- [ ] **Step 1: Add controller boundary tests**

Update the controller specs to inspect Nest route metadata and assert:

```ts
expect(routes(SystemAuditLogsController)).toEqual([
  'operations', 'operations/:id', 'logins', 'logins/:id',
]);
expect(routes(FullSystemLogsController)).toContain('access');
expect(routes(PlatformAuditLogsController)).toEqual([
  'operations', 'operations/:id', 'logins', 'logins/:id',
]);
expect(routes(FullPlatformLogsController)).toContain('archives/:archiveId/restore/stage');
```

Also assert that no advanced controller is included by `systemLogsImports('basic')` or `platformLogsImports('basic')`.

- [ ] **Step 2: Run controller tests and verify they fail**

Run: `cd backend && pnpm jest --runInBand src/domains/system-logs/system-logs.controller.spec.ts src/domains/platform-logs/platform-logs.controller.spec.ts`

Expected: FAIL because the split controllers and selection helpers do not exist.

- [ ] **Step 3: Split tenant controllers without changing endpoint paths or permissions**

Move the four operation/login handlers to `SystemAuditLogsController`. Move access, errors, jobs, alerts, archives, restore, export, `parseErrorSource`, and `authenticatedUserId` to `FullSystemLogsController`. Both controllers keep `@Controller('system-logs')`, tenant guards, bearer auth, and their existing granular permission decorators.

Remove all `@Optional()` dependencies and `require*()` branches: the full controller receives `LogArchiveService`, `LogExportService`, `TenantContextService`, and `LogArchiveDownloadService` as required constructor parameters.

- [ ] **Step 4: Split tenant modules**

Implement the core module:

```ts
@Module({
  imports: [PrismaModule],
  controllers: [SystemAuditLogsController],
  providers: [SystemLogsService, LoginSecurityLogService],
  exports: [SystemLogsService, LoginSecurityLogService],
})
export class SystemLogsCoreModule {}
```

Move every other provider/controller and `APP_INTERCEPTOR: AccessLogInterceptor` from the old module into `SystemLogsFullModule`. Its imports are `SystemLogsCoreModule`, `PrismaModule`, and `MinioModule`; export the core module plus services consumed by platform logs and `GlobalExceptionFilter`.

Implement and export:

```ts
export function systemLogsImports(mode: ObservabilityMode) {
  return mode === 'full' ? [SystemLogsFullModule] : [SystemLogsCoreModule];
}
```

The compatibility `SystemLogsModule` imports and exports the selected module.

- [ ] **Step 5: Split platform controllers and modules**

Move operation/login handlers into `PlatformAuditLogsController`; move errors, alerts, archives, restore, and export into `FullPlatformLogsController`. Remove optional constructor dependencies from the full controller.

`PlatformLogsCoreModule` imports `PrismaModule` and `SystemLogsCoreModule`, registers the audit controller, platform login/service providers, and permission guard, and exports both services. `PlatformLogsFullModule` imports/exports the core module plus `SystemLogsFullModule` and registers only the advanced platform controller. Add `platformLogsImports(mode)` and the same compatibility-wrapper selection.

- [ ] **Step 6: Keep Swagger mode-consistent**

In `main.ts`, build the Swagger `include` list from the selected mode: core module classes in basic, wrapper/full module classes in full. Basic Swagger must not list advanced endpoints.

- [ ] **Step 7: Run focused tests, architecture tests, and build**

Run: `cd backend && pnpm jest --runInBand src/domains/system-logs/system-logs.controller.spec.ts src/domains/platform-logs/platform-logs.controller.spec.ts src/domains/auth/auth.service.spec.ts src/domains/platform-auth/platform-auth.service.spec.ts src/app.module.spec.ts`

Run: `pnpm test --runInBand`

Run: `pnpm build`

Expected: all tests and build PASS in basic mode. Then run the focused controller/module tests with `OBSERVABILITY_MODE=full` and expect PASS.

- [ ] **Step 8: Commit**

```bash
git add backend/src/domains/system-logs backend/src/domains/platform-logs backend/src/main.ts
git commit -m "refactor: load advanced log management only in full mode"
```

---

### Task 4: Make Vue Routes, Menus, and Faro Mode-Aware

**Files:**
- Create: `frontend/src/router/system-log-routes.ts`
- Modify: `frontend/src/router/platform-log-routes.ts`
- Modify: `frontend/src/router/index.ts`
- Modify: `frontend/src/utils/platform-navigation.ts`
- Modify: `frontend/src/utils/platform-navigation.test.mjs`
- Modify: `frontend/src/views/layout/index.vue`
- Modify: `frontend/src/views/platform/layout/index.vue`
- Modify: `frontend/src/views/system/logs/components/SystemLogNav.vue`
- Modify: `frontend/src/views/platform/logs/components/PlatformLogNav.vue`
- Modify: `frontend/src/main.ts`
- Modify: `frontend/src/utils/system-log-ui-security.test.mjs`
- Modify: `frontend/src/observability/faro-config.test.mjs`

**Interfaces:**
- Produces `systemLogRoutes(mode)` and `platformLogRoutes(mode)`, both returning `RouteRecordRaw[]`.
- Produces `platformHomeCandidates(mode)` and `platformNavigation(mode)`; existing consumers use `OBSERVABILITY_MODE` explicitly.
- Tenant database menus pass through `isObservabilityPathAvailable()` before rendering.
- Faro initialization requires both full mode and the existing URL/origin checks.

- [ ] **Step 1: Replace source-string route assertions with behavior tests**

Test exact basic/full results:

```js
assert.deepEqual(
  systemLogRoutes('basic').map(route => route.path),
  ['logs/operations', 'logs/logins'],
)
assert.ok(systemLogRoutes('full').some(route => route.path === 'logs/archives'))
assert.deepEqual(
  platformLogRoutes('basic').map(route => route.path),
  ['logs/operations', 'logs/logins'],
)
assert.ok(platformLogRoutes('full').some(route => route.path === 'logs/errors'))
```

Test that basic platform navigation has only audit/login log children and full navigation retains all five current children. Test that the tenant menu filter rejects `/system/logs/errors` in basic.

- [ ] **Step 2: Run frontend tests and verify they fail**

Run: `node --experimental-strip-types frontend/src/utils/system-log-ui-security.test.mjs`

Run: `node --experimental-strip-types frontend/src/utils/platform-navigation.test.mjs`

Expected: FAIL because the route/navigation factories do not exist.

- [ ] **Step 3: Extract tenant and platform log route factories**

Move all tenant log routes from `router/index.ts` into two readonly arrays in `system-log-routes.ts`: basic contains operations/logins; full-only contains overview/access/errors/jobs/alerts/archives and the `/system/logs` overview alias. Export `systemLogRoutes(mode)` returning new array instances.

Change `/system` redirect behavior so the log parent resolves to `/system/logs/operations` in basic and `/system/logs/overview` in full. Apply the same basic/full arrays in `platform-log-routes.ts`. Pass `OBSERVABILITY_MODE` when constructing the root router.

- [ ] **Step 4: Make navigation and server menus consistent with registered routes**

Replace `PLATFORM_NAVIGATION` construction with `platformNavigation(mode)` and keep an exported `PLATFORM_NAVIGATION = platformNavigation(OBSERVABILITY_MODE)` for existing components. Make `findFirstPlatformHome` consume `platformHomeCandidates(mode)` so a basic user never falls back to an unregistered advanced route.

In tenant layout `isVisibleMenu`, add:

```ts
&& isObservabilityPathAvailable(menu.path, OBSERVABILITY_MODE)
```

Use the mode-filtered navigation in both log nav components and platform layout. The basic system log nav must show only 操作审计 and 登录安全.

- [ ] **Step 5: Gate frontend error reporting and Faro**

Extend `resolveFrontendObservabilityPlan` input with `mode: ObservabilityMode`. Return both `installErrorReporting: false` and `initializeFaro: false` in basic mode. In `main.ts`, call `initializeFrontendObservability` only through the returned full-mode plan; do not send `/observability/frontend-errors` from a basic build.

- [ ] **Step 6: Run all frontend tests and both builds**

Run every `frontend/src/**/*.test.mjs` with Node's strip-types flag using the existing root scripts plus the new mode test.

Run: `cd frontend && VITE_OBSERVABILITY_MODE=basic VITE_FARO_ENABLED=false pnpm build`

Run: `VITE_OBSERVABILITY_MODE=full VITE_FARO_ENABLED=true VITE_FARO_URL=/collect/faro VITE_FARO_ALLOWED_ORIGINS=http://localhost pnpm build`

Expected: tests and both builds PASS.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/router frontend/src/utils frontend/src/views/layout/index.vue frontend/src/views/platform/layout/index.vue frontend/src/views/system/logs/components/SystemLogNav.vue frontend/src/views/platform/logs/components/PlatformLogNav.vue frontend/src/main.ts frontend/src/observability
git commit -m "feat: hide full observability routes in basic mode"
```

---

### Task 5: Split Core and Full Docker Compose Topologies

**Files:**
- Create: `docker-compose.observability.yaml`
- Create: `docker-compose.observability.production.yaml`
- Create: `docker-compose.observability.staging.yaml`
- Modify: `docker-compose.yaml`
- Modify: `docker-compose.production.yaml`
- Modify: `docker-compose.staging.yaml`
- Modify: `docker-compose.dev.yaml`
- Modify: `.env.example`
- Modify: `.github/workflows/deploy-production.yml`
- Modify: `.github/workflows/deploy-staging.yml`
- Modify: `scripts/verify-observability-config.test.mjs`
- Modify: `scripts/test-observability-stack.mjs`
- Modify: `scripts/test-observability-stack.test.mjs`

**Interfaces:**
- Core command: `docker compose -f docker-compose.yaml config --services` returns exactly five service names.
- Local full command adds `docker-compose.observability.yaml`.
- Production/staging full commands additionally add their matching observability security overlay after the normal environment overlay.
- Deployment workflows remain core by default and never introduce an optional service implicitly.

- [ ] **Step 1: Rewrite Compose verification tests first**

Add a helper that runs `docker compose ... config --services` with a complete non-secret test environment. Assert:

```js
assert.deepEqual(coreServices.sort(), ['backend', 'db', 'frontend', 'minio', 'redis'])
assert.deepEqual(fullServices.sort(), [
  'alloy', 'backend', 'cadvisor', 'db', 'frontend', 'grafana', 'loki', 'minio',
  'node-exporter', 'postgres-exporter', 'prometheus', 'redis', 'redis-exporter', 'tempo',
])
```

Update static image, volume, network, and secret checks to read the common and environment-specific observability files instead of the core file.

- [ ] **Step 2: Run Compose tests and verify they fail**

Run: `node --test scripts/verify-observability-config.test.mjs scripts/test-observability-stack.test.mjs`

Expected: FAIL because core still contains 14 services and optional files do not exist.

- [ ] **Step 3: Reduce the core Compose file to five services**

Move all nine observability service definitions, their persistent volumes, and `observability-net` out of `docker-compose.yaml`. Remove backend/frontend dependencies on Alloy/Grafana and remove their observability-network membership. Set:

```yaml
backend:
  environment:
    OBSERVABILITY_MODE: basic
    OTEL_ENABLED: "false"

frontend:
  build:
    args:
      VITE_OBSERVABILITY_MODE: basic
      VITE_FARO_ENABLED: "false"
  environment:
    OBSERVABILITY_MODE: basic
```

Keep PostgreSQL, Redis, MinIO, backend, frontend, their healthchecks, core volumes, and `app-net` unchanged.

- [ ] **Step 4: Create the common full overlay**

Copy the nine reviewed/pinned service definitions into `docker-compose.observability.yaml`, including healthchecks, memory limits, bounded logs, volumes, and internal network. Override core services to join `observability-net`; set backend `OBSERVABILITY_MODE=full`, `OTEL_ENABLED=true`, and OTLP endpoint; set frontend build/runtime mode to full and restore Faro/Grafana build arguments.

Do not add `depends_on: grafana` or `depends_on: alloy` to backend/frontend. Keep collector-to-storage dependencies inside the optional stack.

- [ ] **Step 5: Split production and staging observability overrides**

Leave only db/redis/minio/backend/frontend hardening in the existing production and staging files. Move Grafana credentials, webhook token, Faro origins, public Grafana URL, exporter credentials, storage constraints, and optional service port restrictions to the new environment-specific observability files.

Update `.env.example` with both mode variables and comments showing that Grafana/OTLP/Faro secrets are required only when the optional files are included.

- [ ] **Step 6: Keep automated deploys core by default**

Do not add optional files to the existing deploy workflows. Update workflow comments and deployment output to state `OBSERVABILITY_MODE=basic`. Full production deployment remains a documented explicit operator command, not an implicit CI behavior.

- [ ] **Step 7: Update stack acceptance scripts**

Make `validateStaticStack` accept separate core and observability Compose text. Require five core services and nine optional services in their respective files. Make runtime commands use both files when full acceptance is requested.

- [ ] **Step 8: Validate all Compose combinations and commit**

Run:

```bash
docker compose -f docker-compose.yaml config --services
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml config --services
docker compose -f docker-compose.yaml -f docker-compose.production.yaml config >/dev/null
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml config >/dev/null
docker compose -f docker-compose.yaml -f docker-compose.staging.yaml config >/dev/null
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.staging.yaml -f docker-compose.observability.staging.yaml config >/dev/null
node --test scripts/verify-observability-config.test.mjs scripts/test-observability-stack.test.mjs
```

Expected: all configs and tests PASS; first service listing has 5 entries and second has 14.

```bash
git add docker-compose*.yaml .env.example .github/workflows scripts/verify-observability-config.test.mjs scripts/test-observability-stack.mjs scripts/test-observability-stack.test.mjs
git commit -m "build: make full observability an optional compose overlay"
```

---

### Task 6: Generate Safe Basic or Full Nginx Locations at Container Startup

**Files:**
- Create: `frontend/docker-entrypoint.d/50-observability-locations.sh`
- Modify: `frontend/docker-entrypoint.d/40-faro-origin-map.sh`
- Modify: `frontend/nginx.conf`
- Modify: `frontend/Dockerfile`
- Modify: `scripts/verify-observability-config.test.mjs`

**Interfaces:**
- `OBSERVABILITY_MODE=basic` generates locations returning 404 for `/grafana`, `/grafana/`, and `/collect/faro` without upstream hostnames.
- `OBSERVABILITY_MODE=full` generates the current authenticated Grafana proxy and protected Faro receiver proxy.
- `OBSERVABILITY_LOCATIONS_OUTPUT` allows tests to write to a temporary file.
- Full proxies use Docker DNS through `resolver 127.0.0.11` and variable upstreams so missing observability containers cannot prevent Nginx startup.

- [ ] **Step 1: Add entrypoint generation tests**

Extend `verify-observability-config.test.mjs` to execute the new script twice. Basic output must contain three `return 404` locations and must not contain `grafana:3000` or `alloy:12347`. Full output must contain the existing method/origin/body-size protections plus:

```nginx
resolver 127.0.0.11 valid=10s ipv6=off;
set $grafana_upstream http://grafana:3000;
set $alloy_faro_upstream http://alloy:12347;
```

- [ ] **Step 2: Run the generator test and verify it fails**

Run: `node --test scripts/verify-observability-config.test.mjs`

Expected: FAIL because `50-observability-locations.sh` does not exist.

- [ ] **Step 3: Implement validated location generation**

The shell script must accept only `basic` or `full`, default to basic, create the output directory, write to a temporary sibling file, then atomically `mv` it into place. Reject any other value with a non-zero exit. Preserve the exact Faro origin validation in `40-faro-origin-map.sh`; in basic mode it may generate an empty safe map but must not require `FARO_ALLOWED_ORIGINS`.

- [ ] **Step 4: Replace static locations with an include**

Keep privacy-safe logging, SPA/API proxy, caching, and security headers in `nginx.conf`. Replace static Grafana/Faro blocks with:

```nginx
include /etc/nginx/generated/observability-locations.conf;
```

Copy and mark both entrypoint scripts executable in the frontend Docker image. Do not place the generated location file directly under `/etc/nginx/conf.d`, because location directives must be included inside the server block.

- [ ] **Step 5: Validate generated Nginx configurations**

Run the static Node test. Then use the frontend image or `nginx:alpine` with generated includes to run `nginx -t` once for basic and once for full while mapping `grafana` and `alloy` test hostnames. Expected: both configurations are valid; basic contains no upstream references.

- [ ] **Step 6: Commit**

```bash
git add frontend/docker-entrypoint.d frontend/nginx.conf frontend/Dockerfile scripts/verify-observability-config.test.mjs
git commit -m "feat: generate mode-aware observability proxies"
```

---

### Task 7: Update Documentation, Startup UX, and CI Coverage

**Files:**
- Modify: `README.md`
- Modify: `observability/README.md`
- Modify: `docs/observability/deployment.md`
- Modify: `docs/observability/rollback.md`
- Modify: `docs/observability/acceptance-evidence.md`
- Modify: `docs/observability/implementation-adr.md`
- Modify: `docs/add-module.md`
- Modify: `start-local.sh`
- Modify: `start-local.ps1`
- Modify: `.github/workflows/ci.yml`
- Modify: `scripts/verify-observability-docs.test.mjs`
- Modify: `package.json`

**Interfaces:**
- Default startup documentation and scripts use only the five-service core stack.
- Full local, staging, and production commands list every required Compose file in the correct order.
- CI checks mode contracts, route/navigation behavior, both Compose topologies, backend tests, and the basic frontend build.

- [ ] **Step 1: Update documentation-contract tests**

Require these literal commands in the documentation:

```bash
docker compose up -d
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml up -d
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml -f docker-compose.production.yaml -f docker-compose.observability.production.yaml up -d
```

Require explicit statements that basic is the default, has five services, advanced APIs return 404, and Prisma log data is retained.

- [ ] **Step 2: Run docs tests and verify they fail**

Run: `node --test scripts/verify-observability-docs.test.mjs`

Expected: FAIL because documentation still describes the full stack as default.

- [ ] **Step 3: Update README and observability runbooks**

Document the two modes, exact service lists, commands, required secrets, failure behavior, and rollback. Correct the stale domain count and frontend path examples. State that switching from full to basic stops new advanced log collection but does not remove advanced tables or historical rows.

- [ ] **Step 4: Keep local startup scripts on core mode**

Ensure both startup scripts call only `docker compose` with the core file and health-check only the five core services. Add a help message pointing to the full overlay command; do not silently start observability services. Preserve existing explicit reset behavior and destructive-action warnings.

- [ ] **Step 5: Expand CI checks**

After backend tests, add the focused backend mode/module tests. Before frontend build, run the frontend mode, navigation, Faro-config, and system-log UI tests with `node --experimental-strip-types`. Add Compose static tests with Docker Compose available on the GitHub runner. Build frontend explicitly with:

```yaml
env:
  VITE_OBSERVABILITY_MODE: basic
  VITE_FARO_ENABLED: "false"
```

Do not start the nine optional containers in ordinary CI.

- [ ] **Step 6: Add aggregate root scripts**

Add:

```json
"test:observability:static": "node --test scripts/verify-observability-config.test.mjs scripts/verify-observability-docs.test.mjs scripts/verify-grafana-assets.test.mjs scripts/test-observability-stack.test.mjs",
"test:frontend:observability": "node --experimental-strip-types frontend/src/observability/observability-mode.test.mjs && node --experimental-strip-types frontend/src/observability/faro-config.test.mjs && node --experimental-strip-types frontend/src/utils/platform-navigation.test.mjs && node --experimental-strip-types frontend/src/utils/system-log-ui-security.test.mjs"
```

- [ ] **Step 7: Run documentation and static acceptance tests**

Run: `pnpm test:observability:static`

Run: `pnpm test:frontend:observability`

Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add README.md observability/README.md docs/observability docs/add-module.md start-local.sh start-local.ps1 .github/workflows/ci.yml scripts/verify-observability-docs.test.mjs package.json
git commit -m "docs: document basic and full observability deployment"
```

---

### Task 8: Final Cross-Mode Verification

**Files:**
- Modify only files required to fix defects exposed by the commands below.

**Interfaces:**
- Produces a clean worktree whose basic and full static contracts match the approved design.

- [ ] **Step 1: Run backend validation**

```bash
cd backend
OBSERVABILITY_MODE=basic pnpm test --runInBand
OBSERVABILITY_MODE=basic pnpm build
OBSERVABILITY_MODE=full pnpm jest --runInBand src/common/observability src/domains/system-logs src/domains/platform-logs test/observability.e2e-spec.ts
OBSERVABILITY_MODE=full pnpm build
```

Expected: all commands PASS.

- [ ] **Step 2: Run frontend validation**

```bash
cd ..
pnpm test:frontend:observability
cd frontend
VITE_OBSERVABILITY_MODE=basic VITE_FARO_ENABLED=false pnpm build
VITE_OBSERVABILITY_MODE=full VITE_FARO_ENABLED=true VITE_FARO_URL=/collect/faro VITE_FARO_ALLOWED_ORIGINS=http://localhost pnpm build
```

Expected: all commands PASS.

- [ ] **Step 3: Run deployment validation**

```bash
cd ..
pnpm test:observability:static
docker compose -f docker-compose.yaml config --services
docker compose -f docker-compose.yaml -f docker-compose.observability.yaml config --services
git diff --check
git status --short
```

Expected: core lists 5 services, full lists 14, diff check is clean, and status contains only intentional final fixes.

- [ ] **Step 4: Review runtime boundaries manually**

Confirm from compiled module metadata and generated Nginx output that basic mode has no advanced controllers, access interceptor, retention scheduler, Grafana upstream, or Alloy upstream. Confirm full mode contains all of them. Confirm `backend/prisma/schema.prisma` and all migration directories are unchanged.

- [ ] **Step 5: Commit final fixes, if any**

If verification required source fixes, stage only those files and commit:

```bash
git commit -m "fix: complete tiered observability verification"
```

If no fixes were required, do not create an empty commit.

