import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const routerSource = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
const progressSource = readFileSync(new URL('../utils/nprogress.ts', import.meta.url), 'utf8')
const progressStyle = readFileSync(new URL('../styles/nprogress.css', import.meta.url), 'utf8')

test('starts and finishes route progress across success and error paths', () => {
  assert.match(routerSource, /router\.beforeEach[\s\S]*startRouteProgress\(\)/)
  assert.match(routerSource, /router\.afterEach[\s\S]*finishRouteProgress\(\)/)
  assert.match(routerSource, /router\.onError[\s\S]*finishRouteProgress\(\)/)
})

test('uses a spinner-free theme-aware progress bar', () => {
  assert.match(progressSource, /showSpinner:\s*false/)
  assert.match(progressSource, /trickle:\s*false/)
  assert.match(progressSource, /barSelector:\s*'\.bar'/)
  assert.match(progressSource, /setAttribute\('role', 'progressbar'\)/)
  assert.match(progressSource, /setAttribute\('aria-label', '页面加载中'\)/)
  assert.match(progressSource, /NProgress\.done\(\)/)
  assert.doesNotMatch(progressSource, /NProgress\.remove\(\)/)
  assert.match(progressStyle, /var\(--nprogress-color/)
  assert.match(progressStyle, /z-index:\s*10000/)
})
