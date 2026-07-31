import { Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { CryptoKeysService } from '../auth/services/crypto-keys.service';
import { PlatformLoginDto } from './dto/platform-login.dto';
import * as bcrypt from 'bcrypt';
import { LoginLogType } from '@prisma/client';
import {
  PlatformLoginLogService,
  PlatformLoginSecurityEventInput,
} from '@/domains/platform-logs/platform-login-log.service';

type PlatformTokenPayload = {
  sub: number;
  platform: true;
};

type PlatformUserEntity = {
  id: number;
  username: string;
  password: string;
  name?: string | null;
  email?: string | null;
  isEnabled: boolean;
  isSuperAdmin: boolean;
  permissions: unknown;
  deletedAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly jwtService: JwtService,
    private readonly redis: RedisService,
    private readonly cryptoKeys: CryptoKeysService,
    private readonly securityLogs: PlatformLoginLogService,
  ) {}

  async login(dto: PlatformLoginDto, ip = 'unknown', userAgent?: string) {
    let plainPassword: string;
    try {
      plainPassword = this.cryptoKeys.decryptLoginPayload(dto.password);
    } catch {
      await this.recordSecurityEvent({
        type: LoginLogType.LOGIN,
        username: dto.username,
        success: false,
        reasonCode: 'INVALID_CREDENTIAL_PAYLOAD',
        message: '用户名或密码错误',
        ip,
        userAgent,
      });
      throw new UnauthorizedException('用户名或密码错误');
    }

    const user = await this.prisma.platformUser.findFirst({
      where: {
        username: dto.username,
        deletedAt: null,
      },
    }) as PlatformUserEntity | null;

    const passwordValid = !!user && await bcrypt.compare(plainPassword, user.password);
    if (!user || !user.isEnabled || !passwordValid) {
      await this.recordSecurityEvent({
        type: LoginLogType.LOGIN,
        username: dto.username,
        success: false,
        reasonCode: user && !user.isEnabled ? 'ACCOUNT_DISABLED' : 'INVALID_CREDENTIALS',
        message: '用户名或密码错误',
        ip,
        userAgent,
      });
      throw new UnauthorizedException('用户名或密码错误');
    }

    const token = this.generateToken(user.id);
    await this.redis.setPlatformToken(user.id, token, this.getTokenTtlSeconds(token), 'access');
    await this.recordSecurityEvent({
      type: LoginLogType.LOGIN,
      platformUserId: user.id,
      username: user.username,
      success: true,
      reasonCode: 'LOGIN_SUCCESS',
      ip,
      userAgent,
    });

    return {
      user: this.toSafeUser(user),
      token,
    };
  }

  async logout(userId: number, ip = 'unknown', userAgent?: string, username?: string) {
    await this.redis.deletePlatformUserTokens(userId);
    await this.recordSecurityEvent({
      type: LoginLogType.LOGOUT,
      platformUserId: userId,
      username,
      success: true,
      reasonCode: 'LOGOUT_SUCCESS',
      ip,
      userAgent,
    });
    return { success: true };
  }

  generateToken(userId: number): string {
    const payload: PlatformTokenPayload = {
      sub: userId,
      platform: true,
    };
    return this.jwtService.sign(payload);
  }

  toSafeUser(user: PlatformUserEntity) {
    return {
      id: user.id,
      username: user.username,
      name: user.name ?? null,
      email: user.email ?? null,
      isEnabled: user.isEnabled,
      isSuperAdmin: user.isSuperAdmin,
      permissions: this.normalizePermissions(user.permissions),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private normalizePermissions(value: unknown): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.filter((item): item is string => typeof item === 'string');
  }

  private getTokenTtlSeconds(token: string): number {
    const payload = this.jwtService.decode(token) as { exp?: number } | null;
    if (!payload?.exp) {
      throw new InternalServerErrorException('令牌缺少过期时间');
    }
    return Math.max(1, payload.exp - Math.floor(Date.now() / 1000));
  }

  private async recordSecurityEvent(event: PlatformLoginSecurityEventInput): Promise<void> {
    try {
      await this.securityLogs.record(event);
    } catch {
      // Defensive boundary: observability must never alter authentication results.
    }
  }
}
