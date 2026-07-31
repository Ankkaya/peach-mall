import { BadRequestException, Injectable } from '@nestjs/common';
import type { ActorDomain } from '@prisma/client';
import { boundedJson } from '@/common/observability/bounded-json';
import { MetricsService } from '@/common/observability/metrics.service';
import { RequestContextService } from '@/common/observability/request-context.service';
import { SensitiveDataSanitizer } from '@/common/observability/sensitive-data-sanitizer';
import { StructuredLoggerService } from '@/common/observability/structured-logger.service';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';

export type JobTrigger = 'SCHEDULED' | 'MANUAL' | 'RETRY';

export interface JobRunOptions {
  attempt?: number;
  actorDomain?: ActorDomain;
}

interface StartedLog {
  id: number;
  actorDomain: ActorDomain;
}

@Injectable()
export class JobExecutionLogService {
  constructor(
    private readonly tenantPrisma: TenantPrismaService,
    private readonly platformPrisma: PlatformPrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly requestContext: RequestContextService,
    private readonly sanitizer: SensitiveDataSanitizer,
    private readonly metrics: MetricsService,
    private readonly logger: StructuredLoggerService,
  ) {}

  async run<T>(
    name: string,
    trigger: JobTrigger,
    handler: () => Promise<T> | T,
    options: JobRunOptions = {},
  ): Promise<T> {
    this.validate(name, trigger, handler, options.attempt);
    const startedAt = new Date();
    const startedHr = process.hrtime.bigint();
    const tenantId = this.tenantContext.getTenantId();
    const context = this.requestContext.get();
    const actorDomain = options.actorDomain
      || (tenantId ? 'TENANT' : context?.actorDomain === 'PLATFORM' ? 'PLATFORM' : 'SYSTEM');
    const attempt = options.attempt || 1;
    const log = await this.startSafely({
      actorDomain,
      tenantId,
      actorId: context?.userId,
      username: context?.username
        ? String(this.sanitizer.sanitize(context.username)).slice(0, 160)
        : undefined,
      requestId: context?.requestId,
      traceId: context?.traceId,
      jobName: name,
      trigger,
      status: 'RUNNING',
      attempt,
      startedAt,
    });

    try {
      const result = await handler();
      const summary = boundedJson(result, 8 * 1024);
      await this.finishSafely(log, {
        status: 'SUCCEEDED',
        finishedAt: new Date(),
        duration: elapsedMs(startedHr),
        result: summary.value,
        truncated: summary.truncated,
        originalBytes: summary.originalBytes,
      });
      this.metricSafely(name, true);
      return result;
    } catch (error) {
      const summary = boundedJson(error instanceof Error ? error.message : error, 8 * 1024);
      await this.finishSafely(log, {
        status: 'FAILED',
        finishedAt: new Date(),
        duration: elapsedMs(startedHr),
        error: String(this.sanitizer.sanitize(
          error instanceof Error ? `${error.name}: ${error.message}` : error,
        )),
        truncated: summary.truncated,
        originalBytes: summary.originalBytes,
      });
      this.metricSafely(name, false);
      throw error;
    }
  }

  private async startSafely(data: Record<string, unknown>): Promise<StartedLog | undefined> {
    try {
      const actorDomain = data.actorDomain as ActorDomain;
      if (actorDomain === 'TENANT') {
        const tenantId = requireTenantId(data.tenantId);
        const created = await this.tenantPrisma.jobExecutionLog.create({
          data: { ...data, tenantId } as any,
        });
        return { id: created.id, actorDomain };
      }
      const created = await this.platformPrisma.jobExecutionLog.create({
        data: { ...data, tenantId: null } as any,
      });
      return { id: created.id, actorDomain };
    } catch (error) {
      this.logSafely('任务开始日志写入失败', error);
      return undefined;
    }
  }

  private async finishSafely(log: StartedLog | undefined, data: Record<string, unknown>): Promise<void> {
    if (!log) return;
    try {
      if (log.actorDomain === 'TENANT') {
        await this.tenantPrisma.jobExecutionLog.update({
          where: { id: log.id },
          data: data as any,
        });
      } else {
        await this.platformPrisma.jobExecutionLog.update({
          where: { id: log.id },
          data: data as any,
        });
      }
    } catch (error) {
      this.logSafely('任务完成日志更新失败', error);
    }
  }

  private metricSafely(jobName: string, success: boolean): void {
    try {
      this.metrics.recordJob({ jobName, success });
    } catch (error) {
      this.logSafely('任务指标记录失败', error);
    }
  }

  private logSafely(message: string, error: unknown): void {
    try {
      this.logger.error(message, { error });
    } catch {
      // 可观测性故障不得改变任务返回值或原始异常。
    }
  }

  private validate(name: string, trigger: string, handler: unknown, attempt?: number): void {
    if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(name)) throw new BadRequestException('任务名称无效');
    if (!['SCHEDULED', 'MANUAL', 'RETRY'].includes(trigger)) throw new BadRequestException('任务触发方式无效');
    if (typeof handler !== 'function') throw new BadRequestException('任务处理器无效');
    if (attempt !== undefined && (!Number.isInteger(attempt) || attempt < 1 || attempt > 100)) {
      throw new BadRequestException('任务尝试次数无效');
    }
  }
}

function requireTenantId(value: unknown): number {
  const tenantId = Number(value);
  if (!Number.isInteger(tenantId) || tenantId <= 0) throw new Error('TENANT 任务日志缺少有效 tenantId');
  return tenantId;
}

function elapsedMs(startedHr: bigint): number {
  return Math.max(0, Math.round(Number(process.hrtime.bigint() - startedHr) / 1_000_000));
}
