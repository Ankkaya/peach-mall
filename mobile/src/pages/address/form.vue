<script setup lang="ts">
import { ref } from 'vue'
import { mallApi } from '../../api'
import { back, notify, routeQuery } from '../../platform'
const id = Number(routeQuery().id || 0)
const form = ref<any>({ receiverName: '', receiverPhone: '', province: '', city: '', district: '', address: '', postalCode: '', tag: '', isDefault: false })
async function load() { if (!id) return; try { const item = (await mallApi.addresses()).find(row => row.id === id); if (item) form.value = { ...form.value, ...item } } catch (error) { notify(error instanceof Error ? error.message : '地址加载失败', 'error') } }
async function save() { if (!form.value.receiverName || !form.value.receiverPhone || !form.value.address) return notify('请填写收货人、电话和详细地址', 'error'); try { if (id) await mallApi.updateAddress(id, form.value); else await mallApi.addAddress(form.value); notify('保存成功', 'success'); back() } catch (error) { notify(error instanceof Error ? error.message : '保存失败', 'error') } }
function setDefault(event: any) { form.value.isDefault = Boolean(event?.detail?.value) }
load()
</script>
<template><view class="page"><view class="panel form"><input v-model="form.receiverName" placeholder="收货人姓名" /><input v-model="form.receiverPhone" type="number" placeholder="手机号码" /><input v-model="form.province" placeholder="省 / 市 / 区" /><input v-model="form.address" placeholder="详细地址" /><input v-model="form.postalCode" placeholder="邮政编码（选填）" /><input v-model="form.tag" placeholder="地址标签（家、公司）" /><label><switch :checked="form.isDefault" @change="setDefault" /> 设为默认地址</label><button class="button" @click="save">保存地址</button></view></view></template>
<style scoped>.form input { margin-bottom: 18rpx; }.form label { display: block; color: #5d6a7c; }.form switch { transform: scale(.75); vertical-align: middle; }</style>
