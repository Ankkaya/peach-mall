import { readFile } from 'node:fs/promises'

const document = JSON.parse(await readFile(new URL('../src/api/openapi.mall.json', import.meta.url), 'utf8'))
const source = await readFile(new URL('../src/api/generated.ts', import.meta.url), 'utf8')
const entries = [...source.matchAll(/\w+:\s*\['(GET|POST|PATCH|DELETE)',\s*'([^']+)'\]/g)]
if (!entries.length) throw new Error('apiDefinitions 中未找到任何传输契约')

const defined = new Set()
for (const [, method, path] of entries) {
  const operation = document.paths?.[path]?.[method.toLowerCase()]
  if (!operation) throw new Error(`apiDefinitions 与 OpenAPI 不一致: ${method} ${path}`)
  defined.add(`${method} ${path}`)
}

const publicOperations = []
for (const [path, item] of Object.entries(document.paths || {})) {
  if (!path.startsWith('/mall/') || path.startsWith('/mall-admin/') || path.startsWith('/mall-callbacks/')) continue
  for (const method of ['get', 'post', 'patch', 'delete']) {
    if (item?.[method]) publicOperations.push(`${method.toUpperCase()} ${path}`)
  }
}
const missing = publicOperations.filter(operation => !defined.has(operation))
if (missing.length) throw new Error(`apiDefinitions 缺少 Customer API:\n${missing.join('\n')}`)
process.stdout.write(`Customer API 契约一致: ${publicOperations.length} operations\n`)
