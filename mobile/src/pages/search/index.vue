<script setup lang="ts">
import { ref } from 'vue'
import { mallApi } from '../../api'
import ProductCard from '../../components/ProductCard.vue'
import { go, imageOf, money, notify, routeQuery, productPrice } from '../../platform'
const keyword = ref(routeQuery().keyword || '')
const products = ref<any[]>([])
const loading = ref(false)
async function search() {
  loading.value = true
  try { const list = await mallApi.products(keyword.value); products.value = list.map(item => ({ ...item, image: imageOf(item), price: productPrice(item) })) } catch (error) { notify(error instanceof Error ? error.message : '搜索失败', 'error') }
  finally { loading.value = false }
}
search()
</script>
<template>
  <view class="page"><view class="search"><input v-model="keyword" placeholder="输入商品名称或编码" confirm-type="search" @confirm="search" /><button class="button" @click="search">搜索</button></view><text v-if="keyword" class="muted">“{{ keyword }}”的搜索结果</text><view v-if="loading" class="empty">搜索中…</view><view v-else-if="!products.length" class="empty">没有找到相关商品</view><view v-else class="grid results"><ProductCard v-for="product in products" :key="product.id" :product="product" @open="go('/pages/product-detail/index', { id: product.id })" @add="notify('请在商品详情选择规格')" /></view></view>
</template>
<style scoped>.search { display: flex; gap: 12rpx; margin-bottom: 24rpx; }.search input { flex: 1; }.search button { width: 130rpx; margin: 0; line-height: 74rpx; }.results { margin-top: 20rpx; }</style>
