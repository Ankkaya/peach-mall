import { Injectable } from '@nestjs/common';
import { DeliveryStatus, Prisma } from '@prisma/client';
import { TenantContextService } from '@/common/tenant/tenant-context.service';
import { AuditDeliveryService } from './audit-delivery.service';
import { AuditEnvelope, AuditTransactionClient } from './audit.types';

@Injectable()
export class AuditOutboxService {
  constructor(
    private readonly delivery: AuditDeliveryService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async append(transaction: AuditTransactionClient, event: AuditEnvelope): Promise<void> {
    const payload = this.delivery.prepare(event);
    if (payload.actorDomain === 'TENANT') {
      const tenantId = this.tenantContext.requireTenantId();
      if (payload.tenantId !== tenantId) {
        throw new Error('事务审计 tenantId 与当前租户不一致');
      }
    } else if (payload.tenantId !== undefined) {
      throw new Error('非租户事务审计禁止携带 tenantId');
    }

    await transaction.auditOutbox.create({
      data: {
        eventId: payload.eventId,
        actorDomain: payload.actorDomain,
        tenantId: payload.tenantId,
        actorId: payload.actorId,
        payload: payload as unknown as Prisma.InputJsonValue,
        status: DeliveryStatus.PENDING,
      },
    });
  }
}
