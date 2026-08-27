export function notify(message: string, icon: 'none' | 'success' | 'error' = 'none') {
  const runtime = (globalThis as { uni?: { showToast?: (options: Record<string, unknown>) => void } }).uni
  runtime?.showToast?.({ title: message, icon })
}

export function go(path: string, query?: Record<string, string | number>) {
  const suffix = query ? `?${Object.entries(query).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join('&')}` : ''
  ;(globalThis as { uni?: { navigateTo?: (options: { url: string }) => void } }).uni?.navigateTo?.({ url: `${path}${suffix}` })
}

export function back() { (globalThis as { uni?: { navigateBack?: () => void } }).uni?.navigateBack?.() }

export function setLocal(key: string, value: string) {
  const runtime = (globalThis as { uni?: { setStorageSync?: (key: string, value: string) => void } }).uni
  if (runtime?.setStorageSync) runtime.setStorageSync(key, value)
  else if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
}

export function localValue(key: string) {
  const runtime = (globalThis as { uni?: { getStorageSync?: (key: string) => unknown } }).uni
  const value = runtime?.getStorageSync?.(key)
  return value === undefined || value === null ? (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null) : String(value)
}

export function routeQuery(): Record<string, string> {
  const pages = (globalThis as { getCurrentPages?: () => Array<{ options?: Record<string, string> }> }).getCurrentPages?.() || []
  return pages[pages.length - 1]?.options || {}
}

export function money(value: unknown) { return Number(value || 0).toFixed(2) }
export function imageOf(item: any) { return item?.mainImage || item?.mallInfo?.mainImage || item?.images?.[0] || item?.skus?.find((sku: any) => sku.isDefault)?.image || item?.skus?.[0]?.image || '' }
export function productPrice(item: any) {
  const prices = (item?.skus || []).map((sku: any) => Number(sku.salePrice)).filter(Number.isFinite)
  return prices.length ? Math.min(...prices).toFixed(2) : '0.00'
}
