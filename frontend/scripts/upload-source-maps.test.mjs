import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

const execFileAsync = promisify(execFile)
const script = resolve(import.meta.dirname, 'upload-source-maps.mjs')

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'source-map-test-'))
  const assets = join(directory, 'assets')
  const map = join(assets, 'app.js.map')
  await mkdir(assets, { recursive: true })
  await writeFile(map, '{"version":3,"sources":["app.ts"]}')
  return { directory, map }
}

async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

test('disabled source map upload removes any maps without requiring credentials', async () => {
  const files = await fixture()
  try {
    await execFileAsync(process.execPath, [script], {
      env: { ...process.env, SOURCE_MAP_UPLOAD_ENABLED: 'false', SOURCE_MAP_DIST_DIR: files.directory },
    })
    assert.equal(await exists(files.map), false)
  } finally {
    await rm(files.directory, { recursive: true, force: true })
  }
})

test('enabled source map upload fails closed on missing configuration and keeps local maps', async () => {
  const files = await fixture()
  try {
    await assert.rejects(execFileAsync(process.execPath, [script], {
      env: {
        ...process.env,
        SOURCE_MAP_UPLOAD_ENABLED: 'true',
        SOURCE_MAP_DIST_DIR: files.directory,
        SOURCE_MAP_APP_VERSION: '',
        SOURCE_MAP_MINIO_ENDPOINT: '',
        SOURCE_MAP_MINIO_BUCKET: '',
        SOURCE_MAP_MINIO_ACCESS_KEY: '',
        SOURCE_MAP_MINIO_SECRET_KEY: '',
      },
    }))
    assert.equal(await exists(files.map), true)
  } finally {
    await rm(files.directory, { recursive: true, force: true })
  }
})

test('uploads each map and verifies object stat before deleting the public copy', async () => {
  const files = await fixture()
  const mapBody = await readFile(files.map)
  const requests = []
  let uploadedChecksum = ''
  const server = http.createServer((request, response) => {
    requests.push({ method: request.method, url: request.url, authorization: request.headers.authorization })
    if (request.method === 'PUT') {
      const chunks = []
      request.on('data', chunk => chunks.push(chunk))
      request.on('end', () => {
        assert.deepEqual(Buffer.concat(chunks), mapBody)
        uploadedChecksum = String(request.headers['x-amz-meta-sha256'] || '')
        response.writeHead(200)
        response.end()
      })
      return
    }
    if (request.method === 'HEAD') {
      response.writeHead(200, {
        'Content-Length': String(mapBody.byteLength),
        'X-Amz-Meta-Sha256': uploadedChecksum,
      })
      response.end()
      return
    }
    response.writeHead(405)
    response.end()
  })
  await new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')

  try {
    await execFileAsync(process.execPath, [script], {
      env: {
        ...process.env,
        SOURCE_MAP_UPLOAD_ENABLED: 'true',
        SOURCE_MAP_DIST_DIR: files.directory,
        SOURCE_MAP_APP_VERSION: '2026.07.31+test',
        SOURCE_MAP_MINIO_ENDPOINT: `http://127.0.0.1:${address.port}`,
        SOURCE_MAP_MINIO_BUCKET: 'source-maps-test',
        SOURCE_MAP_MINIO_ACCESS_KEY: 'build-access',
        SOURCE_MAP_MINIO_SECRET_KEY: 'build-secret',
      },
    })

    assert.equal(await exists(files.map), false)
    assert.deepEqual(requests.map(item => item.method), ['PUT', 'HEAD'])
    assert.equal(requests[0].url, '/source-maps-test/source-maps/2026.07.31%2Btest/assets/app.js.map')
    assert.match(requests[0].authorization, /^AWS4-HMAC-SHA256 Credential=build-access\//)
    assert.equal(requests.every(item => !String(item.authorization).includes('build-secret')), true)
  } finally {
    await new Promise(resolveClose => server.close(resolveClose))
    await rm(files.directory, { recursive: true, force: true })
  }
})
