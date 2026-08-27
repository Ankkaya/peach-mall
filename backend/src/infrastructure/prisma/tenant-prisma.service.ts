import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { PrismaService } from './prisma.service';
import { createTenantPrismaExtension } from './tenant-prisma.extension';
import { TenantRelationPolicy } from './tenant-relation-policy';

function createTenantPrismaClient(
  prisma: PrismaService,
  tenantContext: TenantContextService,
  relationPolicy: TenantRelationPolicy,
) {
  return prisma.$extends(
    createTenantPrismaExtension(
      () => tenantContext.requireTenantId(),
      (input) => relationPolicy.validate(input),
    ),
  );
}

type TenantPrismaClient = ReturnType<typeof createTenantPrismaClient>;

export type TenantPrismaTransactionClient = Pick<
  TenantPrismaClient,
  | 'user'
  | 'role'
  | 'tenantMenuGrant'
  | 'roleMenuGrant'
  | 'auditOutbox'
  | 'unit'
  | 'category'
  | 'brand'
  | 'product'
  | 'productSku'
  | 'productMallInfo'
  | 'productMallStat'
  | 'productSkuMallInfo'
  | 'warehouse'
  | 'supplier'
  | 'customer'
  | 'banner'
  | 'mallHotSearchKeyword'
  | 'inventory'
  | 'inventoryLog'
  | 'purchase'
  | 'purchaseItem'
  | 'purchaseReceipt'
  | 'purchaseReceiptItem'
  | 'purchaseReturn'
  | 'purchaseReturnItem'
  | 'transfer'
  | 'transferItem'
  | 'adjustment'
  | 'adjustmentItem'
  | 'order'
  | 'orderItem'
  | 'shipment'
  | 'shipmentItem'
  | 'saleReturn'
  | 'saleReturnItem'
  | 'payment'
  | 'paymentRefund'
  | 'printTemplate'
  | 'printer'
  | 'printerConfig'
  | 'customerAddress'
  | 'cart'
  | 'favorite'
  | 'browseHistory'
  | 'review'
  | 'productReviewStat'
  | 'coupon'
  | 'couponExchangeCode'
  | 'couponReceive'
  | 'balanceAccount'
  | 'balanceLog'
  | 'balanceRechargeOrder'
  | 'mallRechargePackage'
  | 'mallRechargeActivity'
  | 'mallRechargePackageActivity'
>;

export type TenantLogRestoreTransactionClient = Pick<
  TenantPrismaClient,
  'operationLog' | 'loginLog' | 'logArchiveRestoreStage'
>;

