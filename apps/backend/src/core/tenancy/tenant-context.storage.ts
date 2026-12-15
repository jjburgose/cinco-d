import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';
import type { PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import type { ResolvedTenantContext } from '@cincod/shared-types';

export interface TenantRequestStore {
  tenant: ResolvedTenantContext;
  prisma: TenantPrismaClient;
}

@Injectable()
export class TenantContextStorage {
  private readonly als = new AsyncLocalStorage<TenantRequestStore>();

  run<T>(store: TenantRequestStore, callback: () => T): T {
    return this.als.run(store, callback);
  }

  getStore(): TenantRequestStore | undefined {
    return this.als.getStore();
  }

  getTenantOrThrow(): ResolvedTenantContext {
    const store = this.als.getStore();
    if (!store) {
      throw new Error('No hay contexto de tenant activo en la solicitud actual');
    }
    return store.tenant;
  }

  getPrismaOrThrow(): TenantPrismaClient {
    const store = this.als.getStore();
    if (!store) {
      throw new Error('No hay cliente Prisma de tenant activo en la solicitud actual');
    }
    return store.prisma;
  }
}
