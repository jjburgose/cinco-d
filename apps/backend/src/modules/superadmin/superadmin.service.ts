import { HttpStatus, Injectable } from '@nestjs/common';
import { execFile } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';
import { ErrorCode } from '@cincod/shared-types';
import type { ProvisionTenantInput } from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { TenantPrismaManager } from '../../core/prisma/tenant-prisma.manager';
import { TenantCacheService } from '../../core/tenancy/tenant-cache.service';

const execFileAsync = promisify(execFile);

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantPrismaManager: TenantPrismaManager,
    private readonly tenantCache: TenantCacheService,
    private readonly auditService: AuditService,
  ) {}

  async listTenants() {
    return this.masterPrisma.tenant.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        slug: true,
        name: true,
        subdomain: true,
        customDomain: true,
        countryCode: true,
        normativePreset: true,
        calendarType: true,
        currencyCode: true,
        timezone: true,
        status: true,
        subscriptionPlan: true,
        maxStudents: true,
        dbName: true,
        contactEmail: true,
        createdAt: true,
        moduleEntitlements: {
          include: { module: { select: { code: true, name: true } } },
        },
      },
    });
  }

  async provisionTenant(
    dto: ProvisionTenantInput,
    actor: { id: string; email: string; ipAddress?: string; requestId?: string },
  ) {
    const existing = await this.masterPrisma.tenant.findFirst({
      where: {
        OR: [{ slug: dto.slug }, { subdomain: dto.subdomain ?? dto.slug }],
      },
    });
    if (existing) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un colegio registrado con el slug/subdominio "${dto.slug}".`,
        HttpStatus.CONFLICT,
      );
    }

    const repoRoot = path.resolve(process.cwd(), '../..');
    const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

    try {
      await execFileAsync(
        pnpmBin,
        [
          'run',
          'tenant:provision',
          '--',
          `--slug=${dto.slug}`,
          `--name=${dto.name}`,
          `--subdomain=${dto.subdomain ?? dto.slug}`,
          `--preset=${dto.normativePreset}`,
          `--calendar=${dto.calendarType}`,
          `--country=${dto.countryCode}`,
          `--currency=${dto.currencyCode}`,
          `--timezone=${dto.timezone}`,
          `--locale=${dto.locale}`,
          `--admin-email=${dto.adminEmail}`,
          `--admin-first=${dto.adminFirstName}`,
          `--admin-last=${dto.adminLastName}`,
        ],
        {
          cwd: repoRoot,
          env: process.env,
          shell: process.platform === 'win32',
          timeout: 120000,
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DomainException(
        ErrorCode.INTERNAL_SERVER_ERROR,
        `Error al aprovisionar la base de datos del colegio: ${msg}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const created = await this.masterPrisma.tenant.findUnique({
      where: { slug: dto.slug },
      select: {
        id: true,
        slug: true,
        name: true,
        subdomain: true,
        dbName: true,
        normativePreset: true,
        status: true,
        createdAt: true,
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_PROVISIONED_TENANT',
      entityType: 'TENANT',
      entityId: created?.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: created,
    });

    return created;
  }

  async updateTenantStatus(
    tenantId: string,
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED',
    actor: { id: string; email: string; ipAddress?: string; requestId?: string },
  ) {
    const existing = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await this.masterPrisma.tenant.update({
      where: { id: tenantId },
      data: { status },
      select: { id: true, slug: true, subdomain: true, name: true, status: true, dbName: true },
    });

    // Invalidar caché y cerrar pool LRU inmediatamente
    this.tenantCache.invalidateTenant(existing.subdomain, existing.customDomain);
    if (status !== 'ACTIVE') {
      await this.tenantPrismaManager.evictTenant(existing.slug, existing.dbName);
    }

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_TENANT_STATUS',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: { status: existing.status },
      after: { status: updated.status },
    });

    return updated;
  }

  async listGlobalModules() {
    return this.masterPrisma.globalModule.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  async updateTenantEntitlements(
    tenantId: string,
    entitlements: Array<{ moduleCode: string; isAllowed: boolean }>,
    actor: { id: string; email: string; ipAddress?: string; requestId?: string },
  ) {
    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const modules = await this.masterPrisma.globalModule.findMany();
    const byCode = new Map(modules.map((m) => [m.code, m]));

    for (const item of entitlements) {
      const mod = byCode.get(item.moduleCode);
      if (!mod) continue;
      await this.masterPrisma.tenantModuleEntitlement.upsert({
        where: { tenantId_moduleId: { tenantId, moduleId: mod.id } },
        update: { isAllowed: item.isAllowed },
        create: { tenantId, moduleId: mod.id, isAllowed: item.isAllowed },
      });
    }

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_ENTITLEMENTS',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: entitlements,
    });

    return this.masterPrisma.tenantModuleEntitlement.findMany({
      where: { tenantId },
      include: { module: { select: { code: true, name: true } } },
    });
  }

  async listTemplatePackages() {
    return this.masterPrisma.templatePackage.findMany({
      where: { deletedAt: null },
      include: {
        items: {
          select: { id: true, category: true, templateKey: true, name: true, pageFormat: true, orientation: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listMigrations() {
    return this.masterPrisma.migrationRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 25,
      include: {
        tenantResults: {
          include: { tenant: { select: { slug: true, name: true, dbName: true } } },
        },
      },
    });
  }
}