@Injectable()
export class TenantPrismaService {
  private readonly client: TenantPrismaClient;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    relationPolicy: TenantRelationPolicy,
  ) {
    this.client = createTenantPrismaClient(this.prisma, tenantContext, relationPolicy);
  }

  get user() {
    return this.client.user;
  }

  get role() {
    return this.client.role;
  }

  get menu() {
    return this.client.menu;
  }

  get tenantMenuGrant() {
    return this.client.tenantMenuGrant;
  }

  get roleMenuGrant() {
    return this.client.roleMenuGrant;
  }

  get systemSetting() {
    return this.client.systemSetting;
  }

  get dictionaryType() {
    return this.client.dictionaryType;
  }

  get dictionaryItem() {
    return this.client.dictionaryItem;
  }

  get operationLog() {
    return this.client.operationLog;
  }

  get loginLog() {
    return this.client.loginLog;
  }

  get uploadRecord() {
    return this.client.uploadRecord;
  }

  get apiAccessLog() {
    return this.client.apiAccessLog;
  }

  get apiErrorLog() {
    return this.client.apiErrorLog;
  }

  get frontendErrorLog() {
    return this.client.frontendErrorLog;
  }

  get jobExecutionLog() {
    return this.client.jobExecutionLog;
  }

  get alertEvent() {
    return this.client.alertEvent;
  }

  get auditOutbox() {
    return this.client.auditOutbox;
  }

  get logDeadLetter() {
    return this.client.logDeadLetter;
  }

  get logArchiveManifest() {
    return this.client.logArchiveManifest;
  }

  get logArchiveRestoreStage() {
    return this.client.logArchiveRestoreStage;
  }

  get logExportFile() {
    return this.client.logExportFile;
  }

  get logRetentionRun() {
    return this.client.logRetentionRun;
  }

  get unit() {
    return this.client.unit;
  }

  get category() {
    return this.client.category;
  }

  get brand() {
    return this.client.brand;
  }

  get product() {
    return this.client.product;
  }

  get productSku() {
    return this.client.productSku;
  }

  get productMallInfo() {
    return this.client.productMallInfo;
  }

  get productMallStat() {
    return this.client.productMallStat;
  }

  get productSkuMallInfo() {
    return this.client.productSkuMallInfo;
  }

  get warehouse() {
    return this.client.warehouse;
  }

  get supplier() {
    return this.client.supplier;
  }

  get customer() {
    return this.client.customer;
  }

  get banner() {
    return this.client.banner;
  }

  get mallHotSearchKeyword() {
    return this.client.mallHotSearchKeyword;
  }

  get inventory() { return this.client.inventory; }
  get inventoryLog() { return this.client.inventoryLog; }
  get purchase() { return this.client.purchase; }
  get purchaseItem() { return this.client.purchaseItem; }
  get purchaseReceipt() { return this.client.purchaseReceipt; }
  get purchaseReceiptItem() { return this.client.purchaseReceiptItem; }
  get purchaseReturn() { return this.client.purchaseReturn; }
  get purchaseReturnItem() { return this.client.purchaseReturnItem; }
  get transfer() { return this.client.transfer; }
  get transferItem() { return this.client.transferItem; }
  get adjustment() { return this.client.adjustment; }
  get adjustmentItem() { return this.client.adjustmentItem; }
  get order() { return this.client.order; }
  get orderItem() { return this.client.orderItem; }
  get shipment() { return this.client.shipment; }
  get shipmentItem() { return this.client.shipmentItem; }
  get saleReturn() { return this.client.saleReturn; }
  get saleReturnItem() { return this.client.saleReturnItem; }
  get payment() { return this.client.payment; }
  get paymentRefund() { return this.client.paymentRefund; }
  get printTemplate() { return this.client.printTemplate; }
  get printer() { return this.client.printer; }
  get printerConfig() { return this.client.printerConfig; }
  get customerAddress() { return this.client.customerAddress; }
  get cart() { return this.client.cart; }
  get favorite() { return this.client.favorite; }
  get browseHistory() { return this.client.browseHistory; }
  get review() { return this.client.review; }
  get productReviewStat() { return this.client.productReviewStat; }
  get coupon() { return this.client.coupon; }
  get couponExchangeCode() { return this.client.couponExchangeCode; }
  get couponReceive() { return this.client.couponReceive; }
  get balanceAccount() { return this.client.balanceAccount; }
  get balanceLog() { return this.client.balanceLog; }
  get balanceRechargeOrder() { return this.client.balanceRechargeOrder; }
  get mallRechargePackage() { return this.client.mallRechargePackage; }
  get mallRechargeActivity() { return this.client.mallRechargeActivity; }
  get mallRechargePackageActivity() { return this.client.mallRechargePackageActivity; }

  getTenantId(): number | undefined {
    return this.tenantContext.getTenantId();
  }

  requireTenantId(): number {
    return this.tenantContext.requireTenantId();
  }

  async runInTransaction<T>(
    callback: (client: TenantPrismaTransactionClient) => Promise<T>,
  ): Promise<T> {
    const tenantId = this.requireTenantId();
    return this.client.$transaction(async (transaction) => {
      if (this.requireTenantId() !== tenantId) {
        throw new BadRequestException('租户事务上下文发生变化');
      }
      return callback(transaction as TenantPrismaTransactionClient);
    });
  }

  async runInSerializableTransaction<T>(
    callback: (client: TenantPrismaTransactionClient) => Promise<T>,
  ): Promise<T> {
    const tenantId = this.requireTenantId();
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.client.$transaction(
          async (transaction) => {
            if (this.requireTenantId() !== tenantId) {
              throw new BadRequestException('租户事务上下文发生变化');
            }
            return callback(transaction as TenantPrismaTransactionClient);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (attempt >= 3 || !isRetryableTransactionConflict(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 5 * (attempt + 1)));
      }
    }
  }

  async runLogRestoreTransaction<T>(
    callback: (client: TenantLogRestoreTransactionClient) => Promise<T>,
  ): Promise<T> {
    const tenantId = this.requireTenantId();
    return this.client.$transaction(async (transaction) => {
      if (this.requireTenantId() !== tenantId) {
        throw new BadRequestException('租户日志恢复事务上下文发生变化');
      }
      const scoped = transaction as TenantLogRestoreTransactionClient;
      return callback({
        operationLog: scoped.operationLog,
        loginLog: scoped.loginLog,
        logArchiveRestoreStage: scoped.logArchiveRestoreStage,
      });
    });
  }

  async getTenantOwnerId(): Promise<number | null> {
    const tenantId = this.requireTenantId();
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { ownerUserId: true },
    });
    return tenant?.ownerUserId ?? null;
  }

  withTenantWhere<T extends Record<string, unknown> | undefined>(
    where?: T,
  ): (T extends undefined ? { tenantId: number } : T & { tenantId: number }) {
    const tenantId = this.requireTenantId();
    if (where?.tenantId !== undefined && where.tenantId !== tenantId) {
      throw new BadRequestException('请求租户与数据租户不一致');
    }
    return {
      ...(where ?? {}),
      tenantId,
    } as T extends undefined ? { tenantId: number } : T & { tenantId: number };
  }

  withTenantData<T extends object>(data: T): T & { tenantId: number } {
    const tenantId = this.requireTenantId();
    this.assertTenantData(data as Record<string, unknown>, tenantId);
    return { ...data, tenantId };
  }

  withTenantCreateManyData<T extends object>(data: T[]): Array<T & { tenantId: number }> {
    const tenantId = this.requireTenantId();
    return data.map((item) => {
      this.assertTenantData(item as Record<string, unknown>, tenantId);
      return { ...item, tenantId };
    });
  }

  private assertTenantData(data: Record<string, unknown>, tenantId: number): void {
    if (data.tenantId !== undefined && data.tenantId !== tenantId) {
      throw new BadRequestException('请求租户与数据租户不一致');
    }
  }
}

function isRetryableTransactionConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: string; meta?: { code?: string } };
  return candidate.code === 'P2034'
    || candidate.code === '40001'
    || candidate.meta?.code === '40001';
}
