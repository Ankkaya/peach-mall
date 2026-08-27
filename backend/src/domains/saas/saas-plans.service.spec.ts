import { SaasPlansService } from './saas-plans.service';

describe('SaasPlansService', () => {
  function createService() {
    const saasPlan = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({
        id: 1,
        ...data,
        storageLimitBytes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    };
    const saasPlanMenuGrant = {
      createMany: jest.fn().mockResolvedValue({ count: 2 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      findMany: jest.fn().mockResolvedValue([]),
    };
    const prisma = {
      saasPlan,
      saasPlanMenuGrant,
      systemMenu: {
        findMany: jest.fn().mockResolvedValue([
          { id: 10, parentId: null, defaultGranted: false },
          { id: 11, parentId: 10, defaultGranted: true },
          { id: 12, parentId: 10, defaultGranted: false },
        ]),
      },
      runInTransaction: jest.fn((callback) => callback({ saasPlan, saasPlanMenuGrant })),
    };
    const service = new SaasPlansService(prisma as any);

    return { service, prisma };
  }

  it('generates a plan code when create payload omits code', async () => {
    const { service, prisma } = createService();

    await service.create({
      name: '专业版',
      priceCents: 9900,
      durationDays: 365,
    } as any);

    expect(prisma.saasPlan.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        code: expect.stringMatching(/^plan_[a-z0-9]{8}$/),
      }),
    });
  });

  it('does not persist removed billing cycle or feature flag fields', async () => {
    const { service, prisma } = createService();

    await service.create({
      name: '试用套餐',
      priceCents: 0,
      durationDays: 14,
      billingCycle: 'monthly',
      featureFlags: { beta: true },
    } as any);

    expect(prisma.saasPlan.create).toHaveBeenCalledWith({
      data: expect.not.objectContaining({
        billingCycle: expect.anything(),
        featureFlags: expect.anything(),
      }),
    });
  });

  it('stores only the selected active menu closure as the plan feature ceiling', async () => {
    const { service, prisma } = createService();

    const plan = await service.create({
      name: '受限套餐',
      durationDays: 30,
      menuIds: [12],
    });

    expect(prisma.saasPlanMenuGrant.createMany).toHaveBeenCalledWith({
      data: [
        { planId: 1, systemMenuId: 10 },
        { planId: 1, systemMenuId: 12 },
      ],
      skipDuplicates: true,
    });
    expect(plan).toEqual(expect.objectContaining({ menuIds: [10, 12] }));
  });

  it('rejects inactive or unknown menu IDs before creating a plan', async () => {
    const { service, prisma } = createService();

    await expect(service.create({
      name: '非法套餐',
      durationDays: 30,
      menuIds: [999],
    })).rejects.toThrow('不存在或已停用');
    expect(prisma.saasPlan.create).not.toHaveBeenCalled();
  });
});
