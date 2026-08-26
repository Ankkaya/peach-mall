import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { serializeManagedLog } from '@/common/observability/managed-log-serializer';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { QueryAlertDto } from '@/domains/system-logs/dto/query-alert.dto';
import { QueryErrorLogDto } from '@/domains/system-logs/dto/query-error-log.dto';
import { QueryLoginLogDto } from '@/domains/system-logs/dto/query-login-log.dto';
import { QueryOperationLogDto } from '@/domains/system-logs/dto/query-operation-log.dto';

const PLATFORM_AUDIT_ACTIONS = new Set(['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'OTHER']);
const PLATFORM_AUDIT_MODULE_ALIASES: Record<string, readonly string[]> = {
  'saas-tenants': ['saas-tenants', 'tenant'],
  'system-menus': ['system-menus', 'saas-menus'],
};
const NON_TENANT_ACTOR_DOMAINS = ['PLATFORM', 'SYSTEM', 'ANONYMOUS'] as const;

function platformAuditModuleFilter(module: string) {
  const aliases = PLATFORM_AUDIT_MODULE_ALIASES[module];
  return aliases
    ? { in: [...aliases], mode: 'insensitive' as const }
    : { contains: module, mode: 'insensitive' as const };
}

@Injectable()
export class PlatformLogsService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly sanitizer: SensitiveDataSanitizer,
  ) {}

  findOperationLogs(query: QueryOperationLogDto) {
    return this.page(this.prisma.platformOperationLog, this.where(query, {
      ...(query.userId ? { platformUserId: query.userId } : {}),
      ...(query.module ? { module: platformAuditModuleFilter(query.module) } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.path ? { path: { contains: query.path } } : {}),
      ...(query.statusCode ? { statusCode: query.statusCode } : {}),
      ...(query.action
        ? PLATFORM_AUDIT_ACTIONS.has(query.action)
          ? { action: query.action }
          : { id: -1 }
        : {}),
      ...(query.success !== undefined ? { success: query.success } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    }), query);
  }

  findOperationLog(id: number) {
    return this.findOne(this.prisma.platformOperationLog, id, '平台操作日志不存在');
  }

  findLoginLogs(query: QueryLoginLogDto) {
    return this.page(this.prisma.platformLoginLog, this.where(query, {
      ...(query.userId ? { platformUserId: query.userId } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.success !== undefined ? { success: query.success } : {}),
      ...(query.reasonCode ? { reasonCode: query.reasonCode } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    }), query);
  }

  findLoginLog(id: number) {
    return this.findOne(this.prisma.platformLoginLog, id, '平台登录日志不存在');
  }

  async findErrors(query: QueryErrorLogDto) {
    const where: any = this.where(query, {
      tenantId: null,
      actorDomain: { in: [...NON_TENANT_ACTOR_DOMAINS] },
      ...(query.processStatus ? { processStatus: query.processStatus } : {}),
      ...(query.fingerprint ? { fingerprint: query.fingerprint } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    });
    const fetchCount = query.page * query.pageSize;
    const orderBy: any = [{ createdAt: 'desc' }, { id: 'desc' }];
    const [backendRows, frontendRows, backendTotal, frontendTotal] = await Promise.all([
      this.prisma.apiErrorLog.findMany({ where, orderBy, skip: 0, take: fetchCount }),
      this.prisma.frontendErrorLog.findMany({ where, orderBy, skip: 0, take: fetchCount }),
      this.prisma.apiErrorLog.count({ where }),
      this.prisma.frontendErrorLog.count({ where }),
    ]);
    const rows = [
      ...backendRows.map((row) => ({ ...row, source: 'backend' })),
      ...frontendRows.map((row) => ({ ...row, source: 'frontend' })),
    ].sort(compareRows);
    const start = (query.page - 1) * query.pageSize;
    return {
      list: rows.slice(start, start + query.pageSize).map((row) => this.safeRow(row)),
      total: backendTotal + frontendTotal,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  findError(source: string, id: number) {
    const delegate = source === 'backend'
      ? this.prisma.apiErrorLog
      : source === 'frontend'
        ? this.prisma.frontendErrorLog
        : null;
    if (!delegate) throw new BadRequestException('异常日志来源无效');
    return this.findOne(delegate, id, '平台异常日志不存在', {
      tenantId: null,
      actorDomain: { in: [...NON_TENANT_ACTOR_DOMAINS] },
    }, { source });
  }

  findAlerts(query: QueryAlertDto) {
    return this.page(this.prisma.alertEvent, this.where(query, {
      tenantId: null,
      actorDomain: { in: [...NON_TENANT_ACTOR_DOMAINS] },
      ...(query.lifecycle ? { lifecycle: query.lifecycle } : {}),
      ...(query.fingerprint ? { fingerprint: query.fingerprint } : {}),
      ...(query.severity ? { severity: query.severity } : {}),
    }), query);
  }

  findAlert(id: number) {
    return this.findOne(this.prisma.alertEvent, id, '平台告警不存在', {
      tenantId: null,
      actorDomain: { in: [...NON_TENANT_ACTOR_DOMAINS] },
    });
  }

  findArchives(query: PagedTimeRangeDto) {
    return this.page(this.prisma.logArchiveManifest, this.where(query, {
      tenantId: null,
      actorDomain: 'PLATFORM',
    }), query);
  }

  findArchive(id: number) {
    return this.findOne(this.prisma.logArchiveManifest, id, '平台日志归档不存在', {
      tenantId: null,
      actorDomain: 'PLATFORM',
    });
  }

  private where(query: PagedTimeRangeDto, extra: Record<string, unknown>) {
    return {
      actorDomain: 'PLATFORM',
      ...extra,
      createdAt: { gte: new Date(query.startTime), lte: new Date(query.endTime) },
    };
  }

  private async page(
    delegate: { findMany(args: unknown): Promise<unknown[]>; count(args: unknown): Promise<number> },
    where: Record<string, unknown>,
    query: Pick<PagedTimeRangeDto, 'page' | 'pageSize'>,
  ) {
    const [rows, total] = await Promise.all([
      delegate.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      delegate.count({ where }),
    ]);
    return {
      list: rows.map((row) => this.safeRow(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  private async findOne(
    delegate: { findFirst(args: unknown): Promise<unknown | null> },
    id: number,
    notFoundMessage: string,
    extraWhere: Record<string, unknown> = {},
    additions: Record<string, unknown> = {},
  ) {
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('日志标识无效');
    const row = await delegate.findFirst({
      where: { id, actorDomain: 'PLATFORM', ...extraWhere },
    });
    if (!row) throw new NotFoundException(notFoundMessage);
    return serializeManagedLog(row, this.sanitizer, additions);
  }

  private safeRow(value: unknown): Record<string, unknown> {
    return serializeManagedLog(value, this.sanitizer);
  }
}

function compareRows(left: Record<string, unknown>, right: Record<string, unknown>): number {
  const timeDifference = new Date(String(right.createdAt)).getTime() - new Date(String(left.createdAt)).getTime();
  if (timeDifference !== 0) return timeDifference;
  return Number(right.id) - Number(left.id);
}
