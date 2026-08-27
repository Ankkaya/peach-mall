import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { InventoryLedgerService } from './inventory-ledger.service';
import { CreateAdjustmentDto, CreatePurchaseDto, CreatePurchaseReturnDto, CreateReceiptDto, CreateTransferDto, QueryInventoryDto } from './dto/inventory.dto';

@Injectable()
export class ProcurementService {
  constructor(private readonly prisma: TenantPrismaService, private readonly ledger: InventoryLedgerService) {}

  async listInventories(q: QueryInventoryDto) {
    const page = q.page ?? 1; const pageSize = Math.min(q.pageSize ?? 20, 100);
    const where = this.prisma.withTenantWhere({ ...(q.skuId ? { skuId: q.skuId } : {}), ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}) });
    const [list, total] = await Promise.all([
      this.prisma.inventory.findMany({ where, include: { sku: { include: { product: true } }, warehouse: true }, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.inventory.count({ where }),
    ]);
    return { list, total, page, pageSize };
  }

  async listLogs(q: QueryInventoryDto) {
    const page = q.page ?? 1; const pageSize = Math.min(q.pageSize ?? 20, 100);
    const where = this.prisma.withTenantWhere({ ...(q.skuId ? { skuId: q.skuId } : {}), ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}) });
    const [list, total] = await Promise.all([
      this.prisma.inventoryLog.findMany({ where, include: { sku: { include: { product: true } }, warehouse: true }, orderBy: { id: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.prisma.inventoryLog.count({ where }),
    ]);
    return { list, total, page, pageSize };
  }

  listPurchases() { return this.prisma.purchase.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { supplier: true, warehouse: true, items: { include: { sku: true } }, receipts: true }, orderBy: { id: 'desc' } }); }
  listReceipts() { return this.prisma.purchaseReceipt.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { purchase: true, warehouse: true, items: { include: { sku: true } } }, orderBy: { id: 'desc' } }); }
  listReturns() { return this.prisma.purchaseReturn.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { receipt: true, supplier: true, warehouse: true, items: { include: { sku: true } } }, orderBy: { id: 'desc' } }); }
  listTransfers() { return this.prisma.transfer.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { from: true, to: true, items: { include: { sku: true } } }, orderBy: { id: 'desc' } }); }
  listAdjustments() { return this.prisma.adjustment.findMany({ where: this.prisma.withTenantWhere({ deletedAt: null }), include: { warehouse: true, items: { include: { sku: true } } }, orderBy: { id: 'desc' } }); }

  async createPurchase(dto: CreatePurchaseDto, userId: number) {
    this.assertItems(dto.items);
    const total = dto.items.reduce((sum, item) => sum.add(new Prisma.Decimal(item.price ?? 0).mul(item.quantity)), new Prisma.Decimal(0));
    const discount = new Prisma.Decimal(dto.discount ?? 0);
    if (discount.gt(total)) throw new BadRequestException('折扣不能超过采购总额');
    const purchase = await this.prisma.purchase.create({
      data: this.prisma.withTenantData({ orderNo: this.number('CG'), supplierId: dto.supplierId, warehouseId: dto.warehouseId, totalAmount: total, discount, payable: total.sub(discount), createdBy: userId, remark: dto.remark?.trim(), items: { create: dto.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity, price: item.price ?? 0, amount: new Prisma.Decimal(item.price ?? 0).mul(item.quantity) })) } }) as any,
    });
    return purchase;
  }

  async approvePurchase(id: number) {
    const changed = await this.prisma.purchase.updateMany({ where: this.prisma.withTenantWhere({ id, deletedAt: null, status: 'PENDING' }), data: { status: 'APPROVED' } });
    if (changed.count !== 1) throw new BadRequestException('只有待审核采购单可以审核');
    return { id, status: 'APPROVED' };
  }

  async createReceipt(dto: CreateReceiptDto, userId: number) {
    this.assertItems(dto.items);
    const purchase = await this.prisma.purchase.findFirst({ where: this.prisma.withTenantWhere({ id: dto.purchaseId, deletedAt: null, status: { in: ['APPROVED', 'PARTIAL'] } }), include: { items: true } });
    if (!purchase) throw new NotFoundException('可入库采购单不存在');
    let total = new Prisma.Decimal(0);
    for (const item of dto.items) {
      const source = purchase.items.find((candidate) => candidate.skuId === item.skuId);
      if (!source || source.received + item.quantity > source.quantity) throw new BadRequestException('入库数量超过采购未入库数量');
      total = total.add(source.price.mul(item.quantity));
    }
    return this.prisma.purchaseReceipt.create({ data: this.prisma.withTenantData({ receiptNo: this.number('RK'), purchaseId: purchase.id, warehouseId: purchase.warehouseId, totalAmount: total, createdBy: userId, remark: dto.remark?.trim(), items: { create: dto.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity, price: purchase.items.find((source) => source.skuId === item.skuId)!.price })) } }) as any });
  }

  async confirmReceipt(id: number, userId: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const receipt = await tx.purchaseReceipt.findFirst({ where: { tenantId, id, deletedAt: null }, include: { items: true, purchase: { include: { items: true } } } });
      if (!receipt) throw new NotFoundException('入库单不存在');
      const claimed = await tx.purchaseReceipt.updateMany({ where: { tenantId, id, status: 'PENDING' }, data: { status: 'RECEIVED' } });
      if (claimed.count !== 1) throw new BadRequestException('入库单已处理，不能重复入库');
      for (const item of receipt.items) {
        const purchaseItem = receipt.purchase.items.find((source) => source.skuId === item.skuId);
        if (!purchaseItem) throw new BadRequestException('采购明细不匹配');
        const updated = await tx.purchaseItem.updateMany({ where: { tenantId, id: purchaseItem.id, received: { lte: purchaseItem.quantity - item.quantity } }, data: { received: { increment: item.quantity } } });
        if (updated.count !== 1) throw new BadRequestException('累计入库数量超过采购数量');
        await this.ledger.apply(tx, tenantId, { operationKey: `receipt:${id}:${item.id}`, type: 'IN_PURCHASE', skuId: item.skuId, warehouseId: receipt.warehouseId, quantity: item.quantity, unitCost: item.price, bizType: 'PURCHASE_RECEIPT', bizId: id, bizNo: receipt.receiptNo, createdBy: userId });
      }
      const remaining = await tx.purchaseItem.count({ where: { tenantId, purchaseId: receipt.purchaseId, received: { lt: tx.purchaseItem.fields.quantity } } as any });
      await tx.purchase.update({ where: { tenantId, id: receipt.purchaseId }, data: { status: remaining === 0 ? 'COMPLETED' : 'PARTIAL' } });
    });
    return { id, status: 'RECEIVED' };
  }

  async createReturn(dto: CreatePurchaseReturnDto, userId: number) {
    this.assertItems(dto.items);
    const receipt = await this.prisma.purchaseReceipt.findFirst({ where: this.prisma.withTenantWhere({ id: dto.receiptId, deletedAt: null, status: 'RECEIVED' }), include: { purchase: true, items: true, returns: { where: { status: { not: 'CANCELLED' } }, include: { items: true } } } });
    if (!receipt) throw new NotFoundException('已入库单不存在');
    let total = new Prisma.Decimal(0);
    for (const item of dto.items) {
      const received = receipt.items.find((source) => source.skuId === item.skuId);
      const returned = receipt.returns.flatMap((record) => record.items).filter((record) => record.skuId === item.skuId).reduce((sum, record) => sum + record.quantity, 0);
      if (!received || returned + item.quantity > received.quantity) throw new BadRequestException('退货数量超过可退数量');
      total = total.add(received.price.mul(item.quantity));
    }
    return this.prisma.purchaseReturn.create({ data: this.prisma.withTenantData({ returnNo: this.number('TH'), receiptId: receipt.id, supplierId: receipt.purchase.supplierId, warehouseId: receipt.warehouseId, totalAmount: total, createdBy: userId, remark: dto.remark?.trim(), items: { create: dto.items.map((item) => { const price = receipt.items.find((source) => source.skuId === item.skuId)!.price; return { skuId: item.skuId, quantity: item.quantity, price, amount: price.mul(item.quantity) }; }) } }) as any });
  }

  async approveReturn(id: number) { const changed = await this.prisma.purchaseReturn.updateMany({ where: this.prisma.withTenantWhere({ id, status: 'PENDING', deletedAt: null }), data: { status: 'APPROVED' } }); if (changed.count !== 1) throw new BadRequestException('只有待审核退货单可以审核'); return { id, status: 'APPROVED' }; }
  async completeReturn(id: number, userId: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const record = await tx.purchaseReturn.findFirst({ where: { tenantId, id, deletedAt: null }, include: { items: true } });
      if (!record) throw new NotFoundException('采购退货单不存在');
      const claimed = await tx.purchaseReturn.updateMany({ where: { tenantId, id, status: 'APPROVED' }, data: { status: 'COMPLETED' } });
      if (claimed.count !== 1) throw new BadRequestException('退货单已处理，不能重复出库');
      for (const item of record.items) await this.ledger.apply(tx, tenantId, { operationKey: `purchase-return:${id}:${item.id}`, type: 'OUT_PURCHASE_RETURN', skuId: item.skuId, warehouseId: record.warehouseId, quantity: -item.quantity, unitCost: item.price, bizType: 'PURCHASE_RETURN', bizId: id, bizNo: record.returnNo, createdBy: userId });
    });
    return { id, status: 'COMPLETED' };
  }

  async createTransfer(dto: CreateTransferDto, userId: number) {
    this.assertItems(dto.items); if (dto.fromId === dto.toId) throw new BadRequestException('调出和调入仓库不能相同');
    return this.prisma.transfer.create({ data: this.prisma.withTenantData({ transferNo: this.number('DB'), fromId: dto.fromId, toId: dto.toId, createdBy: userId, remark: dto.remark?.trim(), items: { create: dto.items.map((item) => ({ skuId: item.skuId, quantity: item.quantity })) } }) as any });
  }
  async transferOut(id: number, userId: number) { return this.processTransfer(id, 'OUT', userId); }
  async transferIn(id: number, userId: number) { return this.processTransfer(id, 'COMPLETED', userId); }
  private async processTransfer(id: number, next: 'OUT' | 'COMPLETED', userId: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const record = await tx.transfer.findFirst({ where: { tenantId, id, deletedAt: null }, include: { items: true } });
      if (!record) throw new NotFoundException('调拨单不存在');
      const expected = next === 'OUT' ? 'PENDING' : 'OUT';
      const changed = await tx.transfer.updateMany({ where: { tenantId, id, status: expected }, data: { status: next } });
      if (changed.count !== 1) throw new BadRequestException('调拨单状态已变化，不能重复处理');
      for (const item of record.items) await this.ledger.apply(tx, tenantId, { operationKey: `transfer:${next}:${id}:${item.id}`, type: next === 'OUT' ? 'OUT_TRANSFER' : 'IN_TRANSFER', skuId: item.skuId, warehouseId: next === 'OUT' ? record.fromId : record.toId, quantity: next === 'OUT' ? -item.quantity : item.quantity, bizType: 'TRANSFER', bizId: id, bizNo: record.transferNo, createdBy: userId });
    });
    return { id, status: next };
  }

  async createAdjustment(dto: CreateAdjustmentDto, userId: number) {
    this.assertItems(dto.items.map((item) => ({ ...item, quantity: Math.max(item.actualQty, 1) })));
    const items = await Promise.all(dto.items.map(async (item) => { const inventory = await this.prisma.inventory.findFirst({ where: this.prisma.withTenantWhere({ skuId: item.skuId, warehouseId: dto.warehouseId }) }); const bookQty = inventory?.quantity ?? 0; return { skuId: item.skuId, bookQty, actualQty: item.actualQty, diffQty: item.actualQty - bookQty }; }));
    return this.prisma.adjustment.create({ data: this.prisma.withTenantData({ adjustNo: this.number('TZ'), warehouseId: dto.warehouseId, createdBy: userId, remark: dto.remark?.trim(), items: { create: items } }) as any });
  }
  async approveAdjustment(id: number) { const changed = await this.prisma.adjustment.updateMany({ where: this.prisma.withTenantWhere({ id, status: 'PENDING', deletedAt: null }), data: { status: 'APPROVED' } }); if (changed.count !== 1) throw new BadRequestException('只有待审核盘点单可以审核'); return { id, status: 'APPROVED' }; }
  async completeAdjustment(id: number, userId: number) {
    const tenantId = this.prisma.requireTenantId();
    await this.prisma.runInSerializableTransaction(async (tx) => {
      const record = await tx.adjustment.findFirst({ where: { tenantId, id, deletedAt: null }, include: { items: true } });
      if (!record) throw new NotFoundException('盘点单不存在');
      const changed = await tx.adjustment.updateMany({ where: { tenantId, id, status: 'APPROVED' }, data: { status: 'COMPLETED' } });
      if (changed.count !== 1) throw new BadRequestException('盘点单已处理，不能重复完成');
      for (const item of record.items) {
        const inventory = await tx.inventory.findFirst({ where: { tenantId, skuId: item.skuId, warehouseId: record.warehouseId } });
        const diff = item.actualQty - (inventory?.quantity ?? 0); if (diff === 0) continue;
        await this.ledger.apply(tx, tenantId, { operationKey: `adjustment:${id}:${item.id}`, type: diff > 0 ? 'IN_ADJUST' : 'OUT_ADJUST', skuId: item.skuId, warehouseId: record.warehouseId, quantity: diff, bizType: 'ADJUSTMENT', bizId: id, bizNo: record.adjustNo, createdBy: userId });
      }
    });
    return { id, status: 'COMPLETED' };
  }

  private assertItems(items: Array<{ skuId: number; quantity: number }>) {
    if (!items.length) throw new BadRequestException('单据至少包含一个明细');
    if (new Set(items.map((item) => item.skuId)).size !== items.length) throw new BadRequestException('同一 SKU 不能重复出现');
  }
  private number(prefix: string) { return `${prefix}${new Date().toISOString().slice(0, 10).replaceAll('-', '')}${randomBytes(6).toString('hex').toUpperCase()}`; }
}
