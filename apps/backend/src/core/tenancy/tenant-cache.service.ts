import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LRUCache } from 'lru-cache';
import type { ResolvedTenantContext } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';

export interface CachedTenantLookup {
  status: string;
  context: ResolvedTenantContext;
}

@Injectable()
export class TenantCacheService {
  private readonly cache: LRUCache<string, CachedTenantLookup>;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    this.cache = new LRUCache<string, CachedTenantLookup>({
      max: 500,
      ttl: this.configService.get('TENANT_CACHE_TTL_MS', { infer: true }),
    });
  }

  get(key: string): CachedTenantLookup | undefined {
    return this.cache.get(key);
  }

  set(key: string, value: CachedTenantLookup): void {
    this.cache.set(key, value);
  }

  invalidateTenant(subdomain: string, customDomain?: string | null): void {
    this.cache.delete(`sub:${subdomain.toLowerCase()}`);
    if (customDomain) {
      this.cache.delete(`dom:${customDomain.toLowerCase()}`);
    }
  }
}
