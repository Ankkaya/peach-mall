# RuoYi Backend Capability Migration Plan

## 1. Executive Summary

This document defines which architectural patterns and platform features from the adjacent RuoYi-Vue-Plus backend should be adopted by the `platform-template` NestJS backend.

The recommended outcome is not a TypeScript translation of RuoYi. `platform-template` already has a useful SaaS foundation and should retain NestJS, Prisma, PostgreSQL, Redis, JWT/Passport, MinIO, and its separate platform and tenant authentication domains. The migration should extract proven capability concepts from RuoYi and implement them using the target repository's existing module, service, DTO, guard, interceptor, and test conventions.

The highest-value work is architectural: make tenant isolation mandatory, introduce reusable data-scope authorization, standardize idempotency and distributed coordination, improve audit semantics, and govern caching and query contracts. Common business modules such as organizations, positions, client applications, online sessions, notices, and Excel import/export should follow only after those controls are reliable.

### Migration principles

1. **Preserve the target architecture.** Keep NestJS, Prisma, PostgreSQL, JWT/Passport, and the platform/tenant authentication split.
2. **Adopt capability contracts, not Java implementations.** Spring starters, annotations, MyBatis interceptors, Sa-Token, and Java-specific layering are reference implementations only.
3. **Strengthen before expanding.** Tenant isolation, data authorization, auditing, idempotency, and tests precede new management modules.
4. **Extend existing capabilities.** Reuse the current tenant context, Prisma service, Redis service, permission guards, audit records, scheduler, MinIO integration, and module generator.
5. **Fail closed.** Missing tenant or authorization context must deny tenant-scoped access unless a platform-only bypass is explicit and observable.
6. **Keep policy separate from transport and persistence.** Controllers declare intent; reusable policy services build authorization and tenant constraints; repositories or Prisma extensions enforce persistence rules.
7. **Design across boundaries.** Every capability must define its database model, backend policy, API contract, frontend impact, observability, and tests before implementation.
8. **Deliver incrementally.** Each phase has measurable exit criteria and may be released independently.

## 2. Existing Capability Baseline

The following capabilities exist in `platform-template` and are not new migration work. Recommended work in later sections enhances or generalizes them.

| Area | Current baseline | Evidence | Migration implication |
| --- | --- | --- | --- |
| Technology stack | NestJS 11, Prisma 7, PostgreSQL, Redis, MinIO, Swagger, Jest | [`backend/package.json`](../backend/package.json) | Retain the stack and its package conventions. |
| Authentication | Separate tenant and platform authentication modules using JWT and Passport; tenant access/refresh token flow; platform access-token flow; RSA login password transport for both domains; tenant-login throttling | [`auth.module.ts`](../backend/src/domains/auth/auth.module.ts), [`platform-auth.module.ts`](../backend/src/domains/platform-auth/platform-auth.module.ts) | Do not replace with Sa-Token. Extend session governance around the existing flows without assuming feature parity between the two domains. |
| Tenant context | Middleware establishes tenant context; Prisma helpers add or validate `tenantId` | [`tenant.middleware.ts`](../backend/src/common/tenant/tenant.middleware.ts), [`prisma.service.ts`](../backend/src/infrastructure/prisma/prisma.service.ts) | Replace helper-only discipline with mandatory enforcement while keeping the context service. |
| SaaS administration | Tenants, plans, subscriptions, quota checks, tenant menu grants, and transactional tenant bootstrapping | [`schema.prisma`](../backend/prisma/schema.prisma), [`saas.module.ts`](../backend/src/domains/saas/saas.module.ts), [`tenant-bootstrap.service.ts`](../backend/src/domains/saas/tenant-bootstrap.service.ts) | RuoYi tenant/package concepts are already represented. Improve isolation and lifecycle behavior rather than duplicate them. |
| RBAC | Users, roles, menus, button permissions, tenant menu grants, tenant and platform permission guards | [`users`](../backend/src/domains/users), [`roles`](../backend/src/domains/roles), [`menus`](../backend/src/domains/menus) | Add record-level data scope; do not rebuild basic RBAC. |
| Platform data | System settings, dictionaries, operation/login logs, upload records | [`app.module.ts`](../backend/src/app.module.ts) | Treat these as existing modules and add cache, audit, retention, or export features where needed. |
| Token storage | Redis-backed tenant access/refresh token storage and platform access-token storage, with validation and user-wide revocation helpers | [`redis.service.ts`](../backend/src/infrastructure/redis/redis.service.ts) | Build online-session management on top of this service; platform refresh-token issuance remains separate future work if required. |
| Object storage | MinIO upload, download, deletion, listing, and presigned URLs | [`minio.service.ts`](../backend/src/infrastructure/minio/minio.service.ts) | Introduce a provider interface around the current implementation instead of replacing it. |
| Scheduling | NestJS scheduling is initialized globally | [`app.module.ts`](../backend/src/app.module.ts) | Add managed jobs only when needed; do not adopt SnailJob immediately. |
| Audit logging | Global interceptor records tenant and platform write operations and masks common sensitive fields | [`operation-log.interceptor.ts`](../backend/src/common/interceptors/operation-log.interceptor.ts) | Enhance business semantics and delivery reliability rather than create a second audit pipeline. |
| Code generation | Root `generate:module` command and generator tests | [`package.json`](../package.json), [`add-module.md`](./add-module.md) | Extend the existing generator; do not port RuoYi Velocity templates. |

