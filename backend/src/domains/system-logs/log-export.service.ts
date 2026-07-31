import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { MinioService } from '@/infrastructure/minio/minio.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { JobExecutionLogService } from './job-execution-log.service';
import { TenantContextService } from '@/common/tenant/tenant-context.service';

const EXPORT_LOG_TYPES = new Set([
  'operation', 'login-security', 'access', 'backend-error', 'frontend-error', 'job', 'alert',
]);
const MAX_EXPORT_ROWS = 50_000;
const EXPORT_TTL_MS = 15 * 60 * 1_000;

export interface ExportRequest {
  actorDomain: ActorDomain;
  tenantId?: number;
  logType: string;
  startTime: Date;
  endTime: Date;
  requestedByUserId: number;
}

@Injectable()
export class LogExportService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly minio: MinioService,
    private readonly jobLogs: JobExecutionLogService,
    private readonly sanitizer: SensitiveDataSanitizer,
    @Optional() private readonly tenantContext?: TenantContextService,
  ) {}

  async requestExport(request: ExportRequest): Promise<{ jobId: string; status: 'PENDING' }> {
    this.assertRequest(request);
    const jobId = randomUUID();
    const objectKey = this.objectKey(request, jobId);
    const repository = this.repository(request.actorDomain, request.tenantId);
    await repository.logExportFile.create({
      data: this.scopeData(request.actorDomain, {
        jobId,
        actorDomain: request.actorDomain,
        logType: request.logType,
        rangeStart: request.startTime,
        rangeEnd: request.endTime,
        objectKey,
        status: 'PENDING',
        requestedByUserId: request.requestedByUserId,
        expiresAt: new Date(Date.now() + EXPORT_TTL_MS),
      }),
    });
    setImmediate(() => {
      void this.process(jobId, request.actorDomain, request.tenantId).catch(() => undefined);
    });
    return { jobId, status: 'PENDING' };
  }

  async process(jobId: string, actorDomain: ActorDomain, tenantId?: number): Promise<void> {
    const repository = this.repository(actorDomain, tenantId);
    const row = await repository.logExportFile.findFirst({
      where: this.scopeWhere(actorDomain, { jobId }),
    });
    if (!row) throw new NotFoundException('导出任务不存在');
    if (row.status === 'COMPLETED') return;
    if (row.status !== 'PENDING') return;
    const claimed = await repository.logExportFile.updateMany({
      where: this.scopeWhere(actorDomain, { id: row.id, status: 'PENDING' }),
      data: { status: 'RUNNING', error: null },
    });
    if (claimed.count !== 1) return;
    await this.jobLogs.run('log-export', 'MANUAL', async () => {
      try {
        const rows = await this.queryRows(repository, row, actorDomain, tenantId);
        const body = rows
          .map((item) => `${JSON.stringify(this.sanitizer.sanitize(item))}\n`)
          .join('');
        const compressed = gzipSync(Buffer.from(body, 'utf8'), { level: 9 });
        const sha256 = createHash('sha256').update(compressed).digest('hex');
        await this.minio.uploadObservabilityStream(
          row.objectKey,
          Readable.from(compressed),
          'application/gzip',
        );
        await repository.logExportFile.update({
          where: { id: row.id },
          data: {
            status: 'COMPLETED',
            recordCount: rows.length,
            sha256,
            expiresAt: new Date(Date.now() + EXPORT_TTL_MS),
            error: null,
          },
        });
      } catch (error) {
        try {
          await repository.logExportFile.update({
            where: { id: row.id },
            data: {
              status: 'FAILED',
              error: String(this.sanitizer.sanitize(error instanceof Error ? error.message : error)).slice(0, 2_000),
            },
          });
        } catch {
          // Preserve the original export failure.
        }
        throw error;
      }
    }, { actorDomain });
  }

  async processPending(limit = 10): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new BadRequestException('导出任务批量大小无效');
    const rows = await this.platformPrisma.logExportFile.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    for (const row of rows) {
      if (row.actorDomain === 'TENANT') {
        const tenantId = Number(row.tenantId);
        if (!this.tenantContext || !Number.isInteger(tenantId) || tenantId <= 0) {
          throw new Error('租户导出恢复缺少租户上下文');
        }
        await this.tenantContext.run({ tenantId }, () =>
          this.process(row.jobId, 'TENANT', tenantId));
      } else {
        await this.process(row.jobId, row.actorDomain, undefined);
      }
    }
    return rows.length;
  }

  async getStatus(jobId: string, actorDomain: ActorDomain, tenantId?: number): Promise<Record<string, unknown>> {
    const repository = this.repository(actorDomain, tenantId);
    const row = await repository.logExportFile.findFirst({
      where: this.scopeWhere(actorDomain, { jobId }),
      select: { jobId: true, status: true, recordCount: true, expiresAt: true, error: true },
    });
    if (!row) throw new NotFoundException('导出任务不存在');
    if (row.status === 'PENDING') {
      setImmediate(() => void this.process(jobId, actorDomain, tenantId).catch(() => undefined));
    }
    return row;
  }

  async getDownload(jobId: string, actorDomain: ActorDomain, tenantId?: number): Promise<{ url: string; expiresIn: number }> {
    const repository = this.repository(actorDomain, tenantId);
    const row = await repository.logExportFile.findFirst({
      where: this.scopeWhere(actorDomain, { jobId }),
    });
    if (!row) throw new NotFoundException('导出任务不存在');
    if (row.status !== 'COMPLETED') throw new ConflictException('导出文件尚未就绪');
    if (new Date(row.expiresAt).getTime() <= Date.now()) throw new ConflictException('导出文件已过期');
    const expiresIn = 300;
    return {
      url: await this.minio.getObservabilityDownloadUrl(row.objectKey, expiresIn),
      expiresIn,
    };
  }

  private async queryRows(repository: any, exportRow: any, actorDomain: ActorDomain, tenantId?: number) {
    const delegate = this.logDelegate(repository, exportRow.logType, actorDomain);
    const where: Record<string, unknown> = {
      createdAt: { gte: exportRow.rangeStart, lt: exportRow.rangeEnd },
      ...(actorDomain === 'TENANT' ? { tenantId } : { tenantId: null, actorDomain }),
    };
    return delegate.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_EXPORT_ROWS,
    });
  }

  private logDelegate(repository: any, logType: string, actorDomain: ActorDomain): any {
    const delegates: Record<string, string> = {
      operation: actorDomain === 'TENANT' ? 'operationLog' : 'platformOperationLog',
      'login-security': actorDomain === 'TENANT' ? 'loginLog' : 'platformLoginLog',
      access: 'apiAccessLog',
      'backend-error': 'apiErrorLog',
      'frontend-error': 'frontendErrorLog',
      job: 'jobExecutionLog',
      alert: 'alertEvent',
    };
    const delegate = repository[delegates[logType]];
    if (!delegate) throw new BadRequestException('导出日志类型无效');
    return delegate;
  }

  private repository(actorDomain: ActorDomain, tenantId?: number): any {
    if (actorDomain === 'TENANT') {
      if (!Number.isInteger(tenantId) || Number(tenantId) <= 0 || this.tenantPrisma.requireTenantId() !== tenantId) {
        throw new BadRequestException('导出租户边界不一致');
      }
      return this.tenantPrisma;
    }
    if (!['PLATFORM', 'SYSTEM'].includes(actorDomain) || tenantId !== undefined) {
      throw new BadRequestException('导出 actor domain 边界无效');
    }
    return this.platformPrisma;
  }

  private assertRequest(request: ExportRequest): void {
    this.repository(request.actorDomain, request.tenantId);
    if (!EXPORT_LOG_TYPES.has(request.logType)) throw new BadRequestException('导出日志类型无效');
    if (!(request.startTime instanceof Date) || !(request.endTime instanceof Date)
      || !Number.isFinite(request.startTime.getTime()) || !Number.isFinite(request.endTime.getTime())
      || request.startTime >= request.endTime
      || request.endTime.getTime() - request.startTime.getTime() > 31 * 24 * 60 * 60 * 1_000) {
      throw new BadRequestException('导出时间范围无效或超过 31 天');
    }
    if (!Number.isInteger(request.requestedByUserId) || request.requestedByUserId <= 0) {
      throw new BadRequestException('导出申请人无效');
    }
  }

  private scopeData(actorDomain: ActorDomain, data: Record<string, unknown>) {
    return actorDomain === 'TENANT' ? this.tenantPrisma.withTenantData(data) : { ...data, tenantId: null };
  }

  private scopeWhere(actorDomain: ActorDomain, where: Record<string, unknown>) {
    return actorDomain === 'TENANT'
      ? this.tenantPrisma.withTenantWhere(where)
      : { ...where, tenantId: null, actorDomain };
  }

  private objectKey(request: ExportRequest, jobId: string): string {
    const env = safeEnvironment();
    const owner = request.actorDomain === 'TENANT' ? String(request.tenantId) : request.actorDomain.toLowerCase();
    const date = new Date().toISOString().slice(0, 10);
    return `log-exports/${env}/${request.actorDomain}/${owner}/${request.logType}/${date}/${jobId}.ndjson.gz`;
  }
}

function safeEnvironment(): string {
  const value = (process.env.APP_ENV || process.env.NODE_ENV || 'test').trim();
  return /^[A-Za-z0-9_.-]{1,32}$/.test(value) ? value : 'unknown';
}
