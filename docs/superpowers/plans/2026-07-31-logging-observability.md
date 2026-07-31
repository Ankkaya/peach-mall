# Logging and Observability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the approved self-hosted, production-grade audit logging and Grafana observability system across the Vue frontend, NestJS backend, PostgreSQL/Redis/MinIO persistence, and Docker Compose deployment.

**Architecture:** Use two correlated channels. Management-grade audit, security, exception workflow, task, alert, and archive data is stored in PostgreSQL through tenant/platform-safe services; high-volume JSON logs, traces, metrics, and Faro events flow through Grafana Alloy to Loki, Tempo, Prometheus, and Grafana. `requestId` and W3C `traceId` connect both channels, while a shared sanitizer and bounded serialization policy applies everywhere.

**Tech Stack:** NestJS 11, Prisma 7/PostgreSQL 16, Redis 8, BullMQ, Pino, OpenTelemetry, Prometheus client, Vue 3/Vite, Grafana Faro, Grafana Alloy, Loki, Tempo, Prometheus, Grafana OSS, MinIO, Docker Compose.

## Global Constraints

- Target one Docker Compose host with up to 100,000 requests/day; do not introduce Kubernetes or multi-node clustering.
- Keep tenant, platform, system, and anonymous actor domains explicit and fail closed on missing tenant context.
- Never record passwords, tokens, Authorization/Cookie headers, secrets, credentials, private keys, certificates, file bodies, signed URLs, or configured personal-data fields.
- Return `X-Request-Id` on every HTTP response and propagate W3C `traceparent`; never use request IDs, trace IDs, user IDs, or raw URL IDs as Prometheus labels.
- PostgreSQL retention: audit/security 180 days, access 30 days, errors/tasks 90 days; MinIO audit archive one year; Loki 14 days; Tempo 7 days; Prometheus 30 days.
- Ordinary audit uses Redis durable delivery with PostgreSQL fallback; critical authorization, password, and cross-tenant actions use a transactional PostgreSQL outbox.
- Grafana, Loki, Tempo, Prometheus, and Alloy are self-hosted OSS; only Grafana and the rate-limited Faro endpoint may be exposed through Nginx.
- Preserve existing tenant isolation helpers, platform data boundary, API response envelope, permission guards, and current user-facing Chinese copy.
- Use TDD, keep migrations forward-only and additive before constraints are tightened, and make a focused commit after every task.

## Planned File Structure

Cross-cutting backend files live under `backend/src/common/observability/`; admin query/workflow APIs stay under `backend/src/domains/system-logs/`; platform-only APIs live under `backend/src/domains/platform-logs/`. Frontend log pages live under `frontend/src/views/system/logs/` and `frontend/src/views/platform/logs/`. Deployment assets live under top-level `observability/` so application images do not own Grafana configuration.

---

### Task 1: Request Context, Sanitization, and Structured Logger

**Files:**
- Modify: `backend/package.json`
- Modify: `backend/pnpm-lock.yaml`
- Modify: `backend/src/app.module.ts`
- Modify: `backend/src/main.ts`
- Create: `backend/src/common/observability/request-context.types.ts`
- Create: `backend/src/common/observability/request-context.service.ts`
- Create: `backend/src/common/observability/request-context.middleware.ts`
- Create: `backend/src/common/observability/sensitive-data-sanitizer.ts`
- Create: `backend/src/common/observability/bounded-json.ts`
- Create: `backend/src/common/observability/structured-logger.service.ts`
- Create: `backend/src/common/observability/observability-core.module.ts`
- Test: `backend/src/common/observability/request-context.middleware.spec.ts`
- Test: `backend/src/common/observability/sensitive-data-sanitizer.spec.ts`
- Test: `backend/src/common/observability/bounded-json.spec.ts`

**Interfaces:**
- Produces: `RequestContextData`, `RequestContextService.run(data, callback)`, `RequestContextService.get()`, `SensitiveDataSanitizer.sanitize(value)`, and `boundedJson(value, maxBytes)`.
- Produces: `StructuredLoggerService` implementing Nest `LoggerService` and emitting JSON with context IDs.

- [ ] **Step 1: Install the backend foundation dependencies**

Run:

```bash
cd backend
pnpm add nestjs-pino pino pino-http bullmq ioredis prom-client @opentelemetry/api @opentelemetry/sdk-node @opentelemetry/sdk-logs @opentelemetry/auto-instrumentations-node @opentelemetry/exporter-trace-otlp-http @opentelemetry/exporter-metrics-otlp-http @opentelemetry/exporter-logs-otlp-http
```

Expected: `package.json` and `pnpm-lock.yaml` contain the named packages and `pnpm install --frozen-lockfile` succeeds.

- [ ] **Step 2: Write failing context and sanitizer tests**

Add tests asserting these exact contracts:

```ts
expect(service.get()).toEqual(expect.objectContaining({
  requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  actorDomain: 'ANONYMOUS',
}));
expect(response.setHeader).toHaveBeenCalledWith('X-Request-Id', expect.any(String));
expect(sanitizer.sanitize({
  password: 'canary-password',
  nested: [{ apiKey: 'canary-key', safe: 'ok' }],
  headers: { authorization: 'Bearer canary-token' },
})).toEqual({
  password: '[REDACTED]',
  nested: [{ apiKey: '[REDACTED]', safe: 'ok' }],
  headers: { authorization: '[REDACTED]' },
});
```

- [ ] **Step 3: Run the focused tests and verify failure**

Run:

```bash
cd backend
pnpm exec jest --runInBand src/common/observability/request-context.middleware.spec.ts src/common/observability/sensitive-data-sanitizer.spec.ts src/common/observability/bounded-json.spec.ts
```

Expected: FAIL because the observability files do not exist.

- [ ] **Step 4: Implement the context, sanitizer, serializer, and logger**

Use these stable types:

```ts
export type ActorDomain = 'TENANT' | 'PLATFORM' | 'SYSTEM' | 'ANONYMOUS';

export interface RequestContextData {
  requestId: string;
  traceId?: string;
  spanId?: string;
  actorDomain: ActorDomain;
  tenantId?: number;
  userId?: number;
  username?: string;
  application: string;
  environment: string;
  version: string;
  instanceId: string;
}

export interface BoundedJsonResult {
  text?: string;
  value?: unknown;
  truncated: boolean;
  originalBytes: number;
}
```

Accept an incoming `X-Request-Id` only when it matches `^[A-Za-z0-9_.:-]{1,128}$`; otherwise generate `randomUUID()`. Sanitize keys case-insensitively using the approved field registry, preserve arrays, replace circular references with `[Circular]`, stringify BigInt as decimal text, summarize Buffer values, strip control characters, and enforce byte length rather than JavaScript character count.

- [ ] **Step 5: Register the module and Nest logger**

Import `ObservabilityCoreModule` before domain modules, apply `RequestContextMiddleware` before `TenantMiddleware`, and bootstrap Nest with the structured logger:

```ts
const app = await NestFactory.create(AppModule, {
  bufferLogs: true,
  rawBody: true,
});
app.useLogger(app.get(StructuredLoggerService));
app.flushLogs();
```

- [ ] **Step 6: Run tests, build, and scan for canary leakage**

Run:

```bash
cd backend
pnpm exec jest --runInBand src/common/observability
pnpm build
rg -n 'canary-password|canary-key|canary-token' dist && exit 1 || true
```

