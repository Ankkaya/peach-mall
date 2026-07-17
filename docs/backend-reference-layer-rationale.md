# Backend Reference Layer Rationale

## 1. Executive Decision

Backend capability migration will use a three-layer reference hierarchy:

1. **Layer 1 — `platform-template`: architecture and convention authority.**
2. **Layer 2 — `Nest-Admin-Soybean`: NestJS/Prisma implementation reference.**
3. **Layer 3 — `RuoYi-Vue-Plus`: enterprise capability and business-rule reference.**

All production decisions must begin and end with Layer 1. Layers 2 and 3 are evidence sources, not upstreams to merge. Layer 2 answers, "How might this capability be expressed with NestJS and Prisma?" Layer 3 answers, "What enterprise behavior, edge cases, and administration workflows should the capability cover?" Neither reference can independently determine the target design.

Both reference layers are necessary. RuoYi alone creates a high risk of translating Java/Spring mechanics into an incompatible TypeScript architecture. Nest-Admin-Soybean alone creates a high risk of treating one NestJS implementation as a complete or authoritative statement of enterprise behavior. Using them together, under Layer 1 precedence, separates business intent from implementation mechanics.

This rationale governs the implementation work described in the [RuoYi Backend Capability Migration Plan](./ruoyi-backend-capability-migration.md).

## 2. Reference Hierarchy

| Layer | Repository | Authority | Primary question | May decide | Must not decide |
| --- | --- | --- | --- | --- | --- |
| 1 | `platform-template` | Binding | What fits this product, architecture, security model, and repository conventions? | Domain ownership, API contracts, data model, authentication boundaries, dependency versions, acceptance tests | Nothing is delegated automatically to a reference repository |
| 2 | `Nest-Admin-Soybean` | Advisory implementation evidence | How has a similar capability been implemented in NestJS and Prisma? | Candidate patterns, NestJS extension points, TypeScript boundaries, test scenarios | Product requirements, target naming, dependency adoption, security correctness |
| 3 | `RuoYi-Vue-Plus` | Advisory capability evidence | What enterprise capabilities, administration flows, and business rules are commonly required? | Capability inventory, rule discovery, edge-case prompts, operational workflows | Target framework, persistence approach, authentication stack, package structure |

The hierarchy is directional:

```text
RuoYi capability intent and business rules
                  ↓
NestJS/Prisma implementation options
                  ↓
platform-template decision, adaptation, tests, and ownership
```

It is not a fallback chain where lower layers override missing Layer 1 decisions. A missing target decision is a design task, not permission to copy the nearest reference.

## 3. Why Layer 1 Is the Authority

`platform-template` already defines the production constraints that references must satisfy:

- NestJS 11, Prisma 7, PostgreSQL, Redis, MinIO, Swagger, and Jest are the current backend stack in [`backend/package.json`](../backend/package.json).
- Tenant and platform identities use separate authentication modules in [`auth.module.ts`](../backend/src/domains/auth/auth.module.ts) and [`platform-auth.module.ts`](../backend/src/domains/platform-auth/platform-auth.module.ts).
- Tenant context and current Prisma helper behavior are local contracts in [`tenant.middleware.ts`](../backend/src/common/tenant/tenant.middleware.ts) and [`prisma.service.ts`](../backend/src/infrastructure/prisma/prisma.service.ts).
- Users, roles, menus, button permissions, SaaS plans, subscriptions, quotas, dictionaries, settings, logs, uploads, Redis tokens, and MinIO are existing capabilities assembled by [`app.module.ts`](../backend/src/app.module.ts).
- Tenant creation already has a local transactional bootstrap flow in [`tenant-bootstrap.service.ts`](../backend/src/domains/saas/tenant-bootstrap.service.ts).
- The local module generator is described in [`add-module.md`](./add-module.md).

These are not temporary defaults to be replaced by a more feature-rich reference. They are compatibility constraints. A reference proposal that conflicts with them must be adapted or rejected.

Layer 1 authority prevents three forms of architectural drift:

1. introducing a second authentication or persistence stack;
2. duplicating capabilities that already exist locally;
3. changing API, error, transaction, or module conventions indirectly through copied code.

