import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { createHash, randomBytes } from 'crypto';
import {
  ErrorCode,
  getEnrollmentCertificateLabel,
  type DocumentKindCode,
} from '@cincod/shared-types';
import {
  compareLearningPerformances,
  compareSimatGroups,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveTemplateOverrides,
  type GenerateDocumentInput,
  type RevokeDocumentInput,
  type TemplateOverridesConfig,
  type TemplateSelectionUpdateInput,
} from '@cincod/shared-validation';
import type { EnvConfig } from '../../config/env.config';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import {
  computeAnnualSubjectScore,
  resolvePerformanceLevel,
  roundScore,
  toNum,
  type PerformanceLevelMath,
  type ScaleMathConfig,
} from '../grading-5d/grading-5d.math';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { getExcludedEnrollmentIdsForPeriod } from '../enrollments/enrollment-period-scope.helper';
import {
  buildModularAnnualReportCardHtml,
  buildModularAttendanceRosterHtml,
  buildModularCertificateHtml,
  buildModularEnrollmentSheetHtml,
  buildModularGradesRosterHtml,
  buildModularPageFooterText,
  buildModularPeriodReportCardHtml,
  buildModularStudentListHtml,
  type ModularDocumentSpec,
  type ModularPeriodHistoryMap,
} from './document-composition.engine';
import {
  DOCUMENT_KIND_LABELS,
  type AnnualReportCardStudentData,
  type DocumentBrandingContext,
  type PeriodReportCardStudentData,
  type ScaleLevelDisplay,
} from './document-templates.builder';
import { PdfRendererService } from './pdf-renderer.service';
import { TemplateStudioService } from './template-studio.service';

export interface DocumentRequestMeta {
  ipAddress?: string;
  requestId?: string;
  forwardedHost?: string;
  forwardedProto?: string;
}

const TEACHER_ALLOWED_KINDS = new Set<DocumentKindCode>([
  'PLANILLA_NOTAS',
  'PLANILLA_ASISTENCIA',
  'LISTA_ESTUDIANTES',
]);

