import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  PlatformPrismaService,
  type PlatformTenantBypassTransactionClient,
} from '@/infrastructure/prisma/platform-prisma.service';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { toTenantVo } from './saas-presenter';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function addDays(base: Date, days: number) {
  return new Date(base.getTime() + days * MS_PER_DAY);
}

const SYSTEM_SETTING_DEFINITIONS = [
  {
    key: 'mini-program.auth',
    category: 'mini-program',
    name: '小程序配置',
    description: '微信小程序服务端配置',
    value: {
      wechatAppId: '',
      wechatAppSecret: '',
    },
  },
  {
    key: 'wechat.pay',
    category: 'wechat',
    name: '微信支付配置',
    description: '微信支付商户参数配置',
    value: {
      mchId: '',
      mchSerialNo: '',
      apiV3Key: '',
      notifyUrl: '',
      refundNotifyUrl: '',
      privateKey: '',
      platformPublicKey: '',
      platformCertPath: '',
    },
  },
] as const;

@Injectable()
export class TenantBootstrapService {
  constructor(private readonly prisma: PlatformPrismaService) {}

  async createTenant(dto: CreateTenantDto) {
    const plan = await this.prisma.saasPlan.findFirst({
      where: { id: dto.planId, deletedAt: null, isEnabled: true },
      include: { menuGrants: { select: { systemMenuId: true } } },
    });
    if (!plan) {
      throw new NotFoundException('套餐不存在或已停用');
    }
    const activeMenus = await this.prisma.systemMenu.findMany({
      where: { deletedAt: null, isEnabled: true },
      select: { id: true, parentId: true, defaultGranted: true },
    });
    const activeMenuById = new Map(activeMenus.map((menu) => [menu.id, menu]));
    const defaultMenuIds = new Set<number>();
    const planMenuIds = Array.isArray(plan.menuGrants)
      ? new Set(plan.menuGrants.map((grant) => grant.systemMenuId))
      : null;
    for (const menu of activeMenus.filter((item) => (
      planMenuIds ? planMenuIds.has(item.id) : item.defaultGranted
    ))) {
      let current: { id: number; parentId: number | null } | undefined = menu;
      while (current) {
        defaultMenuIds.add(current.id);
        current = current.parentId ? activeMenuById.get(current.parentId) : undefined;
      }
    }

    const tenant = await this.prisma.runWithTenantBypass(
      {
        caller: 'TenantBootstrapService.createTenant',
        reason: 'Create a tenant and seed its initial isolated data',
        affectedModels: [
          'Tenant',
          'TenantSubscription',
          'User',
          'Role',
          'TenantMenuGrant',
          'DictionaryType',
          'DictionaryItem',
          'SystemSetting',
          'Warehouse',
        ],
      },
      async (client) => {
        const code = await this.generateTenantCode(client);
        return client.$transaction(async (tx) => {
          const createdTenant = await tx.tenant.create({
            data: {
              name: dto.name.trim(),
              code,
              contactName: dto.contactName?.trim() || null,
              contactEmail: dto.contactEmail?.trim() || null,
              contactPhone: dto.contactPhone?.trim() || null,
              remark: dto.remark?.trim() || null,
              isEnabled: true,
              status: 'ACTIVE',
            },
          });

          const startsAt = new Date();
          const expiresAt = addDays(startsAt, plan.durationDays);
          await tx.tenantSubscription.create({
            data: {
              tenantId: createdTenant.id,
              planId: plan.id,
              status: 'ACTIVE',
              startsAt,
              expiresAt,
            },
          });
          await this.seedTenantDefaults(tx, createdTenant.id, dto, [...defaultMenuIds]);
          return tx.tenant.findFirst({
            where: { id: createdTenant.id },
            include: { subscription: { include: { plan: true } } },
          });
        });
      },
    );

    return toTenantVo(tenant);
  }

  private async generateTenantCode(client: PlatformTenantBypassTransactionClient) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = `tenant_${randomBytes(4).toString('hex')}`;
      const existingTenant = await client.tenant.findFirst({
        where: { code },
        select: { id: true },
      });
      if (!existingTenant) {
        return code;
      }
    }

    throw new ConflictException('租户编码生成冲突，请重试');
  }

  private async seedTenantDefaults(
    tx: PlatformTenantBypassTransactionClient,
    tenantId: number,
    dto: CreateTenantDto,
    defaultMenuIds: number[],
  ) {
    const adminRole = await tx.role.create({
      data: {
        tenantId,
        name: '超级管理员',
        code: 'admin',
        description: '拥有所有权限',
      },
    });
    await tx.role.create({
      data: {
        tenantId,
        name: '普通用户',
        code: 'user',
        description: '基础权限',
      },
    });

    if (defaultMenuIds.length > 0) {
      await tx.tenantMenuGrant.createMany({
        data: defaultMenuIds.map((systemMenuId) => ({ tenantId, systemMenuId })),
        skipDuplicates: true,
      });
    }

    const hashedPassword = await bcrypt.hash(dto.adminPassword, 10);
    const owner = await tx.user.create({
      data: {
        tenantId,
        username: dto.adminUsername.trim(),
        password: hashedPassword,
        name: dto.adminName?.trim() || null,
        email: dto.adminEmail?.trim() || null,
        roles: {
          connect: [{ id: adminRole.id }],
        },
      },
    });
    await tx.tenant.update({
      where: { id: tenantId },
      data: { ownerUserId: owner.id },
    });

    await this.seedDictionaries(tx, tenantId);
    await this.seedSystemSettings(tx, tenantId);
    await tx.warehouse.create({
      data: {
        tenantId,
        name: '默认仓库',
        code: 'DEFAULT',
        isDefault: true,
        isEnabled: true,
      },
    });
  }

  private async seedDictionaries(tx: PlatformTenantBypassTransactionClient, tenantId: number) {
    const commonStatus = await tx.dictionaryType.create({
      data: {
        tenantId,
        name: '通用状态',
        code: 'common_status',
        description: '通用启用/停用状态',
        sort: 1,
      },
    });
    const booleanFlag = await tx.dictionaryType.create({
      data: {
        tenantId,
        name: '是否标识',
        code: 'boolean_flag',
        description: '通用是否选项',
        sort: 2,
      },
    });

    await tx.dictionaryItem.createMany({
      data: [
        { tenantId, typeId: commonStatus.id, label: '启用', value: 'enabled', color: '#18a058', sort: 1 },
        { tenantId, typeId: commonStatus.id, label: '停用', value: 'disabled', color: '#d03050', sort: 2 },
        { tenantId, typeId: booleanFlag.id, label: '是', value: 'true', color: '#2080f0', sort: 1 },
        { tenantId, typeId: booleanFlag.id, label: '否', value: 'false', color: '#8a8a8a', sort: 2 },
      ],
    });
  }

  private async seedSystemSettings(
    tx: PlatformTenantBypassTransactionClient,
    tenantId: number,
  ) {
    await tx.systemSetting.createMany({
      data: SYSTEM_SETTING_DEFINITIONS.map((setting) => ({
        tenantId,
        key: setting.key,
        category: setting.category,
        name: setting.name,
        description: setting.description,
        value: setting.value,
      })),
    });
  }
}
