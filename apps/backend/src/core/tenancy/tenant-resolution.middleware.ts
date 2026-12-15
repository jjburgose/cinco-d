import { HttpStatus, Injectable, NestMiddleware } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import { LRUCache } from 'lru-cache';
import { ErrorCode, type ResolvedTenantContext } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { DomainException } from '../exceptions/domain.exception';
import { MasterPrismaService } from '../prisma/master-prisma.service';
import { TenantPrismaManager } from '../prisma/tenant-prisma.manager';
import { TenantContextStorage } from './tenant-context.storage';

interface CachedTenantLookup {
  status: string;
  context: ResolvedTenantContext;
}

export interface RequestWithTenant extends Request {
  tenant?: ResolvedTenantContext;
  requestId?: string;
}

const PLATFORM_EXEMPT_PREFIXES = ['/api/health', '/api/docs', '/api/superadmin'];

@Injectable()
export class TenantResolutionMiddleware implements NestMiddleware {
  private readonly tenantCache: LRUCache<string, CachedTenantLookup>;
  private readonly baseDomain: string;
  private readonly isDev: boolean;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantPrismaManager: TenantPrismaManager,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {
    this.baseDomain = this.configService.get('PLATFORM_BASE_DOMAIN', { infer: true }).toLowerCase();
    this.isDev = this.configService.get('APP_ENV', { infer: true }) === 'development';

    this.tenantCache = new LRUCache<string, CachedTenantLookup>({
      max: 500,
      ttl: this.configService.get('TENANT_CACHE_TTL_MS', { infer: true }),
    });
  }

  private extractHostIdentifier(req: Request): { subdomain: string | null; customDomain: string | null } {
    let rawHost = (req.headers.host || '').split(':')[0].trim().toLowerCase();

    // En desarrollo cuando Next.js (:3100) hace rewrite de /api/* -> 127.0.0.1:4100, preserva el origen en x-forwarded-host
    if (this.isDev && (rawHost === '127.0.0.1' || rawHost === 'localhost')) {
      const forwardedHost = req.headers['x-forwarded-host'];
      if (typeof forwardedHost === 'string' && forwardedHost.trim().length > 0) {
        rawHost = forwardedHost.split(',')[0].split(':')[0].trim().toLowerCase();
      }
    }

    if (!rawHost) {
      return { subdomain: null, customDomain: null };
    }

    // En desarrollo directo sin Apache: soporta *.localhost (ej. demo.localhost:4100) y header x-tenant-slug
    if (this.isDev) {
      if (rawHost.endsWith('.localhost')) {
        const localSub = rawHost.slice(0, -'.localhost'.length);
        if (localSub && !localSub.includes('.')) {
          return { subdomain: localSub, customDomain: null };
        }
      }

      if (rawHost === 'localhost' || rawHost === '127.0.0.1') {
        const devSlug = req.headers['x-tenant-slug'];
        if (typeof devSlug === 'string' && devSlug.trim().length > 0) {
          return { subdomain: devSlug.trim().toLowerCase(), customDomain: null };
        }
        return { subdomain: null, customDomain: null };
      }
    }

    // Dominio raíz de plataforma (ej. cincod.edu.co o cincod.local)
    if (rawHost === this.baseDomain || rawHost === `www.${this.baseDomain}`) {
      return { subdomain: null, customDomain: null };
    }

    // Subdominio bajo el dominio base (ej. colegio1.cincod.edu.co o colegio1.cincod.local)
    const suffix = `.${this.baseDomain}`;
    if (rawHost.endsWith(suffix)) {
      const subdomain = rawHost.slice(0, -suffix.length);
      if (subdomain && !subdomain.includes('.')) {
        return { subdomain, customDomain: null };
      }
    }

    // Dominio personalizado registrado en ten_colegios.custom_domain
    return { subdomain: null, customDomain: rawHost };
  }

  invalidateCache(key: string): void {
    this.tenantCache.delete(key.toLowerCase());
  }

  async use(req: RequestWithTenant, _res: Response, next: NextFunction): Promise<void> {
    const requestPath = req.originalUrl.split('?')[0];
    if (PLATFORM_EXEMPT_PREFIXES.some((prefix) => requestPath === prefix || requestPath.startsWith(`${prefix}/`))) {
      next();
      return;
    }

    const { subdomain, customDomain } = this.extractHostIdentifier(req);
    if (!subdomain && !customDomain) {
      next();
      return;
    }

    const lookupKey = subdomain ? `sub:${subdomain}` : `dom:${customDomain}`;
    let cached = this.tenantCache.get(lookupKey);

    if (!cached) {
      const tenant = await this.masterPrisma.tenant.findFirst({
        where: {
          deletedAt: null,
          ...(subdomain ? { subdomain } : { customDomain }),
        },
        select: {
          id: true,
          slug: true,
          subdomain: true,
          name: true,
          status: true,
          dbName: true,
          dbHost: true,
          dbPort: true,
          dbUser: true,
          dbPasswordEncrypted: true,
          dbKeyVersion: true,
          normativePreset: true,
          timezone: true,
          locale: true,
          currencyCode: true,
        },
      });

      if (!tenant) {
        throw new DomainException(
          ErrorCode.TENANT_NOT_FOUND,
          `No se encontró una institución registrada para "${subdomain ?? customDomain}".`,
          HttpStatus.NOT_FOUND,
        );
      }

      cached = {
        status: tenant.status,
        context: {
          id: tenant.id,
          slug: tenant.slug,
          subdomain: tenant.subdomain,
          name: tenant.name,
          dbName: tenant.dbName,
          dbHost: tenant.dbHost,
          dbPort: tenant.dbPort,
          dbUser: tenant.dbUser,
          dbPasswordEncrypted: tenant.dbPasswordEncrypted,
          dbKeyVersion: tenant.dbKeyVersion,
          normativePreset: tenant.normativePreset,
          timezone: tenant.timezone,
          locale: tenant.locale,
          currencyCode: tenant.currencyCode,
        },
      };

      this.tenantCache.set(lookupKey, cached);
    }

    if (cached.status === 'PROVISIONING') {
      throw new DomainException(
        ErrorCode.TENANT_PROVISIONING,
        'La institución se encuentra en proceso de aprovisionamiento. Intente en unos momentos.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (cached.status !== 'ACTIVE') {
      throw new DomainException(
        ErrorCode.TENANT_SUSPENDED,
        'El servicio de esta institución se encuentra temporalmente suspendido.',
        HttpStatus.FORBIDDEN,
      );
    }

    const prisma = this.tenantPrismaManager.getClient(cached.context);
    req.tenant = cached.context;

    this.tenantContextStorage.run({ tenant: cached.context, prisma }, () => {
      next();
    });
  }
}
