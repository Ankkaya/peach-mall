import { CatalogService } from './catalog.service';

describe('CatalogService business product projections', () => {
  function createService() {
    const product = {
      findFirst: jest.fn().mockResolvedValue({ id: 7, name: '共享商品', mallEnabled: false }),
      update: jest.fn().mockResolvedValue({ id: 7 }),
    };
    const productMallInfo = { upsert: jest.fn().mockResolvedValue({ productId: 7 }) };
    const prisma = {
      product,
      productMallInfo,
      withTenantWhere: (where: unknown) => where,
      withTenantData: (data: object) => ({ tenantId: 1, ...data }),
      requireTenantId: () => 1,
    };
    return { service: new CatalogService(prisma as any), product, productMallInfo };
  }

  it('publishes existing master data without creating a duplicate product', async () => {
    const { service, product, productMallInfo } = createService();
    await service.publishMallProduct(7, { name: '商城标题' });
    expect(product.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { mallEnabled: true } });
    expect(productMallInfo.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { tenantId: 1, productId: 7, name: '商城标题' },
      update: { name: '商城标题' },
    }));
  });

  it('updates only the mall projection when editing a mall product', async () => {
    const { service, product, productMallInfo } = createService();
    await service.updateMallProduct(7, { description: '新的商城卖点' });
    expect(product.update).not.toHaveBeenCalled();
    expect(productMallInfo.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { description: '新的商城卖点' },
    }));
  });
});
