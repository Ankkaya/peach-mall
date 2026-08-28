import NProgress from 'nprogress'

NProgress.configure({
  minimum: 0.1,
  easing: 'ease',
  speed: 280,
  trickle: false,
  showSpinner: false,
  barSelector: '.bar',
})

export function startRouteProgress() {
  NProgress.start()
  const progressBar = document.querySelector<HTMLElement>('#nprogress .bar')
  progressBar?.setAttribute('role', 'progressbar')
  progressBar?.setAttribute('aria-label', '页面加载中')
}

export function finishRouteProgress() {
  NProgress.done()
}
