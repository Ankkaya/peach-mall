import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

type RelationTarget =
  | 'role'
  | 'user'
  | 'menu'
  | 'dictionaryType'
  | 'unit'
  | 'category'
  | 'brand'
  | 'product'
  | 'productSku'
  | 'warehouse'
  | 'supplier'
  | 'purchase'
  | 'purchaseReceipt'
  | 'purchaseReturn'
  | 'transfer'
  | 'adjustment'
  | 'customer'
  | 'order'
  | 'orderItem'
  | 'shipment'
  | 'shipmentItem'
  | 'payment'
  | 'printTemplate'
  | 'printer'
  | 'saleReturn'
  | 'coupon'
  | 'balanceAccount'
  | 'mallRechargePackage'
  | 'mallRechargeActivity'
  | 'customerAddress';

// This is the single allowlist shared by the query extension and relation
// validator. Adding a tenant-owned delegate therefore cannot silently bypass
// either boundary.
export const TENANT_RELATION_POLICY_MODELS = [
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
] as const;

const TENANT_USER_REFERENCE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  OperationLog: ['userId'],
  LoginLog: ['userId'],
  UploadRecord: ['userId'],
  ApiAccessLog: ['userId'],
  ApiErrorLog: ['userId', 'processedByUserId'],
  FrontendErrorLog: ['userId', 'processedByUserId'],
  JobExecutionLog: ['actorId'],
  AlertEvent: ['acknowledgedByUserId'],
  AuditOutbox: ['actorId'],
  LogArchiveManifest: ['createdByUserId'],
  LogArchiveRestoreStage: ['stagedByUserId', 'mergedByUserId'],
  LogExportFile: ['requestedByUserId'],
  LogRetentionRun: ['initiatedByUserId'],
  InventoryLog: ['createdBy'],
  Purchase: ['createdBy'],
  PurchaseReceipt: ['createdBy'],
  PurchaseReturn: ['createdBy'],
  Transfer: ['createdBy'],
  Adjustment: ['createdBy'],
  Order: ['createdBy'],
  Shipment: ['createdBy'],
  SaleReturn: ['createdBy'],
  Payment: ['createdBy'],
  PaymentRefund: ['createdBy'],
};

export interface TenantRelationValidationInput {
  model?: string;
  operation: string;
  args: Record<string, unknown>;
  tenantId: number;
}

const UNSUPPORTED_NESTED_MUTATIONS = new Set([
  'create',
  'createMany',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
  'connectOrCreate',
]);

@Injectable()
export class TenantRelationPolicy {
  constructor(private readonly prisma: PrismaService) {}

  async validate(input: TenantRelationValidationInput): Promise<void> {
    const records = this.getWriteRecords(input.operation, input.args);
    if (records.length === 0) return;

    const ids = new Map<RelationTarget, Set<number>>();
    for (const record of records) {
      this.collectModelRelations(input.model, record, ids);
    }

    await Promise.all(
      [...ids.entries()].map(([target, targetIds]) =>
        this.assertTargetsBelongToTenant(target, [...targetIds], input.tenantId),
      ),
    );
  }

  private getWriteRecords(
    operation: string,
    args: Record<string, unknown>,
  ): Record<string, unknown>[] {
    const values: unknown[] = [];
    if (
      [
        'create',
        'update',
        'createMany',
        'createManyAndReturn',
        'updateMany',
        'updateManyAndReturn',
      ].includes(operation)
    ) {
      values.push(args.data);
    } else if (operation === 'upsert') {
      values.push(args.create, args.update);
    }
    return values.flatMap((value) =>
      Array.isArray(value) ? value.filter(isRecord) : isRecord(value) ? [value] : [],
    );
  }

