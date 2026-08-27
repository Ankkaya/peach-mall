<script setup lang="ts">
import { ref } from 'vue'
import ProductCard from '../../components/ProductCard.vue'
import { mallApi } from '../../api'
import { go, imageOf, notify, productPrice } from '../../platform'
const favorites = ref<any[]>([])
async function load() { try { const rows = await mallApi.favorites(); favorites.value = rows.map((row: any) => ({ ...row, product: { ...row.product, image: imageOf(row.product), price: productPrice(row.product) } })) } catch (error) { notify(error instanceof Error ? error.message : '收藏加载失败', 'error') } }
async function remove(row: any) { try { await mallApi.toggleFavorite(row.productId); favorites.value = favorites.value.filter(item => item.id !== row.id); notify('已取消收藏', 'success') } catch (error) { notify(error instanceof Error ? error.message : '操作失败', 'error') } }
load()
</script>
<template><view class="page"><view v-if="!favorites.length" class="empty">暂无收藏商品</view><view v-else class="grid"><ProductCard v-for="row in favorites" :key="row.id" :product="row.product" @open="go('/pages/product-detail/index', { id: row.productId })" @add="remove(row)" /></view></view></template>
