type Schema = Record<string, unknown>;
type Operation = {
  operationId?: string;
  responses?: Record<string, { description?: string; content?: Record<string, unknown> }>;
};
type OpenApiDocument = { paths: object };

const id: Schema = { type: 'integer', format: 'int32' };
const count: Schema = { type: 'integer', minimum: 0 };
const text: Schema = { type: 'string' };
const nullableText: Schema = { type: 'string', nullable: true };
const bool: Schema = { type: 'boolean' };
const dateTime: Schema = { type: 'string', format: 'date-time' };
const money: Schema = { oneOf: [{ type: 'string' }, { type: 'number' }], example: '100.00' };

function object(properties: Record<string, Schema>, required: string[] = ['id']): Schema {
  return { type: 'object', properties, required, additionalProperties: true };
}
function array(items: Schema): Schema { return { type: 'array', items }; }
function page(items: Schema): Schema {
  return object({ list: array(items), total: count, page: { type: 'integer', minimum: 1 }, pageSize: { type: 'integer', minimum: 1 } }, ['list', 'total', 'page', 'pageSize']);
}

const idOnly = object({ id }, ['id']);
const idStatus = object({ id, status: text }, ['id', 'status']);
const unit = object({ id, name: text, code: text, sort: count, isEnabled: bool }, ['id', 'name', 'code']);
const category = object({ id, name: text, code: text, parentId: { ...id, nullable: true }, level: count, icon: nullableText, image: nullableText, isEnabled: bool, children: array({ type: 'object' }) }, ['id', 'name', 'code', 'level']);
const brand = object({ id, name: text, logo: nullableText, description: nullableText, isEnabled: bool }, ['id', 'name']);
const warehouse = object({ id, name: text, code: text, address: nullableText, isDefault: bool, isEnabled: bool }, ['id', 'name', 'code']);
const supplier = object({ id, name: text, code: text, contact: nullableText, phone: nullableText, creditLimit: money, isEnabled: bool }, ['id', 'name', 'code']);
const customer = object({ id, name: text, code: text, type: text, phone: nullableText, creditLimit: money, isEnabled: bool }, ['id', 'name', 'code', 'type']);
const banner = object({ id, title: text, image: text, jumpEnabled: bool, jumpPath: nullableText, sort: count, isEnabled: bool }, ['id', 'title', 'image']);
const hotSearch = object({ id, keyword: text, sort: count, searchCount: count, isEnabled: bool }, ['id', 'keyword']);
const sku = object({ id, productId: id, skuCode: text, specs: { type: 'object' }, costPrice: money, salePrice: money, image: nullableText, status: text }, ['id', 'productId', 'skuCode', 'costPrice', 'salePrice', 'status']);
const product = object({
  id, name: text, spuCode: text, categoryId: id, brandId: { ...id, nullable: true }, unitId: id,
  mainImage: nullableText, images: array(text), isEnabled: bool, mallEnabled: bool,
  skus: array(sku), mallInfo: { type: 'object', nullable: true }, mallStat: { type: 'object', nullable: true },
}, ['id', 'name', 'spuCode', 'categoryId', 'unitId', 'isEnabled', 'mallEnabled']);

const inventory = object({ id, skuId: id, warehouseId: id, quantity: count, locked: count, available: count, unitCost: money, sku: sku, warehouse }, ['id', 'skuId', 'warehouseId', 'quantity', 'locked', 'available']);
const inventoryLog = object({ id, type: text, skuId: id, warehouseId: id, quantity: { type: 'integer' }, before: count, after: count, operationKey: text, bizType: nullableText, bizId: { ...id, nullable: true }, createdAt: dateTime }, ['id', 'type', 'skuId', 'warehouseId', 'quantity', 'before', 'after', 'operationKey']);
const documentItem = object({ id, skuId: id, quantity: count, price: money, amount: money, sku }, ['id', 'skuId', 'quantity']);
function documentSchema(numberField: string, relations: Record<string, Schema> = {}): Schema {
  return object({ id, [numberField]: text, status: text, totalAmount: money, remark: nullableText, items: array(documentItem), ...relations, createdAt: dateTime }, ['id', numberField, 'status']);
}
const purchase = documentSchema('orderNo', { supplierId: id, warehouseId: id });
const receipt = documentSchema('receiptNo', { purchaseId: id, warehouseId: id });
const purchaseReturn = documentSchema('returnNo', { receiptId: id, supplierId: id, warehouseId: id });
const transfer = documentSchema('transferNo', { fromId: id, toId: id });
const adjustment = documentSchema('adjustNo', { warehouseId: id });

