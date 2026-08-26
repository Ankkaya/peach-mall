import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { LogAction, LoginLogType } from '@prisma/client';
import { PagedTimeRangeDto } from '@/common/dto/paged-time-range.dto';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { serializeManagedLog } from '@/common/observability/managed-log-serializer';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { AcknowledgeAlertDto } from './dto/acknowledge-alert.dto';
import { QueryAccessLogDto } from './dto/query-access-log.dto';
import { QueryAlertDto } from './dto/query-alert.dto';
import { QueryErrorLogDto } from './dto/query-error-log.dto';
import { QueryJobLogDto } from './dto/query-job-log.dto';
import { QueryLoginLogDto } from './dto/query-login-log.dto';
import { QueryOperationLogDto } from './dto/query-operation-log.dto';
import { UpdateErrorStatusDto } from './dto/update-error-status.dto';

export type ErrorSource = 'backend' | 'frontend';

@Injectable()
export class SystemLogsService {
  constructor(
    private readonly prisma: TenantPrismaService,
    private readonly sanitizer: SensitiveDataSanitizer,
  ) {}

  findOperationLogs(query: QueryOperationLogDto) {
    const where = this.tenantWhere(query, {
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.module ? { module: { contains: query.module, mode: 'insensitive' } } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.path ? { path: { contains: query.path } } : {}),
      ...(query.statusCode ? { statusCode: query.statusCode } : {}),
      ...(query.action ? { action: query.action as LogAction } : {}),
      ...(query.success !== undefined ? { success: query.success } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    });
    return this.page(this.prisma.operationLog, where, query);
  }

  findOperationLog(id: number) {
    return this.findOne(this.prisma.operationLog, id, '操作日志不存在');
  }

  findLoginLogs(query: QueryLoginLogDto) {
    const where = this.tenantWhere(query, {
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.type ? { type: query.type as LoginLogType } : {}),
      ...(query.success !== undefined ? { success: query.success } : {}),
      ...(query.reasonCode ? { reasonCode: query.reasonCode } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    });
    return this.page(this.prisma.loginLog, where, query);
  }

  findLoginLog(id: number) {
    return this.findOne(this.prisma.loginLog, id, '登录日志不存在');
  }

