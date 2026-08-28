import { PlatformSettingsService, DEFAULT_PLATFORM_APPEARANCE } from './platform-settings.service';

describe('PlatformSettingsService', () => {
  function createService(value?: unknown) {
    const platformSetting = {
      findUnique: jest.fn().mockResolvedValue(value === undefined ? null : { value }),
      upsert: jest.fn().mockResolvedValue(undefined),
    };
    return {
      service: new PlatformSettingsService({ platformSetting } as any),
      platformSetting,
    };
  }

  it('returns a safe default when no platform appearance has been configured', async () => {
    const { service } = createService();
    await expect(service.getAppearance()).resolves.toEqual(DEFAULT_PLATFORM_APPEARANCE);
  });

  it('normalizes persisted values and keeps the public contract bounded', async () => {
    const { service } = createService({
      navigationMode: 'all',
      themeColor: '#abcdef',
      fontSize: 99,
      density: 'compact',
      dialogStyle: 'drawer',
      borderRadius: -1,
    });
    await expect(service.getAppearance()).resolves.toEqual({
      navigationMode: 'all',
      themeColor: '#ABCDEF',
      fontSize: 18,
      density: 'compact',
      dialogStyle: 'drawer',
      borderRadius: 2,
    });
  });

  it('persists normalized appearance as JSON', async () => {
    const { service, platformSetting } = createService();
    const value = await service.updateAppearance({
      navigationMode: 'module',
      themeColor: '#18a058',
      fontSize: 14,
      density: 'comfortable',
      dialogStyle: 'adaptive',
      borderRadius: 8,
    });
    expect(value.themeColor).toBe('#18A058');
    expect(platformSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'appearance' },
      update: expect.objectContaining({ value }),
    }));
  });
});
