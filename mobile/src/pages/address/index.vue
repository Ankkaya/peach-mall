<script setup lang="ts">
import { ref } from 'vue'
import { mallApi } from '../../api'
import { go, notify, setLocal } from '../../platform'
const addresses = ref<any[]>([])
async function load() { try { addresses.value = await mallApi.addresses() } catch (error) { notify(error instanceof Error ? error.message : '地址加载失败', 'error') } }
async function remove(item: any) { try { await mallApi.deleteAddress(item.id); await load() } catch (error) { notify(error instanceof Error ? error.message : '删除失败', 'error') } }
function choose(item: any) { setLocal('peach-mall.checkout-address-id', String(item.id)); notify('已选择收货地址', 'success') }
load()
</script>
<template><view class="page"><view v-if="!addresses.length" class="empty">暂无收货地址</view><view v-for="item in addresses" :key="item.id" class="panel address" @click="choose(item)"><view class="row"><text class="name">{{ item.receiverName }} {{ item.receiverPhone }}</text><text v-if="item.isDefault" class="default">默认</text></view><text class="muted">{{ item.province }}{{ item.city }}{{ item.district }}{{ item.address }}</text><view class="address-actions"><text @click.stop="go('/pages/address/form', { id: item.id })">编辑</text><text @click.stop="remove(item)">删除</text></view></view><button class="button" @click="go('/pages/address/form')">新增地址</button></view></template>
<style scoped>.address .name { font-size: 32rpx; font-weight: 700; }.address > .muted { display: block; margin-top: 14rpx; line-height: 1.6; }.default { color: #ef8b55; }.address-actions { margin-top: 18rpx; text-align: right; }.address-actions text { margin-left: 28rpx; color: #7b8797; }</style>