Expected: tests and build PASS; the scan prints no secret.

- [ ] **Step 7: Commit**

```bash
git add backend/package.json backend/pnpm-lock.yaml backend/src/common/observability backend/src/app.module.ts backend/src/main.ts
git commit -m "feat: add structured request logging foundation"
```

---

### Task 2: OpenTelemetry and Prometheus Instrumentation

**Files:**
- Create: `backend/src/telemetry.ts`
- Create: `backend/src/common/observability/telemetry.config.ts`
- Create: `backend/src/common/observability/metrics.service.ts`
- Create: `backend/src/common/observability/metrics.controller.ts`
- Modify: `backend/src/common/observability/observability-core.module.ts`
- Modify: `backend/src/main.ts`
- Modify: `backend/.env.development`
- Create: `backend/.env.staging`
- Create: `backend/.env.production`
- Test: `backend/src/common/observability/metrics.service.spec.ts`
- Test: `backend/src/common/observability/telemetry.config.spec.ts`

**Interfaces:**
- Consumes: `RequestContextService` and `StructuredLoggerService` from Task 1.
- Produces: `MetricsService.observeHttp()`, audit/job/alert counters, `/internal/metrics`, and an initialized OpenTelemetry SDK.

- [ ] **Step 1: Write failing configuration and cardinality tests**

```ts
expect(buildResourceAttributes(env)).toEqual(expect.objectContaining({
  'service.name': 'platform-template-backend',
  'deployment.environment': 'test',
}));
metrics.observeHttp({ method: 'GET', route: '/users/:id', statusCode: 200, durationMs: 12 });
expect(await register.metrics()).toContain('http_server_duration_ms');
expect(await register.metrics()).not.toContain('requestId');
```

- [ ] **Step 2: Run tests and verify failure**

Run `cd backend && pnpm exec jest --runInBand src/common/observability/metrics.service.spec.ts src/common/observability/telemetry.config.spec.ts`.

Expected: FAIL with missing telemetry and metrics modules.

- [ ] **Step 3: Initialize telemetry before Nest imports**

`backend/src/telemetry.ts` must construct the SDK only when `OTEL_ENABLED=true`, use batch processors, send OTLP HTTP to `OTEL_EXPORTER_OTLP_ENDPOINT`, and register HTTP, Express, PostgreSQL, Redis, and runtime instrumentation. Import it immediately after `../load-env` in `main.ts`.

Use bounded exporters:

```ts
export const TELEMETRY_DEFAULTS = {
  exportTimeoutMillis: 5_000,
  scheduledDelayMillis: 2_000,
  maxQueueSize: 2_048,
  maxExportBatchSize: 512,
} as const;
```

- [ ] **Step 4: Implement metrics without high-cardinality labels**

Expose histogram/counters with only `method`, normalized `route`, status class, module, action, job name, and bounded error class labels. Never label by user, tenant, IP, request ID, trace ID, raw URL, error message, or target ID.

- [ ] **Step 5: Protect and exclude the metrics endpoint**

Return Prometheus text from `/internal/metrics`, exclude it from access/audit interceptors, and require either the internal Docker network or `INTERNAL_METRICS_TOKEN` using a constant-time comparison when the endpoint is reached through a proxy.

- [ ] **Step 6: Run tests and build**

```bash
cd backend
pnpm exec jest --runInBand src/common/observability
pnpm build
```

Expected: PASS with no open handles after SDK shutdown hooks are exercised.

- [ ] **Step 7: Commit**

```bash
git add backend/src/telemetry.ts backend/src/common/observability backend/src/main.ts backend/.env.development backend/.env.staging backend/.env.production
git commit -m "feat: add telemetry and application metrics"
```

---

### Task 3: Additive Observability Schema and Migration

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20260731010000_add_observability_core/migration.sql`
- Modify: `backend/src/infrastructure/prisma/tenant-prisma.extension.ts`
- Modify: `backend/src/infrastructure/prisma/tenant-prisma.service.ts`
- Modify: `backend/src/infrastructure/prisma/platform-prisma.service.ts`
- Modify: `backend/src/infrastructure/prisma/tenant-relation-policy.ts`
- Test: `backend/src/infrastructure/prisma/observability-schema.spec.ts`
- Test: `backend/src/infrastructure/prisma/tenant-isolation.integration.spec.ts`

**Interfaces:**
- Produces: additive columns on existing logs and Prisma delegates for access, error, frontend error, job, alert, outbox, dead-letter, archive manifest, and retention-run records.

- [ ] **Step 1: Write failing schema and tenant-boundary tests**

Assert that tenant delegates always inject tenant scope and platform logs remain inaccessible through `TenantPrismaService`:

```ts
expect(tenantPrisma.apiAccessLog.findMany).toBeDefined();
expect(tenantPrisma.apiErrorLog.findMany).toBeDefined();
expect((tenantPrisma as any).platformLoginLog).toBeUndefined();
expect(tenantPrisma.withTenantData({ eventId: 'evt-1' })).toEqual(
  expect.objectContaining({ tenantId: 7 }),
);
```

- [ ] **Step 2: Run Prisma and Jest checks to verify failure**

```bash
cd backend
pnpm prisma validate
pnpm exec jest --runInBand src/infrastructure/prisma/observability-schema.spec.ts
```

Expected: Jest FAIL because delegates/models are absent; current schema validation remains PASS.

- [ ] **Step 3: Add enums and models with exact workflow states**

Use these stable enums:

```prisma
enum ActorDomain { TENANT PLATFORM SYSTEM ANONYMOUS }
enum LogProcessStatus { OPEN PROCESSING RESOLVED IGNORED }
enum AlertLifecycle { FIRING RESOLVED ACKNOWLEDGED }
enum DeliveryStatus { PENDING PROCESSING DELIVERED DEAD }
enum RetentionRunStatus { RUNNING SUCCEEDED FAILED }
```

Add all models approved in the design. Existing rows remain valid because new existing-table columns are nullable or have safe defaults. Add unique `eventId` where delivery must be idempotent and composite indexes beginning with `tenantId` and time for tenant tables.

- [ ] **Step 4: Create monthly API-access partition support**

The SQL migration creates `ApiAccessLog` as a PostgreSQL range-partitioned table on `createdAt`, uses composite Prisma identity `@@id([id, createdAt])` because PostgreSQL partitioned uniqueness must include the partition key, creates the current and next monthly partitions, and adds a default partition so deployment never fails at a month boundary. Add a tested SQL helper used by retention scheduling to create the next partition before the first day of each month.

- [ ] **Step 5: Regenerate Prisma and run migration in the test database**

```bash
cd backend
pnpm prisma:generate
pnpm prisma migrate deploy
pnpm exec jest --runInBand src/infrastructure/prisma/observability-schema.spec.ts src/infrastructure/prisma/tenant-isolation.integration.spec.ts
```

Expected: schema, migration, isolation, and delegate tests PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/prisma backend/src/infrastructure/prisma
git commit -m "feat: add observability persistence schema"
```

---

### Task 4: Semantic Audit Events, Diffing, and Reliable Delivery

