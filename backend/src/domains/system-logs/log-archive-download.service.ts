import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { Readable } from 'node:stream';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { MinioService } from '@/infrastructure/minio/minio.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { LogDownloadTokenService } from './log-download-token.service';

const ARCHIVE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class LogArchiveDownloadService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly minio: MinioService,
    private readonly tokens: LogDownloadTokenService,
    @Optional() private readonly tenantContext?: TenantContextService,
  ) {}

  async getDownload(
    archiveId: string,
    actorDomain: ActorDomain,
    tenantId?: number,
  ): Promise<{ url: string; expiresIn: number }> {
    this.assertArchiveId(archiveId, false);
    const repository = this.repository(actorDomain, tenantId);
    const manifest = await repository.logArchiveManifest.findFirst({
      where: this.scopeWhere(actorDomain, { archiveId }),
    });
    if (!manifest) throw new NotFoundException('归档记录不存在');
    if (manifest.status !== 'VERIFIED') throw new ConflictException('归档尚未通过验证');
    this.assertObjectKeyScope(manifest.objectKey, actorDomain, tenantId);
    await this.minio.statObservabilityObject(manifest.objectKey);
    const issued = this.tokens.issue({ kind: 'archive', resourceId: archiveId, actorDomain, tenantId });
    return {
      url: `/api/log-archives/download/${archiveId}?token=${encodeURIComponent(issued.token)}`,
      expiresIn: issued.expiresIn,
    };
  }

  async openDownload(archiveId: string, token: string): Promise<{ stream: Readable; filename: string }> {
    this.assertArchiveId(archiveId, true);
    const scope = this.tokens.verify(token, { kind: 'archive', resourceId: archiveId });
    if (!['TENANT', 'PLATFORM'].includes(scope.actorDomain)) {
      throw new UnauthorizedException('下载授权无效');
    }
    const open = async () => {
      const repository = this.repository(scope.actorDomain, scope.tenantId);
      const manifest = await repository.logArchiveManifest.findFirst({
        where: this.scopeWhere(scope.actorDomain, { archiveId }),
      });
      if (!manifest || manifest.status !== 'VERIFIED') {
        throw new UnauthorizedException('下载授权无效');
      }
      this.assertObjectKeyScope(manifest.objectKey, scope.actorDomain, scope.tenantId);
      await this.minio.statObservabilityObject(manifest.objectKey);
      return {
        stream: await this.minio.downloadObservabilityStream(manifest.objectKey),
        filename: `archive-${archiveId}.ndjson.gz`,
      };
    };
    if (scope.actorDomain === 'TENANT') {
      if (!this.tenantContext || !Number.isInteger(scope.tenantId) || Number(scope.tenantId) <= 0) {
        throw new UnauthorizedException('下载授权无效');
      }
      return this.tenantContext.run({ tenantId: scope.tenantId! }, open);
    }
    return open();
  }

  private repository(actorDomain: ActorDomain, tenantId?: number): any {
    if (actorDomain === 'TENANT') {
      if (
        !Number.isInteger(tenantId) || Number(tenantId) <= 0 ||
        this.tenantPrisma.requireTenantId() !== tenantId
      ) {
        throw new BadRequestException('归档租户边界不一致');
      }
      return this.tenantPrisma;
    }
    if (actorDomain !== 'PLATFORM' || tenantId !== undefined) {
      throw new BadRequestException('归档下载 actor domain 边界无效');
    }
    return this.platformPrisma;
  }

  private scopeWhere(actorDomain: ActorDomain, where: Record<string, unknown>): Record<string, unknown> {
    return actorDomain === 'TENANT'
      ? this.tenantPrisma.withTenantWhere({ ...where, actorDomain: 'TENANT' })
      : { ...where, actorDomain: 'PLATFORM', tenantId: null };
  }

  private assertObjectKeyScope(objectKey: unknown, actorDomain: ActorDomain, tenantId?: number): void {
    const parts = typeof objectKey === 'string' ? objectKey.split('/') : [];
    const expectedOwner = actorDomain === 'TENANT' ? String(tenantId) : 'platform';
    if (
      parts.length < 6 ||
      parts[0] !== 'log-archives' ||
      parts[2] !== actorDomain ||
      parts[3] !== expectedOwner
    ) {
      throw new Error('可观测性对象 key 无效或与授权边界不一致');
    }
  }

  private assertArchiveId(archiveId: string, unauthorized: boolean): void {
    if (!ARCHIVE_ID.test(archiveId)) {
      if (unauthorized) throw new UnauthorizedException('下载授权无效');
      throw new BadRequestException('归档标识无效');
    }
  }
}