## 4. Why Layer 2 Is Necessary for Implementation Fit

Layer 2 reduces the translation gap between enterprise capability descriptions and target-native implementation. Its value is implementation fit, risk discovery, and more reliable estimation—not permission to copy code.

`Nest-Admin-Soybean` is relevant because its server uses NestJS, Prisma, PostgreSQL-oriented configuration, JWT/Passport, Redis, scheduling, queues, validation, and tests, as shown in its [`apps/server/package.json`](../../Nest-Admin-Soybean/apps/server/package.json) and [`app.module.ts`](../../Nest-Admin-Soybean/apps/server/src/app.module.ts). Its code provides concrete examples of where capabilities can live in a NestJS application:

- Prisma client extension composition for soft delete, tenant behavior, and slow-query observation in [`prisma.service.ts`](../../Nest-Admin-Soybean/apps/server/src/infrastructure/prisma/prisma.service.ts);
- tenant query interception in [`tenant.extension.ts`](../../Nest-Admin-Soybean/apps/server/src/tenant/extensions/tenant.extension.ts);
- metadata, decorators, interceptors, and Prisma query builders for data permission in [`data-permission.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/data-permission.decorator.ts) and [`data-permission.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/data-permission.interceptor.ts);
- Redis-backed idempotency and owner-token distributed locking in [`idempotent.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/idempotent.interceptor.ts) and [`lock.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/lock.interceptor.ts);
- semantic audit metadata in [`audit.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/audit.decorator.ts) and [`audit.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/audit.interceptor.ts);
- transactions through a transaction host in [`transactional.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/transactional.decorator.ts);
- operational modules for departments, positions, clients, online sessions, notices, jobs, OSS, mail, SMS, and notifications under [`module`](../../Nest-Admin-Soybean/apps/server/src/module).

### What Layer 2 contributes

- NestJS-native extension points: guards, decorators, interceptors, modules, providers, and request context.
- Prisma-specific questions: query extension coverage, unique operations, transactions, nested writes, soft delete, and repository boundaries.
- TypeScript API shapes and dependency-injection boundaries that can be evaluated against Layer 1.
- Concrete failure modes and test cases that are hard to infer from a Java implementation.
- A bridge from RuoYi concepts to target-native design vocabulary without requiring direct translation.

### What goes wrong without Layer 2

| Counterfactual | Likely failure |
| --- | --- |
| Translate RuoYi tenant interceptors directly | MyBatis concepts are forced into services or controllers, producing scattered Prisma filters and incomplete operation coverage. |
| Translate Spring annotations literally | Decorators are added without understanding NestJS interceptor/guard registration, request scope, or transaction context. |
| Copy RuoYi service layering | The target accumulates mechanical Controller/Service/Mapper layers that do not fit existing NestJS modules. |
| Infer Prisma behavior from Java persistence | Unique operations, nested writes, relation connects, bulk operations, and `$transaction` paths are missed. |
| Design enterprise modules from names alone | API and service boundaries are invented without examples of how similar NestJS modules compose. |

Layer 2 therefore lowers implementation risk and estimation uncertainty. It does not prove that an implementation is safe or suitable.

## 5. Why Layer 3 Is Necessary for Capability Completeness

Layer 3 prevents the migration from becoming a narrow code-pattern exercise. The inspected RuoYi-Vue-Plus modules contain a broader enterprise capability catalog and more explicit administration concepts than the current target. Its value is business semantics and completeness prompts, not adoption of Java implementation mechanics.

Representative evidence includes:

- tenant-aware persistence and cache concepts in [`ruoyi-common-tenant`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-tenant);
- data-permission annotation, advice, handler, and interceptor behavior in [`ruoyi-common-mybatis`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-mybatis);
- reusable idempotency, rate limiting, Redis, logging, OSS, Excel, SSE, WebSocket, mail, SMS, social login, sensitive-data, and job modules under [`ruoyi-common`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common);
- clients, departments, positions, notices, operation logs, login logs, tenants, tenant packages, and OSS configuration in [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system);
- dedicated generator, job, and workflow modules under [`ruoyi-modules`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules);
- application module assembly and framework versions in the root [`pom.xml`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/pom.xml).

### What Layer 3 contributes

- A capability checklist wider than the inspected target and Layer 2 repositories.
- Business vocabulary and administration workflows: data scopes, client applications, online sessions, notices, organization structures, import/export, storage configuration, and job operations.
- Rule-discovery prompts: lifecycle states, hierarchy constraints, revocation behavior, logging semantics, retries, failure visibility, and administrative permissions.
- Evidence about which concerns benefit from reusable infrastructure rather than repeated business-module code.
- A way to distinguish broadly reusable platform capabilities from application-specific features.

### What goes wrong without Layer 3

| Counterfactual | Likely failure |
| --- | --- |
| Use only the target and Layer 2 | Migration scope follows whichever NestJS files happen to exist, rather than a deliberate enterprise capability inventory. |
| Implement data permission from a single sample | Important scope modes, organization relationships, custom scopes, export behavior, and administration rules may be omitted. |
| Implement sessions as token deletion only | Client policy, device metadata, tenant administration, force logout, password-change revocation, and audit requirements remain undefined. |
| Implement imports as file parsing only | Dictionary conversion, row errors, authorization parity, large-file behavior, and operational history are overlooked. |
| Implement jobs as scheduled functions only | Enablement, manual execution, locking, retries, timeouts, execution history, and operator visibility are not considered. |

Layer 3 therefore lowers product incompleteness and business-rule omission risk. It does not establish how the target should implement a capability.

## 6. Why Both Reference Layers Are Required

The two advisory layers reduce different risks:

| Decision dimension | Layer 2 contribution | Layer 3 contribution | Layer 1 decision |
| --- | --- | --- | --- |
| Capability scope | Shows implemented NestJS modules and endpoints | Shows mature enterprise feature families and workflows | Selects the smallest product-relevant scope |
| Framework integration | Demonstrates guards, interceptors, decorators, providers, and Prisma extensions | Shows the original cross-cutting intent | Chooses the local module and policy boundary |
| Persistence | Exposes Prisma operation and transaction concerns | Exposes tenant/data-scope invariants and lifecycle rules | Defines Prisma 7 and PostgreSQL behavior |
| Security | Supplies testable NestJS mechanisms and counterexamples | Supplies enterprise authorization and audit expectations | Defines fail-closed semantics and threat tests |
| Operations | Demonstrates queues, metrics, tracing, jobs, and session modules | Supplies administration workflows and failure cases | Selects dependencies and service objectives |
| Frontend/API fit | Shares a Soybean-oriented full-stack context | Supplies established management-system concepts | Preserves local DTO, response, permission, and route contracts |

Layer 2 without Layer 3 can produce technically idiomatic but behaviorally incomplete features. Layer 3 without Layer 2 can produce broad requirements implemented through awkward or unsafe framework translation. Layer 1 turns both kinds of evidence into a controlled target change.

## 7. Capability Mapping

| Capability | Layer 1 baseline/authority | Layer 2 implementation evidence | Layer 3 capability evidence | Recommended use |
| --- | --- | --- | --- | --- |
| Tenant isolation | Tenant context plus opt-in Prisma helpers in [`prisma.service.ts`](../backend/src/infrastructure/prisma/prisma.service.ts) | Prisma `$extends` query interception in [`tenant.extension.ts`](../../Nest-Admin-Soybean/apps/server/src/tenant/extensions/tenant.extension.ts) | Tenant line handler and cache prefixing in [`ruoyi-common-tenant`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-tenant) | Design a fail-closed Layer 1 Prisma 7 policy; use both references for operation coverage and invariants. |
| Data permission | Existing RBAC guards; no complete record-scope engine | Decorator, context, interceptor, and Prisma builder in [`data-permission.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/data-permission.decorator.ts) | Data-permission advice/interceptor and department scopes in [`ruoyi-common-mybatis`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-mybatis) | Adopt scope vocabulary from Layer 3 and NestJS boundaries from Layer 2; rewrite fail-closed policy locally. |
| Idempotency | Redis primitives already exist in [`redis.service.ts`](../backend/src/infrastructure/redis/redis.service.ts) | Decorator/interceptor example in [`idempotent.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/idempotent.decorator.ts) | Dedicated [`ruoyi-common-idempotent`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-idempotent) module | Extend local Redis infrastructure and bind keys to target tenant/actor semantics. |
| Rate limiting | Tenant-login throttle exists in [`login-throttle.service.ts`](../backend/src/domains/auth/services/login-throttle.service.ts); no general endpoint policy | Global and custom throttle guards assembled in [`app.module.ts`](../../Nest-Admin-Soybean/apps/server/src/app.module.ts) | Declarative [`ruoyi-common-ratelimiter`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-ratelimiter) module | Generalize the Layer 1 throttle with explicit endpoint dimensions and outage behavior. |
| Distributed locks | No shared lock abstraction | Owner-token and Lua release example in [`lock.interceptor.ts`](../../Nest-Admin-Soybean/apps/server/src/core/interceptors/lock.interceptor.ts) | Redis locking use cases in RuoYi demo/common infrastructure | Adopt the owner-safe algorithm, then add target key namespaces, telemetry, and tests. |
| Audit | Existing global operation-log interceptor in [`operation-log.interceptor.ts`](../backend/src/common/interceptors/operation-log.interceptor.ts) | Explicit semantic metadata and CLS context in [`audit.decorator.ts`](../../Nest-Admin-Soybean/apps/server/src/core/decorators/audit.decorator.ts) | Log annotation/aspect and operation/login log models in [`ruoyi-common-log`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-log) | Enhance the existing Layer 1 pipeline; do not create a parallel logger. |
| Organizations and positions | Not yet modeled | Department and position services in [`dept.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/dept/dept.service.ts) and [`post.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/post/post.service.ts) | Department, role-department, user-position, and position models in [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system) | Use Layer 3 rules to define a generic organization model and Layer 2 to estimate NestJS/Prisma implementation. |
| Client applications | Separate platform/tenant auth must remain | CRUD and timeout/grant fields in [`client.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/client/client.service.ts) | `SysClient` management in [`ruoyi-system`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-system) | Configure existing auth domains; never merge their identities. |
| Online sessions | Tenant access/refresh tokens and platform access tokens are stored by [`redis.service.ts`](../backend/src/infrastructure/redis/redis.service.ts) | Online listing and token deletion in [`online.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/monitor/online/online.service.ts) | Online-user and force-logout administration in RuoYi system monitoring | Add a target-specific session index and authorization; do not expose raw tokens or copy key scans. |
| Notices/messages | Not yet present | Notice and notify modules under [`module/system`](../../Nest-Admin-Soybean/apps/server/src/module/system) | Notice plus SSE/WebSocket support in RuoYi system/common modules | Derive targeting and lifecycle rules, starting with persistence and SSE only if required. |
| Excel import/export | Export permissions exist in seed data, but no shared backend facility | ExcelJS and export examples such as [`post.service.ts`](../../Nest-Admin-Soybean/apps/server/src/module/system/post/post.service.ts) | Conversion, validation, and listener support in [`ruoyi-common-excel`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-excel) | Build explicit Layer 1 schemas with authorization parity and bounded workloads. |
| Object storage | MinIO upload, download, delete, listing, and presigned operations are implemented in [`minio.service.ts`](../backend/src/infrastructure/minio/minio.service.ts) | OSS and OSS-config modules under [`module/resource`](../../Nest-Admin-Soybean/apps/server/src/module/resource) | Provider factory/client and OSS configuration in [`ruoyi-common-oss`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-common/ruoyi-common-oss) | Wrap MinIO with a local provider contract; do not replace it. |
| Jobs | NestJS scheduling already initialized | Job, job-log, Bull, and scheduling patterns in [`module/monitor/job`](../../Nest-Admin-Soybean/apps/server/src/module/monitor/job) | Job module and SnailJob integration in [`ruoyi-job`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-job) | Start with a limited Layer 1 job administration feature; defer specialized orchestration. |
| Generator | Existing `generate:module` is authoritative | Generator metadata, preview, history, datasource, and template modules under [`module/system/tool`](../../Nest-Admin-Soybean/apps/server/src/module/system/tool) | RuoYi generator module in [`ruoyi-generator`](../../ruoyi-reference-fullstack/RuoYi-Vue-Plus/ruoyi-modules/ruoyi-generator) | Enhance the existing command after conventions stabilize; do not import either generator. |

## 8. Adoption and Non-Copy Boundaries

### Layer 2: adopt as evidence, not source code

Safe inputs from Layer 2 include:

- candidate NestJS boundaries and registration points;
- Prisma operation coverage checklists;
- DTO and module decomposition ideas;
- transaction, session, cache, audit, and observability test scenarios;
- estimates of implementation complexity.

Do not copy directly:

- package versions or the dependency set; Layer 2 uses NestJS 10 and Prisma 5 while Layer 1 currently uses NestJS 11 and Prisma 7;
- global provider ordering without verifying Layer 1 bootstrap behavior;
- tenant defaults, super-tenant bypass behavior, cache keys, secrets, or environment assumptions;
- response envelopes, exception types, database naming, enum values, route paths, or Chinese messages;
- entire modules or repository layers that duplicate Layer 1 code;
- scalability-sensitive operations such as broad Redis key scans;
- behavior that fails open when tenant or data-scope context is absent.

Specific cautions revealed by inspection:

- Layer 2's tenant extension can return an unfiltered query when no tenant ID is present and can assign a super-tenant ID during creation. Layer 1 requires fail-closed tenant access, so these semantics must not be copied.
- Layer 2's data-permission builder can return an empty filter when a department scope resolves to no department IDs. Layer 1 must treat an empty authorized set as no access, not all access.
- Layer 2's online-session service enumerates Redis keys and maps stored token data. Layer 1 should use a bounded session index and must not expose raw tokens.

These cautions demonstrate why Layer 2 is a design reference rather than an acceptance oracle.

### Layer 3: adopt behavior, not framework mechanics

Safe inputs from Layer 3 include:

- capability names and relationships;
- business states, scope modes, lifecycle rules, and operator workflows;
- cross-cutting concerns worth centralizing;
- negative scenarios and permission boundaries;
- configuration and administration requirements.

Do not copy directly:

- Sa-Token authentication or session APIs;
- MyBatis-Plus mappers, query wrappers, interceptors, or dynamic datasource code;
- Spring annotations, aspects, starters, BOMs, configuration classes, or Boot Admin;
- Java Controller/Service/Mapper templates;
- p6spy, SnailJob server, or workflow infrastructure without a Layer 1 requirement;
- schema names, default credentials, sample secrets, RSA/AES material, or environment files;
- feature breadth solely to claim parity.

### Layer 1: extend before creating

Before adopting any reference mechanism, search Layer 1 for an existing capability. The default action is to enhance the current service or module:

- strengthen `PrismaService` and tenant context rather than add a second client;
- extend `RedisService` rather than add an unrelated Redis wrapper;
- enhance the operation-log pipeline rather than introduce a parallel audit database;
- wrap `MinioService` rather than replace storage;
- extend `generate:module` rather than add another generator;
- preserve both existing authentication domains.

## 9. Conflict-Resolution Precedence

When references disagree, use the following order:

1. **Security and legal obligations.** Fail-closed isolation, least privilege, secret handling, audit integrity, and applicable compliance override convenience and compatibility.
2. **Approved Layer 1 architecture decisions and repository specifications.** Local identity boundaries, stack, module conventions, API contracts, and data ownership are binding.
3. **Observed Layer 1 runtime behavior and regression contracts.** Existing supported behavior must not change accidentally.
4. **Capability-specific acceptance criteria in the migration plan.** Tests and measurable outcomes outrank structural resemblance to a reference.
5. **Layer 2 implementation evidence.** Prefer it for NestJS/Prisma mechanics only after compatibility and safety validation.
6. **Layer 3 capability evidence.** Prefer it for business intent, scope, and edge cases; adapt mechanics completely.
7. **New local design.** When neither reference satisfies the higher rules, design and document a target-specific solution.

Common conflicts resolve as follows:

| Conflict | Resolution |
| --- | --- |
| Layer 2 offers a convenient pattern that fails open | Reject or rewrite it to satisfy Layer 1 security gates. |
| Layer 3 supports more scope modes than the product needs | Implement only confirmed modes, but preserve an extensible policy contract. |
| Layer 2 and Layer 3 use different field names or states | Define Layer 1 terminology from product meaning; add an explicit mapping in the design note. |
| A reference duplicates a Layer 1 module | Extend Layer 1 and import only missing behavior or tests. |
| A reference requires a new dependency | Approve only after showing the existing stack cannot meet the requirement and documenting operational cost. |
| Frontend expectations conflict with a backend reference | Preserve or explicitly version the Layer 1 API contract; do not change it through incidental copying. |

Every conflict must be recorded with the applicable precedence item, selected outcome, rejected alternatives, evidence links, owner, and validating test or review. A conflict with any of those fields missing remains unresolved and blocks adoption.

## 10. Evidence and Acceptance Gates

No capability proceeds directly from reference discovery to implementation. It must pass all gates relevant to its layer. Each gate is binary: the decision record must link every required artifact, name the reviewer and review date, and mark every pass criterion satisfied. Missing evidence or an unresolved criterion is a gate failure, not a conditional pass.

### Layer 1 authority gate

Required evidence:

- inventory of existing local code, schema, configuration, tests, and frontend consumers;
- a statement of whether the work extends, replaces, or creates a capability;
- data flow across controller, service/policy, Prisma, Redis or external systems, API response, and frontend;
- compatibility impact on platform and tenant identities;
- security, migration, observability, rollback, and ownership decisions.

Pass criteria:

- the baseline inventory links at least one inspected artifact for every applicable category: code, schema, configuration, tests, and frontend consumer;
- the decision labels the capability as extend, replace, or create and names its Layer 1 owner;
- no parallel authentication, persistence, cache, audit, storage, or generator stack is introduced;
- acceptance test cases have identifiers and expected outcomes before implementation;
- every repository-specification deviation links an approved architecture decision; no unapproved deviation remains.

### Layer 2 implementation-reference gate

Required evidence:

- exact files and code paths inspected;
- relevant dependency and framework version differences;
- identified assumptions about request context, global providers, transactions, Redis, and Prisma operations;
- at least one negative or failure-path test derived from the implementation;
- a list of code and semantics explicitly not copied.

Pass criteria:

- the proposed design is rewritten in Layer 1 terminology and module boundaries;
- the version comparison records the exact Layer 1 and Layer 2 NestJS and Prisma versions;
- every Layer 2 pattern considered is marked adopt, adapt, or reject with a reason;
- any framework-specific pattern retained has a passing Layer 1 compatibility spike or automated test on NestJS 11 and Prisma 7;
- missing-context, concurrency, bulk, relation, transaction, and outage behavior each has an expected outcome or is explicitly marked not applicable with a reason;
- copied code is not used as proof of correctness.

### Layer 3 capability-reference gate

Required evidence:

- exact RuoYi modules, models, annotations, services, or controllers inspected;
- extracted business rules stated independently of Java/Spring terminology;
- product relevance for each selected rule;
- explicit exclusions for unsupported or unnecessary feature breadth;
- a mapping from source concepts to Layer 1 domain terms.

Pass criteria:

- no Java/Spring/MyBatis/Sa-Token implementation is translated mechanically;
- every selected business rule maps an exact Layer 3 source artifact to a Layer 1 term, target use case, and behavior-test identifier;
- every inspected but excluded rule has a recorded exclusion reason;
- source defaults and secrets are excluded;
- all acceptance criteria are expressed as observable behavior rather than code similarity.

### Combined adoption gate

A capability is ready for implementation only when a short decision record contains:

1. Layer 1 baseline and owner;
2. Layer 2 implementation findings and rejected semantics;
3. Layer 3 business rules and excluded scope;
4. proposed Layer 1 data/API/module design;
5. measurable security, functional, and operational tests;
6. migration and rollback plan;
7. dependency and maintenance cost.

For high-risk capabilities such as tenant isolation, data permission, sessions, encryption, and external messaging, the gate also requires adversarial tests and an explicit failure-mode review.

The combined gate passes only when all seven decision-record fields are complete, every applicable per-layer gate passes, the named Layer 1 owner approves the record, and no conflict or high-risk review remains open.

## 11. Recommended Workflow

Use the following sequence for each capability work package:

1. **Start from Layer 1.** Search local modules, schema, DTOs, frontend API usage, tests, and specifications. Record the current behavior and gap.
2. **Inspect Layer 3 for intent.** Extract capability scope, lifecycle, operator actions, permissions, edge cases, and failure expectations without copying framework terminology.
3. **Inspect Layer 2 for mechanics.** Identify possible NestJS/Prisma boundaries, operation coverage, dependency needs, and concrete failure cases.
4. **Triangulate.** Produce a mapping table: source concept, Layer 2 pattern, Layer 1 baseline, target decision, rejection reason, and test.
5. **Write the Layer 1 contract.** Define persistence, API, authorization, tenant behavior, errors, observability, frontend impact, migration, and rollback.
6. **Review the non-copy list.** Explicitly confirm which source and Layer 2 details will not enter the target.
7. **Implement a vertical slice.** Prefer one complete path over broad scaffolding. Include database, policy, API, tests, and required frontend contract changes.
8. **Run acceptance gates.** Verify security and failure paths before expanding to other modules.
9. **Update local specifications.** Once behavior is established, Layer 1 documentation becomes the future authority; references are no longer needed for ordinary maintenance.

For the first migration phase, apply this workflow to mandatory tenant isolation. It exercises the hierarchy clearly: RuoYi supplies the invariant, Nest-Admin-Soybean supplies a Prisma-extension example and its pitfalls, and `platform-template` defines fail-closed behavior, explicit platform bypass, Prisma 7 compatibility, and adversarial tests.

## 12. Risks and Controls

| Risk | Consequence | Control |
| --- | --- | --- |
| Reference authority inversion | Layer 1 is reshaped around a more feature-rich repository | Require Layer 1 baseline and owner at every adoption gate |
| Cargo-cult copying from Layer 2 | Hidden assumptions, version incompatibility, or fail-open behavior enters production | File-level inspection, version comparison, rejected-semantics list, negative tests |
| Mechanical translation from Layer 3 | Java/Spring abstractions leak into NestJS modules and Prisma queries | Extract behavior first; prohibit framework translation as an acceptance measure |
| Feature-parity pressure | Unneeded workflow, messaging, multi-datasource, or scheduler complexity expands scope | Product-use-case requirement and P2 architecture decisions |
| Selective evidence | Only successful reference paths are copied | Require counterfactuals, outage paths, concurrency cases, and adversarial tests |
| Existing capability duplication | Two caches, audit pipelines, token stores, or generators diverge | Extend-before-create rule and repository search evidence |
| Reference version drift | Future reference changes silently alter target expectations | Pin evidence to inspected files and date in each work package; never auto-sync |
| API/frontend mismatch | Backend resemblance breaks local consumers | Cross-layer contract mapping and regression tests |
| Sensitive defaults copied | Credentials or cryptographic material enter the repository | Explicit secret exclusion and configuration review |
| Documentation becomes aspirational | Decisions are not enforced in implementation | Convert accepted decisions into Layer 1 specs, tests, and code review checks |

## 13. Conclusion

The three-layer hierarchy is necessary because the migration has two independent uncertainty problems: enterprise capability completeness and target-native implementation. `RuoYi-Vue-Plus` is the stronger source for the first; `Nest-Admin-Soybean` is the closer source for the second. Neither is authoritative for `platform-template`.

Layer 1 remains the decision owner because it contains the real product boundaries, current code, dependency versions, data model, authentication split, and regression obligations. Layer 2 should shorten the path from a capability idea to a NestJS/Prisma design while exposing implementation pitfalls. Layer 3 should broaden the business-rule and operational checklist while remaining framework-independent.

The governing rule is simple: discover behavior from Layer 3, evaluate mechanics through Layer 2, and accept only a Layer 1 design proven by local tests and operational evidence.
