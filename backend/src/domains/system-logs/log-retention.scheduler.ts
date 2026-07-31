import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'node:crypto';
import { StructuredLoggerService } from '@/common/observability/structured-logger.service';
import { RedisOwnerLock, RedisService } from '@/infrastructure/redis/redis.service';
import { AlertEventService } from './alert-event.service';
import { JobExecutionLogService } from './job-execution-log.service';
import { LogRetentionService } from './log-retention.service';
import { LogExportService } from './log-export.service';

const LOCK_KEY = 'global:lock:log-retention';
const LOCK_TTL_MS = 10 * 60 * 1_000;

@Injectable()
export class LogRetentionScheduler {
  constructor(
    private readonly redis: RedisService,
    private readonly retention: LogRetentionService,
    private readonly jobs: JobExecutionLogService,
    private readonly alerts: AlertEventService,
    private readonly logger: StructuredLoggerService,
    private readonly exports: LogExportService,
  ) {}

  @Cron('0 20 2 * * *')
  async runDaily(): Promise<void> {
    const lock = await this.redis.acquireLock(LOCK_KEY, LOCK_TTL_MS);
    if (!lock) return;
    let ownershipLost = false;
    const renewal = this.startRenewal(lock, () => { ownershipLost = true; });
    try {
      await this.jobs.run('log-retention', 'SCHEDULED', async () => {
        const result = await this.retention.run();
        if (ownershipLost) throw new Error('日志留存分布式锁所有权已丢失');
        return result;
      }, { actorDomain: 'SYSTEM' });
    } catch (error) {
      await this.emitFailureAlert(error);
      throw error;
    } finally {
      clearInterval(renewal);
      try {
        await this.redis.releaseLock(lock);
      } catch (error) {
        this.logger.error('日志留存锁释放失败', { error });
      }
    }
  }

  @Cron('15 * * * * *')
  async runPendingExports(): Promise<void> {
    const lock = await this.redis.acquireLock('global:lock:log-archive', 50_000);
    if (!lock) return;
    try {
      await this.exports.processPending(10);
    } finally {
      try {
        await this.redis.releaseLock(lock);
      } catch (error) {
        this.logger.error('日志导出任务锁释放失败', { error });
      }
    }
  }

  private startRenewal(lock: RedisOwnerLock, lost: () => void): NodeJS.Timeout {
    const timer = setInterval(() => {
      void this.redis.renewLock(lock, LOCK_TTL_MS).then((renewed) => {
        if (!renewed) lost();
      }).catch((error) => {
        lost();
        this.logger.error('日志留存锁续期失败', { error });
      });
    }, Math.floor(LOCK_TTL_MS / 3));
    timer.unref();
    return timer;
  }

  private async emitFailureAlert(error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : 'Unknown retention failure';
    try {
      await this.alerts.ingest({
        actorDomain: 'SYSTEM',
        fingerprint: createHash('sha256').update(`log-retention\n${message}`).digest('hex'),
        ruleName: 'log-retention-failed',
        severity: 'critical',
        labels: { job: 'log-retention' },
        annotations: { message },
        lifecycle: 'FIRING',
        startsAt: new Date().toISOString(),
      });
    } catch (alertError) {
      this.logger.error('日志留存失败告警写入失败', { error: alertError });
    }
  }
}
