import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/** 未认证入口使用的受限租户查询，只允许由公开租户编码解析内部 ID。 */
@Injectable()
export class TenantLookupService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveActiveTenantId(code: string): Promise<number> {
    const normalizedCode = code?.trim().toLowerCase();
    if (!normalizedCode) {
      throw new UnauthorizedException('租户编码或账号密码错误');
    }

    const tenant = await this.prisma.tenant.findFirst({
      where: {
        code: { equals: normalizedCode, mode: 'insensitive' },
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!tenant) {
      // 与用户名/密码错误保持模糊边界，避免公开枚举租户。
      throw new UnauthorizedException('租户编码或账号密码错误');
    }
    return tenant.id;
  }
}