The RuoYi reference demonstrates the relevant capability families through its common tenant, MyBatis data-permission, idempotent, rate-limiter, Redis, OSS, log, Excel, SSE, WebSocket, mail, SMS, social login, and job modules, plus system modules for departments, positions, clients, notices, tenants, and OSS configuration. Representative references include [`ruoyi-common`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common), [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system), and [`ruoyi-workflow`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-workflow).

## 3. Capability Decision Matrix

| Capability | Decision | Priority | Target treatment | Primary dependency |
| --- | --- | --- | --- | --- |
| Mandatory tenant isolation | Adopt by strengthening existing capability | P0 | Prisma extension/repository policy with fail-closed context and explicit platform bypass | Tenant model inventory |
| Record-level data scope | Adopt | P0 | Reusable policy engine integrated with permission guards and query construction | Organization model and tenant isolation |
| Idempotency | Adopt | P0 | Decorator, guard/interceptor, Redis key strategy, replay policy | Cache key standard |
| Rate limiting | Adopt by generalizing existing login throttling | P0 | Declarative endpoint policy backed by Redis | Redis reliability policy |
| Distributed locks | Adopt | P0 | Small infrastructure abstraction with ownership-safe release | Redis reliability policy |
| Semantic audit logging | Adopt by enhancing existing capability | P0 | Explicit audit metadata, before/after diff, request correlation, reliable async persistence | Sensitive-data policy |
| Cache governance | Adopt by enhancing existing capability | P0 | Tenant-aware key factory, namespaces, TTL registry, invalidation rules, metrics | Mandatory tenant isolation |
| Query/pagination/export contracts | Adopt | P0 | Shared DTOs, bounded pagination, sort allowlists, reusable filter contracts | API compatibility review |
| Transaction events and outbox | Adopt incrementally | P0/P2 | Start with critical side effects; use an outbox only where delivery consistency is required | Transaction boundary inventory |
| Departments/organization units | Adopt | P1 | Tenant-scoped organization tree with lifecycle rules | Data-scope design |
| Positions and user assignments | Adopt | P1 | Tenant-scoped positions with many-to-many user assignment | Organization units |
| Client/application management | Adopt | P1 | Configure login clients without merging platform and tenant auth | Session model |
| Online sessions and forced logout | Adopt by extending token storage | P1 | Session index, device metadata, targeted and user-wide revocation | Client/application management |
| Notices and inbox messages | Adopt | P1 | Persistent targeting and read state; SSE as the first delivery transport | Organization and session models |
| Excel import/export | Adopt | P1 | Explicit column schemas, validation results, streaming limits, async jobs for large files | Shared query contracts |
| Storage provider abstraction | Adopt by wrapping MinIO | P1 | Provider interface; MinIO remains the initial provider | Object key and tenant ownership policy |
| Managed job administration | Adopt in a limited form | P1/P2 | Cron metadata, execution log, locking, retry, timeout; retain NestJS scheduling | Distributed locks and audit |
| Generator enhancement | Adopt by extending existing tool | P1 | Generate NestJS/Prisma/frontend artifacts with preview and overwrite protection | Stable project conventions |
| Email, SMS, social login | Adopt on demand | P2 | Provider abstractions and secrets outside business modules | Confirmed product requirement |
| SSE and WebSocket | Adopt on demand | P2 | Prefer SSE for server-to-client notifications; WebSocket only for bidirectional needs | Notifications and session authorization |
| Field masking/encryption | Adopt on demand, with masking earlier | P2 | Central serialization/log masking; application encryption only for classified fields | Data-classification policy |
| Workflow | Adopt on demand | P2 | Product-specific workflow engine evaluation | Confirmed approval use cases |
| Multi-datasource support | Do not adopt by default | Excluded | Re-evaluate only for a concrete integration constraint | Architecture decision record |
| Sa-Token, MyBatis-Plus, Spring Boot Admin, p6spy | Do not port | Excluded | Use target-native authentication, persistence, health, metrics, logging, and tracing | None |
| SnailJob server | Do not port initially | Excluded | Use NestJS scheduler and locks until distributed orchestration is justified | Scale evidence |

