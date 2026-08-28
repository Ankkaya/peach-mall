import { platformApi } from './request'
import type { PlatformSaasApi } from '@/types/api/index.ts'

export interface PlatformHealth {
  status: 'ready'
  checks: {
    database: 'ok'
    redis: 'ok'
    minio: 'ok'
  }
  timestamp: string
}

export const getPlatformDashboardOverview = () => {
  return platformApi.get<PlatformSaasApi.DashboardOverview>('/platform/dashboard/overview')
}

export const getPlatformHealth = () => {
  return platformApi.get<PlatformHealth>('/health/ready')
}
