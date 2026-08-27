import { BadRequestException } from '@nestjs/common';
import { TenantRelationPolicy } from './tenant-relation-policy';

describe('TenantRelationPolicy', () => {
  const counts = {
    role: jest.fn(),
    user: jest.fn(),
    menu: jest.fn(),
    dictionaryType: jest.fn(),
    unit: jest.fn(),
    category: jest.fn(),
    brand: jest.fn(),
    product: jest.fn(),
    productSku: jest.fn(),
    warehouse: jest.fn(),
    supplier: jest.fn(),
    purchase: jest.fn(),
    purchaseReceipt: jest.fn(),
    purchaseReturn: jest.fn(),
    transfer: jest.fn(),
    adjustment: jest.fn(),
    customer: jest.fn(),
    order: jest.fn(),
    orderItem: jest.fn(),
    shipment: jest.fn(),
    shipmentItem: jest.fn(),
    payment: jest.fn(),
    printTemplate: jest.fn(),
    printer: jest.fn(),
    saleReturn: jest.fn(),
    coupon: jest.fn(),
    balanceAccount: jest.fn(),
    mallRechargePackage: jest.fn(),
    mallRechargeActivity: jest.fn(),
  };
  const policy = new TenantRelationPolicy({
    role: { count: counts.role },
    user: { count: counts.user },
    menu: { count: counts.menu },
    dictionaryType: { count: counts.dictionaryType },
    unit: { count: counts.unit },
    category: { count: counts.category },
    brand: { count: counts.brand },
    product: { count: counts.product },
    productSku: { count: counts.productSku },
    warehouse: { count: counts.warehouse },
    supplier: { count: counts.supplier },
    purchase: { count: counts.purchase },
    purchaseReceipt: { count: counts.purchaseReceipt },
    purchaseReturn: { count: counts.purchaseReturn },
    transfer: { count: counts.transfer },
    adjustment: { count: counts.adjustment },
    customer: { count: counts.customer },
    order: { count: counts.order },
    orderItem: { count: counts.orderItem },
    shipment: { count: counts.shipment },
    shipmentItem: { count: counts.shipmentItem },
    payment: { count: counts.payment },
    printTemplate: { count: counts.printTemplate },
    printer: { count: counts.printer },
    saleReturn: { count: counts.saleReturn },
    coupon: { count: counts.coupon },
    balanceAccount: { count: counts.balanceAccount },
    mallRechargePackage: { count: counts.mallRechargePackage },
    mallRechargeActivity: { count: counts.mallRechargeActivity },
  } as never);

  beforeEach(() => {
    jest.clearAllMocks();
    Object.values(counts).forEach((count) =>
      count.mockImplementation(({ where }) => where.id.in.length),
    );
  });

  it('deduplicates and validates User.roles set/connect/disconnect selectors', async () => {
    await policy.validate({
      model: 'User',
      operation: 'update',
      tenantId: 7,
      args: {
        data: {
          roles: {
            set: [{ id: 1 }, { id: 1 }],
            connect: { id: 2 },
            disconnect: [{ id: 3 }, { id: 2 }],
          },
        },
      },
    });

    expect(counts.role).toHaveBeenCalledTimes(1);
    expect(counts.role).toHaveBeenCalledWith({
      where: { id: { in: [1, 2, 3] }, tenantId: 7, deletedAt: null },
    });
  });

  it('allows empty set and boolean disconnect without querying related rows', async () => {
    await policy.validate({
      model: 'Menu',
      operation: 'update',
      tenantId: 7,
      args: { data: { parent: { disconnect: true }, roles: { set: [] } } },
    });

    expect(counts.menu).not.toHaveBeenCalled();
    expect(counts.role).not.toHaveBeenCalled();
  });

  it('validates Role.menus and Role.users independently', async () => {
    await policy.validate({
      model: 'Role',
      operation: 'update',
      tenantId: 7,
      args: {
        data: {
          menus: { connect: [{ id: 10 }, { id: 11 }] },
          users: { set: [{ id: 20 }] },
        },
      },
    });

    expect(counts.menu).toHaveBeenCalledWith({
      where: { id: { in: [10, 11] }, tenantId: 7, deletedAt: null },
    });
    expect(counts.user).toHaveBeenCalledWith({
      where: { id: { in: [20] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates Menu parent scalar/relation, children, and roles', async () => {
    await policy.validate({
      model: 'Menu',
      operation: 'update',
      tenantId: 7,
      args: {
        data: {
          parentId: { set: 10 },
          parent: { connect: { id: 10 } },
          children: { connect: [{ id: 11 }, { id: 12 }] },
          roles: { disconnect: { id: 20 } },
        },
      },
    });

    expect(counts.menu).toHaveBeenCalledWith({
      where: { id: { in: [10, 11, 12] }, tenantId: 7, deletedAt: null },
    });
    expect(counts.role).toHaveBeenCalledWith({
      where: { id: { in: [20] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates DictionaryItem typeId and type selectors without duplicate lookups', async () => {
    await policy.validate({
      model: 'DictionaryItem',
      operation: 'create',
      tenantId: 7,
      args: {
        data: {
          typeId: 30,
          type: { connect: { id: 30 } },
        },
      },
    });

    expect(counts.dictionaryType).toHaveBeenCalledTimes(1);
    expect(counts.dictionaryType).toHaveBeenCalledWith({
      where: { id: { in: [30] }, tenantId: 7, deletedAt: null },
    });
  });

  it('rejects missing or cross-tenant related IDs', async () => {
    counts.role.mockResolvedValueOnce(1);

    await expect(
      policy.validate({
        model: 'User',
        operation: 'update',
        tenantId: 7,
        args: { data: { roles: { set: [{ id: 1 }, { id: 2 }] } } },
      }),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
  });

  it.each([
    'create',
    'createMany',
    'update',
    'updateMany',
    'upsert',
    'delete',
    'deleteMany',
    'connectOrCreate',
  ])('rejects unsupported nested relation mutation %s', async (nestedOperation) => {
    await expect(
      policy.validate({
        model: 'User',
        operation: 'update',
        tenantId: 7,
        args: { data: { roles: { [nestedOperation]: { id: 1 } } } },
      }),
    ).rejects.toThrow(`不支持的租户嵌套关系操作: ${nestedOperation}`);
  });

  it('rejects unsupported envelopes and non-numeric selectors', async () => {
    await expect(
      policy.validate({
        model: 'Role',
        operation: 'update',
        tenantId: 7,
        args: { data: { menus: { replace: [{ id: 1 }] } } },
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      policy.validate({
        model: 'Role',
        operation: 'update',
        tenantId: 7,
        args: { data: { menus: { connect: { id: '1' } } } },
      }),
    ).rejects.toThrow('租户关系写入必须使用数字 id');
  });

  it('validates both create and update branches of a top-level upsert', async () => {
    await policy.validate({
      model: 'DictionaryItem',
      operation: 'upsert',
      tenantId: 7,
      args: {
        create: { typeId: 30 },
        update: { type: { connect: { id: 31 } } },
      },
    });

    expect(counts.dictionaryType).toHaveBeenCalledWith({
      where: { id: { in: [30, 31] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates user references carried by observability records', async () => {
    await policy.validate({
      model: 'ApiErrorLog',
      operation: 'create',
      tenantId: 7,
      args: { data: { userId: 20, processedByUserId: 21 } },
    });

    expect(counts.user).toHaveBeenCalledWith({
      where: { id: { in: [20, 21] }, tenantId: 7, deletedAt: null },
    });

    counts.user.mockResolvedValueOnce(0);
    await expect(
      policy.validate({
        model: 'AuditOutbox',
        operation: 'create',
        tenantId: 7,
        args: { data: { actorId: 99 } },
      }),
    ).rejects.toThrow('关联数据不存在或不属于当前租户');
  });

  it('validates every Product relation against the current tenant', async () => {
    await policy.validate({
      model: 'Product', operation: 'create', tenantId: 7,
      args: { data: { categoryId: 10, brandId: 20, unitId: 30 } },
    });

    expect(counts.category).toHaveBeenCalledWith({ where: { id: { in: [10] }, tenantId: 7, deletedAt: null } });
    expect(counts.brand).toHaveBeenCalledWith({ where: { id: { in: [20] }, tenantId: 7, deletedAt: null } });
    expect(counts.unit).toHaveBeenCalledWith({ where: { id: { in: [30] }, tenantId: 7, deletedAt: null } });

    counts.category.mockResolvedValueOnce(0);
    await expect(policy.validate({
      model: 'Product', operation: 'create', tenantId: 7,
      args: { data: { categoryId: 99, unitId: 30 } },
    })).rejects.toThrow('关联数据不存在或不属于当前租户');
  });

  it('validates catalog parent and extension relations', async () => {
    await policy.validate({ model: 'Category', operation: 'update', tenantId: 7, args: { data: { parentId: 11 } } });
    await policy.validate({ model: 'ProductSku', operation: 'create', tenantId: 7, args: { data: { productId: 12 } } });
    await policy.validate({ model: 'ProductSkuMallInfo', operation: 'create', tenantId: 7, args: { data: { skuId: 13 } } });
    expect(counts.category).toHaveBeenCalledWith({ where: { id: { in: [11] }, tenantId: 7, deletedAt: null } });
    expect(counts.product).toHaveBeenCalledWith({ where: { id: { in: [12] }, tenantId: 7, deletedAt: null } });
    expect(counts.productSku).toHaveBeenCalledWith({ where: { id: { in: [13] }, tenantId: 7, deletedAt: null } });
  });

  it('validates procurement and inventory relations before writes', async () => {
    await policy.validate({ model: 'Purchase', operation: 'create', tenantId: 7, args: { data: { supplierId: 1, warehouseId: 2, createdBy: 3 } } });
    await policy.validate({ model: 'Inventory', operation: 'create', tenantId: 7, args: { data: { skuId: 4, warehouseId: 2 } } });
    expect(counts.supplier).toHaveBeenCalledWith({ where: { id: { in: [1] }, tenantId: 7, deletedAt: null } });
    expect(counts.warehouse).toHaveBeenCalledWith({ where: { id: { in: [2] }, tenantId: 7, deletedAt: null } });
    expect(counts.user).toHaveBeenCalledWith({ where: { id: { in: [3] }, tenantId: 7, deletedAt: null } });
    expect(counts.productSku).toHaveBeenCalledWith({ where: { id: { in: [4] }, tenantId: 7, deletedAt: null } });
  });

  it('validates fulfillment aggregate relations against the current tenant', async () => {
    await policy.validate({
      model: 'OrderItem', operation: 'create', tenantId: 7,
      args: { data: { orderId: 1, skuId: 2, warehouseId: 3 } },
    });
    await policy.validate({
      model: 'ShipmentItem', operation: 'create', tenantId: 7,
      args: { data: { shipmentId: 4, orderItemId: 5, skuId: 2, warehouseId: 3 } },
    });
    expect(counts.order).toHaveBeenCalledWith({ where: { id: { in: [1] }, tenantId: 7, deletedAt: null } });
    expect(counts.shipment).toHaveBeenCalledWith({ where: { id: { in: [4] }, tenantId: 7, deletedAt: null } });
    expect(counts.orderItem).toHaveBeenCalledWith({ where: { id: { in: [5] }, tenantId: 7 } });
  });

  it('maps purchase-return and sale-return item parents to their distinct delegates', async () => {
    await policy.validate({
      model: 'PurchaseReturnItem', operation: 'create', tenantId: 7,
      args: { data: { returnId: 11, skuId: 2 } },
    });
    await policy.validate({
      model: 'SaleReturnItem', operation: 'create', tenantId: 7,
      args: { data: { returnId: 12, shipmentItemId: 13, orderItemId: 14, skuId: 2 } },
    });
    expect(counts.purchaseReturn).toHaveBeenCalledWith({ where: { id: { in: [11] }, tenantId: 7, deletedAt: null } });
    expect(counts.saleReturn).toHaveBeenCalledWith({ where: { id: { in: [12] }, tenantId: 7, deletedAt: null } });
  });

  it('validates balance ledger relations without applying a nonexistent soft-delete field', async () => {
    await policy.validate({
      model: 'BalanceLog',
      operation: 'create',
      tenantId: 7,
      args: { data: { accountId: 5, customerId: 6 } },
    });
    expect(counts.balanceAccount).toHaveBeenCalledWith({
      where: { id: { in: [5] }, tenantId: 7 },
    });
    expect(counts.customer).toHaveBeenCalledWith({
      where: { id: { in: [6] }, tenantId: 7, deletedAt: null },
    });
  });

  it('validates recharge package and activity through tenant-scoped relations', async () => {
    await policy.validate({
      model: 'BalanceRechargeOrder',
      operation: 'create',
      tenantId: 7,
      args: { data: { accountId: 5, customerId: 6, packageId: 8, activityId: 9 } },
    });
    expect(counts.mallRechargePackage).toHaveBeenCalledWith({ where: { id: { in: [8] }, tenantId: 7, deletedAt: null } });
    expect(counts.mallRechargeActivity).toHaveBeenCalledWith({ where: { id: { in: [9] }, tenantId: 7, deletedAt: null } });

    await policy.validate({
      model: 'MallRechargePackageActivity', operation: 'create', tenantId: 7,
      args: { data: { packageId: 8, activityId: 9 } },
    });
    expect(counts.mallRechargePackage).toHaveBeenLastCalledWith({ where: { id: { in: [8] }, tenantId: 7, deletedAt: null } });
    expect(counts.mallRechargeActivity).toHaveBeenLastCalledWith({ where: { id: { in: [9] }, tenantId: 7, deletedAt: null } });
  });

  it('rejects cross-tenant payment and printer configuration relations', async () => {
    counts.order.mockResolvedValueOnce(0);
    await expect(policy.validate({
      model: 'Payment', operation: 'create', tenantId: 7,
      args: { data: { orderId: 99 } },
    })).rejects.toThrow('关联数据不存在或不属于当前租户');

    counts.printTemplate.mockResolvedValueOnce(0);
    await expect(policy.validate({
      model: 'PrinterConfig', operation: 'create', tenantId: 7,
      args: { data: { templateId: 88, printerId: 77 } },
    })).rejects.toThrow('关联数据不存在或不属于当前租户');
  });
});
