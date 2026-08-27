import { apiDefinitions, type Address, type BalanceAccount, type BalanceLog, type Banner, type CartItem, type Category, type Coupon, type CouponReceive, type CustomerTokens, type Order, type Payment, type Product, type RechargeActivity, type RechargePackage, type Review, type WechatPayParameters } from './api/generated'
import type { components } from './api/schema'

export * from './api/generated'

type Env = Record<string, string | undefined>
type AddressRequest = components['schemas']['AddressDto']
type CheckoutRequest = components['schemas']['CheckoutDto']
type ReviewRequest = components['schemas']['CreateReviewDto']
type RechargeRequest = components['schemas']['RechargeDto']
type PayOrderRequest = components['schemas']['PayMallOrderDto']
type CouponUseRequest = components['schemas']['CouponUseDto']
type UniRuntime = {
  request?: (options: Record<string, unknown>) => unknown
  getStorageSync?: (key: string) => unknown
  setStorageSync?: (key: string, value: unknown) => void
  removeStorageSync?: (key: string) => void
  login?: (options: Record<string, unknown>) => unknown
  requestPayment?: (options: Record<string, unknown>) => unknown
}

const env = ((import.meta as ImportMeta & { env?: Env }).env || {})
const apiBase = (env.VITE_API_BASE_URL || '/api').replace(/\/$/, '')
const tenantCode = (env.VITE_TENANT_CODE || '').trim()
const tokenStorageKey = 'peach-mall.customer-tokens'
let accessToken = ''
let refreshRequest: Promise<CustomerTokens> | null = null

function uniRuntime(): UniRuntime | undefined {
  return (globalThis as { uni?: UniRuntime }).uni
}

function storageGet(key: string): string | null {
  const value = uniRuntime()?.getStorageSync?.(key)
  if (value !== undefined && value !== null && value !== '') return String(value)
  if (typeof localStorage !== 'undefined') return localStorage.getItem(key)
  return null
}

function storageSet(key: string, value: string) {
  const runtime = uniRuntime()
  if (runtime?.setStorageSync) runtime.setStorageSync(key, value)
  else if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
}

function storageRemove(key: string) {
  const runtime = uniRuntime()
  if (runtime?.removeStorageSync) runtime.removeStorageSync(key)
  else if (typeof localStorage !== 'undefined') localStorage.removeItem(key)
}

export function setCustomerTokens(tokens: CustomerTokens | null) {
  accessToken = tokens?.token || ''
  if (tokens) storageSet(tokenStorageKey, JSON.stringify(tokens))
  else storageRemove(tokenStorageKey)
}

export function restoreCustomerTokens(): CustomerTokens | null {
  try {
    const value = storageGet(tokenStorageKey)
    const tokens = value ? JSON.parse(value) as CustomerTokens : null
    if (tokens?.token && tokens.refreshToken) accessToken = tokens.token
    return tokens
  }
  catch {
    setCustomerTokens(null)
    return null
  }
}

export function hasCustomerSession() { return Boolean(restoreCustomerTokens()?.token) }

function pathWithId(path: string, id: number) { return path.replace('{id}', String(id)).replace('{skuId}', String(id)).replace('{productId}', String(id)).replace('{couponId}', String(id)).replace('{receiveId}', String(id)) }