const orderItem = object({ id, orderId: id, skuId: id, warehouseId: id, quantity: count, shipped: count, price: money, amount: money }, ['id', 'orderId', 'skuId', 'warehouseId', 'quantity', 'price', 'amount']);
const order = object({ id, orderNo: text, customerId: id, totalAmount: money, discount: money, freight: money, payable: money, paid: money, status: text, payStatus: text, shipStatus: text, items: array(orderItem), createdAt: dateTime }, ['id', 'orderNo', 'customerId', 'totalAmount', 'payable', 'status', 'payStatus', 'shipStatus']);
const shipment = object({ id, shipmentNo: text, orderId: id, warehouseId: id, logisticsCompany: nullableText, trackingNo: nullableText, status: text, items: array(documentItem) }, ['id', 'shipmentNo', 'orderId', 'warehouseId', 'status']);
const saleReturn = object({ id, returnNo: text, orderId: id, shipmentId: id, customerId: id, warehouseId: id, totalAmount: money, status: text, items: array(documentItem) }, ['id', 'returnNo', 'shipmentId', 'customerId', 'warehouseId', 'status']);
const refund = object({ id, refundNo: text, paymentId: id, orderId: { ...id, nullable: true }, amount: money, status: text, thirdRefundNo: nullableText, successAt: { ...dateTime, nullable: true } }, ['id', 'refundNo', 'paymentId', 'amount', 'status']);
const payment = object({ id, type: text, bizType: text, orderId: { ...id, nullable: true }, purchaseId: { ...id, nullable: true }, amount: money, method: text, status: text, outTradeNo: text, thirdTradeNo: nullableText, refunds: array(refund) }, ['id', 'type', 'bizType', 'amount', 'method', 'status', 'outTradeNo']);
const printTemplate = object({ id, name: text, bizType: text, paperWidth: money, paperHeight: money, content: { type: 'object' }, isEnabled: bool }, ['id', 'name', 'bizType']);
const printer = object({ id, name: text, device: text, isEnabled: bool }, ['id', 'name', 'device']);
const printerConfig = object({ id, name: text, templateId: { ...id, nullable: true }, printerId: { ...id, nullable: true }, copies: count, orientation: count, isDefault: bool, isEnabled: bool, template: { type: 'object', nullable: true }, printer: { type: 'object', nullable: true } }, ['id', 'name', 'copies', 'orientation']);
const coupon = object({ id, name: text, code: text, type: text, thresholdAmount: money, discountAmount: money, discountRate: { type: 'integer', nullable: true }, totalCount: { ...count, nullable: true }, receivedCount: count, usedCount: count, startTime: dateTime, endTime: dateTime, isEnabled: bool }, ['id', 'name', 'code', 'type', 'thresholdAmount', 'discountAmount', 'receivedCount', 'usedCount', 'startTime', 'endTime']);
const couponExchangeCode = object({ id, couponId: id, code: text, status: text, customerId: { ...id, nullable: true }, expiresAt: { ...dateTime, nullable: true }, usedAt: { ...dateTime, nullable: true }, coupon, customer: { type: 'object', nullable: true } }, ['id', 'couponId', 'code', 'status']);
const couponReceive = object({ id, couponId: id, customerId: id, orderId: { ...id, nullable: true }, status: text, source: text, validFrom: dateTime, validTo: dateTime, usedAt: { ...dateTime, nullable: true }, coupon, customer: { type: 'object', nullable: true }, order: { type: 'object', nullable: true } }, ['id', 'couponId', 'customerId', 'status', 'source', 'validFrom', 'validTo']);
const balanceAccount = object({ id, customerId: id, availableBalance: money, frozenBalance: money, totalRecharged: money, totalConsumed: money, totalRefunded: money, totalPresented: money, status: text, customer: { type: 'object', nullable: true } }, ['id', 'customerId', 'availableBalance', 'frozenBalance', 'status']);
const balanceLog = object({ id, accountId: id, customerId: id, operationKey: text, type: text, changeAmount: money, balanceBefore: money, balanceAfter: money, bizType: nullableText, bizId: { ...id, nullable: true }, remark: nullableText, createdAt: dateTime }, ['id', 'accountId', 'customerId', 'operationKey', 'type', 'changeAmount', 'balanceBefore', 'balanceAfter']);
const rechargeActivity = object({ id, name: text, bonusAmount: money, startTime: { ...dateTime, nullable: true }, endTime: { ...dateTime, nullable: true }, tag: nullableText, description: nullableText, firstRechargeOnly: bool, remark: nullableText, sort: count, isEnabled: bool }, ['id', 'name', 'bonusAmount', 'firstRechargeOnly', 'isEnabled']);
const rechargePackage = object({ id, name: text, rechargeAmount: money, bonusAmount: money, tag: nullableText, description: nullableText, remark: nullableText, sort: count, isEnabled: bool, activities: array(rechargeActivity) }, ['id', 'name', 'rechargeAmount', 'bonusAmount', 'isEnabled', 'activities']);
const rechargeOrder = object({ id, rechargeNo: text, accountId: id, customerId: id, amount: money, bonusAmount: money, method: text, status: text, outTradeNo: text, thirdTradeNo: nullableText, paidAt: { ...dateTime, nullable: true }, customer: { type: 'object', nullable: true }, account: { type: 'object', nullable: true } }, ['id', 'rechargeNo', 'accountId', 'customerId', 'amount', 'bonusAmount', 'method', 'status', 'outTradeNo']);
const review = object({ id, reviewNo: text, orderId: id, orderItemId: id, productId: id, skuId: id, customerId: id, rating: { type: 'integer', minimum: 1, maximum: 5 }, content: nullableText, images: array(text), status: text, replyContent: nullableText, replyAt: { ...dateTime, nullable: true }, customer: { type: 'object', nullable: true }, product, sku }, ['id', 'reviewNo', 'orderId', 'orderItemId', 'productId', 'skuId', 'customerId', 'rating', 'status']);

