<script setup lang="ts">
import { ref } from 'vue'
import { mallApi } from '../../api'
import { back, notify, routeQuery } from '../../platform'
const order = ref<any>(null)
const rating = ref<1 | 2 | 3 | 4 | 5>(5)
const content = ref('')
const itemId = ref(Number(routeQuery().orderItemId || 0))
async function load() { if (!itemId.value && routeQuery().orderId) { const value = await mallApi.order(Number(routeQuery().orderId)); order.value = value; itemId.value = value?.items?.[0]?.id || 0 } }
function setRating(value: number) { if (value >= 1 && value <= 5) rating.value = value as 1 | 2 | 3 | 4 | 5 }
async function submit() { if (!itemId.value) return notify('没有可评价的订单明细', 'error'); try { await mallApi.createReview({ orderItemId: itemId.value, rating: rating.value, content: content.value || undefined }); notify('评价已提交，等待审核', 'success'); back() } catch (error) { notify(error instanceof Error ? error.message : '评价提交失败', 'error') } }
load()
</script>
<template><view class="page"><view class="panel"><text class="section-title">评价星级</text><view class="stars"><text v-for="n in 5" :key="n" :class="{ on: n <= rating }" @click="setRating(n)">★</text></view><textarea v-model="content" placeholder="分享一下你的使用感受吧" maxlength="1000" /><button class="button" @click="submit">提交评价</button></view></view></template>
<style scoped>.stars { margin: 20rpx 0 30rpx; }.stars text { margin-right: 20rpx; color: #d7dde5; font-size: 64rpx; }.stars .on { color: #efb239; }</style>