## 4. P0 Architectural Capabilities

### 4.1 Mandatory tenant isolation

The current `withTenantWhere`, `withTenantData`, and `requireTenantId` helpers are useful but depend on every developer remembering to use them. Direct Prisma calls can bypass the convention. Tenant isolation must become a persistence invariant.

Target design:

- Maintain an explicit registry of tenant-scoped Prisma models.
- Automatically inject `tenantId` into reads and creates for those models.
- Constrain update, update-many, delete, and delete-many operations by both record identity and `tenantId`.
- Reject tenant-model access when tenant context is absent.
- Expose a narrowly scoped, explicit platform execution path such as `runWithoutTenant(reason, callback)` or a separate platform data-access service.
- Record bypass caller, reason, affected model, and correlation ID.
- Validate that related records used in writes belong to the same tenant.
- Preserve tenant-aware database unique constraints and indexes.
- Consider PostgreSQL row-level security only as a later defense-in-depth layer after application enforcement is stable.

Acceptance evidence:

- Integration tests attempt cross-tenant reads, updates, deletes, relation connects, nested writes, bulk operations, and raw-query entry points.
- All attempts fail without changing or revealing records.
- Every bypass is explicit, tested, and produces an audit event.
- A static scan or lint rule identifies direct access patterns that bypass the approved data layer.

### 4.2 Record-level data scope

RBAC answers whether a caller may invoke an operation; data scope answers which records the caller may act on. The platform needs a target-native equivalent of RuoYi's data-permission concept.

Initial scope modes:

- all tenant data;
- selected organization units;
- current organization unit;
- current organization unit and descendants;
- records owned by the current user;
- a module-specific custom policy.

Recommended contract:

```ts
@RequirePermissions('system:user:view')
@DataScope({ organizationField: 'organizationId', ownerField: 'createdById' })
```

The decorator should contain metadata only. A policy service should resolve the caller's effective scope and produce a Prisma-compatible constraint. Services must combine this constraint with the mandatory tenant constraint. Controllers must not construct scope SQL or Prisma filters themselves.

Acceptance evidence:

- Deny, owner-only, organization-only, descendant, custom, and full-scope cases are covered by policy tests.
- List, detail, update, delete, count, export, and relation-loading paths apply the same scope.
- Platform administrators do not accidentally inherit tenant data-scope rules.

### 4.3 Idempotency, rate limiting, and distributed locks

Build these as small reusable Redis-backed infrastructure capabilities, not business-specific helpers.

- **Idempotency:** accept a client idempotency key for mutation endpoints, bind it to tenant, caller, route, and normalized request identity, and define whether duplicates return the original response or a conflict.
- **Rate limiting:** generalize the existing login throttle into declarative per-route policies with tenant, user, IP, and global dimensions.
- **Distributed locks:** use unique ownership tokens, atomic acquire/release, bounded TTL, explicit timeout behavior, and metrics. Never release a lock owned by another worker.

