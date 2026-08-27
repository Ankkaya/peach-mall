/**
 * Generated from the public MallController contract.
 *
 * Keep this file limited to transport paths and response shapes. Business
 * code belongs in api.ts/flows.ts so regenerating the contract cannot change
 * authentication or tenant isolation behavior.
 */
export const apiDefinitions = {
  products: ['GET', '/mall/products'],
  product: ['GET', '/mall/products/{id}'],
  categories: ['GET', '/mall/categories'],
  banners: ['GET', '/mall/banners'],
  hotSearches: ['GET', '/mall/hot-searches'],
  login: ['POST', '/mall/auth/login'],
  wechatLogin: ['POST', '/mall/auth/wechat'],
  refresh: ['POST', '/mall/auth/refresh'],
  addresses: ['GET', '/mall/addresses'],
  address: ['POST', '/mall/addresses'],
  updateAddress: ['PATCH', '/mall/addresses/{id}'],
  deleteAddress: ['DELETE', '/mall/addresses/{id}'],
  cart: ['GET', '/mall/cart'],
  upsertCart: ['POST', '/mall/cart'],
  deleteCart: ['DELETE', '/mall/cart/{skuId}'],
  favorites: ['GET', '/mall/favorites'],
  toggleFavorite: ['POST', '/mall/favorites/{productId}/toggle'],
  browse: ['POST', '/mall/history/{productId}'],
  history: ['GET', '/mall/history'],
  orders: ['GET', '/mall/orders'],
  order: ['GET', '/mall/orders/{id}'],
  checkout: ['POST', '/mall/checkout'],
  payOrder: ['POST', '/mall/orders/{id}/pay'],
  cancelOrder: ['POST', '/mall/orders/{id}/cancel'],
  receiveOrder: ['POST', '/mall/orders/{id}/receive'],
  coupons: ['GET', '/mall/coupons'],
  claimCoupon: ['POST', '/mall/coupons/{couponId}/claim'],
  couponReceives: ['GET', '/mall/coupon-receives'],
  exchangeCoupon: ['POST', '/mall/coupons/exchange'],
  useCoupon: ['POST', '/mall/coupon-receives/use'],
  returnCoupon: ['POST', '/mall/coupon-receives/{receiveId}/return'],
  reviews: ['GET', '/mall/reviews'],
  createReview: ['POST', '/mall/reviews'],
  balance: ['GET', '/mall/balance'],
  balanceLogs: ['GET', '/mall/balance/logs'],
  rechargeOptions: ['GET', '/mall/balance/recharge-options'],
  recharge: ['POST', '/mall/balance/recharge'],
} as const

export type Decimal = string | number

export interface CustomerTokens {
  token: string
  refreshToken: string
}

export interface ProductSku {
  id: number
  skuCode?: string
  productId: number
  specs?: Record<string, string> | unknown
  salePrice: Decimal
  marketPrice?: Decimal | null
  image?: string | null
  isDefault?: boolean
  inventories?: Array<{ available?: number; quantity?: number }>
}

export interface Product {
  id: number
  name: string
  spuCode: string
  description?: string | null
  detail?: string | null
  mainImage?: string | null
  images?: string[]
  categoryId?: number
  category?: { id: number; name: string }
  mallInfo?: { name?: string | null; mainImage?: string | null; images?: unknown; detail?: string | null } | null
  mallStat?: { saleQty30d?: number; hotScore?: number } | null
  skus: ProductSku[]
  reviews?: Review[]
}

export interface Category { id: number; name: string; parentId?: number | null; image?: string | null; icon?: string | null }
export interface Banner { id: number; title: string; image: string; subtitle?: string | null; jumpEnabled?: boolean; jumpPath?: string | null }
export interface Address { id: number; receiverName: string; receiverPhone: string; province?: string | null; city?: string | null; district?: string | null; address: string; postalCode?: string | null; tag?: string | null; isDefault: boolean }
export interface CartItem { id: number; skuId: number; quantity: number; selected: boolean; sku?: ProductSku & { product?: Product }; product?: Product }
export interface OrderItem { id: number; skuId: number; quantity: number; shipped: number; price: Decimal; amount: Decimal; sku?: ProductSku & { product?: Product } }
export interface Payment { id: number; method: string; status: string; amount: Decimal; payParameters?: WechatPayParameters | null }
export interface Order { id: number; orderNo: string; totalAmount: Decimal; discount: Decimal; freight: Decimal; payable: Decimal; paid: Decimal; status: string; payStatus: string; shipStatus: string; receiverName?: string | null; receiverPhone?: string | null; receiverAddress?: string | null; expireAt?: string | null; createdAt?: string; items: OrderItem[]; payments?: Payment[] }
export interface Coupon { id: number; name: string; type: string; thresholdAmount: Decimal; discountAmount: Decimal; discountRate?: number | null; maxDiscountAmount?: Decimal | null; startTime: string; endTime: string; perLimit: number; receivedCount?: number; totalCount?: number | null; description?: string | null }
export interface CouponReceive { id: number; status: string; validFrom: string; validTo: string; coupon: Coupon }
export interface BalanceAccount { id: number; availableBalance: Decimal; frozenBalance: Decimal; totalRecharged: Decimal; totalConsumed: Decimal; totalRefunded: Decimal; status: string }
export interface BalanceLog { id: number; type: string; changeAmount: Decimal; balanceBefore: Decimal; balanceAfter: Decimal; remark?: string | null; createdAt: string }
export interface RechargeActivity { id: number; name: string; bonusAmount: Decimal; tag?: string | null; description?: string | null; startTime?: string | null; endTime?: string | null; firstRechargeOnly: boolean; isEnabled: boolean }
export interface RechargePackage { id: number; name: string; rechargeAmount: Decimal; bonusAmount: Decimal; tag?: string | null; description?: string | null; isEnabled: boolean; activities: RechargeActivity[] }
export interface Review { id: number; productId: number; orderItemId: number; rating: number; content?: string | null; images: string[]; isAnonymous: boolean; status: string; createdAt?: string }
export interface WechatPayParameters { timeStamp: string; nonceStr: string; package: string; signType: string; paySign: string }
