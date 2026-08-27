import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TENANT_SCOPED_MODELS } from './tenant-prisma.extension';
import { TENANT_RELATION_POLICY_MODELS } from './tenant-relation-policy';

const MODELS = ['Inventory','InventoryLog','Purchase','PurchaseItem','PurchaseReceipt','PurchaseReceiptItem','PurchaseReturn','PurchaseReturnItem','Transfer','TransferItem','Adjustment','AdjustmentItem'] as const;

describe('inventory and procurement tenant schema', () => {
  const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
  const migration = readFileSync(join(process.cwd(), 'prisma/migrations/20260826040000_add_inventory_and_procurement/migration.sql'), 'utf8');
  it.each(MODELS)('%s is tenant scoped including detail and ledger tables', (model) => {
    const block = schema.match(new RegExp(`model\\s+${model}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
    expect(block).toMatch(/tenantId\s+Int\b/); expect(block).toContain('@@unique([tenantId, id])');
    expect(TENANT_SCOPED_MODELS).toContain(model); expect(TENANT_RELATION_POLICY_MODELS).toContain(model);
    expect(migration).toContain(`CREATE TABLE "${model}"`);
  });
  it('enforces non-negative balanced inventory and immutable idempotent ledger keys', () => {
    expect(migration).toContain('Inventory_non_negative_check');
    expect(migration).toContain('Inventory_balance_check');
    expect(migration).toContain('InventoryLog_balance_check');
    expect(migration).toContain('InventoryLog_tenantId_operationKey_key');
  });
  it('uses composite tenant foreign keys for every document relation', () => {
    for (const relation of ['Inventory_tenantId_skuId_fkey','PurchaseItem_tenantId_purchaseId_fkey','PurchaseReceiptItem_tenantId_receiptId_fkey','PurchaseReturnItem_tenantId_returnId_fkey','TransferItem_tenantId_transferId_fkey','AdjustmentItem_tenantId_adjustmentId_fkey']) {
      expect(migration).toMatch(new RegExp(`${relation}[\\s\\S]*?FOREIGN KEY\\(\\"tenantId\\"`));
    }
  });
});