**Files:**
- Create: `backend/src/common/observability/audit/audit.types.ts`
- Create: `backend/src/common/observability/audit/audit.decorator.ts`
- Create: `backend/src/common/observability/audit/audit-event.factory.ts`
- Create: `backend/src/common/observability/audit/json-diff.service.ts`
- Create: `backend/src/common/observability/audit/audit-delivery.service.ts`
- Create: `backend/src/common/observability/audit/audit.worker.ts`
- Create: `backend/src/common/observability/audit/audit-outbox.service.ts`
- Create: `backend/src/common/observability/audit/audit-outbox.dispatcher.ts`
- Modify: `backend/src/common/interceptors/operation-log.interceptor.ts`
- Modify: `backend/src/common/observability/observability-core.module.ts`
- Modify: `backend/src/infrastructure/redis/redis.module.ts`
- Test: `backend/src/common/observability/audit/audit-event.factory.spec.ts`
- Test: `backend/src/common/observability/audit/json-diff.service.spec.ts`
- Test: `backend/src/common/observability/audit/audit-delivery.service.spec.ts`
- Test: `backend/src/common/interceptors/operation-log.interceptor.spec.ts`

**Interfaces:**
- Produces: `@Audit(metadata)`, `AuditEnvelope`, `AuditDeliveryService.enqueue(event)`, `AuditOutboxService.append(tx, event)`, and idempotent worker persistence.

- [ ] **Step 1: Write failing semantic audit tests**

```ts
const metadata: AuditMetadata = {
  module: 'users',
  action: 'UPDATE',
  semanticAction: 'RESET_PASSWORD',
  targetType: 'user',
  targetId: 'params.id',
  captureDiff: false,
  critical: true,
};
expect(factory.create(input, metadata)).toEqual(expect.objectContaining({
  eventId: expect.any(String),
  semanticAction: 'RESET_PASSWORD',
  actorDomain: 'TENANT',
  requestId: 'request-1',
}));
```

Also test Redis queue success, direct PostgreSQL fallback, Redis retention when PostgreSQL is down, idempotent duplicate event IDs, retry exhaustion, dead-letter creation, and audit metrics.

- [ ] **Step 2: Run focused tests and verify failure**

Run `cd backend && pnpm exec jest --runInBand src/common/observability/audit src/common/interceptors/operation-log.interceptor.spec.ts`.

Expected: FAIL because the semantic pipeline does not exist.

- [ ] **Step 3: Implement stable audit contracts**

```ts
export interface AuditMetadata {
  module: string;
  action: LogAction;
  semanticAction: string;
  targetType: string;
  targetId?: string;
  captureDiff?: boolean;
  critical?: boolean;
  excludePaths?: string[];
}

export interface AuditEnvelope {
  eventId: string;
  actorDomain: ActorDomain;
  tenantId?: number;
  actorId?: number;
  username?: string;
  requestId: string;
  traceId?: string;
  module: string;
  action: LogAction;
  semanticAction: string;
  targetType: string;
  targetId?: string;
  success: boolean;
  beforeValue?: unknown;
  afterValue?: unknown;
  diff?: Record<string, { before: unknown; after: unknown }>;
  occurredAt: string;
}
```

The diff service emits leaf JSON paths, ignores configured paths, sanitizes before comparison, and returns a truncated marker after 16 KiB.

- [ ] **Step 4: Implement durable queue and fallback behavior**

Use BullMQ queue name `observability:audit`, exponential backoff beginning at 1 second, 8 attempts, and a deterministic `jobId=eventId`. Enable worker concurrency 5. Persist tenant events inside `TenantContextService.run({ tenantId }, callback)` through tenant-safe delegates and persist platform events through `PlatformPrismaService`. On Redis enqueue failure, attempt direct PostgreSQL write. Never serialize raw unbounded controller results into the queue.

- [ ] **Step 5: Replace fire-and-forget interceptor behavior**

The interceptor builds a bounded event after success/error, reads `@Audit` metadata using `Reflector`, excludes auth/files/log/health/metrics endpoints, records unknown errors as status 500, and awaits only durable acceptance—not final database persistence. Preserve the original controller result/error.

- [ ] **Step 6: Add outbox dispatcher**

`AuditOutboxService.append(transaction, envelope)` inserts `PENDING` in the same transaction as critical writes. A scheduled dispatcher atomically claims rows, calls `AuditDeliveryService.enqueue`, marks delivered, and uses event ID uniqueness to prevent duplicates.

- [ ] **Step 7: Run audit tests and build**

```bash
cd backend
pnpm exec jest --runInBand src/common/observability/audit src/common/interceptors/operation-log.interceptor.spec.ts
pnpm build
```

Expected: all delivery matrices and existing tenant/platform audit cases PASS.

- [ ] **Step 8: Commit**

```bash
git add backend/src/common/observability backend/src/common/interceptors backend/src/infrastructure/redis
git commit -m "feat: add reliable semantic audit pipeline"
```

---

### Task 5: Apply Critical Audit to Security-Sensitive Mutations

**Files:**
- Modify: `backend/src/domains/users/users.controller.ts`
- Modify: `backend/src/domains/users/users.service.ts`
- Modify: `backend/src/domains/roles/roles.controller.ts`
- Modify: `backend/src/domains/roles/roles.service.ts`
- Modify: `backend/src/domains/platform-accounts/platform-accounts.controller.ts`
- Modify: `backend/src/domains/platform-accounts/platform-accounts.service.ts`
- Modify: `backend/src/domains/saas/saas-tenants.controller.ts`
- Modify: `backend/src/domains/saas/saas-tenants.service.ts`
- Modify: `backend/src/domains/saas/tenant-admins.service.ts`
- Modify: `backend/src/domains/saas/saas-menus.controller.ts`
- Modify: `backend/src/domains/saas/saas-menus.service.ts`
- Test: corresponding existing `*.spec.ts` service tests

**Interfaces:**
- Consumes: `@Audit` and `AuditOutboxService.append(tx, event)` from Task 4.
- Produces: transactionally audited password, permission, role, platform account, tenant lifecycle, owner, menu grant, and cross-tenant mutations.

- [ ] **Step 1: Add failing tests for critical actions**

For each critical flow, assert that a business update and outbox insertion share one `$transaction`, and that an outbox failure rejects the business operation. Use these semantic actions exactly: `RESET_PASSWORD`, `ASSIGN_ROLES`, `UPDATE_ROLE_GRANTS`, `RESET_PLATFORM_PASSWORD`, `UPDATE_TENANT_STATUS`, `CHANGE_TENANT_OWNER`, `UPDATE_TENANT_MENU_GRANTS`, and `TENANT_BYPASS`.

- [ ] **Step 2: Run the affected service tests and verify failure**

```bash
cd backend
pnpm exec jest --runInBand src/domains/users src/domains/roles src/domains/platform-accounts src/domains/saas
```

Expected: new assertions FAIL because services do not append outbox events.

- [ ] **Step 3: Add controller metadata and transactional service writes**

Annotate controllers with stable modules/targets. Refactor only the affected service methods to accept transaction clients internally, read the allowed before-state, perform the write, derive a sanitized diff, and append the outbox before commit. Do not broaden platform bypass APIs or expose raw Prisma clients.

- [ ] **Step 4: Verify rollback and tenant isolation**

Add assertions that outbox rejection leaves password hashes, role grants, tenant status, ownership, and menu grants unchanged. Ensure tenant A can never emit an outbox row carrying tenant B.

- [ ] **Step 5: Run tests and build**

```bash
cd backend
pnpm exec jest --runInBand src/domains/users src/domains/roles src/domains/platform-accounts src/domains/saas src/infrastructure/prisma
pnpm build
```

