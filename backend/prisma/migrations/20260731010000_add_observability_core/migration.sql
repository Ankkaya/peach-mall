-- Stable observability workflow enums.
CREATE TYPE "ActorDomain" AS ENUM ('TENANT', 'PLATFORM', 'SYSTEM', 'ANONYMOUS');
CREATE TYPE "LogProcessStatus" AS ENUM ('OPEN', 'PROCESSING', 'RESOLVED', 'IGNORED');
CREATE TYPE "AlertLifecycle" AS ENUM ('FIRING', 'RESOLVED', 'ACKNOWLEDGED');
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'DEAD');
CREATE TYPE "RetentionRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

ALTER TYPE "LoginLogType" ADD VALUE IF NOT EXISTS 'LOCK';
ALTER TYPE "LoginLogType" ADD VALUE IF NOT EXISTS 'UNLOCK';
ALTER TYPE "LoginLogType" ADD VALUE IF NOT EXISTS 'RISK_REJECTED';

-- Existing log tables are extended additively. Idempotency keys remain nullable,
-- so a normal PostgreSQL unique index accepts every pre-observability NULL row.
ALTER TABLE "OperationLog"
  ADD COLUMN "eventId" TEXT,
  ADD COLUMN "actorDomain" "ActorDomain" NOT NULL DEFAULT 'TENANT',
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "traceId" TEXT,
  ADD COLUMN "semanticAction" TEXT,
  ADD COLUMN "source" TEXT,
  ADD COLUMN "success" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "beforeValue" JSONB,
  ADD COLUMN "afterValue" JSONB,
  ADD COLUMN "diff" JSONB,
  ADD COLUMN "truncated" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "originalBytes" INTEGER;

ALTER TABLE "LoginLog"
  ADD COLUMN "eventId" TEXT,
  ADD COLUMN "actorDomain" "ActorDomain" NOT NULL DEFAULT 'TENANT',
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "traceId" TEXT,
  ADD COLUMN "reasonCode" TEXT;

ALTER TABLE "UploadRecord"
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "traceId" TEXT;

ALTER TABLE "PlatformOperationLog"
  ADD COLUMN "eventId" TEXT,
  ADD COLUMN "actorDomain" "ActorDomain" NOT NULL DEFAULT 'PLATFORM',
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "traceId" TEXT,
  ADD COLUMN "semanticAction" TEXT,
  ADD COLUMN "source" TEXT,
  ADD COLUMN "targetType" TEXT,
  ADD COLUMN "beforeValue" JSONB,
  ADD COLUMN "afterValue" JSONB,
  ADD COLUMN "diff" JSONB,
  ADD COLUMN "truncated" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "originalBytes" INTEGER,
  ADD COLUMN "ip" TEXT,
  ADD COLUMN "userAgent" TEXT,
  ADD COLUMN "method" TEXT,
  ADD COLUMN "path" TEXT,
  ADD COLUMN "statusCode" INTEGER,
  ADD COLUMN "duration" INTEGER;

CREATE UNIQUE INDEX "OperationLog_eventId_key" ON "OperationLog"("eventId");
CREATE INDEX "OperationLog_tenantId_createdAt_idx" ON "OperationLog"("tenantId", "createdAt");
CREATE INDEX "OperationLog_requestId_idx" ON "OperationLog"("requestId");
CREATE INDEX "OperationLog_traceId_idx" ON "OperationLog"("traceId");
CREATE UNIQUE INDEX "LoginLog_eventId_key" ON "LoginLog"("eventId");
CREATE INDEX "LoginLog_tenantId_createdAt_idx" ON "LoginLog"("tenantId", "createdAt");
CREATE INDEX "LoginLog_requestId_idx" ON "LoginLog"("requestId");
CREATE INDEX "LoginLog_traceId_idx" ON "LoginLog"("traceId");
CREATE INDEX "UploadRecord_tenantId_createdAt_idx" ON "UploadRecord"("tenantId", "createdAt");
CREATE INDEX "UploadRecord_requestId_idx" ON "UploadRecord"("requestId");
CREATE INDEX "UploadRecord_traceId_idx" ON "UploadRecord"("traceId");
CREATE UNIQUE INDEX "PlatformOperationLog_eventId_key" ON "PlatformOperationLog"("eventId");
CREATE INDEX "PlatformOperationLog_requestId_idx" ON "PlatformOperationLog"("requestId");
CREATE INDEX "PlatformOperationLog_traceId_idx" ON "PlatformOperationLog"("traceId");

