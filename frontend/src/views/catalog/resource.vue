<template>
  <PageContainer>
    <n-alert v-if="isMallProduct" type="info" :show-icon="true" class="mb-3">
      商品主数据与商城展示信息分开维护。已有主数据可直接发布到商城，也可以直接创建商城商品并同步生成主数据。
      <template #action>
        <n-button v-if="auth.hasPermission('mall-product:create')" type="primary" secondary @click="openPublish">
          从商品主数据发布
        </n-button>
      </template>
    </n-alert>
    <BaseTable
      :result="table"
      :query-fields="queryFields"
      :show-create="config.canCreate !== false"
      :create-label="config.createLabel ?? `新增${config.title}`"
      :create-permission="config.createPermission ?? `${config.permission}:create`"
      @create="openCreate"
    />

    <n-modal v-model:show="showModal" preset="card" :title="editingId ? `编辑${config.title}` : (config.createLabel ?? `新增${config.title}`)" class="max-w-2xl">
      <n-form label-placement="left" label-width="100" @submit.prevent="submit">
        <n-form-item v-for="field in activeFields" :key="field.key" :label="field.label" :required="field.required">
          <n-switch v-if="field.kind === 'boolean'" v-model:value="form[field.key] as boolean" />
          <n-input-number v-else-if="field.kind === 'number'" v-model:value="form[field.key] as number | null" class="w-full" :min="field.min" />
          <n-input v-else v-model:value="form[field.key] as string" :type="field.kind === 'textarea' ? 'textarea' : 'text'" :placeholder="field.placeholder" />
        </n-form-item>
        <template v-if="!editingId && ['products', 'erp-products', 'mall-products'].includes(config.resource)">
          <n-divider>默认 SKU</n-divider>
          <n-form-item label="SKU 编码" required><n-input v-model:value="sku.skuCode" /></n-form-item>
          <n-form-item label="成本价" required><n-input-number v-model:value="sku.costPrice" :min="0" class="w-full" /></n-form-item>
          <n-form-item label="销售价" required><n-input-number v-model:value="sku.salePrice" :min="0" class="w-full" /></n-form-item>
        </template>
        <template v-if="config.itemMode">
          <n-divider>单据明细</n-divider>
          <n-form-item v-if="['priced', 'quantity', 'adjustment', 'order'].includes(config.itemMode)" label="SKU ID" required><n-input-number v-model:value="documentItem.skuId" :min="1" class="w-full" /></n-form-item>
          <n-form-item v-if="config.itemMode === 'order'" label="明细仓库 ID" required><n-input-number v-model:value="documentItem.warehouseId" :min="1" class="w-full" /></n-form-item>
          <n-form-item v-if="config.itemMode === 'shipment'" label="订单明细 ID" required><n-input-number v-model:value="documentItem.orderItemId" :min="1" class="w-full" /></n-form-item>
          <n-form-item v-if="config.itemMode === 'sale-return'" label="发货明细 ID" required><n-input-number v-model:value="documentItem.shipmentItemId" :min="1" class="w-full" /></n-form-item>
          <n-form-item :label="config.itemMode === 'adjustment' ? '实盘数量' : '数量'" required><n-input-number v-model:value="documentItem.quantity" :min="config.itemMode === 'adjustment' ? 0 : 1" class="w-full" /></n-form-item>
          <n-form-item v-if="config.itemMode === 'priced' || config.itemMode === 'order'" label="单价" required><n-input-number v-model:value="documentItem.price" :min="0" class="w-full" /></n-form-item>
        </template>
        <n-space justify="end"><n-button @click="showModal = false">取消</n-button><n-button type="primary" attr-type="submit" :loading="submitting">保存</n-button></n-space>
      </n-form>
    </n-modal>

    <n-modal v-model:show="showPublishModal" preset="card" title="从商品主数据发布" class="max-w-xl">
      <n-form label-placement="left" label-width="110" @submit.prevent="publishProduct">
        <n-form-item label="商品主数据" required>
          <n-select
            v-model:value="publishForm.productId"
            filterable
            :loading="publishCandidatesLoading"
            :options="publishCandidateOptions"
            placeholder="请选择尚未发布的商品"
            @update:value="fillPublishDefaults"
          />
        </n-form-item>
        <n-form-item label="商城标题"><n-input v-model:value="publishForm.name" placeholder="留空则沿用主数据名称" /></n-form-item>
        <n-form-item label="商城卖点"><n-input v-model:value="publishForm.description" type="textarea" /></n-form-item>
        <n-form-item label="商品详情"><n-input v-model:value="publishForm.detail" type="textarea" /></n-form-item>
        <n-form-item label="商城主图"><n-input v-model:value="publishForm.mainImage" /></n-form-item>
        <n-space justify="end">
          <n-button @click="showPublishModal = false">取消</n-button>
          <n-button type="primary" attr-type="submit" :loading="publishSubmitting">发布</n-button>
        </n-space>
      </n-form>
    </n-modal>
  </PageContainer>
