import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore, usePlatformAuthStore } from '@/store'
import { APP_TITLE } from '@/constants/app'
import { OBSERVABILITY_MODE } from '@/observability/observability-mode'
import { systemLogParentRoute, systemLogRoutes } from './system-log-routes'
import { findFirstPlatformHome, platformLogRoutes } from './platform-log-routes'
import { finishRouteProgress, startRouteProgress } from '@/utils/nprogress'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/login/index.vue'),
      meta: { public: true }
    },
    {
      path: '/catalog',
      component: () => import('@/views/layout/index.vue'),
      redirect: '/catalog/products',
      meta: { title: '商品主数据' },
      children: [
        { path: 'products', name: 'catalog-products', component: () => import('@/views/catalog/resource.vue'), meta: { title: '商品主数据', permission: 'product:read' } },
        { path: 'units', name: 'catalog-units', component: () => import('@/views/catalog/resource.vue'), meta: { title: '计量单位', permission: 'unit:read' } },
        { path: 'categories', name: 'catalog-categories', component: () => import('@/views/catalog/resource.vue'), meta: { title: '商品分类', permission: 'category:read' } },
        { path: 'brands', name: 'catalog-brands', component: () => import('@/views/catalog/resource.vue'), meta: { title: '品牌管理', permission: 'brand:read' } },
        { path: 'warehouses', name: 'catalog-warehouses', component: () => import('@/views/catalog/resource.vue'), meta: { title: '仓库管理', permission: 'warehouse:read' } },
        { path: 'suppliers', name: 'catalog-suppliers', component: () => import('@/views/catalog/resource.vue'), meta: { title: '供应商', permission: 'supplier:read' } },
        { path: 'customers', name: 'catalog-customers', component: () => import('@/views/catalog/resource.vue'), meta: { title: '商城客户', permission: 'customer:read' } },
        { path: 'banners', name: 'catalog-banners', component: () => import('@/views/catalog/resource.vue'), meta: { title: '商城轮播', permission: 'banner:read' } },
        { path: 'hot-searches', name: 'catalog-mall-hot-searches', component: () => import('@/views/catalog/resource.vue'), meta: { title: '热门搜索', permission: 'mall-hot-search:read' } },
      ]
    },
    {
      path: '/erp',
      component: () => import('@/views/layout/index.vue'),
      redirect: '/erp/products',
      meta: { title: '进销存' },
      children: [
        { path: 'products', name: 'erp-products', component: () => import('@/views/catalog/resource.vue'), meta: { title: '进销存货品', permission: 'erp-product:read' } },
      ]
    },
    {
      path: '/supply', component: () => import('@/views/layout/index.vue'), redirect: '/supply/inventories', meta: { title: '库存与采购' },
      children: [
        { path: 'inventories', name: 'catalog-inventories', component: () => import('@/views/catalog/resource.vue'), meta: { title: '库存余额', permission: 'inventory:read' } },
        { path: 'inventory-logs', name: 'catalog-inventory-logs', component: () => import('@/views/catalog/resource.vue'), meta: { title: '库存流水', permission: 'inventory:read' } },
        { path: 'purchases', name: 'catalog-purchases', component: () => import('@/views/catalog/resource.vue'), meta: { title: '采购单', permission: 'purchase:read' } },
        { path: 'purchase-receipts', name: 'catalog-purchase-receipts', component: () => import('@/views/catalog/resource.vue'), meta: { title: '采购入库', permission: 'purchase-receipt:read' } },
        { path: 'purchase-returns', name: 'catalog-purchase-returns', component: () => import('@/views/catalog/resource.vue'), meta: { title: '采购退货', permission: 'purchase-return:read' } },
        { path: 'transfers', name: 'catalog-transfers', component: () => import('@/views/catalog/resource.vue'), meta: { title: '库存调拨', permission: 'transfer:read' } },
        { path: 'adjustments', name: 'catalog-adjustments', component: () => import('@/views/catalog/resource.vue'), meta: { title: '库存盘点', permission: 'adjustment:read' } },
      ]
    },
    {
      path: '/mall-admin', component: () => import('@/views/layout/index.vue'), redirect: '/mall-admin/coupons', meta: { title: '商城营销' },
      children: [
        { path: 'products', name: 'mall-admin-products', component: () => import('@/views/catalog/resource.vue'), meta: { title: '商城商品', permission: 'mall-product:read' } },
        { path: 'coupons', name: 'mall-admin-coupons', component: () => import('@/views/catalog/resource.vue'), meta: { title: '优惠券', permission: 'coupon:read' } },
        { path: 'coupon-exchange-codes', name: 'mall-admin-coupon-exchange-codes', component: () => import('@/views/catalog/resource.vue'), meta: { title: '优惠券兑换码', permission: 'coupon:read' } },
        { path: 'coupon-receives', name: 'mall-admin-coupon-receives', component: () => import('@/views/catalog/resource.vue'), meta: { title: '领券记录', permission: 'coupon:read' } },
        { path: 'balance-accounts', name: 'mall-admin-balance-accounts', component: () => import('@/views/catalog/resource.vue'), meta: { title: '客户余额', permission: 'balance:read' } },
        { path: 'recharge-packages', name: 'mall-admin-recharge-packages', component: () => import('@/views/catalog/resource.vue'), meta: { title: '充值套餐', permission: 'recharge-package:read' } },
        { path: 'recharge-activities', name: 'mall-admin-recharge-activities', component: () => import('@/views/catalog/resource.vue'), meta: { title: '充值活动', permission: 'recharge-activity:read' } },
        { path: 'recharge-orders', name: 'mall-admin-recharge-orders', component: () => import('@/views/catalog/resource.vue'), meta: { title: '充值订单', permission: 'balance:read' } },
        { path: 'reviews', name: 'mall-admin-reviews', component: () => import('@/views/catalog/resource.vue'), meta: { title: '商品评价', permission: 'review:read' } },
      ]
    },
    {
      path: '/sales', component: () => import('@/views/layout/index.vue'), redirect: '/sales/orders', meta: { title: '销售履约' },
      children: [
        { path: 'orders', name: 'sales-orders', component: () => import('@/views/catalog/resource.vue'), meta: { title: '销售订单', permission: 'order:read' } },
        { path: 'shipments', name: 'sales-shipments', component: () => import('@/views/catalog/resource.vue'), meta: { title: '发货管理', permission: 'shipment:read' } },
        { path: 'sale-returns', name: 'sales-sale-returns', component: () => import('@/views/catalog/resource.vue'), meta: { title: '销售退货', permission: 'sale-return:read' } },
        { path: 'payments', name: 'sales-payments', component: () => import('@/views/catalog/resource.vue'), meta: { title: '支付记录', permission: 'payment:read' } },
        { path: 'payment-refunds', name: 'sales-payment-refunds', component: () => import('@/views/catalog/resource.vue'), meta: { title: '退款记录', permission: 'payment-refund:read' } },
        { path: 'print-templates', name: 'sales-print-templates', component: () => import('@/views/catalog/resource.vue'), meta: { title: '打印模板', permission: 'print-template:read' } },
        { path: 'printers', name: 'sales-printers', component: () => import('@/views/catalog/resource.vue'), meta: { title: '打印机', permission: 'printer:read' } },
        { path: 'printer-configs', name: 'sales-printer-configs', component: () => import('@/views/catalog/resource.vue'), meta: { title: '打印配置', permission: 'printer-config:read' } },
      ]
    },
    {
      path: '/platform/login',
      name: 'platform-login',
      component: () => import('@/views/platform/login/index.vue'),
      meta: { platformPublic: true, title: '平台登录' }
    },
    {
      path: '/',
      component: () => import('@/views/layout/index.vue'),
      redirect: '/dashboard',
      children: [
        {
          path: 'dashboard',
          name: 'dashboard',
          component: () => import('@/views/dashboard/index.vue'),
          meta: { title: '首页' }
        }
      ]
    },
    {
      path: '/system',
      component: () => import('@/views/layout/index.vue'),
      redirect: '/system/users',
      meta: { title: '系统管理' },
      children: [
        {
          path: 'users',
          name: 'system-users',
          component: () => import('@/views/system/users/index.vue'),
          meta: { title: '用户管理', permission: 'system:user:view' }
        },
        {
          path: 'roles',
          name: 'system-roles',
          component: () => import('@/views/system/roles/index.vue'),
          meta: { title: '角色管理', permission: 'system:role:view' }
        },
        {
          path: 'menus',
          name: 'system-menus',
          component: () => import('@/views/system/menus/index.vue'),
          meta: { title: '菜单管理', permission: 'system:menu:view' }
        },
        {
          path: 'settings',
          name: 'system-settings',
          component: () => import('@/views/system/settings/index.vue'),
          meta: { title: '系统配置', permission: 'system:setting:view' }
        },
        {
          path: 'dictionaries',
          name: 'system-dictionaries',
          component: () => import('@/views/system/dictionaries/index.vue'),
          meta: { title: '字典管理', permission: 'system:dictionary:view' }
        },
        systemLogParentRoute(OBSERVABILITY_MODE),
        ...systemLogRoutes(OBSERVABILITY_MODE),
        {
          path: 'upload-records',
          name: 'upload-records',
          component: () => import('@/views/system/upload-records/index.vue'),
          meta: { title: '上传记录', permission: 'system:upload-record:view' }
        }
      ]
    },
    {
      path: '/redirect',
      component: () => import('@/views/layout/index.vue'),
      meta: { hidden: true },
      children: [
        {
          path: '',
          component: () => import('@/views/layout/components/Redirect.vue'),
          meta: { hidden: true }
        }
      ]
    },
    {
      path: '/platform',
      component: () => import('@/views/platform/layout/index.vue'),
      redirect: '/platform/dashboard',
      meta: { platform: true, title: '平台控制台' },
      children: [
        {
          path: 'dashboard',
          name: 'platform-dashboard',
          component: () => import('@/views/platform/dashboard/index.vue'),
          meta: { platform: true, title: '平台总览' }
        },
        {
          path: 'accounts',
          name: 'platform-accounts',
          component: () => import('@/views/platform/accounts/index.vue'),
          meta: { platform: true, title: '平台账号', permission: 'platform:account:view' }
        },
        {
          path: 'tenants',
          name: 'platform-tenants',
          component: () => import('@/views/platform/tenants/index.vue'),
          meta: { platform: true, title: '租户管理', permission: 'platform:tenant:view' }
        },
        {
          path: 'menus',
          name: 'platform-menus',
          component: () => import('@/views/platform/menus/index.vue'),
          meta: { platform: true, title: '菜单管理', permission: 'platform:menu:view' }
        },
        {
          path: 'plans',
          name: 'platform-plans',
          component: () => import('@/views/platform/plans/index.vue'),
          meta: { platform: true, title: '套餐管理', permission: 'platform:plan:view' }
        },
        {
          path: 'subscriptions',
          name: 'platform-subscriptions',
          component: () => import('@/views/platform/subscriptions/index.vue'),
          meta: { platform: true, title: '订阅管理', permission: 'platform:subscription:view' }
        },
        ...platformLogRoutes(OBSERVABILITY_MODE),
      ]
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/dashboard'
    }
  ]
})

