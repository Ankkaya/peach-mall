<script setup lang="ts">
import { ref } from 'vue'
import ProductCard from '../../components/ProductCard.vue'
import { loadHome, addToCart } from '../../flows'
import { go, imageOf, notify, productPrice } from '../../platform'

const banners = ref<any[]>([])
const categories = ref<any[]>([])
const products = ref<any[]>([])
const keyword = ref('')
const loading = ref(true)

async function load() {
  loading.value = true
  try {
    const data = await loadHome()
    banners.value = data.banners
    categories.value = data.categories.filter(item => !item.parentId)
    products.value = data.products.map(item => ({ ...item, image: imageOf(item), price: productPrice(item) }))
  } catch (error) { notify(error instanceof Error ? error.message : '首页加载失败', 'error') }
  finally { loading.value = false }
}
function search() { if (keyword.value.trim()) go('/pages/search/index', { keyword: keyword.value.trim() }) }
async function add(product: any) {
  const sku = product.skus?.find((item: any) => item.isDefault) || product.skus?.[0]
  if (!sku) return notify('商品暂无可售规格', 'error')
  try { await addToCart(sku.id); notify('已加入购物车', 'success') } catch (error) { notify(error instanceof Error ? error.message : '加入购物车失败', 'error') }
}
load()
</script>

<template>
  <view class="page home">
    <view class="search" @click="search">
      <input v-model="keyword" placeholder="搜索商品" confirm-type="search" @confirm="search" @click.stop />
      <button size="mini" @click.stop="search">搜索</button>
    </view>
    <swiper v-if="banners.length" class="banner" circular autoplay>
      <swiper-item v-for="banner in banners" :key="banner.id"><image :src="banner.image" mode="aspectFill" /></swiper-item>
    </swiper>
    <view v-if="categories.length" class="category-list">
      <view v-for="category in categories.slice(0, 8)" :key="category.id" class="category" @click="go('/pages/search/index', { categoryId: category.id })">
        <image v-if="category.image" :src="category.image" mode="aspectFill" /><view v-else class="category-icon">购</view><text>{{ category.name }}</text>
      </view>
    </view>
    <view class="row"><text class="section-title">精选商品</text><text class="muted" @click="go('/pages/search/index')">查看全部 ›</text></view>
    <view v-if="loading" class="empty">加载中…</view>
    <view v-else-if="!products.length" class="empty">暂无上架商品</view>
    <view v-else class="grid"><ProductCard v-for="product in products.slice(0, 20)" :key="product.id" :product="product" @open="go('/pages/product-detail/index', { id: product.id })" @add="add(product)" /></view>
  </view>
</template>

<style scoped>
.search { display: flex; gap: 12rpx; align-items: center; margin-bottom: 24rpx; }
.search input { flex: 1; }
.search button { margin: 0; color: #fff; background: #ef8b55; }
.banner, .banner image { width: 100%; height: 300rpx; border-radius: 20rpx; overflow: hidden; }
.category-list { display: flex; gap: 24rpx; padding: 28rpx 8rpx; overflow-x: auto; }
.category { flex: 0 0 100rpx; display: flex; align-items: center; flex-direction: column; gap: 10rpx; font-size: 24rpx; }
.category image, .category-icon { width: 82rpx; height: 82rpx; border-radius: 50%; background: #fff0e7; color: #ef8b55; display: flex; align-items: center; justify-content: center; }
.category image { display: block; }
.section-title { margin: 28rpx 0 18rpx; }
</style>
