import { UnauthorizedException } from '@nestjs/common';
import { TenantLookupService } from './tenant-lookup.service';

describe('TenantLookupService', () => {
  it('resolves a public code case-insensitively without returning tenant details', async () => {
    const prisma = { tenant: { findFirst: jest.fn().mockResolvedValue({ id: 12 }) } };
    const service = new TenantLookupService(prisma as any);

    await expect(service.resolveActiveTenantId(' ACME ')).resolves.toBe(12);
    expect(prisma.tenant.findFirst).toHaveBeenCalledWith({
      where: {
        code: { equals: 'acme', mode: 'insensitive' },
        deletedAt: null,
      },
      select: { id: true },
    });
  });

  it('uses a non-enumerable error for an unknown code', async () => {
    const prisma = { tenant: { findFirst: jest.fn().mockResolvedValue(null) } };
    const service = new TenantLookupService(prisma as any);

    await expect(service.resolveActiveTenantId('unknown')).rejects.toEqual(
      new UnauthorizedException('租户编码或账号密码错误'),
    );
  });
});
