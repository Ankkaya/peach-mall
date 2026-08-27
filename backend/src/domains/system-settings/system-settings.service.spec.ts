import { BadRequestException } from '@nestjs/common';
import {
  OBSERVABILITY_GRAFANA_DASHBOARD_UIDS,
  SystemSettingsService,
} from './system-settings.service';

describe('SystemSettingsService observability links', () => {
  const saved = {
    id: 1,
    key: 'observability.grafana-links',
    category: 'observability',
    name: 'Grafana links',
    description: null,
    value: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const prisma = {
    requireTenantId: jest.fn(() => 7),
    withTenantWhere: jest.fn((where) => ({ ...where, tenantId: 7 })),
    systemSetting: {
      upsert: jest.fn(async ({ create }) => ({ ...saved, ...create })),
      findFirst: jest.fn(),
    },
  };
  const service = new SystemSettingsService(prisma as any);

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.GRAFANA_PUBLIC_ALLOWED_ORIGINS = 'https://grafana.example.com';
  });

  const dto = (baseUrl: string, dashboards: Record<string, string> = { ...OBSERVABILITY_GRAFANA_DASHBOARD_UIDS }) => ({
    key: 'observability.grafana-links',
    category: 'observability',
    name: 'Grafana observability links',
    value: { baseUrl, dashboards },
  });

  it('accepts only the same-origin path or an HTTPS allowlisted public origin', async () => {
    await expect(service.upsert(dto('/grafana/'))).resolves.toBeDefined();
    await expect(service.upsert(dto('https://grafana.example.com/grafana/'))).resolves.toBeDefined();
    expect(prisma.systemSetting.upsert).toHaveBeenLastCalledWith(expect.objectContaining({
      update: expect.objectContaining({
        value: {
          baseUrl: 'https://grafana.example.com/grafana/',
          dashboards: OBSERVABILITY_GRAFANA_DASHBOARD_UIDS,
        },
      }),
    }));
  });

  it.each([
    'javascript:alert(1)',
    'https://evil.example/grafana/',
    'https://user:secret@grafana.example.com/grafana/',
    'https://grafana.example.com/grafana/?rowUrl=https://evil.example',
    'http://grafana.example.com/grafana/',
  ])('rejects an unsafe or non-allowlisted base: %s', async (baseUrl) => {
    await expect(service.upsert(dto(baseUrl))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects mutable dashboard UIDs and unexpected row-derived fields', async () => {
    await expect(service.upsert(dto('/grafana/', {
      ...OBSERVABILITY_GRAFANA_DASHBOARD_UIDS,
      applicationErrors: 'javascript:alert(1)',
    }))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.upsert({ ...dto('/grafana/'), value: { ...dto('/grafana/').value, rowUrl: 'https://evil.example' } }))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([null, []])('returns BadRequest for a non-object setting value: %p', async (value) => {
    await expect(service.upsert({ ...dto('/grafana/'), value } as any))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects provider secrets in ordinary settings and resolves the tenant deployment secret', async () => {
    await expect(service.upsert({
      key: 'mini-program.auth',
      category: 'mini-program',
      name: '微信',
      value: { wechatAppId: 'wx-7', wechatAppSecret: 'must-not-persist' },
    })).rejects.toThrow('微信密钥必须通过部署密钥环境变量注入');

    prisma.systemSetting.findFirst.mockResolvedValue({ value: { wechatAppId: 'wx-7' } });
    process.env.WECHAT_APP_SECRET_TENANT_7 = 'tenant-secret';
    await expect(service.getMiniProgramAuthSetting()).resolves.toEqual({
      wechatAppId: 'wx-7',
      wechatAppSecret: 'tenant-secret',
    });
    delete process.env.WECHAT_APP_SECRET_TENANT_7;
  });
});
