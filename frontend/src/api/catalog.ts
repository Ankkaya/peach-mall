import { tenantApi } from './request'

export interface CatalogRecord {
  id: number
  [key: string]: unknown
}

export interface CatalogPage {
  list: CatalogRecord[]
  total: number
  page: number
  pageSize: number
}

export const listCatalog = (resource: string, params: Record<string, unknown>) =>
  tenantApi.get<CatalogPage | CatalogRecord[]>(`/${resource}`, { params })

export const createCatalog = (resource: string, data: Record<string, unknown>) =>
  tenantApi.post<CatalogRecord>(`/${resource}`, data)

export const updateCatalog = (resource: string, id: number, data: Record<string, unknown>) =>
  tenantApi.patch<CatalogRecord>(`/${resource}/${id}`, data)

export const deleteCatalog = (resource: string, id: number) =>
  tenantApi.delete<{ id: number }>(`/${resource}/${id}`)

export const postCatalogAction = (resource: string, id: number, action: string, data: Record<string, unknown> = {}) =>
  tenantApi.post<CatalogRecord>(`/${resource}/${id}/${action}`, data)

export const patchCatalogAction = (resource: string, id: number, action: string, data: Record<string, unknown> = {}) =>
  tenantApi.patch<CatalogRecord>(`/${resource}/${id}/${action}`, data)
