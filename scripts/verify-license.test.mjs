import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'

const projectRoot = resolve(import.meta.dirname, '..')
const read = path => readFileSync(resolve(projectRoot, path), 'utf8')

test('repository and package metadata consistently declare MIT', () => {
  const license = read('LICENSE')
  assert.match(license, /^MIT License$/m)
  assert.match(license, /Permission is hereby granted, free of charge/)

  for (const path of ['package.json', 'backend/package.json', 'frontend/package.json']) {
    const manifest = JSON.parse(read(path))
    assert.equal(manifest.license, 'MIT', `${path} must declare MIT`)
  }
})

test('readme points to the repository MIT license', () => {
  const readme = read('README.md')
  assert.match(readme, /\[MIT\]\(\.\/LICENSE\)/)
  assert.doesNotMatch(readme, /\bISC\b/)
})