  private collectModelRelations(
    model: string | undefined,
    data: Record<string, unknown>,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    for (const field of TENANT_USER_REFERENCE_FIELDS[model ?? ''] ?? []) {
      this.collectScalarForeignKey(data[field], 'user', ids);
    }

    if (model === 'User') {
      this.collectRelationEnvelope(data.roles, 'role', ids);
    } else if (model === 'Role') {
      this.collectRelationEnvelope(data.menus, 'menu', ids);
      this.collectRelationEnvelope(data.users, 'user', ids);
    } else if (model === 'Menu') {
      this.collectScalarForeignKey(data.parentId, 'menu', ids);
      this.collectRelationEnvelope(data.parent, 'menu', ids);
      this.collectRelationEnvelope(data.children, 'menu', ids);
      this.collectRelationEnvelope(data.roles, 'role', ids);
    } else if (model === 'RoleMenuGrant') {
      this.collectScalarForeignKey(data.roleId, 'role', ids);
    } else if (model === 'DictionaryItem') {
      this.collectScalarForeignKey(data.typeId, 'dictionaryType', ids);
      this.collectRelationEnvelope(data.type, 'dictionaryType', ids);
    } else if (model === 'Category') {
      this.collectScalarForeignKey(data.parentId, 'category', ids);
    } else if (model === 'Product') {
      this.collectScalarForeignKey(data.categoryId, 'category', ids);
      this.collectScalarForeignKey(data.brandId, 'brand', ids);
      this.collectScalarForeignKey(data.unitId, 'unit', ids);
    } else if (model === 'ProductSku') {
      this.collectScalarForeignKey(data.productId, 'product', ids);
    } else if (model === 'ProductMallInfo' || model === 'ProductMallStat') {
      this.collectScalarForeignKey(data.productId, 'product', ids);
    } else if (model === 'ProductSkuMallInfo') {
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'Inventory' || model === 'InventoryLog') {
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'Purchase') {
      this.collectScalarForeignKey(data.supplierId, 'supplier', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'PurchaseItem') {
      this.collectScalarForeignKey(data.purchaseId, 'purchase', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'PurchaseReceipt') {
      this.collectScalarForeignKey(data.purchaseId, 'purchase', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'PurchaseReceiptItem') {
      this.collectScalarForeignKey(data.receiptId, 'purchaseReceipt', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'PurchaseReturn') {
      this.collectScalarForeignKey(data.receiptId, 'purchaseReceipt', ids);
      this.collectScalarForeignKey(data.supplierId, 'supplier', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'PurchaseReturnItem') {
      this.collectScalarForeignKey(data.returnId, 'purchaseReturn', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'Transfer') {
      this.collectScalarForeignKey(data.fromId, 'warehouse', ids);
      this.collectScalarForeignKey(data.toId, 'warehouse', ids);
    } else if (model === 'TransferItem') {
      this.collectScalarForeignKey(data.transferId, 'transfer', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'Adjustment') {
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'AdjustmentItem') {
      this.collectScalarForeignKey(data.adjustmentId, 'adjustment', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'Order') {
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
      this.collectScalarForeignKey(data.customerAddressId, 'customerAddress', ids);
    } else if (model === 'OrderItem') {
      this.collectScalarForeignKey(data.orderId, 'order', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'Shipment') {
      this.collectScalarForeignKey(data.orderId, 'order', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'ShipmentItem') {
      this.collectScalarForeignKey(data.shipmentId, 'shipment', ids);
      this.collectScalarForeignKey(data.orderItemId, 'orderItem', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'SaleReturn') {
      this.collectScalarForeignKey(data.shipmentId, 'shipment', ids);
      this.collectScalarForeignKey(data.orderId, 'order', ids);
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
      this.collectScalarForeignKey(data.warehouseId, 'warehouse', ids);
    } else if (model === 'SaleReturnItem') {
      this.collectScalarForeignKey(data.returnId, 'saleReturn', ids);
      this.collectScalarForeignKey(data.shipmentItemId, 'shipmentItem', ids);
      this.collectScalarForeignKey(data.orderItemId, 'orderItem', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'Payment') {
      this.collectScalarForeignKey(data.orderId, 'order', ids);
      this.collectScalarForeignKey(data.purchaseId, 'purchase', ids);
    } else if (model === 'PaymentRefund') {
      this.collectScalarForeignKey(data.paymentId, 'payment', ids);
      this.collectScalarForeignKey(data.orderId, 'order', ids);
    } else if (model === 'PrinterConfig') {
      this.collectScalarForeignKey(data.templateId, 'printTemplate', ids);
      this.collectScalarForeignKey(data.printerId, 'printer', ids);
    } else if (model === 'CustomerAddress') {
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
    } else if (model === 'Cart') {
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
    } else if (model === 'Favorite' || model === 'BrowseHistory') {
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
      this.collectScalarForeignKey(data.productId, 'product', ids);
    } else if (model === 'Review') {
      this.collectScalarForeignKey(data.orderId, 'order', ids);
      this.collectScalarForeignKey(data.orderItemId, 'orderItem', ids);
      this.collectScalarForeignKey(data.productId, 'product', ids);
      this.collectScalarForeignKey(data.skuId, 'productSku', ids);
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
    } else if (model === 'ProductReviewStat') {
      this.collectScalarForeignKey(data.productId, 'product', ids);
    } else if (model === 'CouponExchangeCode') {
      this.collectScalarForeignKey(data.couponId, 'coupon', ids);
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
    } else if (model === 'CouponReceive') {
      this.collectScalarForeignKey(data.couponId, 'coupon', ids);
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
      this.collectScalarForeignKey(data.orderId, 'order', ids);
    } else if (model === 'BalanceAccount') {
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
    } else if (model === 'BalanceLog') {
      this.collectScalarForeignKey(data.accountId, 'balanceAccount', ids);
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
    } else if (model === 'BalanceRechargeOrder') {
      this.collectScalarForeignKey(data.accountId, 'balanceAccount', ids);
      this.collectScalarForeignKey(data.customerId, 'customer', ids);
      this.collectScalarForeignKey(data.packageId, 'mallRechargePackage', ids);
      this.collectScalarForeignKey(data.activityId, 'mallRechargeActivity', ids);
    } else if (model === 'MallRechargePackageActivity') {
      this.collectScalarForeignKey(data.packageId, 'mallRechargePackage', ids);
      this.collectScalarForeignKey(data.activityId, 'mallRechargeActivity', ids);
    }
  }

  private collectScalarForeignKey(
    value: unknown,
    target: RelationTarget,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    if (value === undefined || value === null) return;
    const resolved = isRecord(value) && Object.keys(value).length === 1 ? value.set : value;
    if (resolved === null || resolved === undefined) return;
    this.addId(resolved, target, ids);
  }

  private collectRelationEnvelope(
    value: unknown,
    target: RelationTarget,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    if (value === undefined) return;
    if (!isRecord(value)) {
      throw new BadRequestException('不支持的租户关系写入');
    }

    for (const key of Object.keys(value)) {
      if (UNSUPPORTED_NESTED_MUTATIONS.has(key)) {
        throw new BadRequestException(`不支持的租户嵌套关系操作: ${key}`);
      }
      if (!['set', 'connect', 'disconnect'].includes(key)) {
        throw new BadRequestException(`不支持的租户关系操作: ${key}`);
      }
    }

    for (const key of ['set', 'connect', 'disconnect'] as const) {
      const selectors = value[key];
      if (
        selectors === undefined ||
        selectors === null ||
        selectors === true ||
        selectors === false
      ) {
        continue;
      }
      const list = Array.isArray(selectors) ? selectors : [selectors];
      for (const selector of list) {
        if (!isRecord(selector) || typeof selector.id !== 'number') {
          throw new BadRequestException('租户关系写入必须使用数字 id');
        }
        this.addId(selector.id, target, ids);
      }
    }
  }

  private addId(
    value: unknown,
    target: RelationTarget,
    ids: Map<RelationTarget, Set<number>>,
  ): void {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
      throw new BadRequestException('租户关系写入必须使用有效数字 id');
    }
    const targetIds = ids.get(target) ?? new Set<number>();
    targetIds.add(value);
    ids.set(target, targetIds);
  }

  private async assertTargetsBelongToTenant(
    target: RelationTarget,
    ids: number[],
    tenantId: number,
  ): Promise<void> {
    if (ids.length === 0) return;
    const where = {
      id: { in: ids },
      tenantId,
      ...(['orderItem', 'shipmentItem', 'balanceAccount'].includes(target)
        ? {}
        : { deletedAt: null }),
    };
    const count = await this.countTargets(target, where);
    if (count !== ids.length) {
      throw new BadRequestException('关联数据不存在或不属于当前租户');
    }
  }

  private countTargets(
    target: RelationTarget,
    where: { id: { in: number[] }; tenantId: number; deletedAt?: null },
  ): Promise<number> {
    switch (target) {
      case 'role':
        return this.prisma.role.count({ where });
      case 'user':
        return this.prisma.user.count({ where });
      case 'menu':
        return this.prisma.menu.count({ where });
      case 'dictionaryType':
        return this.prisma.dictionaryType.count({ where });
      case 'unit':
        return this.prisma.unit.count({ where });
      case 'category':
        return this.prisma.category.count({ where });
      case 'brand':
        return this.prisma.brand.count({ where });
      case 'product':
        return this.prisma.product.count({ where });
      case 'productSku':
        return this.prisma.productSku.count({ where });
      case 'warehouse':
        return this.prisma.warehouse.count({ where });
      case 'supplier':
        return this.prisma.supplier.count({ where });
      case 'purchase':
        return this.prisma.purchase.count({ where });
      case 'purchaseReceipt':
        return this.prisma.purchaseReceipt.count({ where });
      case 'purchaseReturn':
        return this.prisma.purchaseReturn.count({ where });
      case 'transfer':
        return this.prisma.transfer.count({ where });
      case 'adjustment':
        return this.prisma.adjustment.count({ where });
      case 'customer':
        return this.prisma.customer.count({ where });
      case 'order':
        return this.prisma.order.count({ where });
      case 'orderItem':
        return this.prisma.orderItem.count({ where });
      case 'shipment':
        return this.prisma.shipment.count({ where });
      case 'shipmentItem':
        return this.prisma.shipmentItem.count({ where });
      case 'payment':
        return this.prisma.payment.count({ where });
      case 'printTemplate':
        return this.prisma.printTemplate.count({ where });
      case 'printer':
        return this.prisma.printer.count({ where });
      case 'saleReturn':
        return this.prisma.saleReturn.count({ where });
      case 'coupon':
        return this.prisma.coupon.count({ where });
      case 'balanceAccount':
        return this.prisma.balanceAccount.count({ where });
      case 'mallRechargePackage':
        return this.prisma.mallRechargePackage.count({ where });
      case 'mallRechargeActivity':
        return this.prisma.mallRechargeActivity.count({ where });
      case 'customerAddress':
        return this.prisma.customerAddress.count({ where });
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