// 路由守卫
router.beforeEach(async (to, _from, next) => {
  startRouteProgress()
  const authStore = useAuthStore()
  const platformAuthStore = usePlatformAuthStore()

  if (to.meta.platformPublic) {
    next()
    return
  }

  if (to.meta.public) {
    next()
    return
  }

  if (to.meta.platform) {
    if (!platformAuthStore.isLoggedIn) {
      next({ name: 'platform-login', query: { redirect: to.fullPath } })
      return
    }

    if (!platformAuthStore.user) {
      try {
        await platformAuthStore.init()
      } catch {
        next({ name: 'platform-login' })
        return
      }
    }

    const permission = to.meta.permission as string | string[] | undefined
    if (!platformAuthStore.hasPermission(permission)) {
      const fallback = findFirstPlatformHome(
        permission => platformAuthStore.hasPermission(permission),
        OBSERVABILITY_MODE,
      ) ?? '/platform/dashboard'
      if (fallback && fallback !== to.path) {
        next({ path: fallback })
        return
      }
      next(false)
      return
    }

    next()
    return
  }

  if (!authStore.isLoggedIn) {
    next({ name: 'login', query: { redirect: to.fullPath } })
    return
  }

  if (!authStore.user) {
    try {
      await authStore.init()
    } catch (error) {
      next({ name: 'login' })
      return
    }
  }

  const permission = to.meta.permission as string | string[] | undefined
  if (!authStore.hasPermission(permission)) {
    next({ path: '/dashboard' })
    return
  }

  next()
})

router.afterEach((to) => {
  finishRouteProgress()
  const title = to.meta.title as string | undefined
  document.title = title ? `${title} - ${APP_TITLE}` : APP_TITLE
})

router.onError(() => {
  finishRouteProgress()
})

export default router
