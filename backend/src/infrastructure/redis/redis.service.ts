import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { createClient, RedisClientType } from 'redis';
import { randomUUID } from 'node:crypto';

type TokenType = 'access' | 'refresh';

type RedisScope = 'tenant' | 'platform' | 'global';

export interface RedisOwnerLock {
  key: string;
  token: string;
}

const INTERNAL_LOCK_KEY = /^global:lock:(?:log-retention|log-archive|api-access-partition)$/;
const COMPARE_RENEW_LOCK = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('pexpire', KEYS[1], ARGV[2])
end
return 0`;
const COMPARE_RELEASE_LOCK = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0`;

export class ScopedRedisClient {
  constructor(
    private readonly service: RedisService,
    private readonly prefix: string,
  ) {}

  set(key: string, value: string, ttl?: number) {
    return this.service.set(this.key(key), value, ttl);
  }

  get(key: string) {
    return this.service.get(this.key(key));
  }

  del(key: string) {
    return this.service.del(this.key(key));
  }

  incr(key: string) {
    return this.service.incr(this.key(key));
  }

  expire(key: string, ttl: number) {
    return this.service.expire(this.key(key), ttl);
  }

  ttl(key: string) {
    return this.service.ttl(this.key(key));
  }

  key(key: string): string {
    const normalized = key?.trim();
    if (!normalized || normalized.startsWith(':') || normalized.endsWith(':')) {
      throw new Error('Redis key 必须是非空且不以冒号开头或结尾');
    }
    return `${this.prefix}:${normalized}`;
  }
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private client: RedisClientType;

  constructor() {
    this.client = createClient({
      url: process.env.REDIS_URL || 'redis://localhost:6379',
      password: process.env.REDIS_PASSWORD || undefined,
    });

    // 错误处理
    this.client.on('error', (err) => {
      console.error('Redis Client Error:', err);
    });

    this.client.on('connect', () => {
      console.log('Redis Client Connected');
    });
  }

  async onModuleInit() {
    try {
      await this.client.connect();
      console.log('Redis service initialized successfully');
    } catch (error) {
      console.error('Failed to connect to Redis:', error);
    }
  }

  async onModuleDestroy() {
    if (this.client?.isOpen) {
      await this.client.disconnect();
    }
  }

  async checkHealth(): Promise<void> {
    if (!this.client.isReady) {
      throw new Error('Redis 尚未就绪');
    }
    await this.client.ping();
  }

