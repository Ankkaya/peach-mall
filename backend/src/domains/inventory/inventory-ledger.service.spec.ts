import { InventoryLedgerService } from './inventory-ledger.service';

describe('InventoryLedgerService', () => {
  const service = new InventoryLedgerService();
  function tx(overrides: Record<string, unknown> = {}) {
    return {
      inventoryLog: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(async ({ data }) => data) },
      inventory: {
        findFirst: jest.fn().mockResolvedValue({ id: 1, quantity: 10, locked: 2 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn(),
        aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: 15 } }),
      },
      productSku: { findFirst: jest.fn().mockResolvedValue({ costPrice: { mul: (n: number) => ({ add: (v: any) => ({ div: (d: number) => (10 * n + Number(v)) / d }) }) } }), update: jest.fn() },
      ...overrides,
    } as any;
  }
  const movement = { operationKey: 'op-1', type: 'OUT_TRANSFER' as const, skuId: 2, warehouseId: 3, quantity: -4, bizType: 'TRANSFER', bizId: 5, bizNo: 'DB1' };

  it('rejects a movement that would make stock negative or lower than locked stock', async () => {
    const client = tx();
    await expect(service.apply(client, 7, { ...movement, quantity: -9 })).rejects.toThrow('库存不足');
    expect(client.inventory.updateMany).not.toHaveBeenCalled();
    expect(client.inventoryLog.create).not.toHaveBeenCalled();
  });

  it('uses a conditional update to reject a concurrent lost update', async () => {
    const client = tx(); client.inventory.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.apply(client, 7, movement)).rejects.toThrow('并发修改');
    expect(client.inventory.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 7, quantity: 10, locked: 2 }) }));
  });

  it('is idempotent for an already recorded operation key', async () => {
    const duplicate = { id: 99, operationKey: 'op-1' }; const client = tx();
    client.inventoryLog.findFirst.mockResolvedValueOnce(duplicate);
    await expect(service.apply(client, 7, movement)).resolves.toBe(duplicate);
    expect(client.inventory.updateMany).not.toHaveBeenCalled();
  });

  it('writes a balanced before/after ledger entry in the same mutation', async () => {
    const client = tx();
    const result = await service.apply(client, 7, movement);
    expect(client.inventory.updateMany).toHaveBeenCalledWith({ where: { tenantId: 7, id: 1, quantity: 10, locked: 2 }, data: { quantity: 6, available: 4 } });
    expect(result).toEqual(expect.objectContaining({ tenantId: 7, quantity: -4, before: 10, after: 6, operationKey: 'op-1' }));
  });
});
