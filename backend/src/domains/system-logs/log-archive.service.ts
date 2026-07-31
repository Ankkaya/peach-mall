import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { createGzip, gunzipSync } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { MinioService } from '@/infrastructure/minio/minio.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';

const ARCHIVE_LOG_TYPES = new Set(['operation', 'login-security']);
const ARCHIVE_STATUS = { RUNNING: 'RUNNING', VERIFIED: 'VERIFIED', FAILED: 'FAILED' } as const;
const EVENT_ID = /^[A-Za-z0-9_.:-]{1,200}$/;

export interface ArchiveRequest {
  actorDomain: ActorDomain;
  tenantId?: number;
  logType: string;
  rangeStart: Date;
  rangeEnd: Date;
  rows: Array<Record<string, unknown>>;
  createdByUserId?: number;
}

@Injectable()
export class LogArchiveService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly minio: MinioService,
    private readonly sanitizer: SensitiveDataSanitizer,
  ) {}

  async createVerifiedArchive(request: ArchiveRequest): Promise<any> {
    this.assertRequest(request);
    const archiveId = randomUUID();
    const objectKey = this.buildObjectKey(request, archiveId);
    const delegate = this.repository(request.actorDomain, request.tenantId).logArchiveManifest;
    const manifest = await delegate.create({
      data: this.scopeData(request.actorDomain, request.tenantId, {
        archiveId,
        actorDomain: request.actorDomain,
        logType: request.logType,
        rangeStart: request.rangeStart,
        rangeEnd: request.rangeEnd,
        objectKey,
        recordCount: 0,
        sha256: '',
        status: ARCHIVE_STATUS.RUNNING,
        createdByUserId: request.createdByUserId,
      }),
    });

    try {
      const hash = createHash('sha256');
      let bytes = 0;
      const hashStream = new Transform({
        transform(chunk, _encoding, callback) {
          const buffer = Buffer.from(chunk);
          hash.update(buffer);
          bytes += buffer.length;
          callback(null, buffer);
        },
      });
      const lines = request.rows.map((row) => `${JSON.stringify(this.sanitizer.sanitize(row))}\n`);
      const upload = this.minio.uploadObservabilityStream(objectKey, hashStream, 'application/gzip');
      await Promise.all([
        pipeline(Readable.from(lines), createGzip({ level: 9 }), hashStream),
        upload,
      ]);
      const sha256 = hash.digest('hex');

      await delegate.update({
        where: { id: manifest.id },
        data: { recordCount: request.rows.length, sha256 },
      });
      const verification = await this.verifyStoredArchive(objectKey, {
        sha256,
        recordCount: request.rows.length,
        actorDomain: request.actorDomain,
        tenantId: request.tenantId,
      });
      if (verification.bytes !== bytes) throw new Error('归档复验失败: 对象长度不一致');
      return delegate.update({
        where: { id: manifest.id },
        data: { status: ARCHIVE_STATUS.VERIFIED, verifiedAt: new Date(), error: null },
      });
    } catch (error) {
      await this.markFailed(delegate, manifest.id, error);
      throw error;
    }
  }

  async archiveAndDelete(
    request: ArchiveRequest,
    deleteSource: (eventIds: string[]) => Promise<number>,
    batchSize = 500,
  ): Promise<any> {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1_000) {
      throw new BadRequestException('归档删除批量大小无效');
    }
    const manifest = await this.createVerifiedArchive(request);
    if (manifest.status !== ARCHIVE_STATUS.VERIFIED) {
      throw new ConflictException('仅 VERIFIED 归档允许删除源日志');
    }
    const eventIds = request.rows.map((row) => String(row.eventId ?? ''));
    if (eventIds.some((eventId) => !EVENT_ID.test(eventId))) {
      throw new ConflictException('归档源日志缺少可幂等恢复的 eventId');
    }
    let deletedCount = 0;
    for (let index = 0; index < eventIds.length; index += batchSize) {
      deletedCount += await deleteSource(eventIds.slice(index, index + batchSize));
    }
    return { ...manifest, deletedCount };
  }

  async stageRestore(input: {
    archiveId: string;
    actorDomain: ActorDomain;
    tenantId?: number;
    adminUserId: number;
  }): Promise<{ archiveId: string; stagedCount: number }> {
    this.assertBoundary(input.actorDomain, input.tenantId);
    this.assertAdmin(input.adminUserId);
    const repository = this.repository(input.actorDomain, input.tenantId);
    const manifest = await repository.logArchiveManifest.findFirst({
      where: this.scopeWhere(input.actorDomain, input.tenantId, { archiveId: input.archiveId }),
    });
    if (!manifest) throw new NotFoundException('归档记录不存在');
    if (manifest.status !== ARCHIVE_STATUS.VERIFIED) throw new ConflictException('归档尚未通过验证');

    const { rows } = await this.verifyStoredArchive(manifest.objectKey, {
      sha256: manifest.sha256,
      recordCount: manifest.recordCount,
      actorDomain: input.actorDomain,
      tenantId: input.tenantId,
    });
    const data = rows.map((payload) => ({
      archiveId: manifest.archiveId,
      eventId: String(payload.eventId),
      actorDomain: input.actorDomain,
      tenantId: input.tenantId ?? null,
      logType: manifest.logType,
      payload,
      status: 'STAGED',
      stagedByUserId: input.adminUserId,
    }));
    const staged = await repository.logArchiveRestoreStage.createMany({
      data: input.actorDomain === 'TENANT'
        ? data.map((row) => this.tenantPrisma.withTenantData(row))
        : data.map((row) => ({ ...row, tenantId: null })),
      skipDuplicates: true,
    });
    return { archiveId: manifest.archiveId, stagedCount: staged.count };
  }

  async mergeRestore(input: {
    archiveId: string;
    actorDomain: ActorDomain;
    tenantId?: number;
    adminUserId: number;
    reason: string;
  }): Promise<{ archiveId: string; mergedCount: number }> {
    this.assertBoundary(input.actorDomain, input.tenantId);
    this.assertAdmin(input.adminUserId);
    const reason = this.cleanReason(input.reason);
    const repository = this.repository(input.actorDomain, input.tenantId);
    const manifest = await repository.logArchiveManifest.findFirst({
      where: this.scopeWhere(input.actorDomain, input.tenantId, { archiveId: input.archiveId }),
    });
    if (!manifest || manifest.status !== ARCHIVE_STATUS.VERIFIED) {
      throw new NotFoundException('已验证归档记录不存在');
    }
    return repository.runLogRestoreTransaction(async (transaction: any) => {
      const stages = await transaction.logArchiveRestoreStage.findMany({
        where: this.scopeWhere(input.actorDomain, input.tenantId, {
          archiveId: input.archiveId,
          status: 'STAGED',
        }),
        orderBy: { id: 'asc' },
      });
      const target = this.restoreTarget(transaction, manifest.logType, input.actorDomain);
      for (const stage of stages) {
        const payload = this.restorePayload(stage.payload, input.actorDomain, input.tenantId);
        await target.upsert({
          where: { eventId: stage.eventId },
          create: payload,
          update: {},
        });
      }
      if (stages.length > 0) {
        await transaction.logArchiveRestoreStage.updateMany({
          where: this.scopeWhere(input.actorDomain, input.tenantId, {
            archiveId: input.archiveId,
            status: 'STAGED',
          }),
          data: {
            status: 'MERGED',
            mergedByUserId: input.adminUserId,
            mergeReason: reason,
            mergedAt: new Date(),
          },
        });
      }
      return { archiveId: input.archiveId, mergedCount: stages.length };
    });
  }

  private async verifyStoredArchive(
    objectKey: string,
    expected: { sha256: string; recordCount: number; actorDomain: ActorDomain; tenantId?: number },
  ): Promise<{ rows: Array<Record<string, unknown>>; bytes: number }> {
    const compressed = await streamToBuffer(await this.minio.downloadObservabilityStream(objectKey));
    const actualHash = createHash('sha256').update(compressed).digest('hex');
    if (actualHash !== expected.sha256) throw new Error('归档复验失败: SHA-256 不一致');
    let body: string;
    try {
      body = gunzipSync(compressed).toString('utf8');
    } catch {
      throw new Error('归档复验失败: GZIP 无效');
    }
    const lines = body.endsWith('\n') ? body.slice(0, -1).split('\n') : body.split('\n');
    const nonEmptyLines = lines.filter(Boolean);
    if (nonEmptyLines.length !== expected.recordCount) throw new Error('归档复验失败: 记录数不一致');
    const rows = nonEmptyLines.map((line) => {
      let row: Record<string, unknown>;
      try {
        row = JSON.parse(line);
      } catch {
        throw new Error('归档复验失败: NDJSON 无效');
      }
      if (
        row.actorDomain !== expected.actorDomain ||
        (expected.actorDomain === 'TENANT' && Number(row.tenantId) !== expected.tenantId) ||
        !EVENT_ID.test(String(row.eventId ?? ''))
      ) {
        throw new Error('归档复验失败: 域、租户或 eventId 不一致');
      }
      return row;
    });
    return { rows, bytes: compressed.length };
  }

  private repository(actorDomain: ActorDomain, tenantId?: number): any {
    this.assertBoundary(actorDomain, tenantId);
    return actorDomain === 'TENANT' ? this.tenantPrisma : this.platformPrisma;
  }

  private assertRequest(request: ArchiveRequest): void {
    this.assertBoundary(request.actorDomain, request.tenantId);
    if (!ARCHIVE_LOG_TYPES.has(request.logType)) throw new BadRequestException('归档日志类型无效');
    if (!(request.rangeStart instanceof Date) || !(request.rangeEnd instanceof Date)
      || !Number.isFinite(request.rangeStart.getTime()) || !Number.isFinite(request.rangeEnd.getTime())
      || request.rangeStart >= request.rangeEnd) throw new BadRequestException('归档时间范围无效');
    if (!Array.isArray(request.rows) || request.rows.length === 0 || request.rows.length > 10_000) {
      throw new BadRequestException('归档记录数量无效');
    }
  }

  private assertBoundary(actorDomain: ActorDomain, tenantId?: number): void {
    if (actorDomain === 'TENANT') {
      if (!Number.isInteger(tenantId) || Number(tenantId) <= 0) throw new BadRequestException('租户归档缺少有效 tenantId');
      if (this.tenantPrisma.requireTenantId() !== tenantId) throw new BadRequestException('归档租户边界不一致');
      return;
    }
    if (!['PLATFORM', 'SYSTEM'].includes(actorDomain) || tenantId !== undefined) {
      throw new BadRequestException('归档 actor domain 边界无效');
    }
  }

  private scopeData(actorDomain: ActorDomain, tenantId: number | undefined, data: Record<string, unknown>) {
    return actorDomain === 'TENANT' ? this.tenantPrisma.withTenantData(data) : { ...data, tenantId: null };
  }

  private scopeWhere(actorDomain: ActorDomain, tenantId: number | undefined, where: Record<string, unknown>) {
    return actorDomain === 'TENANT'
      ? this.tenantPrisma.withTenantWhere(where)
      : { ...where, tenantId: null, actorDomain };
  }

  private buildObjectKey(request: ArchiveRequest, archiveId: string): string {
    const environment = safeEnvironment();
    const owner = request.actorDomain === 'TENANT' ? String(request.tenantId) : request.actorDomain.toLowerCase();
    const year = String(request.rangeStart.getUTCFullYear()).padStart(4, '0');
    const month = String(request.rangeStart.getUTCMonth() + 1).padStart(2, '0');
    return `log-archives/${environment}/${request.actorDomain}/${owner}/${request.logType}/${year}/${month}/${archiveId}.ndjson.gz`;
  }

  private async markFailed(delegate: any, id: number, error: unknown): Promise<void> {
    try {
      await delegate.update({
        where: { id },
        data: {
          status: ARCHIVE_STATUS.FAILED,
          error: String(this.sanitizer.sanitize(error instanceof Error ? error.message : error)).slice(0, 2_000),
        },
      });
    } catch {
      // Preserve the original storage/verification error.
    }
  }

  private restoreTarget(repository: any, logType: string, actorDomain: ActorDomain): any {
    if (logType === 'operation') {
      return actorDomain === 'TENANT' ? repository.operationLog : repository.platformOperationLog;
    }
    if (logType === 'login-security') {
      return actorDomain === 'TENANT' ? repository.loginLog : repository.platformLoginLog;
    }
    throw new BadRequestException('归档日志类型不支持恢复');
  }

  private restorePayload(value: unknown, actorDomain: ActorDomain, tenantId?: number): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('staging payload 无效');
    const { id: _id, tenant: _tenant, platformUser: _platformUser, ...payload } = value as Record<string, unknown>;
    if (actorDomain === 'TENANT') return this.tenantPrisma.withTenantData({ ...payload, actorDomain, tenantId });
    return { ...payload, actorDomain, tenantId: null };
  }

  private assertAdmin(userId: number): void {
    if (!Number.isInteger(userId) || userId <= 0) throw new BadRequestException('管理员标识无效');
  }

  private cleanReason(value: string): string {
    const raw = typeof value === 'string'
      ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
      : '';
    if (raw.length < 10 || raw.length > 500) throw new BadRequestException('恢复原因必须为 10 到 500 个字符');
    const sanitized = this.sanitizer.sanitize(raw);
    const reason = typeof sanitized === 'string' ? sanitized : raw;
    if (reason.length < 10 || reason.length > 500) throw new BadRequestException('恢复原因必须为 10 到 500 个字符');
    return reason;
  }
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function safeEnvironment(): string {
  const value = (process.env.APP_ENV || process.env.NODE_ENV || 'test').trim();
  return /^[A-Za-z0-9_.-]{1,32}$/.test(value) ? value : 'unknown';
}
