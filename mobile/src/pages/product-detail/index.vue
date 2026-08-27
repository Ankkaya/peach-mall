<script setup lang="ts">
import { computed, ref } from 'vue'
import { mallApi } from '../../api'
import { addToCart } from '../../flows'
import { go, imageOf, money, notify, routeQuery } from '../../platform'
const product = ref<any | null>(null)
const quantity = ref(1)
const sku = ref<any | null>(null)
const price = computed(() => money(sku.value?.salePrice || product.value?.skus?.[0]?.salePrice))
async function load() { const id = Number(routeQuery().id); if (!id) return notify('商品参数无效', 'error'); try { product.value = await mallApi.product(id); sku.value = product.value?.skus?.find((item: any) => item.isDefault) || product.value?.skus?.[0] || null; if (product.value) await mallApi.browse(id) } catch (error) { notify(error instanceof Error ? error.message : '商品加载失败', 'error') } }
async function add() { if (!sku.value) return notify('暂无可售规格', 'error'); try { await addToCart(sku.value.id, quantity.value); notify('已加入购物车', 'success') } catch (error) { notify(error instanceof Error ? error.message : '加入失败', 'error') } }
async function buy() { if (!sku.value) return notify('暂无可售规格', 'error'); try { await addToCart(sku.value.id, quantity.value); go('/pages/checkout/index') } catch (error) { notify(error instanceof Error ? error.message : '无法进入结算', 'error') } }
load()
</script>
<template>
  <view v-if="product" class="page detail"><image class="hero" :src="imageOf(product)" mode="aspectFill" /><view class="panel"><text class="price">¥{{ price }}</text><view class="name">{{ product.name }}</view><text class="muted">商品编码：{{ product.spuCode }}</text></view><view class="panel"><text class="section-title">选择规格</text><view class="sku-list"><text v-for="item in product.skus" :key="item.id" :class="{ selected: sku?.id === item.id }" @click="sku = item">{{ Object.values(item.specs || {}).join(' / ') || item.skuCode }} ¥{{ money(item.salePrice) }}</text></view><view class="row quantity"><text>购买数量</text><view><button size="mini" @click="quantity = Math.max(1, quantity - 1)">−</button><text>{{ quantity }}</text><button size="mini" @click="quantity++">＋</button></view></view></view><view class="panel"><text class="section-title">商品详情</text><text class="description">{{ product.description || product.mallInfo?.detail || '暂无商品详情' }}</text></view><view class="actions"><button @click="add">加入购物车</button><button class="primary" @click="buy">立即购买</button></view></view><view v-else class="empty">商品不存在或已下架</view>
</template>
<style scoped>.hero { width: 100%; height: 620rpx; border-radius: 20rpx; background: #eef1f4; }.price { color: #e85b42; font-size: 48rpx; font-weight: 700; }.name { margin: 16rpx 0; font-size: 36rpx; font-weight: 700; }.sku-list { display: flex; flex-wrap: wrap; gap: 16rpx; }.sku-list text { padding: 14rpx 18rpx; border: 1rpx solid #e5e9ef; border-radius: 12rpx; font-size: 24rpx; }.sku-list .selected { border-color: #ef8b55; color: #ef8b55; background: #fff4ee; }.quantity { margin-top: 28rpx; }.quantity button { display: inline-block; margin: 0 16rpx; }.description { color: #5d6a7c; line-height: 1.7; white-space: pre-wrap; }.actions { position: sticky; bottom: 20rpx; display: flex; gap: 16rpx; }.actions button { flex: 1; margin: 0; border-radius: 50rpx; }.actions .primary { color: #fff; background: #ef8b55; }</style>
