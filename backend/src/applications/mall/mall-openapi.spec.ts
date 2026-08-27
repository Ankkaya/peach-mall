import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('mall OpenAPI coverage', () => {
  const main = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
  const document = JSON.parse(
    readFileSync(join(process.cwd(), '../mobile/src/api/openapi.mall.json'), 'utf8'),
  );

  it.each(['CatalogModule', 'InventoryModule', 'FulfillmentModule', 'MallModule'])(
    'includes %s in the generated Swagger document',
    (moduleName) => {
      const includeBlock = main.match(/include:\s*\[([\s\S]*?)\n\s*\],\n\s*deepScanRoutes/)?.[1] ?? '';
      expect(includeBlock).toMatch(new RegExp(`\\b${moduleName}\\b`));
    },
  );

  it('publishes an application/json response schema for all 37 Customer operations', () => {
    const operations = Object.values(document.paths)
      .flatMap((path: any) => Object.values(path))
      .filter((operation: any) => operation.operationId?.startsWith('MallController_'));
    expect(operations).toHaveLength(37);
    for (const operation of operations as any[]) {
      const success = operation.responses['200'] ?? operation.responses['201'];
      expect(success?.content?.['application/json']?.schema).toBeDefined();
    }
  });

  it('keeps payment, coupon, balance and review response fields in the generated contract', () => {
    expect(responseSchema('MallController_payOrder').properties).toEqual(expect.objectContaining({
      payment: expect.objectContaining({
        properties: expect.objectContaining({ amount: expect.any(Object), method: expect.any(Object), status: expect.any(Object) }),
      }),
      payParameters: expect.objectContaining({
        properties: expect.objectContaining({ package: expect.any(Object), paySign: expect.any(Object) }),
      }),
    }));
    expect(responseSchema('MallController_claim').properties).toEqual(expect.objectContaining({
      couponId: expect.any(Object), customerId: expect.any(Object), status: expect.any(Object), validTo: expect.any(Object),
    }));
    expect(responseSchema('MallController_balance').properties).toEqual(expect.objectContaining({
      availableBalance: expect.any(Object), frozenBalance: expect.any(Object), totalConsumed: expect.any(Object), status: expect.any(Object),
    }));
    expect(responseSchema('MallController_review').properties).toEqual(expect.objectContaining({
      orderItemId: expect.any(Object), productId: expect.any(Object), rating: expect.any(Object), status: expect.any(Object),
    }));
    expect(responseSchema('MallController_recharge').properties).toEqual(expect.objectContaining({
      amount: expect.any(Object), bonusAmount: expect.any(Object), prepayId: expect.any(Object), payParameters: expect.any(Object),
    }));
    const options = responseSchema('MallController_rechargeOptions');
    expect(options.properties.packages.items.properties.activities.items.properties).toEqual(expect.objectContaining({
      id: expect.any(Object), bonusAmount: expect.any(Object), firstRechargeOnly: expect.any(Object),
    }));
  });

  function responseSchema(operationId: string): any {
    for (const path of Object.values(document.paths) as any[]) {
      for (const operation of Object.values(path) as any[]) {
        if (operation.operationId !== operationId) continue;
        const success = operation.responses['200'] ?? operation.responses['201'];
        return success.content['application/json'].schema;
      }
    }
    throw new Error(`OpenAPI operation not found: ${operationId}`);
  }
});
