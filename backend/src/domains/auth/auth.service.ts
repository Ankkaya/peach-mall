import { Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { CryptoKeysService } from './services/crypto-keys.service';
import { LoginThrottleService } from './services/login-throttle.service';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { TenantAccessService } from '@/domains/saas/tenant-access.service';
import { LoginLogType } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { TenancyConfigService } from '@/common/tenant/tenancy-config.service';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { TenantLookupService } from '@/infrastructure/prisma/tenant-lookup.service';
import {
  LoginSecurityEventInput,
  LoginSecurityLogService,
} from '@/domains/system-logs/login-security-log.service';

type AuthTokenPayload = {
  sub: number;
  tenantId: number;
};

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private readonly cryptoKeys: CryptoKeysService,
    private readonly loginThrottle: LoginThrottleService,
    private readonly prisma: TenantPrismaService,
    private readonly redis: RedisService,
    private readonly tenantAccess: TenantAccessService,
    private readonly tenancyConfig: TenancyConfigService,
    private readonly tenantContext: TenantContextService,
    private readonly tenantLookup: TenantLookupService,
    private readonly securityLogs: LoginSecurityLogService,
  ) {}

  async register(createUserDto: CreateUserDto, ip = 'unknown', userAgent?: string) {
    await this.tenantAccess.assertTenantUsable(this.prisma.requireTenantId());
    try {
      const user = await this.usersService.create(createUserDto);
      const userWithRoles = await this.usersService.findById(user.id);
      const result = { user: userWithRoles, ...(await this.generateAuthTokens(user.id)) };
      await this.recordSecurityEvent({
        type: LoginLogType.REGISTER,
        userId: user.id,
        username: user.username,
        success: true,
        reasonCode: 'REGISTER_SUCCESS',
        ip,
        userAgent,
      });
      return result;
    } catch (error) {
      await this.recordSecurityEvent({
        type: LoginLogType.REGISTER,
        username: createUserDto.username,
        success: false,
        reasonCode: 'REGISTER_FAILED',
        ip,
        userAgent,
      });
      throw error;
    }
  }

  async login(loginDto: LoginDto, ip = 'unknown', userAgent?: string) {
    let tenantId: number;
    try {
      tenantId = this.tenancyConfig.isSingle()
        ? this.tenancyConfig.defaultTenantId!
        : await this.tenantLookup.resolveActiveTenantId(loginDto.tenantCode || '');
    } catch {
      await this.recordSecurityEvent({
        type: LoginLogType.RISK_REJECTED,
        username: loginDto.username,
        success: false,
        reasonCode: 'INVALID_TENANT',
        message: '租户编码或账号密码错误',
        ip,
        userAgent,
      });
      throw new UnauthorizedException('租户编码或账号密码错误');
    }

    return this.tenantContext.run({ tenantId }, () =>
      this.loginWithinTenant(loginDto, ip, userAgent),
    );
  }

  private async loginWithinTenant(loginDto: LoginDto, ip: string, userAgent?: string) {
    const username = loginDto.username;

    // ① 锁定校验：超过失败阈值则直接拒绝
    try {
      await this.loginThrottle.assertNotLocked(username, ip);
    } catch (error) {
      await this.recordSecurityEvent({
        type: LoginLogType.LOCK,
        username,
        success: false,
        reasonCode: 'ACCOUNT_LOCKED',
        message: '登录尝试已被限频策略拒绝',
        ip,
        userAgent,
      });
      throw error;
    }
    try {
      await this.tenantAccess.assertTenantUsable(this.prisma.requireTenantId());
    } catch (error) {
      await this.recordSecurityEvent({
        type: LoginLogType.RISK_REJECTED,
        username,
        success: false,
        reasonCode: 'TENANT_UNAVAILABLE',
        message: '租户当前不可用于认证',
        ip,
        userAgent,
      });
      throw error;
    }

    // ② RSA 解密前端密文 → 明文密码
    let plainPassword: string;
    try {
      plainPassword = this.cryptoKeys.decryptLoginPayload(loginDto.password);
    } catch {
      await this.recordSecurityEvent({
        type: LoginLogType.LOGIN,
        username,
        success: false,
        reasonCode: 'INVALID_CREDENTIAL_PAYLOAD',
        message: '用户名或密码错误',
        ip,
        userAgent,
      });
      throw new UnauthorizedException('用户名或密码错误');
    }

    // ③ 用户/密码校验（保持「用户名或密码错误」统一文案，避免泄露用户存在性）
    const user = await this.usersService.findForAuthentication(username);
    const isPasswordValid = !!user && (await bcrypt.compare(plainPassword, user.password));
    if (!user || !user.isEnabled || !isPasswordValid) {
      const failCount = await this.loginThrottle.recordFailure(username, ip);
      const hint = failCount > 0 ? `（已失败 ${failCount} 次）` : '';
      await this.recordSecurityEvent({
        type: LoginLogType.LOGIN,
        username,
        success: false,
        reasonCode: user && !user.isEnabled ? 'ACCOUNT_DISABLED' : 'INVALID_CREDENTIALS',
        message: `用户名或密码错误${hint}`,
        ip,
        userAgent,
      });
      if (this.loginThrottle.didTriggerLock(failCount)) {
        await this.recordSecurityEvent({
          type: LoginLogType.LOCK,
          username,
          success: false,
          reasonCode: 'LOCK_THRESHOLD_REACHED',
          message: '登录失败次数达到锁定阈值',
          ip,
          userAgent,
        });
      }
      throw new UnauthorizedException(`用户名或密码错误${hint}`);
    }

    // ④ 登录成功 → 清零计数
    const clearedLockHistory = await this.loginThrottle.reset(username, ip);

    const userWithRoles = await this.usersService.findById(user.id);
    const result = { user: userWithRoles, ...(await this.generateAuthTokens(user.id)) };

    if (clearedLockHistory) {
      await this.recordSecurityEvent({
        type: LoginLogType.UNLOCK,
        userId: user.id,
        username: user.username,
        success: true,
        reasonCode: 'LOCK_HISTORY_CLEARED',
        ip,
        userAgent,
      });
    }
    await this.recordSecurityEvent({
      userId: user.id,
      username: user.username,
      type: LoginLogType.LOGIN,
      ip,
      userAgent,
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
    });

    return result;
  }

  generateToken(userId: number): string {
    const payload: AuthTokenPayload = {
      sub: userId,
      tenantId: this.prisma.requireTenantId(),
    };
    return this.jwtService.sign(payload);
  }

  generateRefreshToken(userId: number): string {
    const payload: AuthTokenPayload = {
      sub: userId,
      tenantId: this.prisma.requireTenantId(),
    };
    return this.jwtService.sign(payload, {
      secret: process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'your-secret-key',
      expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN || '30d') as any,
    });
  }

  async generateAuthTokens(userId: number) {
    const tenantId = this.prisma.requireTenantId();
    const token = this.generateToken(userId);
    const refreshToken = this.generateRefreshToken(userId);
    await this.cacheTokenPair(tenantId, userId, token, refreshToken);
    return { token, refreshToken };
  }

  async verifyRefreshToken(refreshToken: string): Promise<AuthTokenPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<AuthTokenPayload>(refreshToken, {
        secret: process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'your-secret-key',
      });
      this.assertCurrentTenant(payload);
      const isValid = await this.redis.validateToken(
        payload.tenantId,
        payload.sub,
        refreshToken,
        'refresh',
      );
      if (!isValid) {
        throw new UnauthorizedException('刷新令牌无效或已过期');
      }
      return payload;
    }
    catch {
      throw new UnauthorizedException('刷新令牌无效或已过期');
    }
  }

  async verifyAccessToken(token: string): Promise<{ sub: number }> {
    try {
      const payload = await this.jwtService.verifyAsync<AuthTokenPayload>(token, {
        secret: process.env.JWT_SECRET || 'your-secret-key',
      });
      this.assertCurrentTenant(payload);
      return payload;
    }
    catch {
      throw new UnauthorizedException('访问令牌无效或已过期');
    }
  }

  async refresh(refreshToken: string, ip = 'unknown', userAgent?: string) {
    let payload: AuthTokenPayload;

    try {
      payload = await this.verifyRefreshToken(refreshToken);
      await this.tenantAccess.assertTenantUsable(payload.tenantId);
    } catch {
      await this.recordSecurityEvent({
        type: LoginLogType.REFRESH,
        ip,
        userAgent,
        success: false,
        reasonCode: 'INVALID_REFRESH_TOKEN',
        message: '刷新令牌无效或已过期',
      });
      throw new UnauthorizedException('刷新令牌无效或已过期');
    }

    let user: Awaited<ReturnType<UsersService['findById']>>;
    try {
      user = await this.usersService.findById(payload.sub);
    } catch {
      await this.recordSecurityEvent({
        type: LoginLogType.REFRESH,
        ip,
        userAgent,
        success: false,
        reasonCode: 'ACCOUNT_DISABLED_OR_MISSING',
        message: '用户不存在或已停用',
      });
      throw new UnauthorizedException('刷新令牌无效或已过期');
    }

    const result = { user, ...(await this.generateAuthTokens(user.id)) };
    await this.recordSecurityEvent({
      userId: user.id,
      username: user.username,
      type: LoginLogType.REFRESH,
      ip,
      userAgent,
      success: true,
      reasonCode: 'REFRESH_SUCCESS',
    });

    return result;
  }

  async logout(
    userId: number,
    ip = 'unknown',
    userAgent?: string,
    username?: string,
  ): Promise<{ success: true }> {
    await this.redis.deleteUserTokens(this.prisma.requireTenantId(), userId);
    await this.recordSecurityEvent({
      type: LoginLogType.LOGOUT,
      userId,
      username,
      success: true,
      reasonCode: 'LOGOUT_SUCCESS',
      ip,
      userAgent,
    });
    return { success: true };
  }

  private async cacheTokenPair(
    tenantId: number,
    userId: number,
    accessToken: string,
    refreshToken: string,
  ): Promise<void> {
    await Promise.all([
      this.redis.setToken(tenantId, userId, accessToken, this.getTokenTtlSeconds(accessToken), 'access'),
      this.redis.setToken(tenantId, userId, refreshToken, this.getTokenTtlSeconds(refreshToken), 'refresh'),
    ]);
  }

  private getTokenTtlSeconds(token: string): number {
    const payload = this.jwtService.decode(token) as { exp?: number } | null;
    if (!payload?.exp) {
      throw new InternalServerErrorException('令牌缺少过期时间');
    }
    return Math.max(1, payload.exp - Math.floor(Date.now() / 1000));
  }

  private assertCurrentTenant(payload: AuthTokenPayload): void {
    if (!payload.tenantId || payload.tenantId !== this.prisma.requireTenantId()) {
      throw new UnauthorizedException('访问令牌租户无效');
    }
  }

  private async recordSecurityEvent(event: LoginSecurityEventInput): Promise<void> {
    try {
      await this.securityLogs.record(event);
    } catch {
      // Defensive boundary: observability must never alter authentication results.
    }
  }
}
