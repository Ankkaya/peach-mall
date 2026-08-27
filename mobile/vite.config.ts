import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
import manifest from '@uni-helper/vite-plugin-uni-manifest'

export default defineConfig({ plugins: [manifest(), uni()] })