function errorMessage(body: unknown, status: number) {
  if (body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string') return (body as { message: string }).message
  return `请求失败（${status}）`
}

async function send(path: string, init: RequestInit = {}): Promise<unknown> {
  const headerRecord: Record<string, string> = { 'content-type': 'application/json' }
  if (init.headers && typeof init.headers === 'object') {
    if (Array.isArray(init.headers)) init.headers.forEach(([key, value]) => { headerRecord[key.toLowerCase()] = value })
    else Object.entries(init.headers as Record<string, string>).forEach(([key, value]) => { headerRecord[key.toLowerCase()] = value })
  }
  if (tenantCode) headerRecord['x-tenant-code'] = tenantCode
  if (accessToken) headerRecord.authorization = `Bearer ${accessToken}`
  const runtime = uniRuntime()

  if (runtime?.request) {
    const response = await new Promise<{ statusCode: number; data: unknown }>((resolve, reject) => {
      runtime.request?.({ url: `${apiBase}${path}`, method: init.method || 'GET', data: init.body ? JSON.parse(String(init.body)) : undefined, header: headerRecord, success: resolve, fail: reject })
    })
    return handleResponse(response.statusCode, response.data)
  }

  const response = await fetch(`${apiBase}${path}`, { ...init, headers: new Headers(headerRecord) })
  const body = await response.json().catch(() => null)
  return handleResponse(response.status, body)
}

async function handleResponse(status: number, body: unknown): Promise<unknown> {
  if (status === 401) throw new UnauthorizedError()
  if (status < 200 || status >= 300) throw new Error(errorMessage(body, status))
  // The backend TransformInterceptor is the sole response envelope. Keeping
  // the unwrap here means every page consumes the OpenAPI data shape.
  if (body && typeof body === 'object' && 'data' in body) return (body as { data: unknown }).data
  return body
}

class UnauthorizedError extends Error {}

async function request<T>(path: string, init: RequestInit = {}, allowRefresh = true): Promise<T> {
  try {
    return await send(path, init) as T
  }
  catch (error) {
    if (!(error instanceof UnauthorizedError) || !allowRefresh) {
      if (error instanceof UnauthorizedError) setCustomerTokens(null)
      throw error
    }
    const tokens = restoreCustomerTokens()
    if (!tokens?.refreshToken) {
      setCustomerTokens(null)
      throw new Error('登录已过期')
    }
    try {
      refreshRequest ||= request<CustomerTokens>(apiDefinitions.refresh[1], { method: 'POST', body: JSON.stringify({ refreshToken: tokens.refreshToken }) }, false)
      const refreshed = await refreshRequest
      setCustomerTokens(refreshed)
      return request<T>(path, init, false)
    }
    catch {
      setCustomerTokens(null)
      throw new Error('登录已过期，请重新登录')
    }
    finally { refreshRequest = null }
  }
}

export async function wechatLogin(nickname?: string): Promise<CustomerTokens> {
  const runtime = uniRuntime()
  if (!runtime?.login) throw new Error('当前平台不支持微信登录')
  const result = await new Promise<{ code?: string }>((resolve, reject) => runtime.login?.({ provider: 'weixin', success: resolve, fail: reject }))
  if (!result.code) throw new Error('未获取到微信授权码')
  const tokens = await request<CustomerTokens>(apiDefinitions.wechatLogin[1], { method: 'POST', body: JSON.stringify({ code: result.code, nickname }) })
  setCustomerTokens(tokens)
  return tokens
}

export async function requestWechatPayment(parameters: WechatPayParameters) {
  const runtime = uniRuntime()
  if (!runtime?.requestPayment) throw new Error('当前平台不支持微信支付')
  await new Promise<void>((resolve, reject) => runtime.requestPayment?.({ ...parameters, success: () => resolve(), fail: reject }))
}

export const mallApi = {
  products: (keyword?: string) => request<Product[]>(`${apiDefinitions.products[1]}${keyword?.trim() ? `?keyword=${encodeURIComponent(keyword.trim())}` : ''}`),
  product: (id: number) => request<Product | null>(pathWithId(apiDefinitions.product[1], id)),
  categories: () => request<Category[]>(apiDefinitions.categories[1]),
  banners: () => request<Banner[]>(apiDefinitions.banners[1]),
  hotSearches: () => request<Array<{ id: number; keyword: string }>>(apiDefinitions.hotSearches[1]),
  login: async (account: string, password: string) => { const tokens = await request<CustomerTokens>(apiDefinitions.login[1], { method: 'POST', body: JSON.stringify({ account, password }) }); setCustomerTokens(tokens); return tokens },
  wechatLogin,
  addresses: () => request<Address[]>(apiDefinitions.addresses[1]),
  addAddress: (address: AddressRequest) => request<Address>(apiDefinitions.address[1], { method: 'POST', body: JSON.stringify(address) }),
  updateAddress: (id: number, address: Partial<AddressRequest>) => request<Address>(pathWithId(apiDefinitions.updateAddress[1], id), { method: 'PATCH', body: JSON.stringify(address) }),
  deleteAddress: (id: number) => request<unknown>(pathWithId(apiDefinitions.deleteAddress[1], id), { method: 'DELETE' }),
  cart: () => request<CartItem[]>(apiDefinitions.cart[1]),
  putCart: (skuId: number, quantity: number, selected = true) => request<CartItem>(apiDefinitions.upsertCart[1], { method: 'POST', body: JSON.stringify({ skuId, quantity, selected }) }),
  deleteCart: (skuId: number) => request<unknown>(pathWithId(apiDefinitions.deleteCart[1], skuId), { method: 'DELETE' }),
  favorites: () => request<unknown[]>(apiDefinitions.favorites[1]),
  toggleFavorite: (productId: number) => request<{ favorite: boolean }>(pathWithId(apiDefinitions.toggleFavorite[1], productId), { method: 'POST' }),
  browse: (productId: number) => request<unknown>(pathWithId(apiDefinitions.browse[1], productId), { method: 'POST' }),
  history: () => request<unknown[]>(apiDefinitions.history[1]),
  orders: () => request<Order[]>(apiDefinitions.orders[1]),
  order: (id: number) => request<Order | null>(pathWithId(apiDefinitions.order[1], id)),
  checkout: (payload: CheckoutRequest) => request<Order>(apiDefinitions.checkout[1], { method: 'POST', body: JSON.stringify(payload) }),
  payOrder: (id: number, method: PayOrderRequest['method']) => request<{ payment: Payment; payParameters: WechatPayParameters | null }>(pathWithId(apiDefinitions.payOrder[1], id), { method: 'POST', body: JSON.stringify({ method } satisfies PayOrderRequest) }),
  cancelOrder: (id: number) => request<unknown>(pathWithId(apiDefinitions.cancelOrder[1], id), { method: 'POST' }),
  receiveOrder: (id: number) => request<Order>(pathWithId(apiDefinitions.receiveOrder[1], id), { method: 'POST' }),
  coupons: () => request<Coupon[]>(apiDefinitions.coupons[1]),
  claimCoupon: (couponId: number) => request<CouponReceive>(pathWithId(apiDefinitions.claimCoupon[1], couponId), { method: 'POST' }),
  couponReceives: () => request<CouponReceive[]>(apiDefinitions.couponReceives[1]),
  exchangeCoupon: (code: string) => request<CouponReceive>(apiDefinitions.exchangeCoupon[1], { method: 'POST', body: JSON.stringify({ code }) }),
  useCoupon: (payload: CouponUseRequest) => request<CouponReceive>(apiDefinitions.useCoupon[1], { method: 'POST', body: JSON.stringify(payload) }),
  returnCoupon: (receiveId: number) => request<CouponReceive>(pathWithId(apiDefinitions.returnCoupon[1], receiveId), { method: 'POST' }),
  reviews: () => request<Review[]>(apiDefinitions.reviews[1]),
  createReview: (payload: ReviewRequest) => request<Review>(apiDefinitions.createReview[1], { method: 'POST', body: JSON.stringify(payload) }),
  balance: () => request<BalanceAccount>(apiDefinitions.balance[1]),
  balanceLogs: () => request<BalanceLog[]>(apiDefinitions.balanceLogs[1]),
  rechargeOptions: () => request<{ packages: RechargePackage[]; activities: RechargeActivity[] }>(apiDefinitions.rechargeOptions[1]),
  recharge: (amount: number, packageId?: number, activityId?: number) => request<{ payParameters?: WechatPayParameters | null }>(apiDefinitions.recharge[1], { method: 'POST', body: JSON.stringify({ amount, packageId, activityId } satisfies RechargeRequest) }),
}
