import { BadRequestException, Injectable } from '@nestjs/common';
import { TenantPrismaService } from '@/infrastructure/prisma/tenant-prisma.service';
import { UpsertSystemSettingDto } from './dto/upsert-system-setting.dto';
import { SystemSettingVo } from './vo/system-setting.vo';

export interface MiniProgramAuthSetting {
  wechatAppId: string;
  wechatAppSecret: string;
}

export interface WechatPaySetting {
  mchId: string;
  mchSerialNo: string;
  apiV3Key: string;
  notifyUrl: string;
  refundNotifyUrl: string;
  privateKey: string;
  platformPublicKey: string;
  platformCertPath: string;
}

export const OBSERVABILITY_GRAFANA_DASHBOARD_UIDS = Object.freeze({
  platformOverview: 'platform-overview',
  apiPerformance: 'api-performance',
  applicationErrors: 'application-errors',
  auditReliability: 'audit-reliability',
  jobsAlerts: 'jobs-alerts',
  infrastructure: 'infrastructure',
});

export interface ObservabilityGrafanaLinksSetting {
  baseUrl: string;
  dashboards: typeof OBSERVABILITY_GRAFANA_DASHBOARD_UIDS;
}

const DEFAULT_MINI_PROGRAM_AUTH_SETTING: MiniProgramAuthSetting = {
  wechatAppId: '',
  wechatAppSecret: '',
};

const DEFAULT_WECHAT_PAY_SETTING: WechatPaySetting = {
  mchId: '',
  mchSerialNo: '',
  apiV3Key: '',
  notifyUrl: '',
  refundNotifyUrl: '',
  privateKey: '',
  platformPublicKey: '',
  platformCertPath: '',
};

@Injectable()
export class SystemSettingsService {
  constructor(private readonly prisma: TenantPrismaService) {}

  async findAll() {
    const list = await this.prisma.systemSetting.findMany({
      where: this.prisma.withTenantWhere(),
      orderBy: [{ category: 'asc' }, { id: 'asc' }],
    });
    return SystemSettingVo.fromEntities(list);
  }

  async findByCategory(category: string) {
    const list = await this.prisma.systemSetting.findMany({
      where: this.prisma.withTenantWhere({ category }),
      orderBy: { id: 'asc' },
    });
    return SystemSettingVo.fromEntities(list);
  }

  async getRawByKey(key: string) {
    return this.prisma.systemSetting.findFirst({
      where: this.prisma.withTenantWhere({ key }),
    });
  }

  async upsert(dto: UpsertSystemSettingDto) {
    const tenantId = this.prisma.requireTenantId();
    const value = dto.key === 'observability.grafana-links'
      ? this.validateGrafanaLinks(dto)
      : dto.value;
    const saved = await this.prisma.systemSetting.upsert({
      where: { tenantId_key: { tenantId, key: dto.key } },
      update: {
        category: dto.category,
        name: dto.name,
        value,
        description: dto.description?.trim() || null,
      },
      create: {
        tenantId,
        key: dto.key,
        category: dto.category,
        name: dto.name,
        value,
        description: dto.description?.trim() || null,
      },
    });

    return SystemSettingVo.fromEntity(saved);
  }

  private validateGrafanaLinks(dto: UpsertSystemSettingDto): ObservabilityGrafanaLinksSetting {
    if (dto.category !== 'observability') {
      throw new BadRequestException('Grafana 深链接配置分类无效');
    }
    if (!isRecord(dto.value)) {
      throw new BadRequestException('Grafana 深链接配置格式无效');
    }
    const keys = Object.keys(dto.value).sort();
    if (keys.join(',') !== 'baseUrl,dashboards') {
      throw new BadRequestException('Grafana 深链接配置包含未允许字段');
    }
    const baseUrl = this.allowlistedGrafanaBaseUrl(dto.value.baseUrl);
    const dashboards = dto.value.dashboards;
    if (!isRecord(dashboards)
      || Object.keys(dashboards).sort().join(',')
        !== Object.keys(OBSERVABILITY_GRAFANA_DASHBOARD_UIDS).sort().join(',')) {
      throw new BadRequestException('Grafana Dashboard UID 列表无效');
    }
    for (const [key, uid] of Object.entries(OBSERVABILITY_GRAFANA_DASHBOARD_UIDS)) {
      if (dashboards[key] !== uid) {
        throw new BadRequestException('Grafana Dashboard UID 不允许修改');
      }
    }
    return { baseUrl, dashboards: OBSERVABILITY_GRAFANA_DASHBOARD_UIDS };
  }

  private allowlistedGrafanaBaseUrl(value: unknown): string {
    const candidate = String(value || '').trim();
    if (candidate === '/grafana/') return candidate;
    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new BadRequestException('Grafana 公共地址无效');
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password
      || parsed.pathname !== '/grafana/' || parsed.search || parsed.hash) {
      throw new BadRequestException('Grafana 公共地址必须是安全的 /grafana/ HTTPS 地址');
    }
    const allowedOrigins = new Set(
      String(process.env.GRAFANA_PUBLIC_ALLOWED_ORIGINS || '')
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => /^https:\/\/[^/?#]+$/.test(origin)),
    );
    if (!allowedOrigins.has(parsed.origin)) {
      throw new BadRequestException('Grafana 公共地址来源未授权');
    }
    return parsed.href;
  }

  async getMiniProgramAuthSetting(): Promise<MiniProgramAuthSetting> {
    const setting = await this.getRawByKey('mini-program.auth');
    const value = (setting?.value || {}) as Record<string, any>;

    return {
      wechatAppId: String(value.wechatAppId ?? process.env.WECHAT_APP_ID ?? ''),
      wechatAppSecret: String(value.wechatAppSecret ?? process.env.WECHAT_APP_SECRET ?? ''),
    };
  }

  async getWechatPaySetting(): Promise<WechatPaySetting> {
    const setting = await this.getRawByKey('wechat.pay');
    const value = (setting?.value || {}) as Record<string, any>;

    return {
      mchId: String(value.mchId ?? DEFAULT_WECHAT_PAY_SETTING.mchId),
      mchSerialNo: String(value.mchSerialNo ?? DEFAULT_WECHAT_PAY_SETTING.mchSerialNo),
      apiV3Key: String(value.apiV3Key ?? DEFAULT_WECHAT_PAY_SETTING.apiV3Key),
      notifyUrl: String(value.notifyUrl ?? DEFAULT_WECHAT_PAY_SETTING.notifyUrl),
      refundNotifyUrl: String(value.refundNotifyUrl ?? DEFAULT_WECHAT_PAY_SETTING.refundNotifyUrl),
      privateKey: String(value.privateKey ?? DEFAULT_WECHAT_PAY_SETTING.privateKey),
      platformPublicKey: String(value.platformPublicKey ?? DEFAULT_WECHAT_PAY_SETTING.platformPublicKey),
      platformCertPath: String(value.platformCertPath ?? DEFAULT_WECHAT_PAY_SETTING.platformCertPath),
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
