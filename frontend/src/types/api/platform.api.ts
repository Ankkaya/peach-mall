import type {
  CreateSaasPlanDto,
  CreateTenantDto,
  CreateMenuDto,
  Menu,
  PlatformUser,
  SaasPlan,
  Tenant,
  TenantSubscription,
  SubscriptionStatus,
  UpdateSaasPlanDto,
  UpdateMenuDto,
  UpdateTenantDto,
} from '@/types'

export interface PlatformLoginParams {
  username: string
  password: string
}

export interface PlatformAuthResponse {
  user: PlatformUser
  token: string
}

export namespace PlatformAuthApi {
  export type Login = PlatformAuthResponse
  export type GetCurrentUser = PlatformUser
  export type Logout = { success: boolean }
}

export namespace PlatformSaasApi {
  export interface DashboardOverview {
    tenants: {
      total: number
      active: number
      disabled: number
      addedThisMonth: number
    }
    subscriptions: {
      active: number
      expiringSoon: number
      expired: number
      canceled: number
    }
    plans: Array<{
      id: number
      name: string
      tenantCount: number
    }>
    platformAccounts: {
      total: number
      enabled: number
    }
    recentTenants: Array<{
      id: number
      name: string
      code: string
      isEnabled: boolean
      createdAt: string
      subscription?: {
        status: SubscriptionStatus
        expiresAt?: string | null
        plan: { name: string }
      } | null
    }>
    generatedAt: string
  }

  export type TenantList = Tenant[]
  export type TenantDetail = Tenant
  export type CreateTenant = Tenant
  export type UpdateTenant = Tenant
  export type DeleteTenant = { id: number }
  export type TenantMenuList = Menu[]
  export type UpdateTenantMenuGrants = Menu[]
  export type CreateTenantParams = CreateTenantDto
  export type UpdateTenantParams = UpdateTenantDto
  export type UpdateTenantMenuGrantsParams = { menuIds: number[] }

  export type MenuList = Menu[]
  export type MenuDetail = Menu
  export type CreateMenu = Menu
  export type UpdateMenu = Menu
  export type DeleteMenu = Menu
  export type BatchDeleteMenus = { count: number; ids: number[] }
  export type CreateMenuParams = CreateMenuDto
  export type UpdateMenuParams = UpdateMenuDto
  export type BatchDeleteMenusParams = { ids: number[] }

  export type PlanList = SaasPlan[]
  export type PlanDetail = SaasPlan
  export type CreatePlan = SaasPlan
  export type UpdatePlan = SaasPlan
  export type DeletePlan = { id: number }
  export type CreatePlanParams = CreateSaasPlanDto
  export type UpdatePlanParams = UpdateSaasPlanDto

  export type SubscriptionList = TenantSubscription[]
  export type CancelSubscription = TenantSubscription
}

export interface TenantAdminAccount {
  id: number
  username: string
  name?: string | null
  email?: string | null
  isEnabled: boolean
  createdAt: string
  updatedAt: string
}

export interface CreatePlatformAccountParams {
  username: string
  password: string
  name?: string
  email?: string
  isEnabled?: boolean
  isSuperAdmin?: boolean
  permissions?: string[]
}

export interface UpdatePlatformAccountParams {
  name?: string | null
  email?: string | null
  isEnabled?: boolean
  isSuperAdmin?: boolean
  permissions?: string[]
}

export interface CreateTenantAdminParams {
  username: string
  password: string
  name?: string
  email?: string
}

export interface UpdateTenantAdminParams {
  name?: string | null
  email?: string | null
  isEnabled?: boolean
}

export namespace PlatformAccountsApi {
  export type List = PlatformUser[]
  export type Create = PlatformUser
  export type Update = PlatformUser
  export type ResetPassword = PlatformUser
  export type Delete = { id: number }
}

export namespace TenantAdminsApi {
  export type List = TenantAdminAccount[]
  export type Create = TenantAdminAccount
  export type Update = TenantAdminAccount
  export type ResetPassword = TenantAdminAccount
}
