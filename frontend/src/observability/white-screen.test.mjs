import assert from 'node:assert/strict'
import test from 'node:test'
import { shouldReportWhiteScreen, WHITE_SCREEN_MESSAGE } from './white-screen.ts'

test('reports only an absent, empty, hidden, transparent, or zero-sized application root', () => {
  assert.equal(shouldReportWhiteScreen(null), true)
  assert.equal(shouldReportWhiteScreen({ exists: true, childElementCount: 0, textLength: 0, width: 100, height: 100, display: 'block', visibility: 'visible', opacity: 1 }), true)
  assert.equal(shouldReportWhiteScreen({ exists: true, childElementCount: 1, textLength: 4, width: 100, height: 100, display: 'none', visibility: 'visible', opacity: 1 }), true)
  assert.equal(shouldReportWhiteScreen({ exists: true, childElementCount: 1, textLength: 4, width: 100, height: 100, display: 'block', visibility: 'hidden', opacity: 1 }), true)
  assert.equal(shouldReportWhiteScreen({ exists: true, childElementCount: 1, textLength: 4, width: 100, height: 100, display: 'block', visibility: 'visible', opacity: 0 }), true)
  assert.equal(shouldReportWhiteScreen({ exists: true, childElementCount: 1, textLength: 4, width: 0, height: 0, display: 'block', visibility: 'visible', opacity: 1 }), true)
  assert.equal(shouldReportWhiteScreen({ exists: true, childElementCount: 1, textLength: 0, width: 100, height: 100, display: 'block', visibility: 'visible', opacity: 1 }), false)
})

test('uses the stable backend-classified white-screen message without page data', () => {
  assert.equal(WHITE_SCREEN_MESSAGE, 'WhiteScreenError: application root remained empty after load')
  assert.doesNotMatch(WHITE_SCREEN_MESSAGE, /url|route|user|token|cookie/i)
})
