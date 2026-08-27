import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';

type Schema = Record<string, unknown>;

const id: Schema = { type: 'integer', format: 'int32' };
const count: Schema = { type: 'integer', minimum: 0 };
const dateTime: Schema = { type: 'string', format: 'date-time' };
const money: Schema = { oneOf: [{ type: 'string' }, { type: 'number' }], example: '10.00' };
const nullableString: Schema = { type: 'string', nullable: true };

function object(
  properties: Record<string, Schema>,
  required: string[] = [],
  additionalProperties = true,
): Schema {
  return { type: 'object', properties, required, additionalProperties };
}

function array(items: Schema): Schema {
  return { type: 'array', items };
}

const mutationCount = object({ count }, ['count']);
const idStatus = object({ id, status: { type: 'string' } }, ['id', 'status']);

const sku = object({
  id,
  skuCode: { type: 'string' },
  specs: { type: 'object', additionalProperties: true },
  costPrice: money,
  salePrice: money,
  marketPrice: money,
  image: nullableString,
  status: { type: 'string' },
}, ['id', 'skuCode', 'specs', 'costPrice', 'salePrice', 'status']);

const product = object({
  id,
  name: { type: 'string' },
  spuCode: { type: 'string' },
  categoryId: id,
  brandId: id,
  unitId: id,
  mainImage: nullableString,
  images: array({ type: 'string' }),
  isEnabled: { type: 'boolean' },
  mallEnabled: { type: 'boolean' },
  skus: array(sku),
  mallInfo: object({
    name: nullableString,
    description: nullableString,
    detail: nullableString,
    mainImage: nullableString,
    images: { nullable: true },
    isHot: { type: 'boolean' },
  }),
  mallStat: object({
    saleQty7d: count,
    saleQty30d: count,
    hotScore: { type: 'number' },
  }),
}, ['id', 'name', 'spuCode', 'categoryId', 'unitId', 'isEnabled', 'mallEnabled', 'skus']);

const category = object({
  id,
  name: { type: 'string' },
  code: { type: 'string' },
  parentId: id,
  level: { type: 'integer' },
  image: nullableString,
  icon: nullableString,
  isEnabled: { type: 'boolean' },
}, ['id', 'name', 'code', 'level', 'isEnabled']);

const banner = object({
  id,
  title: { type: 'string' },
  image: { type: 'string' },
  jumpEnabled: { type: 'boolean' },
  jumpPath: nullableString,
  sort: { type: 'integer' },
}, ['id', 'title', 'image', 'jumpEnabled', 'sort']);

const hotSearch = object({
  id,
  keyword: { type: 'string' },
  sort: { type: 'integer' },
  searchCount: count,
}, ['id', 'keyword', 'sort', 'searchCount']);

const tokens = object({
  token: { type: 'string' },
  refreshToken: { type: 'string' },
}, ['token', 'refreshToken'], false);

const address = object({
  id,
  customerId: id,
  receiverName: { type: 'string' },
  receiverPhone: { type: 'string' },
  address: { type: 'string' },
  province: nullableString,
  city: nullableString,
  district: nullableString,
  isDefault: { type: 'boolean' },
}, ['id', 'customerId', 'receiverName', 'receiverPhone', 'address', 'isDefault']);

const cart = object({
  id,
  customerId: id,
  skuId: id,
  quantity: { type: 'integer', minimum: 1 },
  selected: { type: 'boolean' },
  sku,
}, ['id', 'customerId', 'skuId', 'quantity', 'selected']);

const favorite = object({
  id,
  customerId: id,
  productId: id,
  product,
  createdAt: dateTime,
}, ['id', 'customerId', 'productId', 'createdAt']);

const history = object({
  id,
  customerId: id,
  productId: id,
  viewCount: count,
  lastViewedAt: dateTime,
  product,
}, ['id', 'customerId', 'productId', 'viewCount', 'lastViewedAt']);

const orderItem = object({
  id,
  orderId: id,
  skuId: id,
  warehouseId: id,
  quantity: { type: 'integer', minimum: 1 },
  shipped: count,
  price: money,
  amount: money,
  sku,
}, ['id', 'orderId', 'skuId', 'warehouseId', 'quantity', 'shipped', 'price', 'amount']);

const payment = object({
  id,
  orderId: id,
  amount: money,
  method: { type: 'string', enum: ['CASH', 'BANK', 'ALIPAY', 'WECHAT', 'CREDIT', 'BALANCE'] },
  status: { type: 'string', enum: ['PENDING', 'COMPLETED', 'CANCELLED'] },
  outTradeNo: { type: 'string' },
  prepayId: nullableString,
  paidAt: { ...dateTime, nullable: true },
}, ['id', 'amount', 'method', 'status', 'outTradeNo']);

const order = object({
  id,
  orderNo: { type: 'string' },
  customerId: id,
  totalAmount: money,
  discount: money,
  freight: money,
  payable: money,
  paid: money,
  status: { type: 'string' },
  payStatus: { type: 'string' },
  shipStatus: { type: 'string' },
  items: array(orderItem),
  payments: array(payment),
  createdAt: dateTime,
}, ['id', 'orderNo', 'customerId', 'totalAmount', 'discount', 'freight', 'payable', 'paid', 'status', 'payStatus', 'shipStatus']);