  /** 租户数据必须通过此命名空间访问，避免不同租户共享裸 key。 */
  forTenant(tenantId: number): ScopedRedisClient {
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      throw new Error('tenantId 必须是正整数');
    }
    return this.scoped('tenant', tenantId);
  }

  /** 平台后台数据命名空间，不与任何租户共享。 */
  forPlatform(): ScopedRedisClient {
    return this.scoped('platform');
  }

  /** 仅用于确实跨租户共享的数据。 */
  forGlobal(): ScopedRedisClient {
    return this.scoped('global');
  }

  // Token相关操作
  async setToken(
    tenantId: number,
    userId: number,
    token: string,
    ttl: number = 3600,
    type: TokenType = 'access',
  ): Promise<void> {
    try {
      await this.client.set(this.buildTokenKey(tenantId, userId, type), token, { EX: ttl });
    } catch (error) {
      console.error('Redis setToken error:', error);
      throw error;
    }
  }

  async getToken(
    tenantId: number,
    userId: number,
    type: TokenType = 'access',
  ): Promise<string | null> {
    try {
      return await this.client.get(this.buildTokenKey(tenantId, userId, type));
    } catch (error) {
      console.error('Redis getToken error:', error);
      return null;
    }
  }

  async deleteToken(
    tenantId: number,
    userId: number,
    type: TokenType = 'access',
  ): Promise<void> {
    try {
      await this.client.del(this.buildTokenKey(tenantId, userId, type));
    } catch (error) {
      console.error('Redis deleteToken error:', error);
      throw error;
    }
  }

  async deleteUserTokens(tenantId: number, userId: number): Promise<void> {
    try {
      await this.client.del([
        this.buildTokenKey(tenantId, userId, 'access'),
        this.buildTokenKey(tenantId, userId, 'refresh'),
      ]);
    } catch (error) {
      console.error('Redis deleteUserTokens error:', error);
      throw error;
    }
  }

  async tokenExists(
    tenantId: number,
    userId: number,
    type: TokenType = 'access',
  ): Promise<boolean> {
    try {
      const result = await this.client.exists(this.buildTokenKey(tenantId, userId, type));
      return result === 1;
    } catch (error) {
      console.error('Redis tokenExists error:', error);
      return false;
    }
  }

  async validateToken(
    tenantId: number,
    userId: number,
    token: string,
    type: TokenType = 'access',
  ): Promise<boolean> {
    try {
      const cachedToken = await this.getToken(tenantId, userId, type);
      return cachedToken === token;
    } catch (error) {
      console.error('Redis validateToken error:', error);
      return false;
    }
  }

  // 底层 Redis 操作。业务代码应优先通过 forTenant/forPlatform/forGlobal 使用，
  // 仅基础设施代码可以直接传入已经完整限定命名空间的 key。
  async set(key: string, value: string, ttl?: number): Promise<void> {
    try {
      const options = ttl ? { EX: ttl } : undefined;
      await this.client.set(key, value, options);
    } catch (error) {
      console.error('Redis set error:', error);
      throw error;
    }
  }

  async get(key: string): Promise<string | null> {
    try {
      return await this.client.get(key);
    } catch (error) {
      console.error('Redis get error:', error);
      return null;
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.client.del(key);
    } catch (error) {
      console.error('Redis del error:', error);
      throw error;
    }
  }

  async incr(key: string): Promise<number> {
    return Number(await this.client.incr(key));
  }

  async expire(key: string, ttl: number): Promise<void> {
    await this.client.expire(key, ttl);
  }

  async ttl(key: string): Promise<number> {
    return Number(await this.client.ttl(key));
  }

  async acquireLock(key: string, ttlMs: number): Promise<RedisOwnerLock | null> {
    this.assertLockInput(key, ttlMs);
    const token = randomUUID();
    const result = await this.client.set(key, token, { PX: ttlMs, NX: true });
    return result === 'OK' ? { key, token } : null;
  }

  async renewLock(lock: RedisOwnerLock, ttlMs: number): Promise<boolean> {
    this.assertLock(lock);
    this.assertLockInput(lock.key, ttlMs);
    const result = await this.client.eval(COMPARE_RENEW_LOCK, {
      keys: [lock.key],
      arguments: [lock.token, String(ttlMs)],
    });
    return Number(result) === 1;
  }

  async releaseLock(lock: RedisOwnerLock): Promise<boolean> {
    this.assertLock(lock);
    this.assertLockInput(lock.key, 1_000);
    const result = await this.client.eval(COMPARE_RELEASE_LOCK, {
      keys: [lock.key],
      arguments: [lock.token],
    });
    return Number(result) === 1;
  }

  async setPlatformToken(
    userId: number,
    token: string,
    ttl: number = 3600,
    type: TokenType = 'access',
  ): Promise<void> {
    try {
      await this.client.set(this.buildPlatformTokenKey(userId, type), token, { EX: ttl });
    } catch (error) {
      console.error('Redis setPlatformToken error:', error);
      throw error;
    }
  }

  async validatePlatformToken(
    userId: number,
    token: string,
    type: TokenType = 'access',
  ): Promise<boolean> {
    try {
      const cachedToken = await this.client.get(this.buildPlatformTokenKey(userId, type));
      return cachedToken === token;
    } catch (error) {
      console.error('Redis validatePlatformToken error:', error);
      return false;
    }
  }

  async deletePlatformUserTokens(userId: number): Promise<void> {
    try {
      await this.client.del([
        this.buildPlatformTokenKey(userId, 'access'),
        this.buildPlatformTokenKey(userId, 'refresh'),
      ]);
    } catch (error) {
      console.error('Redis deletePlatformUserTokens error:', error);
      throw error;
    }
  }

  private buildTokenKey(tenantId: number, userId: number, type: TokenType): string {
    return this.forTenant(tenantId).key(`token:${type}:${userId}`);
  }

  private buildPlatformTokenKey(userId: number, type: TokenType): string {
    return this.forPlatform().key(`token:${type}:${userId}`);
  }

  private scoped(scope: RedisScope, id?: number): ScopedRedisClient {
    return new ScopedRedisClient(this, id === undefined ? scope : `${scope}:${id}`);
  }

  private assertLockInput(key: string, ttlMs: number): void {
    if (!INTERNAL_LOCK_KEY.test(key)) throw new Error('分布式锁 key 无效');
    if (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 24 * 60 * 60 * 1_000) {
      throw new Error('分布式锁 TTL 无效');
    }
  }

  private assertLock(lock: RedisOwnerLock): void {
    if (!lock || typeof lock.token !== 'string' || !/^[0-9a-f-]{36}$/.test(lock.token)) {
      throw new Error('分布式锁 owner token 无效');
    }
  }
}
