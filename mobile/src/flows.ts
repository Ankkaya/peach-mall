import { mallApi, type Address, type CartItem, type CouponReceive, type Order, type Product } from './api'

export async function loadHome() {
  const [banners, categories, products, hotSearches] = await Promise.all([
    mallApi.banners(), mallApi.categories(), mallApi.products(), mallApi.hotSearches(),
  ])
  return { banners, categories, products, hotSearches }
}

export async function searchProducts(keyword: string) { return mallApi.products(keyword.trim()) }
export async function loadProduct(productId: number) { return mallApi.product(productId) }
export async function addToCart(skuId: number, quantity = 1) { return mallApi.putCart(skuId, quantity) }
export async function checkoutSnapshot() {
  const [cart, addresses, coupons] = await Promise.all([mallApi.cart(), mallApi.addresses(), mallApi.couponReceives()])
  return { cart, addresses, coupons: coupons.filter((item: CouponReceive) => item.status === 'UNUSED') }
}

export async function submitCheckout(payload: { addressId?: number; couponReceiveId?: number; remark?: string }) {
  return mallApi.checkout(payload)
}

export async function payOrder(order: Order, method: 'WECHAT' | 'BALANCE') {
  const result = await mallApi.payOrder(order.id, method)
  return result
}

export async function couponAndBalance() {
  const [coupons, receives, balance] = await Promise.all([mallApi.coupons(), mallApi.couponReceives(), mallApi.balance()])
  return { coupons, receives, balance }
}

export function selectedCartItems(items: CartItem[]) { return items.filter(item => item.selected) }
export function defaultAddress(addresses: Address[]) { return addresses.find(item => item.isDefault) || addresses[0] }
export function productPrice(product: Product) {
  const prices = product.skus.map(item => Number(item.salePrice)).filter(Number.isFinite)
  return prices.length ? Math.min(...prices) : 0
}
