<script setup lang="ts">
import { ref, computed } from 'vue'
import { mallApi } from '../../api'
import ProductCard from '../../components/ProductCard.vue'
import { go, imageOf, notify, productPrice } from '../../platform'
const categories = ref<any[]>([])
const products = ref<any[]>([])
const activeId = ref<number | null>(null)
const visibleProducts = computed(() => activeId.value ? products.value.filter(item => item.categoryId === activeId.value) : products.value)
async function load() {
  try { [categories.value, products.value] = await Promise.all([mallApi.categories(), mallApi.products()]); products.value = products.value.map(item => ({ ...item, image: imageOf(item), price: productPrice(item) })) } catch (error) { notify(error instanceof Error ? error.message : '分类加载失败', 'error') }
}
function select(id: number | null) { activeId.value = id }
load()
</script>
<template>
  <view class="page category-page">
    <scroll-view scroll-x class="tabs"><text :class="{ active: activeId === null }" @click="select(null)">全部</text><text v-for="item in categories" :key="item.id" :class="{ active: activeId === item.id }" @click="select(item.id)">{{ item.name }}</text></scroll-view>
    <view v-if="!visibleProducts.length" class="empty">该分类暂无商品</view>
    <view v-else class="grid"><ProductCard v-for="product in visibleProducts" :key="product.id" :product="product" @open="go('/pages/product-detail/index', { id: product.id })" @add="notify('请在商品详情选择规格')" /></view>
  </view>
</template>
<style scoped>.tabs { white-space: nowrap; margin-bottom: 24rpx; }.tabs text { display: inline-block; margin-right: 34rpx; padding: 16rpx 0; color: #8a96a8; }.tabs .active { color: #ef8b55; border-bottom: 5rpx solid #ef8b55; font-weight: 700; }</style>