  findAccessLogs(query: QueryAccessLogDto) {
    const where = this.tenantWhere(query, {
      ...(query.route ? { route: { contains: query.route } } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.statusCode ? { statusCode: query.statusCode } : {}),
      ...(query.slow !== undefined ? { slow: query.slow } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    });
    return this.page(this.prisma.apiAccessLog, where, query);
  }

  async findAccessLog(id: number, createdAt: string) {
    this.assertPositiveId(id);
    const timestamp = new Date(createdAt);
    if (Number.isNaN(timestamp.getTime())) throw new BadRequestException('访问日志时间无效');
    const row = await this.prisma.apiAccessLog.findFirst({
      where: this.prisma.withTenantWhere({ id, createdAt: timestamp }),
    });
    if (!row) throw new NotFoundException('访问日志不存在');
    return this.safeRow(row);
  }

  findBackendErrorLogs(query: QueryErrorLogDto) {
    return this.page(this.prisma.apiErrorLog, this.errorWhere(query), query);
  }

  findFrontendErrorLogs(query: QueryErrorLogDto) {
    return this.page(this.prisma.frontendErrorLog, this.errorWhere(query), query);
  }

  findErrorLog(source: ErrorSource, id: number) {
    return this.findOne(this.errorDelegate(source), id, '异常日志不存在', source);
  }

  findJobLogs(query: QueryJobLogDto) {
    const where = this.tenantWhere(query, {
      ...(query.jobName ? { jobName: query.jobName } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.trigger ? { trigger: query.trigger } : {}),
    });
    return this.page(this.prisma.jobExecutionLog, where, query);
  }

  findJobLog(id: number) {
    return this.findOne(this.prisma.jobExecutionLog, id, '任务日志不存在');
  }

  findAlerts(query: QueryAlertDto) {
    const where = this.tenantWhere(query, {
      ...(query.lifecycle ? { lifecycle: query.lifecycle } : {}),
      ...(query.fingerprint ? { fingerprint: query.fingerprint } : {}),
      ...(query.severity ? { severity: query.severity } : {}),
    });
    return this.page(this.prisma.alertEvent, where, query);
  }

  findAlert(id: number) {
    return this.findOne(this.prisma.alertEvent, id, '告警不存在');
  }

  findArchives(query: PagedTimeRangeDto) {
    return this.page(this.prisma.logArchiveManifest, this.tenantWhere(query), query);
  }

  findArchive(id: number) {
    return this.findOne(this.prisma.logArchiveManifest, id, '归档记录不存在');
  }

  async updateErrorStatus(
    source: ErrorSource,
    id: number,
    dto: UpdateErrorStatusDto,
    userId: number,
  ) {
    this.assertPositiveId(id);
    this.assertPositiveId(userId);
    const delegate = this.errorDelegate(source);
    const where = this.prisma.withTenantWhere({ id });
    const result = await delegate.updateMany({
      where,
      data: {
        processStatus: dto.processStatus,
        processNote: dto.processNote
          ? String(this.sanitizer.sanitize(dto.processNote))
          : null,
        processedByUserId: userId,
        processedAt: new Date(),
      },
    });
    if (result.count !== 1) throw new NotFoundException('异常日志不存在');
    const row = await delegate.findFirst({ where });
    if (!row) throw new NotFoundException('异常日志不存在');
    return this.safeRow(row, source);
  }

  async acknowledgeAlert(id: number, dto: AcknowledgeAlertDto, userId: number) {
    this.assertPositiveId(id);
    this.assertPositiveId(userId);
    const where = this.prisma.withTenantWhere({ id });
    const result = await this.prisma.alertEvent.updateMany({
      where,
      data: {
        lifecycle: 'ACKNOWLEDGED',
        acknowledgedAt: new Date(),
        acknowledgedByUserId: userId,
        acknowledgeNote: dto.note ? String(this.sanitizer.sanitize(dto.note)) : null,
      },
    });
    if (result.count !== 1) throw new NotFoundException('告警不存在');
    const row = await this.prisma.alertEvent.findFirst({ where });
    if (!row) throw new NotFoundException('告警不存在');
    return this.safeRow(row);
  }

  async createOperationLog(data: {
    userId?: number;
    username?: string;
    module: string;
    action: LogAction;
    targetId?: string;
    targetType?: string;
    description?: string;
    oldValue?: unknown;
    newValue?: unknown;
    ip?: string;
    userAgent?: string;
    duration?: number;
  }) {
    return this.prisma.operationLog.create({
      data: this.prisma.withTenantData({
        ...data,
        oldValue: data.oldValue ?? undefined,
        newValue: data.newValue ?? undefined,
      }),
    });
  }

  async createLoginLog(data: {
    userId?: number;
    username?: string;
    type: LoginLogType;
    ip: string;
    userAgent?: string;
    success: boolean;
    message?: string;
  }) {
    return this.prisma.loginLog.create({ data: this.prisma.withTenantData(data) });
  }

  private errorWhere(query: QueryErrorLogDto) {
    return this.tenantWhere(query, {
      ...(query.processStatus ? { processStatus: query.processStatus } : {}),
      ...(query.fingerprint ? { fingerprint: query.fingerprint } : {}),
      ...(query.requestId ? { requestId: query.requestId } : {}),
      ...(query.traceId ? { traceId: query.traceId } : {}),
    });
  }

  private errorDelegate(source: ErrorSource): any {
    if (source === 'backend') return this.prisma.apiErrorLog;
    if (source === 'frontend') return this.prisma.frontendErrorLog;
    throw new BadRequestException('异常日志来源无效');
  }

  private tenantWhere(query: PagedTimeRangeDto, extra: Record<string, unknown> = {}) {
    return this.prisma.withTenantWhere({
      ...extra,
      createdAt: {
        gte: new Date(query.startTime),
        lte: new Date(query.endTime),
      },
    });
  }

  private async page(
    delegate: { findMany(args: unknown): Promise<unknown[]>; count(args: unknown): Promise<number> },
    where: Record<string, unknown>,
    query: Pick<PagedTimeRangeDto, 'page' | 'pageSize'>,
  ) {
    const { page, pageSize } = query;
    const [rows, total] = await Promise.all([
      delegate.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      delegate.count({ where }),
    ]);
    return { list: rows.map((row) => this.safeRow(row)), total, page, pageSize };
  }

  private async findOne(
    delegate: { findFirst(args: unknown): Promise<unknown | null> },
    id: number,
    notFoundMessage: string,
    source?: ErrorSource,
  ) {
    this.assertPositiveId(id);
    const row = await delegate.findFirst({ where: this.prisma.withTenantWhere({ id }) });
    if (!row) throw new NotFoundException(notFoundMessage);
    return this.safeRow(row, source);
  }

  private safeRow(value: unknown, source?: ErrorSource): Record<string, unknown> {
    return serializeManagedLog(value, this.sanitizer, source ? { source } : {});
  }

  private assertPositiveId(value: number): void {
    if (!Number.isInteger(value) || value <= 0) throw new BadRequestException('日志标识无效');
  }
}