</template>

<script setup lang="ts">
import { computed, h, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { NButton, NInput, NSpace, useDialog, useMessage, type DataTableColumns } from 'naive-ui'
import PageContainer from '@/components/common/PageContainer.vue'
import BaseTable from '@/components/base/table/index.vue'
import { createCatalog, deleteCatalog, listCatalog, patchCatalogAction, postCatalogAction, updateCatalog, type CatalogRecord } from '@/api/catalog'
import { useAuthStore } from '@/store'
import { useTable } from '@/composables/table/useTable'
import type { TableQueryField } from '@/types/table'

type Field = { key: string; label: string; required?: boolean; kind?: 'text' | 'textarea' | 'number' | 'boolean' | 'number-list'; min?: number; placeholder?: string }
type Action = { status?: string | string[]; action: string; label: string; permission: string; methods?: string[]; method?: 'post' | 'patch'; input?: { field: string; label: string; placeholder?: string } }
type Config = { title: string; resource: string; createResource?: string; permission: string; createPermission?: string; createLabel?: string; canCreate?: boolean; canEdit?: boolean; canDelete?: boolean; fields: Field[]; editFields?: Field[]; columns: Array<{ key: string; title: string }>; itemMode?: 'priced' | 'quantity' | 'adjustment' | 'order' | 'shipment' | 'sale-return'; actions?: Action[] }
const configs: Record<string, Config> = {
  units: { title: '计量单位', resource: 'units', permission: 'unit', fields: [{ key: 'name', label: '名称', required: true }, { key: 'code', label: '编码', required: true }, { key: 'sort', label: '排序', kind: 'number' }], columns: [{ key: 'name', title: '名称' }, { key: 'code', title: '编码' }, { key: 'sort', title: '排序' }] },
  categories: { title: '商品分类', resource: 'categories', permission: 'category', fields: [{ key: 'name', label: '名称', required: true }, { key: 'code', label: '编码', required: true }, { key: 'parentId', label: '父分类 ID', kind: 'number', min: 1 }, { key: 'subtitle', label: '副标题' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '名称' }, { key: 'code', title: '编码' }, { key: 'level', title: '层级' }] },
  brands: { title: '品牌', resource: 'brands', permission: 'brand', fields: [{ key: 'name', label: '名称', required: true }, { key: 'logo', label: 'Logo' }, { key: 'description', label: '说明', kind: 'textarea' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '名称' }, { key: 'description', title: '说明' }] },
  warehouses: { title: '仓库', resource: 'warehouses', permission: 'warehouse', fields: [{ key: 'name', label: '名称', required: true }, { key: 'code', label: '编码', required: true }, { key: 'address', label: '地址' }, { key: 'contact', label: '联系人' }, { key: 'phone', label: '电话' }, { key: 'isDefault', label: '默认仓库', kind: 'boolean' }], columns: [{ key: 'name', title: '名称' }, { key: 'code', title: '编码' }, { key: 'address', title: '地址' }] },
  suppliers: { title: '供应商', resource: 'suppliers', permission: 'supplier', fields: [{ key: 'name', label: '名称', required: true }, { key: 'code', label: '编码', required: true }, { key: 'contact', label: '联系人' }, { key: 'phone', label: '电话' }, { key: 'email', label: '邮箱' }, { key: 'address', label: '地址' }], columns: [{ key: 'name', title: '名称' }, { key: 'code', title: '编码' }, { key: 'contact', title: '联系人' }, { key: 'phone', title: '电话' }] },
  customers: { title: '商城客户', resource: 'customers', permission: 'customer', fields: [{ key: 'name', label: '名称', required: true }, { key: 'code', label: '编码', required: true }, { key: 'contact', label: '联系人' }, { key: 'phone', label: '电话' }, { key: 'email', label: '邮箱' }, { key: 'address', label: '地址' }], columns: [{ key: 'name', title: '名称' }, { key: 'code', title: '编码' }, { key: 'phone', title: '电话' }] },
  banners: { title: '商城轮播', resource: 'banners', permission: 'banner', fields: [{ key: 'title', label: '标题', required: true }, { key: 'image', label: '图片地址', required: true }, { key: 'subtitle', label: '副标题' }, { key: 'jumpEnabled', label: '启用跳转', kind: 'boolean' }, { key: 'jumpPath', label: '跳转路径' }, { key: 'sort', label: '排序', kind: 'number' }], columns: [{ key: 'title', title: '标题' }, { key: 'image', title: '图片' }, { key: 'sort', title: '排序' }] },
  'mall-hot-searches': { title: '热门搜索', resource: 'mall-hot-searches', permission: 'mall-hot-search', fields: [{ key: 'keyword', label: '关键词', required: true }, { key: 'sort', label: '排序', kind: 'number' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'keyword', title: '关键词' }, { key: 'searchCount', title: '搜索次数' }, { key: 'sort', title: '排序' }] },
  products: { title: '商品主数据', resource: 'products', permission: 'product', fields: [{ key: 'name', label: '商品名称', required: true }, { key: 'spuCode', label: 'SPU 编码', required: true }, { key: 'categoryId', label: '分类 ID', required: true, kind: 'number', min: 1 }, { key: 'brandId', label: '品牌 ID', kind: 'number', min: 1 }, { key: 'unitId', label: '计量单位 ID', required: true, kind: 'number', min: 1 }, { key: 'description', label: '公共描述', kind: 'textarea' }, { key: 'mainImage', label: '公共主图' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '商品名称' }, { key: 'spuCode', title: 'SPU 编码' }, { key: 'isEnabled', title: '启用' }] },
  'erp-products': { title: '进销存货品', resource: 'erp-products', permission: 'erp-product', fields: [{ key: 'name', label: '货品名称', required: true }, { key: 'spuCode', label: '货品编码', required: true }, { key: 'categoryId', label: '分类 ID', required: true, kind: 'number', min: 1 }, { key: 'brandId', label: '品牌 ID', kind: 'number', min: 1 }, { key: 'unitId', label: '库存单位 ID', required: true, kind: 'number', min: 1 }, { key: 'description', label: '采购/库存说明', kind: 'textarea' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '货品名称' }, { key: 'spuCode', title: '货品编码' }, { key: 'skus', title: 'SKU' }, { key: 'isEnabled', title: '启用' }] },
  'mall-admin-products': { title: '商城商品', resource: 'mall-products', permission: 'mall-product', createLabel: '直接创建商城商品', fields: [{ key: 'name', label: '商品名称', required: true }, { key: 'spuCode', label: 'SPU 编码', required: true }, { key: 'categoryId', label: '商品分类 ID', required: true, kind: 'number', min: 1 }, { key: 'brandId', label: '品牌 ID', kind: 'number', min: 1 }, { key: 'unitId', label: '计量单位 ID', required: true, kind: 'number', min: 1 }, { key: 'description', label: '商城卖点', kind: 'textarea' }, { key: 'detail', label: '商品详情', kind: 'textarea' }, { key: 'mainImage', label: '商城主图' }, { key: 'isEnabled', label: '主数据启用', kind: 'boolean' }], editFields: [{ key: 'name', label: '商城标题' }, { key: 'description', label: '商城卖点', kind: 'textarea' }, { key: 'detail', label: '商品详情', kind: 'textarea' }, { key: 'mainImage', label: '商城主图' }], columns: [{ key: 'mallInfo.name', title: '商城标题' }, { key: 'spuCode', title: 'SPU 编码' }, { key: 'skus', title: '销售规格' }, { key: 'mallEnabled', title: '已上架' }] },
  inventories: { title: '库存余额', resource: 'inventories', permission: 'inventory', fields: [], columns: [{ key: 'id', title: 'ID' }, { key: 'skuId', title: 'SKU ID' }, { key: 'warehouseId', title: '仓库 ID' }, { key: 'quantity', title: '库存' }, { key: 'locked', title: '锁定' }, { key: 'available', title: '可用' }] },
  'inventory-logs': { title: '库存流水', resource: 'inventory-logs', permission: 'inventory', fields: [], columns: [{ key: 'bizNo', title: '业务单号' }, { key: 'type', title: '类型' }, { key: 'skuId', title: 'SKU ID' }, { key: 'warehouseId', title: '仓库 ID' }, { key: 'quantity', title: '变动' }, { key: 'after', title: '变动后' }] },
  purchases: { title: '采购单', resource: 'purchases', permission: 'purchase', itemMode: 'priced', fields: [{ key: 'supplierId', label: '供应商 ID', required: true, kind: 'number', min: 1 }, { key: 'warehouseId', label: '仓库 ID', required: true, kind: 'number', min: 1 }, { key: 'discount', label: '折扣', kind: 'number', min: 0 }, { key: 'remark', label: '备注' }], columns: [{ key: 'orderNo', title: '采购单号' }, { key: 'status', title: '状态' }, { key: 'totalAmount', title: '总额' }, { key: 'payable', title: '应付' }], actions: [{ status: 'PENDING', action: 'approve', label: '审核', permission: 'purchase:approve' }] },
  'purchase-receipts': { title: '采购入库', resource: 'purchase-receipts', permission: 'purchase-receipt', itemMode: 'quantity', fields: [{ key: 'purchaseId', label: '采购单 ID', required: true, kind: 'number', min: 1 }, { key: 'remark', label: '备注' }], columns: [{ key: 'receiptNo', title: '入库单号' }, { key: 'status', title: '状态' }, { key: 'purchaseId', title: '采购单 ID' }, { key: 'totalAmount', title: '金额' }], actions: [{ status: 'PENDING', action: 'confirm', label: '确认入库', permission: 'purchase-receipt:confirm' }] },
  'purchase-returns': { title: '采购退货', resource: 'purchase-returns', permission: 'purchase-return', itemMode: 'quantity', fields: [{ key: 'receiptId', label: '入库单 ID', required: true, kind: 'number', min: 1 }, { key: 'remark', label: '备注' }], columns: [{ key: 'returnNo', title: '退货单号' }, { key: 'status', title: '状态' }, { key: 'receiptId', title: '入库单 ID' }, { key: 'totalAmount', title: '金额' }], actions: [{ status: 'PENDING', action: 'approve', label: '审核', permission: 'purchase-return:approve' }, { status: 'APPROVED', action: 'complete', label: '确认出库', permission: 'purchase-return:complete' }] },
  transfers: { title: '库存调拨', resource: 'transfers', permission: 'transfer', itemMode: 'quantity', fields: [{ key: 'fromId', label: '调出仓库 ID', required: true, kind: 'number', min: 1 }, { key: 'toId', label: '调入仓库 ID', required: true, kind: 'number', min: 1 }, { key: 'remark', label: '备注' }], columns: [{ key: 'transferNo', title: '调拨单号' }, { key: 'status', title: '状态' }, { key: 'fromId', title: '调出仓库' }, { key: 'toId', title: '调入仓库' }], actions: [{ status: 'PENDING', action: 'out', label: '确认出库', permission: 'transfer:out' }, { status: 'OUT', action: 'in', label: '确认入库', permission: 'transfer:in' }] },
  adjustments: { title: '库存盘点', resource: 'adjustments', permission: 'adjustment', itemMode: 'adjustment', fields: [{ key: 'warehouseId', label: '仓库 ID', required: true, kind: 'number', min: 1 }, { key: 'remark', label: '备注' }], columns: [{ key: 'adjustNo', title: '盘点单号' }, { key: 'status', title: '状态' }, { key: 'warehouseId', title: '仓库 ID' }], actions: [{ status: 'PENDING', action: 'approve', label: '审核', permission: 'adjustment:approve' }, { status: 'APPROVED', action: 'complete', label: '完成盘点', permission: 'adjustment:complete' }] },
  'sales-orders': { title: '销售订单', resource: 'orders', permission: 'order', itemMode: 'order', fields: [{ key: 'customerId', label: '客户 ID', required: true, kind: 'number', min: 1 }, { key: 'discount', label: '优惠金额', kind: 'number', min: 0 }, { key: 'freight', label: '运费', kind: 'number', min: 0 }, { key: 'receiverName', label: '收货人' }, { key: 'receiverPhone', label: '收货电话' }, { key: 'receiverAddress', label: '收货地址' }, { key: 'remark', label: '备注' }], columns: [{ key: 'orderNo', title: '订单号' }, { key: 'type', title: '类型' }, { key: 'status', title: '状态' }, { key: 'payStatus', title: '支付状态' }, { key: 'payable', title: '应付' }, { key: 'paid', title: '已付' }], actions: [{ status: 'PENDING', action: 'confirm', label: '确认', permission: 'order:confirm' }, { status: ['PENDING', 'CONFIRMED'], action: 'cancel', label: '取消', permission: 'order:cancel' }] },
  'sales-shipments': { title: '发货单', resource: 'shipments', permission: 'shipment', itemMode: 'shipment', fields: [{ key: 'orderId', label: '订单 ID', required: true, kind: 'number', min: 1 }, { key: 'warehouseId', label: '仓库 ID', required: true, kind: 'number', min: 1 }, { key: 'logisticsCompany', label: '物流公司' }, { key: 'trackingNo', label: '运单号' }, { key: 'remark', label: '备注' }], columns: [{ key: 'shipmentNo', title: '发货单号' }, { key: 'orderId', title: '订单 ID' }, { key: 'status', title: '状态' }, { key: 'trackingNo', title: '运单号' }], actions: [{ status: 'PENDING', action: 'ship', label: '发货', permission: 'order:ship' }, { status: 'PENDING', action: 'cancel', label: '取消', permission: 'shipment:cancel' }, { status: 'SHIPPED', action: 'receive', label: '确认收货', permission: 'shipment:receive' }] },
  'sales-sale-returns': { title: '销售退货', resource: 'sale-returns', permission: 'sale-return', itemMode: 'sale-return', fields: [{ key: 'shipmentId', label: '发货单 ID', required: true, kind: 'number', min: 1 }, { key: 'remark', label: '备注' }], columns: [{ key: 'returnNo', title: '退货单号' }, { key: 'orderId', title: '订单 ID' }, { key: 'shipmentId', title: '发货单 ID' }, { key: 'status', title: '状态' }], actions: [{ status: 'PENDING', action: 'approve', label: '审核', permission: 'sale-return:approve' }, { status: 'APPROVED', action: 'complete', label: '完成入库', permission: 'sale-return:complete' }] },
  'sales-payments': { title: '支付记录', resource: 'payments', permission: 'payment', fields: [{ key: 'type', label: '类型', required: true, placeholder: 'RECEIPT / PAYMENT' }, { key: 'bizType', label: '业务类型', required: true }, { key: 'orderId', label: '订单 ID', kind: 'number', min: 1 }, { key: 'purchaseId', label: '采购单 ID', kind: 'number', min: 1 }, { key: 'amount', label: '金额', required: true, kind: 'number', min: 0.01 }, { key: 'method', label: '支付方式', required: true, placeholder: 'CASH / BANK / ALIPAY / WECHAT / CREDIT' }, { key: 'remark', label: '备注' }], columns: [{ key: 'outTradeNo', title: '支付单号' }, { key: 'method', title: '方式' }, { key: 'amount', title: '金额' }, { key: 'status', title: '状态' }, { key: 'thirdTradeNo', title: '三方流水' }], actions: [{ status: 'PENDING', action: 'complete', label: '完成支付', permission: 'payment:complete', methods: ['CASH', 'BANK', 'ALIPAY', 'CREDIT', 'BALANCE'] }] },
  'sales-payment-refunds': { title: '退款记录', resource: 'payment-refunds', permission: 'payment-refund', createPermission: 'order:refund', fields: [{ key: 'paymentId', label: '支付 ID', required: true, kind: 'number', min: 1 }, { key: 'amount', label: '退款金额', required: true, kind: 'number', min: 0.01 }, { key: 'reason', label: '原因' }], columns: [{ key: 'refundNo', title: '退款单号' }, { key: 'paymentId', title: '支付 ID' }, { key: 'amount', title: '金额' }, { key: 'status', title: '状态' }, { key: 'thirdStatus', title: '三方状态' }], actions: [{ status: 'PROCESSING', action: 'submit', label: '重提微信', permission: 'order:refund', methods: ['WECHAT'] }, { status: 'PROCESSING', action: 'complete', label: '完成退款', permission: 'payment-refund:complete', methods: ['CASH', 'BANK', 'ALIPAY', 'CREDIT', 'BALANCE'] }] },
  'sales-print-templates': { title: '打印模板', resource: 'print-templates', permission: 'print-template', fields: [{ key: 'name', label: '名称', required: true }, { key: 'bizType', label: '业务类型', required: true }, { key: 'paperWidth', label: '纸张宽度', kind: 'number', min: 0.01 }, { key: 'paperHeight', label: '纸张高度', kind: 'number', min: 0.01 }, { key: 'description', label: '说明', kind: 'textarea' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '名称' }, { key: 'bizType', title: '业务类型' }, { key: 'paperWidth', title: '宽度' }, { key: 'paperHeight', title: '高度' }, { key: 'isEnabled', title: '启用' }] },
  'sales-printers': { title: '打印机', resource: 'printers', permission: 'printer', fields: [{ key: 'name', label: '名称', required: true }, { key: 'device', label: '设备地址', required: true }, { key: 'remark', label: '备注' }], columns: [{ key: 'name', title: '名称' }, { key: 'device', title: '设备地址' }, { key: 'isEnabled', title: '启用' }] },
  'sales-printer-configs': { title: '打印配置', resource: 'printer-configs', permission: 'printer-config', fields: [{ key: 'name', label: '名称', required: true }, { key: 'templateId', label: '模板 ID', kind: 'number', min: 1 }, { key: 'printerId', label: '打印机 ID', kind: 'number', min: 1 }, { key: 'copies', label: '份数', kind: 'number', min: 1 }, { key: 'orientation', label: '方向', kind: 'number', min: 0 }, { key: 'paperType', label: '纸张类型' }, { key: 'isDefault', label: '默认', kind: 'boolean' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }, { key: 'remark', label: '备注' }], columns: [{ key: 'name', title: '名称' }, { key: 'templateId', title: '模板 ID' }, { key: 'printerId', title: '打印机 ID' }, { key: 'copies', title: '份数' }, { key: 'isDefault', title: '默认' }] },
  'mall-admin-coupons': { title: '优惠券', resource: 'mall-admin/coupons', permission: 'coupon', fields: [{ key: 'name', label: '名称', required: true }, { key: 'code', label: '编码', required: true }, { key: 'type', label: '类型', required: true }, { key: 'thresholdAmount', label: '门槛', kind: 'number', min: 0 }, { key: 'discountAmount', label: '优惠金额', kind: 'number', min: 0 }, { key: 'startTime', label: '开始时间', kind: 'text' }, { key: 'endTime', label: '结束时间', kind: 'text' }], columns: [{ key: 'name', title: '名称' }, { key: 'code', title: '编码' }, { key: 'type', title: '类型' }, { key: 'receivedCount', title: '已领取' }] },
  'mall-admin-coupon-exchange-codes': { title: '优惠券兑换码', resource: 'mall-admin/coupon-exchange-codes', permission: 'coupon', createPermission: 'coupon:create', canEdit: false, canDelete: false, fields: [{ key: 'couponId', label: '优惠券 ID', required: true, kind: 'number', min: 1 }, { key: 'count', label: '生成数量', required: true, kind: 'number', min: 1 }, { key: 'expiresAt', label: '过期时间' }], columns: [{ key: 'code', title: '兑换码' }, { key: 'couponId', title: '优惠券 ID' }, { key: 'status', title: '状态' }, { key: 'customerId', title: '使用客户' }, { key: 'expiresAt', title: '过期时间' }] },
  'mall-admin-coupon-receives': { title: '领券记录', resource: 'mall-admin/coupon-receives', permission: 'coupon', canCreate: false, canEdit: false, canDelete: false, fields: [], columns: [{ key: 'couponId', title: '优惠券 ID' }, { key: 'customerId', title: '客户 ID' }, { key: 'status', title: '状态' }, { key: 'source', title: '来源' }, { key: 'validTo', title: '有效期至' }] },
  'mall-admin-balance-accounts': { title: '客户余额', resource: 'mall-admin/balance-accounts', createResource: 'mall-admin/balance-adjustments', permission: 'balance', createPermission: 'balance:update', createLabel: '调整余额', canEdit: false, canDelete: false, fields: [{ key: 'customerId', label: '客户 ID', required: true, kind: 'number', min: 1 }, { key: 'amount', label: '调整金额', required: true, kind: 'number' }, { key: 'operationKey', label: '幂等键', required: true }, { key: 'reason', label: '调整原因', required: true, kind: 'textarea' }], columns: [{ key: 'customerId', title: '客户 ID' }, { key: 'availableBalance', title: '可用余额' }, { key: 'frozenBalance', title: '冻结余额' }, { key: 'status', title: '状态' }] },
  'mall-admin-recharge-packages': { title: '充值套餐', resource: 'mall-admin/recharge-packages', permission: 'recharge-package', fields: [{ key: 'name', label: '名称', required: true }, { key: 'rechargeAmount', label: '充值金额', kind: 'number', min: 0.01 }, { key: 'bonusAmount', label: '基础赠送金额', kind: 'number', min: 0 }, { key: 'activityIds', label: '活动 ID', kind: 'number-list', placeholder: '多个活动 ID 用逗号分隔' }, { key: 'tag', label: '标签' }, { key: 'description', label: '说明', kind: 'textarea' }, { key: 'remark', label: '备注', kind: 'textarea' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '名称' }, { key: 'rechargeAmount', title: '充值金额' }, { key: 'bonusAmount', title: '基础赠送' }, { key: 'activities', title: '关联活动' }] },
  'mall-admin-recharge-activities': { title: '充值活动', resource: 'mall-admin/recharge-activities', permission: 'recharge-activity', fields: [{ key: 'name', label: '名称', required: true }, { key: 'bonusAmount', label: '赠送金额', kind: 'number', min: 0 }, { key: 'tag', label: '标签' }, { key: 'description', label: '说明', kind: 'textarea' }, { key: 'startTime', label: '开始时间' }, { key: 'endTime', label: '结束时间' }, { key: 'firstRechargeOnly', label: '仅限首充', kind: 'boolean' }, { key: 'remark', label: '备注', kind: 'textarea' }, { key: 'isEnabled', label: '启用', kind: 'boolean' }], columns: [{ key: 'name', title: '名称' }, { key: 'bonusAmount', title: '赠送金额' }, { key: 'firstRechargeOnly', title: '仅限首充' }, { key: 'startTime', title: '开始时间' }, { key: 'endTime', title: '结束时间' }] },
  'mall-admin-recharge-orders': { title: '充值订单', resource: 'mall-admin/recharge-orders', permission: 'balance', canCreate: false, canEdit: false, canDelete: false, fields: [], columns: [{ key: 'rechargeNo', title: '充值单号' }, { key: 'customerId', title: '客户 ID' }, { key: 'amount', title: '充值金额' }, { key: 'bonusAmount', title: '赠送金额' }, { key: 'method', title: '支付方式' }, { key: 'status', title: '状态' }] },
  'mall-admin-reviews': { title: '商品评价', resource: 'mall-admin/reviews', permission: 'review', canCreate: false, fields: [], columns: [{ key: 'productId', title: '商品 ID' }, { key: 'customerId', title: '客户 ID' }, { key: 'rating', title: '评分' }, { key: 'status', title: '状态' }, { key: 'replyContent', title: '商家回复' }], actions: [{ status: 'PENDING', action: 'approve', label: '通过', permission: 'review:audit' }, { status: 'PENDING', action: 'reject', label: '驳回', permission: 'review:audit' }, { action: 'reply', label: '回复', permission: 'review:reply', method: 'patch', input: { field: 'content', label: '评价回复', placeholder: '请输入回复内容' } }] },
}

const route = useRoute(); const auth = useAuthStore(); const message = useMessage(); const dialog = useDialog()
const config = computed(() => configs[String(route.name).replace('catalog-', '')] ?? configs.units)
type ResourceQuery = { keyword: string }
const showModal = ref(false); const submitting = ref(false); const editingId = ref<number | null>(null); const form = reactive<Record<string, unknown>>({}); const sku = reactive({ skuCode: '', costPrice: 0, salePrice: 0 }); const documentItem = reactive({ skuId: null as number | null, warehouseId: null as number | null, orderItemId: null as number | null, shipmentItemId: null as number | null, quantity: 1, price: 0 })
const showPublishModal = ref(false); const publishSubmitting = ref(false); const publishCandidatesLoading = ref(false); const publishCandidates = ref<CatalogRecord[]>([]); const publishForm = reactive({ productId: null as number | null, name: '', description: '', detail: '', mainImage: '' })
const isMallProduct = computed(() => config.value.resource === 'mall-products')
const activeFields = computed(() => editingId.value && config.value.editFields ? config.value.editFields : config.value.fields)
const publishCandidateOptions = computed(() => publishCandidates.value.map(item => ({ label: `${String(item.name)}（${String(item.spuCode)}）`, value: item.id })))
const resourceColumns = computed<DataTableColumns<CatalogRecord>>(() => [
  ...config.value.columns.map(column => ({ title: column.title, key: column.key, render: (row: CatalogRecord) => formatValue(resolveColumnValue(row, column.key)) })),
  { title: '操作', key: 'actions', render: row => h(NSpace, null, { default: () => [...(config.value.actions ?? []).filter(action => actionVisible(row, action)).map(action => h(NButton, { text: true, type: 'primary', onClick: () => runAction(row, action) }, { default: () => action.label })), config.value.canEdit !== false && auth.hasPermission(`${config.value.permission}:update`) && !config.value.actions ? h(NButton, { text: true, type: 'primary', onClick: () => openEdit(row) }, { default: () => '编辑' }) : null, config.value.canDelete !== false && auth.hasPermission(`${config.value.permission}:delete`) && !config.value.actions ? h(NButton, { text: true, type: 'error', onClick: () => confirmDelete(row) }, { default: () => '删除' }) : null] }) },
])
const queryFields: TableQueryField<ResourceQuery>[] = [
  { key: 'keyword', label: '关键词', type: 'input', placeholder: '名称 / 编码 / 联系方式' },
]
const table = useTable<CatalogRecord, ResourceQuery>({
  key: `catalog-${String(route.name)}`,
  mode: 'paged',
  initialQuery: { keyword: '' },
  columns: resourceColumns,
  rowKey: 'id',
  pageSize: 20,
  fetch: async query => {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const result = await listCatalog(config.value.resource, {
      page,
      pageSize,
      keyword: query.keyword || undefined,
    })
    if (Array.isArray(result)) return { list: result, total: result.length, page, pageSize }
    return { list: result.list, total: result.total, page, pageSize }
  },
  onError: error => message.error((error as { message?: string }).message || '加载失败'),
})

function formatValue(value: unknown) { if (typeof value === 'boolean') return value ? '是' : '否'; if (Array.isArray(value)) return value.map(item => typeof item === 'object' && item ? String((item as Record<string, unknown>).name ?? (item as Record<string, unknown>).id ?? '-') : String(item)).join('、') || '-'; return value == null || value === '' ? '-' : String(value) }
function resolveColumnValue(row: CatalogRecord, key: string) { return key.split('.').reduce<unknown>((value, part) => value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined, row) }
function actionVisible(row: CatalogRecord, action: Action) { const statuses = action.status === undefined ? null : Array.isArray(action.status) ? action.status : [action.status]; const payment = row.payment as Record<string, unknown> | undefined; const method = String(row.method ?? payment?.method ?? ''); return (!statuses || statuses.includes(String(row.status))) && (!action.methods || action.methods.includes(method)) && auth.hasPermission(action.permission) }
function resetForm() { Object.keys(form).forEach(key => delete form[key]); for (const field of activeFields.value) form[field.key] = field.kind === 'boolean' ? true : field.kind === 'number' ? null : ''; Object.assign(sku, { skuCode: '', costPrice: 0, salePrice: 0 }); Object.assign(documentItem, { skuId: null, warehouseId: null, orderItemId: null, shipmentItemId: null, quantity: 1, price: 0 }) }
function openCreate() { editingId.value = null; resetForm(); showModal.value = true }
function openEdit(row: CatalogRecord) { editingId.value = row.id; resetForm(); const mallInfo = row.mallInfo && typeof row.mallInfo === 'object' ? row.mallInfo as Record<string, unknown> : {}; for (const field of activeFields.value) { if (field.kind === 'number-list') { const source = row[field.key] ?? (field.key === 'activityIds' ? row.activities : undefined); form[field.key] = Array.isArray(source) ? source.map(item => typeof item === 'object' && item ? (item as Record<string, unknown>).id : item).join(',') : ''; } else form[field.key] = (config.value.resource === 'mall-products' ? mallInfo[field.key] : undefined) ?? row[field.key] ?? form[field.key] } showModal.value = true }
function payload() { const data = Object.fromEntries(Object.entries(form).filter(([, value]) => value !== '' && value !== null && value !== undefined)); for (const field of config.value.fields.filter(item => item.kind === 'number-list')) { const raw = data[field.key]; data[field.key] = String(raw ?? '').split(',').map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value > 0) } if (['products', 'erp-products', 'mall-products'].includes(config.value.resource) && !editingId.value) data.skus = [{ ...sku, specs: {}, isDefault: true }]; if (config.value.itemMode) { const mode = config.value.itemMode; data.items = [mode === 'adjustment' ? { skuId: documentItem.skuId, actualQty: documentItem.quantity } : mode === 'shipment' ? { orderItemId: documentItem.orderItemId, quantity: documentItem.quantity } : mode === 'sale-return' ? { shipmentItemId: documentItem.shipmentItemId, quantity: documentItem.quantity } : mode === 'order' ? { skuId: documentItem.skuId, warehouseId: documentItem.warehouseId, quantity: documentItem.quantity, price: documentItem.price } : { skuId: documentItem.skuId, quantity: documentItem.quantity, ...(mode === 'priced' ? { price: documentItem.price } : {}) }] } return data }
async function submit() { submitting.value = true; try { if (editingId.value) await updateCatalog(config.value.resource, editingId.value, payload()); else await createCatalog(config.value.createResource ?? config.value.resource, payload()); message.success('保存成功'); showModal.value = false; await table.getData() } catch (error) { message.error((error as { message?: string }).message || '保存失败') } finally { submitting.value = false } }
async function openPublish() { showPublishModal.value = true; publishCandidatesLoading.value = true; Object.assign(publishForm, { productId: null, name: '', description: '', detail: '', mainImage: '' }); try { const result = await listCatalog('mall-product-candidates', { page: 1, pageSize: 100 }); publishCandidates.value = Array.isArray(result) ? result : result.list } catch (error) { message.error((error as { message?: string }).message || '商品主数据加载失败') } finally { publishCandidatesLoading.value = false } }
function fillPublishDefaults(productId: number | null) { const product = publishCandidates.value.find(item => item.id === productId); if (!product) return; publishForm.name = String(product.name ?? ''); publishForm.description = String(product.description ?? ''); publishForm.detail = String(product.detail ?? ''); publishForm.mainImage = String(product.mainImage ?? '') }
async function publishProduct() { if (!publishForm.productId) return message.warning('请选择商品主数据'); publishSubmitting.value = true; try { const { productId, ...data } = publishForm; await postCatalogAction('mall-products', productId, 'publish', Object.fromEntries(Object.entries(data).filter(([, value]) => value !== ''))); message.success('商品已发布到商城'); showPublishModal.value = false; await table.getData() } catch (error) { message.error((error as { message?: string }).message || '发布失败') } finally { publishSubmitting.value = false } }
function confirmDelete(row: CatalogRecord) { dialog.warning({ title: '确认删除', content: '删除后该记录将不可用，是否继续？', positiveText: '删除', negativeText: '取消', onPositiveClick: async () => { try { await deleteCatalog(config.value.resource, row.id); message.success('删除成功'); await table.reloadAfterDelete() } catch (error) { message.error((error as { message?: string }).message || '删除失败') } } }) }
async function runAction(row: CatalogRecord, action: Action) {
  if (action.input) {
    let value = ''
    dialog.create({
      title: action.input.label,
      content: () => h(NInput, { value, type: 'textarea', placeholder: action.input?.placeholder, 'onUpdate:value': (next: string) => { value = next } }),
      positiveText: '提交', negativeText: '取消',
      onPositiveClick: async () => {
        if (!value.trim()) { message.warning(`${action.input?.label}不能为空`); return false }
        return executeAction(row, action, { [action.input!.field]: value.trim() })
      },
    })
    return
  }
  await executeAction(row, action)
}
async function executeAction(row: CatalogRecord, action: Action, data: Record<string, unknown> = {}) { try { if (action.method === 'patch') await patchCatalogAction(config.value.resource, row.id, action.action, data); else await postCatalogAction(config.value.resource, row.id, action.action, data); message.success('操作成功'); await table.getData() } catch (error) { message.error((error as { message?: string }).message || '操作失败'); throw error } }
watch(() => route.name, () => { void table.getDataByPage() })
</script>
