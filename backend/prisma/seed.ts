import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { Pool } from 'pg';
import '../load-env';

const connectionString = process.env.DATABASE_URL;
if (typeof connectionString !== 'string' || connectionString.trim().length === 0) {
  throw new Error('DATABASE_URL 未配置或不是有效字符串');
}

const pool = new Pool({ connectionString });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PLATFORM_ADMIN_PERMISSIONS = [
  'platform:*',
  'platform:tenant:owner',
  'platform:log:audit:view',
  'platform:log:login:view',
  'platform:log:error:view',
  'platform:log:alert:view',
  'platform:log:archive:view',
  'platform:log:archive:manage',
  'platform:log:export',
] as const;

function addDays(base: Date, days: number) {
  return new Date(base.getTime() + days * MS_PER_DAY);
}

async function main() {
  console.log('🌱 开始初始化数据...');

  const defaultTenant = await prisma.tenant.upsert({
    where: { code: 'default' },
    update: {
      name: '默认租户',
      status: 'ACTIVE',
      isEnabled: true,
      deletedAt: null,
    },
    create: {
      id: 1,
      name: '默认租户',
      code: 'default',
      status: 'ACTIVE',
      isEnabled: true,
    },
  });

  console.log('✅ 默认租户创建完成:', defaultTenant.name);

  const freePlan = await prisma.saasPlan.upsert({
    where: { code: 'free' },
    update: {
      name: '免费版',
      description: '本地开发和小团队试用套餐',
      priceCents: 0,
      userLimit: 5,
      storageLimitBytes: BigInt(1024 * 1024 * 1024),
      durationDays: 30,
      isEnabled: true,
      sort: 1,
      deletedAt: null,
    },
    create: {
      name: '免费版',
      code: 'free',
      description: '本地开发和小团队试用套餐',
      priceCents: 0,
      userLimit: 5,
      storageLimitBytes: BigInt(1024 * 1024 * 1024),
      durationDays: 30,
      isEnabled: true,
      sort: 1,
    },
  });

  await prisma.saasPlan.upsert({
    where: { code: 'pro' },
    update: {
      name: '专业版',
      description: '适合正式团队使用的内部套餐',
      priceCents: 9900,
      userLimit: 100,
      storageLimitBytes: BigInt(20 * 1024 * 1024 * 1024),
      durationDays: 365,
      isEnabled: true,
      sort: 2,
      deletedAt: null,
    },
    create: {
      name: '专业版',
      code: 'pro',
      description: '适合正式团队使用的内部套餐',
      priceCents: 9900,
      userLimit: 100,
      storageLimitBytes: BigInt(20 * 1024 * 1024 * 1024),
      durationDays: 365,
      isEnabled: true,
      sort: 2,
    },
  });

  const defaultSubscriptionStartsAt = new Date();
  const defaultSubscriptionExpiresAt = addDays(defaultSubscriptionStartsAt, freePlan.durationDays);

  await prisma.tenantSubscription.upsert({
    where: { tenantId: defaultTenant.id },
    update: {
      planId: freePlan.id,
      status: 'ACTIVE',
      startsAt: defaultSubscriptionStartsAt,
      expiresAt: defaultSubscriptionExpiresAt,
      canceledAt: null,
      deletedAt: null,
    },
    create: {
      tenantId: defaultTenant.id,
      planId: freePlan.id,
      status: 'ACTIVE',
      startsAt: defaultSubscriptionStartsAt,
      expiresAt: defaultSubscriptionExpiresAt,
    },
  });

  console.log('✅ SaaS 默认套餐和默认租户订阅创建完成');

  const platformAdminUsername = process.env.PLATFORM_ADMIN_USERNAME || 'platform_admin';
  const platformAdminPassword = process.env.PLATFORM_ADMIN_PASSWORD || '123456';
  const platformAdminEmail = process.env.PLATFORM_ADMIN_EMAIL || 'platform_admin@platform.local';
  const hashedPlatformPassword = await bcrypt.hash(platformAdminPassword, 10);

  const platformAdmin = await prisma.platformUser.upsert({
    where: { username: platformAdminUsername },
    update: {
      password: hashedPlatformPassword,
      name: process.env.PLATFORM_ADMIN_NAME || '平台管理员',
      email: platformAdminEmail,
      isEnabled: true,
      isSuperAdmin: true,
      permissions: [...PLATFORM_ADMIN_PERMISSIONS],
      deletedAt: null,
    },
    create: {
      username: platformAdminUsername,
      password: hashedPlatformPassword,
      name: process.env.PLATFORM_ADMIN_NAME || '平台管理员',
      email: platformAdminEmail,
      isEnabled: true,
      isSuperAdmin: true,
      permissions: [...PLATFORM_ADMIN_PERMISSIONS],
    },
  });

  console.log('✅ 平台管理员创建完成:', platformAdmin.username, '/ 密码:', platformAdminPassword);

  // 1. 创建角色
  const adminRole = await prisma.role.upsert({
    where: { tenantId_code: { tenantId: defaultTenant.id, code: 'admin' } },
    update: {},
    create: {
      tenantId: defaultTenant.id,
      name: '超级管理员',
      code: 'admin',
      description: '拥有所有权限',
    },
  });

  const userRole = await prisma.role.upsert({
    where: { tenantId_code: { tenantId: defaultTenant.id, code: 'user' } },
    update: {},
    create: {
      tenantId: defaultTenant.id,
      name: '普通用户',
      code: 'user',
      description: '基础权限',
    },
  });

  console.log('✅ 角色创建完成:', adminRole.name, userRole.name);

  // 2. 创建管理员用户
  const hashedPassword = await bcrypt.hash('123456', 10);
  const adminUser = await prisma.user.upsert({
    where: { tenantId_username: { tenantId: defaultTenant.id, username: 'admin' } },
    update: {},
    create: {
      tenantId: defaultTenant.id,
      username: 'admin',
      password: hashedPassword,
      name: '系统管理员',
      email: 'admin@platform.local',
      roles: {
        connect: [{ id: adminRole.id }],
      },
    },
  });

  console.log('✅ 管理员用户创建完成:', adminUser.username, '/ 密码: 123456');

  // 3. 创建平台全局菜单目录，并为默认租户开通全部功能
  const systemMenu = await prisma.systemMenu.upsert({
    where: { code: 'path:/system' },
    update: { name: '系统管理', path: '/system', icon: 'material-symbols:settings-outline', order: 1, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
    create: { code: 'path:/system', name: '系统管理', path: '/system', icon: 'material-symbols:settings-outline', order: 1, type: 'menu' },
  });

  const menuItems = [
    { key: 'users', name: '用户管理', path: '/system/users', icon: 'material-symbols:person-outline', component: 'views/system/users/index', permission: 'system:user:view', order: 1 },
    { key: 'roles', name: '角色管理', path: '/system/roles', icon: 'material-symbols:groups-outline', component: 'views/system/roles/index', permission: 'system:role:view', order: 2 },
    { key: 'menus', name: '菜单管理', path: '/system/menus', icon: 'material-symbols:menu', component: 'views/system/menus/index', permission: 'system:menu:view', order: 3 },
    { key: 'settings', name: '系统配置', path: '/system/settings', icon: 'material-symbols:tune', component: 'views/system/settings/index', permission: 'system:setting:view', order: 4 },
    { key: 'upload-records', name: '上传记录', path: '/system/upload-records', icon: 'mdi:cloud-upload-outline', component: 'views/system/upload-records/index', permission: 'system:upload-record:view', order: 6 },
    { key: 'dictionaries', name: '字典管理', path: '/system/dictionaries', icon: 'material-symbols:format-list-bulleted', component: 'views/system/dictionaries/index', permission: 'system:dictionary:view', order: 7 },
  ];
  const menuIdByKey = new Map<string, number>();
  for (const item of menuItems) {
    const { key, ...data } = item;
    const menu = await prisma.systemMenu.upsert({
      where: { code: `permission:${item.permission}` },
      update: { ...data, parentId: systemMenu.id, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${item.permission}`, ...data, parentId: systemMenu.id, type: 'menu' },
    });
    menuIdByKey.set(key, menu.id);
  }

  const logSecurityMenu = await prisma.systemMenu.upsert({
    where: { code: 'permission:system:log:view' },
    update: {
      name: '日志与安全',
      path: '/system/logs',
      icon: 'material-symbols:history-rounded',
      component: 'views/system/logs/index',
      redirect: null,
      permission: 'system:log:view',
      parentId: systemMenu.id,
      order: 5,
      hidden: false,
      type: 'menu',
      isEnabled: true,
      defaultGranted: true,
      deletedAt: null,
    },
    create: {
      code: 'permission:system:log:view',
      name: '日志与安全',
      path: '/system/logs',
      icon: 'material-symbols:history-rounded',
      component: 'views/system/logs/index',
      permission: 'system:log:view',
      parentId: systemMenu.id,
      order: 5,
      type: 'menu',
    },
  });
  menuIdByKey.set('logs', logSecurityMenu.id);

  const logMenuItems = [
    { key: 'audit-logs', name: '操作审计', path: '/system/logs/operations', icon: 'material-symbols:fact-check-outline', component: 'views/system/logs/operations', permission: 'system:audit:view', order: 1 },
    { key: 'login-logs', name: '登录安全', path: '/system/logs/logins', icon: 'material-symbols:shield-lock-outline', component: 'views/system/logs/logins', permission: 'system:login-log:view', order: 2 },
  ];
  for (const item of logMenuItems) {
    const { key, ...data } = item;
    const menu = await prisma.systemMenu.upsert({
      where: { code: `permission:${item.permission}` },
      update: { ...data, parentId: logSecurityMenu.id, hidden: false, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${item.permission}`, ...data, parentId: logSecurityMenu.id, type: 'menu' },
    });
    menuIdByKey.set(key, menu.id);
  }

  const permissionItems = [
    ['users', '新增用户', 'system:user:create'], ['users', '编辑用户', 'system:user:update'], ['users', '删除用户', 'system:user:delete'],
    ['users', '分配用户角色', 'system:user:assign-roles'], ['users', '导出用户', 'system:user:export'], ['users', '批量删除用户', 'system:user:batch-delete'],
    ['roles', '新增角色', 'system:role:create'], ['roles', '编辑角色', 'system:role:update'], ['roles', '删除角色', 'system:role:delete'],
    ['roles', '分配角色权限', 'system:role:assign-menus'], ['roles', '导出角色', 'system:role:export'], ['roles', '批量删除角色', 'system:role:batch-delete'],
    ['menus', '新增菜单', 'system:menu:create'], ['menus', '编辑菜单', 'system:menu:update'], ['menus', '删除菜单', 'system:menu:delete'],
    ['menus', '导出菜单', 'system:menu:export'], ['menus', '批量删除菜单', 'system:menu:batch-delete'],
    ['settings', '更新系统配置', 'system:setting:update'],
    ['logs', '可观测性概览', 'system:observability:overview'],
    ['audit-logs', '导出操作审计', 'system:audit:export'],
    ['login-logs', '导出登录日志', 'system:login-log:export'],
    ['logs', '查看访问日志', 'system:access-log:view'],
    ['logs', '查看异常日志', 'system:error-log:view'], ['logs', '处理异常日志', 'system:error-log:process'],
    ['logs', '查看任务日志', 'system:job-log:view'],
    ['logs', '查看告警记录', 'system:alert:view'], ['logs', '确认告警', 'system:alert:ack'],
    ['logs', '查看日志归档', 'system:log-archive:view'], ['logs', '管理日志归档', 'system:log-archive:manage'],
    ['logs', '导出日志', 'system:log-export'],
    ['dictionaries', '新增字典类型', 'system:dictionary:create'], ['dictionaries', '编辑字典类型', 'system:dictionary:update'], ['dictionaries', '删除字典类型', 'system:dictionary:delete'],
    ['dictionaries', '新增字典项', 'system:dictionary:item:create'], ['dictionaries', '编辑字典项', 'system:dictionary:item:update'], ['dictionaries', '删除字典项', 'system:dictionary:item:delete'],
  ] as const;
  let buttonOrder = 1;
  for (const [parentKey, name, permission] of permissionItems) {
    await prisma.systemMenu.upsert({
      where: { code: `permission:${permission}` },
      update: { name, permission, parentId: menuIdByKey.get(parentKey), order: buttonOrder, hidden: true, type: 'button', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${permission}`, name, permission, parentId: menuIdByKey.get(parentKey), order: buttonOrder, hidden: true, type: 'button' },
    });
    buttonOrder += 1;
  }

  const allSystemMenus = await prisma.systemMenu.findMany({
    where: { deletedAt: null, isEnabled: true },
    select: { id: true },
  });
  await prisma.tenantMenuGrant.createMany({
    data: allSystemMenus.map((menu) => ({ tenantId: defaultTenant.id, systemMenuId: menu.id })),
    skipDuplicates: true,
  });

  console.log('✅ 基础菜单创建完成: 系统管理 + 日志与安全子目录及按钮权限');

  const commonStatusType = await prisma.dictionaryType.upsert({
    where: { tenantId_code: { tenantId: defaultTenant.id, code: 'common_status' } },
    update: {
      name: '通用状态',
      description: '通用启用/停用状态',
      isEnabled: true,
      sort: 1,
      deletedAt: null,
    },
    create: {
      tenantId: defaultTenant.id,
      name: '通用状态',
      code: 'common_status',
      description: '通用启用/停用状态',
      isEnabled: true,
      sort: 1,
    },
  });

  const booleanFlagType = await prisma.dictionaryType.upsert({
    where: { tenantId_code: { tenantId: defaultTenant.id, code: 'boolean_flag' } },
    update: {
      name: '是否标识',
      description: '通用是否选项',
      isEnabled: true,
      sort: 2,
      deletedAt: null,
    },
    create: {
      tenantId: defaultTenant.id,
      name: '是否标识',
      code: 'boolean_flag',
      description: '通用是否选项',
      isEnabled: true,
      sort: 2,
    },
  });

  const seedDictionaryItem = async (
    typeId: number,
    item: {
      label: string;
      value: string;
      color?: string;
      sort: number;
      remark?: string;
    },
  ) => {
    const existing = await prisma.dictionaryItem.findFirst({
      where: { tenantId: defaultTenant.id, typeId, value: item.value },
    });

    if (existing) {
      await prisma.dictionaryItem.update({
        where: { id: existing.id },
        data: {
          ...item,
          isEnabled: true,
          deletedAt: null,
        },
      });
      return;
    }

    await prisma.dictionaryItem.create({
      data: {
        tenantId: defaultTenant.id,
        typeId,
        ...item,
        isEnabled: true,
      },
    });
  };

  await seedDictionaryItem(commonStatusType.id, {
    label: '启用',
    value: 'enabled',
    color: '#18a058',
    sort: 1,
  });
  await seedDictionaryItem(commonStatusType.id, {
    label: '停用',
    value: 'disabled',
    color: '#d03050',
    sort: 2,
  });
  await seedDictionaryItem(booleanFlagType.id, {
    label: '是',
    value: 'true',
    color: '#2080f0',
    sort: 1,
  });
  await seedDictionaryItem(booleanFlagType.id, {
    label: '否',
    value: 'false',
    color: '#8a8a8a',
    sort: 2,
  });

  console.log('✅ 数据字典初始化完成: 通用状态 + 是否标识');

  const systemSettings = [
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
    {
      key: 'observability.grafana-links',
      category: 'observability',
      name: 'Grafana 可观测性深链接',
      description: '仅保存同源公共入口与预置 Dashboard UID，不包含凭据或行数据 URL',
      value: {
        baseUrl: '/grafana/',
        dashboards: {
          platformOverview: 'platform-overview',
          apiPerformance: 'api-performance',
          applicationErrors: 'application-errors',
          auditReliability: 'audit-reliability',
          jobsAlerts: 'jobs-alerts',
          infrastructure: 'infrastructure',
        },
      },
    },
  ];

  for (const setting of systemSettings) {
    await prisma.systemSetting.upsert({
      where: { tenantId_key: { tenantId: defaultTenant.id, key: setting.key } },
      update: {
        category: setting.category,
        name: setting.name,
        description: setting.description,
        value: setting.value,
      },
      create: {
        tenantId: defaultTenant.id,
        ...setting,
      },
    });
  }

  console.log('✅ 系统配置初始化完成: 小程序配置 + 微信支付配置 + Grafana 深链接');

  console.log('✅ 默认租户已开通全部系统功能，管理员在租户上限内自动拥有权限');
  console.log('');
  console.log('🎉 初始化完成！');
  console.log('   登录账号: admin');
  console.log('   登录密码: 123456');
}

main()
  .catch((e) => {
    console.error('❌ 初始化失败:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
