import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { randomBytes } from 'crypto';
import {
  CERTIFICATE_SNIPPET_CATALOG,
  CERTIFICATE_VARIABLE_CATALOG,
  CERTIFICATE_VARIABLE_CATEGORY_LABELS,
  DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES,
  ENROLLMENT_STATUS_DISPLAY_LABELS,
  ErrorCode,
  FOOTER_PRESET_CATALOG,
  HEADER_PRESET_CATALOG,
  NEW_CUSTOM_CERTIFICATE_STARTER_CSS,
  NEW_CUSTOM_CERTIFICATE_STARTER_HTML,
  SIGNATURE_SOURCE_CATALOG,
  SYSTEM_CERTIFICATE_CODES,
  evaluateCertificateEnrollmentEligibility,
  type CertificateMarginPreset,
  type CertificateNumericScoreMode,
  type CertificatePreviousYearsFilter,
  type CertificatePrintLayoutSettings,
  type DocumentKindCode,
  type EffectiveCertificateGovernance,
  type FooterPresetCode,
  type HeaderPresetCode,
  type PdfOrientationCode,
  type PdfPageFormatCode,
  type SystemCertificateCode,
} from '@cincod/shared-types';
import {
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveCertificatePrintLayout,
  resolveCertificateTemplateOptions,
  resolveInstitutionalSettings,
  type CertificateEmitInput,
  type CertificateTemplateCreateInput,
  type CertificateTemplateOptions,
  type CertificateTemplatePreviewInput,
  type CertificateTemplateUpdateInput,
} from '@cincod/shared-validation';
import type { EnvConfig } from '../../config/env.config';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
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
import {
  formatCalendarCertificateLabel,
  formatInstitutionCharacterLabel,
  formatSpanishDateParts,
  formatUniversityTuitionValues,
  getBiologicalSexLabel,
  getDocumentTypeFullName,
  getEducationLevelCertificateLabel,
  resolveCertificateStatusTexts,
} from './certificate-formatters';
import {
  buildModularPageFooterText,
  composeEditableCertificatesDocumentHtml,
  type EditableCertificateRenderItem,
} from './document-composition.engine';
import type { DocumentBrandingContext } from './document-templates.builder';
import type { DocumentRequestMeta } from './documents-pdf.service';
import { PdfRendererService } from './pdf-renderer.service';
import {
  sanitizeCustomCssTemplate,
  sanitizeCustomHtmlTemplate,
  validateSafeTemplateSyntax,
  type TemplateValidationIssue,
} from './safe-template-engine';
import { TemplateStudioService } from './template-studio.service';

const KNOWN_CERTIFICATE_VARIABLE_PATHS: ReadonlySet<string> = new Set([
  ...CERTIFICATE_VARIABLE_CATALOG.map((v) => v.path),
  // Propiedades internas de ciclos {{#each ...}}
  'area',
  'asignatura',
  'ihs',
  'nota',
  'nota_sin_recuperacion',
  'nota_recuperacion',
  'desempeno',
  'desempeno_sigla',
  'desempeno_recuperacion',
  'tiene_recuperacion',
  'aprobada',
  'sigla',
  'nombre',
  'min',
  'max',
  'anio',
  'fecha_matricula',
  'sede',
  'jornada',
  'grado',
  'grupo',
  'estado_certificado',
  'nivel_educativo',
  'promedio',
  'horas_semanales',
  'horas_anuales',
]);

