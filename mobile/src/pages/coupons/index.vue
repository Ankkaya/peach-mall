<script setup lang="ts">
import { ref } from 'vue'
import { mallApi } from '../../api'
import { money, notify } from '../../platform'
const publicCoupons = ref<any[]>([])
const receives = ref<any[]>([])
const exchangeCode = ref('')
async function load() { try { publicCoupons.value = await mallApi.coupons() } catch (error) { notify(error instanceof Error ? error.message : '优惠券中心加载失败', 'error') } try { receives.value = await mallApi.couponReceives() } catch { receives.value = [] } }
async function claim(id: number) { try { await mallApi.claimCoupon(id); await load(); notify('领取成功', 'success') } catch (error) { notify(error instanceof Error ? error.message : '领取失败', 'error') } }
async function exchange() { if (!exchangeCode.value.trim()) return; try { await mallApi.exchangeCoupon(exchangeCode.value.trim()); exchangeCode.value = ''; await load(); notify('兑换成功', 'success') } catch (error) { notify(error instanceof Error ? error.message : '兑换失败', 'error') } }
load()
</script>
<template><view class="page"><view class="panel exchange"><input v-model="exchangeCode" placeholder="输入兑换码" /><button @click="exchange">兑换</button></view><text class="section-title">可领取</text><view v-for="coupon in publicCoupons" :key="coupon.id" class="panel coupon"><view><text class="amount">¥{{ money(coupon.discountAmount) }}</text><text>{{ coupon.name }}</text><text class="muted">满 ¥{{ money(coupon.thresholdAmount) }} 可用</text></view><button size="mini" @click="claim(coupon.id)">领取</button></view><text class="section-title">我的优惠券</text><view v-if="!receives.length" class="empty">暂无优惠券</view><view v-for="item in receives" :key="item.id" class="panel coupon"><view><text class="amount">¥{{ money(item.coupon.discountAmount) }}</text><text>{{ item.coupon.name }}</text></view><text class="muted">{{ item.status }} · {{ item.validTo?.slice(0, 10) }}</text></view></view></template>
<style scoped>.exchange { display: flex; gap: 14rpx; }.exchange input { flex: 1; }.exchange button, .coupon button { margin: 0; color: #fff; background: #ef8b55; }.coupon { display: flex; align-items: center; justify-content: space-between; }.coupon view text { display: block; margin-bottom: 8rpx; }.amount { color: #e85b42; font-size: 42rpx; font-weight: 700; }</style>
