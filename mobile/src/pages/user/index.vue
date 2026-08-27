<script setup lang="ts">
import { ref } from 'vue'
import { hasCustomerSession, mallApi, setCustomerTokens } from '../../api'
import { go, notify } from '../../platform'
const loggedIn = ref(hasCustomerSession())
const account = ref('')
const password = ref('')
const loading = ref(false)
async function login() { if (!account.value || !password.value) return notify('请输入账号和密码', 'error'); loading.value = true; try { await mallApi.login(account.value, password.value); loggedIn.value = true; notify('登录成功', 'success') } catch (error) { notify(error instanceof Error ? error.message : '登录失败', 'error') } finally { loading.value = false } }
async function wxLogin() { loading.value = true; try { await mallApi.wechatLogin(); loggedIn.value = true; notify('微信登录成功', 'success') } catch (error) { notify(error instanceof Error ? error.message : '微信登录失败', 'error') } finally { loading.value = false } }
function logout() { setCustomerTokens(null); loggedIn.value = false }
</script>
<template><view class="page"><view class="user-header"><text class="avatar">🍑</text><view><text class="welcome">{{ loggedIn ? '欢迎回来' : '欢迎来到 Peach Mall' }}</text><text class="muted">{{ loggedIn ? 'Customer 账号已登录' : '登录后同步订单、地址和购物车' }}</text></view></view><view v-if="!loggedIn" class="panel login"><input v-model="account" placeholder="账号 / 手机号" /><input v-model="password" password placeholder="密码" /><button class="button" :loading="loading" @click="login">账号登录</button><button @click="wxLogin">微信登录</button></view><view v-else class="menu panel"><view @click="go('/pages/order-list/index')">我的订单 <text>›</text></view><view @click="go('/pages/favorites/index')">我的收藏 <text>›</text></view><view @click="go('/pages/history/index')">浏览足迹 <text>›</text></view><view @click="go('/pages/address/index')">收货地址 <text>›</text></view><view @click="go('/pages/coupons/index')">优惠券 <text>›</text></view><view @click="go('/pages/balance/index')">余额 <text>›</text></view><button @click="logout">退出登录</button></view></view></template>
<style scoped>.user-header { display: flex; align-items: center; gap: 24rpx; padding: 44rpx 20rpx; }.avatar { display: flex; width: 100rpx; height: 100rpx; align-items: center; justify-content: center; border-radius: 50%; background: #fff0e7; font-size: 50rpx; }.welcome { display: block; margin-bottom: 10rpx; font-size: 34rpx; font-weight: 700; }.login input { margin-bottom: 18rpx; }.login button { margin-top: 16rpx; }.menu view { padding: 25rpx 0; border-bottom: 1rpx solid #f0f2f5; }.menu view text { float: right; color: #8a96a8; }.menu button { margin-top: 30rpx; }</style>
