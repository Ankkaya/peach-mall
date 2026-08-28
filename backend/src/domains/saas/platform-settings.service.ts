import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';
import { UpdatePlatformAppearanceDto } from './dto/update-platform-appearance.dto';

export const PLATFORM_APPEARANCE_KEY = 'appearance';

export const DEFAULT_PLATFORM_APPEARANCE: UpdatePlatformAppearanceDto = {
  navigationMode: 'module',
  themeColor: '#18A058',
  fontSize: 14,
  density: 'comfortable',
  dialogStyle: 'adaptive',
  borderRadius: 8,
};

@Injectable()
export class PlatformSettingsService {
  constructor(private readonly prisma: PlatformPrismaService) {}

  async getAppearance(): Promise<UpdatePlatformAppearanceDto> {
    const setting = await this.prisma.platformSetting.findUnique({
      where: { key: PLATFORM_APPEARANCE_KEY },
    });
    return this.normalizeAppearance(setting?.value);
  }

  async updateAppearance(dto: UpdatePlatformAppearanceDto) {
    const value = this.normalizeAppearance(dto);
    const persistedValue: Prisma.InputJsonObject = {
      navigationMode: value.navigationMode,
      themeColor: value.themeColor,
      fontSize: value.fontSize,
      density: value.density,
      dialogStyle: value.dialogStyle,
      borderRadius: value.borderRadius,
    };
    await this.prisma.platformSetting.upsert({
      where: { key: PLATFORM_APPEARANCE_KEY },
      update: { name: '后台基础配置', value: persistedValue, description: '租户后台导航和视觉规范' },
      create: { key: PLATFORM_APPEARANCE_KEY, name: '后台基础配置', value: persistedValue, description: '租户后台导航和视觉规范' },
    });
    return value;
  }

  private normalizeAppearance(value: unknown): UpdatePlatformAppearanceDto {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ...DEFAULT_PLATFORM_APPEARANCE };
    }
    const candidate = value as Partial<UpdatePlatformAppearanceDto>;
    return {
      navigationMode: candidate.navigationMode === 'all' ? 'all' : 'module',
      themeColor: /^#[\da-f]{6}$/i.test(String(candidate.themeColor || ''))
        ? String(candidate.themeColor).toUpperCase()
        : DEFAULT_PLATFORM_APPEARANCE.themeColor,
      fontSize: this.clampNumber(candidate.fontSize, 12, 18, DEFAULT_PLATFORM_APPEARANCE.fontSize),
      density: ['compact', 'comfortable', 'spacious'].includes(String(candidate.density))
        ? candidate.density!
        : DEFAULT_PLATFORM_APPEARANCE.density,
      dialogStyle: ['adaptive', 'modal', 'drawer'].includes(String(candidate.dialogStyle))
        ? candidate.dialogStyle!
        : DEFAULT_PLATFORM_APPEARANCE.dialogStyle,
      borderRadius: this.clampNumber(candidate.borderRadius, 2, 16, DEFAULT_PLATFORM_APPEARANCE.borderRadius),
    };
  }

  private clampNumber(value: unknown, min: number, max: number, fallback: number) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  }
}
