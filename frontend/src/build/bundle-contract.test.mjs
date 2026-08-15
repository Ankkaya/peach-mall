import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { resolveManualChunk } from './bundle-chunks.ts'

test('splits large optional and UI dependencies into stable vendor chunks', () => {
  assert.equal(resolveManualChunk('/app/node_modules/naive-ui/es/button/src/Button.mjs'), 'naive-vendor')
  assert.equal(resolveManualChunk('/app/node_modules/xlsx/xlsx.mjs'), 'xlsx-vendor')
  assert.equal(resolveManualChunk('/app/node_modules/tinymce/tinymce.js'), 'tinymce-vendor')
  assert.equal(resolveManualChunk('/app/node_modules/@tinymce/tinymce-vue/lib/main.js'), 'tinymce-vendor')
  assert.equal(resolveManualChunk('/app/node_modules/@grafana/faro-web-sdk/dist/index.js'), 'faro-vendor')
  assert.equal(resolveManualChunk('/app/node_modules/@grafana/faro-web-tracing/dist/index.js'), 'faro-vendor')
  assert.equal(resolveManualChunk('/app/src/views/dashboard/index.vue'), undefined)
})

test('loads the Faro runtime only after full mode is selected', () => {
  const main = readFileSync(resolve(import.meta.dirname, '../main.ts'), 'utf8')
  assert.doesNotMatch(main, /^import .*from ['"]\.\/observability\/faro['"]/m)
  assert.match(main, /import\(['"]\.\/observability\/faro['"]\)/)
})
