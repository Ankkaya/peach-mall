<script setup lang="ts">
import { restoreCustomerTokens } from './api'
restoreCustomerTokens()
</script>

<style>
page { min-height: 100%; background: #f7f8fa; color: #233044; font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif; }
view, text { box-sizing: border-box; }
.page { min-height: 100vh; padding: 24rpx; padding-bottom: 48rpx; }
.title { margin: 10rpx 0 24rpx; color: #233044; font-size: 42rpx; font-weight: 700; }
.section-title { margin: 28rpx 0 18rpx; font-size: 32rpx; font-weight: 700; }
.panel { margin-bottom: 20rpx; padding: 24rpx; border-radius: 20rpx; background: #fff; }
.button { margin: 20rpx 0 0; color: white; background: #ef8b55; border-radius: 48rpx; }
.muted { color: #8a96a8; font-size: 26rpx; }
.empty { padding: 100rpx 20rpx; color: #8a96a8; text-align: center; }
.row { display: flex; align-items: center; justify-content: space-between; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20rpx; }
input, textarea { width: 100%; padding: 18rpx; border: 1rpx solid #e5e9ef; border-radius: 12rpx; background: #fafbfc; }
</style>
