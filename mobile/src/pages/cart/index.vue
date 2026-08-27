<script setup lang="ts">
import { computed, ref } from 'vue'
import { mallApi, restoreCustomerTokens } from '../../api'
import { go, imageOf, money, notify } from '../../platform'

const items = ref<any[]>([])
const loading = ref(true)
const selected = computed(() => items.value.filter(item => item.selected))
const total = computed(() => selected.value.reduce((sum, item) => sum + Number(item.sku?.salePrice || item.product?.skus?.[0]?.salePrice || 0) * item.quantity, 0))

async function load() {
  if (!restoreCustomerTokens()) { loading.value = false; return }
  try { items.value = await mallApi.cart() } catch (error) { notify(error instanceof Error ? error.message : '购物车加载失败', 'error') }
  finally { loading.value = false }
}
async function update(item: any, quantity: number) {
  if (quantity < 1) return remove(item)
  try { await mallApi.putCart(item.skuId, quantity, item.selected); item.quantity = quantity } catch (error) { notify(error instanceof Error ? error.message : '数量更新失败', 'error') }
}
async function toggle(item: any) {
  try { await mallApi.putCart(item.skuId, item.quantity, !item.selected); item.selected = !item.selected } catch (error) { notify(error instanceof Error ? error.message : '选择状态更新失败', 'error') }
}
async function remove(item: any) {
  try { await mallApi.deleteCart(item.skuId); items.value = items.value.filter(row => row.id !== item.id) } catch (error) { notify(error instanceof Error ? error.message : '删除失败', 'error') }
}
function checkout() { if (!selected.value.length) return notify('请选择要结算的商品', 'error'); go('/pages/checkout/index') }
load()
</script>

<template>
  <view class="page">
    <view v-if="loading" class="empty">加载中…</view>
    <view v-else-if="!items.length" class="empty">购物车还是空的 <text class="muted" @click="go('/pages/home/index')">去逛逛</text></view>
    <view v-else>
      <view v-for="item in items" :key="item.id" class="panel cart-item">
        <checkbox :checked="item.selected" @click="toggle(item)" />
        <image :src="imageOf(item.sku?.product || item.product)" mode="aspectFill" />
        <view class="cart-info"><text class="name">{{ item.sku?.product?.name || item.product?.name || '商品' }}</text><text class="muted">{{ Object.values(item.sku?.specs || {}).join(' / ') || item.sku?.skuCode }}</text><text class="price">¥{{ money(item.sku?.salePrice) }}</text><view><button size="mini" @click="update(item, item.quantity - 1)">−</button><text>{{ item.quantity }}</text><button size="mini" @click="update(item, item.quantity + 1)">＋</button><text class="delete" @click="remove(item)">删除</text></view></view>
      </view>
      <view class="checkout"><text>合计：<text class="price">¥{{ money(total) }}</text></text><button @click="checkout">去结算（{{ selected.length }}）</button></view>
    </view>
  </view>
</template>

<style scoped>
.cart-item { display: flex; gap: 16rpx; align-items: center; }.cart-item image { flex: 0 0 180rpx; width: 180rpx; height: 180rpx; border-radius: 12rpx; background: #f1f3f5; }.cart-info { flex: 1; display: flex; flex-direction: column; gap: 10rpx; }.name { font-size: 30rpx; font-weight: 700; }.price { color: #e85b42; font-weight: 700; }.cart-info button { display: inline-block; margin: 0 12rpx 0 0; }.delete { float: right; color: #8a96a8; }.checkout { position: sticky; bottom: 20rpx; display: flex; justify-content: space-between; align-items: center; margin-top: 30rpx; padding: 18rpx; border-radius: 50rpx; background: #fff; }.checkout button { margin: 0; color: #fff; background: #ef8b55; border-radius: 40rpx; }
</style>
