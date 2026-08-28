import { Injectable } from '@nestjs/common';
import { PlatformPrismaService } from '@/infrastructure/prisma/platform-prisma.service';

@Injectable()
export class PlatformDashboardService {
  constructor(private readonly prisma: PlatformPrismaService) {}

  async overview() {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const expiringCutoff = new Date(now);
    expiringCutoff.setDate(expiringCutoff.getDate() + 30);

    const [tenantOverview, platformAccountStats, plans] = await Promise.all([
      this.prisma.runWithTenantBypass(
        {
          caller: 'PlatformDashboardService.overview',
          reason: 'Aggregate cross-tenant operational metrics for the platform dashboard',
          affectedModels: ['Tenant', 'TenantSubscription'],
        },
        async (client) => {
          const currentSubscriptionWhere = {
            deletedAt: null,
            status: 'ACTIVE' as const,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          };
          const [
            totalTenants,
            activeTenants,
            addedThisMonth,
            activeSubscriptions,
            expiringSoon,
            expiredSubscriptions,
            canceledSubscriptions,
            recentTenants,
            activeSubscriptionsByPlan,
          ] = await Promise.all([
            client.tenant.count({ where: { deletedAt: null } }),
            client.tenant.count({ where: { deletedAt: null, isEnabled: true } }),
            client.tenant.count({ where: { deletedAt: null, createdAt: { gte: monthStart } } }),
            client.tenantSubscription.count({ where: currentSubscriptionWhere }),
            client.tenantSubscription.count({
              where: {
                deletedAt: null,
                status: 'ACTIVE',
                expiresAt: { gt: now, lte: expiringCutoff },
              },
            }),
            client.tenantSubscription.count({
              where: {
                deletedAt: null,
                OR: [
                  { status: 'EXPIRED' },
                  { status: 'ACTIVE', expiresAt: { lte: now } },
                ],
              },
            }),
            client.tenantSubscription.count({
              where: { deletedAt: null, status: 'CANCELED' },
            }),
            client.tenant.findMany({
              where: { deletedAt: null },
              orderBy: { createdAt: 'desc' },
              take: 6,
              select: {
                id: true,
                name: true,
                code: true,
                isEnabled: true,
                createdAt: true,
                subscription: {
                  select: {
                    status: true,
                    expiresAt: true,
                    plan: { select: { name: true } },
                  },
                },
              },
            }),
            client.tenantSubscription.groupBy({
              by: ['planId'],
              where: currentSubscriptionWhere,
              _count: { _all: true },
            }),
          ]);

          return {
            tenants: {
              total: totalTenants,
              active: activeTenants,
              disabled: totalTenants - activeTenants,
              addedThisMonth,
            },
            subscriptions: {
              active: activeSubscriptions,
              expiringSoon,
              expired: expiredSubscriptions,
              canceled: canceledSubscriptions,
            },
            recentTenants,
            activeSubscriptionsByPlan,
          };
        },
      ),
      Promise.all([
        this.prisma.platformUser.count({ where: { deletedAt: null } }),
        this.prisma.platformUser.count({ where: { deletedAt: null, isEnabled: true } }),
      ]),
      this.prisma.saasPlan.findMany({
        where: { deletedAt: null, isEnabled: true },
        select: { id: true, name: true },
        orderBy: [{ sort: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const subscriptionCountByPlan = new Map(
      tenantOverview.activeSubscriptionsByPlan.map(item => [item.planId, item._count._all]),
    );

    return {
      tenants: tenantOverview.tenants,
      subscriptions: tenantOverview.subscriptions,
      plans: plans.map(plan => ({
        id: plan.id,
        name: plan.name,
        tenantCount: subscriptionCountByPlan.get(plan.id) ?? 0,
      })),
      platformAccounts: {
        total: platformAccountStats[0],
        enabled: platformAccountStats[1],
      },
      recentTenants: tenantOverview.recentTenants,
      generatedAt: now,
    };
  }
}
