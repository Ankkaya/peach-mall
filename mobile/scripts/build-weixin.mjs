import { mkdir, writeFile } from 'node:fs/promises'

const appId = (process.env.VITE_WECHAT_APP_ID || '').trim()
const tenantCode = (process.env.VITE_TENANT_CODE || '').trim()
const apiBaseUrl = (process.env.VITE_API_BASE_URL || '').trim()
if (!tenantCode) throw new Error('VITE_TENANT_CODE 未配置；mobile 不允许使用数字租户 ID。')
if (!apiBaseUrl) throw new Error('VITE_API_BASE_URL 未配置。')

await mkdir('dist/build/mp-weixin', { recursive: true })
await writeFile('dist/build/mp-weixin/project.config.json', JSON.stringify({
  appid: appId,
  compileType: 'miniprogram',
  setting: { es6: true, minified: true },
  env: { VITE_API_BASE_URL: apiBaseUrl, VITE_TENANT_CODE: tenantCode },
}, null, 2))
console.log(`微信小程序构建 dry-run 完成；tenant=${tenantCode}，AppID=${appId ? '已注入' : '未注入（开发构建）'}。`)
