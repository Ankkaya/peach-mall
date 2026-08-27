<script setup lang="ts">
import { ref } from 'vue'
import ProductCard from '../../components/ProductCard.vue'
import { mallApi } from '../../api'
import { go, imageOf, notify, productPrice } from '../../platform'
const history = ref<any[]>([])
async function load() { try { const rows = await mallApi.history(); history.value = rows.map((row: any) => ({ ...row, product: { ...row.product, image: imageOf(row.product), price: productPrice(row.product) } })) } catch (error) { notify(error instanceof Error ? error.message : '足迹加载失败', 'error') } }
load()
</script>
<template><view class="page"><view v-if="!history.length" class="empty">暂无浏览足迹</view><view v-else class="grid"><ProductCard v-for="row in history" :key="row.id" :product="row.product" @open="go('/pages/product-detail/index', { id: row.productId })" @add="go('/pages/product-detail/index', { id: row.productId })" /></view></view></template>
