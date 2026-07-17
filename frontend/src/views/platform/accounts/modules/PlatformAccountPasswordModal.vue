<template>
  <SmartFormContainer v-model:show="visible" title="重置平台账号密码" :form-item-count="1" drawer-width="520">
    <n-form ref="formRef" :model="form" :rules="rules" label-width="100px"><n-form-item label="新密码" path="password"><n-input v-model:value="form.password" type="password" show-password-on="click" autocomplete="new-password" /></n-form-item></n-form>
    <template #footer><n-space justify="end"><n-button @click="visible = false">取消</n-button><n-button type="primary" :loading="submitting" @click="submit">确认重置</n-button></n-space></template>
  </SmartFormContainer>
</template>
<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'; import type { FormInst, FormRules } from 'naive-ui'; import { useMessage } from 'naive-ui'; import { resetPlatformAccountPassword } from '@/api/platform-accounts'; import SmartFormContainer from '@/components/common/SmartFormContainer.vue'; import type { PlatformUser } from '@/types'
const props=defineProps<{show:boolean;account:PlatformUser|null}>(); const emit=defineEmits<{'update:show':[value:boolean]}>(); const message=useMessage(); const formRef=ref<FormInst>(); const submitting=ref(false); const form=reactive({password:''}); const visible=computed({get:()=>props.show,set:value=>emit('update:show',value)}); const rules:FormRules={password:[{required:true,message:'请输入新密码',trigger:'blur'},{min:6,message:'密码至少6位',trigger:'blur'}]}; watch(()=>props.show,show=>{if(show){form.password='';formRef.value?.restoreValidation()}}); async function submit(){if(!formRef.value||!props.account)return;await formRef.value.validate(async errors=>{if(errors||!props.account)return;submitting.value=true;try{await resetPlatformAccountPassword(props.account.id,form.password);message.success('密码已重置，原会话已失效');visible.value=false}catch(error){message.error((error as {message?:string}).message||'重置密码失败')}finally{submitting.value=false}})}
</script>