- [ ] **Step 6: Commit**

```bash
git add backend/src/domains
git commit -m "feat: transactionally audit critical security actions"
```

---

### Task 6: Login and Platform Security Logs

**Files:**
- Modify: `backend/src/domains/auth/auth.service.ts`
- Modify: `backend/src/domains/auth/auth.controller.ts`
- Modify: `backend/src/domains/platform-auth/platform-auth.service.ts`
- Modify: `backend/src/domains/platform-auth/platform-auth.controller.ts`
- Create: `backend/src/domains/system-logs/login-security-log.service.ts`
- Create: `backend/src/domains/platform-logs/platform-login-log.service.ts`
- Create: `backend/src/domains/platform-logs/platform-logs.module.ts`
- Test: `backend/src/domains/auth/auth.service.spec.ts`
- Test: `backend/src/domains/platform-auth/platform-auth.service.spec.ts`
- Test: `backend/src/domains/platform-logs/platform-login-log.service.spec.ts`

**Interfaces:**
- Produces: complete tenant/platform login lifecycle logging and reusable services that never receive plaintext passwords or tokens.

- [ ] **Step 1: Add failing lifecycle tests**

Cover tenant and platform login success/failure, logout, registration, refresh, account lock, account unlock, disabled account, and invalid tenant. Assert `requestId`, actor domain, IP, User-Agent, success, event type, and safe reason; assert no DTO password or JWT reaches the logging mock.

- [ ] **Step 2: Run tests and verify failure**

Run `cd backend && pnpm exec jest --runInBand src/domains/auth src/domains/platform-auth src/domains/platform-logs`.

Expected: logout/register/platform event assertions FAIL.

- [ ] **Step 3: Centralize tenant security event writes**

Use a safe input type:

```ts
export interface LoginSecurityEventInput {
  type: LoginLogType;
  userId?: number;
  username?: string;
  success: boolean;
  reasonCode?: string;
  message?: string;
  ip?: string;
  userAgent?: string;
}
```

The service gets IDs from `RequestContextService`; callers pass only safe business fields. Logging failure follows the approved durable audit policy and never logs decrypted credentials.

- [ ] **Step 4: Implement isolated platform login logging**

Write `PlatformLoginLog` through `PlatformPrismaService`, add platform success/failure/logout events, and preserve the existing generic authentication error text to avoid username enumeration.

- [ ] **Step 5: Run tests and build**

```bash
cd backend
pnpm exec jest --runInBand src/domains/auth src/domains/platform-auth src/domains/platform-logs
pnpm build
```

- [ ] **Step 6: Commit**

```bash
git add backend/src/domains/auth backend/src/domains/platform-auth backend/src/domains/platform-logs backend/src/domains/system-logs/login-security-log.service.ts
git commit -m "feat: complete tenant and platform security logging"
```

---

### Task 7: Access, Error, Frontend Error, Job, and Alert Services

**Files:**
- Create: `backend/src/common/dto/paged-time-range.dto.ts`
- Create: `backend/src/common/observability/access-log.interceptor.ts`
- Create: `backend/src/common/observability/global-exception.filter.ts`
- Create: `backend/src/domains/system-logs/api-access-log.service.ts`
- Create: `backend/src/domains/system-logs/api-error-log.service.ts`
- Create: `backend/src/domains/system-logs/frontend-error-log.service.ts`
- Create: `backend/src/domains/system-logs/job-execution-log.service.ts`
- Create: `backend/src/domains/system-logs/alert-event.service.ts`
- Create: `backend/src/domains/system-logs/dto/query-access-log.dto.ts`
- Create: `backend/src/domains/system-logs/dto/query-error-log.dto.ts`
- Create: `backend/src/domains/system-logs/dto/update-error-status.dto.ts`
- Create: `backend/src/domains/system-logs/dto/frontend-error-event.dto.ts`
- Create: `backend/src/domains/system-logs/dto/query-job-log.dto.ts`
- Create: `backend/src/domains/system-logs/dto/query-alert.dto.ts`
- Create: `backend/src/domains/system-logs/dto/acknowledge-alert.dto.ts`
- Create: `backend/src/domains/system-logs/grafana-webhook.controller.ts`
- Modify: `backend/src/domains/system-logs/system-logs.module.ts`
- Modify: `backend/src/main.ts`
- Test: matching `*.spec.ts` files for the interceptor, filter, services, and webhook controller

**Interfaces:**
- Consumes: request context, sanitizer, bounded JSON, metrics, and new Prisma delegates.
- Produces: compact access records, aggregated backend/frontend errors, managed task executions, and idempotent Grafana alert lifecycle records.

- [ ] **Step 1: Write failing DTO boundary tests**

Assert `page >= 1`, `1 <= pageSize <= 100`, valid ISO timestamps, `startTime <= endTime`, and a maximum 31-day range. Assert default range is the preceding 24 hours. Reject unknown process states and strings over their documented maximum.

- [ ] **Step 2: Write failing access and unknown-exception tests**

```ts
expect(access).toEqual(expect.objectContaining({
  requestId: 'request-1',
  route: '/users/:id',
  method: 'GET',
  statusCode: 200,
  duration: expect.any(Number),
}));
expect(access).not.toHaveProperty('requestBody');
expect(clientResponse).toEqual(expect.objectContaining({
  code: 500,
  message: '服务器内部错误',
  requestId: 'request-1',
}));
expect(savedError.exceptionStack).toContain('Error: boom');
```

- [ ] **Step 3: Run tests and verify failure**

Run `cd backend && pnpm exec jest --runInBand src/common/observability src/domains/system-logs`.

Expected: new service/filter/interceptor tests FAIL.

- [ ] **Step 4: Implement compact access indexing**

Record normalized route, method, status, duration, actor domain, tenant/user IDs, IP, User-Agent, request ID, trace ID, start/end time, and slow flag. Exclude health, metrics, docs, Faro intake, and log-query endpoints. Persist asynchronously in batches; Loki receives the full sanitized JSON event.

- [ ] **Step 5: Replace the HTTP-only exception filter**

Catch `unknown`, normalize `HttpException` and non-HTTP errors, fingerprint with SHA-256 over exception class plus the first application stack frame, upsert counts/first/last occurrence, log the complete bounded stack, and return the existing API envelope plus `requestId`. Preserve 4xx validation messages; replace unknown 5xx messages with `服务器内部错误`.

- [ ] **Step 6: Implement frontend error aggregation**

Accept only an allowlisted payload:

```ts
export interface FrontendErrorEvent {
  fingerprint: string;
  message: string;
  stack?: string;
  route?: string;
  buildVersion: string;
  browser?: string;
  requestId?: string;
  traceId?: string;
  occurredAt: string;
}
```

Apply CORS/app-ID validation, 32 KiB body limit, per-IP/app rate limiting, sanitization, build-version validation, and fingerprint upsert. Never accept arbitrary user/context objects.

- [ ] **Step 7: Implement job and alert lifecycle services**

`JobExecutionLogService.run(name, trigger, handler)` records RUNNING, success/failure, attempt, result summary, and duration. Grafana webhook verifies `X-Observability-Webhook-Token` with `timingSafeEqual`, derives a stable fingerprint, handles FIRING/RESOLVED idempotently, and exposes acknowledgement only through authenticated admin APIs.

- [ ] **Step 8: Run tests and build**

