import { platformApi, tenantApi } from './request'

export type NavigationMode = 'module' | 'all'
export type LayoutDensity = 'compact' | 'comfortable' | 'spacious'
export type DialogStyle = 'adaptive' | 'modal' | 'drawer'

export interface PlatformAppearance {
  navigationMode: NavigationMode
  themeColor: string
  fontSize: number
  density: LayoutDensity
  dialogStyle: DialogStyle
  borderRadius: number
}

export const DEFAULT_PLATFORM_APPEARANCE: PlatformAppearance = {
  navigationMode: 'module',
  themeColor: '#18A058',
  fontSize: 14,
  density: 'comfortable',
  dialogStyle: 'adaptive',
  borderRadius: 8,
}

export function getPublicPlatformAppearance() {
  return tenantApi.get<PlatformAppearance>('/platform-appearance', { timeout: 3000 })
}

export function getPlatformAppearance() {
  return platformApi.get<PlatformAppearance>('/platform/settings/appearance')
}

export function updatePlatformAppearance(data: PlatformAppearance) {
  return platformApi.put<PlatformAppearance>('/platform/settings/appearance', data)
}
