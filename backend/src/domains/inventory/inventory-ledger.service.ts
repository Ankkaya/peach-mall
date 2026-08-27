import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantPrismaTransactionClient } from '@/infrastructure/prisma/tenant-prisma.service';

export interface InventoryMovement {
  operationKey: string;
  type: 'IN_PURCHASE' | 'IN_SALE_RETURN' | 'IN_TRANSFER' | 'IN_ADJUST' | 'OUT_SALE' | 'OUT_PURCHASE_RETURN' | 'OUT_TRANSFER' | 'OUT_ADJUST';
  skuId: number;
  warehouseId: number;
  quantity: number;
  bizType: string;
  bizId: number;
  bizNo: string;
  createdBy?: number;
  unitCost?: number | Prisma.Decimal;
  remark?: string;
}

@Injectable()
export class InventoryLedgerService {
  async reserve(tx: TenantPrismaTransactionClient, tenantId: number, skuId: number, warehouseId: number, quantity: number) {
    const inventory = await tx.inventory.findFirst({ where: { tenantId, skuId, warehouseId } });
    if (!inventory || inventory.available < quantity) throw new BadRequestException('可用库存不足');
    const changed = await tx.inventory.updateMany({
      where: { tenantId, id: inventory.id, quantity: inventory.quantity, locked: inventory.locked, available: { gte: quantity } },
      data: { locked: { increment: quantity }, available: { decrement: quantity } },
    });
    if (changed.count !== 1) throw new BadRequestException('库存已被并发占用，请重试');
  }

  async release(tx: TenantPrismaTransactionClient, tenantId: number, skuId: number, warehouseId: number, quantity: number) {
    const inventory = await tx.inventory.findFirst({ where: { tenantId, skuId, warehouseId } });
    if (!inventory || inventory.locked < quantity) throw new BadRequestException('锁定库存不足');
    const changed = await tx.inventory.updateMany({
      where: { tenantId, id: inventory.id, locked: { gte: quantity } },
      data: { locked: { decrement: quantity }, available: { increment: quantity } },
    });
    if (changed.count !== 1) throw new BadRequestException('锁定库存已被并发修改，请重试');
  }

  async apply(tx: TenantPrismaTransactionClient, tenantId: number, movement: InventoryMovement) {
    if (!Number.isInteger(movement.quantity) || movement.quantity === 0) {
      throw new BadRequestException('库存变动数量必须是非零整数');
    }
    const duplicate = await tx.inventoryLog.findFirst({ where: { tenantId, operationKey: movement.operationKey } });
    if (duplicate) return duplicate;

    const current = await tx.inventory.findFirst({ where: { tenantId, skuId: movement.skuId, warehouseId: movement.warehouseId } });
    const before = current?.quantity ?? 0;
    const after = before + movement.quantity;
    const locked = current?.locked ?? 0;
    if (after < 0 || after < locked) throw new BadRequestException('库存不足或调整后低于锁定库存');

    if (current) {
      const changed = await tx.inventory.updateMany({
        where: { tenantId, id: current.id, quantity: before, locked },
        data: { quantity: after, available: after - locked },
      });
      if (changed.count !== 1) throw new BadRequestException('库存已被并发修改，请重试');
    } else {
      if (movement.quantity < 0) throw new BadRequestException('库存不足');
      await tx.inventory.create({
        data: { tenantId, skuId: movement.skuId, warehouseId: movement.warehouseId, quantity: after, available: after, locked: 0 },
      });
    }

    const unitCost = movement.unitCost === undefined ? undefined : new Prisma.Decimal(movement.unitCost);
    if (movement.quantity > 0 && unitCost !== undefined && ['IN_PURCHASE', 'IN_SALE_RETURN'].includes(movement.type)) {
      const sku = await tx.productSku.findFirst({ where: { tenantId, id: movement.skuId } });
      if (!sku) throw new BadRequestException('SKU 不存在');
      const totalBefore = await tx.inventory.aggregate({ where: { tenantId, skuId: movement.skuId }, _sum: { quantity: true } });
      const totalAfter = totalBefore._sum.quantity ?? after;
      const totalPrior = totalAfter - movement.quantity;
      const nextCost = totalAfter === 0
        ? unitCost
        : sku.costPrice.mul(totalPrior).add(unitCost.mul(movement.quantity)).div(totalAfter);
      await tx.productSku.update({ where: { tenantId, id: movement.skuId }, data: { costPrice: nextCost } });
    }

    return tx.inventoryLog.create({
      data: {
        tenantId, operationKey: movement.operationKey, type: movement.type,
        skuId: movement.skuId, warehouseId: movement.warehouseId,
        quantity: movement.quantity, before, after, unitCost,
        costAmount: unitCost?.mul(movement.quantity), bizType: movement.bizType,
        bizId: movement.bizId, bizNo: movement.bizNo, createdBy: movement.createdBy,
        remark: movement.remark,
      },
    });
  }
}
