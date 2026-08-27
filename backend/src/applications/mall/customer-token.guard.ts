import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';

@Injectable()
export class CustomerTokenGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: TenantPrismaService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const value = request.headers?.authorization;
    const token = typeof value === 'string' && value.startsWith('Bearer ') ? value.slice(7).trim() : '';
    try {
      const payload = await this.jwt.verifyAsync<{ sub: number; tenantId: number; kind: string }>(token, { secret: process.env.CUSTOMER_JWT_SECRET || process.env.JWT_SECRET || 'your-secret-key' });
      if (payload.kind !== 'customer' || payload.tenantId !== this.prisma.requireTenantId()) throw new Error('tenant');
      const customer = await this.prisma.customer.findFirst({ where: this.prisma.withTenantWhere({ id: payload.sub, deletedAt: null, isEnabled: true }), select: { id: true } });
      if (!customer) throw new Error('customer');
      request.customer = { id: customer.id, tenantId: payload.tenantId };
      return true;
    } catch { throw new UnauthorizedException('客户令牌无效或已过期'); }
  }
}
