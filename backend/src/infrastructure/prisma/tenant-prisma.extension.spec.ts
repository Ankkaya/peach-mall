import { BadRequestException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import {
  TENANT_SCOPED_MODELS,
  createTenantPrismaExtension,
  transformTenantOperation,
} from './tenant-prisma.extension';

describe('tenant Prisma operation transformer', () => {
  const requireTenantId = jest.fn(() => 7);

  beforeEach(() => {
    requireTenantId.mockClear();
  });

  it('registers the complete tenant-owned model set', () => {
    expect(TENANT_SCOPED_MODELS).toEqual([
      'User',
      'Role',
      'Menu',
      'TenantMenuGrant',
      'RoleMenuGrant',
      'SystemSetting',
      'DictionaryType',
      'DictionaryItem',
      'OperationLog',
      'LoginLog',
      'UploadRecord',
      'ApiAccessLog',
      'ApiErrorLog',
      'FrontendErrorLog',
      'JobExecutionLog',
      'AlertEvent',
      'AuditOutbox',
      'LogDeadLetter',
      'LogArchiveManifest',
      'LogArchiveRestoreStage',
      'LogExportFile',
      'LogRetentionRun',
      'Unit',
      'Category',
      'Brand',
      'Product',
      'ProductSku',
      'ProductMallInfo',
      'ProductMallStat',
      'ProductSkuMallInfo',
      'Warehouse',
      'Supplier',
      'Customer',
      'Banner',
      'MallHotSearchKeyword',
      'Inventory',
      'InventoryLog',
      'Purchase',
      'PurchaseItem',
      'PurchaseReceipt',
      'PurchaseReceiptItem',
      'PurchaseReturn',
      'PurchaseReturnItem',
      'Transfer',
      'TransferItem',
      'Adjustment',
      'AdjustmentItem',
      'Order',
      'OrderItem',
      'Shipment',
      'ShipmentItem',
      'SaleReturn',
      'SaleReturnItem',
      'Payment',
      'PaymentRefund',
      'PrintTemplate',
      'Printer',
      'PrinterConfig',
      'CustomerAddress',
      'Cart',
      'Favorite',
      'BrowseHistory',
      'Review',
      'ProductReviewStat',
      'Coupon',
      'CouponExchangeCode',
      'CouponReceive',
      'BalanceAccount',
      'BalanceLog',
      'BalanceRechargeOrder',
      'MallRechargePackage',
      'MallRechargeActivity',
      'MallRechargePackageActivity',
    ]);
  });

  it('fails closed when a registered model has no tenant context', () => {
    expect(() =>
      transformTenantOperation(
        { model: 'User', operation: 'findMany', args: { where: {} } },
        () => {
          throw new BadRequestException('missing tenant');
        },
      ),
    ).toThrow('missing tenant');
  });

  it('intercepts an actual Prisma delegate before the database adapter executes', async () => {
    const pool = new Pool({
      connectionString: 'postgresql://tenant_test:tenant_test@127.0.0.1:1/tenant_test',
      connectionTimeoutMillis: 50,
    });
    const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    const client = prisma.$extends(
      createTenantPrismaExtension(() => {
        throw new BadRequestException('missing tenant from actual delegate');
      }),
    );

    try {
      await expect(client.user.findMany()).rejects.toThrow(
        'missing tenant from actual delegate',
      );
    } finally {
      await prisma.$disconnect();
      await pool.end();
    }
  });

  it('does not apply tenant context to platform-owned models', () => {
    const args = { where: { id: 3 } };
    expect(
      transformTenantOperation(
        { model: 'Tenant', operation: 'findFirst', args },
        requireTenantId,
      ),
    ).toBe(args);
    expect(requireTenantId).not.toHaveBeenCalled();
  });

  it('fails closed for an unrecognized operation on a registered model', () => {
    expect(() =>
      transformTenantOperation(
        { model: 'User', operation: 'futureOperation', args: {} },
        requireTenantId,
      ),
    ).toThrow('不支持的租户数据操作');
    expect(requireTenantId).toHaveBeenCalledTimes(1);
  });

  it.each([
    'findMany',
    'findFirst',
    'findFirstOrThrow',
    'count',
    'aggregate',
    'groupBy',
    'updateMany',
    'updateManyAndReturn',
    'deleteMany',
  ])(
    'groups tenant and caller filters for %s',
    (operation) => {
      const args = transformTenantOperation(
        {
          model: 'User',
          operation,
          args: { where: { OR: [{ username: 'a' }, { email: 'a@example.com' }] } },
        },
        requireTenantId,
      );

      expect(args.where).toEqual({
        AND: [
          { tenantId: 7 },
          { OR: [{ username: 'a' }, { email: 'a@example.com' }] },
        ],
      });
    },
  );

  it.each(['findUnique', 'findUniqueOrThrow', 'update', 'delete', 'upsert'])(
    'preserves the unique selector while adding tenantId for %s',
    (operation) => {
      const input: Record<string, unknown> = { where: { id: 12 } };
      if (operation === 'update') input.data = { name: 'updated' };
      if (operation === 'upsert') {
        input.create = { username: 'new' };
        input.update = { username: 'updated' };
      }

      const args = transformTenantOperation(
        { model: 'User', operation, args: input },
        requireTenantId,
      );

      expect(args.where).toEqual({ id: 12, tenantId: 7 });
    },
  );

  it('accepts matching tenant filters and rejects mismatched filters, including nested OR branches', () => {
    expect(
      transformTenantOperation(
        { model: 'Role', operation: 'findMany', args: { where: { tenantId: 7 } } },
        requireTenantId,
      ).where,
    ).toEqual({ AND: [{ tenantId: 7 }, { tenantId: 7 }] });

    expect(() =>
      transformTenantOperation(
        { model: 'Role', operation: 'findMany', args: { where: { tenantId: 8 } } },
        requireTenantId,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      transformTenantOperation(
        {
          model: 'Role',
          operation: 'findMany',
          args: { where: { OR: [{ code: 'admin' }, { tenantId: 8 }] } },
        },
        requireTenantId,
      ),
    ).toThrow(BadRequestException);
  });

  it('injects tenantId into create and createMany data', () => {
    expect(
      transformTenantOperation(
        { model: 'Menu', operation: 'create', args: { data: { name: 'one' } } },
        requireTenantId,
      ).data,
    ).toEqual({ name: 'one', tenantId: 7 });

    expect(
      transformTenantOperation(
        {
          model: 'Menu',
          operation: 'createMany',
          args: { data: [{ name: 'one' }, { name: 'two', tenantId: 7 }] },
        },
        requireTenantId,
      ).data,
    ).toEqual([
      { name: 'one', tenantId: 7 },
      { name: 'two', tenantId: 7 },
    ]);

    expect(
      transformTenantOperation(
        {
          model: 'Menu',
          operation: 'createManyAndReturn',
          args: { data: [{ name: 'three' }] },
        },
        requireTenantId,
      ).data,
    ).toEqual([{ name: 'three', tenantId: 7 }]);
  });

  it('rejects cross-tenant create and createMany data', () => {
    expect(() =>
      transformTenantOperation(
        { model: 'Menu', operation: 'create', args: { data: { name: 'one', tenantId: 8 } } },
        requireTenantId,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      transformTenantOperation(
        {
          model: 'Menu',
          operation: 'createMany',
          args: { data: [{ name: 'one', tenantId: 7 }, { name: 'two', tenantId: 8 }] },
        },
        requireTenantId,
      ),
    ).toThrow(BadRequestException);
  });

  it.each(['create', 'createMany', 'createManyAndReturn'])(
    'rejects checked-input tenant relation assignment through %s',
    (operation) => {
      const record = { name: 'one', tenant: { connect: { id: 8 } } };
      expect(() =>
        transformTenantOperation(
          {
            model: 'Menu',
            operation,
            args: { data: operation === 'create' ? record : [record] },
          },
          requireTenantId,
        ),
      ).toThrow('租户数据必须由当前租户上下文关联');
    },
  );

  it.each(['update', 'updateMany', 'updateManyAndReturn'])(
    'rejects tenantId mutation through %s',
    (operation) => {
      expect(() =>
        transformTenantOperation(
          {
            model: 'User',
            operation,
            args: { where: { id: 1 }, data: { tenantId: 7 } },
          },
          requireTenantId,
        ),
      ).toThrow(BadRequestException);
    },
  );

  it.each(['update', 'updateMany', 'updateManyAndReturn'])(
    'rejects tenantId mutation through the checked-input tenant relation in %s',
    (operation) => {
      expect(() =>
        transformTenantOperation(
          {
            model: 'User',
            operation,
            args: {
              where: { id: 1 },
              data: { tenant: { connect: { id: 8 } } },
            },
          },
          requireTenantId,
        ),
      ).toThrow('禁止修改 tenantId');
    },
  );

  it.each(['findUnique', 'update', 'delete', 'upsert'])(
    'rejects mismatched tenant constraints on unique operation %s',
    (operation) => {
      const args: Record<string, unknown> = { where: { id: 1, tenantId: 8 } };
      if (operation === 'update') args.data = { name: 'updated' };
      if (operation === 'upsert') {
        args.create = { key: 'site.name' };
        args.update = { value: 'new' };
      }

      expect(() =>
        transformTenantOperation(
          { model: 'SystemSetting', operation, args },
          requireTenantId,
        ),
      ).toThrow(BadRequestException);
    },
  );

  it('scopes both sides of an upsert and rejects tenantId mutation in the update payload', () => {
    const args = transformTenantOperation(
      {
        model: 'SystemSetting',
        operation: 'upsert',
        args: {
          where: { id: 1 },
          create: { key: 'site.name', tenantId: 7 },
          update: { value: 'new' },
        },
      },
      requireTenantId,
    );

    expect(args.where).toEqual({ id: 1, tenantId: 7 });
    expect(args.create).toEqual({ key: 'site.name', tenantId: 7 });

    expect(() =>
      transformTenantOperation(
        {
          model: 'SystemSetting',
          operation: 'upsert',
          args: {
            where: { id: 1 },
            create: { key: 'site.name', tenantId: 8 },
            update: { value: 'new' },
          },
        },
        requireTenantId,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      transformTenantOperation(
        {
          model: 'SystemSetting',
          operation: 'upsert',
          args: {
            where: { id: 1 },
            create: { key: 'site.name' },
            update: { tenantId: 7 },
          },
        },
        requireTenantId,
      ),
    ).toThrow(BadRequestException);

    expect(() =>
      transformTenantOperation(
        {
          model: 'User',
          operation: 'upsert',
          args: {
            where: { id: 1 },
            create: { username: 'new' },
            update: { tenant: { connect: { id: 8 } } },
          },
        },
        requireTenantId,
      ),
    ).toThrow('禁止修改 tenantId');
  });

  it('scopes only the top-level operation and preserves explicit nested relation filters', () => {
    const nestedRoles = { where: { tenantId: 7, deletedAt: null } };
    const args = transformTenantOperation(
      {
        model: 'User',
        operation: 'findFirst',
        args: {
          where: { id: 1 },
          include: { roles: nestedRoles },
        },
      },
      requireTenantId,
    );

    expect(args.where).toEqual({ AND: [{ tenantId: 7 }, { id: 1 }] });
    expect(args.include).toEqual({ roles: nestedRoles });
  });
});