```bash
cd backend
pnpm exec jest --runInBand src/common/observability src/domains/system-logs
pnpm build
```

- [ ] **Step 9: Commit**

```bash
git add backend/src/common backend/src/domains/system-logs backend/src/main.ts
git commit -m "feat: add managed access error task and alert logs"
```

---

### Task 8: Tenant and Platform Log Administration APIs

**Files:**
- Modify: `backend/src/domains/system-logs/system-logs.controller.ts`
- Modify: `backend/src/domains/system-logs/system-logs.service.ts`
- Modify: `backend/src/domains/system-logs/dto/query-operation-log.dto.ts`
- Modify: `backend/src/domains/system-logs/dto/query-login-log.dto.ts`
- Create: `backend/src/domains/platform-logs/platform-logs.controller.ts`
- Create: `backend/src/domains/platform-logs/platform-logs.service.ts`
- Modify: `backend/src/domains/platform-logs/platform-logs.module.ts`
- Modify: `backend/src/app.module.ts`
- Modify: `backend/src/main.ts`
- Modify: `backend/prisma/seed.ts`
- Test: `backend/src/domains/system-logs/system-logs.controller.spec.ts`
- Test: `backend/src/domains/system-logs/system-logs.service.spec.ts`
- Test: `backend/src/domains/platform-logs/platform-logs.controller.spec.ts`

**Interfaces:**
- Produces: tenant routes under `/system-logs/*` and platform routes under `/platform/logs/*` with independent permissions.

- [ ] **Step 1: Write failing authorization and query tests**

Cover operation, login, access, backend error, frontend error, job, alert, and archive listing; error status update; alert acknowledge; tenant boundary; platform boundary; max pagination; 31-day limit; stable `createdAt DESC, id DESC` ordering. Assert a tenant token receives 401/403 from every `/platform/logs/*` endpoint.

- [ ] **Step 2: Run tests and verify failure**

Run `cd backend && pnpm exec jest --runInBand src/domains/system-logs src/domains/platform-logs`.

Expected: FAIL for missing endpoints and permissions.

- [ ] **Step 3: Implement tenant log API contracts**

Use these route names:

```text
GET   /system-logs/operations
GET   /system-logs/logins
GET   /system-logs/access
GET   /system-logs/errors/backend
GET   /system-logs/errors/frontend
PATCH /system-logs/errors/:source/:id/status
GET   /system-logs/jobs
GET   /system-logs/alerts
PATCH /system-logs/alerts/:id/acknowledge
GET   /system-logs/archives
```

Return the established `{ list, total, page, pageSize }` data payload. Detail serializers expose sanitized structured fields and Grafana link parameters, never internal credentials or archive storage secrets.

- [ ] **Step 4: Implement platform-only contracts**

```text
GET /platform/logs/operations
GET /platform/logs/logins
GET /platform/logs/errors
GET /platform/logs/alerts
```

Use `PlatformJwtAuthGuard` and `PlatformPermissionsGuard`; do not reuse tenant guards or tenant Prisma delegates.

- [ ] **Step 5: Seed granular permissions with compatibility**

Seed all permission strings from design section 13. Existing `system:log:view` grants temporary read access through a compatibility check, while new seeds grant granular permissions to the built-in administrator role. Do not silently grant process, acknowledgement, export, or archive-management permissions.

- [ ] **Step 6: Run tests, seed idempotency check, and build**

```bash
cd backend
pnpm exec jest --runInBand src/domains/system-logs src/domains/platform-logs
pnpm prisma:seed
pnpm prisma:seed
pnpm build
```

Expected: tests/build PASS and two consecutive seeds make no duplicate menus or permissions.

- [ ] **Step 7: Commit**

```bash
git add backend/src/domains/system-logs backend/src/domains/platform-logs backend/src/app.module.ts backend/src/main.ts backend/prisma/seed.ts
git commit -m "feat: expose tenant and platform log administration APIs"
```

---

### Task 9: Retention, MinIO Archive, Restore, and Async Export

**Files:**
- Create: `backend/src/domains/system-logs/log-retention.service.ts`
- Create: `backend/src/domains/system-logs/log-archive.service.ts`
- Create: `backend/src/domains/system-logs/log-export.service.ts`
- Create: `backend/src/domains/system-logs/log-retention.scheduler.ts`
- Create: `backend/src/domains/system-logs/api-access-partition.service.ts`
- Create: `backend/src/domains/system-logs/dto/request-log-export.dto.ts`
- Create: `backend/src/domains/system-logs/dto/request-log-restore.dto.ts`
- Modify: `backend/src/domains/system-logs/system-logs.controller.ts`
- Modify: `backend/src/domains/system-logs/system-logs.module.ts`
- Modify: `backend/src/infrastructure/minio/minio.service.ts`
- Modify: `backend/src/infrastructure/redis/redis.service.ts`
- Test: matching archive, retention, export, partition, Redis lock, and MinIO tests

**Interfaces:**
- Produces: verified NDJSON.GZ archives, manifest lifecycle, restore-to-staging workflow, asynchronous export jobs, and retention scheduling.

- [ ] **Step 1: Write failing archive and lock tests**

Use a deterministic fixture of three sanitized audit rows. Assert gzip decompression returns three NDJSON lines, SHA-256 matches the manifest, a changed byte fails verification, MinIO failure prevents deletion, lock ownership prevents another worker from releasing the lock, and a failed restore never writes production tables.

- [ ] **Step 2: Run tests and verify failure**

Run `cd backend && pnpm exec jest --runInBand src/domains/system-logs/log-archive.service.spec.ts src/domains/system-logs/log-retention.service.spec.ts src/infrastructure/redis/redis.service.spec.ts`.

Expected: FAIL because archive and owner-token lock APIs do not exist.

- [ ] **Step 3: Add safe infrastructure primitives**

Add MinIO stream upload/download/stat methods scoped to allowlisted prefixes and Redis lock acquire/renew/release implemented with unique owner tokens and atomic compare-delete Lua. Never accept arbitrary bucket names, paths, or Redis keys from controller input.

- [ ] **Step 4: Implement archive and verification**

Write objects under `log-archives/{environment}/{actorDomain}/{tenantOrPlatform}/{logType}/{yyyy}/{MM}/`. Stream sanitized rows to gzip, calculate SHA-256 while writing, create a RUNNING manifest, re-read/decompress/count/hash, then mark VERIFIED. Only VERIFIED manifests permit batched deletion.

- [ ] **Step 5: Implement retention and partition maintenance**

Run daily with a distributed lock. Archive audit/security data older than 180 days, delete verified source rows in bounded batches, delete access rows/partitions older than 30 days, delete error/job records older than 90 days, and create next month's access partition. Record each run and emit metrics/alerts on failure.

- [ ] **Step 6: Implement controlled restore and async export**

Restore only to a temporary staging table, verify manifest tenant/domain/count/hash, then require an explicit second admin action with a reason to merge idempotently by event ID. Export uses `JobExecutionLogService`, writes a sanitized file to an export prefix, returns job ID immediately, uses a short-lived download URL, and audits the export request.

- [ ] **Step 7: Run tests and build**

```bash
cd backend
pnpm exec jest --runInBand src/domains/system-logs src/infrastructure/minio src/infrastructure/redis
pnpm build
```

- [ ] **Step 8: Commit**

```bash
git add backend/src/domains/system-logs backend/src/infrastructure/minio backend/src/infrastructure/redis
git commit -m "feat: add verified log retention and archive workflows"
```

