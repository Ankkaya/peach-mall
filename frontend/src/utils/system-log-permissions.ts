export const LEGACY_SYSTEM_LOG_PERMISSION = 'system:log:view'

const LEGACY_READ_ONLY_ALIASES = new Set([
  'system:observability:overview',
  'system:audit:view',
  'system:login-log:view',
  'system:access-log:view',
  'system:error-log:view',
  'system:job-log:view',
  'system:alert:view',
  'system:log-archive:view',
])

export function hasSystemLogPermission(granted: ReadonlySet<string>, permission: string): boolean {
  return granted.has(permission)
    || (granted.has(LEGACY_SYSTEM_LOG_PERMISSION) && LEGACY_READ_ONLY_ALIASES.has(permission))
}

