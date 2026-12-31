import { HttpStatus, Injectable } from '@nestjs/common';
import { execFile } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';
import {
  BUILTIN_DOCUMENT_LAYOUTS,
  DEFAULT_GLOBAL_REPORTS,
  ENROLLMENT_COMPLETE_SECTION_CATALOG,
  ENROLLMENT_PROFILE_CATALOG,
  ErrorCode,
  FORMAT_FAMILY_CATALOG,
  GRADING_PROFILE_CATALOG,
  UNIFIED_CERTIFICATE_LAYOUTS,
  getReportCategoryLabel,
  isCertificateDocumentKind,
  normalizeCertificateLayoutCode,
  type EnrollmentProfileCode,
  type FormatFamilyCode,
  type ResolvedTenantContext,
} from '@cincod/shared-types';
import {
  resolveEffectiveCertificateGovernance,
  resolveTenantEnrollmentPolicy,
  resolveTenantTemplatePolicy,
  type CreateSuperAdminInput,
  type GlobalModuleUpdateInput,
  type GlobalReportCreateInput,
  type GlobalReportUpdateInput,
  type GoogleSmtpOauthStartInput,
  type ProvisionTenantInput,
  type SmtpConfigUpsertInput,
  type SmtpTestConnectionInput,
  type SuperAdminTemplateDesignCreateInput,
  type SuperAdminTemplateDesignUpdateInput,
  type SuperAdminTenantEnrollmentConfigUpdateInput,
  type SuperAdminTenantTemplatePolicyUpdateInput,
  type TenantEntitlementsUpdateInput,
  type TenantGradingConfigUpdateInput,
  type TenantSubscriptionUpdateInput,
  type TenantTemplatesUpdateInput,
  type UpdateSuperAdminInput,
} from '@cincod/shared-validation';
import {
  sanitizeCustomCssTemplate,
  sanitizeCustomHtmlTemplate,
} from '../documents-pdf/safe-template-engine';
import { SieePresetService } from '../grading-5d/siee-preset.service';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MailService } from '../../core/mail/mail.service';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { TenantPrismaManager } from '../../core/prisma/tenant-prisma.manager';
import { TenantCacheService } from '../../core/tenancy/tenant-cache.service';

const execFileAsync = promisify(execFile);