---

### Task 10: Frontend Correlation, Faro, and Source Maps

**Files:**
- Modify: `frontend/package.json`
- Modify: `frontend/pnpm-lock.yaml`
- Modify: `frontend/vite.config.ts`
- Modify: `frontend/src/main.ts`
- Modify: `frontend/src/api/request.ts`
- Create: `frontend/src/observability/faro.ts`
- Create: `frontend/src/observability/error-summary.ts`
- Create: `frontend/src/observability/privacy.ts`
- Create: `frontend/src/observability/correlation.ts`
- Create: `frontend/scripts/upload-source-maps.mjs`
- Modify: `frontend/Dockerfile`
- Test: `frontend/src/observability/privacy.test.mjs`
- Test: `frontend/src/observability/error-summary.test.mjs`
- Test: `frontend/src/utils/auth-refresh.test.mjs`

**Interfaces:**
- Produces: privacy-safe Faro telemetry, backend error summary submission, response request-ID capture, and private build-versioned source maps.

- [ ] **Step 1: Install Faro packages**

Run:

```bash
cd frontend
pnpm add @grafana/faro-web-sdk @grafana/faro-web-tracing
```

- [ ] **Step 2: Write failing privacy and throttling tests**

```js
assert.equal(redactUrl('https://app.test/users?token=secret&q=ok'), 'https://app.test/users?token=%5BREDACTED%5D&q=ok')
assert.equal(shouldSendFingerprint('same', 1_000), true)
assert.equal(shouldSendFingerprint('same', 1_500), false)
assert.equal(shouldSendFingerprint('same', 61_001), true)
```

Also assert Authorization, Cookie, request/response bodies, input values, and storage contents never enter Faro metadata.

- [ ] **Step 3: Run tests and verify failure**

Run:

```bash
node --experimental-strip-types --test frontend/src/observability/privacy.test.mjs frontend/src/observability/error-summary.test.mjs frontend/src/utils/auth-refresh.test.mjs
```

Expected: FAIL because observability helpers are absent.

- [ ] **Step 4: Initialize Faro conditionally**

Enable only when `VITE_FARO_ENABLED=true`; send to `VITE_FARO_URL`; set app name, environment, and `VITE_APP_VERSION`; add Vue errors, resource errors, unhandled rejection, router instrumentation, tracing, and Web Vitals. Apply URL/header/body privacy hooks before transport.

- [ ] **Step 5: Correlate Axios requests and responses**

Generate a valid client request ID when absent, set `X-Request-Id`, read returned `X-Request-Id` and `traceparent`, attach them to Faro error events, and preserve correlation through one token-refresh retry. Never overwrite a valid server request ID with the refresh request's ID.

- [ ] **Step 6: Submit bounded frontend summaries**

Throttle identical fingerprints to one upload per minute per tab, cap stack at 16 KiB, send the allowlisted DTO from Task 7, and silently fall back to Faro/stdout when the summary endpoint fails to prevent recursive error storms.

- [ ] **Step 7: Keep source maps private**

Generate hidden source maps in production, upload them under `source-maps/{appVersion}/` using authenticated build-time credentials, verify upload, then remove `.map` files from the public `dist` image layer. Fail production build when maps are enabled but upload verification fails.

- [ ] **Step 8: Run frontend tests and build**

```bash
cd frontend
pnpm exec node --test src/observability/*.test.mjs src/utils/*.test.mjs
pnpm build
rg --files dist | rg '\.map$' && exit 1 || true
```

Expected: tests/build PASS and no source map is in public dist.

- [ ] **Step 9: Commit**

```bash
git add frontend/package.json frontend/pnpm-lock.yaml frontend/vite.config.ts frontend/src frontend/scripts frontend/Dockerfile
git commit -m "feat: add privacy-safe frontend observability"
```

---

### Task 11: Tenant Log and Monitoring UI

**Files:**
- Modify: `frontend/src/api/system-logs.ts`
- Create: `frontend/src/api/observability.ts`
- Modify: `frontend/src/router/index.ts`
- Create: `frontend/src/views/system/logs/overview.vue`
- Create: `frontend/src/views/system/logs/operations.vue`
- Create: `frontend/src/views/system/logs/logins.vue`
- Create: `frontend/src/views/system/logs/access.vue`
- Create: `frontend/src/views/system/logs/errors.vue`
- Create: `frontend/src/views/system/logs/jobs.vue`
- Create: `frontend/src/views/system/logs/alerts.vue`
- Create: `frontend/src/views/system/logs/archives.vue`
- Create: `frontend/src/views/system/logs/components/CorrelationLinks.vue`
- Create: `frontend/src/views/system/logs/components/LogDetailDrawer.vue`
- Create: `frontend/src/views/system/logs/components/JsonDiffViewer.vue`
- Modify: `frontend/src/views/system/upload-records/index.vue`
- Test: `frontend/src/utils/observability-links.test.mjs`
- Test: `frontend/src/utils/log-query.test.mjs`

**Interfaces:**
- Consumes: tenant administration APIs from Task 8 and archive/export APIs from Task 9.
- Produces: independent permission-aware routes and safe detail workflows.

- [ ] **Step 1: Write failing query/link helper tests**

Assert default 24-hour ranges, 31-day client validation, stable pagination, URL encoding of request/trace IDs, and Grafana base URL allowlisting. Reject `javascript:` and cross-origin deep links.

- [ ] **Step 2: Run tests and verify failure**

Run `cd frontend && pnpm exec node --test src/utils/observability-links.test.mjs src/utils/log-query.test.mjs`.

Expected: FAIL because helpers do not exist.

- [ ] **Step 3: Implement typed APIs and shared components**

Define exact row/detail/status types matching Task 8. `CorrelationLinks` copies IDs and builds Grafana Explore URLs; `JsonDiffViewer` renders added/removed/changed fields and never falls back to raw unredacted JSON; `LogDetailDrawer` uses safe preformatted text with bounded height.

- [ ] **Step 4: Build independent pages and routes**

Create overview, operation, login, access, error, job, alert, and archive routes with granular permission metadata. Each page defaults to 24 hours, enforces 31 days, supports approved filters, lazy-loads detail, and reuses existing BaseTable conventions.

- [ ] **Step 5: Add managed actions**

Allow only error status/notes, alert acknowledgement, archive verification/download/restore staging, and async export. Use confirmations with consequences and require a reason for restore/regulated deletion. Audit every action through backend APIs.

- [ ] **Step 6: Run frontend tests, type check, and build**

```bash
cd frontend
pnpm exec node --test src/utils/*.test.mjs src/observability/*.test.mjs
pnpm exec vue-tsc --noEmit
pnpm build
```

- [ ] **Step 7: Commit**

```bash
git add frontend/src/api frontend/src/router frontend/src/views/system
git commit -m "feat: add tenant log and monitoring console"
```

---

### Task 12: Platform Log Administration UI

**Files:**
- Create: `frontend/src/api/platform-logs.ts`
- Modify: `frontend/src/router/index.ts`
- Modify: `frontend/src/views/platform/layout/index.vue`
- Create: `frontend/src/views/platform/logs/operations.vue`
- Create: `frontend/src/views/platform/logs/logins.vue`
- Create: `frontend/src/views/platform/logs/errors.vue`
- Create: `frontend/src/views/platform/logs/alerts.vue`
- Test: `frontend/src/utils/platform-log-access.test.mjs`

