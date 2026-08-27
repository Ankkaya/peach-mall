import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MANAGEMENT_OPERATION_COUNT } from './management-response.schemas';

describe('management business OpenAPI coverage', () => {
  const document = JSON.parse(
    readFileSync(join(process.cwd(), '../frontend/src/api/openapi.management.json'), 'utf8'),
  );
  const operations = Object.values(document.paths)
    .flatMap((path: any) => Object.values(path))
    .filter((operation: any) => /^(Catalog|Inventory|Fulfillment|MallAdmin)Controller_/.test(operation.operationId));

  it('publishes an application/json success schema for all management business operations', () => {
    expect(MANAGEMENT_OPERATION_COUNT).toBe(114);
    expect(operations).toHaveLength(MANAGEMENT_OPERATION_COUNT);
    for (const operation of operations as any[]) {
      const success = operation.responses['200'] ?? operation.responses['201'];
      expect(success?.content?.['application/json']?.schema).toBeDefined();
    }
  });

  it('fixes critical catalog, inventory, procurement, fulfillment and printing response fields', () => {
    expect(itemSchema('CatalogController_listProducts').properties).toEqual(expect.objectContaining({
      id: expect.any(Object), spuCode: expect.any(Object), categoryId: expect.any(Object), skus: expect.any(Object), mallInfo: expect.any(Object),
    }));
    expect(itemSchema('InventoryController_inventories').properties).toEqual(expect.objectContaining({
      skuId: expect.any(Object), warehouseId: expect.any(Object), quantity: expect.any(Object), locked: expect.any(Object), available: expect.any(Object),
    }));
    expect(itemSchema('InventoryController_purchases').properties).toEqual(expect.objectContaining({
      orderNo: expect.any(Object), supplierId: expect.any(Object), warehouseId: expect.any(Object), status: expect.any(Object), items: expect.any(Object),
    }));
    expect(itemSchema('FulfillmentController_orders').properties).toEqual(expect.objectContaining({
      orderNo: expect.any(Object), customerId: expect.any(Object), payable: expect.any(Object), payStatus: expect.any(Object), shipStatus: expect.any(Object),
    }));
    expect(itemSchema('FulfillmentController_payments').properties).toEqual(expect.objectContaining({
      bizType: expect.any(Object), amount: expect.any(Object), method: expect.any(Object), status: expect.any(Object), outTradeNo: expect.any(Object), refunds: expect.any(Object),
    }));
    expect(itemSchema('FulfillmentController_configs').properties).toEqual(expect.objectContaining({
      templateId: expect.any(Object), printerId: expect.any(Object), copies: expect.any(Object), orientation: expect.any(Object), isEnabled: expect.any(Object),
    }));
    expect(itemSchema('MallAdminController_exchangeCodes').properties).toEqual(expect.objectContaining({
      couponId: expect.any(Object), code: expect.any(Object), status: expect.any(Object), expiresAt: expect.any(Object),
    }));
    expect(itemSchema('MallAdminController_balances').properties).toEqual(expect.objectContaining({
      customerId: expect.any(Object), availableBalance: expect.any(Object), frozenBalance: expect.any(Object), status: expect.any(Object),
    }));
    expect(itemSchema('MallAdminController_rechargeOrders').properties).toEqual(expect.objectContaining({
      rechargeNo: expect.any(Object), customerId: expect.any(Object), amount: expect.any(Object), bonusAmount: expect.any(Object), status: expect.any(Object),
    }));
    expect(itemSchema('MallAdminController_packages').properties).toEqual(expect.objectContaining({
      rechargeAmount: expect.any(Object), bonusAmount: expect.any(Object), tag: expect.any(Object), description: expect.any(Object), activities: expect.any(Object),
    }));
    expect(itemSchema('MallAdminController_activities').properties).toEqual(expect.objectContaining({
      bonusAmount: expect.any(Object), firstRechargeOnly: expect.any(Object), startTime: expect.any(Object), endTime: expect.any(Object),
    }));
    expect(itemSchema('MallAdminController_reviews').properties).toEqual(expect.objectContaining({
      productId: expect.any(Object), customerId: expect.any(Object), rating: expect.any(Object), status: expect.any(Object), replyContent: expect.any(Object),
    }));
  });

  function responseSchema(operationId: string): any {
    const operation = operations.find((candidate: any) => candidate.operationId === operationId) as any;
    if (!operation) throw new Error(`OpenAPI operation not found: ${operationId}`);
    return (operation.responses['200'] ?? operation.responses['201']).content['application/json'].schema;
  }

  function itemSchema(operationId: string): any {
    const schema = responseSchema(operationId);
    if (schema.properties?.list?.items) return schema.properties.list.items;
    if (schema.items) return schema.items;
    return schema;
  }
});
