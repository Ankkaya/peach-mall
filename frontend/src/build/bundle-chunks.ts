export function resolveManualChunk(id: string): string | undefined {
  const normalizedId = id.replace(/\\/g, '/')

  if (normalizedId.includes('/node_modules/naive-ui/')) {
    return 'naive-vendor'
  }
  if (normalizedId.includes('/node_modules/xlsx/')) {
    return 'xlsx-vendor'
  }
  if (
    normalizedId.includes('/node_modules/tinymce/')
    || normalizedId.includes('/node_modules/@tinymce/tinymce-vue/')
  ) {
    return 'tinymce-vendor'
  }
  if (
    normalizedId.includes('/node_modules/@grafana/faro-web-sdk/')
    || normalizedId.includes('/node_modules/@grafana/faro-web-tracing/')
  ) {
    return 'faro-vendor'
  }
  return undefined
}