**Interfaces:**
- Consumes: platform-only APIs from Task 8 and shared safe log components from Task 11.
- Produces: platform audit/security routes unavailable to tenant sessions.

- [ ] **Step 1: Write failing platform-boundary tests**

Assert every platform log request uses `platformApi`, never attaches `tenant_id`, requires a platform token, redirects only to `/platform/login`, and platform routes are absent from tenant dynamic menus.

- [ ] **Step 2: Run tests and verify failure**

Run `cd frontend && pnpm exec node --test src/utils/platform-log-access.test.mjs`.

Expected: FAIL because platform log APIs/routes are absent.

- [ ] **Step 3: Implement platform APIs, routes, and navigation**

Add operation, login, error, and alert pages with platform permission metadata. Reuse visual components but keep API clients, stores, and route guards platform-specific. Display target tenant IDs only to platform users with the corresponding permission.

- [ ] **Step 4: Run type check and build**

```bash
cd frontend
pnpm exec node --test src/utils/*.test.mjs
pnpm exec vue-tsc --noEmit
pnpm build
```

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api/platform-logs.ts frontend/src/router/index.ts frontend/src/views/platform
git commit -m "feat: add platform audit and security console"
```

---

### Task 13: Self-Hosted Grafana Stack and Secure Routing

**Files:**
- Modify: `docker-compose.yaml`
- Modify: `docker-compose.production.yaml`
- Modify: `docker-compose.staging.yaml`
- Modify: `frontend/nginx.conf`
- Create: `observability/alloy/config.alloy`
- Create: `observability/loki/config.yaml`
- Create: `observability/tempo/config.yaml`
- Create: `observability/prometheus/prometheus.yml`
- Create: `observability/prometheus/rules/platform.rules.yml`
- Create: `observability/grafana/provisioning/datasources/datasources.yml`
- Create: `observability/grafana/provisioning/dashboards/dashboards.yml`
- Create: `observability/grafana/provisioning/alerting/contact-points.yml`
- Create: `observability/grafana/provisioning/alerting/policies.yml`
- Create: `observability/grafana/provisioning/alerting/rules.yml`
- Create: `observability/README.md`
- Create: `scripts/verify-observability-config.sh`
- Test: `scripts/verify-observability-config.test.mjs`

**Interfaces:**
- Consumes: backend OTLP, metrics, alert webhook, and frontend Faro endpoint from earlier tasks.
- Produces: internal Alloy/Loki/Tempo/Prometheus services and authenticated Grafana under `/grafana/`.

- [ ] **Step 1: Write failing static configuration tests**

Check that Compose defines health checks, persistent volumes, memory limits, internal-only ports, pinned image tags, and required secrets; Nginx exposes `/grafana/` and `/collect/faro` with distinct auth/CORS/rate policies; Grafana anonymous auth is disabled; all provisioning files reference existing resources.

- [ ] **Step 2: Run the static test and verify failure**

Run `node --test scripts/verify-observability-config.test.mjs`.

Expected: FAIL because the stack files do not exist.

- [ ] **Step 3: Add persistent internal services**

Define Grafana OSS, Loki, Tempo, Prometheus, Alloy, postgres-exporter, redis-exporter, node-exporter, and cAdvisor. Use these reviewed defaults: `grafana/grafana:12.0.2`, `grafana/loki:3.5.1`, `grafana/tempo:2.8.1`, `grafana/alloy:v1.9.1`, `prom/prometheus:v3.4.1`, `prometheuscommunity/postgres-exporter:v0.17.1`, `oliver006/redis_exporter:v1.74.0`, `prom/node-exporter:v1.9.1`, and `gcr.io/cadvisor/cadvisor:v0.52.1`. Keep service ports on the internal observability network; persist Grafana, Loki, Tempo, and Prometheus data in named volumes.

- [ ] **Step 4: Configure data flows and retention**

Alloy receives OTLP HTTP/gRPC and Faro, enriches only low-cardinality resource attributes, exports logs to Loki and traces to Tempo, and exposes collector metrics. Prometheus scrapes backend, Alloy, PostgreSQL, Redis, MinIO, Node, and containers. Configure Loki 14-day, Tempo 7-day, and Prometheus 30-day retention.

- [ ] **Step 5: Configure secure Nginx routing**

Proxy `/grafana/` to Grafana with subpath headers and no anonymous access. Proxy `/collect/faro` to Alloy with allowlisted production origins, 32 KiB body cap, request-rate/burst limits, supported methods only, and no access to other Alloy endpoints. Do not publish Loki, Tempo, Prometheus, exporter, or Alloy administration ports.

- [ ] **Step 6: Validate all configurations**

```bash
node --test scripts/verify-observability-config.test.mjs
docker compose -f docker-compose.yaml -f docker-compose.production.yaml config >/dev/null
docker run --rm -v "$PWD/observability/prometheus:/config:ro" --entrypoint /bin/promtool prom/prometheus:v3.4.1 check config /config/prometheus.yml
```

Expected: static tests and Compose/Prometheus validation PASS. Use equivalent image-native validation for Loki, Tempo, and Alloy as documented in `scripts/verify-observability-config.sh`.

- [ ] **Step 7: Commit**

```bash
git add docker-compose*.yaml frontend/nginx.conf observability scripts/verify-observability-config.sh scripts/verify-observability-config.test.mjs
git commit -m "feat: add self-hosted Grafana observability stack"
```

---

### Task 14: Dashboards, Alert Rules, and Grafana Deep Links

**Files:**
- Create: `observability/grafana/dashboards/platform-overview.json`
- Create: `observability/grafana/dashboards/api-performance.json`
- Create: `observability/grafana/dashboards/application-errors.json`
- Create: `observability/grafana/dashboards/audit-reliability.json`
- Create: `observability/grafana/dashboards/jobs-alerts.json`
- Create: `observability/grafana/dashboards/infrastructure.json`
- Modify: `observability/grafana/provisioning/alerting/rules.yml`
- Modify: `backend/src/domains/system-settings/system-settings.service.ts`
- Modify: `backend/prisma/seed.ts`
- Test: `scripts/verify-grafana-assets.test.mjs`

**Interfaces:**
- Produces: provisioned dashboard UIDs, alert rules, and safe application deep-link templates.

- [ ] **Step 1: Write failing dashboard and alert tests**

Assert JSON validity, unique stable UIDs, existing datasource UIDs, no hard-coded credentials, templated environment/application variables, and alert rules for every approved category. Assert PromQL labels are bounded and Loki queries redact/collapse sensitive fields.

- [ ] **Step 2: Run tests and verify failure**

Run `node --test scripts/verify-grafana-assets.test.mjs`.

Expected: FAIL because dashboards are absent.

- [ ] **Step 3: Add six focused dashboards**

Each dashboard must include current value, time series, useful breakdown, and correlation link panels. The application-error dashboard links by trace ID into Tempo and by request ID into Loki; the audit dashboard shows queue lag/retries/dead letters/direct fallbacks without labeling by tenant.

- [ ] **Step 4: Provision alerts with exact initial thresholds**

Add: 5xx >5% over 5 minutes with at least 20 requests; P95 >2s for 10 minutes; frontend error/white-screen spike; login failure/lock spike; any audit dead letter or sustained queue lag; final job failure; dependency/component down; CPU, memory, and disk warning/critical thresholds. Route all alerts to the backend contact point and test FIRING/RESOLVED payloads.

- [ ] **Step 5: Seed allowlisted deep-link settings**

Store only an allowlisted Grafana public base URL and stable dashboard UIDs in system settings. Build Explore links server-side or with tested frontend helpers; never concatenate untrusted URLs from log rows.

- [ ] **Step 6: Run tests**

```bash
node --test scripts/verify-grafana-assets.test.mjs scripts/verify-observability-config.test.mjs
cd backend
pnpm exec jest --runInBand src/domains/system-settings src/domains/system-logs
```

- [ ] **Step 7: Commit**

```bash
git add observability/grafana backend/src/domains/system-settings backend/prisma/seed.ts scripts/verify-grafana-assets.test.mjs
git commit -m "feat: provision observability dashboards and alerts"
```

---

### Task 15: End-to-End, Failure, Privacy, and Load Verification

**Files:**
- Create: `backend/test/observability.e2e-spec.ts`
- Create: `backend/test/audit-failure.integration.spec.ts`
- Create: `backend/test/log-archive.integration.spec.ts`
- Create: `scripts/test-observability-stack.mjs`
- Create: `scripts/test-log-privacy.mjs`
- Create: `scripts/load/observability-smoke.js`
- Modify: root `package.json`
- Modify: `backend/package.json`

**Interfaces:**
- Consumes: every preceding deliverable.
- Produces: repeatable acceptance commands for CI and production smoke testing.

- [ ] **Step 1: Add end-to-end correlation tests**

Send a request with a known request ID, trigger a controlled 500, and assert the response header, access index, API error record, Pino event, and trace exporter all contain the same correlation values. Submit one frontend summary and verify aggregation count increments without storing a canary token.

- [ ] **Step 2: Add failure-matrix tests**

Automate Redis-down direct database fallback, PostgreSQL-down Redis retention, outbox rollback for a critical action, MinIO-down retention halt, invalid Grafana webhook rejection, duplicate webhook idempotency, and telemetry exporter failure without API failure.

- [ ] **Step 3: Add privacy canary scan**

Exercise login, refresh, password reset, file upload metadata, validation error, unknown error, frontend event, queue retry, archive, and export with unique canary secrets. Query PostgreSQL, Redis job payloads, container stdout, Loki, Tempo attributes, and MinIO objects; fail if any raw canary appears.

- [ ] **Step 4: Add load smoke test**

Use k6 to run representative GET and mutation requests at a rate equivalent to 100,000/day plus a short 50 RPS burst. Compare a telemetry-disabled baseline and enabled run. Fail when enabled P95 adds 10ms or more, any audit event is missing after queue drain, or queue lag remains above 30 seconds.

- [ ] **Step 5: Add root verification scripts**

Expose:

```json
{
  "scripts": {
    "test:observability": "node scripts/test-observability-stack.mjs",
    "test:privacy": "node scripts/test-log-privacy.mjs",
    "test:load:observability": "k6 run scripts/load/observability-smoke.js"
  }
}
```

- [ ] **Step 6: Run the full verification suite**

```bash
pnpm run test:generator
pnpm run test:table
pnpm run test:table-columns
pnpm run test:auth-refresh
pnpm run test:tenant
pnpm run test:platform-auth
pnpm run test:platform-permissions
pnpm run test:platform-navigation
pnpm run test:tenant-menu-grants
pnpm run test:platform-date-range
pnpm --dir backend exec jest --runInBand
pnpm --dir backend build
node --experimental-strip-types --test frontend/src/observability/privacy.test.mjs frontend/src/observability/error-summary.test.mjs frontend/src/utils/observability-links.test.mjs frontend/src/utils/log-query.test.mjs frontend/src/utils/platform-log-access.test.mjs
pnpm --dir frontend exec vue-tsc --noEmit
pnpm --dir frontend build
node --test scripts/*.test.mjs
pnpm test:observability
pnpm test:privacy
pnpm test:load:observability
```

Expected: all commands PASS, no privacy canary appears, and load acceptance thresholds hold.

- [ ] **Step 7: Commit**

```bash
git add backend/test backend/package.json scripts package.json
git commit -m "test: verify observability reliability privacy and load"
```

---

### Task 16: Deployment, Operations, Recovery, and Final Acceptance Documentation

**Files:**
- Modify: `README.md`
- Create: `docs/observability/deployment.md`
- Create: `docs/observability/dashboards-alerts.md`
- Create: `docs/observability/privacy-policy.md`
- Create: `docs/observability/audit-operations.md`
- Create: `docs/observability/archive-restore-runbook.md`
- Create: `docs/observability/failure-runbook.md`
- Create: `docs/observability/capacity-planning.md`
- Create: `docs/observability/rollback.md`
- Modify: `docs/add-module.md`

**Interfaces:**
- Produces: operator-ready procedures and evidence mapping every final acceptance criterion to a command or screen.

- [ ] **Step 1: Write documentation verification tests**

Extend the static script to require every environment variable, secret-generation command, backup target, restore action, alert owner, rollback boundary, resource minimum, retention period, and verification command. Reject documentation containing example production secrets or floating image tags.

- [ ] **Step 2: Document clean deployment and upgrade**

Include prerequisites (4 vCPU, 8 GiB RAM, 80 GiB disk), secret generation, DNS/TLS and `/grafana/` routing, additive migration order, source-map upload, Grafana provisioning, smoke tests, backup, and old-permission compatibility removal.

- [ ] **Step 3: Document operations and recovery**

Provide exact runbooks for queue backlog/dead letter, Redis/PostgreSQL/MinIO/Grafana component outage, disk pressure, high-cardinality discovery, archive verification failure, staging restore, alert acknowledgement, credential rotation, and privacy incident response.

- [ ] **Step 4: Document capacity and rollback**

Record retention assumptions, daily size measurement queries, volume alert thresholds, when to shorten retention or move observability storage off-host, and rollback per implementation task. Rollback must never drop new columns/tables or delete archived audit data during the emergency window.

- [ ] **Step 5: Execute the final acceptance checklist**

Run all Task 15 commands, restart every Compose service, repeat correlation and alert tests, execute one archive/verify/staging-restore cycle, and attach results to a dated section in `docs/observability/deployment.md` without credentials or private URLs.

- [ ] **Step 6: Run placeholder and link scans**

```bash
rg -n 'T[B]D|T[O]DO|implement[[:space:]]+later|CHANGE[_]ME|:latest([[:space:]]|$)' docs/observability observability docker-compose*.yaml
node --test scripts/*.test.mjs
git diff --check
```

Expected: no placeholder/unsafe tag matches; tests and diff check PASS.

- [ ] **Step 7: Commit**

```bash
git add README.md docs/observability docs/add-module.md
git commit -m "docs: add observability operations and recovery guides"
```

---

## Final Review Gate

Before marking the initiative complete:

1. Compare every section of `docs/superpowers/specs/2026-07-31-logging-observability-design.md` with Tasks 1–16 and record any intentional deviation in an ADR.
2. Confirm `git status --short` is empty and every task has a focused commit.
3. Confirm schema migrations apply to a copy of the pre-observability database and do not delete existing log rows.
4. Confirm tenant users cannot access platform logs and platform users cannot accidentally enter tenant-scoped Prisma operations without the audited bypass.
5. Confirm all ten final acceptance criteria in the approved design have captured test evidence.