export interface SuperAdminActor {
  id: string;
  email: string;
  role: string;
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantPrismaManager: TenantPrismaManager,
    private readonly tenantCache: TenantCacheService,
    private readonly auditService: AuditService,
    private readonly passwordService: PasswordService,
    private readonly mailService: MailService,
    private readonly sieePresetService: SieePresetService,
  ) {}

  private assertCanOperate(actor: SuperAdminActor): void {
    if (actor.role === 'SUPPORT_AUDITOR') {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'El perfil SUPPORT_AUDITOR tiene acceso únicamente de lectura y auditoría.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private assertRoot(actor: SuperAdminActor): void {
    if (actor.role !== 'ROOT_SUPER_ADMIN') {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Esta operación está reservada exclusivamente para ROOT_SUPER_ADMIN.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private toResolvedContext(t: {
    id: string;
    slug: string;
    name: string;
    subdomain: string;
    normativePreset: string;
    currencyCode: string;
    timezone: string;
    locale: string;
    dbName: string;
    dbHost: string;
    dbPort: number;
    dbUser: string;
    dbPasswordEncrypted: string;
    dbKeyVersion: number;
  }): ResolvedTenantContext {
    return {
      id: t.id,
      slug: t.slug,
      name: t.name,
      subdomain: t.subdomain,
      normativePreset: t.normativePreset as ResolvedTenantContext['normativePreset'],
      currencyCode: t.currencyCode,
      timezone: t.timezone,
      locale: t.locale,
      dbName: t.dbName,
      dbHost: t.dbHost,
      dbPort: t.dbPort,
      dbUser: t.dbUser,
      dbPasswordEncrypted: t.dbPasswordEncrypted,
      dbKeyVersion: t.dbKeyVersion,
    };
  }

  async getOverview() {
    const now = new Date();
    const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [tenants, modulesCount, templatesCount, superAdminsCount, latestMigration] =
      await Promise.all([
        this.masterPrisma.tenant.findMany({
          where: { deletedAt: null },
          select: {
            id: true,
            slug: true,
            name: true,
            subdomain: true,
            status: true,
            subscriptionPlan: true,
            subscriptionEndsAt: true,
            maxStudents: true,
          },
        }),
        this.masterPrisma.globalModule.count(),
        this.masterPrisma.templatePackage.count({ where: { deletedAt: null, isActive: true } }),
        this.masterPrisma.superAdmin.count({ where: { deletedAt: null, isActive: true } }),
        this.masterPrisma.migrationRun.findFirst({
          orderBy: { startedAt: 'desc' },
          select: {
            id: true,
            targetVersion: true,
            status: true,
            totalTenants: true,
            successCount: true,
            failureCount: true,
            startedAt: true,
            finishedAt: true,
          },
        }),
      ]);

    const statusCounts: Record<string, number> = {
      ACTIVE: 0,
      SUSPENDED: 0,
      PROVISIONING: 0,
      ARCHIVED: 0,
    };
    const planCounts: Record<string, number> = {
      STARTER: 0,
      STANDARD: 0,
      PREMIUM: 0,
      ENTERPRISE: 0,
    };
    const expiringSoon: Array<{
      id: string;
      slug: string;
      name: string;
      subscriptionPlan: string;
      subscriptionEndsAt: Date;
      daysRemaining: number;
    }> = [];

    for (const t of tenants) {
      statusCounts[t.status] = (statusCounts[t.status] ?? 0) + 1;
      planCounts[t.subscriptionPlan] = (planCounts[t.subscriptionPlan] ?? 0) + 1;
      if (t.status === 'ACTIVE' && t.subscriptionEndsAt && t.subscriptionEndsAt <= in30Days) {
        const diffMs = t.subscriptionEndsAt.getTime() - now.getTime();
        expiringSoon.push({
          id: t.id,
          slug: t.slug,
          name: t.name,
          subscriptionPlan: t.subscriptionPlan,
          subscriptionEndsAt: t.subscriptionEndsAt,
          daysRemaining: Math.ceil(diffMs / (24 * 60 * 60 * 1000)),
        });
      }
    }

    expiringSoon.sort((a, b) => a.daysRemaining - b.daysRemaining);

    return {
      totalTenants: tenants.length,
      statusCounts,
      planCounts,
      expiringSoon,
      activePoolSize: this.tenantPrismaManager.getActivePoolSize(),
      modulesCount,
      templatesCount,
      superAdminsCount,
      latestMigration,
    };
  }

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
        locale: true,
        status: true,
        subscriptionPlan: true,
        subscriptionStartsAt: true,
        subscriptionEndsAt: true,
        maxStudents: true,
        storageQuotaMb: true,
        dbName: true,
        dbHost: true,
        dbPort: true,
        dbKeyVersion: true,
        contactName: true,
        contactEmail: true,
        contactPhone: true,
        notes: true,
        createdAt: true,
        moduleEntitlements: {
          select: {
            id: true,
            isAllowed: true,
            reason: true,
            module: {
              select: {
                id: true,
                code: true,
                name: true,
                category: true,
                isCore: true,
                minPlan: true,
                sortOrder: true,
              },
            },
          },
        },
        templateEntitlements: {
          select: {
            id: true,
            isAllowed: true,
            package: {
              select: {
                id: true,
                code: true,
                name: true,
                minPlan: true,
                isDefault: true,
              },
            },
          },
        },
      },
    });
  }

  async provisionTenant(dto: ProvisionTenantInput, actor: SuperAdminActor) {
    this.assertCanOperate(actor);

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

    const args = [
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
      `--plan=${dto.subscriptionPlan}`,
      `--max-students=${dto.maxStudents}`,
      `--storage-mb=${dto.storageQuotaMb}`,
      `--admin-email=${dto.adminEmail}`,
      `--admin-first=${dto.adminFirstName}`,
      `--admin-last=${dto.adminLastName}`,
    ];
    if (dto.allowedModuleCodes && dto.allowedModuleCodes.length > 0) {
      args.push(`--modules=${dto.allowedModuleCodes.join(',')}`);
    }

    try {
      await execFileAsync(pnpmBin, args, {
        cwd: repoRoot,
        env: process.env,
        shell: process.platform === 'win32',
        timeout: 120000,
      });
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
        subscriptionPlan: true,
        maxStudents: true,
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

  async updateTenantSubscription(
    tenantId: string,
    dto: TenantSubscriptionUpdateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.customDomain) {
      const dup = await this.masterPrisma.tenant.findFirst({
        where: { customDomain: dto.customDomain, id: { not: tenantId } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El dominio personalizado "${dto.customDomain}" ya pertenece a otro colegio.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await this.masterPrisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.subscriptionPlan !== undefined ? { subscriptionPlan: dto.subscriptionPlan } : {}),
        ...(dto.subscriptionStartsAt !== undefined
          ? { subscriptionStartsAt: dto.subscriptionStartsAt ? new Date(dto.subscriptionStartsAt) : null }
          : {}),
        ...(dto.subscriptionEndsAt !== undefined
          ? { subscriptionEndsAt: dto.subscriptionEndsAt ? new Date(dto.subscriptionEndsAt) : null }
          : {}),
        ...(dto.maxStudents !== undefined ? { maxStudents: dto.maxStudents } : {}),
        ...(dto.storageQuotaMb !== undefined ? { storageQuotaMb: dto.storageQuotaMb } : {}),
        ...(dto.customDomain !== undefined ? { customDomain: dto.customDomain || null } : {}),
        ...(dto.contactName !== undefined ? { contactName: dto.contactName || null } : {}),
        ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail || null } : {}),
        ...(dto.contactPhone !== undefined ? { contactPhone: dto.contactPhone || null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes || null } : {}),
      },
      select: {
        id: true,
        slug: true,
        name: true,
        subdomain: true,
        customDomain: true,
        subscriptionPlan: true,
        subscriptionStartsAt: true,
        subscriptionEndsAt: true,
        maxStudents: true,
        storageQuotaMb: true,
        contactName: true,
        contactEmail: true,
        contactPhone: true,
        notes: true,
      },
    });

    this.tenantCache.invalidateTenant(existing.subdomain, existing.customDomain);
    if (updated.customDomain && updated.customDomain !== existing.customDomain) {
      this.tenantCache.invalidateTenant(updated.subdomain, updated.customDomain);
    }

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_SUBSCRIPTION',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: {
        subscriptionPlan: existing.subscriptionPlan,
        maxStudents: existing.maxStudents,
        storageQuotaMb: existing.storageQuotaMb,
        subscriptionEndsAt: existing.subscriptionEndsAt,
        customDomain: existing.customDomain,
      },
      after: updated,
    });

    return updated;
  }

  async updateTenantStatus(
    tenantId: string,
    status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED',
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await this.masterPrisma.tenant.update({
      where: { id: tenantId },
      data: { status },
      select: { id: true, slug: true, subdomain: true, name: true, status: true, dbName: true },
    });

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

  async updateGlobalModule(
    code: string,
    dto: GlobalModuleUpdateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.globalModule.findUnique({ where: { code } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        `Módulo global "${code}" no encontrado.`,
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await this.masterPrisma.globalModule.update({
      where: { code },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.minPlan !== undefined ? { minPlan: dto.minPlan } : {}),
        ...(dto.defaultOn !== undefined ? { defaultOn: dto.defaultOn } : {}),
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_GLOBAL_MODULE',
      entityType: 'GLOBAL_MODULE',
      entityId: updated.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: existing,
      after: updated,
    });

    return updated;
  }

  async updateTenantEntitlements(
    tenantId: string,
    entitlements: TenantEntitlementsUpdateInput['entitlements'],
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const modules = await this.masterPrisma.globalModule.findMany();
    const byCode = new Map(modules.map((m) => [m.code, m]));

    // Proteger módulos Core (esenciales para la operación del colegio)
    for (const item of entitlements) {
      const mod = byCode.get(item.moduleCode);
      if (mod?.isCore && !item.isAllowed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El módulo esencial "${mod.name}" (${mod.code}) no puede bloquearse.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const revokedCodes: string[] = [];
    const autoEnableCodes: string[] = [];
    const allowedNoAutoEnableCodes: string[] = [];

    for (const item of entitlements) {
      const mod = byCode.get(item.moduleCode);
      if (!mod) continue;
      await this.masterPrisma.tenantModuleEntitlement.upsert({
        where: { tenantId_moduleId: { tenantId, moduleId: mod.id } },
        update: {
          isAllowed: item.isAllowed,
          ...(item.reason !== undefined ? { reason: item.reason } : {}),
        },
        create: {
          tenantId,
          moduleId: mod.id,
          isAllowed: item.isAllowed,
          reason: item.reason ?? null,
        },
      });
      if (!item.isAllowed) {
        revokedCodes.push(mod.code);
      } else if (item.enableInTenant) {
        autoEnableCodes.push(mod.code);
      } else {
        allowedNoAutoEnableCodes.push(mod.code);
      }
    }

    // Sincronización automática con la BD aislada del colegio (cfg_modulos)
    let syncedToTenantDb = false;
    try {
      const tenantPrisma = this.tenantPrismaManager.getClient(this.toResolvedContext(tenant));
      const existingTenantRows = await tenantPrisma.tenantModule.findMany({
        select: { moduleCode: true },
      });
      const existingSet = new Set(existingTenantRows.map((r) => r.moduleCode));

      if (revokedCodes.length > 0) {
        await tenantPrisma.tenantModule.updateMany({
          where: { moduleCode: { in: revokedCodes } },
          data: { isEnabled: false },
        });
        for (const code of revokedCodes) {
          if (existingSet.has(code)) continue;
          const mod = byCode.get(code);
          if (!mod) continue;
          await tenantPrisma.tenantModule.create({
            data: { moduleCode: code, name: mod.name, isEnabled: false },
          });
        }
      }
      for (const code of autoEnableCodes) {
        const mod = byCode.get(code);
        if (!mod) continue;
        await tenantPrisma.tenantModule.upsert({
          where: { moduleCode: code },
          update: { isEnabled: true },
          create: { moduleCode: code, name: mod.name, isEnabled: true },
        });
      }
      for (const code of allowedNoAutoEnableCodes) {
        if (existingSet.has(code)) continue;
        const mod = byCode.get(code);
        if (!mod) continue;
        await tenantPrisma.tenantModule.create({
          data: { moduleCode: code, name: mod.name, isEnabled: mod.defaultOn },
        });
      }
      syncedToTenantDb = true;
    } catch {
      syncedToTenantDb = false;
    }

    this.tenantCache.invalidateTenant(tenant.subdomain, tenant.customDomain);

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_ENTITLEMENTS',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: { entitlements, syncedToTenantDb },
    });

    const updated = await this.masterPrisma.tenantModuleEntitlement.findMany({
      where: { tenantId },
      include: {
        module: {
          select: { id: true, code: true, name: true, category: true, isCore: true, minPlan: true },
        },
      },
    });

    return {
      syncedToTenantDb,
      revokedCount: revokedCodes.length,
      entitlements: updated,
    };
  }

  async getTenantModulesLiveState(tenantId: string) {
    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const [globalModules, entitlements] = await Promise.all([
      this.masterPrisma.globalModule.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.masterPrisma.tenantModuleEntitlement.findMany({
        where: { tenantId },
        select: { moduleId: true, isAllowed: true, reason: true },
      }),
    ]);

    const entByModuleId = new Map(entitlements.map((e) => [e.moduleId, e]));

    let reachable = false;
    let error: string | undefined;
    const tenantModByCode = new Map<
      string,
      { moduleCode: string; name: string; isEnabled: boolean; updatedAt: Date }
    >();

    try {
      const tenantPrisma = this.tenantPrismaManager.getClient(this.toResolvedContext(tenant));
      const rows = await tenantPrisma.tenantModule.findMany({
        select: { moduleCode: true, name: true, isEnabled: true, updatedAt: true },
      });
      for (const row of rows) {
        tenantModByCode.set(row.moduleCode, row);
      }
      reachable = true;
    } catch (err) {
      reachable = false;
      error = err instanceof Error ? err.message : 'No fue posible consultar cfg_modulos del colegio.';
    }

    const summary = {
      total: globalModules.length,
      allowedByPlan: 0,
      blockedByPlan: 0,
      activeInTenant: 0,
      allowedButOffInTenant: 0,
      missingInTenantDb: 0,
      driftCount: 0,
    };

    const modules = globalModules.map((mod) => {
      const ent = entByModuleId.get(mod.id);
      const isAllowedByPlan = mod.isCore ? true : ent ? ent.isAllowed : true;
      const tenantRow = tenantModByCode.get(mod.code);
      const tenantRowExists = Boolean(tenantRow);
      const tenantIsEnabled = tenantRow ? tenantRow.isEnabled : null;
      const hasDrift = reachable && !isAllowedByPlan && tenantIsEnabled === true;

      let effectiveStatus:
        | 'ACTIVE_IN_TENANT'
        | 'ALLOWED_BUT_OFF_IN_TENANT'
        | 'BLOCKED_BY_PLAN'
        | 'MISSING_IN_TENANT_DB'
        | 'UNREACHABLE';

      if (!reachable) {
        effectiveStatus = 'UNREACHABLE';
      } else if (!isAllowedByPlan) {
        effectiveStatus = 'BLOCKED_BY_PLAN';
      } else if (!tenantRowExists) {
        effectiveStatus = 'MISSING_IN_TENANT_DB';
      } else if (tenantIsEnabled) {
        effectiveStatus = 'ACTIVE_IN_TENANT';
      } else {
        effectiveStatus = 'ALLOWED_BUT_OFF_IN_TENANT';
      }

      if (isAllowedByPlan) summary.allowedByPlan += 1;
      else summary.blockedByPlan += 1;
      if (effectiveStatus === 'ACTIVE_IN_TENANT') summary.activeInTenant += 1;
      if (effectiveStatus === 'ALLOWED_BUT_OFF_IN_TENANT') summary.allowedButOffInTenant += 1;
      if (effectiveStatus === 'MISSING_IN_TENANT_DB') summary.missingInTenantDb += 1;
      if (hasDrift) summary.driftCount += 1;

      return {
        moduleCode: mod.code,
        name: mod.name,
        category: mod.category,
        isCore: mod.isCore,
        minPlan: mod.minPlan,
        defaultOn: mod.defaultOn,
        isAllowedByPlan,
        hasEntitlementRow: Boolean(ent),
        planReason: ent?.reason ?? null,
        tenantRowExists,
        tenantIsEnabled,
        tenantUpdatedAt: tenantRow ? tenantRow.updatedAt.toISOString() : null,
        effectiveStatus,
        hasDrift,
      };
    });

    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      dbName: tenant.dbName,
      reachable,
      error,
      syncedAt: new Date().toISOString(),
      summary,
      modules,
    };
  }

  async toggleTenantModuleLiveState(
    tenantId: string,
    moduleCode: string,
    isEnabled: boolean,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const [tenant, globalMod] = await Promise.all([
      this.masterPrisma.tenant.findUnique({ where: { id: tenantId } }),
      this.masterPrisma.globalModule.findUnique({ where: { code: moduleCode } }),
    ]);

    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (!globalMod) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        `Módulo global "${moduleCode}" no encontrado.`,
        HttpStatus.NOT_FOUND,
      );
    }
    if (globalMod.isCore && !isEnabled) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El módulo esencial "${globalMod.name}" (${globalMod.code}) no puede apagarse.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const entitlement = await this.masterPrisma.tenantModuleEntitlement.findUnique({
      where: { tenantId_moduleId: { tenantId, moduleId: globalMod.id } },
      select: { isAllowed: true },
    });
    const isAllowedByPlan = globalMod.isCore ? true : entitlement ? entitlement.isAllowed : true;

    if (isEnabled && !isAllowedByPlan) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El módulo "${globalMod.name}" está bloqueado por el plan del colegio. Habilítalo primero en Módulos Permitidos.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const tenantPrisma = this.tenantPrismaManager.getClient(this.toResolvedContext(tenant));
    const before = await tenantPrisma.tenantModule.findUnique({
      where: { moduleCode: globalMod.code },
      select: { moduleCode: true, isEnabled: true },
    });

    await tenantPrisma.tenantModule.upsert({
      where: { moduleCode: globalMod.code },
      update: { isEnabled },
      create: {
        moduleCode: globalMod.code,
        name: globalMod.name,
        isEnabled,
      },
    });

    this.tenantCache.invalidateTenant(tenant.subdomain, tenant.customDomain);

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_TOGGLE_TENANT_MODULE_STATE',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: before ?? { moduleCode: globalMod.code, existed: false },
      after: { moduleCode: globalMod.code, isEnabled },
    });

    return this.getTenantModulesLiveState(tenantId);
  }

  async updateTenantTemplates(
    tenantId: string,
    templates: TenantTemplatesUpdateInput['templates'],
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const packages = await this.masterPrisma.templatePackage.findMany({
      where: { deletedAt: null },
    });
    const pkgById = new Map(packages.map((p) => [p.id, p]));

    for (const item of templates) {
      const pkg = pkgById.get(item.packageId);
      if (!pkg) continue;
      if (pkg.isDefault && !item.isAllowed) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El paquete de plantillas predeterminado "${pkg.name}" debe permanecer habilitado.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      await this.masterPrisma.tenantTemplateEntitlement.upsert({
        where: { tenantId_packageId: { tenantId, packageId: pkg.id } },
        update: { isAllowed: item.isAllowed },
        create: { tenantId, packageId: pkg.id, isAllowed: item.isAllowed },
      });
    }

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_TEMPLATES',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: templates,
    });

    return this.masterPrisma.tenantTemplateEntitlement.findMany({
      where: { tenantId },
      include: {
        package: { select: { id: true, code: true, name: true, minPlan: true, isDefault: true } },
      },
    });
  }

  async getTenantTemplatePolicy(tenantId: string) {
    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    let rawPolicy: unknown = null;
    try {
      const rows = await this.masterPrisma.$queryRaw<Array<{ template_policy_json: unknown }>>`
        SELECT template_policy_json FROM ten_colegios WHERE id = ${tenantId} LIMIT 1
      `;
      const raw = rows[0]?.template_policy_json;
      rawPolicy =
        typeof raw === 'string'
          ? (() => {
              try {
                return JSON.parse(raw);
              } catch {
                return null;
              }
            })()
          : raw;
    } catch {
      rawPolicy = null;
    }
    const policy = resolveTenantTemplatePolicy(rawPolicy);

    const customItems = await this.masterPrisma.templatePackageItem.findMany({
      where: {
        isActive: true,
        renderEngine: 'CUSTOM_MUSTACHE_SAFE',
        documentKind: { not: null },
        OR: [{ exclusiveTenantId: null }, { exclusiveTenantId: tenantId }],
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });

    const families = FORMAT_FAMILY_CATALOG.map((fam) => {
      const familyLayouts: Array<{
        code: string;
        name: string;
        description: string;
        isCustom: boolean;
        isExclusive: boolean;
      }> = [];

      if (fam.code === 'CERTIFICADOS') {
        for (const u of UNIFIED_CERTIFICATE_LAYOUTS) {
          familyLayouts.push({
            code: u.code,
            name: u.name,
            description: u.description,
            isCustom: false,
            isExclusive: false,
          });
        }
        for (const c of customItems) {
          if (c.documentKind && isCertificateDocumentKind(c.documentKind)) {
            familyLayouts.push({
              code: c.layoutCode || c.templateKey,
              name: c.name,
              description: c.description ?? '',
              isCustom: true,
              isExclusive: Boolean(c.exclusiveTenantId),
            });
          }
        }
      } else {
        for (const kind of fam.documentKinds) {
          for (const b of BUILTIN_DOCUMENT_LAYOUTS.filter((l) => l.documentKind === kind)) {
            familyLayouts.push({
              code: b.code,
              name: b.name,
              description: b.description,
              isCustom: false,
              isExclusive: false,
            });
          }
          for (const c of customItems.filter((it) => it.documentKind === kind)) {
            familyLayouts.push({
              code: c.layoutCode || c.templateKey,
              name: c.name,
              description: c.description ?? '',
              isCustom: true,
              isExclusive: Boolean(c.exclusiveTenantId),
            });
          }
        }
      }

      const allowedCodes = policy.allowedLayoutCodesByFamily[fam.code as FormatFamilyCode] ?? [];
      return {
        ...fam,
        isEditable: policy.editableFamilies.includes(fam.code as FormatFamilyCode),
        allowedLayoutCodes: allowedCodes,
        availableLayouts: familyLayouts,
      };
    });

    const certificateGovernance = resolveEffectiveCertificateGovernance(
      tenant.subscriptionPlan,
      policy,
    );

    return {
      tenantId,
      subscriptionPlan: tenant.subscriptionPlan,
      policy,
      certificateGovernance,
      families,
    };
  }

  async updateTenantTemplatePolicy(
    tenantId: string,
    dto: SuperAdminTenantTemplatePolicyUpdateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const cleanedAllowed: Record<string, string[]> = {};
    for (const [family, codes] of Object.entries(dto.allowedLayoutCodesByFamily ?? {})) {
      if (!Array.isArray(codes) || codes.length === 0) continue;
      const normalized = Array.from(
        new Set(
          codes
            .map((c) => (family === 'CERTIFICADOS' ? normalizeCertificateLayoutCode(c) : c.trim()))
            .filter(Boolean),
        ),
      );
      if (normalized.length > 0) {
        cleanedAllowed[family] = normalized;
      }
    }

    const existingCurrent = await this.getTenantTemplatePolicy(tenantId);
    const nextCertGov =
      dto.certificateGovernance !== undefined
        ? dto.certificateGovernance
        : existingCurrent.policy.certificateGovernance;

    const normalizedPolicy = resolveTenantTemplatePolicy({
      editableFamilies: Array.from(new Set(dto.editableFamilies)),
      allowedLayoutCodesByFamily: cleanedAllowed,
      ...(nextCertGov !== undefined ? { certificateGovernance: nextCertGov } : {}),
    });

    await this.masterPrisma.$executeRaw`
      UPDATE ten_colegios
      SET template_policy_json = ${JSON.stringify(normalizedPolicy)}, updated_at = NOW(3)
      WHERE id = ${tenantId}
    `;

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_TEMPLATE_POLICY',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: normalizedPolicy,
    });

    return this.getTenantTemplatePolicy(tenantId);
  }

  // ---------------------------------------------------------------------------
  // PERFIL DE INSCRIPCIÓN Y MATRÍCULA INTERNA (/admin) GOBERNADO POR SUPERADMIN
  // ---------------------------------------------------------------------------

  async getTenantEnrollmentConfig(tenantId: string) {
    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    let enrollmentProfile: EnrollmentProfileCode = 'BASIC';
    let rawPolicy: unknown = null;
    try {
      const rows = await this.masterPrisma.$queryRaw<
        Array<{ enrollment_profile: string | null; enrollment_policy_json: unknown }>
      >`
        SELECT enrollment_profile, enrollment_policy_json
        FROM ten_colegios
        WHERE id = ${tenantId}
        LIMIT 1
      `;
      const rawProfile = (rows[0]?.enrollment_profile ?? 'BASIC').trim().toUpperCase();
      enrollmentProfile = rawProfile === 'COMPLETE' ? 'COMPLETE' : 'BASIC';
      const rawJson = rows[0]?.enrollment_policy_json;
      rawPolicy =
        typeof rawJson === 'string'
          ? (() => {
              try {
                return JSON.parse(rawJson);
              } catch {
                return null;
              }
            })()
          : rawJson;
    } catch {
      enrollmentProfile = 'BASIC';
      rawPolicy = null;
    }

    const policy = resolveTenantEnrollmentPolicy(rawPolicy);
    const planIncludesComplete =
      tenant.subscriptionPlan === 'PREMIUM' || tenant.subscriptionPlan === 'ENTERPRISE';

    return {
      tenantId,
      subscriptionPlan: tenant.subscriptionPlan,
      planIncludesComplete,
      enrollmentProfile,
      policy,
      publicPortalPolicy: 'BASIC_ALWAYS_AGILE' as const,
      catalogs: {
        profiles: ENROLLMENT_PROFILE_CATALOG,
        sections: ENROLLMENT_COMPLETE_SECTION_CATALOG,
      },
    };
  }

  async updateTenantEnrollmentConfig(
    tenantId: string,
    dto: SuperAdminTenantEnrollmentConfigUpdateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const normalizedPolicy = resolveTenantEnrollmentPolicy({
      enabledSections: Array.from(new Set(dto.enabledSections ?? [])),
      applyToPublicPortal: false,
      notes: dto.notes?.trim() || null,
    });

    await this.masterPrisma.$executeRaw`
      UPDATE ten_colegios
      SET
        enrollment_profile = ${dto.enrollmentProfile},
        enrollment_policy_json = ${JSON.stringify(normalizedPolicy)},
        updated_at = NOW(3)
      WHERE id = ${tenantId}
    `;

    this.tenantCache.invalidateTenant(tenant.subdomain, tenant.customDomain);

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_ENROLLMENT_CONFIG',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: {
        enrollmentProfile: dto.enrollmentProfile,
        policy: normalizedPolicy,
      },
    });

    return this.getTenantEnrollmentConfig(tenantId);
  }

  async getTenantTechnicalHealth(tenantId: string) {
    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const start = Date.now();
    try {
      const tenantPrisma = this.tenantPrismaManager.getClient(this.toResolvedContext(tenant));
      const [usersCount, campusesCount, enabledModulesCount, storedFilesCount] = await Promise.all([
        tenantPrisma.user.count({ where: { deletedAt: null } }),
        tenantPrisma.campus.count({ where: { deletedAt: null, isActive: true } }),
        tenantPrisma.tenantModule.count({ where: { isEnabled: true } }),
        tenantPrisma.storedFile.count({ where: { deletedAt: null } }),
      ]);
      const latencyMs = Date.now() - start;

      return {
        reachable: true,
        latencyMs,
        dbName: tenant.dbName,
        dbHost: tenant.dbHost,
        dbPort: tenant.dbPort,
        dbKeyVersion: tenant.dbKeyVersion,
        status: tenant.status,
        metrics: {
          usersCount,
          campusesCount,
          enabledModulesCount,
          storedFilesCount,
        },
      };
    } catch (err) {
      return {
        reachable: false,
        latencyMs: Date.now() - start,
        dbName: tenant.dbName,
        dbHost: tenant.dbHost,
        dbPort: tenant.dbPort,
        dbKeyVersion: tenant.dbKeyVersion,
        status: tenant.status,
        error: err instanceof Error ? err.message : 'Error conectando a la BD del colegio.',
        metrics: null,
      };
    }
  }

  async refreshTenantCache(tenantId: string, actor: SuperAdminActor) {
    this.assertCanOperate(actor);

    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    this.tenantCache.invalidateTenant(tenant.subdomain, tenant.customDomain);
    await this.tenantPrismaManager.evictTenant(tenant.slug, tenant.dbName);

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_REFRESH_TENANT_CACHE',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: { slug: tenant.slug, dbName: tenant.dbName },
    });

    return {
      tenantId,
      slug: tenant.slug,
      refreshed: true,
      activePoolSize: this.tenantPrismaManager.getActivePoolSize(),
    };
  }

  private async ensureDefaultGlobalReports(): Promise<void> {
    const count = await this.masterPrisma.globalReport.count();
    if (count > 0) return;

    const existingModules = await this.masterPrisma.globalModule.findMany({
      select: { code: true },
    });
    const modCodeSet = new Set(existingModules.map((m) => m.code));

    for (const rep of DEFAULT_GLOBAL_REPORTS) {
      await this.masterPrisma.globalReport.upsert({
        where: { code: rep.code },
        update: {},
        create: {
          code: rep.code,
          name: rep.name,
          category: rep.category,
          moduleCode: rep.moduleCode && modCodeSet.has(rep.moduleCode) ? rep.moduleCode : null,
          systemDescription: rep.systemDescription,
          documentKind: rep.documentKind,
          targetTab: rep.targetTab,
          isImplemented: rep.isImplemented,
          isActive: true,
          defaultVisible: rep.defaultVisible,
          sortOrder: rep.sortOrder,
        },
      });
    }
  }

  async listGlobalReports() {
    await this.ensureDefaultGlobalReports();
    const rows = await this.masterPrisma.globalReport.findMany({
      include: {
        module: {
          select: { code: true, name: true, category: true, isCore: true, minPlan: true },
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map((r) => ({
      ...r,
      categoryLabel: getReportCategoryLabel(r.category),
    }));
  }

  async createGlobalReport(dto: GlobalReportCreateInput, actor: SuperAdminActor) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.globalReport.findUnique({
      where: { code: dto.code },
    });
    if (existing) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un informe global con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Este código de informe ya está registrado.' }],
      );
    }

    let resolvedModuleCode: string | null = dto.moduleCode?.trim() || null;
    if (resolvedModuleCode) {
      const mod = await this.masterPrisma.globalModule.findUnique({
        where: { code: resolvedModuleCode },
      });
      if (!mod) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El módulo "${resolvedModuleCode}" no existe en el catálogo global.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'moduleCode', message: 'Selecciona un módulo global válido.' }],
        );
      }
      resolvedModuleCode = mod.code;
    }

    let sortOrder = dto.sortOrder;
    if (sortOrder === 0) {
      const last = await this.masterPrisma.globalReport.findFirst({
        orderBy: { sortOrder: 'desc' },
        select: { sortOrder: true },
      });
      sortOrder = (last?.sortOrder ?? 0) + 1;
    }

    const created = await this.masterPrisma.globalReport.create({
      data: {
        code: dto.code,
        name: dto.name,
        category: dto.category,
        moduleCode: resolvedModuleCode,
        systemDescription: dto.systemDescription,
        documentKind: null,
        targetTab: null,
        isImplemented: false,
        isActive: dto.isActive,
        defaultVisible: dto.defaultVisible,
        sortOrder,
      },
      include: {
        module: {
          select: { code: true, name: true, category: true, isCore: true, minPlan: true },
        },
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_CREATE_GLOBAL_REPORT',
      entityType: 'GLOBAL_REPORT',
      entityId: created.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: created,
    });

    return {
      ...created,
      categoryLabel: getReportCategoryLabel(created.category),
    };
  }

  async updateGlobalReport(code: string, dto: GlobalReportUpdateInput, actor: SuperAdminActor) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.globalReport.findUnique({ where: { code } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        `Informe global "${code}" no encontrado.`,
        HttpStatus.NOT_FOUND,
      );
    }

    let nextModuleCode: string | null | undefined = undefined;
    if (dto.moduleCode !== undefined) {
      const cleaned = dto.moduleCode?.trim() || null;
      if (cleaned) {
        const mod = await this.masterPrisma.globalModule.findUnique({ where: { code: cleaned } });
        if (!mod) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El módulo "${cleaned}" no existe en el catálogo global.`,
            HttpStatus.BAD_REQUEST,
            [{ field: 'moduleCode', message: 'Selecciona un módulo global válido.' }],
          );
        }
        nextModuleCode = mod.code;
      } else {
        nextModuleCode = null;
      }
    }

    const updated = await this.masterPrisma.globalReport.update({
      where: { code },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(nextModuleCode !== undefined ? { moduleCode: nextModuleCode } : {}),
        ...(dto.systemDescription !== undefined ? { systemDescription: dto.systemDescription } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.defaultVisible !== undefined ? { defaultVisible: dto.defaultVisible } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      include: {
        module: {
          select: { code: true, name: true, category: true, isCore: true, minPlan: true },
        },
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_GLOBAL_REPORT',
      entityType: 'GLOBAL_REPORT',
      entityId: updated.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: existing,
      after: updated,
    });

    return {
      ...updated,
      categoryLabel: getReportCategoryLabel(updated.category),
    };
  }

  async listTemplatePackages() {
    return this.masterPrisma.templatePackage.findMany({
      where: { deletedAt: null },
      include: {
        items: {
          select: {
            id: true,
            category: true,
            templateKey: true,
            name: true,
            description: true,
            documentKind: true,
            layoutCode: true,
            renderEngine: true,
            exclusiveTenantId: true,
            pageFormat: true,
            orientation: true,
            isActive: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listTemplateDesignsCatalog() {
    const [packages, designs, tenants] = await Promise.all([
      this.masterPrisma.templatePackage.findMany({
        where: { deletedAt: null },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, code: true, name: true, minPlan: true, isDefault: true, isActive: true },
      }),
      this.masterPrisma.templatePackageItem.findMany({
        include: {
          package: { select: { id: true, code: true, name: true, minPlan: true } },
          exclusiveTenant: { select: { id: true, slug: true, name: true } },
        },
        orderBy: [{ renderEngine: 'desc' }, { sortOrder: 'asc' }, { updatedAt: 'desc' }],
      }),
      this.masterPrisma.tenant.findMany({
        where: { deletedAt: null },
        orderBy: { name: 'asc' },
        select: { id: true, slug: true, name: true, status: true },
      }),
    ]);

    return { packages, designs, tenants };
  }

  async createTemplateDesign(
    dto: SuperAdminTemplateDesignCreateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const pkg = await this.masterPrisma.templatePackage.findFirst({
      where: { id: dto.packageId, deletedAt: null },
      select: { id: true, code: true },
    });
    if (!pkg) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Paquete de plantillas no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.exclusiveTenantId) {
      const tenant = await this.masterPrisma.tenant.findFirst({
        where: { id: dto.exclusiveTenantId, deletedAt: null },
        select: { id: true },
      });
      if (!tenant) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El colegio exclusivo seleccionado no existe.',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const dup = await this.masterPrisma.templatePackageItem.findUnique({
      where: {
        packageId_category_templateKey: {
          packageId: dto.packageId,
          category: dto.category,
          templateKey: dto.templateKey,
        },
      },
      select: { id: true },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una plantilla con la clave "${dto.templateKey}" en ese paquete y categoría.`,
        HttpStatus.CONFLICT,
      );
    }

    const sanitizedHtml =
      dto.renderEngine === 'CUSTOM_MUSTACHE_SAFE'
        ? sanitizeCustomHtmlTemplate(dto.htmlTemplate)
        : dto.htmlTemplate;
    const sanitizedCss = sanitizeCustomCssTemplate(dto.cssTemplate ?? '');

    const created = await this.masterPrisma.templatePackageItem.create({
      data: {
        packageId: dto.packageId,
        category: dto.category,
        templateKey: dto.templateKey,
        name: dto.name,
        description: dto.description ?? null,
        slotType: 'BODY_LAYOUT',
        documentKind: dto.documentKind,
        layoutCode: dto.layoutCode,
        renderEngine: dto.renderEngine,
        exclusiveTenantId: dto.exclusiveTenantId ?? null,
        htmlTemplate: sanitizedHtml,
        cssTemplate: sanitizedCss,
        pageFormat: dto.pageFormat,
        orientation: dto.orientation,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 50,
      },
      include: {
        package: { select: { id: true, code: true, name: true } },
        exclusiveTenant: { select: { id: true, slug: true, name: true } },
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_CREATE_TEMPLATE_DESIGN',
      entityType: 'TEMPLATE_PACKAGE_ITEM',
      entityId: created.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: {
        templateKey: created.templateKey,
        documentKind: created.documentKind,
        layoutCode: created.layoutCode,
        renderEngine: created.renderEngine,
        exclusiveTenantId: created.exclusiveTenantId,
      },
    });

    return created;
  }

  async updateTemplateDesign(
    id: string,
    dto: SuperAdminTemplateDesignUpdateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.templatePackageItem.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Diseño de plantilla no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.exclusiveTenantId) {
      const tenant = await this.masterPrisma.tenant.findFirst({
        where: { id: dto.exclusiveTenantId, deletedAt: null },
        select: { id: true },
      });
      if (!tenant) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El colegio exclusivo seleccionado no existe.',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const nextEngine = dto.renderEngine ?? existing.renderEngine;
    const sanitizedHtml =
      dto.htmlTemplate !== undefined
        ? nextEngine === 'CUSTOM_MUSTACHE_SAFE'
          ? sanitizeCustomHtmlTemplate(dto.htmlTemplate)
          : dto.htmlTemplate
        : undefined;
    const sanitizedCss =
      dto.cssTemplate !== undefined ? sanitizeCustomCssTemplate(dto.cssTemplate) : undefined;

    const updated = await this.masterPrisma.templatePackageItem.update({
      where: { id },
      data: {
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.documentKind !== undefined ? { documentKind: dto.documentKind } : {}),
        ...(dto.layoutCode !== undefined ? { layoutCode: dto.layoutCode } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.renderEngine !== undefined ? { renderEngine: dto.renderEngine } : {}),
        ...(dto.exclusiveTenantId !== undefined ? { exclusiveTenantId: dto.exclusiveTenantId } : {}),
        ...(sanitizedHtml !== undefined ? { htmlTemplate: sanitizedHtml } : {}),
        ...(sanitizedCss !== undefined ? { cssTemplate: sanitizedCss } : {}),
        ...(dto.pageFormat !== undefined ? { pageFormat: dto.pageFormat } : {}),
        ...(dto.orientation !== undefined ? { orientation: dto.orientation } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      include: {
        package: { select: { id: true, code: true, name: true } },
        exclusiveTenant: { select: { id: true, slug: true, name: true } },
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATE_TEMPLATE_DESIGN',
      entityType: 'TEMPLATE_PACKAGE_ITEM',
      entityId: updated.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: {
        name: existing.name,
        documentKind: existing.documentKind,
        exclusiveTenantId: existing.exclusiveTenantId,
        isActive: existing.isActive,
      },
      after: {
        name: updated.name,
        documentKind: updated.documentKind,
        exclusiveTenantId: updated.exclusiveTenantId,
        isActive: updated.isActive,
      },
    });

    return updated;
  }

  async deleteTemplateDesign(id: string, actor: SuperAdminActor) {
    this.assertCanOperate(actor);

    const existing = await this.masterPrisma.templatePackageItem.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Diseño de plantilla no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (existing.renderEngine === 'BUILTIN_TS' && !existing.exclusiveTenantId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No se pueden eliminar plantillas base del sistema; puedes desactivarlas o crear variantes personalizadas.',
        HttpStatus.BAD_REQUEST,
      );
    }

    await this.masterPrisma.templatePackageItem.delete({ where: { id } });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_DELETE_TEMPLATE_DESIGN',
      entityType: 'TEMPLATE_PACKAGE_ITEM',
      entityId: id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: {
        templateKey: existing.templateKey,
        name: existing.name,
        exclusiveTenantId: existing.exclusiveTenantId,
      },
    });

    return { deleted: true, id };
  }

  async listMigrations() {
    return this.masterPrisma.migrationRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 30,
      include: {
        triggeredBy: { select: { email: true, fullName: true } },
        tenantResults: {
          include: { tenant: { select: { slug: true, name: true, dbName: true } } },
        },
      },
    });
  }

  async runMigrationsAll(actor: SuperAdminActor) {
    this.assertCanOperate(actor);

    const repoRoot = path.resolve(process.cwd(), '../..');
    const pnpmBin = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

    try {
      const { stdout } = await execFileAsync(pnpmBin, ['run', 'tenant:migrate:all'], {
        cwd: repoRoot,
        env: process.env,
        shell: process.platform === 'win32',
        timeout: 180000,
      });

      const latest = await this.masterPrisma.migrationRun.findFirst({
        orderBy: { startedAt: 'desc' },
      });
      if (latest && !latest.triggeredById) {
        await this.masterPrisma.migrationRun.update({
          where: { id: latest.id },
          data: { triggeredById: actor.id },
        });
      }

      await this.auditService.logMaster({
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'SUPERADMIN_RUN_MIGRATIONS_ALL',
        entityType: 'MIGRATION_RUN',
        entityId: latest?.id,
        ipAddress: actor.ipAddress,
        requestId: actor.requestId,
        after: { migrationRunId: latest?.id, status: latest?.status },
      });

      return {
        latestRun: latest,
        output: stdout.trim(),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DomainException(
        ErrorCode.INTERNAL_SERVER_ERROR,
        `Error ejecutando migraciones en bucle: ${msg}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async listMasterAudit() {
    return this.masterPrisma.masterAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        actor: { select: { email: true, fullName: true, role: true } },
      },
    });
  }

  async listSuperAdmins() {
    return this.masterPrisma.superAdmin.findMany({
      where: { deletedAt: null },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  }

  async createSuperAdmin(dto: CreateSuperAdminInput, actor: SuperAdminActor) {
    this.assertRoot(actor);

    const existing = await this.masterPrisma.superAdmin.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un SuperAdmin registrado con el correo "${dto.email}".`,
        HttpStatus.CONFLICT,
      );
    }

    const passwordHash = dto.password ? this.passwordService.hashPassword(dto.password) : null;
    const created = await this.masterPrisma.superAdmin.create({
      data: {
        email: dto.email,
        fullName: dto.fullName,
        role: dto.role,
        passwordHash,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_CREATED',
      entityType: 'SUPER_ADMIN',
      entityId: created.id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: created,
    });

    return created;
  }

  async updateSuperAdmin(id: string, dto: UpdateSuperAdminInput, actor: SuperAdminActor) {
    this.assertRoot(actor);

    const existing = await this.masterPrisma.superAdmin.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'SuperAdmin no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (id === actor.id && (dto.isActive === false || (dto.role && dto.role !== 'ROOT_SUPER_ADMIN'))) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No puedes desactivar ni degradar tu propia cuenta ROOT_SUPER_ADMIN.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await this.masterPrisma.superAdmin.update({
      where: { id },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
        ...(dto.role !== undefined ? { role: dto.role } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.password ? { passwordHash: this.passwordService.hashPassword(dto.password) } : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'SUPERADMIN_UPDATED',
      entityType: 'SUPER_ADMIN',
      entityId: id,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: { fullName: existing.fullName, role: existing.role, isActive: existing.isActive },
      after: updated,
    });

    return updated;
  }

  // ===========================================================================
  // FASE 5A — PERFIL DE EVALUACIÓN MULTI-MODELO Y CAPACIDADES POR COLEGIO
  // ===========================================================================

  async getTenantGradingConfig(tenantId: string) {
    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    let reachable = false;
    let error: string | undefined;
    let hasSieeConfig = false;
    let closedPeriodsCount = 0;
    let periodsCount = 0;
    let activeScale: {
      id: string;
      name: string;
      minScore: number;
      maxScore: number;
      passingScore: number;
      levelsCount: number;
      periodRecoveryRule: string;
      enableBehaviorGrading: boolean;
    } | null = null;

    try {
      const tenantPrisma = this.tenantPrismaManager.getClient(this.toResolvedContext(tenant));
      const [scale, closedCount, totalPeriods] = await Promise.all([
        tenantPrisma.gradingScaleConfig.findFirst({
          where: { isActive: true },
          include: { _count: { select: { performanceLevels: true } } },
          orderBy: { createdAt: 'asc' },
        }),
        tenantPrisma.academicPeriod.count({ where: { status: 'CLOSED' } }),
        tenantPrisma.academicPeriod.count(),
      ]);
      reachable = true;
      closedPeriodsCount = closedCount;
      periodsCount = totalPeriods;
      if (scale) {
        hasSieeConfig = true;
        activeScale = {
          id: scale.id,
          name: scale.name,
          minScore: Number(scale.minScore),
          maxScore: Number(scale.maxScore),
          passingScore: Number(scale.passingScore),
          levelsCount: scale._count.performanceLevels,
          periodRecoveryRule: scale.periodRecoveryRule,
          enableBehaviorGrading: scale.enableBehaviorGrading,
        };
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'No fue posible consultar la BD del colegio.';
    }

    return {
      tenantId: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      dbName: tenant.dbName,
      gradingProfile: tenant.gradingProfile,
      capabilities: {
        allowAttendance: tenant.allowAttendance,
        allowBehaviorModule: tenant.allowBehaviorModule,
        allowPiarAdjustments: tenant.allowPiarAdjustments,
        allowQualitativeLevels: tenant.allowQualitativeLevels,
        allowLessonPlans: tenant.allowLessonPlans,
        allowOnlineAssessments: tenant.allowOnlineAssessments,
      },
      catalog: GRADING_PROFILE_CATALOG,
      tenantInspection: {
        reachable,
        error,
        hasSieeConfig,
        closedPeriodsCount,
        periodsCount,
        activeScale,
      },
    };
  }

  async updateTenantGradingConfig(
    tenantId: string,
    dto: TenantGradingConfigUpdateInput,
    actor: SuperAdminActor,
  ) {
    this.assertCanOperate(actor);

    const tenant = await this.masterPrisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant || tenant.deletedAt) {
      throw new DomainException(ErrorCode.TENANT_NOT_FOUND, 'Colegio no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextProfile = dto.gradingProfile ?? tenant.gradingProfile;
    const isChangingProfile = nextProfile !== tenant.gradingProfile;
    const nextCapabilities = {
      allowAttendance: dto.allowAttendance ?? tenant.allowAttendance,
      allowBehaviorModule: dto.allowBehaviorModule ?? tenant.allowBehaviorModule,
      allowPiarAdjustments: dto.allowPiarAdjustments ?? tenant.allowPiarAdjustments,
      allowQualitativeLevels: dto.allowQualitativeLevels ?? tenant.allowQualitativeLevels,
      allowLessonPlans: dto.allowLessonPlans ?? tenant.allowLessonPlans,
      allowOnlineAssessments: dto.allowOnlineAssessments ?? tenant.allowOnlineAssessments,
    };

    let closedPeriodsCount = 0;
    let hasSieeConfig = false;
    let tenantPrisma: ReturnType<TenantPrismaManager['getClient']> | null = null;

    try {
      tenantPrisma = this.tenantPrismaManager.getClient(this.toResolvedContext(tenant));
      const [closedCount, scaleCount] = await Promise.all([
        tenantPrisma.academicPeriod.count({ where: { status: 'CLOSED' } }),
        tenantPrisma.gradingScaleConfig.count(),
      ]);
      closedPeriodsCount = closedCount;
      hasSieeConfig = scaleCount > 0;
    } catch {
      tenantPrisma = null;
    }

    if (isChangingProfile && closedPeriodsCount > 0 && !dto.confirmProfileChangeWithClosedPeriods) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El colegio "${tenant.name}" ya tiene ${closedPeriodsCount} periodo(s) cerrado(s). Confirma explícitamente el cambio de perfil (${tenant.gradingProfile} → ${nextProfile}) para continuar y auditar la operación.`,
        HttpStatus.CONFLICT,
      );
    }

    await this.masterPrisma.tenant.update({
      where: { id: tenantId },
      data: {
        gradingProfile: nextProfile,
        allowAttendance: nextCapabilities.allowAttendance,
        allowBehaviorModule: nextCapabilities.allowBehaviorModule,
        allowPiarAdjustments: nextCapabilities.allowPiarAdjustments,
        allowQualitativeLevels: nextCapabilities.allowQualitativeLevels,
        allowLessonPlans: nextCapabilities.allowLessonPlans,
        allowOnlineAssessments: nextCapabilities.allowOnlineAssessments,
      },
    });

    this.tenantCache.invalidateTenant(tenant.subdomain, tenant.customDomain);

    let presetSeedResult = null;
    if (tenantPrisma) {
      if (dto.initializePreset || !hasSieeConfig) {
        presetSeedResult = await this.sieePresetService.seedColombiaMen(tenantPrisma, {
          gradingProfile: nextProfile,
          resetExistingScale: Boolean(dto.initializePreset),
        });
      }
      if (!nextCapabilities.allowBehaviorModule) {
        await tenantPrisma.gradingScaleConfig.updateMany({
          where: { isActive: true },
          data: { enableBehaviorGrading: false },
        });
      }
    }

    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: isChangingProfile
        ? 'TENANT_GRADING_PROFILE_CHANGED'
        : 'TENANT_GRADING_CONFIG_UPDATED',
      entityType: 'TENANT',
      entityId: tenantId,
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: {
        gradingProfile: tenant.gradingProfile,
        allowAttendance: tenant.allowAttendance,
        allowBehaviorModule: tenant.allowBehaviorModule,
        allowPiarAdjustments: tenant.allowPiarAdjustments,
        allowQualitativeLevels: tenant.allowQualitativeLevels,
        allowLessonPlans: tenant.allowLessonPlans,
        allowOnlineAssessments: tenant.allowOnlineAssessments,
      },
      after: {
        gradingProfile: nextProfile,
        ...nextCapabilities,
        closedPeriodsCount,
        confirmedWithClosedPeriods: Boolean(dto.confirmProfileChangeWithClosedPeriods),
        reason: dto.reason ?? null,
        presetSeedResult,
      },
    });

    const refreshed = await this.getTenantGradingConfig(tenantId);
    return {
      ...refreshed,
      presetSeedResult,
      warning:
        isChangingProfile && closedPeriodsCount > 0
          ? `Cambio de perfil aplicado y auditado existiendo ${closedPeriodsCount} periodo(s) cerrado(s).`
          : null,
    };
  }

  // ---------------------------------------------------------------------------
  // CONFIGURACIÓN SMTP GLOBAL DE PLATAFORMA (adm_smtp_config)
  // ---------------------------------------------------------------------------

  getPlatformSmtp(requestOrigin?: string) {
    return this.mailService.getPlatformSmtpSummary(requestOrigin);
  }

  async updatePlatformSmtp(
    dto: SmtpConfigUpsertInput,
    actor: SuperAdminActor,
    requestOrigin?: string,
  ) {
    this.assertCanOperate(actor);
    const result = await this.mailService.savePlatformSmtpConfig(dto, actor.id, requestOrigin);
    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'PLATFORM_SMTP_CONFIG_UPDATED',
      entityType: 'PLATFORM_SMTP_CONFIG',
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      before: result.auditBefore,
      after: result.auditAfter,
    });
    return result.summary;
  }

  async startPlatformGoogleOAuth(
    dto: GoogleSmtpOauthStartInput,
    actor: SuperAdminActor,
    requestOrigin?: string,
  ) {
    this.assertCanOperate(actor);
    return this.mailService.startGoogleOAuthFlow({
      scope: 'PLATFORM',
      actorId: actor.id,
      actorEmail: actor.email,
      dto,
      requestOrigin,
    });
  }

  async disconnectPlatformGoogleOAuth(actor: SuperAdminActor, requestOrigin?: string) {
    this.assertCanOperate(actor);
    const summary = await this.mailService.disconnectPlatformGoogleOAuth(actor.id, requestOrigin);
    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'PLATFORM_SMTP_GOOGLE_OAUTH_DISCONNECTED',
      entityType: 'PLATFORM_SMTP_CONFIG',
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
    });
    return summary;
  }

  async testPlatformSmtp(dto: SmtpTestConnectionInput, actor: SuperAdminActor) {
    this.assertCanOperate(actor);
    const result = await this.mailService.testPlatformSmtpConfig(dto);
    await this.auditService.logMaster({
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'PLATFORM_SMTP_CONFIG_TESTED',
      entityType: 'PLATFORM_SMTP_CONFIG',
      ipAddress: actor.ipAddress,
      requestId: actor.requestId,
      after: {
        ok: result.ok,
        source: result.source,
        host: result.host,
        port: result.port,
        sentTo: result.sentTo,
        latencyMs: result.latencyMs,
      },
    });
    return result;
  }
}
