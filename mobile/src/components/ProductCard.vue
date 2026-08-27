<script setup lang="ts">
defineProps<{ product: any }>()
const emit = defineEmits<{ open: []; add: [] }>()
</script>

<template>
  <view class="card" @click="emit('open')">
    <image v-if="product.image" class="product-image" :src="product.image" mode="aspectFill" />
    <view v-else class="product-image placeholder">商品</view>
    <view class="product-name">{{ product.name }}</view>
    <view class="product-bottom">
      <text class="price">¥{{ product.price }}</text>
      <button class="add" size="mini" @click.stop="emit('add')">加入购物车</button>
    </view>
  </view>
</template>

<style scoped>
.card { overflow: hidden; border-radius: 18rpx; background: #fff; box-shadow: 0 5rpx 20rpx #182b4310; }
.product-image { width: 100%; height: 300rpx; display: block; }
.placeholder { display: flex; align-items: center; justify-content: center; color: #a0aec0; background: #f2f5f7; }
.product-name { min-height: 76rpx; padding: 16rpx 16rpx 4rpx; font-size: 28rpx; color: #233044; line-height: 1.4; }
.product-bottom { display: flex; align-items: center; justify-content: space-between; padding: 8rpx 16rpx 18rpx; }
.price { color: #e85b42; font-size: 32rpx; font-weight: 700; }
.add { margin: 0; padding: 0 14rpx; color: #fff; background: #ef8b55; border-radius: 24rpx; font-size: 22rpx; line-height: 52rpx; }
</style>
