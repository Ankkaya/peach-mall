-- Durable restore staging and asynchronous export metadata. This migration is
-- additive and does not rewrite existing observability tables.
CREATE TABLE "LogArchiveRestoreStage" (
  "id" SERIAL NOT NULL,
  "archiveId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "logType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'STAGED',
  "stagedByUserId" INTEGER NOT NULL,
  "mergedByUserId" INTEGER,
  "mergeReason" TEXT,
  "mergedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogArchiveRestoreStage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogArchiveRestoreStage_archiveId_fkey" FOREIGN KEY ("archiveId")
    REFERENCES "LogArchiveManifest"("archiveId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LogArchiveRestoreStage_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LogExportFile" (
  "id" SERIAL NOT NULL,
  "jobId" TEXT NOT NULL,
  "actorDomain" "ActorDomain" NOT NULL,
  "tenantId" INTEGER,
  "logType" TEXT NOT NULL,
  "rangeStart" TIMESTAMP(3) NOT NULL,
  "rangeEnd" TIMESTAMP(3) NOT NULL,
  "objectKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "recordCount" INTEGER NOT NULL DEFAULT 0,
  "sha256" TEXT,
  "requestedByUserId" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LogExportFile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LogExportFile_tenantId_fkey" FOREIGN KEY ("tenantId")
    REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LogArchiveRestoreStage_archiveId_eventId_key"
  ON "LogArchiveRestoreStage"("archiveId", "eventId");
CREATE INDEX "LogArchiveRestoreStage_tenantId_createdAt_status_idx"
  ON "LogArchiveRestoreStage"("tenantId", "createdAt", "status");
CREATE INDEX "LogArchiveRestoreStage_actorDomain_createdAt_status_idx"
  ON "LogArchiveRestoreStage"("actorDomain", "createdAt", "status");
CREATE UNIQUE INDEX "LogExportFile_jobId_key" ON "LogExportFile"("jobId");
CREATE UNIQUE INDEX "LogExportFile_objectKey_key" ON "LogExportFile"("objectKey");
CREATE INDEX "LogExportFile_tenantId_createdAt_status_idx"
  ON "LogExportFile"("tenantId", "createdAt", "status");
CREATE INDEX "LogExportFile_actorDomain_createdAt_status_idx"
  ON "LogExportFile"("actorDomain", "createdAt", "status");
CREATE INDEX "LogExportFile_expiresAt_idx" ON "LogExportFile"("expiresAt");

-- Replace the original partition helper so a future month can be created even
-- when late/future events already landed in the DEFAULT partition. PostgreSQL
-- runs this function in the caller transaction; any failure restores the old
-- DEFAULT attachment and leaves no half-migrated staging table.
CREATE OR REPLACE FUNCTION "create_api_access_log_partition"(partition_month date)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  partition_start date;
  partition_end date;
  partition_name text;
  staging_name text;
BEGIN
  IF partition_month IS NULL THEN
    RAISE EXCEPTION 'partition_month must not be null';
  END IF;
  partition_start := date_trunc('month', partition_month)::date;
  partition_end := (partition_start + INTERVAL '1 month')::date;
  partition_name := 'ApiAccessLog_' || to_char(partition_start, 'YYYY_MM');
  staging_name := 'ApiAccessLog_default_stage_' || to_char(partition_start, 'YYYY_MM');
  IF partition_name !~ '^ApiAccessLog_[0-9]{4}_[0-9]{2}$'
     OR staging_name !~ '^ApiAccessLog_default_stage_[0-9]{4}_[0-9]{2}$' THEN
    RAISE EXCEPTION 'generated partition identifier is invalid';
  END IF;
  IF to_regclass(format('%I.%I', current_schema(), partition_name)) IS NOT NULL THEN
    RETURN;
  END IF;

  LOCK TABLE "ApiAccessLog" IN ACCESS EXCLUSIVE MODE;
  EXECUTE 'ALTER TABLE "ApiAccessLog" DETACH PARTITION "ApiAccessLog_default"';
  EXECUTE format('ALTER TABLE "ApiAccessLog_default" RENAME TO %I', staging_name);
  EXECUTE 'CREATE TABLE "ApiAccessLog_default" PARTITION OF "ApiAccessLog" DEFAULT';
  EXECUTE format(
    'CREATE TABLE %I PARTITION OF "ApiAccessLog" FOR VALUES FROM (%L) TO (%L)',
    partition_name,
    partition_start,
    partition_end
  );
  EXECUTE format('INSERT INTO "ApiAccessLog" SELECT * FROM %I', staging_name);
  EXECUTE format('DROP TABLE %I', staging_name);
END;
$$;
