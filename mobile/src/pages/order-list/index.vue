<script setup lang="ts">
import { ref } from 'vue'
import { mallApi } from '../../api'
import { go, money, notify } from '../../platform'
const orders = ref<any[]>([])
async function load() { try { orders.value = await mallApi.orders() } catch (error) { notify(error instanceof Error ? error.message : '订单加载失败', 'error') } }
function status(order: any) { return ({ PENDING: '待付款', CONFIRMED: '待发货', SHIPPED: '待收货', COMPLETED: '已完成', CANCELLED: '已取消' } as Record<string, string>)[order.status] || order.status }
async function cancel(order: any) { try { await mallApi.cancelOrder(order.id); await load(); notify('订单已取消', 'success') } catch (error) { notify(error instanceof Error ? error.message : '取消失败', 'error') } }
load()
</script>
<template><view class="page"><view v-if="!orders.length" class="empty">暂无订单</view><view v-for="order in orders" :key="order.id" class="panel order" @click="go('/pages/order-detail/index', { id: order.id })"><view class="row"><text>{{ order.orderNo }}</text><text class="status">{{ status(order) }}</text></view><view v-for="item in order.items.slice(0, 2)" :key="item.id" class="line"><text>{{ item.sku?.product?.name || '商品' }} × {{ item.quantity }}</text><text>¥{{ money(item.amount) }}</text></view><view class="row total"><text>{{ order.items.length }} 件商品</text><text>实付 ¥{{ money(order.payable) }}</text></view><view v-if="order.status === 'PENDING'" class="order-actions"><button size="mini" @click.stop="cancel(order)">取消订单</button><button size="mini" class="primary" @click.stop="go('/pages/order-detail/index', { id: order.id })">去支付</button></view></view></view></template>
<style scoped>.order { padding: 24rpx; }.status { color: #ef8b55; }.line, .total { padding-top: 18rpx; font-size: 26rpx; }.total { color: #8a96a8; border-top: 1rpx solid #f0f2f5; }.order-actions { margin-top: 20rpx; text-align: right; }.order-actions button { margin: 0 0 0 14rpx; }.primary { color: #fff; background: #ef8b55; }</style>
