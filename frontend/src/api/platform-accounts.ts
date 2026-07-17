import { platformApi } from './request'
import type {
  CreatePlatformAccountParams,
  CreateTenantAdminParams,
  PlatformAccountsApi,
  TenantAdminsApi,
  UpdatePlatformAccountParams,
  UpdateTenantAdminParams,
} from '@/types/api/platform.api'

export const getPlatformAccounts = () =>
  platformApi.get<PlatformAccountsApi.List>('/platform/accounts')

export const createPlatformAccount = (data: CreatePlatformAccountParams) =>
  platformApi.post<PlatformAccountsApi.Create>('/platform/accounts', data)

export const updatePlatformAccount = (id: number, data: UpdatePlatformAccountParams) =>
  platformApi.patch<PlatformAccountsApi.Update>(`/platform/accounts/${id}`, data)

export const resetPlatformAccountPassword = (id: number, password: string) =>
  platformApi.patch<PlatformAccountsApi.ResetPassword>(`/platform/accounts/${id}/password`, { password })

export const deletePlatformAccount = (id: number) =>
  platformApi.delete<PlatformAccountsApi.Delete>(`/platform/accounts/${id}`)

export const getTenantAdmins = (tenantId: number) =>
  platformApi.get<TenantAdminsApi.List>(`/platform/tenants/${tenantId}/admins`)

export const createTenantAdmin = (tenantId: number, data: CreateTenantAdminParams) =>
  platformApi.post<TenantAdminsApi.Create>(`/platform/tenants/${tenantId}/admins`, data)

export const updateTenantAdmin = (
  tenantId: number,
  userId: number,
  data: UpdateTenantAdminParams,
) => platformApi.patch<TenantAdminsApi.Update>(`/platform/tenants/${tenantId}/admins/${userId}`, data)

export const resetTenantAdminPassword = (tenantId: number, userId: number, password: string) =>
  platformApi.patch<TenantAdminsApi.ResetPassword>(
    `/platform/tenants/${tenantId}/admins/${userId}/password`,
    { password },
  )