const coupon = object({
  id,
  name: { type: 'string' },
  code: { type: 'string' },
  type: { type: 'string', enum: ['CASH', 'DISCOUNT', 'INSTANT_REDUCTION'] },
  thresholdAmount: money,
  discountAmount: money,
  discountRate: { type: 'integer', nullable: true },
  totalCount: { type: 'integer', nullable: true },
  receivedCount: count,
  usedCount: count,
  startTime: dateTime,
  endTime: dateTime,
}, ['id', 'name', 'code', 'type', 'thresholdAmount', 'discountAmount', 'receivedCount', 'usedCount', 'startTime', 'endTime']);

const couponReceive = object({
  id,
  couponId: id,
  customerId: id,
  orderId: id,
  status: { type: 'string', enum: ['UNUSED', 'USED', 'EXPIRED', 'INVALID'] },
  validFrom: dateTime,
  validTo: dateTime,
  receivedAt: dateTime,
  usedAt: { ...dateTime, nullable: true },
  coupon,
}, ['id', 'couponId', 'customerId', 'status', 'validFrom', 'validTo', 'receivedAt']);

const review = object({
  id,
  reviewNo: { type: 'string' },
  orderId: id,
  orderItemId: id,
  productId: id,
  skuId: id,
  customerId: id,
  rating: { type: 'integer', minimum: 1, maximum: 5 },
  content: nullableString,
  images: array({ type: 'string' }),
  isAnonymous: { type: 'boolean' },
  status: { type: 'string', enum: ['PENDING', 'APPROVED', 'REJECTED', 'HIDDEN'] },
  createdAt: dateTime,
  product,
  sku,
}, ['id', 'reviewNo', 'orderId', 'orderItemId', 'productId', 'skuId', 'customerId', 'rating', 'images', 'isAnonymous', 'status', 'createdAt']);

const balanceAccount = object({
  id,
  customerId: id,
  availableBalance: money,
  frozenBalance: money,
  totalRecharged: money,
  totalConsumed: money,
  totalRefunded: money,
  status: { type: 'string', enum: ['ACTIVE', 'DISABLED'] },
}, ['id', 'customerId', 'availableBalance', 'frozenBalance', 'totalRecharged', 'totalConsumed', 'totalRefunded', 'status']);

const balanceLog = object({
  id,
  accountId: id,
  customerId: id,
  operationKey: { type: 'string' },
  type: { type: 'string' },
  changeAmount: money,
  balanceBefore: money,
  balanceAfter: money,
  bizType: nullableString,
  bizId: id,
  remark: nullableString,
  createdAt: dateTime,
}, ['id', 'accountId', 'customerId', 'operationKey', 'type', 'changeAmount', 'balanceBefore', 'balanceAfter', 'createdAt']);

const rechargeActivity = object({
  id,
  name: { type: 'string' },
  bonusAmount: money,
  tag: nullableString,
  description: nullableString,
  startTime: { ...dateTime, nullable: true },
  endTime: { ...dateTime, nullable: true },
  firstRechargeOnly: { type: 'boolean' },
  isEnabled: { type: 'boolean' },
}, ['id', 'name', 'bonusAmount', 'firstRechargeOnly', 'isEnabled']);

const rechargePackage = object({
  id,
  name: { type: 'string' },
  rechargeAmount: money,
  bonusAmount: money,
  tag: nullableString,
  description: nullableString,
  isEnabled: { type: 'boolean' },
  activities: array(rechargeActivity),
}, ['id', 'name', 'rechargeAmount', 'bonusAmount', 'isEnabled', 'activities']);

const payParameters = object({
  appId: { type: 'string' },
  timeStamp: { type: 'string' },
  nonceStr: { type: 'string' },
  package: { type: 'string' },
  signType: { type: 'string' },
  paySign: { type: 'string' },
}, ['appId', 'timeStamp', 'nonceStr', 'package', 'signType', 'paySign'], false);

const rechargeOrder = object({
  id,
  rechargeNo: { type: 'string' },
  customerId: id,
  amount: money,
  bonusAmount: money,
  packageId: { ...id, nullable: true },
  activityId: { ...id, nullable: true },
  method: { type: 'string' },
  status: { type: 'string' },
  prepayId: { type: 'string' },
  payParameters,
}, ['id', 'rechargeNo', 'customerId', 'amount', 'bonusAmount', 'method', 'status', 'prepayId', 'payParameters']);

export const MallResponses = {
  products: array(product),
  product: { ...product, nullable: true },
  categories: array(category),
  banners: array(banner),
  hotSearches: array(hotSearch),
  tokens,
  addresses: array(address),
  address,
  mutationCount,
  carts: array(cart),
  cart,
  favorites: array(favorite),
  favoriteToggle: object({ favorite: { type: 'boolean' } }, ['favorite'], false),
  history,
  histories: array(history),
  orders: array(order),
  order: { ...order, nullable: true },
  paymentResult: object({
    payment,
    payParameters: { ...payParameters, nullable: true },
  }, ['payment', 'payParameters'], false),
  idStatus,
  coupons: array(coupon),
  couponReceive,
  couponReceives: array(couponReceive),
  reviews: array(review),
  review,
  balanceAccount,
  balanceLogs: array(balanceLog),
  rechargeOptions: object({
    packages: array(rechargePackage),
    activities: array(rechargeActivity),
  }, ['packages', 'activities'], false),
  rechargeOrder,
} satisfies Record<string, Schema>;

export const MallOkResponse = (schema: Schema) => ApiOkResponse({ schema });
export const MallCreatedResponse = (schema: Schema) => ApiCreatedResponse({ schema });