function buildNaturalStudentName(s: {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  secondLastName?: string | null;
}): string {
  return [s.firstName, s.middleName, s.lastName, s.secondLastName]
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

function buildSurnameFirstStudentName(s: {
  firstName: string;
  middleName?: string | null;
  lastName: string;
  secondLastName?: string | null;
}): string {
  return [s.lastName, s.secondLastName, s.firstName, s.middleName]
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

function maskDocumentNumber(doc: string): string {
  const clean = doc.trim();
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.max(3, clean.length - 4))}${clean.slice(-4)}`;
}

function sanitizeFilenameSlug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

function formatScoreComma(score: number | null | undefined, decimals: number): string {
  if (score === null || score === undefined || Number.isNaN(score)) return '—';
  return score.toFixed(Math.max(0, Math.min(2, decimals))).replace('.', ',');
}

function resolveDocumentKindForCertificateCode(code: string): DocumentKindCode {
  if ((SYSTEM_CERTIFICATE_CODES as readonly string[]).includes(code)) {
    return code as SystemCertificateCode;
  }
  return 'CERTIFICADO_PERSONALIZADO';
}

function defaultRectorSignatureConfig() {
  return {
    enabled: true,
    layout: 'AUTO' as const,
    items: [
      {
        source: 'RECTOR' as const,
        customRoleLabel: 'RECTOR(A)',
        mode: 'DIGITAL_IMAGE' as const,
        showDocumentNumber: false,
        showSubtitle: true,
      },
    ],
  };
}

function resolveCertificatePageMargins(
  marginPreset: CertificateMarginPreset,
  footerText: { line1?: string | null; line2?: string | null } | null,
  showPageNumbers: boolean,
): { top: string; right: string; bottom: string; left: string } {
  const baseMm = marginPreset === 'NARROW' ? 6 : marginPreset === 'WIDE' ? 14 : 10;
  const line1 = footerText?.line1?.trim() || '';
  const line2 = footerText?.line2?.trim() || '';
  const showFooterBar = showPageNumbers || Boolean(line1 || line2);
  const minBottomMm = showFooterBar ? (line1 && line2 ? 15 : 13) : baseMm;
  const bottomMm = Math.max(baseMm, minBottomMm);
  return {
    top: `${baseMm}mm`,
    right: `${baseMm}mm`,
    bottom: `${bottomMm}mm`,
    left: `${baseMm}mm`,
  };
}

@Injectable()
export class CertificateTemplatesService {
  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
    private readonly abacService: AbacService,
    private readonly pdfRenderer: PdfRendererService,
    private readonly templateStudio: TemplateStudioService,
  ) {}

  private buildPublicVerifyUrl(verificationCode: string, meta?: DocumentRequestMeta): string {
    const explicitBase = this.configService.get('PUBLIC_APP_BASE_URL', { infer: true })?.trim();
    if (explicitBase) {
      return `${explicitBase.replace(/\/+$/, '')}/verificar/${verificationCode}`;
    }
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const isDev = this.configService.get('APP_ENV', { infer: true }) === 'development';
    const baseDomain = this.configService.get('PLATFORM_BASE_DOMAIN', { infer: true });
    const proto =
      meta?.forwardedProto?.split(',')[0].trim() || (isDev ? 'http' : 'https');
    let host = meta?.forwardedHost?.split(',')[0].trim() || '';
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

  private generateVerificationCode(yearCode: number): string {
    const token = randomBytes(4).toString('hex').toUpperCase();
    return `CD-${yearCode}-${token}`;
  }

  /**
   * Asegura que existan las 5 plantillas oficiales en `cfg_certificados_plantillas`
   * sin sobrescribir las personalizaciones del colegio.
   */
  async ensureSystemTemplatesSeeded() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.certificateTemplate.findMany({
      where: { code: { in: [...SYSTEM_CERTIFICATE_CODES] } },
      select: { code: true },
    });
    const existingCodes = new Set(existing.map((r) => r.code));

    for (const tpl of DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES) {
      if (existingCodes.has(tpl.code)) continue;
      await prisma.certificateTemplate.create({
        data: {
          code: tpl.code,
          systemKey: tpl.code,
          sortOrder: tpl.sortOrder,
          name: tpl.name,
          description: tpl.description,
          htmlTemplate: tpl.htmlTemplate,
          cssTemplate: tpl.cssTemplate,
          defaultHtmlTemplate: tpl.htmlTemplate,
          defaultCssTemplate: tpl.cssTemplate,
          headerMode: 'INHERIT_DEFAULT',
          headerPresetCode: null,
          footerMode: 'INHERIT_DEFAULT',
          footerPresetCode: null,
          pageFormat: 'LETTER',
          orientation: 'PORTRAIT',
          signaturesJson: defaultRectorSignatureConfig() as unknown as TenantPrisma.InputJsonValue,
          optionsJson: tpl.options as unknown as TenantPrisma.InputJsonValue,
          isSystem: true,
          isActive: true,
        },
      });
    }
  }

  private serializeTemplateRow(row: {
    id: string;
    code: string;
    systemKey: string | null;
    sortOrder: number;
    name: string;
    description: string | null;
    htmlTemplate: string;
    cssTemplate: string;
    defaultHtmlTemplate: string | null;
    defaultCssTemplate: string | null;
    headerMode: string;
    headerPresetCode: string | null;
    headerOverridesJson: unknown;
    footerMode: string;
    footerPresetCode: string | null;
    footerOverridesJson: unknown;
    pageFormat: string;
    orientation: string;
    signaturesJson: unknown;
    optionsJson: unknown;
    isSystem: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }) {
    const options = resolveCertificateTemplateOptions(row.optionsJson);
    const systemSeed = row.systemKey
      ? DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES.find((s) => s.code === row.systemKey)
      : null;
    const baseHtml = row.defaultHtmlTemplate ?? systemSeed?.htmlTemplate ?? null;
    const baseCss = row.defaultCssTemplate ?? systemSeed?.cssTemplate ?? null;
    const isModifiedFromDefault = Boolean(
      row.isSystem &&
        ((baseHtml !== null && row.htmlTemplate.trim() !== baseHtml.trim()) ||
          (baseCss !== null && row.cssTemplate.trim() !== baseCss.trim())),
    );

    return {
      id: row.id,
      code: row.code,
      systemKey: row.systemKey,
      sortOrder: row.sortOrder,
      name: row.name,
      description: row.description,
      htmlTemplate: row.htmlTemplate,
      cssTemplate: row.cssTemplate,
      hasDefaultRestore: Boolean(row.isSystem && systemSeed),
      isModifiedFromDefault,
      headerMode: row.headerMode,
      headerPresetCode: row.headerPresetCode,
      headerOverridesJson: row.headerOverridesJson,
      footerMode: row.footerMode,
      footerPresetCode: row.footerPresetCode,
      footerOverridesJson: row.footerOverridesJson,
      pageFormat: row.pageFormat,
      orientation: row.orientation,
      signaturesJson: row.signaturesJson ?? defaultRectorSignatureConfig(),
      optionsJson: options,
      isSystem: row.isSystem,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async loadCertificateGovernance(): Promise<EffectiveCertificateGovernance> {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    return this.templateStudio.loadTenantCertificateGovernance(tenant.id);
  }

  private assertHeaderFooterAndSignaturesAgainstGovernance(
    gov: EffectiveCertificateGovernance,
    params: {
      headerMode?: string;
      footerMode?: string;
      signaturesJson?: { items?: Array<{ source?: string }> } | null;
    },
  ) {
    const { effective, subscriptionPlan } = gov;
    if (
      !effective.allowCustomHeaderFooter &&
      (params.headerMode === 'CUSTOM_PRESET' || params.footerMode === 'CUSTOM_PRESET')
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `El plan ${subscriptionPlan} hereda el encabezado y pie institucional. La personalización independiente por certificado está disponible desde el plan PREMIUM (o mediante excepción en SuperAdmin).`,
        HttpStatus.FORBIDDEN,
      );
    }

    const items = params.signaturesJson?.items;
    if (Array.isArray(items)) {
      if (items.length > effective.maxSignatories) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          `Tu plan (${subscriptionPlan}) permite hasta ${effective.maxSignatories} firmante(s) por certificado (intentaste configurar ${items.length}).`,
          HttpStatus.FORBIDDEN,
        );
      }
      if (
        !effective.allowCustomBankSignatories &&
        items.some((s) => s.source === 'CUSTOM_SIGNATORY')
      ) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          `Tu plan (${subscriptionPlan}) permite firmas de Rectoría/Secretaría. Los firmantes del banco personalizado están disponibles desde el plan STANDARD.`,
          HttpStatus.FORBIDDEN,
        );
      }
    }
  }

  // ===========================================================================
  // 1. WORKSPACE Y CRUD DE PLANTILLAS DE CERTIFICADOS
  // ===========================================================================

  async getWorkspace() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.ensureSystemTemplatesSeeded();

    const [rows, governance, customSignatories, schoolCfg] = await Promise.all([
      prisma.certificateTemplate.findMany({
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.loadCertificateGovernance(),
      prisma.documentSignatory.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { fullName: 'asc' }],
        select: {
          id: true,
          code: true,
          category: true,
          fullName: true,
          roleTitle: true,
          subtitle: true,
          signatureFileId: true,
        },
      }),
      prisma.schoolConfig.findFirst({
        select: {
          cityName: true,
          departmentName: true,
          icfesCode: true,
          daneCode: true,
          calendarType: true,
          normativeRulesJson: true,
        },
      }),
    ]);

    const settings = resolveInstitutionalSettings(schoolCfg?.normativeRulesJson);
    const customCertificatesCount = rows.filter((r) => !r.isSystem).length;
    const maxCustom = governance.effective.maxCustomCertificates;
    const remainingCustomSlots =
      maxCustom === null ? null : Math.max(0, maxCustom - customCertificatesCount);

    return {
      canEditCertificates: governance.effective.allowEditHtml,
      governance: {
        ...governance,
        customCertificatesCount,
        remainingCustomSlots,
      },
      templates: rows.map((r) => this.serializeTemplateRow(r)),
      variables: CERTIFICATE_VARIABLE_CATALOG,
      variableCategoryLabels: CERTIFICATE_VARIABLE_CATEGORY_LABELS,
      snippets: CERTIFICATE_SNIPPET_CATALOG,
      starter: {
        htmlTemplate: NEW_CUSTOM_CERTIFICATE_STARTER_HTML,
        cssTemplate: NEW_CUSTOM_CERTIFICATE_STARTER_CSS,
        signaturesJson: defaultRectorSignatureConfig(),
        optionsJson: resolveCertificateTemplateOptions({}),
      },
      catalogs: {
        headerPresets: HEADER_PRESET_CATALOG,
        footerPresets: FOOTER_PRESET_CATALOG,
        signatureSources: SIGNATURE_SOURCE_CATALOG,
        customSignatories: customSignatories.map((s) => ({
          id: s.id,
          code: s.code,
          category: s.category,
          fullName: s.fullName,
          roleTitle: s.roleTitle,
          subtitle: s.subtitle,
          hasSignatureImage: Boolean(s.signatureFileId),
        })),
      },
      schoolDefaults: {
        cityName: schoolCfg?.cityName ?? null,
        departmentName: schoolCfg?.departmentName ?? null,
        daneCode: schoolCfg?.daneCode ?? null,
        icfesCode: schoolCfg?.icfesCode ?? null,
        calendarType: formatCalendarCertificateLabel(schoolCfg?.calendarType),
        institutionCharacter: settings.institutionCharacter,
        weeksPerYear: settings.certificateDefaultWeeksPerYear,
      },
    };
  }

  async createCustomTemplate(
    dto: CertificateTemplateCreateInput,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    const governance = await this.loadCertificateGovernance();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.ensureSystemTemplatesSeeded();

    if (!governance.effective.allowEditHtml) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        governance.familyEditable
          ? `Tu plan (${governance.subscriptionPlan}) incluye los 5 certificados oficiales listos para emitir, sin creación de certificados personalizados. Actualiza a STANDARD o solicita una excepción a SuperAdmin.`
          : 'La creación y edición de plantillas de certificados está bloqueada por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    const maxCustom = governance.effective.maxCustomCertificates;
    const currentCustomCount = await prisma.certificateTemplate.count({
      where: { isSystem: false },
    });
    if (maxCustom !== null && currentCustomCount >= maxCustom) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        maxCustom === 0
          ? `Tu plan (${governance.subscriptionPlan}) no incluye creación de certificados personalizados.`
          : `Alcanzaste el límite de ${maxCustom} certificado(s) personalizado(s) de tu plan (${governance.subscriptionPlan}). Elimina uno existente o amplía tu plan.`,
        HttpStatus.FORBIDDEN,
      );
    }

    const exists = await prisma.certificateTemplate.findUnique({
      where: { code: dto.code },
      select: { id: true },
    });
    if (exists) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una plantilla de certificado con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Este código ya está en uso en el colegio' }],
      );
    }

    const sanitizedHtml = sanitizeCustomHtmlTemplate(dto.htmlTemplate);
    const sanitizedCss = sanitizeCustomCssTemplate(dto.cssTemplate ?? '');
    if (
      !governance.effective.allowCustomCss &&
      sanitizedCss.trim() !== '' &&
      sanitizedCss.trim() !== NEW_CUSTOM_CERTIFICATE_STARTER_CSS.trim()
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `La personalización de estilos CSS está disponible desde el plan PREMIUM (plan actual: ${governance.subscriptionPlan}).`,
        HttpStatus.FORBIDDEN,
      );
    }

    this.assertHeaderFooterAndSignaturesAgainstGovernance(governance, {
      headerMode: dto.headerMode,
      footerMode: dto.footerMode,
      signaturesJson: dto.signaturesJson as { items?: Array<{ source?: string }> } | undefined,
    });
    const syntaxIssues = validateSafeTemplateSyntax(
      sanitizedHtml,
      sanitizedCss,
      KNOWN_CERTIFICATE_VARIABLE_PATHS,
    );
    const blockingErrors = syntaxIssues.filter((i) => i.severity === 'error');
    if (blockingErrors.length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        blockingErrors[0].message,
        HttpStatus.BAD_REQUEST,
        blockingErrors.map((e) => ({ field: 'htmlTemplate', message: e.message })),
      );
    }

    const maxSort = await prisma.certificateTemplate.aggregate({ _max: { sortOrder: true } });
    const nextSort = dto.sortOrder ?? Math.max(6, (maxSort._max.sortOrder ?? 5) + 1);
    const resolvedOptions = resolveCertificateTemplateOptions(dto.optionsJson ?? {});

    const created = await prisma.certificateTemplate.create({
      data: {
        code: dto.code,
        systemKey: null,
        sortOrder: nextSort,
        name: dto.name,
        description: dto.description ?? null,
        htmlTemplate: sanitizedHtml,
        cssTemplate: sanitizedCss,
        defaultHtmlTemplate: null,
        defaultCssTemplate: null,
        headerMode: dto.headerMode ?? 'INHERIT_DEFAULT',
        headerPresetCode: dto.headerPresetCode ?? null,
        headerOverridesJson: (dto.headerOverridesJson ?? null) as TenantPrisma.InputJsonValue,
        footerMode: dto.footerMode ?? 'INHERIT_DEFAULT',
        footerPresetCode: dto.footerPresetCode ?? null,
        footerOverridesJson: (dto.footerOverridesJson ?? null) as TenantPrisma.InputJsonValue,
        pageFormat: dto.pageFormat ?? 'LETTER',
        orientation: dto.orientation ?? 'PORTRAIT',
        signaturesJson: (dto.signaturesJson ??
          defaultRectorSignatureConfig()) as unknown as TenantPrisma.InputJsonValue,
        optionsJson: resolvedOptions as unknown as TenantPrisma.InputJsonValue,
        isSystem: false,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CERTIFICATE_TEMPLATE_CREATED',
      entityType: 'CertificateTemplate',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { code: created.code, name: created.name, isActive: created.isActive },
    });

    return {
      template: this.serializeTemplateRow(created),
      warnings: syntaxIssues,
    };
  }

  async updateTemplate(
    id: string,
    dto: CertificateTemplateUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    const governance = await this.loadCertificateGovernance();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.ensureSystemTemplatesSeeded();

    const existing = await prisma.certificateTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró la plantilla de certificado solicitada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextHtml =
      dto.htmlTemplate !== undefined
        ? sanitizeCustomHtmlTemplate(dto.htmlTemplate)
        : existing.htmlTemplate;
    const nextCss =
      dto.cssTemplate !== undefined
        ? sanitizeCustomCssTemplate(dto.cssTemplate)
        : existing.cssTemplate;

    if (
      dto.htmlTemplate !== undefined &&
      nextHtml.trim() !== existing.htmlTemplate.trim() &&
      !governance.effective.allowEditHtml
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        governance.familyEditable
          ? `Tu plan (${governance.subscriptionPlan}) no permite editar el código HTML de los certificados. Actualiza a STANDARD o solicita una excepción a SuperAdmin.`
          : 'La edición del código HTML de certificados está bloqueada por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (
      dto.cssTemplate !== undefined &&
      nextCss.trim() !== existing.cssTemplate.trim() &&
      !governance.effective.allowCustomCss
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `La edición de estilos CSS personalizados está disponible desde el plan PREMIUM (plan actual: ${governance.subscriptionPlan}).`,
        HttpStatus.FORBIDDEN,
      );
    }

    this.assertHeaderFooterAndSignaturesAgainstGovernance(governance, {
      headerMode: dto.headerMode !== existing.headerMode ? dto.headerMode : undefined,
      footerMode: dto.footerMode !== existing.footerMode ? dto.footerMode : undefined,
      signaturesJson: dto.signaturesJson as { items?: Array<{ source?: string }> } | undefined,
    });

    const syntaxIssues = validateSafeTemplateSyntax(
      nextHtml,
      nextCss,
      KNOWN_CERTIFICATE_VARIABLE_PATHS,
    );
    const blockingErrors = syntaxIssues.filter((i) => i.severity === 'error');
    if (blockingErrors.length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        blockingErrors[0].message,
        HttpStatus.BAD_REQUEST,
        blockingErrors.map((e) => ({ field: 'htmlTemplate', message: e.message })),
      );
    }

    const existingOptions = resolveCertificateTemplateOptions(existing.optionsJson);
    const mergedOptions =
      dto.optionsJson !== undefined
        ? resolveCertificateTemplateOptions({
            ...existingOptions,
            ...dto.optionsJson,
            printLayout:
              dto.optionsJson.printLayout !== undefined
                ? {
                    ...existingOptions.printLayout,
                    ...dto.optionsJson.printLayout,
                  }
                : existingOptions.printLayout,
          })
        : undefined;

    const updated = await prisma.certificateTemplate.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.htmlTemplate !== undefined ? { htmlTemplate: nextHtml } : {}),
        ...(dto.cssTemplate !== undefined ? { cssTemplate: nextCss } : {}),
        ...(dto.headerMode !== undefined ? { headerMode: dto.headerMode } : {}),
        ...(dto.headerPresetCode !== undefined ? { headerPresetCode: dto.headerPresetCode } : {}),
        ...(dto.headerOverridesJson !== undefined
          ? { headerOverridesJson: dto.headerOverridesJson as TenantPrisma.InputJsonValue }
          : {}),
        ...(dto.footerMode !== undefined ? { footerMode: dto.footerMode } : {}),
        ...(dto.footerPresetCode !== undefined ? { footerPresetCode: dto.footerPresetCode } : {}),
        ...(dto.footerOverridesJson !== undefined
          ? { footerOverridesJson: dto.footerOverridesJson as TenantPrisma.InputJsonValue }
          : {}),
        ...(dto.pageFormat !== undefined ? { pageFormat: dto.pageFormat } : {}),
        ...(dto.orientation !== undefined ? { orientation: dto.orientation } : {}),
        ...(dto.signaturesJson !== undefined
          ? { signaturesJson: dto.signaturesJson as unknown as TenantPrisma.InputJsonValue }
          : {}),
        ...(mergedOptions !== undefined
          ? { optionsJson: mergedOptions as unknown as TenantPrisma.InputJsonValue }
          : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CERTIFICATE_TEMPLATE_UPDATED',
      entityType: 'CertificateTemplate',
      entityId: updated.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { name: existing.name, isActive: existing.isActive },
      after: { name: updated.name, isActive: updated.isActive },
    });

    return {
      template: this.serializeTemplateRow(updated),
      warnings: syntaxIssues,
    };
  }

  async toggleTemplate(
    id: string,
    isActive: boolean,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    // Activar/desactivar qué certificados usa el colegio está permitido en todos los planes
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.certificateTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró la plantilla de certificado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const updated = await prisma.certificateTemplate.update({
      where: { id },
      data: { isActive },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CERTIFICATE_TEMPLATE_TOGGLED',
      entityType: 'CertificateTemplate',
      entityId: updated.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { isActive: existing.isActive },
      after: { isActive: updated.isActive },
    });

    return this.serializeTemplateRow(updated);
  }

  async restoreSystemDefault(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    // Restaurar una plantilla oficial a su versión original siempre es una operación segura
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.certificateTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró la plantilla de certificado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const seed = existing.systemKey
      ? DEFAULT_SYSTEM_CERTIFICATE_TEMPLATES.find((s) => s.code === existing.systemKey)
      : null;
    if (!existing.isSystem || !seed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Solo las 5 plantillas oficiales del sistema tienen código predeterminado para restaurar.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const restored = await prisma.certificateTemplate.update({
      where: { id },
      data: {
        name: seed.name,
        description: seed.description,
        htmlTemplate: seed.htmlTemplate,
        cssTemplate: seed.cssTemplate,
        defaultHtmlTemplate: seed.htmlTemplate,
        defaultCssTemplate: seed.cssTemplate,
        headerMode: 'INHERIT_DEFAULT',
        headerPresetCode: null,
        headerOverridesJson: null as unknown as TenantPrisma.InputJsonValue,
        footerMode: 'INHERIT_DEFAULT',
        footerPresetCode: null,
        footerOverridesJson: null as unknown as TenantPrisma.InputJsonValue,
        pageFormat: 'LETTER',
        orientation: 'PORTRAIT',
        signaturesJson: defaultRectorSignatureConfig() as unknown as TenantPrisma.InputJsonValue,
        optionsJson: seed.options as unknown as TenantPrisma.InputJsonValue,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CERTIFICATE_TEMPLATE_RESTORED',
      entityType: 'CertificateTemplate',
      entityId: restored.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { code: restored.code },
    });

    return this.serializeTemplateRow(restored);
  }

  async deleteCustomTemplate(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    // Eliminar certificados personalizados siempre está permitido para gestionar la cuota
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.certificateTemplate.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró la plantilla de certificado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (existing.isSystem) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Las 5 plantillas oficiales del sistema no se pueden eliminar; puedes desactivarlas si no deseas usarlas.',
        HttpStatus.BAD_REQUEST,
      );
    }

    await prisma.certificateTemplate.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CERTIFICATE_TEMPLATE_DELETED',
      entityType: 'CertificateTemplate',
      entityId: existing.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { code: existing.code, name: existing.name },
    });

    return { deleted: true, id: existing.id, code: existing.code };
  }

  // ===========================================================================
  // 2. CONSTRUCCIÓN DE CONTEXTO DE VARIABLES (MUESTRA O ESTUDIANTE REAL)
  // ===========================================================================

  private buildSampleContext(params: {
    branding: DocumentBrandingContext;
    schoolMeta: {
      normativeRulesJson: unknown;
      calendarType: string;
      timezone: string;
      cityName: string | null;
      departmentName: string | null;
      icfesCode: string | null;
      daneCode: string | null;
    };
    options: CertificateTemplateOptions;
    overrides: {
      universityName?: string | null;
      tuitionAmount?: number | null;
      showNumericScoreMode?: CertificateNumericScoreMode;
      weeksPerYear?: number;
      purpose?: string | null;
      observations?: string | null;
    };
    consecutiveDisplay: string;
    verificationCode: string;
    issuedAt: Date;
    actorName: string;
  }): Record<string, unknown> {
    const settings = resolveInstitutionalSettings(params.schoolMeta.normativeRulesJson);
    const charLabel = formatInstitutionCharacterLabel(settings.institutionCharacter);
    const dateParts = formatSpanishDateParts(params.issuedAt, params.schoolMeta.timezone)!;
    const enrollDateParts = formatSpanishDateParts('2026-01-20T15:00:00.000Z', params.schoolMeta.timezone)!;
    const weeks = params.overrides.weeksPerYear ?? params.options.weeksPerYear ?? settings.certificateDefaultWeeksPerYear;

    const scoreMode = params.overrides.showNumericScoreMode ?? params.options.showNumericScoreColumnMode;
    const showNumericCol = scoreMode !== 'NEVER';

    const sampleSubjects = [
      { area: 'Matemáticas', asignatura: 'Matemáticas', ihs: 5, nota: '4,5', nota_sin_recuperacion: '4,5', nota_recuperacion: '', desempeno: 'ALTO', desempeno_sigla: 'A', desempeno_recuperacion: '', tiene_recuperacion: false, aprobada: true },
      { area: 'Humanidades', asignatura: 'Lengua Castellana', ihs: 4, nota: '4,8', nota_sin_recuperacion: '4,8', nota_recuperacion: '', desempeno: 'SUPERIOR', desempeno_sigla: 'S', desempeno_recuperacion: '', tiene_recuperacion: false, aprobada: true },
      { area: 'Humanidades', asignatura: 'Inglés', ihs: 3, nota: '3,6', nota_sin_recuperacion: '2,6', nota_recuperacion: '3,6', desempeno: 'BÁSICO', desempeno_sigla: 'BS', desempeno_recuperacion: 'BÁSICO', tiene_recuperacion: true, aprobada: true },
      { area: 'Ciencias Naturales', asignatura: 'Biología', ihs: 4, nota: '4,2', nota_sin_recuperacion: '4,2', nota_recuperacion: '', desempeno: 'ALTO', desempeno_sigla: 'A', desempeno_recuperacion: '', tiene_recuperacion: false, aprobada: true },
      { area: 'Ciencias Sociales', asignatura: 'Ciencias Sociales', ihs: 4, nota: '4,4', nota_sin_recuperacion: '4,4', nota_recuperacion: '', desempeno: 'ALTO', desempeno_sigla: 'A', desempeno_recuperacion: '', tiene_recuperacion: false, aprobada: true },
      { area: 'Tecnología', asignatura: 'Tecnología e Informática', ihs: 2, nota: '4,7', nota_sin_recuperacion: '4,7', nota_recuperacion: '', desempeno: 'SUPERIOR', desempeno_sigla: 'S', desempeno_recuperacion: '', tiene_recuperacion: false, aprobada: true },
    ];

    const sampleRecoveries = sampleSubjects
      .filter((s) => s.tiene_recuperacion)
      .map((s) => ({
        asignatura: s.asignatura,
        nota_recuperacion: s.nota_recuperacion,
        desempeno_recuperacion: s.desempeno_recuperacion,
      }));

    const sampleHistory = [
      { anio: '2025', fecha_matricula: '18/01/2025', sede: 'Sede Principal', jornada: 'Mañana', grado: 'Décimo', grupo: '01', estado_certificado: 'PROMOVIDO(A)', nivel_educativo: 'Media', promedio: '4,3' },
      { anio: '2024', fecha_matricula: '22/01/2024', sede: 'Sede Principal', jornada: 'Mañana', grado: 'Noveno', grupo: '01', estado_certificado: 'PROMOVIDO(A)', nivel_educativo: 'Básica Secundaria', promedio: '4,2' },
      { anio: '2023', fecha_matricula: '19/01/2023', sede: 'Sede Principal', jornada: 'Mañana', grado: 'Octavo', grupo: '02', estado_certificado: 'PROMOVIDO(A)', nivel_educativo: 'Básica Secundaria', promedio: '4,1' },
    ];

    const totalWeekly = sampleSubjects.reduce((acc, s) => acc + s.ihs, 0);
    const sampleHourly = sampleSubjects.map((s) => ({
      area: s.area,
      asignatura: s.asignatura,
      horas_semanales: s.ihs,
      horas_anuales: s.ihs * weeks,
    }));

    const sampleScaleLevels = [
      { sigla: 'S', nombre: 'SUPERIOR', min: '4.6', max: '5.0' },
      { sigla: 'A', nombre: 'ALTO', min: '4.0', max: '4.5' },
      { sigla: 'BS', nombre: 'BÁSICO', min: '3.0', max: '3.9' },
      { sigla: 'BJ', nombre: 'BAJO', min: '1.0', max: '2.9' },
    ];
    const escalaConvencion = sampleScaleLevels
      .map((l) => `* ${l.nombre}(${l.sigla}) ${l.min} a ${l.max}`)
      .join(' ');

    const tuition = formatUniversityTuitionValues(params.overrides.tuitionAmount ?? 0);
    const statusTexts = resolveCertificateStatusTexts('PROMOVIDO');
    const municipio =
      params.options.cityExpedition?.trim() ||
      params.branding.cityName ||
      params.schoolMeta.cityName ||
      'Colombia';
    const purposeRaw = (params.overrides.purpose ?? params.options.defaultPurpose ?? '').trim();

    return {
      // Institución y ubicación
      colegio: params.branding.officialName,
      colegio_corto: params.branding.shortName,
      lema: params.branding.slogan ?? '',
      decreto_aprobacion: params.branding.approvalResolution ?? '',
      nit: params.branding.nit ?? '',
      dane: params.branding.daneCode ?? '',
      icfes: params.branding.icfesCode ?? '',
      caracter_institucion: charLabel.upper,
      caracter_institucion_minuscula: charLabel.lower,
      calendario: formatCalendarCertificateLabel(params.schoolMeta.calendarType),
      pais: 'Colombia',
      departamento: params.branding.departmentName ?? params.schoolMeta.departmentName ?? '',
      municipio,
      direccion_colegio: params.branding.address ?? '',
      telefono_colegio: params.branding.phone ?? '',
      correo_colegio: params.branding.publicEmail ?? '',
      sitio_web: params.branding.websiteUrl ?? '',

      // Sede y grupo
      sede: 'Sede Principal',
      sede_codigo: 'SEDE-01',
      sede_dane: params.branding.daneCode ?? '186001000175',
      sede_icfes: params.branding.icfesCode ?? '015420',
      jornada: 'Mañana',
      grado: 'Undécimo',
      grupo: '01',
      nivel_educativo: 'Media',
      director_grupo: 'Prof. Luis Fernando Gómez',
      coordinador: 'Esp. Claudia Patricia Ruiz',

      // Estudiante
      estudiante: 'Sofía Valentina Morales Rojas',
      estudiante_apellidos_nombres: 'Morales Rojas Sofía Valentina',
      nombres: 'Sofía Valentina',
      apellidos: 'Morales Rojas',
      tipo_documento: 'TI',
      tipo_documento_nombre: 'Tarjeta de Identidad',
      numero_documento: '1089456321',
      documento: 'TI 1089456321',
      documento_completo: 'Tarjeta de Identidad Nro. 1089456321',
      codigo_estudiante: 'EST-2026-0142',
      fecha_nacimiento: '14/05/2010',
      sexo: 'Femenino',
      direccion_estudiante: 'Carrera 9 # 14-22',
      celular_estudiante: '312 456 7890',
      correo_estudiante: 'sofia.morales@correo.com',
      acudiente_principal: 'Andrea Rojas Mendoza',

      // Matrícula y fechas
      codigo_matricula: 'MAT-2026-000142',
      anio: '2026',
      anio_nombre: 'Año Lectivo 2026',
      ...statusTexts,
      fecha_matricula: enrollDateParts.shortDate,
      fecha_matricula_larga: enrollDateParts.longDate,
      fecha_retiro: '',
      fecha_retiro_larga: '',
      tiene_fecha_retiro: false,
      texto_fecha_matricula: `Fecha de Matrícula: ${enrollDateParts.longDate}.`,
      texto_fecha_retiro: '',

      // Expedición y trámite
      consecutivo: params.consecutiveDisplay,
      codigo_verificacion: params.verificationCode,
      dia_expedicion: dateParts.day,
      dia_expedicion_letras: dateParts.dayName,
      mes_expedicion: dateParts.month,
      mes_expedicion_letras: dateParts.monthName,
      anio_expedicion: dateParts.year,
      fecha: dateParts.shortDate,
      fecha_larga: dateParts.longDateLower,
      fecha_emision_hora: dateParts.dateTime,
      ciudad_expedicion: municipio,
      usuario_emisor: params.actorName,
      proposito: purposeRaw,
      observaciones: (params.overrides.observations ?? '').trim(),

      // Promoción y calificaciones
      mostrar_columna_nota: showNumericCol,
      tabla_colspan: showNumericCol ? 5 : 4,
      tiene_asignaturas: true,
      asignaturas: sampleSubjects,
      notas: sampleSubjects,
      tiene_recuperaciones: sampleRecoveries.length > 0,
      recuperaciones: sampleRecoveries,
      promedio_general: '4,4',
      estado_promocion: 'APROBADO / PROMOVIDO',
      escala_convencion: escalaConvencion,
      escala_niveles: sampleScaleLevels,

      // Años anteriores
      tiene_historial_anios: true,
      total_anios_cursados: sampleHistory.length,
      historial_anios: sampleHistory,

      // Intensidad horaria
      total_horas_semanales: totalWeekly,
      semanas_lectivas: weeks,
      total_horas_anuales: totalWeekly * weeks,
      tiene_intensidad_horaria: true,
      intensidad_horaria: sampleHourly,

      // Certificado Universidad
      universidad:
        params.overrides.universityName?.trim() || 'Universidad Nacional de Colombia',
      ...tuition,

      // Autoridades y legal
      rector: params.branding.rectorName ?? 'Rectoría Institucional',
      secretaria: params.branding.secretaryName ?? 'Secretaría Académica',
      nota_firma_mecanica: params.options.decree2150NoteText,
    };
  }

  private async getActiveScaleAndLevels() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale =
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: { performanceLevels: { orderBy: { minScore: 'asc' } } },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({
        include: { performanceLevels: { orderBy: { minScore: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      }));

    if (!scale) return null;

    const math: ScaleMathConfig = {
      evaluationModel: scale.evaluationModel,
      minScore: toNum(scale.minScore) ?? 1,
      maxScore: toNum(scale.maxScore) ?? 5,
      passingScore: toNum(scale.passingScore) ?? 3,
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      enableYearEndRecovery: scale.enableYearEndRecovery,
    };

    const levels: PerformanceLevelMath[] = scale.performanceLevels.map((l) => ({
      id: l.id,
      code: l.code,
      label: l.label,
      minScore: toNum(l.minScore) ?? 0,
      maxScore: toNum(l.maxScore) ?? 5,
      isPassing: l.isPassing,
      badgeColorHex: l.badgeColorHex,
      sortOrder: l.sortOrder,
    }));

    return { scale, math, levels };
  }

  private async buildRealEnrollmentContext(params: {
    enrollmentId: string;
    branding: DocumentBrandingContext;
    schoolMeta: {
      normativeRulesJson: unknown;
      calendarType: string;
      countryCode: string;
      timezone: string;
      cityName: string | null;
      departmentName: string | null;
      icfesCode: string | null;
      daneCode: string | null;
    };
    options: CertificateTemplateOptions;
    overrides: {
      universityName?: string | null;
      tuitionAmount?: number | null;
      showNumericScoreMode?: CertificateNumericScoreMode;
      previousYearsFilter?: CertificatePreviousYearsFilter;
      selectedAcademicYearIds?: string[];
      weeksPerYear?: number;
      purpose?: string | null;
      observations?: string | null;
    };
    consecutiveDisplay: string;
    verificationCode: string;
    issuedAt: Date;
    actor: TenantAccessJwtPayload;
    actorName: string;
  }) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: params.enrollmentId, deletedAt: null },
      include: {
        academicYear: true,
        academicGroup: {
          include: {
            campus: true,
            shift: true,
            gradeLevel: true,
            homeroomTeacher: {
              include: { user: { select: { firstName: true, lastName: true } } },
            },
          },
        },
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
    });

    if (!enrollment) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró la matrícula seleccionada para generar el certificado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertCampusAccess(params.actor.sub, enrollment.academicGroup.campusId);
    await this.abacService.assertCoordinatorGroupAccess(
      params.actor,
      enrollment.academicGroupId,
      enrollment.academicYearId,
      'ANY',
    );

    const settings = resolveInstitutionalSettings(params.schoolMeta.normativeRulesJson);
    const campus = enrollment.academicGroup.campus;
    const grade = enrollment.academicGroup.gradeLevel;
    const shift = enrollment.academicGroup.shift;
    const groupShort = formatAcademicGroupShortLabel(enrollment.academicGroup);
    const tz = params.schoolMeta.timezone || 'America/Bogota';

    const [
      statusCatalog,
      scaleBundle,
      levelConfig,
      curriculumPlans,
      periodGrades,
      finalGrades,
      allStudentEnrollments,
      groupCoord,
    ] = await Promise.all([
      prisma.enrollmentStatusCatalog.findUnique({
        where: { code: enrollment.status },
        select: { certificateLabel: true },
      }),
      this.getActiveScaleAndLevels(),
      prisma.sieeLevelConfig.findFirst({
        where: { educationLevel: grade.educationLevel },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.curriculumPlan.findMany({
        where: {
          academicYearId: enrollment.academicYearId,
          gradeLevelId: grade.id,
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
      prisma.enrollment.findMany({
        where: {
          studentId: enrollment.studentId,
          deletedAt: null,
        },
        include: {
          academicYear: true,
          academicGroup: { include: { campus: true, shift: true, gradeLevel: true } },
          finalGrades: { select: { finalScore: true } },
        },
        orderBy: [{ academicYear: { yearCode: 'desc' } }, { enrolledAt: 'desc' }],
      }),
      this.abacService.resolveGroupCoordinatorUser(enrollment.academicGroupId, 'ACADEMIC'),
    ]);

    // 1. Intensidad horaria y asignaturas/notas
    const decimals = scaleBundle?.math.decimalPlaces ?? 1;
    const weeks =
      params.overrides.weeksPerYear ??
      params.options.weeksPerYear ??
      settings.certificateDefaultWeeksPerYear;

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
    for (const fg of finalGrades) {
      if (!subjMap.has(fg.subjectId)) {
        subjMap.set(fg.subjectId, {
          areaName: fg.subject.area.name,
          areaSort: fg.subject.area.sortOrder,
          subjectName: fg.subject.name,
          weeklyHours: 0,
        });
      }
    }
    for (const pg of periodGrades) {
      if (!subjMap.has(pg.subjectId)) {
        subjMap.set(pg.subjectId, {
          areaName: pg.subject.area.name,
          areaSort: pg.subject.area.sortOrder,
          subjectName: pg.subject.name,
          weeklyHours: 0,
        });
      }
    }

    const sortedSubjects = Array.from(subjMap.entries()).sort(
      (a, b) =>
        a[1].areaSort - b[1].areaSort ||
        a[1].areaName.localeCompare(b[1].areaName, 'es') ||
        a[1].subjectName.localeCompare(b[1].subjectName, 'es'),
    );

    const evaluatedScores: number[] = [];
    let failedCount = 0;

    const asignaturas = sortedSubjects.map(([subjId, metaSubj]) => {
      const fg = finalGrades.find((f) => f.subjectId === subjId) ?? null;
      const pgs = periodGrades.filter((p) => p.subjectId === subjId);

      let finalScore: number | null = fg ? toNum(fg.finalScore) : null;
      const accumulatedScore: number | null = fg ? toNum(fg.accumulatedScore) : null;
      const recoveryScore: number | null = fg ? toNum(fg.yearEndRecovery) : null;
      let isPassed: boolean | null = fg ? fg.isPassed : null;

      if (finalScore === null && pgs.length > 0 && scaleBundle) {
        const calc = computeAnnualSubjectScore(
          pgs.map((pg) => ({
            periodWeightPct: toNum(pg.academicPeriod.weightPct),
            finalPeriodScore: toNum(pg.finalPeriodScore),
          })),
          null,
          scaleBundle.math,
        );
        finalScore = calc.finalScore;
        isPassed = calc.isPassed;
      }

      const level =
        fg?.performanceLevel ??
        (finalScore !== null && scaleBundle
          ? resolvePerformanceLevel(finalScore, scaleBundle.levels)
          : null);

      const recLevel =
        recoveryScore !== null && recoveryScore > 0 && scaleBundle
          ? resolvePerformanceLevel(recoveryScore, scaleBundle.levels)
          : null;

      if (finalScore !== null) {
        evaluatedScores.push(finalScore);
        if (isPassed === false) failedCount += 1;
      }

      const qualitativeLabel =
        pgs.find((p) => p.qualitativeLabel)?.qualitativeLabel ?? null;

      return {
        area: metaSubj.areaName,
        asignatura: metaSubj.subjectName,
        ihs: metaSubj.weeklyHours,
        nota: formatScoreComma(finalScore, decimals),
        nota_sin_recuperacion: formatScoreComma(accumulatedScore ?? finalScore, decimals),
        nota_recuperacion:
          recoveryScore !== null && recoveryScore > 0
            ? formatScoreComma(recoveryScore, decimals)
            : '',
        desempeno: (level?.label ?? qualitativeLabel ?? '—').toUpperCase(),
        desempeno_sigla: level?.code ?? '',
        desempeno_recuperacion: (recLevel?.label ?? '').toUpperCase(),
        tiene_recuperacion: Boolean(recoveryScore !== null && recoveryScore > 0),
        aprobada: isPassed !== false,
      };
    });

    const recuperaciones = asignaturas
      .filter((a) => a.tiene_recuperacion)
      .map((a) => ({
        asignatura: a.asignatura,
        nota_recuperacion: a.nota_recuperacion,
        desempeno_recuperacion: a.desempeno_recuperacion || a.desempeno,
      }));

    // Intensidad horaria desde la malla curricular del grado
    const intensidadHoraria = curriculumPlans
      .slice()
      .sort(
        (a, b) =>
          a.subject.area.sortOrder - b.subject.area.sortOrder ||
          a.subject.area.name.localeCompare(b.subject.area.name, 'es') ||
          a.subject.name.localeCompare(b.subject.name, 'es'),
      )
      .map((cp) => ({
        area: cp.subject.area.name,
        asignatura: cp.subject.name,
        horas_semanales: cp.weeklyHours,
        horas_anuales: cp.weeklyHours * weeks,
      }));
    const totalWeeklyHours = intensidadHoraria.reduce((acc, r) => acc + r.horas_semanales, 0);

    // Escala SIEE
    const escalaNiveles = (scaleBundle?.levels ?? [])
      .slice()
      .sort((a, b) => b.minScore - a.minScore)
      .map((l) => ({
        sigla: l.code,
        nombre: l.label.toUpperCase(),
        min: l.minScore.toFixed(decimals),
        max: l.maxScore.toFixed(decimals),
      }));
    const escalaConvencion = escalaNiveles
      .map((l) => `* ${l.nombre}(${l.sigla}) ${l.min} a ${l.max}`)
      .join(' ');

    let promedioGeneral = '—';
    let estadoPromocion = 'EN CURSO';
    if (evaluatedScores.length > 0 && scaleBundle) {
      const avg = roundScore(
        evaluatedScores.reduce((a, b) => a + b, 0) / evaluatedScores.length,
        scaleBundle.math.decimalPlaces,
        scaleBundle.math.roundingMode,
      );
      promedioGeneral = formatScoreComma(avg, decimals);
      estadoPromocion =
        failedCount === 0
          ? 'APROBADO / PROMOVIDO'
          : failedCount <= scaleBundle.math.maxFailedAreasToPromote
            ? 'PENDIENTE NIVELACIÓN'
            : 'NO PROMOVIDO';
    }

    // Columna NOTA condicional (respetando Preescolar/cualitativo y override)
    const scoreMode =
      params.overrides.showNumericScoreMode ?? params.options.showNumericScoreColumnMode;
    const autoShowNumeric =
      levelConfig !== null
        ? levelConfig.showNumericScoreOnReport && levelConfig.evaluationMode !== 'QUALITATIVE'
        : grade.educationLevel !== 'PREESCOLAR';
    const mostrarColumnaNota =
      scoreMode === 'ALWAYS' ? true : scoreMode === 'NEVER' ? false : autoShowNumeric;

    // 2. Historial de años anteriores
    const prevFilter =
      params.overrides.previousYearsFilter ?? params.options.previousYearsStatusFilter;
    const selectedYearIds =
      params.overrides.selectedAcademicYearIds && params.overrides.selectedAcademicYearIds.length > 0
        ? new Set(params.overrides.selectedAcademicYearIds)
        : null;

    const statusCatalogRows = await prisma.enrollmentStatusCatalog.findMany({
      select: { code: true, certificateLabel: true },
    });
    const statusLabelMap = new Map(statusCatalogRows.map((s) => [s.code, s.certificateLabel]));

    const filteredHistory = allStudentEnrollments.filter((enr) => {
      if (selectedYearIds) return selectedYearIds.has(enr.academicYearId);
      if (prevFilter === 'PROMOTED_ONLY') {
        return enr.status === 'PROMOVIDO' || enr.status === 'GRADUADO';
      }
      return enr.status !== 'CANCELADO' && enr.status !== 'INSCRITO';
    });

    const historialAnios = filteredHistory.map((enr) => {
      const fDate = formatSpanishDateParts(enr.enrolledAt, tz);
      const scores = enr.finalGrades
        .map((fg) => toNum(fg.finalScore))
        .filter((v): v is number => v !== null);
      const avg =
        scores.length > 0
          ? formatScoreComma(scores.reduce((a, b) => a + b, 0) / scores.length, decimals)
          : '—';
      return {
        anio: String(enr.academicYear.yearCode),
        fecha_matricula: fDate?.shortDate ?? '',
        sede: enr.academicGroup.campus.name,
        jornada: enr.academicGroup.shift.name,
        grado: enr.academicGroup.gradeLevel.name,
        grupo: formatAcademicGroupShortLabel(enr.academicGroup),
        estado_certificado:
          statusLabelMap.get(enr.status) || resolveCertificateStatusTexts(enr.status).estado_certificado,
        nivel_educativo: getEducationLevelCertificateLabel(enr.academicGroup.gradeLevel.educationLevel),
        promedio: avg,
      };
    });

    // 3. Fechas de matrícula y retiro (regla exacta de ft_fechamovimiento / ft_constestudio)
    const expParts = formatSpanishDateParts(params.issuedAt, tz)!;
    const matParts = formatSpanishDateParts(enrollment.enrolledAt, tz);
    const isWithdrawnOrCancelled =
      enrollment.status === 'RETIRADO' || enrollment.status === 'CANCELADO';
    const retParts = isWithdrawnOrCancelled
      ? formatSpanishDateParts(enrollment.withdrawnAt, tz)
      : null;

    let textoFechaMatricula = matParts ? `Fecha de Matrícula: ${matParts.longDate}.` : '';
    let textoFechaRetiro = retParts ? `Fecha de retiro: ${retParts.longDate}.` : '';
    if (!textoFechaRetiro && textoFechaMatricula && isWithdrawnOrCancelled && matParts) {
      textoFechaMatricula = `Fecha de retiro: ${matParts.longDate}.`;
    }

    // 4. Textos institucionales, carácter, ICFES, DANE sede, Universidad
    const effectiveCharacter = campus.institutionCharacter || settings.institutionCharacter || 'OFICIAL';
    const charLabel = formatInstitutionCharacterLabel(effectiveCharacter);
    const municipio =
      params.options.cityExpedition?.trim() ||
      campus.cityName ||
      params.branding.cityName ||
      params.schoolMeta.cityName ||
      'Colombia';
    const studentFullName = buildNaturalStudentName(enrollment.student);
    const docTypeFull = getDocumentTypeFullName(enrollment.student.documentType);
    const statusTexts = resolveCertificateStatusTexts(
      enrollment.status,
      statusCatalog?.certificateLabel,
    );
    const birthParts = formatSpanishDateParts(enrollment.student.birthDate, tz);
    const primaryGuardian = enrollment.student.guardians[0]?.guardian ?? null;
    const primaryGuardianName = primaryGuardian
      ? `${primaryGuardian.firstName} ${primaryGuardian.lastName}`.trim()
      : '';
    const homeroomName = enrollment.academicGroup.homeroomTeacher?.user
      ? `${enrollment.academicGroup.homeroomTeacher.user.firstName} ${enrollment.academicGroup.homeroomTeacher.user.lastName}`.trim()
      : '';
    const coordinatorName = groupCoord?.user
      ? `${groupCoord.user.firstName} ${groupCoord.user.lastName}`.trim()
      : '';

    const tuition = formatUniversityTuitionValues(params.overrides.tuitionAmount ?? 0);
    const purposeRaw = (params.overrides.purpose ?? params.options.defaultPurpose ?? '').trim();

    const context: Record<string, unknown> = {
      // Institución y ubicación
      colegio: params.branding.officialName,
      colegio_corto: params.branding.shortName,
      lema: params.branding.slogan ?? '',
      decreto_aprobacion: params.branding.approvalResolution ?? '',
      nit: params.branding.nit ?? '',
      dane: params.branding.daneCode ?? '',
      icfes: params.branding.icfesCode ?? '',
      caracter_institucion: charLabel.upper,
      caracter_institucion_minuscula: charLabel.lower,
      calendario: formatCalendarCertificateLabel(params.schoolMeta.calendarType),
      pais: params.schoolMeta.countryCode === 'CO' ? 'Colombia' : params.schoolMeta.countryCode,
      departamento: campus.departmentName ?? params.branding.departmentName ?? '',
      municipio,
      direccion_colegio: params.branding.address ?? '',
      telefono_colegio: params.branding.phone ?? '',
      correo_colegio: params.branding.publicEmail ?? '',
      sitio_web: params.branding.websiteUrl ?? '',

      // Sede y grupo
      sede: campus.name,
      sede_codigo: campus.code,
      sede_dane: campus.daneCampusCode || params.branding.daneCode || '',
      sede_icfes: campus.icfesCode || params.branding.icfesCode || '',
      jornada: shift.name,
      grado: grade.name,
      grupo: groupShort,
      nivel_educativo: getEducationLevelCertificateLabel(grade.educationLevel),
      director_grupo: homeroomName,
      coordinador: coordinatorName,

      // Estudiante
      estudiante: studentFullName,
      estudiante_apellidos_nombres: buildSurnameFirstStudentName(enrollment.student),
      nombres: [enrollment.student.firstName, enrollment.student.middleName].filter(Boolean).join(' '),
      apellidos: [enrollment.student.lastName, enrollment.student.secondLastName].filter(Boolean).join(' '),
      tipo_documento: enrollment.student.documentType,
      tipo_documento_nombre: docTypeFull,
      numero_documento: enrollment.student.documentNumber,
      documento: `${enrollment.student.documentType} ${enrollment.student.documentNumber}`,
      documento_completo: `${docTypeFull} Nro. ${enrollment.student.documentNumber}`,
      codigo_estudiante: enrollment.student.studentCode,
      fecha_nacimiento: birthParts?.shortDate ?? '',
      sexo: getBiologicalSexLabel(enrollment.student.biologicalSex),
      direccion_estudiante: enrollment.student.residenceAddress ?? '',
      celular_estudiante: primaryGuardian?.phone ?? '',
      correo_estudiante: primaryGuardian?.email ?? '',
      acudiente_principal: primaryGuardianName,

      // Matrícula y fechas
      codigo_matricula: enrollment.enrollmentCode,
      anio: String(enrollment.academicYear.yearCode),
      anio_nombre: enrollment.academicYear.name,
      ...statusTexts,
      fecha_matricula: matParts?.shortDate ?? '',
      fecha_matricula_larga: matParts?.longDate ?? '',
      fecha_retiro: retParts?.shortDate ?? '',
      fecha_retiro_larga: retParts?.longDate ?? '',
      tiene_fecha_retiro: Boolean(retParts),
      texto_fecha_matricula: textoFechaMatricula,
      texto_fecha_retiro: textoFechaRetiro,

      // Expedición y trámite
      consecutivo: params.consecutiveDisplay,
      codigo_verificacion: params.verificationCode,
      dia_expedicion: expParts.day,
      dia_expedicion_letras: expParts.dayName,
      mes_expedicion: expParts.month,
      mes_expedicion_letras: expParts.monthName,
      anio_expedicion: expParts.year,
      fecha: expParts.shortDate,
      fecha_larga: expParts.longDateLower,
      fecha_emision_hora: expParts.dateTime,
      ciudad_expedicion: municipio,
      usuario_emisor: params.actorName,
      proposito: purposeRaw,
      observaciones: (params.overrides.observations ?? '').trim(),

      // Promoción y calificaciones
      mostrar_columna_nota: mostrarColumnaNota,
      tabla_colspan: mostrarColumnaNota ? 5 : 4,
      tiene_asignaturas: asignaturas.length > 0,
      asignaturas,
      notas: asignaturas,
      tiene_recuperaciones: recuperaciones.length > 0,
      recuperaciones,
      promedio_general: promedioGeneral,
      estado_promocion: estadoPromocion,
      escala_convencion: escalaConvencion,
      escala_niveles: escalaNiveles,

      // Años anteriores
      tiene_historial_anios: historialAnios.length > 0,
      total_anios_cursados: historialAnios.length,
      historial_anios: historialAnios,

      // Intensidad horaria
      total_horas_semanales:
        totalWeeklyHours > 0
          ? totalWeeklyHours
          : 'SIN INTENSIDAD HORARIA CONFIGURADA EN LA MALLA',
      semanas_lectivas: weeks,
      total_horas_anuales: totalWeeklyHours * weeks,
      tiene_intensidad_horaria: intensidadHoraria.length > 0,
      intensidad_horaria: intensidadHoraria,

      // Certificado Universidad
      universidad:
        params.overrides.universityName?.trim() || 'la entidad solicitante',
      ...tuition,

      // Autoridades y legal
      rector: params.branding.rectorName ?? 'Rectoría Institucional',
      secretaria: params.branding.secretaryName ?? 'Secretaría Académica',
      nota_firma_mecanica: params.options.decree2150NoteText,
    };

    return {
      enrollment,
      studentFullName,
      primaryGuardianName,
      groupLabel: formatAcademicGroupLabel(enrollment.academicGroup),
      context,
    };
  }

  // ===========================================================================
  // 3. VISTA PREVIA HTML EN VIVO Y VISTA PREVIA PDF REAL (SIN ENSUCIAR BD)
  // ===========================================================================

  private async resolvePreviewPayload(
    dto: CertificateTemplatePreviewInput,
    actor: TenantAccessJwtPayload,
  ): Promise<{
    html: string;
    warnings: TemplateValidationIssue[];
    consecutivePreview: string;
    usedRealStudent: boolean;
    effectiveTemplateCode: string;
    redirectedFromWithdrawn: boolean;
    pageFormat: PdfPageFormatCode;
    orientation: PdfOrientationCode;
    showPageNumbers: boolean;
    footerText: { line1: string | null; line2: string | null } | null;
    printLayout: CertificatePrintLayoutSettings;
    filename: string;
  }> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.ensureSystemTemplatesSeeded();

    let savedTemplate = dto.certificateTemplateId
      ? await prisma.certificateTemplate.findUnique({ where: { id: dto.certificateTemplateId } })
      : dto.certificateCode
        ? await prisma.certificateTemplate.findUnique({ where: { code: dto.certificateCode } })
        : null;

    let redirectedFromWithdrawn = false;
    if (
      savedTemplate &&
      dto.enrollmentId &&
      dto.applyWithdrawnFallback !== false &&
      resolveCertificateTemplateOptions(savedTemplate.optionsJson).fallbackToEnrollmentIfWithdrawn
    ) {
      const enrStatus = await prisma.enrollment.findFirst({
        where: { id: dto.enrollmentId, deletedAt: null },
        select: { status: true },
      });
      if (enrStatus?.status === 'RETIRADO') {
        const fallbackTpl = await prisma.certificateTemplate.findUnique({
          where: { code: 'CONSTANCIA_MATRICULA' },
        });
        if (fallbackTpl && dto.htmlTemplate === undefined) {
          savedTemplate = fallbackTpl;
          redirectedFromWithdrawn = true;
        }
      }
    }

    const templateCode = savedTemplate?.code ?? dto.certificateCode ?? 'CERTIFICADO_PERSONALIZADO';
    const templateName = dto.name?.trim() || savedTemplate?.name || 'Certificado Oficial';
    const rawHtml =
      dto.htmlTemplate ?? savedTemplate?.htmlTemplate ?? NEW_CUSTOM_CERTIFICATE_STARTER_HTML;
    const rawCss = dto.cssTemplate ?? savedTemplate?.cssTemplate ?? NEW_CUSTOM_CERTIFICATE_STARTER_CSS;

    const warnings = validateSafeTemplateSyntax(
      rawHtml,
      rawCss,
      KNOWN_CERTIFICATE_VARIABLE_PATHS,
    );

    const savedOptions = resolveCertificateTemplateOptions(savedTemplate?.optionsJson);
    const options = resolveCertificateTemplateOptions({
      ...savedOptions,
      ...(dto.optionsJson ?? {}),
      printLayout: resolveCertificatePrintLayout({
        ...savedOptions.printLayout,
        ...(dto.optionsJson?.printLayout ?? {}),
        ...(dto.printLayoutOverride ?? {}),
      }),
    });

    const headerMode = (dto.headerMode ??
      savedTemplate?.headerMode ??
      'INHERIT_DEFAULT') as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE';
    const footerMode = (dto.footerMode ??
      savedTemplate?.footerMode ??
      'INHERIT_DEFAULT') as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE';
    const pageFormat = (dto.pageFormat ??
      savedTemplate?.pageFormat ??
      'LETTER') as 'INHERIT' | PdfPageFormatCode;
    const orientation = (dto.orientation ??
      savedTemplate?.orientation ??
      'PORTRAIT') as PdfOrientationCode;
    const signaturesJson = dto.signaturesJson ?? savedTemplate?.signaturesJson ?? defaultRectorSignatureConfig();

    const issuerUser = await prisma.user.findUnique({
      where: { id: actor.sub },
      select: { firstName: true, lastName: true, email: true },
    });
    const actorName = issuerUser
      ? `${issuerUser.firstName} ${issuerUser.lastName}`.trim() || issuerUser.email
      : actor.email;

    let enrollmentActorInfo: {
      academicGroupId?: string;
      student?: { fullName: string; documentType: string; documentNumber: string };
      primaryGuardian?: { fullName: string } | null;
    } = {};

    if (dto.enrollmentId) {
      const quickEnr = await prisma.enrollment.findFirst({
        where: { id: dto.enrollmentId, deletedAt: null },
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
      });
      if (quickEnr) {
        const g = quickEnr.student.guardians[0]?.guardian ?? null;
        enrollmentActorInfo = {
          academicGroupId: quickEnr.academicGroupId,
          student: {
            fullName: buildNaturalStudentName(quickEnr.student),
            documentType: quickEnr.student.documentType,
            documentNumber: quickEnr.student.documentNumber,
          },
          primaryGuardian: g ? { fullName: `${g.firstName} ${g.lastName}`.trim() } : null,
        };
      }
    }

    const docKind = resolveDocumentKindForCertificateCode(templateCode);
    const { branding, spec, schoolConfig } =
      await this.templateStudio.buildCertificateModularSpecAndBranding({
        documentKind: docKind,
        templateCode,
        htmlTemplate: rawHtml,
        cssTemplate: rawCss,
        headerMode,
        headerPresetCode: (dto.headerPresetCode ?? savedTemplate?.headerPresetCode ?? null) as HeaderPresetCode | null,
        headerOverridesJson: dto.headerOverridesJson ?? savedTemplate?.headerOverridesJson,
        footerMode,
        footerPresetCode: (dto.footerPresetCode ?? savedTemplate?.footerPresetCode ?? null) as FooterPresetCode | null,
        footerOverridesJson: dto.footerOverridesJson ?? savedTemplate?.footerOverridesJson,
        pageFormat,
        orientation,
        signaturesJson,
        actors: {
          issuerUserId: actor.sub,
          ...enrollmentActorInfo,
        },
        isPreview: !dto.enrollmentId,
      });

    const now = new Date();
    const yearNow = now.getFullYear();
    const consecutivePreview = 'VISTA PREVIA';
    const previewCode = `CD-${yearNow}-MUESTRA`;
    const previewVerifyUrl = this.buildPublicVerifyUrl(previewCode);
    const qrSvg = await this.pdfRenderer.generateQrSvg(previewVerifyUrl);

    let context: Record<string, unknown>;
    let badgeSub = `${yearNow} · ${previewCode}`;
    let usedRealStudent = false;

    if (dto.enrollmentId) {
      const built = await this.buildRealEnrollmentContext({
        enrollmentId: dto.enrollmentId,
        branding,
        schoolMeta: schoolConfig,
        options,
        overrides: {
          universityName: dto.universityName,
          tuitionAmount: dto.tuitionAmount,
          showNumericScoreMode: dto.showNumericScoreMode,
          previousYearsFilter: dto.previousYearsFilter,
          selectedAcademicYearIds: dto.selectedAcademicYearIds,
          weeksPerYear: dto.weeksPerYear,
          purpose: dto.purpose,
          observations: dto.observations,
        },
        consecutiveDisplay: consecutivePreview,
        verificationCode: previewCode,
        issuedAt: now,
        actor,
        actorName,
      });
      context = built.context;
      badgeSub = `${built.enrollment.academicYear.yearCode} · ${previewCode}`;
      usedRealStudent = true;
    } else {
      context = this.buildSampleContext({
        branding,
        schoolMeta: schoolConfig,
        options,
        overrides: {
          universityName: dto.universityName,
          tuitionAmount: dto.tuitionAmount,
          showNumericScoreMode: dto.showNumericScoreMode,
          weeksPerYear: dto.weeksPerYear,
          purpose: dto.purpose,
          observations: dto.observations,
        },
        consecutiveDisplay: consecutivePreview,
        verificationCode: previewCode,
        issuedAt: now,
        actorName,
      });
    }

    const html = composeEditableCertificatesDocumentHtml(
      branding,
      spec,
      `Vista Previa — ${templateName}`,
      [
        {
          titleLabel: templateName,
          badgeSub,
          htmlTemplate: rawHtml,
          context,
          spec,
          stamp: {
            verificationCode: previewCode,
            verifyUrl: previewVerifyUrl,
            qrSvg,
            issuedAt: now,
            issuedByName: actorName,
          },
          showDoubleBorder: options.showDoubleBorder,
          showApprovalDecreeBlock: options.showApprovalDecreeBlock,
          showDecree2150Note: options.showDecree2150Note,
          decree2150NoteText: options.decree2150NoteText,
          printLayout: options.printLayout,
        },
      ],
    );

    const footerText = buildModularPageFooterText(branding, spec, {
      issuedByName: actorName,
    });
    return {
      html,
      warnings,
      consecutivePreview,
      usedRealStudent,
      effectiveTemplateCode: templateCode,
      redirectedFromWithdrawn,
      pageFormat: spec.pageFormat,
      orientation: spec.orientation,
      showPageNumbers: spec.footerConfig.showPageNumbers,
      footerText,
      printLayout: options.printLayout,
      filename: `vista_previa_${sanitizeFilenameSlug(templateCode.toLowerCase())}.pdf`,
    };
  }

  async previewCertificateHtml(dto: CertificateTemplatePreviewInput, actor: TenantAccessJwtPayload) {
    const res = await this.resolvePreviewPayload(dto, actor);
    return {
      html: res.html,
      warnings: res.warnings,
      consecutivePreview: res.consecutivePreview,
      usedRealStudent: res.usedRealStudent,
      effectiveTemplateCode: res.effectiveTemplateCode,
      redirectedFromWithdrawn: res.redirectedFromWithdrawn,
    };
  }

  async previewCertificatePdf(dto: CertificateTemplatePreviewInput, actor: TenantAccessJwtPayload) {
    const res = await this.resolvePreviewPayload(dto, actor);
    const landscape = res.orientation === 'LANDSCAPE';
    const margin = resolveCertificatePageMargins(
      res.printLayout.marginPreset,
      res.footerText,
      res.showPageNumbers,
    );
    const buffer = await this.pdfRenderer.renderHtmlToPdf(res.html, {
      format: res.pageFormat,
      landscape,
      showPageNumbers: res.showPageNumbers,
      footerText: res.footerText,
      margin,
      certificateAutoFit: {
        enabled: true,
        manualScalePct: res.printLayout.scalePct,
      },
    });

    return {
      buffer,
      filename: res.filename,
    };
  }

  // ===========================================================================
  // 3B. BÚSQUEDA EN VIVO DE ESTUDIANTES (NOMBRES O ID, MÁX. 10) Y ELEGIBILIDAD
  // ===========================================================================

  async searchStudentsForCertificates(rawQuery?: string, requestedLimit = 10) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const q = (rawQuery ?? '').trim();
    if (q.length < 2) {
      return [];
    }

    const limit = Math.max(1, Math.min(10, Number.isFinite(requestedLimit) ? requestedLimit : 10));
    const tokens = q
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 6);
    const cleanDoc = q.replace(/[\s.,-]+/g, '');

    const students = await prisma.student.findMany({
      where: {
        deletedAt: null,
        AND: tokens.map((tok) => {
          const cleanTok = tok.replace(/[.,-]+/g, '');
          const orBranches: TenantPrisma.StudentWhereInput[] = [
            { documentNumber: { contains: tok } },
            { studentCode: { contains: tok } },
            { firstName: { contains: tok } },
            { middleName: { contains: tok } },
            { lastName: { contains: tok } },
            { secondLastName: { contains: tok } },
          ];
          if (cleanTok && cleanTok !== tok) {
            orBranches.push({ documentNumber: { contains: cleanTok } });
          }
          return { OR: orBranches };
        }),
      },
      select: {
        id: true,
        studentCode: true,
        documentType: true,
        documentNumber: true,
        firstName: true,
        middleName: true,
        lastName: true,
        secondLastName: true,
        _count: {
          select: {
            enrollments: { where: { deletedAt: null } },
          },
        },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      take: limit,
    });

    // Priorizar coincidencia exacta de identificación si existe
    students.sort((a, b) => {
      const aExact = a.documentNumber === q || a.documentNumber === cleanDoc ? 0 : 1;
      const bExact = b.documentNumber === q || b.documentNumber === cleanDoc ? 0 : 1;
      return aExact - bExact;
    });

    return students.map((s) => ({
      id: s.id,
      studentCode: s.studentCode,
      documentType: s.documentType,
      documentNumber: s.documentNumber,
      fullName: buildNaturalStudentName(s),
      enrollmentsCount: s._count.enrollments,
    }));
  }

  async lookupStudentForCertificates(
    query: {
      studentId?: string;
      documentNumber?: string;
      certificateCode?: string;
      previousYearsFilter?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentId = (query.studentId ?? '').trim();
    const rawDoc = (query.documentNumber ?? '').trim();
    const cleanDoc = rawDoc.replace(/[\s.,-]+/g, '');

    if (!studentId && cleanDoc.length < 3) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Selecciona un estudiante o ingresa un número de identificación válido (mínimo 3 caracteres).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const docCandidates = Array.from(new Set([rawDoc, cleanDoc].filter(Boolean)));
    const student = await prisma.student.findFirst({
      where: studentId
        ? { id: studentId, deletedAt: null }
        : {
            deletedAt: null,
            OR: docCandidates.map((d) => ({ documentNumber: d })),
          },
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
    });

    if (!student) {
      return {
        found: false as const,
        student: null,
        summary: {
          totalEnrollments: 0,
          eligibleCount: 0,
          blockedCount: 0,
          promotedOrGraduatedYearsCount: 0,
          formalizedYearsCount: 0,
        },
        enrollments: [],
      };
    }

    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ANY'),
    ]);

    const certificateCode = (query.certificateCode ?? 'CONSTANCIA_MATRICULA').trim().toUpperCase();
    const templateRow =
      certificateCode !== 'FICHA_MATRICULA'
        ? await prisma.certificateTemplate.findUnique({ where: { code: certificateCode } })
        : null;
    const tplOptions = templateRow ? resolveCertificateTemplateOptions(templateRow.optionsJson) : null;
    const effectivePrevFilter: CertificatePreviousYearsFilter =
      query.previousYearsFilter === 'ALL_EXCEPT_CANCELLED'
        ? 'ALL_EXCEPT_CANCELLED'
        : query.previousYearsFilter === 'PROMOTED_ONLY'
          ? 'PROMOTED_ONLY'
          : (tplOptions?.previousYearsStatusFilter ?? 'PROMOTED_ONLY');

    const enrollments = await prisma.enrollment.findMany({
      where: {
        studentId: student.id,
        deletedAt: null,
      },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true, status: true } },
        academicGroup: {
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: {
              select: {
                id: true,
                code: true,
                name: true,
                simatGradeCode: true,
                educationLevel: true,
              },
            },
          },
        },
      },
      orderBy: [{ academicYear: { yearCode: 'desc' } }, { createdAt: 'desc' }],
    });

    // Cargar intensidad horaria semanal por (año, grado) en una sola consulta
    const yearIds = Array.from(new Set(enrollments.map((e) => e.academicYearId)));
    const gradeIds = Array.from(
      new Set(enrollments.map((e) => e.academicGroup.gradeLevelId)),
    );
    const hoursByPair = new Map<string, number>();
    if (yearIds.length > 0 && gradeIds.length > 0) {
      const mallas = await prisma.curriculumPlan.findMany({
        where: {
          academicYearId: { in: yearIds },
          gradeLevelId: { in: gradeIds },
        },
        select: {
          academicYearId: true,
          gradeLevelId: true,
          weeklyHours: true,
        },
      });
      for (const m of mallas) {
        const key = `${m.academicYearId}::${m.gradeLevelId}`;
        hoursByPair.set(key, (hoursByPair.get(key) ?? 0) + Number(m.weeklyHours ?? 0));
      }
    }

    const promotedOrGraduatedYearsCount = enrollments.filter(
      (e) => e.status === 'PROMOVIDO' || e.status === 'GRADUADO',
    ).length;
    const formalizedYearsCount = enrollments.filter(
      (e) => e.status !== 'CANCELADO' && e.status !== 'INSCRITO',
    ).length;
    const eligiblePrevYearsCount =
      effectivePrevFilter === 'ALL_EXCEPT_CANCELLED'
        ? formalizedYearsCount
        : promotedOrGraduatedYearsCount;

    const evaluated = enrollments.map((e) => {
      const weeklyHoursTotal =
        hoursByPair.get(`${e.academicYearId}::${e.academicGroup.gradeLevelId}`) ?? 0;

      let eligible = true;
      let blockReason: string | null = null;

      if (allowedCampuses !== null && !allowedCampuses.includes(e.academicGroup.campusId)) {
        eligible = false;
        blockReason = `Pertenece a la sede ${e.academicGroup.campus.name}, fuera de tu alcance asignado (ABAC-04).`;
      } else if (
        coordinatorGroupIds !== null &&
        !coordinatorGroupIds.includes(e.academicGroupId)
      ) {
        eligible = false;
        blockReason = 'Este grupo no está dentro de tu asignación de coordinación (ABAC-09).';
      } else {
        const check = evaluateCertificateEnrollmentEligibility({
          certificateCode,
          enrollmentStatus: e.status,
          simatGradeCode: e.academicGroup.gradeLevel.simatGradeCode,
          gradeName: e.academicGroup.gradeLevel.name,
          academicYearCode: e.academicYear.yearCode,
          weeklyHoursTotal,
          eligiblePreviousYearsCount: eligiblePrevYearsCount,
          previousYearsFilter: effectivePrevFilter,
          templateOptions: tplOptions
            ? {
                enableUniversityFields: tplOptions.enableUniversityFields,
                enableGradesData: tplOptions.enableGradesData,
                enablePreviousYearsData: tplOptions.enablePreviousYearsData,
                enableHourlyIntensityData: tplOptions.enableHourlyIntensityData,
              }
            : undefined,
        });
        eligible = check.eligible;
        blockReason = check.blockReason;
      }

      return {
        enrollmentId: e.id,
        enrollmentCode: e.enrollmentCode,
        status: e.status,
        statusLabel: ENROLLMENT_STATUS_DISPLAY_LABELS[e.status] ?? e.status,
        academicYearId: e.academicYearId,
        academicYearCode: e.academicYear.yearCode,
        academicYearName: e.academicYear.name,
        campusId: e.academicGroup.campusId,
        campusName: e.academicGroup.campus.name,
        shiftName: e.academicGroup.shift.name,
        gradeLevelId: e.academicGroup.gradeLevelId,
        gradeName: e.academicGroup.gradeLevel.name,
        simatGradeCode: e.academicGroup.gradeLevel.simatGradeCode,
        educationLevel: e.academicGroup.gradeLevel.educationLevel,
        groupLabel: formatAcademicGroupLabel(e.academicGroup),
        weeklyHoursTotal,
        enrolledAt: e.enrolledAt ? e.enrolledAt.toISOString() : null,
        withdrawnAt: e.withdrawnAt ? e.withdrawnAt.toISOString() : null,
        eligible,
        blockReason,
      };
    });

    const eligibleCount = evaluated.filter((x) => x.eligible).length;

    return {
      found: true as const,
      student: {
        id: student.id,
        studentCode: student.studentCode,
        documentType: student.documentType,
        documentNumber: student.documentNumber,
        fullName: buildNaturalStudentName(student),
      },
      summary: {
        totalEnrollments: evaluated.length,
        eligibleCount,
        blockedCount: evaluated.length - eligibleCount,
        promotedOrGraduatedYearsCount,
        formalizedYearsCount,
      },
      enrollments: evaluated,
    };
  }

  // ===========================================================================
  // 4. EMISIÓN OFICIAL INDIVIDUAL O POR LOTE (CONSECUTIVO ANUAL + QR + SHA-256)
  // ===========================================================================

  async emitCertificates(
    dto: CertificateEmitInput,
    actor: TenantAccessJwtPayload,
    meta: DocumentRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.ensureSystemTemplatesSeeded();

    const baseTemplate = dto.certificateTemplateId
      ? await prisma.certificateTemplate.findUnique({ where: { id: dto.certificateTemplateId } })
      : dto.certificateCode
        ? await prisma.certificateTemplate.findUnique({ where: { code: dto.certificateCode } })
        : null;

    if (!baseTemplate) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontró la plantilla de certificado seleccionada.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (!baseTemplate.isActive) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La plantilla "${baseTemplate.name}" se encuentra desactivada. Actívala en Plantillas PDF antes de emitirla.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    // Resolver matrículas destino (1 estudiante, selección múltiple o grupo completo)
    let targetEnrollmentIds: string[] = [];
    if (dto.enrollmentIds && dto.enrollmentIds.length > 0) {
      targetEnrollmentIds = Array.from(new Set(dto.enrollmentIds));
    } else if (dto.enrollmentId) {
      targetEnrollmentIds = [dto.enrollmentId];
    } else if (dto.academicGroupId) {
      const group = await prisma.academicGroup.findFirst({
        where: { id: dto.academicGroupId, deletedAt: null },
        select: { id: true, campusId: true, academicYearId: true },
      });
      if (!group) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'No se encontró el grupo académico seleccionado.',
          HttpStatus.NOT_FOUND,
        );
      }
      await this.abacService.assertCampusAccess(actor.sub, group.campusId);
      await this.abacService.assertCoordinatorGroupAccess(
        actor,
        group.id,
        group.academicYearId,
        'ANY',
      );

      const groupEnrollments = await prisma.enrollment.findMany({
        where: {
          academicGroupId: group.id,
          deletedAt: null,
          status: { notIn: ['CANCELADO', 'INSCRITO'] },
        },
        include: {
          student: { select: { lastName: true, secondLastName: true, firstName: true } },
        },
      });
      groupEnrollments.sort((a, b) =>
        buildSurnameFirstStudentName(a.student).localeCompare(
          buildSurnameFirstStudentName(b.student),
          'es',
        ),
      );
      targetEnrollmentIds = groupEnrollments.map((e) => e.id);
    }

    if (targetEnrollmentIds.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No se encontraron matrículas válidas para emitir el certificado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const governance = await this.loadCertificateGovernance();
    if (targetEnrollmentIds.length > 1 && !governance.effective.allowBatchEmission) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `Tu plan (${governance.subscriptionPlan}) permite únicamente emisión individual (1 estudiante a la vez). Actualiza a STANDARD o solicita una excepción en SuperAdmin para emitir por lote.`,
        HttpStatus.FORBIDDEN,
      );
    }
    if (targetEnrollmentIds.length > governance.effective.maxBatchSize) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `El lote seleccionado tiene ${targetEnrollmentIds.length} estudiante(s), pero el límite de tu plan (${governance.subscriptionPlan}) es de ${governance.effective.maxBatchSize} certificados por emisión.`,
        HttpStatus.FORBIDDEN,
      );
    }

    const baseOptions = resolveCertificateTemplateOptions(baseTemplate.optionsJson);
    const withdrawnFallbackTemplate =
      baseOptions.fallbackToEnrollmentIfWithdrawn && dto.applyWithdrawnFallback !== false
        ? await prisma.certificateTemplate.findUnique({ where: { code: 'CONSTANCIA_MATRICULA' } })
        : null;

    // Validar elegibilidad entre el tipo de certificado y cada matrícula destino
    const isSingleOrExplicit = !dto.academicGroupId;
    const preCheckEnrollments = await prisma.enrollment.findMany({
      where: { id: { in: targetEnrollmentIds }, deletedAt: null },
      include: {
        academicYear: { select: { id: true, yearCode: true } },
        academicGroup: {
          include: {
            gradeLevel: {
              select: { id: true, name: true, simatGradeCode: true },
            },
          },
        },
      },
    });
    const preCheckMap = new Map(preCheckEnrollments.map((e) => [e.id, e]));

    const needsHoursCheck =
      baseTemplate.code === 'CONSTANCIA_INTENSIDAD_HORARIA' ||
      baseOptions.enableHourlyIntensityData;
    const hoursMapForEmit = new Map<string, number>();
    if (needsHoursCheck && preCheckEnrollments.length > 0) {
      const mallas = await prisma.curriculumPlan.findMany({
        where: {
          academicYearId: {
            in: Array.from(new Set(preCheckEnrollments.map((e) => e.academicYearId))),
          },
          gradeLevelId: {
            in: Array.from(new Set(preCheckEnrollments.map((e) => e.academicGroup.gradeLevelId))),
          },
        },
        select: { academicYearId: true, gradeLevelId: true, weeklyHours: true },
      });
      for (const m of mallas) {
        const key = `${m.academicYearId}::${m.gradeLevelId}`;
        hoursMapForEmit.set(key, (hoursMapForEmit.get(key) ?? 0) + Number(m.weeklyHours ?? 0));
      }
    }

    const effectivePrevFilterEmit: CertificatePreviousYearsFilter =
      dto.previousYearsFilter ?? baseOptions.previousYearsStatusFilter ?? 'PROMOTED_ONLY';
    const needsHistoryCheck =
      baseTemplate.code === 'CONSTANCIA_ANIOS_ANTERIORES' ||
      baseOptions.enablePreviousYearsData;
    const historyCountByStudent = new Map<string, number>();
    if (needsHistoryCheck && preCheckEnrollments.length > 0) {
      const stIds = Array.from(new Set(preCheckEnrollments.map((e) => e.studentId)));
      const allHist = await prisma.enrollment.findMany({
        where: {
          studentId: { in: stIds },
          deletedAt: null,
          status:
            effectivePrevFilterEmit === 'ALL_EXCEPT_CANCELLED'
              ? { notIn: ['CANCELADO', 'INSCRITO'] }
              : { in: ['PROMOVIDO', 'GRADUADO'] },
        },
        select: { studentId: true },
      });
      for (const h of allHist) {
        historyCountByStudent.set(h.studentId, (historyCountByStudent.get(h.studentId) ?? 0) + 1);
      }
    }

    const eligibleIds: string[] = [];
    for (const eid of targetEnrollmentIds) {
      const enr = preCheckMap.get(eid);
      if (!enr) continue;
      const allowRetiredFallbackHere =
        !isSingleOrExplicit &&
        enr.status === 'RETIRADO' &&
        Boolean(withdrawnFallbackTemplate) &&
        baseTemplate.code !== withdrawnFallbackTemplate?.code;

      if (allowRetiredFallbackHere) {
        eligibleIds.push(eid);
        continue;
      }

      const check = evaluateCertificateEnrollmentEligibility({
        certificateCode: baseTemplate.code,
        enrollmentStatus: enr.status,
        simatGradeCode: enr.academicGroup.gradeLevel.simatGradeCode,
        gradeName: enr.academicGroup.gradeLevel.name,
        academicYearCode: enr.academicYear.yearCode,
        weeklyHoursTotal: needsHoursCheck
          ? (hoursMapForEmit.get(`${enr.academicYearId}::${enr.academicGroup.gradeLevelId}`) ?? 0)
          : undefined,
        eligiblePreviousYearsCount: needsHistoryCheck
          ? (historyCountByStudent.get(enr.studentId) ?? 0)
          : undefined,
        previousYearsFilter: effectivePrevFilterEmit,
        templateOptions: {
          enableUniversityFields: baseOptions.enableUniversityFields,
          enableGradesData: baseOptions.enableGradesData,
          enablePreviousYearsData: baseOptions.enablePreviousYearsData,
          enableHourlyIntensityData: baseOptions.enableHourlyIntensityData,
        },
      });

      if (!check.eligible) {
        if (isSingleOrExplicit) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            check.blockReason ||
              `La matrícula seleccionada no es elegible para emitir "${baseTemplate.name}".`,
            HttpStatus.BAD_REQUEST,
            [{ field: 'enrollmentId', message: check.blockReason || 'Matrícula no elegible' }],
          );
        }
        continue;
      }
      eligibleIds.push(eid);
    }

    if (eligibleIds.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `Ninguna matrícula del grupo cumple los requisitos para emitir "${baseTemplate.name}".`,
        HttpStatus.BAD_REQUEST,
      );
    }
    targetEnrollmentIds = eligibleIds;

    const issuerUser = await prisma.user.findUnique({
      where: { id: actor.sub },
      select: { firstName: true, lastName: true, email: true },
    });
    const actorName = issuerUser
      ? `${issuerUser.firstName} ${issuerUser.lastName}`.trim() || issuerUser.email
      : actor.email;

    const now = new Date();
    const consecutiveYear = Number.parseInt(
      formatSpanishDateParts(now, 'America/Bogota')?.year ?? String(now.getFullYear()),
      10,
    );

    // Pre-reservar el consecutivo base (la persistencia final revalida atómicamente en transacción)
    const maxAgg = await prisma.issuedDocument.aggregate({
      where: { consecutiveYear },
      _max: { consecutiveNumber: true },
    });
    let nextConsecutive = (maxAgg._max.consecutiveNumber ?? 0) + 1;

    const renderItems: EditableCertificateRenderItem[] = [];
    let primaryBranding: DocumentBrandingContext | null = null;
    let primarySpec: EditableCertificateRenderItem['spec'] | null = null;
    let primaryPrintLayout: CertificatePrintLayoutSettings | null = null;

    const preparedRecords: Array<{
      enrollmentId: string;
      studentId: string;
      studentFullName: string;
      studentDocumentMasked: string;
      studentDocumentNumber: string;
      academicYearCode: number;
      campusId: string;
      campusName: string;
      shiftName: string;
      gradeName: string;
      groupLabel: string;
      enrollmentCode: string;
      enrollmentStatus: string;
      documentKind: DocumentKindCode;
      templateId: string;
      templateCode: string;
      templateName: string;
      redirectedFromWithdrawn: boolean;
      consecutiveYear: number;
      consecutiveNumber: number;
      verificationCode: string;
      verifyUrl: string;
    }> = [];

    for (const enrollmentId of targetEnrollmentIds) {
      const quickEnr = await prisma.enrollment.findFirst({
        where: { id: enrollmentId, deletedAt: null },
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
      });
      if (!quickEnr) continue;

      const useWithdrawnFallback = Boolean(
        withdrawnFallbackTemplate &&
          quickEnr.status === 'RETIRADO' &&
          baseTemplate.code !== withdrawnFallbackTemplate.code,
      );
      const effectiveTpl = useWithdrawnFallback ? withdrawnFallbackTemplate! : baseTemplate;
      const effectiveOptions = resolveCertificateTemplateOptions(effectiveTpl.optionsJson);
      const effectivePrintLayout = resolveCertificatePrintLayout({
        ...effectiveOptions.printLayout,
        ...(dto.printLayoutOverride ?? {}),
      });
      const effectivePageFormat = (
        dto.pageFormatOverride && dto.pageFormatOverride !== 'INHERIT'
          ? dto.pageFormatOverride
          : effectiveTpl.pageFormat
      ) as 'INHERIT' | PdfPageFormatCode;
      const effectiveKind = resolveDocumentKindForCertificateCode(effectiveTpl.code);

      const g = quickEnr.student.guardians[0]?.guardian ?? null;
      const { branding, spec, schoolConfig } =
        await this.templateStudio.buildCertificateModularSpecAndBranding({
          documentKind: effectiveKind,
          templateCode: effectiveTpl.code,
          htmlTemplate: effectiveTpl.htmlTemplate,
          cssTemplate: effectiveTpl.cssTemplate,
          headerMode: effectiveTpl.headerMode as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE',
          headerPresetCode: effectiveTpl.headerPresetCode as HeaderPresetCode | null,
          headerOverridesJson: effectiveTpl.headerOverridesJson,
          footerMode: effectiveTpl.footerMode as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE',
          footerPresetCode: effectiveTpl.footerPresetCode as FooterPresetCode | null,
          footerOverridesJson: effectiveTpl.footerOverridesJson,
          pageFormat: effectivePageFormat,
          orientation: effectiveTpl.orientation as PdfOrientationCode,
          signaturesJson: effectiveTpl.signaturesJson,
          actors: {
            academicGroupId: quickEnr.academicGroupId,
            issuerUserId: actor.sub,
            student: {
              fullName: buildNaturalStudentName(quickEnr.student),
              documentType: quickEnr.student.documentType,
              documentNumber: quickEnr.student.documentNumber,
            },
            primaryGuardian: g ? { fullName: `${g.firstName} ${g.lastName}`.trim() } : null,
          },
          isPreview: false,
        });

      const consecutiveNumber = nextConsecutive;
      nextConsecutive += 1;

      const verificationCode = this.generateVerificationCode(consecutiveYear);
      const verifyUrl = this.buildPublicVerifyUrl(verificationCode, meta);
      const qrSvg = await this.pdfRenderer.generateQrSvg(verifyUrl);

      const built = await this.buildRealEnrollmentContext({
        enrollmentId,
        branding,
        schoolMeta: schoolConfig,
        options: effectiveOptions,
        overrides: {
          universityName: dto.universityName,
          tuitionAmount: dto.tuitionAmount,
          showNumericScoreMode: dto.showNumericScoreMode,
          previousYearsFilter: dto.previousYearsFilter,
          selectedAcademicYearIds: dto.selectedAcademicYearIds,
          weeksPerYear: dto.weeksPerYear,
          purpose: dto.purpose,
          observations: dto.observations,
        },
        consecutiveDisplay: String(consecutiveNumber),
        verificationCode,
        issuedAt: now,
        actor,
        actorName,
      });

      if (!primaryBranding) primaryBranding = branding;
      if (!primarySpec) primarySpec = spec;
      if (!primaryPrintLayout) primaryPrintLayout = effectivePrintLayout;

      renderItems.push({
        titleLabel: effectiveTpl.name,
        badgeSub: `${built.enrollment.academicYear.yearCode} · Nro. ${consecutiveNumber} · ${verificationCode}`,
        htmlTemplate: effectiveTpl.htmlTemplate,
        context: built.context,
        spec,
        stamp: {
          verificationCode,
          verifyUrl,
          qrSvg,
          issuedAt: now,
          issuedByName: actorName,
        },
        showDoubleBorder: effectiveOptions.showDoubleBorder,
        showApprovalDecreeBlock: effectiveOptions.showApprovalDecreeBlock,
        showDecree2150Note: effectiveOptions.showDecree2150Note,
        decree2150NoteText: effectiveOptions.decree2150NoteText,
        printLayout: effectivePrintLayout,
      });

      preparedRecords.push({
        enrollmentId: built.enrollment.id,
        studentId: built.enrollment.studentId,
        studentFullName: built.studentFullName,
        studentDocumentMasked: `${built.enrollment.student.documentType} ${maskDocumentNumber(built.enrollment.student.documentNumber)}`,
        studentDocumentNumber: built.enrollment.student.documentNumber,
        academicYearCode: built.enrollment.academicYear.yearCode,
        campusId: built.enrollment.academicGroup.campusId,
        campusName: built.enrollment.academicGroup.campus.name,
        shiftName: built.enrollment.academicGroup.shift.name,
        gradeName: built.enrollment.academicGroup.gradeLevel.name,
        groupLabel: built.groupLabel,
        enrollmentCode: built.enrollment.enrollmentCode,
        enrollmentStatus: built.enrollment.status,
        documentKind: effectiveKind,
        templateId: effectiveTpl.id,
        templateCode: effectiveTpl.code,
        templateName: effectiveTpl.name,
        redirectedFromWithdrawn: useWithdrawnFallback,
        consecutiveYear,
        consecutiveNumber,
        verificationCode,
        verifyUrl,
      });
    }

    if (renderItems.length === 0 || !primaryBranding || !primarySpec) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se pudo construir ningún certificado con las matrículas seleccionadas.',
        HttpStatus.NOT_FOUND,
      );
    }

    const documentTitle =
      preparedRecords.length === 1
        ? `${preparedRecords[0].templateName} — ${preparedRecords[0].studentFullName}`
        : `${baseTemplate.name} — Lote (${preparedRecords.length} estudiantes)`;

    const html = composeEditableCertificatesDocumentHtml(
      primaryBranding,
      primarySpec,
      documentTitle,
      renderItems,
    );

    const landscape = primarySpec.orientation === 'LANDSCAPE';
    const footerText = buildModularPageFooterText(primaryBranding, primarySpec, {
      issuedByName: actorName,
    });
    const effectiveMarginPreset = primaryPrintLayout?.marginPreset ?? 'NORMAL';
    const margin = resolveCertificatePageMargins(
      effectiveMarginPreset,
      footerText,
      primarySpec.footerConfig.showPageNumbers,
    );
    const pdfBuffer = await this.pdfRenderer.renderHtmlToPdf(html, {
      format: primarySpec.pageFormat,
      landscape,
      showPageNumbers: primarySpec.footerConfig.showPageNumbers,
      footerText,
      margin,
      certificateAutoFit: {
        enabled: true,
        manualScalePct: primaryPrintLayout?.scalePct ?? 100,
      },
    });

    const filename =
      preparedRecords.length === 1
        ? `${sanitizeFilenameSlug(preparedRecords[0].templateCode)}_${sanitizeFilenameSlug(preparedRecords[0].studentDocumentNumber)}_N${preparedRecords[0].consecutiveNumber}.pdf`
        : `${sanitizeFilenameSlug(baseTemplate.code)}_LOTE_${preparedRecords.length}_${consecutiveYear}.pdf`;

    const storedFile = await this.storageService.saveTenantFile({
      buffer: pdfBuffer,
      originalFilename: filename,
      declaredMime: 'application/pdf',
      category: 'documents',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
    });

    const createdIssued = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const rec of preparedRecords) {
        const issued = await tx.issuedDocument.create({
          data: {
            documentKind: rec.documentKind,
            verificationCode: rec.verificationCode,
            consecutiveYear: rec.consecutiveYear,
            consecutiveNumber: rec.consecutiveNumber,
            studentId: rec.studentId,
            academicYearCode: rec.academicYearCode,
            fileId: storedFile.id,
            sha256Checksum: storedFile.sha256Checksum,
            issuedById: actor.sub,
            issuedAt: now,
            metadataJson: {
              enrollmentId: rec.enrollmentId,
              enrollmentCode: rec.enrollmentCode,
              enrollmentStatus: rec.enrollmentStatus,
              studentName: rec.studentFullName,
              studentDocumentMasked: rec.studentDocumentMasked,
              campusId: rec.campusId,
              campusName: rec.campusName,
              shiftName: rec.shiftName,
              gradeName: rec.gradeName,
              groupLabel: rec.groupLabel,
              certificateTemplateId: rec.templateId,
              certificateTemplateCode: rec.templateCode,
              certificateTemplateName: rec.templateName,
              consecutiveYear: rec.consecutiveYear,
              consecutiveNumber: rec.consecutiveNumber,
              redirectedFromWithdrawn: rec.redirectedFromWithdrawn,
              batchSize: preparedRecords.length,
              universityName: dto.universityName ?? null,
              tuitionAmount: dto.tuitionAmount ?? null,
              purpose: dto.purpose ?? null,
              issuedByName: actorName,
              verifyUrl: rec.verifyUrl,
            } as TenantPrisma.InputJsonValue,
          },
          include: {
            file: { select: { id: true, originalFilename: true, sizeBytes: true } },
          },
        });
        results.push({ issued, rec });
      }
      return results;
    });

    const first = createdIssued[0];
    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CERTIFICATE_PDF_EMITTED',
      entityType: 'IssuedDocument',
      entityId: first.issued.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        templateCode: baseTemplate.code,
        totalGenerated: createdIssued.length,
        consecutiveYear,
        firstConsecutiveNumber: first.rec.consecutiveNumber,
        lastConsecutiveNumber: createdIssued[createdIssued.length - 1].rec.consecutiveNumber,
        fileId: storedFile.id,
      },
    });

    return {
      id: first.issued.id,
      documentKind: first.issued.documentKind,
      documentKindLabel: first.rec.templateName,
      certificateTemplateCode: first.rec.templateCode,
      certificateTemplateName: first.rec.templateName,
      consecutiveYear: first.rec.consecutiveYear,
      consecutiveNumber: first.rec.consecutiveNumber,
      verificationCode: first.issued.verificationCode,
      verifyUrl: first.rec.verifyUrl,
      sha256Checksum: first.issued.sha256Checksum,
      fileId: storedFile.id,
      filename: storedFile.originalFilename,
      sizeBytes: storedFile.sizeBytes,
      academicYearCode: first.issued.academicYearCode,
      issuedAt: first.issued.issuedAt.toISOString(),
      downloadUrl: `/api/documents/${first.issued.id}/download`,
      previewUrl: `/api/documents/${first.issued.id}/download?inline=1`,
      totalGenerated: createdIssued.length,
      redirectedCount: preparedRecords.filter((r) => r.redirectedFromWithdrawn).length,
      items: createdIssued.map(({ issued, rec }) => ({
        id: issued.id,
        studentName: rec.studentFullName,
        consecutiveNumber: rec.consecutiveNumber,
        consecutiveYear: rec.consecutiveYear,
        verificationCode: issued.verificationCode,
        verifyUrl: rec.verifyUrl,
        templateCode: rec.templateCode,
        templateName: rec.templateName,
        redirectedFromWithdrawn: rec.redirectedFromWithdrawn,
      })),
    };
  }
}
