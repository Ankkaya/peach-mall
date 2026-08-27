import { BadRequestException, Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { TENANT_ID_FALLBACK_HEADER, TENANT_ID_HEADER } from './tenant.constants';

export interface TenantContext {
  tenantId?: number;
}

type HeaderValue = string | string[] | undefined;

@Injectable()
export class TenantContextService {
  private readonly storage = new AsyncLocalStorage<TenantContext>();

  run<T>(context: TenantContext, callback: () => T): T {
    return this.storage.run(context, () => {
      const result = callback();
      // PrismaPromise and some queue clients are lazy thenables: merely
      // returning them from AsyncLocalStorage.run does not start their work.
      // Assimilate the thenable while the tenant store is still active so its
      // deferred query cannot execute after the context has already ended.
      if (isThenable(result)) {
        return new Promise((resolve, reject) => result.then(resolve, reject)) as T;
      }
      return result;
    });
  }

  getTenantId(): number | undefined {
    return this.storage.getStore()?.tenantId;
  }

  requireTenantId(): number {
    const tenantId = this.getTenantId();
    if (!tenantId) {
      throw new BadRequestException(`缺少 ${TENANT_ID_HEADER} 请求头`);
    }
    return tenantId;
  }

  parseHeader(headers: Record<string, HeaderValue> | undefined): number | undefined {
    const rawValue = headers?.[TENANT_ID_HEADER] ?? headers?.[TENANT_ID_FALLBACK_HEADER];
    if (rawValue === undefined) {
      return undefined;
    }

    const value = Array.isArray(rawValue) ? rawValue[0] : rawValue;
    const tenantId = Number(value);
    if (!Number.isInteger(tenantId) || tenantId <= 0) {
      throw new BadRequestException(`${TENANT_ID_HEADER} 请求头必须是正整数`);
    }

    return tenantId;
  }
}

function isThenable<T>(value: T): value is T & PromiseLike<Awaited<T>> {
  return (typeof value === 'object' && value !== null || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function';
}