const responseSchemas = new Map<string, Schema>();
function register(controller: string, entries: Record<string, Schema>): void {
  for (const [method, schema] of Object.entries(entries)) responseSchemas.set(`${controller}_${method}`, schema);
}
function crud(controller: string, plural: string, singular: string, schema: Schema, listSchema: Schema = page(schema)): void {
  register(controller, {
    [`list${plural}`]: listSchema,
    [`create${singular}`]: schema,
    [`update${singular}`]: schema,
    [`remove${singular}`]: idOnly,
  });
}

crud('CatalogController', 'Units', 'Unit', unit);
crud('CatalogController', 'Categories', 'Category', category);
crud('CatalogController', 'Brands', 'Brand', brand);
crud('CatalogController', 'Warehouses', 'Warehouse', warehouse);
crud('CatalogController', 'Suppliers', 'Supplier', supplier);
crud('CatalogController', 'Customers', 'Customer', customer);
crud('CatalogController', 'Banners', 'Banner', banner);
register('CatalogController', {
  listHotSearches: page(hotSearch), createHotSearch: hotSearch, updateHotSearch: hotSearch, removeHotSearch: idOnly,
  listProducts: page(product), getProduct: product, createProduct: product, updateProduct: product, updateProductMall: product, removeProduct: idOnly,
});

register('InventoryController', {
  inventories: page(inventory), logs: page(inventoryLog),
  purchases: array(purchase), createPurchase: purchase, approvePurchase: idStatus,
  receipts: array(receipt), createReceipt: receipt, confirmReceipt: idStatus,
  returns: array(purchaseReturn), createReturn: purchaseReturn, approveReturn: idStatus, completeReturn: idStatus,
  transfers: array(transfer), createTransfer: transfer, transferOut: idStatus, transferIn: idStatus,
  adjustments: array(adjustment), createAdjustment: adjustment, approveAdjustment: idStatus, completeAdjustment: idStatus,
});

register('FulfillmentController', {
  orders: array(order), order, createOrder: order, confirmOrder: idStatus, cancelOrder: idStatus,
  shipments: array(shipment), createShipment: shipment, ship: idStatus, cancelShipment: idStatus, receive: idStatus,
  returns: array(saleReturn), createReturn: saleReturn, approveReturn: idStatus, completeReturn: idStatus,
  payments: array(payment), createPayment: payment, completePayment: idStatus,
  refunds: array(refund), createRefund: refund, submitWechatRefund: refund, completeRefund: idStatus,
  templates: array(printTemplate), createTemplate: printTemplate, updateTemplate: printTemplate, deleteTemplate: idOnly,
  printers: array(printer), createPrinter: printer, updatePrinter: printer, deletePrinter: idOnly,
  configs: array(printerConfig), createConfig: printerConfig, updateConfig: printerConfig, deleteConfig: idOnly,
});

register('MallAdminController', {
  coupons: array(coupon), createCoupon: coupon, updateCoupon: coupon, deleteCoupon: coupon,
  exchangeCodes: array(couponExchangeCode), createExchangeCodes: object({ count }, ['count']),
  receives: array(couponReceive), balances: array(balanceAccount),
  packages: array(rechargePackage), createPackage: rechargePackage, updatePackage: rechargePackage, deletePackage: rechargePackage,
  activities: array(rechargeActivity), createActivity: rechargeActivity, updateActivity: rechargeActivity, deleteActivity: rechargeActivity,
  rechargeOrders: array(rechargeOrder), adjustBalance: balanceLog,
  reviews: array(review), auditReview: idStatus, approveReview: idStatus, rejectReview: idStatus, replyReview: idOnly,
});

export const MANAGEMENT_OPERATION_COUNT = responseSchemas.size;

export function applyManagementResponseSchemas<T extends OpenApiDocument>(document: T): T {
  const applied = new Set<string>();
  for (const pathItem of Object.values(document.paths as Record<string, object>)) {
    for (const candidate of Object.values(pathItem as Record<string, unknown>)) {
      if (!candidate || typeof candidate !== 'object') continue;
      const operation = candidate as Operation;
      const schema = operation.operationId ? responseSchemas.get(operation.operationId) : undefined;
      if (!schema || !operation.operationId) continue;
      const responses = operation.responses ?? (operation.responses = {});
      const successCode = Object.keys(responses).find(code => /^2\d\d$/.test(code)) ?? '200';
      const response = responses[successCode] ?? (responses[successCode] = { description: 'Success' });
      response.content = { ...(response.content ?? {}), 'application/json': { schema } };
      applied.add(operation.operationId);
    }
  }
  const missing = [...responseSchemas.keys()].filter(operationId => !applied.has(operationId));
  if (missing.length) throw new Error(`管理端 OpenAPI 缺少操作: ${missing.join(', ')}`);
  return document;
}