First use cases should be tenant creation, high-value create operations, imports, callback handling, and scheduled jobs. Locking must not substitute for database uniqueness or transactions.

Acceptance evidence:

- Concurrent duplicate requests create one business result.
- Rate-limit tests verify window expiry and key isolation between tenants.
- Lock tests cover contention, expiry, owner-safe release, and handler exceptions.
- Redis outage behavior is declared for each endpoint as fail-open or fail-closed and is tested.

### 4.4 Semantic and reliable auditing

The existing interceptor infers action and module from HTTP method and path. Keep it as a safe default, but add explicit business audit metadata for meaningful operations such as password reset, permission assignment, import, export, force logout, tenant suspension, and subscription change.

Recommended metadata:

```ts
@Audit({
  module: 'users',
  action: 'RESET_PASSWORD',
  targetId: 'params.id',
  captureDiff: true,
})
```

The audit pipeline should include a correlation ID, actor domain (platform or tenant), actor and tenant identity, semantic action, target, outcome, duration, sanitized request metadata, and bounded before/after differences. Central field classification must drive masking. High-volume or critical logs should use a buffered or transactional delivery mechanism with failure metrics rather than unobserved fire-and-forget writes.

Acceptance evidence:

- Explicit metadata overrides inference while unannotated writes still receive baseline logging.
- Passwords, tokens, secrets, private keys, and classified personal data never appear in logs.
- Critical actions can be traced from request ID to actor, target, outcome, and changed fields.
- Audit write failures trigger metrics or alerts without corrupting the business transaction.

### 4.5 Cache governance

Extend `RedisService` with policy rather than exposing arbitrary keys throughout domains.

Required conventions:

- key format includes application, environment, actor domain, tenant where applicable, module, entity, and identifier;
- a central namespace and TTL registry;
- tenant-aware cache helpers that reject missing tenant context;
- explicit invalidation from successful writes;
- protection against cache penetration and stampedes for selected high-read data;
- metrics for hit rate, latency, failures, and key volume;
- documented behavior when Redis is unavailable.

Start with dictionaries, system settings, resolved permissions, tenant grants, and client configuration. Token storage remains a separate namespace and security policy.

### 4.6 Unified query, pagination, and export contracts

Create shared query contracts that can be reused by list and export paths:

- bounded page size with a documented default and maximum;
- allowlisted sort fields and directions;
- normalized date ranges and timezone handling;
- escaped text search;
- stable `PageResult<T>` response metadata;
- cursor pagination for high-volume or append-heavy resources;
- export using the same filter and data-scope policy as list endpoints.

Acceptance evidence:

- Unsupported sort fields and oversized pages are rejected.
- Empty, null, invalid, and boundary date filters are tested.
- List totals and exports are consistent under the same filter and authorization context.

### 4.7 Transaction boundaries, domain events, and outbox

The existing transactional tenant bootstrap is a strong starting point. Keep mandatory state changes inside explicit application-service transactions. Move non-critical side effects, such as notifications or cache warming, behind domain events.

Use an outbox only when database commit and eventual message delivery must be consistent. Candidate events include tenant creation, tenant suspension, subscription changes, permission changes, and password changes. Consumers must be idempotent and observable.

Do not add a message broker or generic event framework before a real cross-module delivery requirement exists.

## 5. P1 Common Platform Features

### 5.1 Organization units and positions

Introduce a tenant-scoped organization tree that can represent departments, branches, stores, warehouses, or production units. Define parent/child integrity, cycle prevention, enabled state, responsible user, ordering, and deletion rules. Add tenant-scoped positions and many-to-many user assignments.

This model is a prerequisite for organization-based data scope. Avoid naming the core abstraction so narrowly that non-department structures require a second hierarchy.

### 5.2 Client/application management

Model distinct login clients such as web administration, mobile applications, mini programs, and internal APIs. Each client may configure allowed grant or login methods, access and refresh TTLs, concurrent-session policy, enablement, and optional network restrictions.

Client management must configure the existing platform and tenant authentication flows; it must not merge them into one ambiguous identity domain.

### 5.3 Online sessions and forced logout

