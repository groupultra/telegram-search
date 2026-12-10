import NProgress from 'nprogress'

import { autoAnimatePlugin } from '@formkit/auto-animate/vue'
import { initLogger, LoggerFormat } from '@guiiai/logg'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { useAccountStore, useSessionStore } from '@tg-search/client'
import { createPinia } from 'pinia'
import { setupLayouts } from 'virtual:generated-layouts'
import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import { routes as generatedRoutes } from 'vue-router/auto-routes'

import App from './App.vue'

import { LOG_LEVEL } from './constants'
import { isServerAuthRoute } from './lib/server-auth'
import { i18n } from './modules/i18n'
import { initPosthog } from './modules/posthog'
import { createPGliteDevtoolsPlugin } from './plugins/pglite-devtools'

import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/instrument-serif/latin-400-italic.css'
import '@unocss/reset/tailwind.css'
import 'nprogress/nprogress.css'
import 'uno.css'
import 'markstream-vue/index.css'
import 'vue-sonner/style.css'
import './styles/main.css'

initPosthog()
initLogger(LOG_LEVEL, LoggerFormat.Pretty)

const app = createApp(App)

const pinia = createPinia()
app.use(pinia)

const sessionStore = useSessionStore()
sessionStore.init()

const routes = setupLayouts([
  ...generatedRoutes.filter(_ => true),
  {
    path: '/search/:pathMatch(.*)*',
    redirect: '/',
  },
])
const router = createRouter({
  routes,
  history: createWebHistory(import.meta.env.BASE_URL),
})

// Configure NProgress
NProgress.configure({ showSpinner: false })

// Add router navigation guards for NProgress
router.beforeEach((to) => {
  NProgress.start()

  // The OAuth pages run before any Telegram account is ready.
  if (isServerAuthRoute(to.path))
    return true

  const accountStore = useAccountStore()
  const isLoginRoute = to.path === '/login'
  const hasValidLogin = accountStore.isReady

  if (!isLoginRoute && !hasValidLogin) {
    return {
      path: '/login',
      query: { redirect: to.fullPath },
    }
  }
  if (isLoginRoute && hasValidLogin) {
    return '/'
  }
  return true
})

router.afterEach(() => {
  NProgress.done()
})

router.onError(() => {
  NProgress.done()
})

app.use(i18n)
app.use(router)
app.use(VueQueryPlugin)
app.use(autoAnimatePlugin)
app.use(createPGliteDevtoolsPlugin())

app.mount('#app')