-- High-volume access logs are partitioned by event time. PostgreSQL requires
-- every primary/unique key on a partitioned table to include the partition key.
CREATE TABLE "ApiAccessLog" (
  "id" SERIAL NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "userId" INTEGER,
  "username" TEXT,
  "requestId" TEXT NOT NULL,
  "traceId" TEXT,
  "route" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "statusCode" INTEGER NOT NULL,
  "duration" INTEGER NOT NULL,
  "ip" TEXT,
  "userAgent" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3) NOT NULL,
  "slow" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "ApiAccessLog_pkey" PRIMARY KEY ("id", "createdAt"),
  CONSTRAINT "ApiAccessLog_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
) PARTITION BY RANGE ("createdAt");

-- Retention scheduling calls this helper before each month begins. Identifier
-- generation is internal and values are quoted by format(), not caller input.
CREATE OR REPLACE FUNCTION "create_api_access_log_partition"(partition_month date)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  partition_start date := date_trunc('month', partition_month)::date;
  partition_end date := (partition_start + INTERVAL '1 month')::date;
  partition_name text := 'ApiAccessLog_' || to_char(partition_start, 'YYYY_MM');
BEGIN
  IF partition_month IS NULL THEN
    RAISE EXCEPTION 'partition_month must not be null';
  END IF;

  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF "ApiAccessLog" FOR VALUES FROM (%L) TO (%L)',
    partition_name,
    partition_start,
    partition_end
  );
END;
$$;

SELECT "create_api_access_log_partition"(date_trunc('month', CURRENT_DATE)::date);
SELECT "create_api_access_log_partition"((date_trunc('month', CURRENT_DATE) + INTERVAL '1 month')::date);
CREATE TABLE "ApiAccessLog_default" PARTITION OF "ApiAccessLog" DEFAULT;

CREATE INDEX "ApiAccessLog_tenantId_createdAt_idx" ON "ApiAccessLog"("tenantId", "createdAt");
CREATE INDEX "ApiAccessLog_actorDomain_createdAt_idx" ON "ApiAccessLog"("actorDomain", "createdAt");
CREATE INDEX "ApiAccessLog_requestId_createdAt_idx" ON "ApiAccessLog"("requestId", "createdAt");
CREATE INDEX "ApiAccessLog_traceId_createdAt_idx" ON "ApiAccessLog"("traceId", "createdAt");
CREATE INDEX "ApiAccessLog_route_createdAt_idx" ON "ApiAccessLog"("route", "createdAt");
CREATE INDEX "ApiAccessLog_statusCode_createdAt_idx" ON "ApiAccessLog"("statusCode", "createdAt");

