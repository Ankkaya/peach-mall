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

  const proPlan = await prisma.saasPlan.upsert({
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
    update: { name: '系统管理', path: '/system', icon: 'material-symbols:settings-outline', order: 5, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
    create: { code: 'path:/system', name: '系统管理', path: '/system', icon: 'material-symbols:settings-outline', order: 5, type: 'menu' },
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

  const catalogMenu = await prisma.systemMenu.upsert({
    where: { code: 'path:/catalog' },
    update: { name: '商品中心', path: '/catalog', icon: 'material-symbols:inventory-2-outline', order: 1, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
    create: { code: 'path:/catalog', name: '商品中心', path: '/catalog', icon: 'material-symbols:inventory-2-outline', order: 1, type: 'menu' },
  });
  const catalogMenuItems = [
    ['products', '商品管理', '/catalog/products', 'material-symbols:inventory-2-outline', 'product:read', 1],
    ['units', '计量单位', '/catalog/units', 'material-symbols:straighten', 'unit:read', 2],
    ['categories', '商品分类', '/catalog/categories', 'material-symbols:category', 'category:read', 3],
    ['brands', '品牌管理', '/catalog/brands', 'material-symbols:branding-watermark', 'brand:read', 4],
    ['warehouses', '仓库管理', '/catalog/warehouses', 'material-symbols:warehouse-outline', 'warehouse:read', 5],
    ['suppliers', '供应商', '/catalog/suppliers', 'material-symbols:local-shipping', 'supplier:read', 6],
    ['customers', '商城客户', '/catalog/customers', 'material-symbols:groups-outline', 'customer:read', 7],
    ['banners', '商城轮播', '/catalog/banners', 'material-symbols:ad', 'banner:read', 8],
    ['hot-searches', '热门搜索', '/catalog/hot-searches', 'material-symbols:local-fire-department', 'mall-hot-search:read', 9],
  ] as const;
  for (const [key, name, path, icon, permission, order] of catalogMenuItems) {
    const menu = await prisma.systemMenu.upsert({
      where: { code: `permission:${permission}` },
      update: { name, path, icon, component: 'views/catalog/resource', permission, parentId: catalogMenu.id, order, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${permission}`, name, path, icon, component: 'views/catalog/resource', permission, parentId: catalogMenu.id, order, type: 'menu' },
    });
    menuIdByKey.set(key, menu.id);
  }
  const supplyMenu = await prisma.systemMenu.upsert({
    where: { code: 'path:/supply' },
    update: { name: '库存与采购', path: '/supply', icon: 'material-symbols:warehouse-outline', order: 2, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
    create: { code: 'path:/supply', name: '库存与采购', path: '/supply', icon: 'material-symbols:warehouse-outline', order: 2, type: 'menu' },
  });
  const supplyMenuItems = [
    ['inventories', '库存余额', '/supply/inventories', 'material-symbols:inventory', 'inventory:read', 1],
    ['inventory-logs', '库存流水', '/supply/inventory-logs', 'material-symbols:history', 'inventory:read', 2],
    ['purchases', '采购单', '/supply/purchases', 'material-symbols:shopping-cart', 'purchase:read', 3],
    ['purchase-receipts', '采购入库', '/supply/purchase-receipts', 'material-symbols:move-to-inbox', 'purchase-receipt:read', 4],
    ['purchase-returns', '采购退货', '/supply/purchase-returns', 'material-symbols:assignment-return', 'purchase-return:read', 5],
    ['transfers', '库存调拨', '/supply/transfers', 'material-symbols:sync-alt', 'transfer:read', 6],
    ['adjustments', '库存盘点', '/supply/adjustments', 'material-symbols:fact-check-outline', 'adjustment:read', 7],
  ] as const;
  for (const [key, name, path, icon, permission, order] of supplyMenuItems) {
    const code = key === 'inventory-logs' ? `path:${path}` : `permission:${permission}`;
    const menu = await prisma.systemMenu.upsert({
      where: { code },
      update: { name, path, icon, component: 'views/catalog/resource', permission, parentId: supplyMenu.id, order, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code, name, path, icon, component: 'views/catalog/resource', permission, parentId: supplyMenu.id, order, type: 'menu' },
    });
    menuIdByKey.set(key, menu.id);
  }

  const salesMenu = await prisma.systemMenu.upsert({
    where: { code: 'path:/sales' },
    update: { name: '销售履约', path: '/sales', icon: 'material-symbols:receipt-long-outline', order: 3, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
    create: { code: 'path:/sales', name: '销售履约', path: '/sales', icon: 'material-symbols:receipt-long-outline', order: 3, type: 'menu' },
  });
  const salesMenuItems = [
    ['orders', '销售订单', '/sales/orders', 'material-symbols:receipt-long', 'order:read', 1],
    ['shipments', '发货管理', '/sales/shipments', 'material-symbols:local-shipping', 'shipment:read', 2],
    ['sale-returns', '销售退货', '/sales/sale-returns', 'material-symbols:assignment-return', 'sale-return:read', 3],
    ['payments', '支付记录', '/sales/payments', 'material-symbols:payments', 'payment:read', 4],
    ['payment-refunds', '退款记录', '/sales/payment-refunds', 'material-symbols:currency-exchange', 'payment-refund:read', 5],
    ['print-templates', '打印模板', '/sales/print-templates', 'material-symbols:description', 'print-template:read', 6],
    ['printers', '打印机', '/sales/printers', 'material-symbols:print', 'printer:read', 7],
    ['printer-configs', '打印配置', '/sales/printer-configs', 'material-symbols:print-connect', 'printer-config:read', 8],
  ] as const;
  for (const [key, name, path, icon, permission, order] of salesMenuItems) {
    const menu = await prisma.systemMenu.upsert({
      where: { code: `permission:${permission}` },
      update: { name, path, icon, component: 'views/catalog/resource', permission, parentId: salesMenu.id, order, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${permission}`, name, path, icon, component: 'views/catalog/resource', permission, parentId: salesMenu.id, order, type: 'menu' },
    });
    menuIdByKey.set(key, menu.id);
  }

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
    ['products', '新增商品', 'product:create'], ['products', '编辑商品', 'product:update'], ['products', '删除商品', 'product:delete'],
    ['units', '新增单位', 'unit:create'], ['units', '编辑单位', 'unit:update'], ['units', '删除单位', 'unit:delete'],
    ['categories', '新增分类', 'category:create'], ['categories', '编辑分类', 'category:update'], ['categories', '删除分类', 'category:delete'],
    ['brands', '新增品牌', 'brand:create'], ['brands', '编辑品牌', 'brand:update'], ['brands', '删除品牌', 'brand:delete'],
    ['warehouses', '新增仓库', 'warehouse:create'], ['warehouses', '编辑仓库', 'warehouse:update'], ['warehouses', '删除仓库', 'warehouse:delete'],
    ['suppliers', '新增供应商', 'supplier:create'], ['suppliers', '编辑供应商', 'supplier:update'], ['suppliers', '删除供应商', 'supplier:delete'],
    ['customers', '新增客户', 'customer:create'], ['customers', '编辑客户', 'customer:update'], ['customers', '删除客户', 'customer:delete'],
    ['banners', '新增轮播', 'banner:create'], ['banners', '编辑轮播', 'banner:update'], ['banners', '删除轮播', 'banner:delete'],
    ['hot-searches', '新增热搜', 'mall-hot-search:create'], ['hot-searches', '编辑热搜', 'mall-hot-search:update'], ['hot-searches', '删除热搜', 'mall-hot-search:delete'],
    ['purchases', '新增采购单', 'purchase:create'], ['purchases', '审核采购单', 'purchase:approve'],
    ['purchase-receipts', '新增入库单', 'purchase-receipt:create'], ['purchase-receipts', '确认采购入库', 'purchase-receipt:confirm'],
    ['purchase-returns', '新增采购退货', 'purchase-return:create'], ['purchase-returns', '审核采购退货', 'purchase-return:approve'], ['purchase-returns', '完成采购退货', 'purchase-return:complete'],
    ['transfers', '新增调拨单', 'transfer:create'], ['transfers', '调拨出库', 'transfer:out'], ['transfers', '调拨入库', 'transfer:in'],
    ['adjustments', '新增盘点单', 'adjustment:create'], ['adjustments', '审核盘点单', 'adjustment:approve'], ['adjustments', '完成盘点', 'adjustment:complete'],
    ['orders', '新增销售订单', 'order:create'], ['orders', '确认订单', 'order:confirm'], ['orders', '取消订单', 'order:cancel'],
    ['shipments', '新增发货单', 'shipment:create'], ['shipments', '确认发货', 'order:ship'], ['shipments', '取消发货单', 'shipment:cancel'], ['shipments', '确认收货', 'shipment:receive'],
    ['sale-returns', '新增销售退货', 'sale-return:create'], ['sale-returns', '审核销售退货', 'sale-return:approve'], ['sale-returns', '完成销售退货', 'sale-return:complete'],
    ['payments', '新增支付', 'payment:create'], ['payments', '完成支付', 'payment:complete'],
    ['payment-refunds', '新增退款', 'order:refund'], ['payment-refunds', '完成退款', 'payment-refund:complete'],
    ['print-templates', '新增打印模板', 'print-template:create'], ['print-templates', '编辑打印模板', 'print-template:update'], ['print-templates', '删除打印模板', 'print-template:delete'],
    ['printers', '新增打印机', 'printer:create'], ['printers', '编辑打印机', 'printer:update'], ['printers', '删除打印机', 'printer:delete'],
    ['printer-configs', '新增打印配置', 'printer-config:create'], ['printer-configs', '编辑打印配置', 'printer-config:update'], ['printer-configs', '删除打印配置', 'printer-config:delete'],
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

  await prisma.warehouse.upsert({
    where: { tenantId_code: { tenantId: defaultTenant.id, code: 'DEFAULT' } },
    update: { name: '默认仓库', isDefault: true, isEnabled: true, deletedAt: null },
    create: { tenantId: defaultTenant.id, name: '默认仓库', code: 'DEFAULT', isDefault: true, isEnabled: true },
  });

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

  const mallMenu = await prisma.systemMenu.upsert({
    where: { code: 'path:/mall-admin' },
    update: { name: '商城营销', path: '/mall-admin', icon: 'material-symbols:campaign', order: 4, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
    create: { code: 'path:/mall-admin', name: '商城营销', path: '/mall-admin', icon: 'material-symbols:campaign', order: 4, type: 'menu' },
  });
  for (const [key, name, icon, permission, order, code] of [
    ['coupons', '优惠券', 'material-symbols:confirmation-number-outline', 'coupon:read', 1, 'permission:coupon:read'],
    ['coupon-exchange-codes', '优惠券兑换码', 'material-symbols:confirmation-number', 'coupon:read', 2, 'path:/mall-admin/coupon-exchange-codes'],
    ['coupon-receives', '领券记录', 'material-symbols:redeem', 'coupon:read', 3, 'path:/mall-admin/coupon-receives'],
    ['balance-accounts', '客户余额', 'material-symbols:account-balance-wallet', 'balance:read', 4, 'permission:balance:read'],
    ['recharge-packages', '充值套餐', 'material-symbols:inventory', 'recharge-package:read', 5, 'permission:recharge-package:read'],
    ['recharge-activities', '充值活动', 'material-symbols:campaign', 'recharge-activity:read', 6, 'permission:recharge-activity:read'],
    ['recharge-orders', '充值订单', 'material-symbols:receipt-long', 'balance:read', 7, 'path:/mall-admin/recharge-orders'],
    ['reviews', '商品评价', 'material-symbols:rate-review', 'review:read', 8, 'permission:review:read'],
  ] as const) {
    await prisma.systemMenu.upsert({
      where: { code },
      update: { name, path: `/mall-admin/${key}`, icon, component: 'views/catalog/resource', permission, parentId: mallMenu.id, order, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code, name, path: `/mall-admin/${key}`, icon, component: 'views/catalog/resource', permission, parentId: mallMenu.id, order, type: 'menu' },
    });
  }

  for (const [parentKey, name, permission] of [
    ['coupons', '新增优惠券', 'coupon:create'], ['coupons', '编辑优惠券', 'coupon:update'], ['coupons', '删除优惠券', 'coupon:delete'],
    ['recharge-packages', '新增充值套餐', 'recharge-package:create'], ['recharge-packages', '编辑充值套餐', 'recharge-package:update'], ['recharge-packages', '删除充值套餐', 'recharge-package:delete'],
    ['recharge-activities', '新增充值活动', 'recharge-activity:create'], ['recharge-activities', '编辑充值活动', 'recharge-activity:update'], ['recharge-activities', '删除充值活动', 'recharge-activity:delete'],
    ['balance-accounts', '调整客户余额', 'balance:update'], ['reviews', '审核评价', 'review:audit'], ['reviews', '回复评价', 'review:reply'],
  ] as const) {
    const parent = await prisma.systemMenu.findFirst({ where: { code: `permission:${({ coupons: 'coupon:read', 'recharge-packages': 'recharge-package:read', 'recharge-activities': 'recharge-activity:read', 'balance-accounts': 'balance:read', reviews: 'review:read' } as Record<string, string>)[parentKey]}` }, select: { id: true } });
    await prisma.systemMenu.upsert({
      where: { code: `permission:${permission}` },
      update: { name, permission, parentId: parent?.id, order: 100, hidden: true, type: 'button', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${permission}`, name, permission, parentId: parent?.id, order: 100, hidden: true, type: 'button' },
    });
  }
  const mallMenus = await prisma.systemMenu.findMany({ where: { OR: [{ id: mallMenu.id }, { parentId: mallMenu.id }, { parent: { parentId: mallMenu.id } }] }, select: { id: true } });
  await prisma.tenantMenuGrant.createMany({ data: mallMenus.map((menu) => ({ tenantId: defaultTenant.id, systemMenuId: menu.id })), skipDuplicates: true });

  await prisma.platformSetting.upsert({
    where: { key: 'appearance' },
    update: {
      name: '后台基础配置',
      description: '租户后台导航和视觉规范',
    },
    create: {
      key: 'appearance',
      name: '后台基础配置',
      description: '租户后台导航和视觉规范',
      value: {
        navigationMode: 'module', themeColor: '#18A058', fontSize: 14,
        density: 'comfortable', dialogStyle: 'adaptive', borderRadius: 8,
      },
    },
  });

  const businessModules = new Map<string, number>();
  for (const [code, name, icon, order] of [
    ['module:core', '基础资料', 'material-symbols:dataset-outline', 1],
    ['module:erp', '进销存', 'material-symbols:warehouse-outline', 2],
    ['module:mall', '商城', 'material-symbols:storefront-outline', 3],
    ['module:system', '系统管理', 'material-symbols:settings-outline', 9],
  ] as const) {
    const moduleMenu = await prisma.systemMenu.upsert({
      where: { code },
      update: { name, icon, order, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code, name, icon, order, type: 'menu' },
    });
    businessModules.set(code, moduleMenu.id);
  }

  await prisma.systemMenu.update({ where: { id: catalogMenu.id }, data: { parentId: businessModules.get('module:core'), order: 1 } });
  await prisma.systemMenu.update({ where: { id: supplyMenu.id }, data: { parentId: businessModules.get('module:erp'), order: 2 } });
  await prisma.systemMenu.update({ where: { id: salesMenu.id }, data: { parentId: businessModules.get('module:erp'), order: 3 } });
  await prisma.systemMenu.update({ where: { id: mallMenu.id }, data: { parentId: businessModules.get('module:mall'), order: 2 } });
  await prisma.systemMenu.update({ where: { id: systemMenu.id }, data: { parentId: businessModules.get('module:system'), name: '后台管理', order: 1 } });

  for (const key of ['warehouses', 'suppliers']) {
    const id = menuIdByKey.get(key);
    if (id) await prisma.systemMenu.update({ where: { id }, data: { parentId: businessModules.get('module:erp') } });
  }
  for (const key of ['customers', 'banners', 'hot-searches']) {
    const id = menuIdByKey.get(key);
    if (id) await prisma.systemMenu.update({ where: { id }, data: { parentId: businessModules.get('module:mall') } });
  }

  for (const [prefix, name, path, parentCode, order] of [
    ['erp-product', '进销存货品', '/erp/products', 'module:erp', 1],
    ['mall-product', '商城商品', '/mall-admin/products', 'module:mall', 1],
  ] as const) {
    const parentId = businessModules.get(parentCode)!;
    const viewMenu = await prisma.systemMenu.upsert({
      where: { code: `permission:${prefix}:read` },
      update: { name, path, icon: 'material-symbols:inventory-2-outline', component: 'views/catalog/resource', permission: `${prefix}:read`, parentId, order, hidden: false, type: 'menu', isEnabled: true, defaultGranted: true, deletedAt: null },
      create: { code: `permission:${prefix}:read`, name, path, icon: 'material-symbols:inventory-2-outline', component: 'views/catalog/resource', permission: `${prefix}:read`, parentId, order, type: 'menu' },
    });
    for (const [action, actionName, actionOrder] of [['create', '新增', 1], ['update', '编辑', 2], ['delete', prefix === 'mall-product' ? '下架' : '删除', 3]] as const) {
      const permission = `${prefix}:${action}`;
      await prisma.systemMenu.upsert({
        where: { code: `permission:${permission}` },
        update: { name: `${actionName}${name}`, permission, parentId: viewMenu.id, order: actionOrder, hidden: true, type: 'button', isEnabled: true, defaultGranted: true, deletedAt: null },
        create: { code: `permission:${permission}`, name: `${actionName}${name}`, permission, parentId: viewMenu.id, order: actionOrder, hidden: true, type: 'button' },
      });
    }
  }

  const refreshedMenus = await prisma.systemMenu.findMany({
    where: { deletedAt: null, isEnabled: true },
    select: { id: true },
  });
  await prisma.tenantMenuGrant.createMany({
    data: refreshedMenus.map(menu => ({ tenantId: defaultTenant.id, systemMenuId: menu.id })),
    skipDuplicates: true,
  });

  const activePlanMenus = await prisma.systemMenu.findMany({
    where: { deletedAt: null, isEnabled: true },
    select: { id: true, parentId: true, defaultGranted: true },
  });
  const activePlanMenuById = new Map(activePlanMenus.map((menu) => [menu.id, menu]));
  const defaultPlanMenuIds = new Set<number>();
  for (const menu of activePlanMenus.filter((item) => item.defaultGranted)) {
    let current: { id: number; parentId: number | null } | undefined = menu;
    while (current) {
      defaultPlanMenuIds.add(current.id);
      current = current.parentId ? activePlanMenuById.get(current.parentId) : undefined;
    }
  }
  await prisma.saasPlanMenuGrant.createMany({
    data: [freePlan.id, proPlan.id].flatMap((planId) => (
      [...defaultPlanMenuIds].map((systemMenuId) => ({ planId, systemMenuId }))
    )),
    skipDuplicates: true,
  });

  console.log('✅ 默认租户已开通全部系统功能，管理员在租户上限内自动拥有权限');
  console.log('✅ 默认套餐功能目录已同步，新租户将按套餐开通菜单');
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
