import { createHash, createHmac } from 'node:crypto'
import { readdir, readFile, unlink } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const frontendDirectory = resolve(scriptDirectory, '..')
const distDirectory = resolve(frontendDirectory, process.env.SOURCE_MAP_DIST_DIR || 'dist')
const uploadEnabled = process.env.SOURCE_MAP_UPLOAD_ENABLED === 'true'

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function hmac(key, value, encoding) {
  return createHmac('sha256', key).update(value).digest(encoding)
}

function rfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
}

function canonicalPath(endpoint, bucket, objectName) {
  const baseSegments = endpoint.pathname.split('/').filter(Boolean)
  const segments = [...baseSegments, bucket, ...objectName.split('/')]
  return `/${segments.map(rfc3986).join('/')}`
}

function signingKey(secretKey, date, region) {
  const dateKey = hmac(`AWS4${secretKey}`, date)
  const regionKey = hmac(dateKey, region)
  const serviceKey = hmac(regionKey, 's3')
  return hmac(serviceKey, 'aws4_request')
}

function signedRequest({ method, endpoint, bucket, objectName, body, checksum, config }) {
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const date = amzDate.slice(0, 8)
  const payloadHash = sha256(body)
  const pathname = canonicalPath(endpoint, bucket, objectName)
  const url = new URL(endpoint)
  url.pathname = pathname
  url.search = ''
  url.hash = ''

  const canonical = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  if (checksum) canonical['x-amz-meta-sha256'] = checksum
  if (method === 'PUT') canonical['content-type'] = 'application/json'

  const headerNames = Object.keys(canonical).sort()
  const canonicalHeaders = headerNames.map(name => `${name}:${canonical[name].trim()}\n`).join('')
  const signedHeaders = headerNames.join(';')
  const canonicalRequest = `${method}\n${pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`
  const scope = `${date}/${config.region}/s3/aws4_request`
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256(canonicalRequest)}`
  const signature = hmac(signingKey(config.secretKey, date, config.region), stringToSign, 'hex')
  const headers = {
    Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'X-Amz-Content-Sha256': payloadHash,
    'X-Amz-Date': amzDate,
  }
  if (checksum) headers['X-Amz-Meta-Sha256'] = checksum
  if (method === 'PUT') headers['Content-Type'] = 'application/json'
  return { url, headers }
}

async function mapFiles(directory) {
  const output = []
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return output
    throw error
  }
  for (const entry of entries) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) output.push(...await mapFiles(path))
    else if (entry.isFile() && entry.name.endsWith('.map')) output.push(path)
  }
  return output.sort()
}

function requireConfig() {
  const values = {
    endpoint: process.env.SOURCE_MAP_MINIO_ENDPOINT || '',
    bucket: process.env.SOURCE_MAP_MINIO_BUCKET || '',
    accessKey: process.env.SOURCE_MAP_MINIO_ACCESS_KEY || '',
    secretKey: process.env.SOURCE_MAP_MINIO_SECRET_KEY || '',
    appVersion: process.env.SOURCE_MAP_APP_VERSION || process.env.VITE_APP_VERSION || '',
    region: process.env.SOURCE_MAP_MINIO_REGION || 'us-east-1',
  }
  for (const [name, value] of Object.entries(values)) {
    if (!value) throw new Error(`Source map upload is enabled but ${name} is missing`)
  }
  const endpoint = new URL(values.endpoint)
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Source map MinIO endpoint must be a credential-free HTTP(S) URL')
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(values.bucket)) {
    throw new Error('Source map MinIO bucket name is invalid')
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(values.appVersion)) {
    throw new Error('Source map application version is invalid')
  }
  return { ...values, endpoint }
}

async function uploadAndVerify(path, config) {
  const body = await readFile(path)
  const checksum = sha256(body)
  const fileName = relative(distDirectory, path).split(sep).join('/')
  const objectName = `source-maps/${config.appVersion}/${fileName}`
  const put = signedRequest({
    method: 'PUT', endpoint: config.endpoint, bucket: config.bucket, objectName, body, checksum, config,
  })
  const putResponse = await fetch(put.url, { method: 'PUT', headers: put.headers, body })
  if (!putResponse.ok) throw new Error(`Source map object upload failed with HTTP ${putResponse.status}`)

  const emptyBody = Buffer.alloc(0)
  const head = signedRequest({
    method: 'HEAD', endpoint: config.endpoint, bucket: config.bucket, objectName, body: emptyBody, config,
  })
  const headResponse = await fetch(head.url, { method: 'HEAD', headers: head.headers })
  if (!headResponse.ok) throw new Error(`Source map object stat failed with HTTP ${headResponse.status}`)
  const remoteSize = Number(headResponse.headers.get('content-length'))
  const remoteChecksum = headResponse.headers.get('x-amz-meta-sha256')
  if (remoteSize !== body.byteLength || remoteChecksum !== checksum) {
    throw new Error('Source map object verification failed')
  }
}

async function main() {
  const files = await mapFiles(distDirectory)
  if (!uploadEnabled) {
    await Promise.all(files.map(path => unlink(path)))
    return
  }
  if (files.length === 0) throw new Error('Source map upload is enabled but no source maps were generated')
  const config = requireConfig()
  for (const path of files) await uploadAndVerify(path, config)
  for (const path of files) await unlink(path)
  process.stdout.write(`Verified and removed ${files.length} private source map object(s).\n`)
}

await main()
