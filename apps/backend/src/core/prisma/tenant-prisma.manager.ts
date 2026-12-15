import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import { LRUCache } from 'lru-cache';
import type { ResolvedTenantContext } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { EnvelopeCryptoService } from '../crypto/envelope-crypto.service';

@Injectable()
export class TenantPrismaManager implements OnModuleDestroy {
  private readonly logger = new Logger(TenantPrismaManager.name);
  private readonly pool: LRUCache<string, TenantPrismaClient>;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly cryptoService: EnvelopeCryptoService,
  ) {
    const maxClients = this.configService.get('TENANT_POOL_MAX_SIZE', { infer: true });

    this.pool = new LRUCache<string, TenantPrismaClient>({
      max: maxClients,
      ttl: 1000 * 60 * 30, // 30 minutos de inactividad máxima antes de liberar pool
      updateAgeOnGet: true,
      dispose: (client, key) => {
        this.logger.log(`Cerrando conexión Prisma LRU inactiva del tenant: ${key}`);
        void client.$disconnect().catch((err: unknown) => {
          this.logger.error(`Error al desconectar tenant ${key}: ${String(err)}`);
        });
      },
    });
  }

  private buildTenantDatabaseUrl(tenant: ResolvedTenantContext): string {
    const plainPassword = this.cryptoService.decryptCompact(tenant.dbPasswordEncrypted);
    const encodedUser = encodeURIComponent(tenant.dbUser);
    const encodedPass = encodeURIComponent(plainPassword);
    return `mysql://${encodedUser}:${encodedPass}@${tenant.dbHost}:${tenant.dbPort}/${tenant.dbName}`;
  }

  getClient(tenant: ResolvedTenantContext): TenantPrismaClient {
    const cacheKey = `${tenant.slug}:${tenant.dbName}`;
    const existing = this.pool.get(cacheKey);
    if (existing) {
      return existing;
    }

    const datasourceUrl = this.buildTenantDatabaseUrl(tenant);
    const client = new TenantPrismaClient({
      datasources: {
        db: { url: datasourceUrl },
      },
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });

    this.pool.set(cacheKey, client);
    this.logger.log(
      `Pool Prisma inicializado para tenant "${tenant.slug}" (BD: ${tenant.dbName}, pool activo: ${this.pool.size})`,
    );
    return client;
  }

  async evictTenant(slug: string, dbName: string): Promise<void> {
    const cacheKey = `${slug}:${dbName}`;
    this.pool.delete(cacheKey);
  }

  getActivePoolSize(): number {
    return this.pool.size;
  }

  async onModuleDestroy(): Promise<void> {
    const disconnects: Promise<void>[] = [];
    for (const [, client] of this.pool.entries()) {
      disconnects.push(client.$disconnect());
    }
    this.pool.clear();
    await Promise.allSettled(disconnects);
    this.logger.log('Todas las conexiones Prisma multi-tenant fueron cerradas');
  }
}
