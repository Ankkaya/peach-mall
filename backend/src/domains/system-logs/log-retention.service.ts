import { Injectable, Optional } from '@nestjs/common';
import { ActorDomain } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { ObservabilityMaintenancePrismaService } from '@/infrastructure/prisma/observability-maintenance-prisma.service';
import { ApiAccessPartitionService } from './api-access-partition.service';
import { LogArchiveService } from './log-archive.service';
import { MinioService } from '@/infrastructure/minio/minio.service';

const DAY_MS = 24 * 60 * 60 * 1_000;
const ARCHIVE_DAYS = 180;
const ACCESS_DAYS = 30;
const ERROR_JOB_DAYS = 90;
const ARCHIVE_OBJECT_DAYS = 365;
const ARCHIVE_BATCH_SIZE = 5_000;

@Injectable()
export class LogRetentionService {
  constructor(
    private readonly prisma: ObservabilityMaintenancePrismaService,
    private readonly archive: LogArchiveService,
    private readonly partitions: ApiAccessPartitionService,
    @Optional() private readonly tenantContext?: TenantContextService,
    @Optional() private readonly minio?: MinioService,
  ) {}

  async run(now = new Date()): Promise<{ archivedCount: number; deletedCount: number }> {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('留存运行时间无效');
    const archiveCutoff = new Date(now.getTime() - ARCHIVE_DAYS * DAY_MS);
    const accessCutoff = new Date(now.getTime() - ACCESS_DAYS * DAY_MS);
    const errorJobCutoff = new Date(now.getTime() - ERROR_JOB_DAYS * DAY_MS);
    const archiveObjectCutoff = new Date(now.getTime() - ARCHIVE_OBJECT_DAYS * DAY_MS);
    const run = await this.prisma.logRetentionRun.create({
      data: {
        actorDomain: 'SYSTEM',
        tenantId: null,
        logType: 'daily-observability-retention',
        status: 'RUNNING',
        rangeEnd: now,
      },
    });
    let archivedCount = 0;
    let deletedCount = 0;
    try {
      const tenantRows = await this.prisma.tenant.findMany({
        where: { deletedAt: null },
        select: { id: true },
      });
      if (this.tenantContext) {
        for (const tenant of tenantRows) {
          await this.tenantContext.run({ tenantId: tenant.id }, async () => {
            const tenantResult = await this.archiveDomain(
              'TENANT', tenant.id, archiveCutoff,
            );
            archivedCount += tenantResult.archived;
            deletedCount += tenantResult.deleted;
          });
        }
      }
      const platformResult = await this.archiveDomain('PLATFORM', undefined, archiveCutoff);
      archivedCount += platformResult.archived;
      deletedCount += platformResult.deleted;

      deletedCount += (await this.prisma.apiAccessLog.deleteMany({
        where: { createdAt: { lt: accessCutoff } },
      })).count;
      for (const delegate of [
        this.prisma.apiErrorLog,
        this.prisma.frontendErrorLog,
        this.prisma.jobExecutionLog,
      ] as any[]) {
        deletedCount += (await delegate.deleteMany({
          where: { createdAt: { lt: errorJobCutoff } },
        })).count;
      }
      await this.partitions.maintain(now);
      if (this.minio) {
        deletedCount += await this.expireArchiveObjects(archiveObjectCutoff);
      }
      await this.prisma.logRetentionRun.update({
        where: { id: run.id },
        data: {
          status: 'SUCCEEDED',
          archivedCount,
          deletedCount,
          finishedAt: new Date(),
        },
      });
      return { archivedCount, deletedCount };
    } catch (error) {
      try {
        await this.prisma.logRetentionRun.update({
          where: { id: run.id },
          data: {
            status: 'FAILED',
            archivedCount,
            deletedCount,
            finishedAt: new Date(),
            error: error instanceof Error ? error.message.slice(0, 2_000) : 'Unknown retention error',
          },
        });
      } catch {
        // Keep the retention failure as the caller-visible error.
      }
      throw error;
    }
  }

  private async expireArchiveObjects(cutoff: Date): Promise<number> {
    const manifests = await this.prisma.logArchiveManifest.findMany({
      where: {
        status: { in: ['VERIFIED', 'EXPIRING', 'EXPIRY_FAILED'] },
        verifiedAt: { lt: cutoff },
      },
      orderBy: { verifiedAt: 'asc' },
      take: 1_000,
    });
    let expired = 0;
    for (const manifest of manifests) {
      const claimed = await this.prisma.logArchiveManifest.updateMany({
        where: { id: manifest.id, status: manifest.status },
        data: { status: 'EXPIRING', error: null },
      });
      if (claimed.count !== 1) continue;
      try {
        await this.minio!.deleteObservabilityObject(manifest.objectKey);
        const result = await this.prisma.logArchiveManifest.updateMany({
          where: { id: manifest.id, status: 'EXPIRING' },
          data: { status: 'EXPIRED', error: null },
        });
        if (result.count !== 1) throw new Error('归档过期最终状态更新冲突');
        expired += 1;
      } catch (error) {
        try {
          await this.prisma.logArchiveManifest.updateMany({
            where: { id: manifest.id, status: 'EXPIRING' },
            data: {
              status: 'EXPIRY_FAILED',
              error: error instanceof Error ? error.message.slice(0, 2_000) : 'Unknown expiry error',
            },
          });
        } catch {
          // EXPIRING remains recoverable and never falsely claims the object is VERIFIED.
        }
        throw error;
      }
    }
    return expired;
  }

  private async archiveDomain(
    actorDomain: ActorDomain,
    tenantId: number | undefined,
    cutoff: Date,
  ): Promise<{ archived: number; deleted: number }> {
    let archived = 0;
    let deleted = 0;
    const mappings: Array<{ logType: string; delegate: any }> = actorDomain === 'TENANT'
      ? [
          { logType: 'operation', delegate: this.prisma.operationLog },
          { logType: 'login-security', delegate: this.prisma.loginLog },
        ]
      : [
          { logType: 'operation', delegate: this.prisma.platformOperationLog },
          { logType: 'login-security', delegate: this.prisma.platformLoginLog },
        ];
    for (const mapping of mappings) {
      // A bounded loop is safe because a successful VERIFIED archive deletes
      // the selected event IDs before the next page is read.
      for (;;) {
        const rows = await mapping.delegate.findMany({
          where: {
            createdAt: { lt: cutoff },
            ...(actorDomain === 'TENANT' ? { tenantId } : { actorDomain: 'PLATFORM' }),
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: ARCHIVE_BATCH_SIZE,
        });
        if (rows.length === 0) break;
        const result = await this.archive.archiveAndDelete({
          actorDomain,
          tenantId,
          logType: mapping.logType,
          rangeStart: new Date(rows[0].createdAt),
          rangeEnd: cutoff,
          rows,
        }, async (eventIds) => (await mapping.delegate.deleteMany({
          where: {
            eventId: { in: eventIds },
            createdAt: { lt: cutoff },
            ...(actorDomain === 'TENANT' ? { tenantId } : { actorDomain: 'PLATFORM' }),
          },
        })).count);
        archived += result.recordCount;
        deleted += result.deletedCount;
      }
    }
    return { archived, deleted };
  }
}
