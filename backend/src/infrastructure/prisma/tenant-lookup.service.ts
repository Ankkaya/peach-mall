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

  async resolveWechatAppTenantId(appId: string): Promise<number> {
    const normalized = appId?.trim();
    if (!normalized) throw new UnauthorizedException('无效小程序租户');
    const settings = await this.prisma.systemSetting.findMany({
      where: { key: 'mini-program.auth' },
      select: { tenantId: true, value: true, tenant: { select: { isEnabled: true, deletedAt: true } } },
    });
    const match = settings.find((item) => {
      const value = item.value as Record<string, unknown>;
      return value?.wechatAppId === normalized && item.tenant.isEnabled && !item.tenant.deletedAt;
    });
    if (!match) throw new UnauthorizedException('无效小程序租户');
    return match.tenantId;
  }

  async resolvePaymentCallbackTenantId(callbackToken: string): Promise<number> {
    const token = callbackToken?.trim();
    if (!/^[a-f0-9]{48}$/i.test(token)) throw new UnauthorizedException('无效支付回调标识');
    const payment = await this.prisma.payment.findUnique({ where: { callbackToken: token }, select: { tenantId: true } });
    if (!payment) throw new UnauthorizedException('无效支付回调标识');
    return payment.tenantId;
  }

  async resolveRefundCallbackTenantId(callbackToken: string): Promise<number> {
    const token = callbackToken?.trim();
    if (!/^[a-f0-9]{48}$/i.test(token)) throw new UnauthorizedException('无效退款回调标识');
    const refund = await this.prisma.paymentRefund.findUnique({ where: { callbackToken: token }, select: { tenantId: true } });
    if (!refund) throw new UnauthorizedException('无效退款回调标识');
    return refund.tenantId;
  }

  async resolveRechargeCallbackTenantId(callbackToken: string): Promise<number> {
    const token = callbackToken?.trim();
    if (!/^[a-f0-9]{48}$/i.test(token)) throw new UnauthorizedException('无效充值回调标识');
    const order = await this.prisma.balanceRechargeOrder.findUnique({ where: { callbackToken: token }, select: { tenantId: true } });
    if (!order) throw new UnauthorizedException('无效充值回调标识');
    return order.tenantId;
  }
}