Extend current Redis token storage with a session index and metadata: client, device, IP, login time, last activity, expiry, and token identifier. Support listing sessions within the authorized tenant, revoking one session, revoking all sessions for a user, and revoking sessions after password or material permission changes.

Do not store raw tokens in administration responses or audit logs.

### 5.4 Notices and inbox messages

Add persistent notices with draft, scheduled, active, expired, and withdrawn states. Targeting may include a tenant, role, organization unit, or user. Store recipient/read state for inbox messages.

Use polling or SSE first for server-to-client delivery. Add WebSocket only when a confirmed use case requires bidirectional, low-latency communication.

### 5.5 Excel import and export

Implement explicit column schemas for headers, validation, dictionary conversion, dates, numbers, and error reporting. Imports must validate every row, enforce tenant and data-scope rules, provide row-level error output, and define atomic versus partial-success behavior. Large imports and exports should run as managed background jobs with progress and expiring download links.

### 5.6 Storage provider abstraction

Define an `ObjectStorageProvider` contract around upload, download, delete, metadata, and presigned operations. Make the current MinIO service the first provider. Store bucket/provider identity and object key, not SDK-specific URLs, in business records. Enforce tenant ownership at the application boundary.

Additional S3-compatible or cloud providers should be added only when required.

### 5.7 Managed jobs

Build a modest administration layer over NestJS scheduling: job definition, Cron validation, enable/disable, manual trigger, execution history, timeout, retry policy, parameters, and distributed single-run locking. Handler names must be allowlisted; never execute arbitrary code or user-provided module paths.

Reassess a dedicated distributed scheduler only when workloads require sharding, DAGs, worker routing, or large-scale compensation.

### 5.8 Generator enhancement

Extend the current module generator to consume Prisma model or database metadata and optionally produce backend DTO/controller/service/test skeletons, frontend API and page skeletons, and menu/button permission data. It must support preview, deterministic output, and refusal to overwrite modified files unless explicitly approved.

## 6. P2 On-Demand Capabilities

The following capabilities are valuable only after a product requirement and ownership model are confirmed:

- **Email and SMS:** provider interfaces, templates, rate limits, delivery status, retry policy, and secret management.
- **Social login and mini-program identity:** explicit account-linking rules and conflict handling; integrate with, rather than bypass, current authentication domains.
- **SSE/WebSocket:** authenticated subscriptions, tenant-separated channels, reconnect behavior, delivery limits, and backpressure.
- **Field masking and field encryption:** central response/log masking can arrive earlier; application-level encryption requires a data-classification policy, key rotation, and search limitations.
- **Request/response encryption:** use only where transport requirements exceed TLS; do not treat it as a TLS replacement.
- **Workflow:** evaluate only against real approval flows, delegation, versioning, rollback, and audit requirements.
- **Advanced distributed scheduling:** consider a specialized product only when the limited managed-job implementation is insufficient.
- **Outbox and external messaging:** expand from selected critical events only when external consumers or reliability requirements justify it.
- **Multi-datasource access:** require a separate architecture decision covering migrations, transaction boundaries, tenant routing, observability, and test environments.

Each P2 item requires a short architecture decision record with the use case, expected scale, security classification, operational owner, failure behavior, and exit plan before implementation begins.

## 7. Explicit Non-Migration List

The following RuoYi implementation choices must not be ported directly:

- Sa-Token authentication and session APIs; retain JWT/Passport and current Redis-backed revocation.
- MyBatis-Plus mappers, query wrappers, interceptors, and dynamic-datasource implementation; retain Prisma and PostgreSQL.
- Spring Boot starter/BOM packaging; use cohesive NestJS modules and existing repository structure.
- RuoYi Controller/Service/Mapper templates as mechanical three-layer translations.
- Spring Boot Admin; use NestJS health endpoints and the project's chosen metrics, tracing, logging, and alerting stack.
- p6spy; use Prisma/PostgreSQL query diagnostics and application performance monitoring.
- SnailJob server in the initial phases.
- RuoYi Velocity generator templates; extend `generate:module` instead.
- RuoYi default credentials, example secrets, or static RSA/AES configuration.
- Multi-datasource support without a confirmed requirement.
- Full workflow, WebSocket, SMS, mail, or social-login modules merely for feature parity.

