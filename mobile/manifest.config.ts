import { defineManifestConfig } from '@uni-helper/vite-plugin-uni-manifest'

const appId = (process.env.VITE_WECHAT_APP_ID || '').trim()

export default defineManifestConfig({
  name: 'Peach Mall',
  appid: appId || '__VITE_WECHAT_APP_ID__',
  description: 'Peach Mall mini-program',
  versionName: '1.0.0',
  versionCode: '100',
  'mp-weixin': {
    appid: appId || '__VITE_WECHAT_APP_ID__',
    setting: { es6: true, minified: true },
  },
  vueVersion: '3',
})
