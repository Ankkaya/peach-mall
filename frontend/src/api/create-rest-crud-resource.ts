import type { ApiClient } from './request'
import type { CrudResource, PageResult } from '@/types/table'

interface RestCrudResourceOptions {
  client: ApiClient
  basePath: string
  batchDeletePath?: string
}

function normalizeBasePath(value: string) {
  const path = value.trim()
  if (!path) throw new Error('CRUD resource basePath is required')
  return `/${path.replace(/^\/+|\/+$/g, '')}`
}

export function createRestCrudResource<
  T,
  Query extends Record<string, unknown>,
  Create,
  Update,
  Key extends string | number = number,
>(options: RestCrudResourceOptions): CrudResource<T, Query, Create, Update, Key> {
  const basePath = normalizeBasePath(options.basePath)
  const batchDeletePath = options.batchDeletePath
    ? normalizeBasePath(options.batchDeletePath)
    : `${basePath}/batch`

  return {
    list: (query) => options.client.get<PageResult<T> | T[]>(basePath, { params: query }),
    create: (data) => options.client.post<T>(basePath, data),
    update: (id, data) => options.client.patch<T>(`${basePath}/${id}`, data),
    remove: (id) => options.client.delete<unknown>(`${basePath}/${id}`),
    removeMany: (ids) => options.client.delete<unknown>(batchDeletePath, { data: { ids } }),
  }
}
