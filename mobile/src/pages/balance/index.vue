<script setup lang="ts">
import { computed, ref } from 'vue'
import { mallApi, requestWechatPayment } from '../../api'
import { go, money, notify } from '../../platform'
const balance = ref<any>(null)
const logs = ref<any[]>([])
const packages = ref<any[]>([])
const packageId = ref<number | undefined>()
const activityId = ref<number | undefined>()
const amount = ref('')
const selectedPackage = computed(() => packages.value.find(item => item.id === packageId.value))
const activities = computed(() => selectedPackage.value?.activities || [])
const selectedActivity = computed(() => activities.value.find((item: any) => item.id === activityId.value))
async function load() { try { const [account, records, options] = await Promise.all([mallApi.balance(), mallApi.balanceLogs(), mallApi.rechargeOptions()]); balance.value = account; logs.value = records; packages.value = options.packages } catch (error) { notify(error instanceof Error ? error.message : '余额加载失败', 'error') } }
function selectPackage(event: any) { const index = Number(event?.detail?.value); const selected = packages.value[index]; packageId.value = selected?.id; activityId.value = selected?.activities?.[0]?.id; amount.value = selected ? String(selected.rechargeAmount) : '' }
function selectActivity(event: any) { activityId.value = activities.value[Number(event?.detail?.value)]?.id }
async function recharge() { const value = Number(amount.value); if (!value || value <= 0) return notify('请输入有效充值金额', 'error'); try { const result = await mallApi.recharge(value, packageId.value, activityId.value); if (result.payParameters) await requestWechatPayment(result.payParameters); amount.value = ''; packageId.value = undefined; activityId.value = undefined; notify('充值请求已提交', 'success'); await load() } catch (error) { notify(error instanceof Error ? error.message : '充值失败', 'error') } }
load()
</script>
<template><view class="page"><view class="balance-card"><text>可用余额</text><text class="amount">¥{{ money(balance?.availableBalance) }}</text><button @click="recharge">微信充值</button></view><view class="panel recharge"><picker v-if="packages.length" :range="packages.map(item => `${item.name}：充 ${money(item.rechargeAmount)} 赠 ${money(item.bonusAmount)}`)" @change="selectPackage"><view class="package-picker">{{ selectedPackage?.name || '选择充值套餐' }} ›</view></picker><picker v-if="activities.length" :range="activities.map((item: any) => `${item.name}：额外赠送 ${money(item.bonusAmount)}`)" @change="selectActivity"><view class="activity-picker">{{ selectedActivity?.name || '选择充值活动' }} ›</view></picker><input v-model="amount" type="digit" :disabled="Boolean(packageId)" placeholder="充值金额" /><text v-if="selectedActivity" class="activity">{{ selectedActivity.name }}：额外赠送 ¥{{ money(selectedActivity.bonusAmount) }}</text><text class="muted">充值到账以支付回调完成为准</text></view><text class="section-title">余额流水</text><view v-if="!logs.length" class="empty">暂无流水</view><view v-for="log in logs" :key="log.id" class="panel row"><view><text>{{ log.type }}</text><text class="muted">{{ log.createdAt?.slice(0, 10) }} {{ log.remark || '' }}</text></view><text :class="Number(log.changeAmount) >= 0 ? 'income' : 'expense'">{{ Number(log.changeAmount) >= 0 ? '+' : '' }}¥{{ money(log.changeAmount) }}</text></view></view></template>
<style scoped>.balance-card { margin-bottom: 24rpx; padding: 38rpx; border-radius: 24rpx; color: #fff; background: linear-gradient(135deg, #ef8b55, #e85b42); }.balance-card text { display: block; }.balance-card .amount { margin: 14rpx 0 28rpx; font-size: 64rpx; font-weight: 700; }.balance-card button { margin: 0; color: #e85b42; background: #fff; }.recharge input { margin-bottom: 16rpx; }.package-picker, .activity-picker { margin-bottom: 16rpx; padding: 20rpx; border-radius: 12rpx; background: #fff4ee; color: #ef8b55; }.activity { display: block; margin-bottom: 12rpx; color: #e85b42; }.row .muted { display: block; margin-top: 8rpx; }.income { color: #3a9d70; }.expense { color: #e85b42; }</style>
