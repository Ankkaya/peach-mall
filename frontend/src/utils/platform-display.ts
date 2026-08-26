import type { SubscriptionStatus } from '@/types'
import type { PlatformLoginType, PlatformOperationAction } from '@/api/platform-logs'

type TagType = 'success' | 'error' | 'default'

const subscriptionStatusMap: Record<SubscriptionStatus, { label: string; type: TagType }> = {
  ACTIVE: { label: '有效', type: 'success' },
  EXPIRED: { label: '已过期', type: 'error' },
  CANCELED: { label: '已取消', type: 'default' },
}

const operationActionLabels: Record<PlatformOperationAction, string> = {
  CREATE: '新增',
  UPDATE: '更新',
  DELETE: '删除',
  LOGIN: '登录',
  LOGOUT: '退出登录',
  OTHER: '其他',
}

const loginTypeLabels: Record<PlatformLoginType, string> = {
  LOGIN: '登录',
  LOGOUT: '退出登录',
  REFRESH: '刷新凭证',
  REGISTER: '注册',
  LOCK: '锁定账号',
  UNLOCK: '解锁账号',
  RISK_REJECTED: '风险拦截',
}

const auditModuleLabels: Record<string, string> = {
  'tenant': '租户管理',
  'tenant-bypass': '跨租户数据访问',
  'platform-accounts': '平台账号',
  'saas-tenants': '租户管理',
  'system-menus': '系统菜单',
  'saas-menus': '系统菜单',
  'tenant-admins': '租户管理员',
  'platform-logs': '平台日志',
  'platform-login-security': '登录安全',
}

const semanticActionLabels: Record<string, string> = {
  TENANT_BYPASS: '跨租户数据访问',
  CREATE_PLATFORM_ACCOUNT: '新增平台账号',
  UPDATE_PLATFORM_ACCOUNT: '更新平台账号',
  UPDATE_PLATFORM_ACCOUNT_PRIVILEGES: '调整平台账号权限',
  RESET_PLATFORM_PASSWORD: '重置平台账号密码',
  DELETE_PLATFORM_ACCOUNT: '删除平台账号',
  CREATE_SYSTEM_MENU: '新增系统菜单',
  UPDATE_SYSTEM_MENU: '更新系统菜单',
  DELETE_SYSTEM_MENU: '删除系统菜单',
  DELETE_SYSTEM_MENUS: '批量删除系统菜单',
  UPDATE_TENANT: '更新租户',
  UPDATE_TENANT_PROFILE: '更新租户资料',
  UPDATE_TENANT_STATUS: '更新租户状态',
  UPDATE_TENANT_MENU_GRANTS: '更新租户功能授权',
  CHANGE_TENANT_OWNER: '变更租户所有者',
  REQUEST_LOG_EXPORT: '申请日志导出',
  STAGE_LOG_RESTORE: '暂存日志恢复',
  MERGE_LOG_RESTORE: '合并日志恢复',
  LOGIN_SECURITY_FALLBACK: '登录安全日志降级写入',
}

const loginReasonLabels: Record<string, string> = {
  LOGIN_SUCCESS: '登录成功',
  LOGOUT_SUCCESS: '退出成功',
  REFRESH_SUCCESS: '凭证刷新成功',
  INVALID_CREDENTIALS: '用户名或密码错误',
  INVALID_CREDENTIAL_PAYLOAD: '登录参数无效',
  ACCOUNT_DISABLED: '账号已停用',
  ACCOUNT_LOCKED: '账号已锁定',
  RISK_REJECTED: '风险策略拦截',
}

export const subscriptionStatusOptions = Object.entries(subscriptionStatusMap).map(([value, meta]) => ({
  label: meta.label,
  value: value as SubscriptionStatus,
}))

export const operationActionOptions = Object.entries(operationActionLabels).map(([value, label]) => ({
  label,
  value: value as PlatformOperationAction,
}))

export const auditModuleOptions = [
  { label: '平台账号', value: 'platform-accounts' },
  { label: '租户管理', value: 'saas-tenants' },
  { label: '租户管理员', value: 'tenant-admins' },
  { label: '跨租户数据访问', value: 'tenant-bypass' },
  { label: '系统菜单', value: 'system-menus' },
  { label: '平台日志', value: 'platform-logs' },
  { label: '登录安全', value: 'platform-login-security' },
]

export const loginTypeOptions = Object.entries(loginTypeLabels).map(([value, label]) => ({
  label,
  value: value as PlatformLoginType,
}))

export const loginReasonOptions = Object.entries(loginReasonLabels).map(([value, label]) => ({ label, value }))

export function getSubscriptionStatusMeta(status?: SubscriptionStatus | null) {
  return status ? subscriptionStatusMap[status] : undefined
}

export function getOperationActionLabel(action: PlatformOperationAction) {
  return operationActionLabels[action]
}

export function getAuditModuleLabel(module?: string | null) {
  if (!module) return '系统任务'
  return auditModuleLabels[module] || module
}

export function getSemanticActionLabel(action?: string | null) {
  if (!action) return '系统数据访问'
  return semanticActionLabels[action] || '其他平台操作'
}

export function getLoginTypeLabel(type: PlatformLoginType) {
  return loginTypeLabels[type]
}

export function getLoginReasonLabel(reason?: string | null) {
  if (!reason) return '-'
  return loginReasonLabels[reason] || '其他原因'
}