CREATE TABLE "ApiErrorLog" (
  "id" SERIAL NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "userId" INTEGER,
  "username" TEXT,
  "requestId" TEXT,
  "traceId" TEXT,
  "aggregationKey" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "exceptionClass" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "exceptionStack" TEXT,
  "route" TEXT,
  "method" TEXT,
  "statusCode" INTEGER,
  "firstOccurredAt" TIMESTAMP(3) NOT NULL,
  "lastOccurredAt" TIMESTAMP(3) NOT NULL,
  "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
  "processStatus" "LogProcessStatus" NOT NULL DEFAULT 'OPEN',
  "processedByUserId" INTEGER,
  "processNote" TEXT,
  "processedAt" TIMESTAMP(3),
  "truncated" BOOLEAN NOT NULL DEFAULT false,
  "originalBytes" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApiErrorLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ApiErrorLog_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "FrontendErrorLog" (
  "id" SERIAL NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "userId" INTEGER,
  "username" TEXT,
  "requestId" TEXT,
  "traceId" TEXT,
  "aggregationKey" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "stack" TEXT,
  "route" TEXT,
  "buildVersion" TEXT NOT NULL,
  "browser" TEXT,
  "firstOccurredAt" TIMESTAMP(3) NOT NULL,
  "lastOccurredAt" TIMESTAMP(3) NOT NULL,
  "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
  "processStatus" "LogProcessStatus" NOT NULL DEFAULT 'OPEN',
  "processedByUserId" INTEGER,
  "processNote" TEXT,
  "processedAt" TIMESTAMP(3),
  "truncated" BOOLEAN NOT NULL DEFAULT false,
  "originalBytes" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FrontendErrorLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FrontendErrorLog_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "JobExecutionLog" (
  "id" SERIAL NOT NULL,
  "eventId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "actorId" INTEGER,
  "username" TEXT,
  "requestId" TEXT,
  "traceId" TEXT,
  "jobName" TEXT NOT NULL,
  "trigger" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "attempt" INTEGER NOT NULL DEFAULT 1,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "finishedAt" TIMESTAMP(3),
  "duration" INTEGER,
  "result" JSONB,
  "error" TEXT,
  "truncated" BOOLEAN NOT NULL DEFAULT false,
  "originalBytes" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "JobExecutionLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "JobExecutionLog_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AlertEvent" (
  "id" SERIAL NOT NULL,
  "eventId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "fingerprint" TEXT NOT NULL,
  "ruleName" TEXT NOT NULL,
  "severity" TEXT,
  "labels" JSONB,
  "annotations" JSONB,
  "lifecycle" "AlertLifecycle" NOT NULL DEFAULT 'FIRING',
  "startsAt" TIMESTAMP(3) NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  "acknowledgedAt" TIMESTAMP(3),
  "acknowledgedByUserId" INTEGER,
  "acknowledgeNote" TEXT,
  "notificationStatus" TEXT,
  "notificationError" TEXT,
  "repeatCount" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AlertEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AlertEvent_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AuditOutbox" (
  "id" SERIAL NOT NULL,
  "eventId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "actorId" INTEGER,
  "payload" JSONB NOT NULL,
  "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextRetryAt" TIMESTAMP(3),
  "claimedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuditOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditOutbox_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LogDeadLetter" (
  "id" SERIAL NOT NULL,
  "eventId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "eventType" TEXT NOT NULL,
  "summary" JSONB NOT NULL,
  "status" "DeliveryStatus" NOT NULL DEFAULT 'DEAD',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "failedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogDeadLetter_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogDeadLetter_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LogArchiveManifest" (
  "id" SERIAL NOT NULL,
  "archiveId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "logType" TEXT NOT NULL,
  "rangeStart" TIMESTAMP(3) NOT NULL,
  "rangeEnd" TIMESTAMP(3) NOT NULL,
  "objectKey" TEXT NOT NULL,
  "recordCount" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "formatVersion" INTEGER NOT NULL DEFAULT 1,
  "verifiedAt" TIMESTAMP(3),
  "error" TEXT,
  "createdByUserId" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogArchiveManifest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogArchiveManifest_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LogRetentionRun" (
  "id" SERIAL NOT NULL,
  "runId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "logType" TEXT NOT NULL,
  "status" "RetentionRunStatus" NOT NULL DEFAULT 'RUNNING',
  "rangeStart" TIMESTAMP(3),
  "rangeEnd" TIMESTAMP(3),
  "archivedCount" INTEGER NOT NULL DEFAULT 0,
  "deletedCount" INTEGER NOT NULL DEFAULT 0,
  "manifestId" INTEGER,
  "initiatedByUserId" INTEGER,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogRetentionRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogRetentionRun_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PlatformLoginLog" (
  "id" SERIAL NOT NULL,
  "eventId" TEXT NOT NULL,
  "platformUserId" INTEGER,
  "username" TEXT,
  "actorDomain" "ActorDomain" NOT NULL DEFAULT 'PLATFORM',
  "requestId" TEXT,
  "traceId" TEXT,
  "type" "LoginLogType" NOT NULL,
  "ip" TEXT,
  "userAgent" TEXT,
  "success" BOOLEAN NOT NULL DEFAULT true,
  "reasonCode" TEXT,
  "message" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PlatformLoginLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlatformLoginLog_platformUserId_fkey" FOREIGN KEY ("platformUserId")
    REFERENCES "PlatformUser"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "JobExecutionLog_eventId_key" ON "JobExecutionLog"("eventId");
CREATE INDEX "JobExecutionLog_tenantId_createdAt_idx" ON "JobExecutionLog"("tenantId", "createdAt");
CREATE INDEX "JobExecutionLog_actorDomain_createdAt_idx" ON "JobExecutionLog"("actorDomain", "createdAt");
CREATE INDEX "JobExecutionLog_jobName_createdAt_idx" ON "JobExecutionLog"("jobName", "createdAt");
CREATE INDEX "JobExecutionLog_status_createdAt_idx" ON "JobExecutionLog"("status", "createdAt");
CREATE INDEX "JobExecutionLog_requestId_idx" ON "JobExecutionLog"("requestId");
CREATE INDEX "JobExecutionLog_traceId_idx" ON "JobExecutionLog"("traceId");

CREATE UNIQUE INDEX "AlertEvent_eventId_key" ON "AlertEvent"("eventId");
CREATE INDEX "AlertEvent_tenantId_createdAt_idx" ON "AlertEvent"("tenantId", "createdAt");
CREATE INDEX "AlertEvent_actorDomain_createdAt_idx" ON "AlertEvent"("actorDomain", "createdAt");
CREATE INDEX "AlertEvent_fingerprint_createdAt_idx" ON "AlertEvent"("fingerprint", "createdAt");
CREATE INDEX "AlertEvent_lifecycle_createdAt_idx" ON "AlertEvent"("lifecycle", "createdAt");

CREATE UNIQUE INDEX "AuditOutbox_eventId_key" ON "AuditOutbox"("eventId");
CREATE INDEX "AuditOutbox_tenantId_createdAt_idx" ON "AuditOutbox"("tenantId", "createdAt");
CREATE INDEX "AuditOutbox_actorDomain_createdAt_idx" ON "AuditOutbox"("actorDomain", "createdAt");
CREATE INDEX "AuditOutbox_status_nextRetryAt_idx" ON "AuditOutbox"("status", "nextRetryAt");

CREATE UNIQUE INDEX "LogDeadLetter_eventId_key" ON "LogDeadLetter"("eventId");
CREATE INDEX "LogDeadLetter_tenantId_createdAt_idx" ON "LogDeadLetter"("tenantId", "createdAt");
CREATE INDEX "LogDeadLetter_actorDomain_createdAt_idx" ON "LogDeadLetter"("actorDomain", "createdAt");
CREATE INDEX "LogDeadLetter_status_failedAt_idx" ON "LogDeadLetter"("status", "failedAt");

CREATE UNIQUE INDEX "LogArchiveManifest_archiveId_key" ON "LogArchiveManifest"("archiveId");
CREATE UNIQUE INDEX "LogArchiveManifest_objectKey_key" ON "LogArchiveManifest"("objectKey");
CREATE INDEX "LogArchiveManifest_tenantId_createdAt_idx" ON "LogArchiveManifest"("tenantId", "createdAt");
CREATE INDEX "LogArchiveManifest_actorDomain_createdAt_idx" ON "LogArchiveManifest"("actorDomain", "createdAt");
CREATE INDEX "LogArchiveManifest_logType_rangeStart_rangeEnd_idx" ON "LogArchiveManifest"("logType", "rangeStart", "rangeEnd");
CREATE INDEX "LogArchiveManifest_status_createdAt_idx" ON "LogArchiveManifest"("status", "createdAt");

CREATE UNIQUE INDEX "LogRetentionRun_runId_key" ON "LogRetentionRun"("runId");
CREATE INDEX "LogRetentionRun_tenantId_createdAt_idx" ON "LogRetentionRun"("tenantId", "createdAt");
CREATE INDEX "LogRetentionRun_actorDomain_createdAt_idx" ON "LogRetentionRun"("actorDomain", "createdAt");
CREATE INDEX "LogRetentionRun_status_startedAt_idx" ON "LogRetentionRun"("status", "startedAt");
CREATE INDEX "LogRetentionRun_logType_startedAt_idx" ON "LogRetentionRun"("logType", "startedAt");

CREATE INDEX "ApiErrorLog_tenantId_createdAt_idx" ON "ApiErrorLog"("tenantId", "createdAt");
CREATE UNIQUE INDEX "ApiErrorLog_aggregationKey_key" ON "ApiErrorLog"("aggregationKey");
CREATE INDEX "ApiErrorLog_tenantId_lastOccurredAt_idx" ON "ApiErrorLog"("tenantId", "lastOccurredAt");
CREATE INDEX "ApiErrorLog_actorDomain_lastOccurredAt_idx" ON "ApiErrorLog"("actorDomain", "lastOccurredAt");
CREATE INDEX "ApiErrorLog_fingerprint_idx" ON "ApiErrorLog"("fingerprint");
CREATE INDEX "ApiErrorLog_processStatus_lastOccurredAt_idx" ON "ApiErrorLog"("processStatus", "lastOccurredAt");
CREATE INDEX "ApiErrorLog_requestId_idx" ON "ApiErrorLog"("requestId");
CREATE INDEX "ApiErrorLog_traceId_idx" ON "ApiErrorLog"("traceId");

CREATE INDEX "FrontendErrorLog_tenantId_createdAt_idx" ON "FrontendErrorLog"("tenantId", "createdAt");
CREATE UNIQUE INDEX "FrontendErrorLog_aggregationKey_key" ON "FrontendErrorLog"("aggregationKey");
CREATE INDEX "FrontendErrorLog_tenantId_lastOccurredAt_idx" ON "FrontendErrorLog"("tenantId", "lastOccurredAt");
CREATE INDEX "FrontendErrorLog_actorDomain_lastOccurredAt_idx" ON "FrontendErrorLog"("actorDomain", "lastOccurredAt");
CREATE INDEX "FrontendErrorLog_fingerprint_idx" ON "FrontendErrorLog"("fingerprint");
CREATE INDEX "FrontendErrorLog_processStatus_lastOccurredAt_idx" ON "FrontendErrorLog"("processStatus", "lastOccurredAt");
CREATE INDEX "FrontendErrorLog_requestId_idx" ON "FrontendErrorLog"("requestId");
CREATE INDEX "FrontendErrorLog_traceId_idx" ON "FrontendErrorLog"("traceId");

CREATE UNIQUE INDEX "PlatformLoginLog_eventId_key" ON "PlatformLoginLog"("eventId");
CREATE INDEX "PlatformLoginLog_platformUserId_idx" ON "PlatformLoginLog"("platformUserId");
CREATE INDEX "PlatformLoginLog_createdAt_idx" ON "PlatformLoginLog"("createdAt");
CREATE INDEX "PlatformLoginLog_requestId_idx" ON "PlatformLoginLog"("requestId");
CREATE INDEX "PlatformLoginLog_traceId_idx" ON "PlatformLoginLog"("traceId");
