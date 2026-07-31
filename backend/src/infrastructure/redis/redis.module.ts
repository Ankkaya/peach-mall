import { Global, Module } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  AUDIT_BULLMQ_CONNECTION,
  AUDIT_QUEUE,
  AUDIT_QUEUE_NAME,
  AUDIT_QUEUE_PREFIX,
  AuditEnvelope,
} from '@/common/observability/audit/audit.types';
import { RedisService } from './redis.service';

function bullMqConnection() {
  const redisUrl = new URL(process.env.REDIS_URL || 'redis://localhost:6379');
  const database = redisUrl.pathname && redisUrl.pathname !== '/'
    ? Number(redisUrl.pathname.slice(1))
    : 0;
  return {
    host: redisUrl.hostname,
    port: Number(redisUrl.port || 6379),
    username: redisUrl.username ? decodeURIComponent(redisUrl.username) : undefined,
    password: redisUrl.password
      ? decodeURIComponent(redisUrl.password)
      : process.env.REDIS_PASSWORD || undefined,
    db: Number.isInteger(database) && database >= 0 ? database : 0,
    tls: redisUrl.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

@Global()
@Module({
  providers: [
    RedisService,
    {
      provide: AUDIT_BULLMQ_CONNECTION,
      useFactory: bullMqConnection,
    },
    {
      provide: AUDIT_QUEUE,
      inject: [AUDIT_BULLMQ_CONNECTION],
      useFactory: (connection: ReturnType<typeof bullMqConnection>) =>
        new Queue<AuditEnvelope>(AUDIT_QUEUE_NAME, {
          // Producer commands must fail promptly so AuditDeliveryService can
          // execute its PostgreSQL fallback. Worker clones still require null.
          connection: { ...connection, maxRetriesPerRequest: 1 },
          prefix: AUDIT_QUEUE_PREFIX,
        }),
    },
  ],
  exports: [RedisService, AUDIT_BULLMQ_CONNECTION, AUDIT_QUEUE],
})
export class RedisModule {}