## 8. Phased Roadmap and Dependency Order

### Phase 0: Inventory and contracts

1. Inventory all Prisma models and classify them as tenant, platform, shared-reference, or infrastructure data.
2. Map all direct Prisma access, raw queries, Redis keys, audit paths, list/export pairs, and platform bypasses.
3. Define tenant bypass, data classification, cache key, pagination, correlation ID, and Redis outage policies.
4. Establish cross-tenant attack fixtures and a two-tenant integration test harness.

Exit criteria:

- Every Prisma model has an owner and isolation classification.
- Every allowed platform bypass has a named use case.
- Architecture decisions for enforcement placement and raw-query policy are approved.
- The two-tenant test harness runs in CI.

### Phase 1: Security and consistency foundation

Dependency order:

1. mandatory tenant isolation;
2. tenant-isolation attack tests;
3. cache key governance;
4. idempotency, rate limiting, and locks;
5. semantic audit metadata and correlation IDs;
6. unified query/pagination contracts.

Exit criteria:

- Cross-tenant read/write/delete/relation tests pass for every tenant model.
- No unapproved tenant-model access bypass remains.
- Cache tests prove tenant-separated keys, write-triggered invalidation for the first cached domains, and the documented Redis-outage behavior.
- Duplicate-request and lock-contention tests pass.
- Critical actions produce sanitized, correlated semantic audit records.
- New list endpoints use bounded pagination and sort allowlists.

### Phase 2: Data authorization and organization

Dependency order:

1. organization units;
2. positions and user assignments;
3. data-scope policy engine;
4. application of scope to user administration and one representative business module;
5. data-scope coverage for exports and relation queries.

Exit criteria:

- Organization cycles and cross-tenant assignments are rejected.
- All defined data-scope modes pass integration tests.
- List, detail, mutation, count, and export return consistent authorized datasets.
- Permission-only checks cannot bypass record-level scope.

### Phase 3: Common operations features

Dependency order:

1. client/application management;
2. online sessions and forced logout;
3. notices and inbox messages;
4. Excel import/export;
5. storage provider abstraction;
6. limited managed-job administration.

Exit criteria:

- Sessions can be listed and revoked by authorized scope without exposing tokens.
- Password and material permission changes revoke or refresh affected sessions according to policy.
- Notice targeting and read state are tenant-isolated.
- Import/export authorization matches normal API authorization, and invalid rows are reported deterministically.
- Existing MinIO behavior passes through the provider contract without regression.
- Clustered job tests demonstrate one logical execution for locked jobs.

### Phase 4: Reliability and productivity

1. Introduce domain events for selected cross-module side effects.
2. Add an outbox for events requiring commit/delivery consistency.
3. Enhance the module generator after conventions from Phases 1-3 are stable.
4. Add cache, job, audit, session, and event-delivery dashboards and alerts.

Exit criteria:

- Selected events survive worker restart and are processed idempotently.
- Failed delivery is visible and retryable.
- Generator output passes lint, build, and tests and never silently overwrites modified files.
- Operational owners can identify failures from metrics and correlation IDs.

### Phase 5: Product-driven extensions

Select P2 capabilities through individual architecture decisions. There is no feature-parity completion target.

Exit criteria:

- Each selected capability has a confirmed product use case, threat model, operational owner, measurable service objective, and rollback path.

## 9. Acceptance Criteria and Risk Controls

### Program acceptance criteria

- Existing tenant and platform login, refresh, logout, permissions, tenant bootstrapping, dictionaries, settings, logs, uploads, and SaaS administration continue to pass regression tests.
- Tenant-scoped operations are fail-closed and verified by adversarial two-tenant integration tests.
- Platform operations use explicit platform services or auditable bypasses rather than implicit missing tenant context.
- Functional permission, data scope, and tenant isolation are tested as separate controls and in combination.
- Sensitive values are absent from API error payloads, application logs, audit logs, job parameters, cache keys, and generated exports.
- New cross-layer features define database, API, frontend, error, migration, and rollback contracts.
- Every phase's exit criteria are met before dependent work begins.
- No Java/Spring dependency or parallel persistence/authentication stack is introduced.