function maskDocumentNumber(docNum: string | null | undefined): string {
  if (!docNum) return '—';
  const clean = docNum.trim();
  if (clean.length <= 4) return clean;
  return `${'*'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

function buildNaturalStudentName(s: {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  secondLastName?: string | null;
}): string {
  return [s.firstName, s.middleName, s.lastName, s.secondLastName].filter(Boolean).join(' ');
}

function buildAlphabeticalStudentName(s: {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  secondLastName?: string | null;
}): string {
  return [s.lastName, s.secondLastName, s.firstName, s.middleName].filter(Boolean).join(' ');
}

function sanitizeFilenameSlug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

@Injectable()
export class DocumentsPdfService {
  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly abacService: AbacService,
    private readonly pdfRenderer: PdfRendererService,
    private readonly templateStudio: TemplateStudioService,
  ) {}

  private isGlobalIssuer(actor: TenantAccessJwtPayload): boolean {
    return (
      actor.roles.includes('SCHOOL_ADMIN') ||
      actor.roles.includes('ACADEMIC_COORDINATOR') ||
      actor.roles.includes('SECRETARY') ||
      actor.roles.includes('RECTOR')
    );
  }

  private buildPublicVerifyUrl(verificationCode: string, meta: DocumentRequestMeta): string {
    const explicitBase = this.configService.get('PUBLIC_APP_BASE_URL', { infer: true })?.trim();
    if (explicitBase) {
      return `${explicitBase.replace(/\/+$/, '')}/verificar/${verificationCode}`;
    }

    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const isDev = this.configService.get('APP_ENV', { infer: true }) === 'development';
    const baseDomain = this.configService.get('PLATFORM_BASE_DOMAIN', { infer: true });

    const proto =
      meta.forwardedProto?.split(',')[0].trim() || (isDev ? 'http' : 'https');
    let host = meta.forwardedHost?.split(',')[0].trim() || '';

    // Evitar apuntar al puerto interno del backend si llegó directo al 4100 en dev
    if (!host || host === '127.0.0.1:4100' || host === 'localhost:4100') {
      const frontendPort = this.configService.get('FRONTEND_PORT', { infer: true });
      host = isDev
        ? `${tenant.subdomain}.localhost:${frontendPort}`
        : `${tenant.subdomain}.${baseDomain}`;
    } else if (isDev && host.endsWith(':4100')) {
      const frontendPort = this.configService.get('FRONTEND_PORT', { infer: true });
      host = host.replace(/:4100$/, `:${frontendPort}`);
    }

    return `${proto}://${host}/verificar/${verificationCode}`;
  }

  private async generateUniqueVerificationCode(yearCode: number): Promise<string> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const token = randomBytes(5).toString('hex').toUpperCase();
      const code = `CD-${yearCode}-${token}`;
      const exists = await prisma.issuedDocument.findUnique({
        where: { verificationCode: code },
        select: { id: true },
      });
      if (!exists) return code;
    }
    return `CD-${yearCode}-${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  // ===========================================================================
  // 1. PAQUETES DE PLANTILLAS (ten_plantillas_habilitadas -> cfg_plantillas)
  // ===========================================================================

  private async loadTenantTemplateCatalog() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const [masterPackages, entitlements, currentSelection] = await Promise.all([
      this.masterPrisma.templatePackage.findMany({
        where: { isActive: true, deletedAt: null },
        include: { items: true },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      }),
      this.masterPrisma.tenantTemplateEntitlement.findMany({
        where: { tenantId: tenant.id },
      }),
      prisma.tenantTemplateSelection.findFirst({
        where: { isActive: true },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const entByPkgId = new Map(entitlements.map((e) => [e.packageId, e]));

    const packages = masterPackages.map((pkg) => {
      const ent = entByPkgId.get(pkg.id);
      const isAllowed = pkg.isDefault ? true : Boolean(ent?.isAllowed);
      return {
        id: pkg.id,
        code: pkg.code,
        name: pkg.name,
        description: pkg.description,
        minPlan: pkg.minPlan,
        version: pkg.version,
        isDefault: pkg.isDefault,
        isAllowed,
        items: pkg.items.map((it) => ({
          id: it.id,
          category: it.category,
          templateKey: it.templateKey,
          name: it.name,
          pageFormat: it.pageFormat,
          orientation: it.orientation,
          cssTemplate: it.cssTemplate,
        })),
      };
    });

    const allowedPackages = packages.filter((p) => p.isAllowed);
    const defaultPkg = allowedPackages.find((p) => p.isDefault) ?? allowedPackages[0] ?? packages[0] ?? null;

    let activeSelection = currentSelection;
    const selectedPkg = activeSelection
      ? allowedPackages.find(
          (p) =>
            p.id === activeSelection!.masterPackageId ||
            p.code === activeSelection!.masterPackageCode,
        ) ?? null
      : null;

    // Auto-sanear si no hay selección o si el SuperAdmin revocó el paquete previamente seleccionado
    if ((!activeSelection || !selectedPkg) && defaultPkg) {
      const rcItem = defaultPkg.items.find((i) => i.category === 'REPORT_CARD');
      const certItem = defaultPkg.items.find((i) => i.category === 'CERTIFICATE');
      const rosItem = defaultPkg.items.find((i) => i.category === 'ROSTER_SHEET');

      if (activeSelection) {
        activeSelection = await prisma.tenantTemplateSelection.update({
          where: { id: activeSelection.id },
          data: {
            masterPackageId: defaultPkg.id,
            masterPackageCode: defaultPkg.code,
            reportCardTemplateKey: rcItem?.templateKey ?? `${defaultPkg.code}_report_card`,
            certificateTemplateKey: certItem?.templateKey ?? `${defaultPkg.code}_certificate`,
            rosterTemplateKey: rosItem?.templateKey ?? `${defaultPkg.code}_roster`,
            isActive: true,
          },
        });
      } else {
        activeSelection = await prisma.tenantTemplateSelection.create({
          data: {
            masterPackageId: defaultPkg.id,
            masterPackageCode: defaultPkg.code,
            reportCardTemplateKey: rcItem?.templateKey ?? `${defaultPkg.code}_report_card`,
            certificateTemplateKey: certItem?.templateKey ?? `${defaultPkg.code}_certificate`,
            rosterTemplateKey: rosItem?.templateKey ?? `${defaultPkg.code}_roster`,
            isActive: true,
          },
        });
      }
    }

    const effectivePkg =
      (activeSelection
        ? allowedPackages.find(
            (p) =>
              p.id === activeSelection!.masterPackageId ||
              p.code === activeSelection!.masterPackageCode,
          )
        : null) ?? defaultPkg;

    return {
      packages,
      allowedPackages,
      activeSelection,
      effectivePkg,
      overrides: resolveTemplateOverrides(activeSelection?.overridesJson),
    };
  }

  private async getBrandingReadiness() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      include: {
        rectorUser: { select: { firstName: true, lastName: true } },
        secretaryUser: { select: { firstName: true, lastName: true } },
      },
    });
    if (!cfg) {
      return {
        hasLogo: false,
        hasRectorSignature: false,
        hasSecretarySignature: false,
        rectorName: null,
        secretaryName: null,
        brandPrimaryHex: '#1E3A8A',
        brandSecondaryHex: '#0F766E',
        brandAccentHex: '#D97706',
        brandHeaderBgHex: '#0F172A',
      };
    }

    return {
      hasLogo: Boolean(cfg.logoFileId),
      hasRectorSignature: Boolean(cfg.rectorSignatureId),
      hasSecretarySignature: Boolean(cfg.secretarySignatureId),
      rectorName: cfg.rectorUser
        ? `${cfg.rectorUser.firstName} ${cfg.rectorUser.lastName}`.trim()
        : cfg.rectorName,
      secretaryName: cfg.secretaryUser
        ? `${cfg.secretaryUser.firstName} ${cfg.secretaryUser.lastName}`.trim()
        : cfg.secretaryName,
      brandPrimaryHex: cfg.brandPrimaryHex,
      brandSecondaryHex: cfg.brandSecondaryHex,
      brandAccentHex: cfg.brandAccentHex,
      brandHeaderBgHex: cfg.brandHeaderBgHex,
    };
  }

  async getTemplateSelection() {
    const [{ packages, activeSelection, effectivePkg, overrides }, brandingReadiness] =
      await Promise.all([this.loadTenantTemplateCatalog(), this.getBrandingReadiness()]);

    return {
      activeSelection: activeSelection
        ? {
            id: activeSelection.id,
            masterPackageId: activeSelection.masterPackageId,
            masterPackageCode: activeSelection.masterPackageCode,
            reportCardTemplateKey: activeSelection.reportCardTemplateKey,
            certificateTemplateKey: activeSelection.certificateTemplateKey,
            rosterTemplateKey: activeSelection.rosterTemplateKey,
            overrides,
            updatedAt: activeSelection.updatedAt.toISOString(),
          }
        : null,
      effectivePackageCode: effectivePkg?.code ?? 'classic_institutional',
      packages: packages.map((pkg) => ({
        id: pkg.id,
        code: pkg.code,
        name: pkg.name,
        description: pkg.description,
        minPlan: pkg.minPlan,
        version: pkg.version,
        isDefault: pkg.isDefault,
        isAllowed: pkg.isAllowed,
        isSelected: effectivePkg?.id === pkg.id,
        items: pkg.items.map((it) => ({
          id: it.id,
          category: it.category,
          templateKey: it.templateKey,
          name: it.name,
          pageFormat: it.pageFormat,
          orientation: it.orientation,
        })),
      })),
      brandingReadiness,
    };
  }

  async updateTemplateSelection(
    dto: TemplateSelectionUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const catalog = await this.loadTenantTemplateCatalog();

    const targetPkg = catalog.packages.find((p) => p.id === dto.masterPackageId);
    if (!targetPkg) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Paquete de plantillas documentales no encontrado en el catálogo de plataforma.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (!targetPkg.isAllowed) {
      throw new DomainException(
        ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
        `El paquete "${targetPkg.name}" (${targetPkg.minPlan}) no está habilitado para esta institución en SuperAdmin (ten_plantillas_habilitadas).`,
        HttpStatus.FORBIDDEN,
      );
    }

    const rcItem = targetPkg.items.find((i) => i.category === 'REPORT_CARD');
    const certItem = targetPkg.items.find((i) => i.category === 'CERTIFICATE');
    const rosItem = targetPkg.items.find((i) => i.category === 'ROSTER_SHEET');

    const nextOverrides: TemplateOverridesConfig = resolveTemplateOverrides({
      ...catalog.overrides,
      ...(dto.overridesJson ?? {}),
    });

    const dataPayload = {
      masterPackageId: targetPkg.id,
      masterPackageCode: targetPkg.code,
      reportCardTemplateKey:
        dto.reportCardTemplateKey || rcItem?.templateKey || `${targetPkg.code}_report_card`,
      certificateTemplateKey:
        dto.certificateTemplateKey || certItem?.templateKey || `${targetPkg.code}_certificate`,
      rosterTemplateKey:
        dto.rosterTemplateKey || rosItem?.templateKey || `${targetPkg.code}_roster`,
      overridesJson: nextOverrides as unknown as TenantPrisma.InputJsonValue,
      isActive: true,
    };

    const saved = catalog.activeSelection
      ? await prisma.tenantTemplateSelection.update({
          where: { id: catalog.activeSelection.id },
          data: dataPayload,
        })
      : await prisma.tenantTemplateSelection.create({ data: dataPayload });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEMPLATE_SELECTION_UPDATED',
      entityType: 'TenantTemplateSelection',
      entityId: saved.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: catalog.activeSelection,
      after: saved,
    });

    return this.getTemplateSelection();
  }

  // ===========================================================================
  // 2. ESPACIO DE TRABAJO DOCUMENTAL (/admin y /docente) CON ABAC-01 Y ABAC-04
  // ===========================================================================

  async getWorkspace(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const isGlobal = this.isGlobalIssuer(actor);
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ANY'),
    ]);

    const [templateSelection, years, periods, inactiveCatalogRows] = await Promise.all([
      this.getTemplateSelection(),
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
      }),
      prisma.academicPeriod.findMany({
        orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
        select: {
          id: true,
          academicYearId: true,
          periodNumber: true,
          name: true,
          weightPct: true,
          status: true,
        },
      }),
      prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      }),
    ]);

    const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);
    const activeGroupScopeWhere = {
      deletedAt: null,
      isActive: true,
      campus: { deletedAt: null, isActive: true },
      shift: { isActive: true },
      gradeLevel: { deletedAt: null, isActive: true },
      ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
      ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
      ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
    };

    const serializedPeriods = periods.map((p) => ({
      ...p,
      weightPct: toNum(p.weightPct),
    }));

    if (isGlobal) {
      const [groups, subjects, assignments] = await Promise.all([
        prisma.academicGroup.findMany({
          where: activeGroupScopeWhere,
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
            },
            homeroomTeacher: {
              include: { user: { select: { firstName: true, lastName: true } } },
            },
          },
        }),
        prisma.subject.findMany({
          where: { deletedAt: null, isActive: true },
          include: { area: { select: { id: true, code: true, name: true } } },
          orderBy: [{ area: { sortOrder: 'asc' } }, { name: 'asc' }],
        }),
        prisma.teacherAssignment.findMany({
          where: {
            isActive: true,
            academicGroup: activeGroupScopeWhere,
          },
          select: {
            id: true,
            academicGroupId: true,
            subjectId: true,
            teacher: { include: { user: { select: { firstName: true, lastName: true } } } },
          },
        }),
      ]);

      groups.sort(compareSimatGroups);

      return {
        mode: 'ADMIN' as const,
        capabilities: {
          canGenerateReportCards: true,
          canGenerateCertificates: true,
          canGenerateEnrollmentSheets: true,
          canGenerateRosters: true,
          canSelectTemplates: actor.permissions.includes('templates:select'),
          canRevokeDocuments: true,
        },
        templateSelection,
        years,
        periods: serializedPeriods,
        groups: groups.map((g) => ({
          id: g.id,
          academicYearId: g.academicYearId,
          code: g.code,
          name: g.name,
          label: formatAcademicGroupLabel(g),
          shortLabel: formatAcademicGroupShortLabel(g),
          enrolledCount: g.enrolledCount,
          maxCapacity: g.maxCapacity,
          academicYear: g.academicYear,
          campus: g.campus,
          shift: g.shift,
          gradeLevel: g.gradeLevel,
          homeroomTeacherName: g.homeroomTeacher
            ? `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`.trim()
            : null,
        })),
        subjects: subjects.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          area: s.area,
        })),
        assignments: assignments.map((a) => ({
          id: a.id,
          academicGroupId: a.academicGroupId,
          subjectId: a.subjectId,
          teacherName: `${a.teacher.user.firstName} ${a.teacher.user.lastName}`.trim(),
        })),
      };
    }

    // Modo DOCENTE (ABAC-01 estricto)
    const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      return {
        mode: 'TEACHER' as const,
        capabilities: {
          canGenerateReportCards: false,
          canGenerateCertificates: false,
          canGenerateEnrollmentSheets: false,
          canGenerateRosters: false,
          canSelectTemplates: false,
          canRevokeDocuments: false,
        },
        templateSelection,
        years,
        periods: serializedPeriods,
        groups: [],
        subjects: [],
        assignments: [],
      };
    }

    const [assignments, homeroomGroups] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacherProfile.id,
          isActive: true,
          academicGroup: activeGroupScopeWhere,
        },
        include: {
          academicGroup: {
            include: {
              academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
              },
              homeroomTeacher: {
                include: { user: { select: { firstName: true, lastName: true } } },
              },
            },
          },
          subject: { include: { area: { select: { id: true, code: true, name: true } } } },
          teacher: { include: { user: { select: { firstName: true, lastName: true } } } },
        },
      }),
      prisma.academicGroup.findMany({
        where: {
          homeroomTeacherId: teacherProfile.id,
          ...activeGroupScopeWhere,
        },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true, simatCode: true } },
          gradeLevel: {
            select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
          },
          homeroomTeacher: {
            include: { user: { select: { firstName: true, lastName: true } } },
          },
        },
      }),
    ]);

    const groupMap = new Map<string, (typeof homeroomGroups)[number]>();
    const subjectMap = new Map<string, (typeof assignments)[number]['subject']>();

    for (const a of assignments) {
      groupMap.set(a.academicGroup.id, a.academicGroup);
      subjectMap.set(a.subject.id, a.subject);
    }
    for (const hg of homeroomGroups) {
      if (!groupMap.has(hg.id)) groupMap.set(hg.id, hg);
    }

    const sortedGroups = Array.from(groupMap.values()).sort(compareSimatGroups);

    return {
      mode: 'TEACHER' as const,
      capabilities: {
        canGenerateReportCards: false,
        canGenerateCertificates: false,
        canGenerateEnrollmentSheets: false,
        canGenerateRosters: true,
        canSelectTemplates: false,
        canRevokeDocuments: false,
      },
      templateSelection,
      years,
      periods: serializedPeriods,
      groups: sortedGroups.map((g) => ({
        id: g.id,
        academicYearId: g.academicYearId,
        code: g.code,
        name: g.name,
        label: formatAcademicGroupLabel(g),
        shortLabel: formatAcademicGroupShortLabel(g),
        enrolledCount: g.enrolledCount,
        maxCapacity: g.maxCapacity,
        academicYear: g.academicYear,
        campus: g.campus,
        shift: g.shift,
        gradeLevel: g.gradeLevel,
        homeroomTeacherName: g.homeroomTeacher
          ? `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`.trim()
          : null,
      })),
      subjects: Array.from(subjectMap.values()).map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        area: s.area,
      })),
      assignments: assignments.map((a) => ({
        id: a.id,
        academicGroupId: a.academicGroupId,
        subjectId: a.subjectId,
        teacherName: `${a.teacher.user.firstName} ${a.teacher.user.lastName}`.trim(),
      })),
    };
  }

  async listEnrollmentsForDocumentPicker(
    query: {
      academicYearId?: string;
      academicGroupId?: string;
      academicPeriodId?: string;
      search?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    if (!this.isGlobalIssuer(actor)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Solo usuarios administrativos o coordinadores pueden listar matrículas para emisión de boletines y certificados.',
        HttpStatus.FORBIDDEN,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, query.academicYearId, 'ANY'),
    ]);
    if (
      query.academicGroupId &&
      coordinatorGroupIds !== null &&
      !coordinatorGroupIds.includes(query.academicGroupId)
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
        'No tienes asignado este grupo dentro de tu coordinación anual activa (ABAC-09).',
        HttpStatus.FORBIDDEN,
      );
    }
    if (coordinatorGroupIds !== null && coordinatorGroupIds.length === 0) {
      return [];
    }
    const search = query.search?.trim();
    const excludedEnrollmentIds = query.academicPeriodId
      ? await getExcludedEnrollmentIdsForPeriod(prisma, query.academicPeriodId)
      : new Set<string>();

    const enrollments = await prisma.enrollment.findMany({
      where: {
        deletedAt: null,
        ...(excludedEnrollmentIds.size > 0
          ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
          : {}),
        ...(query.academicYearId ? { academicYearId: query.academicYearId } : {}),
        ...(query.academicGroupId
          ? { academicGroupId: query.academicGroupId }
          : coordinatorGroupIds !== null
            ? { academicGroupId: { in: coordinatorGroupIds } }
            : {}),
        ...(allowedCampuses !== null
          ? { academicGroup: { campusId: { in: allowedCampuses } } }
          : {}),
        ...(search
          ? {
              OR: [
                { enrollmentCode: { contains: search } },
                { student: { documentNumber: { contains: search } } },
                { student: { firstName: { contains: search } } },
                { student: { lastName: { contains: search } } },
                { student: { studentCode: { contains: search } } },
              ],
            }
          : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            studentCode: true,
            documentType: true,
            documentNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
          },
        },
        academicYear: { select: { id: true, yearCode: true, name: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
            },
          },
        },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      ...(query.academicGroupId ? {} : { take: 2000 }),
    });

    return enrollments.map((e) => ({
      enrollmentId: e.id,
      enrollmentCode: e.enrollmentCode,
      status: e.status,
      academicYearId: e.academicYearId,
      academicYearCode: e.academicYear.yearCode,
      academicGroupId: e.academicGroupId,
      groupLabel: formatAcademicGroupLabel(e.academicGroup),
      campusName: e.academicGroup.campus.name,
      shiftName: e.academicGroup.shift.name,
      student: {
        id: e.student.id,
        studentCode: e.student.studentCode,
        documentType: e.student.documentType,
        documentNumber: e.student.documentNumber,
        fullName: buildAlphabeticalStudentName(e.student),
      },
    }));
  }

  // ===========================================================================
  // 3. HELPERS INTERNOS DE BRANDING Y ESCALA 5D
  // ===========================================================================

  private async resolveBrandingContext(
    category: 'REPORT_CARD' | 'CERTIFICATE' | 'ROSTER_SHEET',
    requestedPackageCode?: string,
  ): Promise<{
    branding: DocumentBrandingContext;
    pageFormat: 'LETTER' | 'LEGAL' | 'A4';
  }> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const catalog = await this.loadTenantTemplateCatalog();

    let chosenPkg = catalog.effectivePkg;
    if (requestedPackageCode) {
      const found = catalog.packages.find((p) => p.code === requestedPackageCode);
      if (!found) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          `El paquete de plantillas "${requestedPackageCode}" no existe.`,
          HttpStatus.NOT_FOUND,
        );
      }
      if (!found.isAllowed) {
        throw new DomainException(
          ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
          `El paquete de plantillas "${found.name}" no está habilitado por el SuperAdmin para esta institución (ten_plantillas_habilitadas).`,
          HttpStatus.FORBIDDEN,
        );
      }
      chosenPkg = found;
    }

    const pkgCode = chosenPkg?.code ?? 'classic_institutional';
    const pkgName = chosenPkg?.name ?? 'Clásico Institucional';
    const pkgItem = chosenPkg?.items.find((it) => it.category === category) ?? null;

    const [schoolConfig, mainCampus] = await Promise.all([
      prisma.schoolConfig.findFirst({
        include: {
          logoFile: { select: { storageKey: true, detectedMime: true } },
          rectorSignature: { select: { storageKey: true, detectedMime: true } },
          secretarySignature: { select: { storageKey: true, detectedMime: true } },
          rectorUser: { select: { firstName: true, lastName: true } },
          secretaryUser: { select: { firstName: true, lastName: true } },
        },
      }),
      prisma.campus.findFirst({
        where: { deletedAt: null, isMain: true },
        select: {
          address: true,
          cityName: true,
          departmentName: true,
          phone: true,
          email: true,
        },
      }),
    ]);

    const [logoDataUri, rectorSignatureDataUri, secretarySignatureDataUri] = await Promise.all([
      this.pdfRenderer.loadStoredFileAsDataUri(schoolConfig?.logoFile),
      this.pdfRenderer.loadStoredFileAsDataUri(schoolConfig?.rectorSignature),
      this.pdfRenderer.loadStoredFileAsDataUri(schoolConfig?.secretarySignature),
    ]);

    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const rectorName = schoolConfig?.rectorUser
      ? `${schoolConfig.rectorUser.firstName} ${schoolConfig.rectorUser.lastName}`.trim()
      : schoolConfig?.rectorName ?? null;
    const secretaryName = schoolConfig?.secretaryUser
      ? `${schoolConfig.secretaryUser.firstName} ${schoolConfig.secretaryUser.lastName}`.trim()
      : schoolConfig?.secretaryName ?? null;

    const branding: DocumentBrandingContext = {
      officialName: schoolConfig?.officialName ?? tenant.name,
      shortName: schoolConfig?.shortName ?? tenant.name,
      slogan: schoolConfig?.slogan ?? null,
      daneCode: schoolConfig?.daneCode ?? null,
      nit: schoolConfig?.nit ?? null,
      approvalResolution: schoolConfig?.approvalResolution ?? null,
      icfesCode: schoolConfig?.icfesCode ?? null,
      address: mainCampus?.address || schoolConfig?.address || null,
      cityName: mainCampus?.cityName || schoolConfig?.cityName || null,
      departmentName: mainCampus?.departmentName || schoolConfig?.departmentName || null,
      phone: mainCampus?.phone || schoolConfig?.phone || null,
      publicEmail: mainCampus?.email || schoolConfig?.publicEmail || null,
      websiteUrl: schoolConfig?.websiteUrl ?? null,
      rectorName,
      secretaryName,
      brandPrimaryHex: schoolConfig?.brandPrimaryHex ?? '#1E3A8A',
      brandSecondaryHex: schoolConfig?.brandSecondaryHex ?? '#0F766E',
      brandAccentHex: schoolConfig?.brandAccentHex ?? '#D97706',
      brandHeaderBgHex: schoolConfig?.brandHeaderBgHex ?? '#0F172A',
      brandHeaderTextHex: schoolConfig?.brandHeaderTextHex ?? '#FFFFFF',
      logoDataUri,
      rectorSignatureDataUri,
      secretarySignatureDataUri,
      packageCode: pkgCode,
      packageName: pkgName,
      dbCssTemplate: pkgItem?.cssTemplate ?? null,
      overrides: catalog.overrides,
    };

    const pageFormat = catalog.overrides.pageFormat || 'LETTER';
    return { branding, pageFormat };
  }

  private async getActiveScale() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale =
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({
        include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }));

    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala de evaluación 5D configurada en la institución.',
        HttpStatus.NOT_FOUND,
      );
    }

    const levels: PerformanceLevelMath[] = scale.performanceLevels.map((l) => ({
      id: l.id,
      code: l.code,
      label: l.label,
      minScore: toNum(l.minScore),
      maxScore: toNum(l.maxScore),
      isPassing: l.isPassing,
      badgeColorHex: l.badgeColorHex,
      sortOrder: l.sortOrder,
    }));

    const math: ScaleMathConfig = {
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
    };

    const displayLevels: ScaleLevelDisplay[] = levels.map((l) => ({
      code: l.code,
      label: l.label,
      minScore: l.minScore,
      maxScore: l.maxScore,
      isPassing: l.isPassing,
      badgeColorHex: l.badgeColorHex,
    }));

    return { scale, math, levels, displayLevels };
  }

  // ===========================================================================
  // 4. GENERACIÓN DE PDFs REALES + SHA-256 (doc_archivos) + QR (doc_emitidos)
  // ===========================================================================

  async generateDocument(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    const isGlobal = this.isGlobalIssuer(actor);
    if (!isGlobal && !TEACHER_ALLOWED_KINDS.has(dto.documentKind)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Los docentes únicamente pueden generar planillas de notas, planillas de asistencia y listas de sus grupos asignados (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    const category =
      dto.documentKind === 'BOLETIN_PERIODO' || dto.documentKind === 'BOLETIN_ANUAL'
        ? 'REPORT_CARD'
        : dto.documentKind === 'PLANILLA_NOTAS' ||
            dto.documentKind === 'PLANILLA_ASISTENCIA' ||
            dto.documentKind === 'LISTA_ESTUDIANTES'
          ? 'ROSTER_SHEET'
          : 'CERTIFICATE';

    const { branding, pageFormat: defaultPageFormat } = await this.resolveBrandingContext(category, dto.packageCode);
    const issuedAt = new Date();

    let html = '';
    let landscape = false;
    let effectivePageFormat = defaultPageFormat;
    let showPageNumbers = true;
    let footerText: { line1: string | null; line2: string | null } | null = null;
    let effectiveLayoutCode = '';
    let effectiveEducationLevel = 'ALL';
    let filename = 'documento.pdf';
    let studentId: string | null = null;
    let academicYearCode: number = new Date().getFullYear();
    let verificationCode = '';
    let verifyUrl = '';
    let metadata: Record<string, unknown> = {};

    const applySpec = (spec: ModularDocumentSpec) => {
      effectivePageFormat = spec.pageFormat;
      landscape = spec.orientation === 'LANDSCAPE';
      showPageNumbers = Boolean(spec.footerConfig.showPageNumbers);
      footerText = buildModularPageFooterText(branding, spec);
      effectiveLayoutCode = spec.layoutCode;
      effectiveEducationLevel = spec.educationLevel;
    };

    const createStamp = async (yearCode: number) => {
      academicYearCode = yearCode;
      verificationCode = await this.generateUniqueVerificationCode(yearCode);
      verifyUrl = this.buildPublicVerifyUrl(verificationCode, meta);
      const qrSvg = await this.pdfRenderer.generateQrSvg(verifyUrl);
      return { verificationCode, verifyUrl, qrSvg, issuedAt };
    };

    if (dto.documentKind === 'FICHA_MATRICULA') {
      const built = await this.prepareEnrollmentSheet(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      studentId = built.studentId;
      metadata = built.metadata;
    } else if (dto.documentKind === 'BOLETIN_PERIODO') {
      const built = await this.preparePeriodReportCard(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      studentId = built.studentId;
      metadata = built.metadata;
    } else if (dto.documentKind === 'BOLETIN_ANUAL') {
      const built = await this.prepareAnnualReportCard(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      studentId = built.studentId;
      metadata = built.metadata;
    } else if (
      dto.documentKind === 'CERTIFICADO_ESTUDIO' ||
      dto.documentKind === 'CERTIFICADO_NOTAS' ||
      dto.documentKind === 'CERTIFICADO_MATRICULA'
    ) {
      const built = await this.prepareCertificate(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      studentId = built.studentId;
      metadata = built.metadata;
    } else if (dto.documentKind === 'PLANILLA_NOTAS') {
      const built = await this.prepareGradesRoster(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      metadata = built.metadata;
    } else if (dto.documentKind === 'PLANILLA_ASISTENCIA') {
      const built = await this.prepareAttendanceRoster(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      metadata = built.metadata;
    } else {
      const built = await this.prepareStudentList(dto, actor, branding, createStamp);
      html = built.html;
      applySpec(built.spec);
      filename = built.filename;
      metadata = built.metadata;
    }

    const pdfBuffer = await this.pdfRenderer.renderHtmlToPdf(html, {
      format: effectivePageFormat,
      landscape,
      showPageNumbers,
      footerText,
      margin: landscape
        ? { top: '10mm', right: '10mm', left: '10mm' }
        : { top: '11mm', right: '12mm', left: '12mm' },
    });

    const storedFile = await this.storageService.saveTenantFile({
      buffer: pdfBuffer,
      originalFilename: filename,
      declaredMime: 'application/pdf',
      category: 'documents',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
    });

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrichedMetadata = {
      ...metadata,
      templatePackageCode: branding.packageCode,
      templatePackageName: branding.packageName,
      layoutCode: effectiveLayoutCode,
      templateEducationLevel: effectiveEducationLevel,
      pageFormat: effectivePageFormat,
      landscape,
      verifyUrl,
    };

    const issued = await prisma.issuedDocument.create({
      data: {
        documentKind: dto.documentKind,
        verificationCode,
        studentId,
        academicYearCode,
        fileId: storedFile.id,
        sha256Checksum: storedFile.sha256Checksum,
        issuedById: actor.sub,
        issuedAt,
        metadataJson: enrichedMetadata as TenantPrisma.InputJsonValue,
      },
      include: {
        file: { select: { id: true, originalFilename: true, sizeBytes: true, detectedMime: true } },
        student: {
          select: {
            id: true,
            studentCode: true,
            documentType: true,
            documentNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
          },
        },
        issuedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'DOCUMENT_PDF_GENERATED',
      entityType: 'IssuedDocument',
      entityId: issued.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        documentKind: issued.documentKind,
        verificationCode: issued.verificationCode,
        sha256Checksum: issued.sha256Checksum,
        fileId: issued.fileId,
        studentId: issued.studentId,
        academicYearCode: issued.academicYearCode,
        templatePackageCode: branding.packageCode,
      },
    });

    return {
      id: issued.id,
      documentKind: issued.documentKind,
      documentKindLabel:
        DOCUMENT_KIND_LABELS[issued.documentKind as DocumentKindCode] ?? issued.documentKind,
      verificationCode: issued.verificationCode,
      verifyUrl,
      sha256Checksum: issued.sha256Checksum,
      fileId: issued.fileId,
      filename: issued.file.originalFilename,
      sizeBytes: issued.file.sizeBytes,
      academicYearCode: issued.academicYearCode,
      issuedAt: issued.issuedAt.toISOString(),
      downloadUrl: `/api/documents/${issued.id}/download`,
      previewUrl: `/api/documents/${issued.id}/download?inline=1`,
      templatePackageCode: branding.packageCode,
      templatePackageName: branding.packageName,
      student: issued.student
        ? {
            id: issued.student.id,
            studentCode: issued.student.studentCode,
            documentType: issued.student.documentType,
            documentNumber: issued.student.documentNumber,
            fullName: buildNaturalStudentName(issued.student),
          }
        : null,
      metadata: enrichedMetadata,
    };
  }

  // --- 4.1 Ficha de Matrícula ---
  private async prepareEnrollmentSheet(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: dto.enrollmentId, deletedAt: null },
      include: {
        academicYear: true,
        academicGroup: {
          include: {
            campus: true,
            shift: true,
            gradeLevel: true,
            homeroomTeacher: { include: { user: { select: { firstName: true, lastName: true } } } },
          },
        },
        student: {
          include: {
            guardians: {
              include: { guardian: true },
              orderBy: [{ isPrimaryGuardian: 'desc' }],
            },
          },
        },
      },
    });

    if (!enrollment) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Matrícula no encontrada para generar la Ficha de Matrícula.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);
    await this.abacService.assertCoordinatorGroupAccess(
      actor,
      enrollment.academicGroupId,
      enrollment.academicYearId,
      'ANY',
    );

    const stamp = await createStamp(enrollment.academicYear.yearCode);
    const studentFullName = buildNaturalStudentName(enrollment.student);
    const primaryLink =
      enrollment.student.guardians.find((g) => g.isPrimaryGuardian) ??
      enrollment.student.guardians[0] ??
      null;
    const otherLinks = enrollment.student.guardians.filter((g) => g.id !== primaryLink?.id);

    const secondaryLink = otherLinks[0] ?? null;
    const spec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: 'FICHA_MATRICULA',
      educationLevel: enrollment.academicGroup.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: enrollment.academicGroupId,
        issuerUserId: actor.sub,
        student: {
          fullName: studentFullName,
          documentType: enrollment.student.documentType,
          documentNumber: enrollment.student.documentNumber,
        },
        primaryGuardian: primaryLink
          ? {
              fullName: `${primaryLink.guardian.firstName} ${primaryLink.guardian.lastName}`.trim(),
              documentType: primaryLink.guardian.documentType,
              documentNumber: primaryLink.guardian.documentNumber,
              relationship: primaryLink.relationship,
            }
          : null,
        secondaryGuardian: secondaryLink
          ? {
              fullName: `${secondaryLink.guardian.firstName} ${secondaryLink.guardian.lastName}`.trim(),
              documentType: secondaryLink.guardian.documentType,
              documentNumber: secondaryLink.guardian.documentNumber,
              relationship: secondaryLink.relationship,
            }
          : null,
      },
    });

    const html = buildModularEnrollmentSheetHtml(
      branding,
      spec,
      {
        enrollmentCode: enrollment.enrollmentCode,
        status: enrollment.status,
        enrolledAt: enrollment.enrolledAt,
        academicYear: {
          yearCode: enrollment.academicYear.yearCode,
          name: enrollment.academicYear.name,
        },
        campus: {
          code: enrollment.academicGroup.campus.code,
          name: enrollment.academicGroup.campus.name,
          address: enrollment.academicGroup.campus.address,
        },
        shift: {
          code: enrollment.academicGroup.shift.code,
          name: enrollment.academicGroup.shift.name,
        },
        gradeLevel: {
          code: enrollment.academicGroup.gradeLevel.code,
          name: enrollment.academicGroup.gradeLevel.name,
          educationLevel: enrollment.academicGroup.gradeLevel.educationLevel,
        },
        group: {
          code: enrollment.academicGroup.code,
          name: enrollment.academicGroup.name,
          homeroomTeacherName: enrollment.academicGroup.homeroomTeacher
            ? `${enrollment.academicGroup.homeroomTeacher.user.firstName} ${enrollment.academicGroup.homeroomTeacher.user.lastName}`.trim()
            : null,
        },
        simatExternalId: enrollment.simatExternalId,
        isRepeating: enrollment.isRepeating,
        isOverAge: enrollment.isOverAge,
        receivesPae: enrollment.receivesPae,
        usesSchoolTransport: enrollment.usesSchoolTransport,
        previousInstitution: enrollment.previousInstitution,
        student: {
          studentCode: enrollment.student.studentCode,
          documentType: enrollment.student.documentType,
          documentNumber: enrollment.student.documentNumber,
          fullName: studentFullName,
          birthDate: enrollment.student.birthDate,
          biologicalSex: enrollment.student.biologicalSex,
          residenceAddress: enrollment.student.residenceAddress,
          residenceZone: enrollment.student.residenceZone,
          stratum: enrollment.student.stratum,
          sisbenGroup: enrollment.student.sisbenGroup,
          epsName: enrollment.student.epsName,
          bloodType: enrollment.student.bloodType,
          ethnicGroup: enrollment.student.ethnicGroup,
          disabilityType: enrollment.student.disabilityType,
          exceptionalAbility: enrollment.student.exceptionalAbility,
          conflictVictim: enrollment.student.conflictVictim,
          hasPiar: enrollment.student.hasPiar,
        },
        primaryGuardian: primaryLink
          ? {
              fullName: `${primaryLink.guardian.firstName} ${primaryLink.guardian.lastName}`.trim(),
              documentType: primaryLink.guardian.documentType,
              documentNumber: primaryLink.guardian.documentNumber,
              relationship: primaryLink.relationship,
              phone: primaryLink.guardian.phone,
              email: primaryLink.guardian.email,
              address: primaryLink.guardian.address,
              occupation: primaryLink.guardian.occupation,
            }
          : null,
        otherGuardians: otherLinks.map((l) => ({
          fullName: `${l.guardian.firstName} ${l.guardian.lastName}`.trim(),
          documentType: l.guardian.documentType,
          documentNumber: l.guardian.documentNumber,
          relationship: l.relationship,
          phone: l.guardian.phone,
          canPickUp: l.canPickUp,
        })),
        observations:
          [enrollment.observations?.trim(), dto.observations?.trim()].filter(Boolean).join(' · ') ||
          null,
      },
      stamp,
    );

    const groupLabel = formatAcademicGroupLabel(enrollment.academicGroup);
    const enrollmentStatusRow = await prisma.enrollmentStatusCatalog.findUnique({
      where: { code: enrollment.status },
      select: { certificateLabel: true },
    });
    const enrollmentCertificateLabel =
      enrollmentStatusRow?.certificateLabel || getEnrollmentCertificateLabel(enrollment.status);
    return {
      html,
      spec,
      studentId: enrollment.studentId,
      filename: `Ficha_Matricula_${sanitizeFilenameSlug(enrollment.enrollmentCode)}_${enrollment.academicYear.yearCode}.pdf`,
      metadata: {
        enrollmentId: enrollment.id,
        enrollmentCode: enrollment.enrollmentCode,
        enrollmentStatus: enrollment.status,
        enrollmentCertificateLabel,
        studentName: studentFullName,
        studentDocumentMasked: `${enrollment.student.documentType} ${maskDocumentNumber(enrollment.student.documentNumber)}`,
        campusId: enrollment.academicGroup.campusId,
        campusName: enrollment.academicGroup.campus.name,
        shiftName: enrollment.academicGroup.shift.name,
        gradeName: enrollment.academicGroup.gradeLevel.name,
        groupLabel,
      },
    };
  }

  // --- 4.2 Boletín 5D por Periodo (Individual o Grupo completo) ---
  private async preparePeriodReportCard(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const period = await prisma.academicPeriod.findUnique({
      where: { id: dto.academicPeriodId },
      include: { academicYear: true },
    });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    let targetGroupId = dto.academicGroupId ?? null;
    if (dto.enrollmentId) {
      const enr = await prisma.enrollment.findFirst({
        where: { id: dto.enrollmentId, deletedAt: null },
        select: { id: true, academicGroupId: true, academicYearId: true },
      });
      if (!enr) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }
      targetGroupId = enr.academicGroupId;
    }

    if (!targetGroupId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe seleccionar un estudiante o un grupo académico.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const group = await prisma.academicGroup.findFirst({
      where: { id: targetGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: true,
        shift: true,
        gradeLevel: true,
        homeroomTeacher: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!group) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ANY');

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(prisma, period.id, {
      academicYearId: group.academicYearId,
      periodNumber: period.periodNumber,
    });

    const [{ scale, math, levels, displayLevels }, rawGroupEnrollments, curriculumPlans, assignments, indicators] =
      await Promise.all([
        this.getActiveScale(),
        prisma.enrollment.findMany({
          where: {
            academicGroupId: group.id,
            academicYearId: group.academicYearId,
            status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
            deletedAt: null,
          },
          include: {
            student: {
              select: {
                id: true,
                studentCode: true,
                documentType: true,
                documentNumber: true,
                firstName: true,
                middleName: true,
                lastName: true,
                secondLastName: true,
              },
            },
          },
          orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
        }),
        prisma.curriculumPlan.findMany({
          where: { academicYearId: group.academicYearId, gradeLevelId: group.gradeLevelId },
          include: { subject: { include: { area: true } } },
        }),
        prisma.teacherAssignment.findMany({
          where: { academicGroupId: group.id, isActive: true },
          include: { teacher: { include: { user: { select: { firstName: true, lastName: true } } } } },
        }),
        prisma.achievementIndicator.findMany({
          where: { academicPeriodId: period.id },
          orderBy: { code: 'asc' },
        }),
      ]);

    // En listados y boletines por periodo se excluyen estudiantes no chequeados en el periodo
    const allGroupEnrollments = rawGroupEnrollments.filter((e) => !excludedEnrollmentIds.has(e.id));

    const enrollmentIds = allGroupEnrollments.map((e) => e.id);
    if (enrollmentIds.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'El grupo seleccionado no cuenta con estudiantes matriculados para generar boletines.',
        HttpStatus.NOT_FOUND,
      );
    }

    const [periodGrades, learningPerformances, piarAdjustments, levelConfig] = await Promise.all([
      prisma.periodSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds },
          academicPeriodId: period.id,
        },
        include: {
          subject: { include: { area: true } },
          performanceLevel: true,
        },
      }),
      prisma.learningPerformance.findMany({
        where: {
          academicPeriodId: period.id,
          deletedAt: null,
          isActive: true,
          OR: [
            { gradeLevelId: group.gradeLevelId },
            { gradeLevelId: null },
            { teacherAssignment: { academicGroupId: group.id } },
          ],
        },
        orderBy: [{ isPiarAdapted: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }],
      }),
      prisma.studentPiarSubjectAdjustment.findMany({
        where: {
          enrollmentId: { in: enrollmentIds },
          academicPeriodId: period.id,
          hasReasonableAdjustment: true,
          showPiarNoteOnReport: true,
        },
      }),
      prisma.sieeLevelConfig.findFirst({
        where: {
          scaleConfigId: scale.id,
          educationLevel: group.gradeLevel.educationLevel,
          isActive: true,
        },
      }),
    ]);

    const piarAdjustmentByEnrSubject = new Map(
      piarAdjustments.map((adj) => [`${adj.enrollmentId}|${adj.subjectId}`, adj]),
    );

    // Catálogo consolidado de asignaturas (Malla + Notas existentes)
    const subjectMetaMap = new Map<
      string,
      {
        subjectId: string;
        subjectCode: string;
        subjectName: string;
        areaId: string;
        areaName: string;
        areaSort: number;
        weeklyHours: number;
        areaWeightPct: number;
        teacherName: string | null;
      }
    >();

    const teacherBySubject = new Map<string, string>();
    for (const a of assignments) {
      teacherBySubject.set(
        a.subjectId,
        `${a.teacher.user.firstName} ${a.teacher.user.lastName}`.trim(),
      );
    }

    for (const cp of curriculumPlans) {
      subjectMetaMap.set(cp.subjectId, {
        subjectId: cp.subject.id,
        subjectCode: cp.subject.code,
        subjectName: cp.subject.name,
        areaId: cp.subject.area.id,
        areaName: cp.subject.area.name,
        areaSort: cp.subject.area.sortOrder,
        weeklyHours: cp.weeklyHours,
        areaWeightPct: toNum(cp.areaWeightPct),
        teacherName: teacherBySubject.get(cp.subjectId) ?? null,
      });
    }
    for (const pg of periodGrades) {
      if (!subjectMetaMap.has(pg.subjectId)) {
        subjectMetaMap.set(pg.subjectId, {
          subjectId: pg.subject.id,
          subjectCode: pg.subject.code,
          subjectName: pg.subject.name,
          areaId: pg.subject.area.id,
          areaName: pg.subject.area.name,
          areaSort: pg.subject.area.sortOrder,
          weeklyHours: 1,
          areaWeightPct: 100,
          teacherName: teacherBySubject.get(pg.subjectId) ?? null,
        });
      }
    }

    const indicatorsBySubject = new Map<string, Array<{ code: string; description: string }>>();
    const piarIndicatorsBySubject = new Map<string, Array<{ code: string; description: string }>>();
    const orderedPerformances = [...learningPerformances].sort(compareLearningPerformances);
    for (const lp of orderedPerformances) {
      const targetMap = lp.isPiarAdapted ? piarIndicatorsBySubject : indicatorsBySubject;
      const list = targetMap.get(lp.subjectId) ?? [];
      list.push({ code: lp.code, description: `${lp.title}: ${lp.description}` });
      targetMap.set(lp.subjectId, list);
    }
    for (const ind of indicators) {
      if ((indicatorsBySubject.get(ind.subjectId)?.length ?? 0) > 0) continue;
      const list = indicatorsBySubject.get(ind.subjectId) ?? [];
      list.push({ code: ind.code, description: ind.description });
      indicatorsBySubject.set(ind.subjectId, list);
    }

    const allSubjectsSorted = Array.from(subjectMetaMap.values()).sort(
      (a, b) => a.areaSort - b.areaSort || a.areaName.localeCompare(b.areaName) || a.subjectName.localeCompare(b.subjectName),
    );

    // Calcular promedios de todos los estudiantes del grupo para determinar puesto exacto
    const avgByEnrollment = new Map<string, number | null>();
    for (const enr of allGroupEnrollments) {
      const grades = periodGrades.filter((g) => g.enrollmentId === enr.id);
      if (grades.length === 0) {
        avgByEnrollment.set(enr.id, null);
      } else {
        const avg = roundScore(
          grades.reduce((acc, g) => acc + toNum(g.finalPeriodScore), 0) / grades.length,
          math.decimalPlaces,
          math.roundingMode,
        );
        avgByEnrollment.set(enr.id, avg);
      }
    }

    const rankedEntries = Array.from(avgByEnrollment.entries())
      .filter((entry): entry is [string, number] => entry[1] !== null)
      .sort((a, b) => b[1] - a[1]);
    const rankByEnrollment = new Map<string, number>();
    let prevScore: number | null = null;
    let prevRank = 0;
    rankedEntries.forEach(([enrId, score], idx) => {
      const rank = prevScore !== null && Math.abs(score - prevScore) < 1e-6 ? prevRank : idx + 1;
      rankByEnrollment.set(enrId, rank);
      prevScore = score;
      prevRank = rank;
    });

    const targetEnrollments = dto.enrollmentId
      ? allGroupEnrollments.filter((e) => e.id === dto.enrollmentId)
      : allGroupEnrollments;

    if (targetEnrollments.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'La matrícula indicada no se encuentra activa en el grupo.',
        HttpStatus.NOT_FOUND,
      );
    }

    const studentsData: PeriodReportCardStudentData[] = targetEnrollments.map((enr) => {
      const enrGrades = periodGrades.filter((g) => g.enrollmentId === enr.id);
      const gradeBySubject = new Map(enrGrades.map((g) => [g.subjectId, g]));

      let passedCount = 0;
      let failedCount = 0;
      let totalAbsences = 0;

      const areaMap = new Map<
        string,
        {
          areaName: string;
          areaSort: number;
          weightedSum: number;
          weightSum: number;
          subjects: PeriodReportCardStudentData['areas'][number]['subjects'];
        }
      >();

      for (const sm of allSubjectsSorted) {
        const g = gradeBySubject.get(sm.subjectId) ?? null;
        const finalScore = g ? toNum(g.finalPeriodScore) : null;
        const level =
          g?.performanceLevel ??
          (finalScore !== null ? resolvePerformanceLevel(finalScore, levels) : null);
        const absences = g?.absencesCount ?? 0;
        totalAbsences += absences;

        if (finalScore !== null) {
          if (finalScore >= math.passingScore - 1e-6) passedCount += 1;
          else failedCount += 1;
        }

        const bucket = areaMap.get(sm.areaId) ?? {
          areaName: sm.areaName,
          areaSort: sm.areaSort,
          weightedSum: 0,
          weightSum: 0,
          subjects: [],
        };

        if (finalScore !== null) {
          const w = sm.areaWeightPct > 0 ? sm.areaWeightPct : 100;
          bucket.weightedSum += finalScore * w;
          bucket.weightSum += w;
        }

        const piarAdj = piarAdjustmentByEnrSubject.get(`${enr.id}|${sm.subjectId}`) ?? null;
        const baseIndicators = indicatorsBySubject.get(sm.subjectId) ?? [];
        const piarIndicators = piarAdj ? piarIndicatorsBySubject.get(sm.subjectId) ?? [] : [];
        const subjectIndicators =
          piarIndicators.length > 0 ? [...baseIndicators, ...piarIndicators] : baseIndicators;
        const piarReportNote = piarAdj
          ? `Ajuste razonable PIAR (Decreto 1421): ${piarAdj.adjustmentSummary}`
          : null;
        const combinedComments = [g?.teacherComments?.trim(), piarReportNote]
          .filter(Boolean)
          .join(' · ') || null;
        const resolvedPerfLabel =
          g?.qualitativeLabel?.trim() || level?.label || null;

        bucket.subjects.push({
          subjectCode: sm.subjectCode,
          subjectName: sm.subjectName,
          weeklyHours: sm.weeklyHours,
          teacherName: sm.teacherName,
          numericScore: g ? toNum(g.numericScore) : null,
          recoveryScore: g && g.recoveryScore !== null ? toNum(g.recoveryScore) : null,
          finalPeriodScore: finalScore,
          performanceLabel: resolvedPerfLabel,
          performanceColorHex: level?.badgeColorHex ?? null,
          absencesCount: absences,
          teacherComments: combinedComments,
          indicators: subjectIndicators,
        });

        areaMap.set(sm.areaId, bucket);
      }

      const areas = Array.from(areaMap.values())
        .sort((a, b) => a.areaSort - b.areaSort || a.areaName.localeCompare(b.areaName))
        .map((a) => ({
          areaName: a.areaName,
          areaAverage:
            a.weightSum > 0
              ? roundScore(a.weightedSum / a.weightSum, math.decimalPlaces, math.roundingMode)
              : null,
          subjects: a.subjects,
        }));

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          studentCode: enr.student.studentCode,
          documentType: enr.student.documentType,
          documentNumber: enr.student.documentNumber,
          fullName: buildNaturalStudentName(enr.student),
        },
        averageScore: avgByEnrollment.get(enr.id) ?? null,
        groupRank: rankByEnrollment.get(enr.id) ?? null,
        groupSize: allGroupEnrollments.length,
        passedSubjectsCount: passedCount,
        failedSubjectsCount: failedCount,
        totalAbsences,
        areas,
      };
    });

    const singlePeriodEnr = dto.enrollmentId
      ? allGroupEnrollments.find((e) => e.id === dto.enrollmentId) ?? null
      : null;
    const periodSpec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: 'BOLETIN_PERIODO',
      educationLevel: group.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: group.id,
        issuerUserId: actor.sub,
        student: singlePeriodEnr
          ? {
              fullName: buildNaturalStudentName(singlePeriodEnr.student),
              documentType: singlePeriodEnr.student.documentType,
              documentNumber: singlePeriodEnr.student.documentNumber,
            }
          : null,
      },
    });

    let periodHistory: ModularPeriodHistoryMap | undefined;
    if (periodSpec.layoutCode === 'boletin_historico_periodos') {
      const [allYearPeriods, allYearPeriodGrades] = await Promise.all([
        prisma.academicPeriod.findMany({
          where: { academicYearId: group.academicYearId },
          orderBy: { periodNumber: 'asc' },
          select: { id: true, periodNumber: true },
        }),
        prisma.periodSubjectGrade.findMany({
          where: {
            enrollmentId: { in: targetEnrollments.map((e) => e.id) },
            academicPeriod: { academicYearId: group.academicYearId },
          },
          select: {
            enrollmentId: true,
            finalPeriodScore: true,
            academicPeriod: { select: { periodNumber: true } },
            subject: { select: { code: true } },
          },
        }),
      ]);
      const scoresByKey: Record<string, Record<number, number | null>> = {};
      for (const pg of allYearPeriodGrades) {
        const key = `${pg.enrollmentId}::${pg.subject.code}`;
        if (!scoresByKey[key]) scoresByKey[key] = {};
        scoresByKey[key][pg.academicPeriod.periodNumber] = toNum(pg.finalPeriodScore);
      }
      periodHistory = {
        periodNumbers: allYearPeriods.map((p) => p.periodNumber),
        scoresByKey,
      };
    }

    if (
      levelConfig &&
      levelConfig.evaluationMode === 'QUALITATIVE' &&
      !levelConfig.showNumericScoreOnReport
    ) {
      periodSpec.contentOptions = {
        ...periodSpec.contentOptions,
        showNumericScore: false,
      };
    }

    const stamp = await createStamp(group.academicYear.yearCode);
    const html = buildModularPeriodReportCardHtml(
      branding,
      periodSpec,
      {
        academicYear: { yearCode: group.academicYear.yearCode, name: group.academicYear.name },
        period: {
          periodNumber: period.periodNumber,
          name: period.name,
          weightPct: toNum(period.weightPct),
          status: period.status,
        },
        campus: { name: group.campus.name },
        shift: { name: group.shift.name },
        gradeLevel: { name: group.gradeLevel.name },
        group: {
          code: group.code,
          name: group.name,
          homeroomTeacherName: group.homeroomTeacher
            ? `${group.homeroomTeacher.user.firstName} ${group.homeroomTeacher.user.lastName}`.trim()
            : null,
        },
        scale: {
          name: scale.name,
          minScore: math.minScore,
          maxScore: math.maxScore,
          passingScore: math.passingScore,
          decimalPlaces: math.decimalPlaces,
          levels: displayLevels,
        },
        showIndicators:
          dto.showIndicators !== undefined
            ? dto.showIndicators
            : branding.overrides.showIndicators !== false,
        showSignatures: dto.showSignatures !== undefined ? dto.showSignatures : true,
        observations: dto.observations ?? null,
        students: studentsData,
      },
      stamp,
      periodHistory,
    );

    const singleEnr = targetEnrollments.length === 1 && dto.enrollmentId ? targetEnrollments[0] : null;
    const groupLabel = formatAcademicGroupLabel(group);
    const fnameTarget = singleEnr
      ? sanitizeFilenameSlug(singleEnr.enrollmentCode)
      : sanitizeFilenameSlug(groupLabel);

    return {
      html,
      spec: periodSpec,
      studentId: singleEnr ? singleEnr.studentId : null,
      filename: `Boletin_P${period.periodNumber}_${fnameTarget}_${group.academicYear.yearCode}.pdf`,
      metadata: {
        scope: singleEnr ? 'SINGLE_STUDENT' : 'GROUP_BATCH',
        studentsCount: studentsData.length,
        academicGroupId: group.id,
        campusId: group.campusId,
        campusName: group.campus.name,
        shiftName: group.shift.name,
        gradeName: group.gradeLevel.name,
        groupLabel,
        periodId: period.id,
        periodName: period.name,
        ...(singleEnr
          ? {
              enrollmentId: singleEnr.id,
              enrollmentCode: singleEnr.enrollmentCode,
              studentName: buildNaturalStudentName(singleEnr.student),
              studentDocumentMasked: `${singleEnr.student.documentType} ${maskDocumentNumber(singleEnr.student.documentNumber)}`,
              averageScore: studentsData[0].averageScore,
            }
          : {}),
      },
    };
  }

  // --- 4.3 Boletín / Informe Final Anual 5D ---
  private async prepareAnnualReportCard(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    let targetGroupId = dto.academicGroupId ?? null;
    if (dto.enrollmentId) {
      const enr = await prisma.enrollment.findFirst({
        where: { id: dto.enrollmentId, deletedAt: null },
        select: { academicGroupId: true },
      });
      if (!enr) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
      }
      targetGroupId = enr.academicGroupId;
    }

    if (!targetGroupId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe seleccionar un estudiante o un grupo académico.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const group = await prisma.academicGroup.findFirst({
      where: { id: targetGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: true,
        shift: true,
        gradeLevel: true,
        homeroomTeacher: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!group) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ANY');

    const [{ scale, math, levels, displayLevels }, periods, allGroupEnrollments, curriculumPlans] =
      await Promise.all([
        this.getActiveScale(),
        prisma.academicPeriod.findMany({
          where: { academicYearId: group.academicYearId },
          orderBy: { periodNumber: 'asc' },
        }),
        prisma.enrollment.findMany({
          where: {
            academicGroupId: group.id,
            academicYearId: group.academicYearId,
            status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
            deletedAt: null,
          },
          include: {
            student: {
              select: {
                id: true,
                studentCode: true,
                documentType: true,
                documentNumber: true,
                firstName: true,
                middleName: true,
                lastName: true,
                secondLastName: true,
              },
            },
          },
          orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
        }),
        prisma.curriculumPlan.findMany({
          where: { academicYearId: group.academicYearId, gradeLevelId: group.gradeLevelId },
          include: { subject: { include: { area: true } } },
        }),
      ]);

    const enrollmentIds = allGroupEnrollments.map((e) => e.id);
    if (enrollmentIds.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'El grupo no tiene estudiantes matriculados activos.',
        HttpStatus.NOT_FOUND,
      );
    }

    const [periodGrades, finalGrades] = await Promise.all([
      prisma.periodSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds },
          academicPeriod: { academicYearId: group.academicYearId },
        },
        include: {
          subject: { include: { area: true } },
          academicPeriod: { select: { id: true, weightPct: true } },
        },
      }),
      prisma.finalSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds },
          academicYearId: group.academicYearId,
        },
        include: {
          subject: { include: { area: true } },
          performanceLevel: true,
        },
      }),
    ]);

    const subjectMetaMap = new Map<
      string,
      {
        subjectId: string;
        subjectName: string;
        areaId: string;
        areaName: string;
        areaSort: number;
        weeklyHours: number;
        areaWeightPct: number;
      }
    >();

    for (const cp of curriculumPlans) {
      subjectMetaMap.set(cp.subjectId, {
        subjectId: cp.subject.id,
        subjectName: cp.subject.name,
        areaId: cp.subject.area.id,
        areaName: cp.subject.area.name,
        areaSort: cp.subject.area.sortOrder,
        weeklyHours: cp.weeklyHours,
        areaWeightPct: toNum(cp.areaWeightPct),
      });
    }
    for (const pg of periodGrades) {
      if (!subjectMetaMap.has(pg.subjectId)) {
        subjectMetaMap.set(pg.subjectId, {
          subjectId: pg.subject.id,
          subjectName: pg.subject.name,
          areaId: pg.subject.area.id,
          areaName: pg.subject.area.name,
          areaSort: pg.subject.area.sortOrder,
          weeklyHours: 1,
          areaWeightPct: 100,
        });
      }
    }

    const allSubjectsSorted = Array.from(subjectMetaMap.values()).sort(
      (a, b) => a.areaSort - b.areaSort || a.areaName.localeCompare(b.areaName) || a.subjectName.localeCompare(b.subjectName),
    );

    const buildStudentAnnual = (enr: (typeof allGroupEnrollments)[number]): AnnualReportCardStudentData => {
      const enrPgs = periodGrades.filter((g) => g.enrollmentId === enr.id);
      const enrFgs = finalGrades.filter((g) => g.enrollmentId === enr.id);
      const totalAbsences = enrPgs.reduce((acc, g) => acc + g.absencesCount, 0);

      const evaluatedFinalScores: number[] = [];
      const areaBuckets = new Map<
        string,
        {
          areaName: string;
          areaSort: number;
          weightedSum: number;
          weightSum: number;
          subjects: AnnualReportCardStudentData['areas'][number]['subjects'];
        }
      >();

      for (const sm of allSubjectsSorted) {
        const subjPgs = enrPgs.filter((g) => g.subjectId === sm.subjectId);
        const fg = enrFgs.find((f) => f.subjectId === sm.subjectId) ?? null;

        const periodScores = periods.map((p) => {
          const found = subjPgs.find((g) => g.academicPeriodId === p.id);
          return found ? toNum(found.finalPeriodScore) : null;
        });

        let accumulatedScore: number | null = fg ? toNum(fg.accumulatedScore) : null;
        let yearEndRecovery: number | null =
          fg && fg.yearEndRecovery !== null ? toNum(fg.yearEndRecovery) : null;
        let finalScore: number | null = fg ? toNum(fg.finalScore) : null;
        let isPassed: boolean | null = fg ? fg.isPassed : null;

        if (finalScore === null && subjPgs.length > 0) {
          const calc = computeAnnualSubjectScore(
            subjPgs.map((pg) => ({
              periodWeightPct: toNum(pg.academicPeriod.weightPct),
              finalPeriodScore: toNum(pg.finalPeriodScore),
            })),
            null,
            math,
          );
          accumulatedScore = calc.accumulatedScore;
          finalScore = calc.finalScore;
          isPassed = calc.isPassed;
        }

        const level =
          fg?.performanceLevel ??
          (finalScore !== null ? resolvePerformanceLevel(finalScore, levels) : null);

        if (finalScore !== null) {
          evaluatedFinalScores.push(finalScore);
        }

        const bucket = areaBuckets.get(sm.areaId) ?? {
          areaName: sm.areaName,
          areaSort: sm.areaSort,
          weightedSum: 0,
          weightSum: 0,
          subjects: [],
        };

        if (finalScore !== null) {
          const w = sm.areaWeightPct > 0 ? sm.areaWeightPct : 100;
          bucket.weightedSum += finalScore * w;
          bucket.weightSum += w;
        }

        bucket.subjects.push({
          subjectName: sm.subjectName,
          weeklyHours: sm.weeklyHours,
          areaWeightPct: sm.areaWeightPct,
          periodScores,
          accumulatedScore,
          yearEndRecovery,
          finalScore,
          performanceLabel: level?.label ?? null,
          performanceColorHex: level?.badgeColorHex ?? null,
          isPassed,
          absencesCount: subjPgs.reduce((acc, g) => acc + g.absencesCount, 0),
        });

        areaBuckets.set(sm.areaId, bucket);
      }

      const areas = Array.from(areaBuckets.values())
        .sort((a, b) => a.areaSort - b.areaSort || a.areaName.localeCompare(b.areaName))
        .map((a) => {
          const areaScore =
            a.weightSum > 0
              ? roundScore(a.weightedSum / a.weightSum, math.decimalPlaces, math.roundingMode)
              : null;
          return {
            areaName: a.areaName,
            areaScore,
            areaPassed: areaScore !== null ? areaScore >= math.passingScore - 1e-6 : null,
            subjects: a.subjects,
          };
        });

      const evaluatedAreas = areas.filter((a) => a.areaScore !== null);
      const failedAreasCount = evaluatedAreas.filter((a) => a.areaPassed === false).length;
      const generalAverage =
        evaluatedFinalScores.length > 0
          ? roundScore(
              evaluatedFinalScores.reduce((acc, v) => acc + v, 0) / evaluatedFinalScores.length,
              math.decimalPlaces,
              math.roundingMode,
            )
          : null;

      let promotionStatus: AnnualReportCardStudentData['promotionStatus'] = 'SIN_NOTAS';
      if (evaluatedAreas.length > 0) {
        if (failedAreasCount === 0) promotionStatus = 'PROMOVIBLE';
        else if (failedAreasCount <= math.maxFailedAreasToPromote)
          promotionStatus = 'EN_RIESGO_NIVELACION';
        else promotionStatus = 'NO_PROMOVIBLE';
      }

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          studentCode: enr.student.studentCode,
          documentType: enr.student.documentType,
          documentNumber: enr.student.documentNumber,
          fullName: buildNaturalStudentName(enr.student),
        },
        generalAverage,
        groupRank: null,
        groupSize: allGroupEnrollments.length,
        failedAreasCount,
        totalAbsences,
        promotionStatus,
        areas,
      };
    };

    const allAnnuals = allGroupEnrollments.map(buildStudentAnnual);
    const ranked = allAnnuals
      .filter((a) => a.generalAverage !== null)
      .sort((a, b) => (b.generalAverage ?? 0) - (a.generalAverage ?? 0));
    const rankMap = new Map<string, number>();
    let prev: number | null = null;
    let prevR = 0;
    ranked.forEach((item, idx) => {
      const r =
        prev !== null && Math.abs((item.generalAverage ?? 0) - prev) < 1e-6 ? prevR : idx + 1;
      rankMap.set(item.enrollmentId, r);
      prev = item.generalAverage;
      prevR = r;
    });

    for (const item of allAnnuals) {
      item.groupRank = rankMap.get(item.enrollmentId) ?? null;
    }

    const selectedAnnuals = dto.enrollmentId
      ? allAnnuals.filter((a) => a.enrollmentId === dto.enrollmentId)
      : allAnnuals;

    if (selectedAnnuals.length === 0) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada en el grupo.', HttpStatus.NOT_FOUND);
    }

    const singleAnnualEnr = dto.enrollmentId
      ? allGroupEnrollments.find((e) => e.id === dto.enrollmentId) ?? null
      : null;
    const annualSpec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: 'BOLETIN_ANUAL',
      educationLevel: group.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: group.id,
        issuerUserId: actor.sub,
        student: singleAnnualEnr
          ? {
              fullName: buildNaturalStudentName(singleAnnualEnr.student),
              documentType: singleAnnualEnr.student.documentType,
              documentNumber: singleAnnualEnr.student.documentNumber,
            }
          : null,
      },
    });

    const stamp = await createStamp(group.academicYear.yearCode);
    const html = buildModularAnnualReportCardHtml(
      branding,
      annualSpec,
      {
        academicYear: { yearCode: group.academicYear.yearCode, name: group.academicYear.name },
        periods: periods.map((p) => ({
          id: p.id,
          periodNumber: p.periodNumber,
          name: p.name,
          weightPct: toNum(p.weightPct),
        })),
        campus: { name: group.campus.name },
        shift: { name: group.shift.name },
        gradeLevel: { name: group.gradeLevel.name },
        group: {
          code: group.code,
          name: group.name,
          homeroomTeacherName: group.homeroomTeacher
            ? `${group.homeroomTeacher.user.firstName} ${group.homeroomTeacher.user.lastName}`.trim()
            : null,
        },
        scale: {
          name: scale.name,
          minScore: math.minScore,
          maxScore: math.maxScore,
          passingScore: math.passingScore,
          decimalPlaces: math.decimalPlaces,
          maxFailedAreasToPromote: math.maxFailedAreasToPromote,
          levels: displayLevels,
        },
        showSignatures: dto.showSignatures !== undefined ? dto.showSignatures : true,
        observations: dto.observations ?? null,
        students: selectedAnnuals,
      },
      stamp,
    );

    const singleEnr =
      dto.enrollmentId
        ? allGroupEnrollments.find((e) => e.id === dto.enrollmentId) ?? null
        : null;
    const groupLabel = formatAcademicGroupLabel(group);
    const fnameTarget = singleEnr
      ? sanitizeFilenameSlug(singleEnr.enrollmentCode)
      : sanitizeFilenameSlug(groupLabel);

    return {
      html,
      spec: annualSpec,
      studentId: singleEnr ? singleEnr.studentId : null,
      filename: `Informe_Final_Anual_${fnameTarget}_${group.academicYear.yearCode}.pdf`,
      metadata: {
        scope: singleEnr ? 'SINGLE_STUDENT' : 'GROUP_BATCH',
        studentsCount: selectedAnnuals.length,
        academicGroupId: group.id,
        campusId: group.campusId,
        campusName: group.campus.name,
        shiftName: group.shift.name,
        gradeName: group.gradeLevel.name,
        groupLabel,
        ...(singleEnr
          ? {
              enrollmentId: singleEnr.id,
              enrollmentCode: singleEnr.enrollmentCode,
              studentName: buildNaturalStudentName(singleEnr.student),
              studentDocumentMasked: `${singleEnr.student.documentType} ${maskDocumentNumber(singleEnr.student.documentNumber)}`,
              generalAverage: selectedAnnuals[0].generalAverage,
              promotionStatus: selectedAnnuals[0].promotionStatus,
            }
          : {}),
      },
    };
  }

  // --- 4.4 Certificados Oficiales con QR ---
  private async prepareCertificate(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const kind = dto.documentKind as
      | 'CERTIFICADO_ESTUDIO'
      | 'CERTIFICADO_NOTAS'
      | 'CERTIFICADO_MATRICULA';

    const enrollment = dto.enrollmentId
      ? await prisma.enrollment.findFirst({
          where: { id: dto.enrollmentId, deletedAt: null },
          include: {
            academicYear: true,
            academicGroup: { include: { campus: true, shift: true, gradeLevel: true } },
            student: {
              include: {
                guardians: {
                  where: { isPrimaryGuardian: true },
                  include: { guardian: true },
                  take: 1,
                },
              },
            },
          },
        })
      : await prisma.enrollment.findFirst({
          where: {
            studentId: dto.studentId,
            ...(dto.academicYearId ? { academicYearId: dto.academicYearId } : {}),
            deletedAt: null,
          },
          include: {
            academicYear: true,
            academicGroup: { include: { campus: true, shift: true, gradeLevel: true } },
            student: {
              include: {
                guardians: {
                  where: { isPrimaryGuardian: true },
                  include: { guardian: true },
                  take: 1,
                },
              },
            },
          },
          orderBy: [{ academicYear: { yearCode: 'desc' } }, { enrolledAt: 'desc' }],
        });

    if (!enrollment) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró una matrícula válida para el estudiante seleccionado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertCampusAccess(actor.sub, enrollment.academicGroup.campusId);
    await this.abacService.assertCoordinatorGroupAccess(
      actor,
      enrollment.academicGroupId,
      enrollment.academicYearId,
      'ANY',
    );

    let scaleDisplay:
      | {
          name: string;
          minScore: number;
          maxScore: number;
          passingScore: number;
          decimalPlaces: number;
          levels: ScaleLevelDisplay[];
        }
      | undefined;
    let gradesRows:
      | Array<{
          areaName: string;
          subjectName: string;
          weeklyHours: number;
          finalScore: number | null;
          performanceLabel: string | null;
          isPassed: boolean | null;
        }>
      | undefined;
    let generalAverage: number | null = null;
    let promotionStatus: string | null = null;

    if (kind === 'CERTIFICADO_NOTAS') {
      const [{ scale, math, levels, displayLevels }, curriculumPlans, periodGrades, finalGrades] =
        await Promise.all([
          this.getActiveScale(),
          prisma.curriculumPlan.findMany({
            where: {
              academicYearId: enrollment.academicYearId,
              gradeLevelId: enrollment.academicGroup.gradeLevelId,
            },
            include: { subject: { include: { area: true } } },
          }),
          prisma.periodSubjectGrade.findMany({
            where: {
              enrollmentId: enrollment.id,
              academicPeriod: { academicYearId: enrollment.academicYearId },
            },
            include: {
              subject: { include: { area: true } },
              academicPeriod: { select: { weightPct: true } },
            },
          }),
          prisma.finalSubjectGrade.findMany({
            where: {
              enrollmentId: enrollment.id,
              academicYearId: enrollment.academicYearId,
            },
            include: {
              subject: { include: { area: true } },
              performanceLevel: true,
            },
          }),
        ]);

      scaleDisplay = {
        name: scale.name,
        minScore: math.minScore,
        maxScore: math.maxScore,
        passingScore: math.passingScore,
        decimalPlaces: math.decimalPlaces,
        levels: displayLevels,
      };

      const subjMap = new Map<
        string,
        { areaName: string; areaSort: number; subjectName: string; weeklyHours: number }
      >();
      for (const cp of curriculumPlans) {
        subjMap.set(cp.subjectId, {
          areaName: cp.subject.area.name,
          areaSort: cp.subject.area.sortOrder,
          subjectName: cp.subject.name,
          weeklyHours: cp.weeklyHours,
        });
      }
      for (const pg of periodGrades) {
        if (!subjMap.has(pg.subjectId)) {
          subjMap.set(pg.subjectId, {
            areaName: pg.subject.area.name,
            areaSort: pg.subject.area.sortOrder,
            subjectName: pg.subject.name,
            weeklyHours: 1,
          });
        }
      }

      const sortedSubjects = Array.from(subjMap.entries()).sort(
        (a, b) =>
          a[1].areaSort - b[1].areaSort ||
          a[1].areaName.localeCompare(b[1].areaName) ||
          a[1].subjectName.localeCompare(b[1].subjectName),
      );

      const evaluated: number[] = [];
      let failedCount = 0;

      gradesRows = sortedSubjects.map(([subjId, metaSubj]) => {
        const fg = finalGrades.find((f) => f.subjectId === subjId) ?? null;
        const pgs = periodGrades.filter((p) => p.subjectId === subjId);

        let finalScore: number | null = fg ? toNum(fg.finalScore) : null;
        let isPassed: boolean | null = fg ? fg.isPassed : null;

        if (finalScore === null && pgs.length > 0) {
          const calc = computeAnnualSubjectScore(
            pgs.map((pg) => ({
              periodWeightPct: toNum(pg.academicPeriod.weightPct),
              finalPeriodScore: toNum(pg.finalPeriodScore),
            })),
            null,
            math,
          );
          finalScore = calc.finalScore;
          isPassed = calc.isPassed;
        }

        const level =
          fg?.performanceLevel ??
          (finalScore !== null ? resolvePerformanceLevel(finalScore, levels) : null);

        if (finalScore !== null) {
          evaluated.push(finalScore);
          if (isPassed === false) failedCount += 1;
        }

        return {
          areaName: metaSubj.areaName,
          subjectName: metaSubj.subjectName,
          weeklyHours: metaSubj.weeklyHours,
          finalScore,
          performanceLabel: level?.label ?? null,
          isPassed,
        };
      });

      if (evaluated.length > 0) {
        generalAverage = roundScore(
          evaluated.reduce((acc, v) => acc + v, 0) / evaluated.length,
          math.decimalPlaces,
          math.roundingMode,
        );
        promotionStatus =
          failedCount === 0
            ? 'APROBADO / PROMOVIBLE'
            : failedCount <= math.maxFailedAreasToPromote
              ? 'PENDIENTE NIVELACIÓN'
              : 'NO PROMOVIDO';
      }
    }

    const stamp = await createStamp(enrollment.academicYear.yearCode);
    const studentFullName = buildNaturalStudentName(enrollment.student);
    const primaryGuardian = enrollment.student.guardians[0]?.guardian ?? null;
    const statusCatalog = await prisma.enrollmentStatusCatalog.findUnique({
      where: { code: enrollment.status },
      select: { certificateLabel: true },
    });
    const enrollmentCertificateLabel =
      statusCatalog?.certificateLabel || getEnrollmentCertificateLabel(enrollment.status);

    const certSpec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: kind,
      educationLevel: enrollment.academicGroup.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: enrollment.academicGroupId,
        issuerUserId: actor.sub,
        student: {
          fullName: studentFullName,
          documentType: enrollment.student.documentType,
          documentNumber: enrollment.student.documentNumber,
        },
        primaryGuardian: primaryGuardian
          ? {
              fullName: `${primaryGuardian.firstName} ${primaryGuardian.lastName}`.trim(),
            }
          : null,
      },
    });

    const html = buildModularCertificateHtml(
      branding,
      certSpec,
      {
        kind,
        enrollmentCode: enrollment.enrollmentCode,
        enrollmentStatus: enrollment.status,
        enrollmentCertificateLabel,
        enrolledAt: enrollment.enrolledAt,
        academicYear: {
          yearCode: enrollment.academicYear.yearCode,
          name: enrollment.academicYear.name,
          isClosed: enrollment.academicYear.isClosed,
        },
        campus: { name: enrollment.academicGroup.campus.name },
        shift: { name: enrollment.academicGroup.shift.name },
        gradeLevel: {
          name: enrollment.academicGroup.gradeLevel.name,
          educationLevel: enrollment.academicGroup.gradeLevel.educationLevel,
        },
        group: {
          code: enrollment.academicGroup.code,
          name: enrollment.academicGroup.name,
        },
        student: {
          studentCode: enrollment.student.studentCode,
          documentType: enrollment.student.documentType,
          documentNumber: enrollment.student.documentNumber,
          fullName: studentFullName,
        },
        primaryGuardianName: primaryGuardian
          ? `${primaryGuardian.firstName} ${primaryGuardian.lastName}`.trim()
          : null,
        purpose: dto.purpose ?? null,
        observations: dto.observations ?? null,
        scale: scaleDisplay,
        gradesRows,
        generalAverage,
        promotionStatus,
      },
      stamp,
    );

    const groupLabel = formatAcademicGroupLabel(enrollment.academicGroup);
    return {
      html,
      spec: certSpec,
      studentId: enrollment.studentId,
      filename: `${kind}_${sanitizeFilenameSlug(enrollment.student.documentNumber)}_${enrollment.academicYear.yearCode}.pdf`,
      metadata: {
        enrollmentId: enrollment.id,
        enrollmentCode: enrollment.enrollmentCode,
        enrollmentStatus: enrollment.status,
        enrollmentCertificateLabel,
        studentName: studentFullName,
        studentDocumentMasked: `${enrollment.student.documentType} ${maskDocumentNumber(enrollment.student.documentNumber)}`,
        campusId: enrollment.academicGroup.campusId,
        campusName: enrollment.academicGroup.campus.name,
        shiftName: enrollment.academicGroup.shift.name,
        gradeName: enrollment.academicGroup.gradeLevel.name,
        groupLabel,
        purpose: dto.purpose ?? null,
        ...(generalAverage !== null ? { generalAverage, promotionStatus } : {}),
      },
    };
  }

  // --- 4.5 Planilla de Calificaciones 5D ---
  private async prepareGradesRoster(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const { group, teacherAssignment } = await this.abacService.assertTeacherLoadAccess(
      actor,
      dto.academicGroupId!,
      dto.subjectId!,
      'read',
    );

    const excludedEnrollmentIds = dto.academicPeriodId
      ? await getExcludedEnrollmentIdsForPeriod(prisma, dto.academicPeriodId)
      : new Set<string>();

    const [period, subject, { math }, enrollments] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      prisma.subject.findFirst({
        where: { id: dto.subjectId, deletedAt: null },
        include: { area: true },
      }),
      this.getActiveScale(),
      prisma.enrollment.findMany({
        where: {
          academicGroupId: group.id,
          academicYearId: group.academicYearId,
          status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
          deletedAt: null,
          ...(excludedEnrollmentIds.size > 0
            ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
            : {}),
        },
        include: {
          student: {
            select: {
              studentCode: true,
              documentNumber: true,
              firstName: true,
              middleName: true,
              lastName: true,
              secondLastName: true,
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
    ]);

    if (!period || !subject) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo o asignatura no encontrados para generar la planilla.',
        HttpStatus.NOT_FOUND,
      );
    }

    const enrollmentIds = enrollments.map((e) => e.id);
    const [activities, periodGrades] = await Promise.all([
      teacherAssignment
        ? prisma.gradeActivity.findMany({
            where: {
              teacherAssignmentId: teacherAssignment.id,
              academicPeriodId: period.id,
              deletedAt: null,
            },
            include: { evaluationComponent: { select: { code: true, weightPct: true } } },
            orderBy: [{ evaluationComponent: { sortOrder: 'asc' } }, { orderIndex: 'asc' }, { createdAt: 'asc' }],
          })
        : Promise.resolve([]),
      prisma.periodSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          subjectId: subject.id,
          academicPeriodId: period.id,
        },
        include: { performanceLevel: true },
      }),
    ]);

    const activityIds = activities.map((a) => a.id);
    const activityScores =
      activityIds.length > 0 && enrollmentIds.length > 0
        ? await prisma.activityScore.findMany({
            where: { activityId: { in: activityIds }, enrollmentId: { in: enrollmentIds } },
          })
        : [];

    const gradeByEnr = new Map(periodGrades.map((g) => [g.enrollmentId, g]));
    const scoreMap = new Map<string, number>();
    for (const s of activityScores) {
      scoreMap.set(`${s.enrollmentId}|${s.activityId}`, toNum(s.score));
    }

    const rows = enrollments.map((enr, idx) => {
      const g = gradeByEnr.get(enr.id) ?? null;
      const actScoresObj: Record<string, number | null> = {};
      for (const act of activities) {
        const val = scoreMap.get(`${enr.id}|${act.id}`);
        actScoresObj[act.id] = val !== undefined ? val : null;
      }
      return {
        index: idx + 1,
        studentCode: enr.student.studentCode,
        documentNumber: enr.student.documentNumber,
        fullName: buildAlphabeticalStudentName(enr.student),
        activityScores: actScoresObj,
        numericScore: g ? toNum(g.numericScore) : null,
        recoveryScore: g && g.recoveryScore !== null ? toNum(g.recoveryScore) : null,
        finalPeriodScore: g ? toNum(g.finalPeriodScore) : null,
        performanceCode: g?.performanceLevel?.code ?? null,
        absencesCount: g?.absencesCount ?? 0,
      };
    });

    const teacherName = teacherAssignment?.teacher
      ? `${teacherAssignment.teacher.user.firstName} ${teacherAssignment.teacher.user.lastName}`.trim()
      : null;

    const gradesSpec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: 'PLANILLA_NOTAS',
      educationLevel: group.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: group.id,
        subjectTeacherUserId: teacherAssignment?.teacher?.userId ?? null,
        issuerUserId: actor.sub,
      },
    });

    const stamp = await createStamp(group.academicYear.yearCode);
    const html = buildModularGradesRosterHtml(
      branding,
      gradesSpec,
      {
        academicYear: { yearCode: group.academicYear.yearCode, name: group.academicYear.name },
        period: {
          periodNumber: period.periodNumber,
          name: period.name,
          weightPct: toNum(period.weightPct),
          status: period.status,
        },
        campus: { name: group.campus.name },
        shift: { name: group.shift.name },
        gradeLevel: { name: group.gradeLevel.name },
        group: { code: group.code, name: group.name },
        subject: { code: subject.code, name: subject.name, areaName: subject.area.name },
        teacherName,
        scale: {
          minScore: math.minScore,
          maxScore: math.maxScore,
          passingScore: math.passingScore,
          decimalPlaces: math.decimalPlaces,
        },
        activities: activities.map((a) => ({
          id: a.id,
          title: a.evaluationComponent
            ? `[${a.evaluationComponent.code} ${toNum(a.evaluationComponent.weightPct)}%] ${a.title}`
            : a.title,
          weightPct: toNum(a.weightPct),
        })),
        rows,
        includeBlankRows: dto.includeBlankRows ?? 0,
      },
      stamp,
    );

    const groupLabel = formatAcademicGroupLabel(group);
    return {
      html,
      spec: gradesSpec,
      filename: `Planilla_Notas_${sanitizeFilenameSlug(subject.code)}_${sanitizeFilenameSlug(groupLabel)}_P${period.periodNumber}.pdf`,
      metadata: {
        academicGroupId: group.id,
        campusId: group.campusId,
        campusName: group.campus.name,
        shiftName: group.shift.name,
        gradeName: group.gradeLevel.name,
        groupLabel,
        subjectId: subject.id,
        subjectName: subject.name,
        periodId: period.id,
        periodName: period.name,
        studentsCount: rows.length,
        teacherName,
      },
    };
  }

  // --- 4.6 Planilla de Asistencia ---
  private async prepareAttendanceRoster(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const { group } = await this.abacService.assertAttendanceAccess(
      actor,
      dto.academicGroupId!,
      dto.subjectId ?? null,
      'read',
    );

    const excludedEnrollmentIds = dto.academicPeriodId
      ? await getExcludedEnrollmentIdsForPeriod(prisma, dto.academicPeriodId)
      : new Set<string>();

    const [period, subject, fullGroup, enrollments] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      dto.subjectId
        ? prisma.subject.findFirst({ where: { id: dto.subjectId, deletedAt: null } })
        : Promise.resolve(null),
      prisma.academicGroup.findUnique({
        where: { id: group.id },
        include: {
          homeroomTeacher: { include: { user: { select: { firstName: true, lastName: true } } } },
        },
      }),
      prisma.enrollment.findMany({
        where: {
          academicGroupId: group.id,
          academicYearId: group.academicYearId,
          status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
          deletedAt: null,
          ...(excludedEnrollmentIds.size > 0
            ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
            : {}),
        },
        include: {
          student: {
            select: {
              studentCode: true,
              documentNumber: true,
              firstName: true,
              middleName: true,
              lastName: true,
              secondLastName: true,
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
    ]);

    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    const records = await prisma.attendanceRecord.findMany({
      where: {
        academicGroupId: group.id,
        academicPeriodId: period.id,
        subjectId: dto.subjectId ?? null,
      },
      select: { enrollmentId: true, status: true },
    });

    const statsByEnr = new Map<
      string,
      { present: number; absent: number; late: number; excused: number }
    >();
    for (const r of records) {
      const s = statsByEnr.get(r.enrollmentId) ?? { present: 0, absent: 0, late: 0, excused: 0 };
      if (r.status === 'PRESENT') s.present += 1;
      else if (r.status === 'ABSENT') s.absent += 1;
      else if (r.status === 'LATE') s.late += 1;
      else if (r.status === 'EXCUSED') s.excused += 1;
      statsByEnr.set(r.enrollmentId, s);
    }

    const assignment = dto.subjectId
      ? await prisma.teacherAssignment.findFirst({
          where: { academicGroupId: group.id, subjectId: dto.subjectId, isActive: true },
          include: { teacher: { include: { user: { select: { firstName: true, lastName: true } } } } },
        })
      : null;

    const teacherName = assignment?.teacher
      ? `${assignment.teacher.user.firstName} ${assignment.teacher.user.lastName}`.trim()
      : null;
    const homeroomName = fullGroup?.homeroomTeacher
      ? `${fullGroup.homeroomTeacher.user.firstName} ${fullGroup.homeroomTeacher.user.lastName}`.trim()
      : null;

    const rows = enrollments.map((enr, idx) => {
      const st = statsByEnr.get(enr.id) ?? { present: 0, absent: 0, late: 0, excused: 0 };
      return {
        index: idx + 1,
        studentCode: enr.student.studentCode,
        documentNumber: enr.student.documentNumber,
        fullName: buildAlphabeticalStudentName(enr.student),
        presentCount: st.present,
        absentCount: st.absent,
        lateCount: st.late,
        excusedCount: st.excused,
      };
    });

    const attSpec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: 'PLANILLA_ASISTENCIA',
      educationLevel: group.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: group.id,
        issuerUserId: actor.sub,
      },
    });

    const stamp = await createStamp(group.academicYear.yearCode);
    const html = buildModularAttendanceRosterHtml(
      branding,
      attSpec,
      {
        academicYear: { yearCode: group.academicYear.yearCode, name: group.academicYear.name },
        period: {
          periodNumber: period.periodNumber,
          name: period.name,
          startsAt: period.startsAt,
          endsAt: period.endsAt,
        },
        campus: { name: group.campus.name },
        shift: { name: group.shift.name },
        gradeLevel: { name: group.gradeLevel.name },
        group: { code: group.code, name: group.name, homeroomTeacherName: homeroomName },
        subjectName: subject?.name ?? null,
        teacherName,
        rows,
        includeBlankRows: dto.includeBlankRows ?? 0,
      },
      stamp,
    );

    const groupLabel = formatAcademicGroupLabel(group);
    return {
      html,
      spec: attSpec,
      filename: `Planilla_Asistencia_${sanitizeFilenameSlug(groupLabel)}_P${period.periodNumber}.pdf`,
      metadata: {
        academicGroupId: group.id,
        campusId: group.campusId,
        campusName: group.campus.name,
        shiftName: group.shift.name,
        gradeName: group.gradeLevel.name,
        groupLabel,
        subjectId: subject?.id ?? null,
        subjectName: subject?.name ?? 'Asistencia Diaria General',
        periodId: period.id,
        periodName: period.name,
        studentsCount: rows.length,
      },
    };
  }

  // --- 4.7 Lista Oficial de Estudiantes ---
  private async prepareStudentList(
    dto: GenerateDocumentInput,
    actor: TenantAccessJwtPayload,
    branding: DocumentBrandingContext,
    createStamp: (yearCode: number) => Promise<{
      verificationCode: string;
      verifyUrl: string;
      qrSvg: string;
      issuedAt: Date;
    }>,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: dto.academicGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: true,
        shift: true,
        gradeLevel: true,
        homeroomTeacher: { include: { user: { select: { firstName: true, lastName: true } } } },
      },
    });
    if (!group) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ANY');

    // ABAC-01 para docentes
    if (!this.isGlobalIssuer(actor)) {
      const tp = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!tp || !tp.isActive) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No posees perfil docente activo para generar listas de grupo (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
      const isHomeroom = group.homeroomTeacherId === tp.id;
      if (!isHomeroom) {
        const teaches = await prisma.teacherAssignment.findFirst({
          where: { teacherId: tp.id, academicGroupId: group.id, isActive: true },
          select: { id: true },
        });
        if (!teaches) {
          throw new DomainException(
            ErrorCode.FORBIDDEN_TEACHER_LOAD,
            'Solo puedes descargar la lista oficial de grupos en tu carga académica o dirección de grupo (ABAC-01).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const excludedEnrollmentIds = dto.academicPeriodId
      ? await getExcludedEnrollmentIdsForPeriod(prisma, dto.academicPeriodId)
      : new Set<string>();

    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicGroupId: group.id,
        academicYearId: group.academicYearId,
        status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
        deletedAt: null,
        ...(excludedEnrollmentIds.size > 0
          ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
          : {}),
      },
      include: {
        student: {
          include: {
            guardians: {
              where: { isPrimaryGuardian: true },
              include: { guardian: true },
              take: 1,
            },
          },
        },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    const rows = enrollments.map((enr, idx) => {
      const g = enr.student.guardians[0]?.guardian ?? null;
      return {
        index: idx + 1,
        studentCode: enr.student.studentCode,
        documentType: enr.student.documentType,
        documentNumber: enr.student.documentNumber,
        fullName: buildAlphabeticalStudentName(enr.student),
        biologicalSex: enr.student.biologicalSex,
        birthDate: enr.student.birthDate,
        status: enr.status,
        guardianName: g ? `${g.firstName} ${g.lastName}`.trim() : null,
        guardianPhone: g?.phone ?? null,
      };
    });

    const homeroomName = group.homeroomTeacher
      ? `${group.homeroomTeacher.user.firstName} ${group.homeroomTeacher.user.lastName}`.trim()
      : null;

    const listSpec = await this.templateStudio.resolveEffectiveSpec({
      documentKind: 'LISTA_ESTUDIANTES',
      educationLevel: group.gradeLevel.educationLevel,
      packageCodeOverride: dto.packageCode,
      actors: {
        academicGroupId: group.id,
        issuerUserId: actor.sub,
      },
    });

    const stamp = await createStamp(group.academicYear.yearCode);
    const html = buildModularStudentListHtml(
      branding,
      listSpec,
      {
        academicYear: { yearCode: group.academicYear.yearCode, name: group.academicYear.name },
        campus: { name: group.campus.name },
        shift: { name: group.shift.name },
        gradeLevel: { name: group.gradeLevel.name },
        group: {
          code: group.code,
          name: group.name,
          homeroomTeacherName: homeroomName,
          maxCapacity: group.maxCapacity,
        },
        rows,
        includeBlankRows: dto.includeBlankRows ?? 0,
      },
      stamp,
    );

    const groupLabel = formatAcademicGroupLabel(group);
    return {
      html,
      spec: listSpec,
      filename: `Lista_Estudiantes_${sanitizeFilenameSlug(groupLabel)}_${group.academicYear.yearCode}.pdf`,
      metadata: {
        academicGroupId: group.id,
        campusId: group.campusId,
        campusName: group.campus.name,
        shiftName: group.shift.name,
        gradeName: group.gradeLevel.name,
        groupLabel,
        studentsCount: rows.length,
      },
    };
  }

  // ===========================================================================
  // 5. HISTORIAL (doc_emitidos), DESCARGA CON VERIFICACIÓN SHA-256 Y ANULACIÓN
  // ===========================================================================

  async listIssuedDocuments(
    query: {
      documentKind?: string;
      academicYearCode?: string;
      status?: string;
      studentId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const isGlobal = this.isGlobalIssuer(actor);
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ANY'),
    ]);

    const parsedYear = query.academicYearCode ? Number(query.academicYearCode) : undefined;
    const rows = await prisma.issuedDocument.findMany({
      where: {
        ...(query.documentKind ? { documentKind: query.documentKind } : {}),
        ...(parsedYear && !Number.isNaN(parsedYear) ? { academicYearCode: parsedYear } : {}),
        ...(query.studentId ? { studentId: query.studentId } : {}),
        ...(query.status === 'VALID'
          ? { revokedAt: null }
          : query.status === 'REVOKED'
            ? { revokedAt: { not: null } }
            : {}),
        ...(!isGlobal ? { issuedById: actor.sub } : {}),
      },
      include: {
        file: { select: { id: true, originalFilename: true, sizeBytes: true } },
        student: {
          select: {
            id: true,
            studentCode: true,
            documentType: true,
            documentNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
          },
        },
        issuedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 300,
    });

    const filtered =
      allowedCampuses !== null
        ? rows.filter((r) => {
            const meta = (r.metadataJson ?? {}) as Record<string, unknown>;
            const campusId = typeof meta.campusId === 'string' ? meta.campusId : null;
            return !campusId || allowedCampuses.includes(campusId);
          })
        : rows;

    return filtered.map((r) => {
      const meta = (r.metadataJson ?? {}) as Record<string, unknown>;
      const customCertLabel =
        typeof meta.certificateTemplateName === 'string' && meta.certificateTemplateName.trim()
          ? meta.certificateTemplateName.trim()
          : null;
      return {
        id: r.id,
        documentKind: r.documentKind,
        documentKindLabel:
          customCertLabel ??
          DOCUMENT_KIND_LABELS[r.documentKind as DocumentKindCode] ??
          r.documentKind,
        consecutiveYear: r.consecutiveYear ?? null,
        consecutiveNumber: r.consecutiveNumber ?? null,
        verificationCode: r.verificationCode,
        academicYearCode: r.academicYearCode,
        sha256Checksum: r.sha256Checksum,
        issuedAt: r.issuedAt.toISOString(),
        revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
        status: r.revokedAt ? ('REVOKED' as const) : ('VALID' as const),
        filename: r.file.originalFilename,
        sizeBytes: r.file.sizeBytes,
        downloadUrl: `/api/documents/${r.id}/download`,
        previewUrl: `/api/documents/${r.id}/download?inline=1`,
        student: r.student
          ? {
              id: r.student.id,
              studentCode: r.student.studentCode,
              documentType: r.student.documentType,
              documentNumber: r.student.documentNumber,
              fullName: buildNaturalStudentName(r.student),
            }
          : null,
        issuedBy: r.issuedBy
          ? {
              id: r.issuedBy.id,
              email: r.issuedBy.email,
              fullName: `${r.issuedBy.firstName} ${r.issuedBy.lastName}`.trim(),
            }
          : null,
        metadata: meta,
      };
    });
  }

  async getIssuedDocumentBinary(id: string, actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const doc = await prisma.issuedDocument.findUnique({
      where: { id },
      include: { file: true },
    });

    if (!doc) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Documento emitido no encontrado.', HttpStatus.NOT_FOUND);
    }

    const isGlobal = this.isGlobalIssuer(actor);
    if (isGlobal) {
      const meta = (doc.metadataJson ?? {}) as Record<string, unknown>;
      if (typeof meta.campusId === 'string') {
        await this.abacService.assertCampusAccess(actor.sub, meta.campusId);
      }
    } else if (actor.permissions.includes('documents:generate')) {
      if (doc.issuedById !== actor.sub) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'Solo puedes descargar documentos emitidos por tu propia cuenta.',
          HttpStatus.FORBIDDEN,
        );
      }
    } else if (actor.permissions.includes('documents:read_own')) {
      const ownStudent = await prisma.student.findUnique({
        where: { userId: actor.sub },
        select: { id: true },
      });
      const guardian = await prisma.guardian.findUnique({
        where: { userId: actor.sub },
        include: { students: { select: { studentId: true } } },
      });
      const allowedStudentIds = new Set<string>([
        ...(ownStudent ? [ownStudent.id] : []),
        ...(guardian ? guardian.students.map((s) => s.studentId) : []),
      ]);
      if (!doc.studentId || !allowedStudentIds.has(doc.studentId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_FAMILY_SCOPE,
          'No tienes permiso para acceder a este documento.',
          HttpStatus.FORBIDDEN,
        );
      }
    } else {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Permisos insuficientes para descargar este documento.',
        HttpStatus.FORBIDDEN,
      );
    }

    const buffer = await this.storageService.readTenantFile(doc.file.storageKey);
    const computedSha = createHash('sha256').update(buffer).digest('hex');
    if (computedSha !== doc.sha256Checksum) {
      throw new DomainException(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Alerta de integridad: la huella SHA-256 del archivo almacenado no coincide con el registro emitido.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return {
      buffer,
      filename: doc.file.originalFilename,
      verificationCode: doc.verificationCode,
      sha256Checksum: doc.sha256Checksum,
    };
  }

  async revokeIssuedDocument(
    id: string,
    dto: RevokeDocumentInput,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    if (!this.isGlobalIssuer(actor)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Solo Administración, Coordinación Académica o Secretaría pueden anular documentos oficiales.',
        HttpStatus.FORBIDDEN,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const doc = await prisma.issuedDocument.findUnique({ where: { id } });
    if (!doc) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Documento emitido no encontrado.', HttpStatus.NOT_FOUND);
    }

    const docMeta = (doc.metadataJson ?? {}) as Record<string, unknown>;
    if (typeof docMeta.campusId === 'string') {
      await this.abacService.assertCampusAccess(actor.sub, docMeta.campusId);
    }

    if (doc.revokedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Este documento ya se encontraba anulado.',
        HttpStatus.CONFLICT,
      );
    }

    const revokedAt = new Date();
    const nextMeta = {
      ...docMeta,
      revocation: {
        reason: dto.reason,
        revokedById: actor.sub,
        revokedByEmail: actor.email,
        revokedAt: revokedAt.toISOString(),
      },
    };

    const updated = await prisma.issuedDocument.update({
      where: { id },
      data: {
        revokedAt,
        metadataJson: nextMeta as TenantPrisma.InputJsonValue,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'DOCUMENT_PDF_REVOKED',
      entityType: 'IssuedDocument',
      entityId: updated.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        verificationCode: updated.verificationCode,
        revokedAt: revokedAt.toISOString(),
        reason: dto.reason,
      },
    });

    return {
      id: updated.id,
      verificationCode: updated.verificationCode,
      status: 'REVOKED' as const,
      revokedAt: revokedAt.toISOString(),
      reason: dto.reason,
    };
  }

  // ===========================================================================
  // 6. VERIFICACIÓN PÚBLICA QR (GET /api/public/verify-document/:code)
  // ===========================================================================

  async verifyPublicDocument(rawCode: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const normalizedCode = (rawCode || '').trim().toUpperCase();

    const [schoolConfig, mainCampus] = await Promise.all([
      prisma.schoolConfig.findFirst({
        include: {
          rectorUser: { select: { firstName: true, lastName: true } },
          secretaryUser: { select: { firstName: true, lastName: true } },
        },
      }),
      prisma.campus.findFirst({
        where: { deletedAt: null, isMain: true },
        select: { cityName: true, departmentName: true, address: true, phone: true },
      }),
    ]);

    const institution = {
      officialName: schoolConfig?.officialName ?? tenant.name,
      shortName: schoolConfig?.shortName ?? tenant.name,
      daneCode: schoolConfig?.daneCode ?? null,
      nit: schoolConfig?.nit ?? null,
      approvalResolution: schoolConfig?.approvalResolution ?? null,
      cityName: mainCampus?.cityName || schoolConfig?.cityName || null,
      departmentName: mainCampus?.departmentName || schoolConfig?.departmentName || null,
      logoUrl: schoolConfig?.logoFileId ? `/api/public/assets/${schoolConfig.logoFileId}` : null,
      rectorName: schoolConfig?.rectorUser
        ? `${schoolConfig.rectorUser.firstName} ${schoolConfig.rectorUser.lastName}`.trim()
        : schoolConfig?.rectorName ?? null,
      secretaryName: schoolConfig?.secretaryUser
        ? `${schoolConfig.secretaryUser.firstName} ${schoolConfig.secretaryUser.lastName}`.trim()
        : schoolConfig?.secretaryName ?? null,
    };

    if (!normalizedCode || normalizedCode.length < 6) {
      return {
        found: false,
        status: 'NOT_FOUND' as const,
        verificationCode: normalizedCode,
        institution,
      };
    }

    const doc = await prisma.issuedDocument.findUnique({
      where: { verificationCode: normalizedCode },
      include: {
        file: { select: { storageKey: true, originalFilename: true, sizeBytes: true, sha256Checksum: true } },
        student: {
          select: {
            studentCode: true,
            documentType: true,
            documentNumber: true,
            firstName: true,
            middleName: true,
            lastName: true,
            secondLastName: true,
          },
        },
      },
    });

    if (!doc) {
      return {
        found: false,
        status: 'NOT_FOUND' as const,
        verificationCode: normalizedCode,
        institution,
      };
    }

    let fileIntegrityVerified = false;
    try {
      const buf = await this.storageService.readTenantFile(doc.file.storageKey);
      const computed = createHash('sha256').update(buf).digest('hex');
      fileIntegrityVerified = computed === doc.sha256Checksum && computed === doc.file.sha256Checksum;
    } catch {
      fileIntegrityVerified = false;
    }

    const meta = (doc.metadataJson ?? {}) as Record<string, unknown>;
    const revocation = (meta.revocation ?? null) as { reason?: string; revokedAt?: string } | null;
    const customCertLabel =
      typeof meta.certificateTemplateName === 'string' && meta.certificateTemplateName.trim()
        ? meta.certificateTemplateName.trim()
        : null;

    return {
      found: true,
      status: doc.revokedAt ? ('REVOKED' as const) : ('VALID' as const),
      verificationCode: doc.verificationCode,
      consecutiveYear: doc.consecutiveYear ?? null,
      consecutiveNumber: doc.consecutiveNumber ?? null,
      documentKind: doc.documentKind,
      documentKindLabel:
        customCertLabel ??
        DOCUMENT_KIND_LABELS[doc.documentKind as DocumentKindCode] ??
        doc.documentKind,
      academicYearCode: doc.academicYearCode,
      issuedAt: doc.issuedAt.toISOString(),
      revokedAt: doc.revokedAt ? doc.revokedAt.toISOString() : null,
      revocationReason: revocation?.reason ?? null,
      sha256Checksum: doc.sha256Checksum,
      fileIntegrityVerified,
      filename: doc.file.originalFilename,
      sizeBytes: doc.file.sizeBytes,
      institution,
      summary: {
        studentName: doc.student
          ? buildNaturalStudentName(doc.student)
          : typeof meta.studentName === 'string'
            ? meta.studentName
            : null,
        studentDocumentMasked: doc.student
          ? `${doc.student.documentType} ${maskDocumentNumber(doc.student.documentNumber)}`
          : typeof meta.studentDocumentMasked === 'string'
            ? meta.studentDocumentMasked
            : null,
        enrollmentCode: typeof meta.enrollmentCode === 'string' ? meta.enrollmentCode : null,
        campusName: typeof meta.campusName === 'string' ? meta.campusName : null,
        shiftName: typeof meta.shiftName === 'string' ? meta.shiftName : null,
        gradeName: typeof meta.gradeName === 'string' ? meta.gradeName : null,
        groupLabel: typeof meta.groupLabel === 'string' ? meta.groupLabel : null,
        periodName: typeof meta.periodName === 'string' ? meta.periodName : null,
        subjectName: typeof meta.subjectName === 'string' ? meta.subjectName : null,
        templatePackageName:
          typeof meta.templatePackageName === 'string' ? meta.templatePackageName : null,
        studentsCount: typeof meta.studentsCount === 'number' ? meta.studentsCount : null,
        purpose: typeof meta.purpose === 'string' ? meta.purpose : null,
      },
    };
  }
}
