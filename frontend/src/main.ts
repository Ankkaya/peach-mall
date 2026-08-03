import { createApp } from 'vue'
import { createPinia } from 'pinia'
import naive from 'naive-ui'
import App from './App.vue'
import router from './router'
import { initializeFrontendObservability } from './observability/faro'
import {
  OBSERVABILITY_MODE,
  isFullObservabilityEnabled,
} from './observability/observability-mode'
import { useThemeStore } from './store/modules/theme'
import './styles/reset.css'
import './style.css'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)
app.use(naive)
if (isFullObservabilityEnabled(OBSERVABILITY_MODE)) {
  initializeFrontendObservability(app, router)
}

// 初始化主题（必须在 mount 之前，确保 CSS 变量先设置好）
const themeStore = useThemeStore()
themeStore.init()

app.mount('#app')
