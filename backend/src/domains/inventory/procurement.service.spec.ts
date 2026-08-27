import { ProcurementService } from './procurement.service';

describe('ProcurementService transactional stock chains', () => {
  function harness() {
    const tx: any = {
      purchaseReceipt: { findFirst: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      purchaseItem: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), count: jest.fn().mockResolvedValue(0), fields: { quantity: {} } },
      purchase: { update: jest.fn() },
      purchaseReturn: { findFirst: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      transfer: { findFirst: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      adjustment: { findFirst: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      inventory: { findFirst: jest.fn().mockResolvedValue({ id: 1, quantity: 8, locked: 0 }) },
    };
    const prisma: any = {
      requireTenantId: jest.fn(() => 7),
      runInSerializableTransaction: jest.fn(async (callback) => callback(tx)),
    };
    const ledger = { apply: jest.fn().mockResolvedValue({ id: 1 }) };
    return { service: new ProcurementService(prisma, ledger as any), prisma, tx, ledger };
  }

  it('confirms purchase receipt once and updates stock, weighted-cost input, and received quantity atomically', async () => {
    const { service, prisma, tx, ledger } = harness();
    tx.purchaseReceipt.findFirst.mockResolvedValue({ id: 10, receiptNo: 'RK1', warehouseId: 3, purchaseId: 20, items: [{ id: 30, skuId: 4, quantity: 5, price: 12 }], purchase: { items: [{ id: 40, skuId: 4, quantity: 5, received: 0 }] } });
    await service.confirmReceipt(10, 9);
    expect(prisma.runInSerializableTransaction).toHaveBeenCalledTimes(1);
    expect(tx.purchaseReceipt.updateMany).toHaveBeenCalledWith({ where: { tenantId: 7, id: 10, status: 'PENDING' }, data: { status: 'RECEIVED' } });
    expect(tx.purchaseItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { received: { increment: 5 } } }));
    expect(ledger.apply).toHaveBeenCalledWith(tx, 7, expect.objectContaining({ type: 'IN_PURCHASE', quantity: 5, unitCost: 12, operationKey: 'receipt:10:30' }));
  });

  it('rejects a concurrent duplicate receipt before touching stock', async () => {
    const { service, tx, ledger } = harness();
    tx.purchaseReceipt.findFirst.mockResolvedValue({ id: 10, items: [], purchase: { items: [] } });
    tx.purchaseReceipt.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.confirmReceipt(10, 9)).rejects.toThrow('不能重复入库');
    expect(ledger.apply).not.toHaveBeenCalled();
  });

  it('completes purchase return with a single conditional claim and outbound ledger movement', async () => {
    const { service, tx, ledger } = harness();
    tx.purchaseReturn.findFirst.mockResolvedValue({ id: 11, returnNo: 'TH1', warehouseId: 3, items: [{ id: 31, skuId: 4, quantity: 2, price: 12 }] });
    await service.completeReturn(11, 9);
    expect(tx.purchaseReturn.updateMany).toHaveBeenCalledWith({ where: { tenantId: 7, id: 11, status: 'APPROVED' }, data: { status: 'COMPLETED' } });
    expect(ledger.apply).toHaveBeenCalledWith(tx, 7, expect.objectContaining({ type: 'OUT_PURCHASE_RETURN', quantity: -2, operationKey: 'purchase-return:11:31' }));
  });

  it('moves transfer stock out and in as two independently idempotent serializable steps', async () => {
    const { service, prisma, tx, ledger } = harness();
    tx.transfer.findFirst.mockResolvedValue({ id: 12, transferNo: 'DB1', fromId: 3, toId: 5, items: [{ id: 32, skuId: 4, quantity: 2 }] });
    await service.transferOut(12, 9); await service.transferIn(12, 9);
    expect(prisma.runInSerializableTransaction).toHaveBeenCalledTimes(2);
    expect(ledger.apply).toHaveBeenNthCalledWith(1, tx, 7, expect.objectContaining({ type: 'OUT_TRANSFER', warehouseId: 3, quantity: -2 }));
    expect(ledger.apply).toHaveBeenNthCalledWith(2, tx, 7, expect.objectContaining({ type: 'IN_TRANSFER', warehouseId: 5, quantity: 2 }));
  });

  it('recomputes adjustment delta inside the completing transaction', async () => {
    const { service, tx, ledger } = harness();
    tx.adjustment.findFirst.mockResolvedValue({ id: 13, adjustNo: 'TZ1', warehouseId: 3, items: [{ id: 33, skuId: 4, actualQty: 5 }] });
    await service.completeAdjustment(13, 9);
    expect(tx.inventory.findFirst).toHaveBeenCalledWith({ where: { tenantId: 7, skuId: 4, warehouseId: 3 } });
    expect(ledger.apply).toHaveBeenCalledWith(tx, 7, expect.objectContaining({ type: 'OUT_ADJUST', quantity: -3, operationKey: 'adjustment:13:33' }));
  });
});