### Key risks and controls

| Risk | Control |
| --- | --- |
| Cross-tenant disclosure through a missed Prisma filter | Mandatory model-level enforcement, raw-query restrictions, relation tests, and fail-closed context |
| Platform bypass becomes a universal escape hatch | Narrow API, required reason, caller allowlist, audit event, and code review ownership |
| Data scope differs between list, detail, mutation, and export | One policy builder reused by all access paths plus contract tests |
| Redis outage breaks authentication or mutations unpredictably | Per-capability fail-open/fail-closed policy, timeouts, health signals, and outage tests |
| Distributed lock creates deadlocks or false ownership | Bounded TTL, unique owner token, atomic release, timeout, and database constraints |
| Audit logging leaks secrets or overloads requests | Central classification/masking, payload limits, buffered delivery, retention, and failure metrics |
| Cache leaks data between tenants | Central tenant-aware key factory and cross-tenant cache tests |
| Organization hierarchy corrupts scope calculations | Cycle prevention, transactionally maintained hierarchy, and descendant-policy tests |
| Imports bypass validation or overload the service | Shared DTO rules, file/row limits, streaming, async jobs, and explicit atomicity |
| Feature-parity work expands scope indefinitely | Decision matrix, phase gates, and ADR requirement for P2 capabilities |
| Generated code diverges from repository conventions | Enhance only after contracts stabilize; preview, deterministic tests, and overwrite protection |

## 10. Suggested First Implementation Work Packages

These packages are intentionally small enough to review and release separately.

### WP-01: Tenant model inventory and enforcement design

- Classify every Prisma model.
- Document all current helper and direct-client access paths.
- Specify the enforcement and explicit bypass APIs.
- Add the two-tenant integration fixture.

Deliverable: approved design note and red tests demonstrating current bypass risks.

### WP-02: Mandatory tenant enforcement

- Implement approved Prisma extension or repository policy.
- Cover read, create, update, delete, bulk, nested, relation, and transaction behavior.
- Migrate one representative domain first, then remaining tenant domains.
- Add static checks for unsupported access paths.

Deliverable: all tenant-model cross-tenant tests passing with no unapproved bypass.

### WP-03: Redis key policy and coordination primitives

- Add namespaced, environment- and tenant-aware key construction.
- Implement idempotency, route rate limits, and ownership-safe locks.
- Declare outage behavior and telemetry.
- Apply to tenant creation and one representative mutation.

Deliverable: concurrency, expiry, tenant-isolation, and outage tests passing.

### WP-04: Semantic audit and request correlation

- Add request/correlation ID propagation.
- Define audit metadata and sensitive-field classification.
- Add explicit audit events for tenant creation, permission assignment, password reset, and forced logout preparation.
- Add delivery failure metrics.

Deliverable: searchable, sanitized end-to-end audit traces for the selected actions.

### WP-05: Shared query contracts

- Define pagination, sort allowlists, date ranges, and filter DTO conventions.
- Apply them to users and system logs.
- Ensure export filters can reuse the same policy contract.

Deliverable: API contract tests for limits, invalid sorting, date boundaries, and authorization consistency.

### WP-06: Organization and data-scope vertical slice

- Add organization units and positions.
- Implement the data-scope policy engine.
- Apply it end-to-end to user administration, including list, detail, mutation, count, and export-ready queries.

Deliverable: a complete vertical slice demonstrating tenant isolation, RBAC, and record-level scope together.

## Appendix: Source Basis

This plan is based on static inspection of both repositories. The target baseline was derived primarily from the Prisma schema and the NestJS application, authentication, SaaS, tenant, Redis, MinIO, logging, and generator code. The source capability catalog was derived from the RuoYi common modules and system modules, including its tenant line handler and tenant cache prefixing, data-permission interceptor and annotation, idempotency and rate-limiter modules, audit annotation/aspect, OSS abstraction, Excel support, client/department/position/notice models, SSE/WebSocket support, and job/workflow modules.

The source code is a capability reference, not a dependency. Any implementation proposal must be revalidated against the target repository at the start of its work package because both repositories may continue to evolve.
