import { createApp } from 'vue'
import { createPinia } from 'pinia'
import naive from 'naive-ui'
import App from './App.vue'
import router from './router'
import {
  OBSERVABILITY_MODE,
  isFullObservabilityEnabled,
} from './observability/observability-mode'
import { useThemeStore } from './store/modules/theme'
import { usePlatformAppearanceStore } from './store/modules/platform-appearance'
import './styles/reset.css'
import 'nprogress/nprogress.css'
import './styles/nprogress.css'
import './style.css'

async function bootstrap() {
  const app = createApp(App)
  const pinia = createPinia()

  app.use(pinia)
  app.use(router)
  app.use(naive)
  if (isFullObservabilityEnabled(OBSERVABILITY_MODE)) {
    try {
      const { initializeFrontendObservability } = await import('./observability/faro')
      initializeFrontendObservability(app, router)
    } catch {
      // Full observability is fail-open: a telemetry chunk failure must not block the SPA.
    }
  }

  // 初始化主题（必须在 mount 之前，确保 CSS 变量先设置好）
  const themeStore = useThemeStore()
  themeStore.init()
  await usePlatformAppearanceStore().loadPublic()

  app.mount('#app')
}

void bootstrap()
