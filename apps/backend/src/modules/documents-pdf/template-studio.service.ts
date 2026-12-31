import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import {
  BUILTIN_DOCUMENT_LAYOUTS,
  CERTIFICATE_DOCUMENT_KINDS,
  DOCUMENT_KINDS,
  ErrorCode,
  FOOTER_PRESET_CATALOG,
  FORMAT_FAMILY_CATALOG,
  HEADER_PRESET_CATALOG,
  SIGNATURE_SOURCE_CATALOG,
  TEMPLATE_EDUCATION_LEVELS,
  TEMPLATE_EDUCATION_LEVEL_LABELS,
  UNIFIED_CERTIFICATE_LAYOUTS,
  getDefaultLayoutCodeForKind,
  isCertificateDocumentKind,
  mapDocumentKindToFormatFamily,
  normalizeCertificateLayoutCode,
  type DocumentKindCode,
  type EffectiveCertificateGovernance,
  type FooterPresetCode,
  type FormatFamilyCode,
  type HeaderPresetCode,
  type PdfOrientationCode,
  type PdfPageFormatCode,
  type SignatureLayoutMode,
  type TemplateEducationLevelCode,
} from '@cincod/shared-types';
import {
  DEFAULT_DOCUMENT_CONTENT_OPTIONS,
  DEFAULT_DOCUMENT_FOOTER_CONFIG,
  DEFAULT_DOCUMENT_HEADER_CONFIG,
  resolveDocumentContentOptions,
  resolveDocumentFooterConfig,
  resolveDocumentHeaderConfig,
  resolveEffectiveCertificateGovernance,
  resolveTemplateOverrides,
  resolveTenantTemplatePolicy,
  type ApplyTemplatePackagePresetInput,
  type DocumentBaseConfigUpdateInput,
  type DocumentSignatureBlockItem,
  type DocumentSignaturesConfig,
  type DocumentTemplateConfigUpsertInput,
  type DocumentTemplatePreviewInput,
  type FormatsMatrixUpdateInput,
  type TenantTemplatePolicy,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  buildModularPageFooterText,
  buildSamplePreviewHtml,
  type ModularDocumentSpec,
  type ResolvedSignatureSlot,
} from './document-composition.engine';
import {
  DOCUMENT_KIND_LABELS,
  type DocumentBrandingContext,
} from './document-templates.builder';
import { PdfRendererService } from './pdf-renderer.service';

export interface TemplateAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

export interface DocumentActorsInput {
  academicGroupId?: string | null;
  subjectTeacherUserId?: string | null;
  student?: {
    fullName: string;
    documentType?: string | null;
    documentNumber?: string | null;
  } | null;
  primaryGuardian?: {
    fullName: string;
    documentType?: string | null;
    documentNumber?: string | null;
    relationship?: string | null;
  } | null;
  secondaryGuardian?: {
    fullName: string;
    documentType?: string | null;
    documentNumber?: string | null;
    relationship?: string | null;
  } | null;
  issuerUserId?: string | null;
}

function defaultSignaturesForKind(kind: DocumentKindCode): DocumentSignaturesConfig {
  switch (kind) {
    case 'BOLETIN_PERIODO':
      return {
        enabled: true,
        layout: 'AUTO',
        items: [
          { source: 'RECTOR', customRoleLabel: 'Rector(a)', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
          { source: 'HOMEROOM_TEACHER', customRoleLabel: 'Director(a) de Grupo', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
        ],
      };
    case 'BOLETIN_ANUAL':
      return {
        enabled: true,
        layout: 'AUTO',
        items: [
          { source: 'RECTOR', customRoleLabel: 'Rector(a)', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
          { source: 'HOMEROOM_TEACHER', customRoleLabel: 'Director(a) de Grupo', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
          { source: 'SECRETARY', customRoleLabel: 'Secretario(a) Académico(a)', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
        ],
      };
    case 'FICHA_MATRICULA':
      return {
        enabled: true,
        layout: '3',
        items: [
          { source: 'PRIMARY_GUARDIAN', customRoleLabel: 'Padre de Familia / Acudiente', mode: 'HANDWRITTEN_LINE', showDocumentNumber: true, showSubtitle: false },
          { source: 'STUDENT', customRoleLabel: 'Estudiante', mode: 'HANDWRITTEN_LINE', showDocumentNumber: true, showSubtitle: false },
          { source: 'RECTOR', customRoleLabel: 'Rectoría / Matrículas', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
        ],
      };
    case 'CERTIFICADO_ESTUDIO':
    case 'CERTIFICADO_NOTAS':
    case 'CERTIFICADO_MATRICULA':
      return {
        enabled: true,
        layout: 'AUTO',
        items: [
          { source: 'RECTOR', customRoleLabel: 'Rector(a)', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
          { source: 'SECRETARY', customRoleLabel: 'Secretario(a) Académico(a)', mode: 'DIGITAL_IMAGE', showDocumentNumber: false, showSubtitle: true },
        ],
      };
    case 'PLANILLA_NOTAS':
    case 'PLANILLA_ASISTENCIA':
      return {
        enabled: true,
        layout: '2',
        items: [
          { source: 'SUBJECT_TEACHER', customRoleLabel: 'Docente Titular', mode: 'HANDWRITTEN_LINE', showDocumentNumber: false, showSubtitle: false },
          { source: 'ACADEMIC_COORDINATOR', customRoleLabel: 'Coordinador(a) Académico(a)', mode: 'HANDWRITTEN_LINE', showDocumentNumber: false, showSubtitle: false },
        ],
      };
    case 'LISTA_ESTUDIANTES':
    default:
      return {
        enabled: true,
        layout: '2',
        items: [
          { source: 'HOMEROOM_TEACHER', customRoleLabel: 'Director(a) de Grupo', mode: 'HANDWRITTEN_LINE', showDocumentNumber: false, showSubtitle: false },
          { source: 'ACADEMIC_COORDINATOR', customRoleLabel: 'Coordinador(a) Académico(a)', mode: 'HANDWRITTEN_LINE', showDocumentNumber: false, showSubtitle: false },
        ],
      };
  }
}

function normalizeEducationLevel(raw: string | null | undefined): TemplateEducationLevelCode {
  const up = (raw ?? 'ALL').trim().toUpperCase();
  return (TEMPLATE_EDUCATION_LEVELS as readonly string[]).includes(up)
    ? (up as TemplateEducationLevelCode)
    : 'ALL';
}

function parseSignaturesConfig(
  raw: unknown,
  fallbackKind: DocumentKindCode,
): DocumentSignaturesConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaultSignaturesForKind(fallbackKind);
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled !== false;
  const layoutRaw = String(obj.layout ?? 'AUTO');
  const layout: SignatureLayoutMode =
    layoutRaw === '2' || layoutRaw === '3' || layoutRaw === '4' ? layoutRaw : 'AUTO';
  const items = Array.isArray(obj.items) ? (obj.items as DocumentSignatureBlockItem[]) : [];
  return {
    enabled,
    layout,
    items: items.length > 0 || obj.enabled === false ? items : defaultSignaturesForKind(fallbackKind).items,
  };
}

@Injectable()
export class TemplateStudioService {
  constructor(
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly abacService: AbacService,
    private readonly pdfRenderer: PdfRendererService,
  ) {}

  private async ensureBaseAndDefaults() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    let selection = await prisma.tenantTemplateSelection.findFirst({
      where: { isActive: true },
      orderBy: { updatedAt: 'desc' },
      include: {
        secondaryLogoFile: { select: { id: true, storageKey: true, detectedMime: true } },
        headerBannerFile: { select: { id: true, storageKey: true, detectedMime: true } },
      },
    });

    if (!selection) {
      const defaultPkg = await this.masterPrisma.templatePackage.findFirst({
        where: { isActive: true, deletedAt: null },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
      if (defaultPkg) {
        selection = await prisma.tenantTemplateSelection.create({
          data: {
            masterPackageId: defaultPkg.id,
            masterPackageCode: defaultPkg.code,
            reportCardTemplateKey: `${defaultPkg.code}_report_card`,
            certificateTemplateKey: `${defaultPkg.code}_certificate`,
            rosterTemplateKey: `${defaultPkg.code}_roster`,
            defaultHeaderPreset: 'CLASSIC_CENTERED',
            defaultFooterPreset: 'OFFICIAL_QR',
            headerConfigJson: DEFAULT_DOCUMENT_HEADER_CONFIG as unknown as TenantPrisma.InputJsonValue,
            footerConfigJson: DEFAULT_DOCUMENT_FOOTER_CONFIG as unknown as TenantPrisma.InputJsonValue,
            isActive: true,
          },
          include: {
            secondaryLogoFile: { select: { id: true, storageKey: true, detectedMime: true } },
            headerBannerFile: { select: { id: true, storageKey: true, detectedMime: true } },
          },
        });
      }
    }

    const existingCount = await prisma.documentTemplateConfig.count();
    if (existingCount === 0) {
      for (const kind of DOCUMENT_KINDS) {
        const isRoster = kind === 'PLANILLA_NOTAS' || kind === 'PLANILLA_ASISTENCIA';
        await prisma.documentTemplateConfig.upsert({
          where: {
            documentKind_educationLevel: { documentKind: kind, educationLevel: 'ALL' },
          },
          update: {},
          create: {
            documentKind: kind,
            educationLevel: 'ALL',
            layoutCode: getDefaultLayoutCodeForKind(kind),
            themeStyleCode: 'INHERIT',
            headerMode: isRoster ? 'CUSTOM_PRESET' : 'INHERIT_DEFAULT',
            headerPresetCode: isRoster ? 'COMPACT_ONE_LINE' : null,
            footerMode: isRoster ? 'CUSTOM_PRESET' : 'INHERIT_DEFAULT',
            footerPresetCode: isRoster ? 'LEGAL_ONLY' : null,
            pageFormat: 'INHERIT',
            orientation: isRoster ? 'LANDSCAPE' : 'PORTRAIT',
            signaturesJson: defaultSignaturesForKind(kind) as unknown as TenantPrisma.InputJsonValue,
            contentOptionsJson:
              DEFAULT_DOCUMENT_CONTENT_OPTIONS as unknown as TenantPrisma.InputJsonValue,
            isActive: true,
          },
        });
      }

      // Predeterminado Preescolar cualitativo (Decreto 2247) para colegios nuevos
      await prisma.documentTemplateConfig.upsert({
        where: {
          documentKind_educationLevel: {
            documentKind: 'BOLETIN_PERIODO',
            educationLevel: 'PREESCOLAR',
          },
        },
        update: {},
        create: {
          documentKind: 'BOLETIN_PERIODO',
          educationLevel: 'PREESCOLAR',
          displayName: 'Boletín Preescolar / Transición (Cualitativo)',
          layoutCode: 'boletin_preescolar_cualitativo',
          themeStyleCode: 'INHERIT',
          headerMode: 'INHERIT_DEFAULT',
          headerPresetCode: null,
          footerMode: 'INHERIT_DEFAULT',
          footerPresetCode: null,
          pageFormat: 'INHERIT',
          orientation: 'PORTRAIT',
          signaturesJson: defaultSignaturesForKind('BOLETIN_PERIODO') as unknown as TenantPrisma.InputJsonValue,
          contentOptionsJson: {
            ...DEFAULT_DOCUMENT_CONTENT_OPTIONS,
            showAreaSummary: false,
            showStudentRanking: false,
            showScaleLegend: false,
            showNumericScore: false,
          } as unknown as TenantPrisma.InputJsonValue,
          isActive: true,
        },
      });
    }

    return { tenant, prisma, selection };
  }

  async loadTenantTemplatePolicy(tenantId: string): Promise<TenantTemplatePolicy> {
    try {
      const rows = await this.masterPrisma.$queryRaw<Array<{ template_policy_json: unknown }>>`
        SELECT template_policy_json FROM ten_colegios WHERE id = ${tenantId} LIMIT 1
      `;
      const raw = rows[0]?.template_policy_json;
      const parsed =
        typeof raw === 'string'
          ? (() => {
              try {
                return JSON.parse(raw);
              } catch {
                return null;
              }
            })()
          : raw;
      return resolveTenantTemplatePolicy(parsed);
    } catch {
      return resolveTenantTemplatePolicy(null);
    }
  }

  async loadTenantCertificateGovernance(tenantId: string): Promise<EffectiveCertificateGovernance> {
    try {
      const rows = await this.masterPrisma.$queryRaw<
        Array<{ subscription_plan: string | null; template_policy_json: unknown }>
      >`
        SELECT subscription_plan, template_policy_json FROM ten_colegios WHERE id = ${tenantId} LIMIT 1
      `;
      const raw = rows[0]?.template_policy_json;
      const parsed =
        typeof raw === 'string'
          ? (() => {
              try {
                return JSON.parse(raw);
              } catch {
                return null;
              }
            })()
          : raw;
      const policy = resolveTenantTemplatePolicy(parsed);
      return resolveEffectiveCertificateGovernance(rows[0]?.subscription_plan, policy);
    } catch {
      return resolveEffectiveCertificateGovernance('STANDARD', resolveTenantTemplatePolicy(null));
    }
  }

  private assertLayoutAllowedByPolicy(
    policy: TenantTemplatePolicy,
    family: FormatFamilyCode,
    layoutCode: string,
    requireEditable: boolean,
  ) {
    if (requireEditable && !policy.editableFamilies.includes(family)) {
      throw new DomainException(
        ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
        'La plataforma no tiene habilitado el cambio de plantilla para este formato en tu institución.',
        HttpStatus.FORBIDDEN,
      );
    }
    const allowedCodes = policy.allowedLayoutCodesByFamily[family];
    if (allowedCodes && allowedCodes.length > 0) {
      const normalized =
        family === 'CERTIFICADOS' ? normalizeCertificateLayoutCode(layoutCode) : layoutCode;
      const allowedSet = new Set(
        allowedCodes.map((c) => (family === 'CERTIFICADOS' ? normalizeCertificateLayoutCode(c) : c)),
      );
      if (!allowedSet.has(normalized)) {
        throw new DomainException(
          ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
          `La plantilla "${layoutCode}" no está habilitada para tu institución por el administrador de plataforma.`,
          HttpStatus.FORBIDDEN,
        );
      }
    }
  }

  private async loadAllowedMasterCatalog(tenantId: string) {
    const [packages, entitlements] = await Promise.all([
      this.masterPrisma.templatePackage.findMany({
        where: { isActive: true, deletedAt: null },
        include: {
          items: {
            where: {
              isActive: true,
              OR: [{ exclusiveTenantId: null }, { exclusiveTenantId: tenantId }],
            },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          },
        },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      }),
      this.masterPrisma.tenantTemplateEntitlement.findMany({
        where: { tenantId },
      }),
    ]);

    const entByPkgId = new Map(entitlements.map((e) => [e.packageId, e]));
    const enrichedPackages = packages.map((pkg) => {
      const isAllowed = pkg.isDefault ? true : Boolean(entByPkgId.get(pkg.id)?.isAllowed);
      return {
        ...pkg,
        isAllowed,
      };
    });

    const allowedPackages = enrichedPackages.filter((p) => p.isAllowed);
    const customDesigns = allowedPackages.flatMap((pkg) =>
      pkg.items
        .filter((it) => it.renderEngine === 'CUSTOM_MUSTACHE_SAFE' && Boolean(it.documentKind))
        .map((it) => ({
          id: it.id,
          packageId: pkg.id,
          packageCode: pkg.code,
          packageName: pkg.name,
          documentKind: it.documentKind as DocumentKindCode,
          layoutCode: it.layoutCode || it.templateKey,
          name: it.name,
          description: it.description,
          renderEngine: it.renderEngine as 'BUILTIN_TS' | 'CUSTOM_MUSTACHE_SAFE',
          isExclusive: Boolean(it.exclusiveTenantId),
          pageFormat: it.pageFormat,
          orientation: it.orientation,
          htmlTemplate: it.htmlTemplate,
          cssTemplate: it.cssTemplate,
        })),
    );

    return { enrichedPackages, allowedPackages, customDesigns };
  }

  // ===========================================================================
  // 1. RESOLUTOR DINÁMICO DE FIRMAS (CONECTADO AL BLOQUE 1)
  // ===========================================================================

  async resolveSignaturesForContext(
    signaturesCfg: DocumentSignaturesConfig,
    actors: DocumentActorsInput,
    isPreview = false,
  ): Promise<ResolvedSignatureSlot[]> {
    if (!signaturesCfg.enabled || signaturesCfg.items.length === 0) return [];

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [schoolCfg, customSignatories, groupRow, subjectTeacherUser, issuerUser, roleFallbacks] =
      await Promise.all([
        prisma.schoolConfig.findFirst({
          include: {
            rectorUser: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                documentType: true,
                documentNumber: true,
                signatureTitle: true,
                signatureSubtitle: true,
                signatureFile: { select: { storageKey: true, detectedMime: true } },
              },
            },
            secretaryUser: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                documentType: true,
                documentNumber: true,
                signatureTitle: true,
                signatureSubtitle: true,
                signatureFile: { select: { storageKey: true, detectedMime: true } },
              },
            },
            rectorSignature: { select: { storageKey: true, detectedMime: true } },
            secretarySignature: { select: { storageKey: true, detectedMime: true } },
          },
        }),
        prisma.documentSignatory.findMany({
          where: { isActive: true },
          include: {
            signatureFile: { select: { storageKey: true, detectedMime: true } },
            user: {
              select: {
                signatureFile: { select: { storageKey: true, detectedMime: true } },
              },
            },
          },
        }),
        actors.academicGroupId
          ? prisma.academicGroup.findUnique({
              where: { id: actors.academicGroupId },
              include: {
                homeroomTeacher: {
                  include: {
                    user: {
                      select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        documentType: true,
                        documentNumber: true,
                        signatureTitle: true,
                        signatureSubtitle: true,
                        signatureFile: { select: { storageKey: true, detectedMime: true } },
                      },
                    },
                  },
                },
                campus: {
                  include: {
                    coordinatorUser: {
                      select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        documentType: true,
                        documentNumber: true,
                        signatureTitle: true,
                        signatureSubtitle: true,
                        signatureFile: { select: { storageKey: true, detectedMime: true } },
                      },
                    },
                  },
                },
              },
            })
          : Promise.resolve(null),
        actors.subjectTeacherUserId
          ? prisma.user.findUnique({
              where: { id: actors.subjectTeacherUserId },
              select: {
                id: true,
                firstName: true,
                lastName: true,
                documentType: true,
                documentNumber: true,
                signatureTitle: true,
                signatureSubtitle: true,
                signatureFile: { select: { storageKey: true, detectedMime: true } },
              },
            })
          : Promise.resolve(null),
        actors.issuerUserId
          ? prisma.user.findUnique({
              where: { id: actors.issuerUserId },
              select: {
                id: true,
                firstName: true,
                lastName: true,
                documentType: true,
                documentNumber: true,
                signatureTitle: true,
                signatureSubtitle: true,
                signatureFile: { select: { storageKey: true, detectedMime: true } },
              },
            })
          : Promise.resolve(null),
        prisma.user.findMany({
          where: {
            deletedAt: null,
            status: 'ACTIVE',
            userRoles: {
              some: {
                role: {
                  code: {
                    in: [
                      'COUNSELOR',
                      'FINANCE_MANAGER',
                      'ACADEMIC_COORDINATOR',
                      'DISCIPLINE_COORDINATOR',
                    ],
                  },
                },
              },
            },
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            documentType: true,
            documentNumber: true,
            signatureTitle: true,
            signatureSubtitle: true,
            signatureFile: { select: { storageKey: true, detectedMime: true } },
            userRoles: { select: { role: { select: { code: true } } } },
          },
          take: 25,
        }),
      ]);

    const findRoleUser = (roleCode: string) =>
      roleFallbacks.find((u) => u.userRoles.some((r) => r.role.code === roleCode)) ?? null;

    const [acadCoordResolved, discCoordResolved] = actors.academicGroupId
      ? await Promise.all([
          this.abacService.resolveGroupCoordinatorUser(actors.academicGroupId, 'ACADEMIC'),
          this.abacService.resolveGroupCoordinatorUser(actors.academicGroupId, 'DISCIPLINE'),
        ])
      : [null, null];

    const customById = new Map(customSignatories.map((s) => [s.id, s]));
    const dataUriCache = new Map<string, string | null>();
    const loadUri = async (file: { storageKey: string; detectedMime: string } | null | undefined) => {
      if (!file) return null;
      if (dataUriCache.has(file.storageKey)) return dataUriCache.get(file.storageKey) ?? null;
      const uri = await this.pdfRenderer.loadStoredFileAsDataUri(file);
      dataUriCache.set(file.storageKey, uri);
      return uri;
    };

    const formatDoc = (type?: string | null, num?: string | null) =>
      num ? `${type || 'CC'} ${num}` : null;

    const slots: ResolvedSignatureSlot[] = [];

    for (const item of signaturesCfg.items) {
      const sourceMeta = SIGNATURE_SOURCE_CATALOG.find((s) => s.code === item.source);
      const fallbackRole = item.customRoleLabel?.trim() || sourceMeta?.defaultRoleLabel || 'Firma';

      if (item.source === 'RECTOR') {
        const u = schoolCfg?.rectorUser;
        const fullName = u
          ? `${u.firstName} ${u.lastName}`.trim()
          : schoolCfg?.rectorName || 'Rectoría Institucional';
        const sigFile = u?.signatureFile ?? schoolCfg?.rectorSignature;
        slots.push({
          fullName,
          roleLabel: item.customRoleLabel?.trim() || u?.signatureTitle || 'Rector(a)',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(sigFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'SECRETARY') {
        const u = schoolCfg?.secretaryUser;
        const fullName = u
          ? `${u.firstName} ${u.lastName}`.trim()
          : schoolCfg?.secretaryName || 'Secretaría Académica';
        const sigFile = u?.signatureFile ?? schoolCfg?.secretarySignature;
        slots.push({
          fullName,
          roleLabel:
            item.customRoleLabel?.trim() || u?.signatureTitle || 'Secretario(a) Académico(a)',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(sigFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'ACADEMIC_COORDINATOR') {
        const u = acadCoordResolved?.user ?? findRoleUser('ACADEMIC_COORDINATOR');
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'Mg. Ricardo Alonso Paredes'
              : 'Coordinación Académica',
          roleLabel:
            item.customRoleLabel?.trim() || u?.signatureTitle || 'Coordinador(a) Académico(a)',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'DISCIPLINE_COORDINATOR') {
        const u = discCoordResolved?.user ?? findRoleUser('DISCIPLINE_COORDINATOR');
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'Lic. Patricia Elena Vargas'
              : 'Coordinación de Convivencia',
          roleLabel:
            item.customRoleLabel?.trim() || u?.signatureTitle || 'Coordinador(a) de Convivencia',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'CAMPUS_COORDINATOR') {
        const u = groupRow?.campus?.coordinatorUser ?? acadCoordResolved?.user ?? null;
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'Coordinador(a) de Sede Principal'
              : 'Coordinación de Sede',
          roleLabel: item.customRoleLabel?.trim() || u?.signatureTitle || 'Coordinador(a) de Sede',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'HOMEROOM_TEACHER') {
        const u = groupRow?.homeroomTeacher?.user;
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'Prof. Andrea Carolina Méndez'
              : 'Director(a) de Grupo',
          roleLabel: item.customRoleLabel?.trim() || u?.signatureTitle || 'Director(a) de Grupo',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'SUBJECT_TEACHER') {
        const u = subjectTeacherUser ?? groupRow?.homeroomTeacher?.user;
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'Prof. Luis Fernando Gómez'
              : 'Docente Titular',
          roleLabel: item.customRoleLabel?.trim() || u?.signatureTitle || 'Docente Titular',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'COUNSELOR') {
        const u = findRoleUser('COUNSELOR');
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'Psic. Laura Marcela Cárdenas'
              : 'Orientación Escolar',
          roleLabel: item.customRoleLabel?.trim() || u?.signatureTitle || 'Orientador(a) Escolar',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'FINANCE_MANAGER') {
        const u = findRoleUser('FINANCE_MANAGER');
        slots.push({
          fullName: u
            ? `${u.firstName} ${u.lastName}`.trim()
            : isPreview
              ? 'C.P. Jorge Enrique Nieto'
              : 'Tesorería Institucional',
          roleLabel: item.customRoleLabel?.trim() || u?.signatureTitle || 'Tesorería / Pagaduría',
          documentText: item.showDocumentNumber ? formatDoc(u?.documentType, u?.documentNumber) : null,
          subtitle: item.showSubtitle ? u?.signatureSubtitle ?? null : null,
          signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(u?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'PRIMARY_GUARDIAN') {
        const g = actors.primaryGuardian;
        slots.push({
          fullName:
            g?.fullName || (isPreview ? 'Carlos Andrés Morales Gómez' : 'Acudiente / Padre de Familia'),
          roleLabel:
            item.customRoleLabel?.trim() ||
            (g?.relationship ? `Acudiente (${g.relationship})` : 'Padre de Familia / Acudiente'),
          documentText: item.showDocumentNumber
            ? formatDoc(g?.documentType, g?.documentNumber) || (isPreview ? 'CC 79845123' : 'C.C. ________________')
            : null,
          subtitle: null,
          signatureDataUri: null,
          mode: 'HANDWRITTEN_LINE',
        });
      } else if (item.source === 'SECONDARY_GUARDIAN') {
        const g = actors.secondaryGuardian;
        slots.push({
          fullName: g?.fullName || (isPreview ? 'María Fernanda Rojas' : 'Segundo Acudiente'),
          roleLabel: item.customRoleLabel?.trim() || 'Segundo Acudiente',
          documentText: item.showDocumentNumber
            ? formatDoc(g?.documentType, g?.documentNumber) || 'C.C. ________________'
            : null,
          subtitle: null,
          signatureDataUri: null,
          mode: 'HANDWRITTEN_LINE',
        });
      } else if (item.source === 'STUDENT') {
        const st = actors.student;
        slots.push({
          fullName: st?.fullName || (isPreview ? 'Sofía Valentina Morales Rojas' : 'Estudiante'),
          roleLabel: item.customRoleLabel?.trim() || 'Firma del Estudiante',
          documentText: item.showDocumentNumber
            ? formatDoc(st?.documentType, st?.documentNumber) || (isPreview ? 'TI 1089456321' : 'Doc. ________________')
            : null,
          subtitle: null,
          signatureDataUri: null,
          mode: 'HANDWRITTEN_LINE',
        });
      } else if (item.source === 'ISSUER_USER') {
        slots.push({
          fullName: issuerUser
            ? `${issuerUser.firstName} ${issuerUser.lastName}`.trim()
            : 'Funcionario Emisor',
          roleLabel: item.customRoleLabel?.trim() || issuerUser?.signatureTitle || 'Expedido por',
          documentText: item.showDocumentNumber
            ? formatDoc(issuerUser?.documentType, issuerUser?.documentNumber)
            : null,
          subtitle: item.showSubtitle ? issuerUser?.signatureSubtitle ?? null : null,
          signatureDataUri:
            item.mode === 'DIGITAL_IMAGE' ? await loadUri(issuerUser?.signatureFile) : null,
          mode: item.mode,
        });
      } else if (item.source === 'CUSTOM_SIGNATORY') {
        const custom = item.signatoryId ? customById.get(item.signatoryId) : null;
        if (custom) {
          const sigFile = custom.signatureFile ?? custom.user?.signatureFile;
          slots.push({
            fullName: custom.fullName,
            roleLabel: item.customRoleLabel?.trim() || custom.roleTitle,
            documentText: item.showDocumentNumber ? custom.documentNumber : null,
            subtitle: item.showSubtitle ? custom.subtitle : null,
            signatureDataUri: item.mode === 'DIGITAL_IMAGE' ? await loadUri(sigFile) : null,
            mode: item.mode,
          });
        } else {
          slots.push({
            fullName: 'Autoridad Institucional',
            roleLabel: fallbackRole,
            mode: 'HANDWRITTEN_LINE',
          });
        }
      }
    }

    return slots;
  }

  // ===========================================================================
  // 2. RESOLVER CONFIGURACIÓN EFECTIVA POR (documentKind, educationLevel)
  // ===========================================================================

  async resolveEffectiveSpec(params: {
    documentKind: DocumentKindCode;
    educationLevel?: string | null;
    actors: DocumentActorsInput;
    packageCodeOverride?: string | null;
    isPreview?: boolean;
    baseConfigOverride?: DocumentBaseConfigUpdateInput;
    docConfigOverride?: Partial<DocumentTemplateConfigUpsertInput>;
  }): Promise<ModularDocumentSpec> {
    const { tenant, prisma, selection } = await this.ensureBaseAndDefaults();
    const level = normalizeEducationLevel(params.educationLevel);

    const [specificRow, fallbackRow, { customDesigns }] = await Promise.all([
      level !== 'ALL'
        ? prisma.documentTemplateConfig.findUnique({
            where: {
              documentKind_educationLevel: {
                documentKind: params.documentKind,
                educationLevel: level,
              },
            },
          })
        : Promise.resolve(null),
      prisma.documentTemplateConfig.findUnique({
        where: {
          documentKind_educationLevel: {
            documentKind: params.documentKind,
            educationLevel: 'ALL',
          },
        },
      }),
      this.loadAllowedMasterCatalog(tenant.id),
    ]);

    const activeRow =
      (specificRow && specificRow.isActive ? specificRow : null) ??
      (fallbackRow && fallbackRow.isActive ? fallbackRow : null);

    const legacyOverrides = resolveTemplateOverrides(selection?.overridesJson);

    const baseHeaderPreset = (params.baseConfigOverride?.defaultHeaderPreset ??
      selection?.defaultHeaderPreset ??
      'CLASSIC_CENTERED') as HeaderPresetCode;
    const baseFooterPreset = (params.baseConfigOverride?.defaultFooterPreset ??
      selection?.defaultFooterPreset ??
      'OFFICIAL_QR') as FooterPresetCode;
    const baseHeaderConfig = resolveDocumentHeaderConfig({
      ...resolveDocumentHeaderConfig(selection?.headerConfigJson),
      ...(params.baseConfigOverride?.headerConfigJson ?? {}),
    });
    const baseFooterConfig = resolveDocumentFooterConfig({
      ...resolveDocumentFooterConfig(selection?.footerConfigJson),
      ...(params.baseConfigOverride?.footerConfigJson ?? {}),
    });

    const headerMode = (params.docConfigOverride?.headerMode ??
      activeRow?.headerMode ??
      'INHERIT_DEFAULT') as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE';
    const footerMode = (params.docConfigOverride?.footerMode ??
      activeRow?.footerMode ??
      'INHERIT_DEFAULT') as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE';

    const resolvedHeaderPreset: HeaderPresetCode | 'NONE' =
      headerMode === 'NONE'
        ? 'NONE'
        : headerMode === 'CUSTOM_PRESET'
          ? ((params.docConfigOverride?.headerPresetCode ??
              activeRow?.headerPresetCode ??
              baseHeaderPreset) as HeaderPresetCode)
          : baseHeaderPreset;

    const resolvedFooterPreset: FooterPresetCode | 'NONE' =
      footerMode === 'NONE'
        ? 'NONE'
        : footerMode === 'CUSTOM_PRESET'
          ? ((params.docConfigOverride?.footerPresetCode ??
              activeRow?.footerPresetCode ??
              baseFooterPreset) as FooterPresetCode)
          : baseFooterPreset;

    const resolvedHeaderConfig =
      headerMode === 'CUSTOM_PRESET'
        ? resolveDocumentHeaderConfig({
            ...baseHeaderConfig,
            ...(activeRow?.headerOverridesJson && typeof activeRow.headerOverridesJson === 'object'
              ? activeRow.headerOverridesJson
              : {}),
            ...(params.docConfigOverride?.headerOverridesJson ?? {}),
          })
        : baseHeaderConfig;

    const resolvedFooterConfig =
      footerMode === 'CUSTOM_PRESET'
        ? resolveDocumentFooterConfig({
            ...baseFooterConfig,
            ...(activeRow?.footerOverridesJson && typeof activeRow.footerOverridesJson === 'object'
              ? activeRow.footerOverridesJson
              : {}),
            ...(params.docConfigOverride?.footerOverridesJson ?? {}),
          })
        : baseFooterConfig;

    const layoutCode =
      params.docConfigOverride?.layoutCode ??
      activeRow?.layoutCode ??
      getDefaultLayoutCodeForKind(params.documentKind);

    const customItemId =
      params.docConfigOverride?.customTemplateItemId !== undefined
        ? params.docConfigOverride.customTemplateItemId
        : activeRow?.customTemplateItemId ?? null;

    const matchesKindOrUnifiedCert = (customKind: DocumentKindCode) =>
      customKind === params.documentKind ||
      (isCertificateDocumentKind(params.documentKind) && isCertificateDocumentKind(customKind));

    const matchedCustom = customItemId
      ? customDesigns.find((c) => c.id === customItemId && matchesKindOrUnifiedCert(c.documentKind))
      : customDesigns.find(
          (c) => c.layoutCode === layoutCode && matchesKindOrUnifiedCert(c.documentKind),
        );

    const pageFormatRaw =
      params.docConfigOverride?.pageFormat ?? activeRow?.pageFormat ?? 'INHERIT';
    const pageFormat: PdfPageFormatCode =
      pageFormatRaw === 'INHERIT'
        ? ((params.baseConfigOverride?.overridesJson?.pageFormat ??
            legacyOverrides.pageFormat ??
            'LETTER') as PdfPageFormatCode)
        : (pageFormatRaw as PdfPageFormatCode);

    const isRosterDefaultLandscape =
      params.documentKind === 'PLANILLA_NOTAS' || params.documentKind === 'PLANILLA_ASISTENCIA';
    const orientation = (params.docConfigOverride?.orientation ??
      activeRow?.orientation ??
      (isRosterDefaultLandscape ? 'LANDSCAPE' : 'PORTRAIT')) as PdfOrientationCode;

    const themeStyleCode =
      params.packageCodeOverride ||
      params.docConfigOverride?.themeStyleCode ||
      activeRow?.themeStyleCode ||
      'INHERIT';

    const signaturesCfg = params.docConfigOverride?.signaturesJson
      ? parseSignaturesConfig(params.docConfigOverride.signaturesJson, params.documentKind)
      : parseSignaturesConfig(activeRow?.signaturesJson, params.documentKind);

    const contentOptions = resolveDocumentContentOptions({
      ...resolveDocumentContentOptions(activeRow?.contentOptionsJson),
      ...(params.docConfigOverride?.contentOptionsJson ?? {}),
    });

    const [signatures, secondaryLogoDataUri, headerBannerDataUri] = await Promise.all([
      this.resolveSignaturesForContext(signaturesCfg, params.actors, Boolean(params.isPreview)),
      this.pdfRenderer.loadStoredFileAsDataUri(selection?.secondaryLogoFile),
      this.pdfRenderer.loadStoredFileAsDataUri(selection?.headerBannerFile),
    ]);

    return {
      documentKind: params.documentKind,
      educationLevel: level,
      layoutCode,
      renderEngine: matchedCustom ? 'CUSTOM_MUSTACHE_SAFE' : 'BUILTIN_TS',
      customHtmlTemplate: matchedCustom?.htmlTemplate ?? null,
      customCssTemplate: matchedCustom?.cssTemplate ?? null,
      themeStyleCode,
      headerPreset: resolvedHeaderPreset,
      headerConfig: resolvedHeaderConfig,
      footerPreset: resolvedFooterPreset,
      footerConfig: resolvedFooterConfig,
      pageFormat,
      orientation,
      signaturesEnabled: signaturesCfg.enabled,
      signaturesLayout: signaturesCfg.layout,
      signatures,
      contentOptions,
      secondaryLogoDataUri,
      headerBannerDataUri,
    };
  }

  // ===========================================================================
  // 3. STUDIO API (/api/templates/studio, base-config, documents, preview)
  // ===========================================================================

  async getTemplateStudio() {
    const { tenant, prisma, selection } = await this.ensureBaseAndDefaults();
    const [{ enrichedPackages, customDesigns }, docConfigs, customSignatories, schoolCfg, templatePolicy, activeGrades] =
      await Promise.all([
        this.loadAllowedMasterCatalog(tenant.id),
        prisma.documentTemplateConfig.findMany({
          orderBy: [{ documentKind: 'asc' }, { educationLevel: 'asc' }],
        }),
        prisma.documentSignatory.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { fullName: 'asc' }],
          select: {
            id: true,
            code: true,
            category: true,
            fullName: true,
            roleTitle: true,
            signatureFileId: true,
          },
        }),
        prisma.schoolConfig.findFirst({
          select: {
            officialName: true,
            cityName: true,
            brandPrimaryHex: true,
            brandSecondaryHex: true,
            brandAccentHex: true,
            brandHeaderBgHex: true,
            logoFileId: true,
            rectorSignatureId: true,
            secretarySignatureId: true,
          },
        }),
        this.loadTenantTemplatePolicy(tenant.id),
        prisma.gradeLevel.findMany({
          where: { deletedAt: null, isActive: true },
          select: { educationLevel: true },
        }),
      ]);

    const levelOrder: TemplateEducationLevelCode[] = [
      'PREESCOLAR',
      'BASICA_PRIMARIA',
      'BASICA_SECUNDARIA',
      'MEDIA',
      'CLEI',
      'OTRO',
    ];
    const activeLevelSet = new Set<TemplateEducationLevelCode>(
      activeGrades.map((g) => normalizeEducationLevel(g.educationLevel)).filter((l) => l !== 'ALL'),
    );
    const activeEducationLevels: TemplateEducationLevelCode[] =
      activeLevelSet.size > 0
        ? levelOrder.filter((l) => activeLevelSet.has(l))
        : ['PREESCOLAR', 'BASICA_PRIMARIA', 'BASICA_SECUNDARIA', 'MEDIA'];

    const findDocCfg = (kind: DocumentKindCode, level: TemplateEducationLevelCode) =>
      docConfigs.find(
        (r) => r.documentKind === kind && normalizeEducationLevel(r.educationLevel) === level,
      ) ?? null;

    const boletinAllRow = findDocCfg('BOLETIN_PERIODO', 'ALL');
    const boletinByLevel = activeEducationLevels.map((lvl) => {
      const exactRow = findDocCfg('BOLETIN_PERIODO', lvl);
      const effectiveRow = exactRow ?? boletinAllRow;
      const defaultLayout =
        lvl === 'PREESCOLAR' && !exactRow
          ? 'boletin_preescolar_cualitativo'
          : effectiveRow?.layoutCode ?? getDefaultLayoutCodeForKind('BOLETIN_PERIODO');
      const opts = resolveDocumentContentOptions(effectiveRow?.contentOptionsJson);
      return {
        educationLevel: lvl,
        educationLevelLabel: TEMPLATE_EDUCATION_LEVEL_LABELS[lvl],
        layoutCode: defaultLayout,
        customTemplateItemId: exactRow?.customTemplateItemId ?? effectiveRow?.customTemplateItemId ?? null,
        showStudentRanking:
          lvl === 'PREESCOLAR' && !exactRow ? false : opts.showStudentRanking !== false,
      };
    });

    const anualRow = findDocCfg('BOLETIN_ANUAL', 'ALL');
    const certEstudioRow = findDocCfg('CERTIFICADO_ESTUDIO', 'ALL');
    const certOpts = resolveDocumentContentOptions(certEstudioRow?.contentOptionsJson);
    const fichaRow = findDocCfg('FICHA_MATRICULA', 'ALL');
    const planillaNotasRow = findDocCfg('PLANILLA_NOTAS', 'ALL');
    const planillaAsistRow = findDocCfg('PLANILLA_ASISTENCIA', 'ALL');
    const listaRow = findDocCfg('LISTA_ESTUDIANTES', 'ALL');

    const baseOverrides = resolveTemplateOverrides(selection?.overridesJson);
    const baseHeaderCfg = resolveDocumentHeaderConfig(selection?.headerConfigJson);
    const preescolarEntry = boletinByLevel.find((b) => b.educationLevel === 'PREESCOLAR');
    const generalBoletinEntry =
      boletinByLevel.find((b) => b.educationLevel !== 'PREESCOLAR') ?? boletinByLevel[0];

    const customCertDesigns = customDesigns.filter((c) => isCertificateDocumentKind(c.documentKind));
    const unifiedCertificateLayouts = [
      ...UNIFIED_CERTIFICATE_LAYOUTS.map((l) => ({
        code: l.code,
        name: l.name,
        description: l.description,
        isCustom: false,
        customTemplateItemId: null as string | null,
      })),
      ...customCertDesigns.map((c) => ({
        code: c.layoutCode,
        name: `${c.name}${c.isExclusive ? ' (Exclusiva)' : ' (A medida)'}`,
        description: c.description ?? '',
        isCustom: true,
        customTemplateItemId: c.id,
      })),
    ];

    return {
      baseConfig: {
        masterPackageId: selection?.masterPackageId ?? null,
        masterPackageCode: selection?.masterPackageCode ?? 'classic_institutional',
        defaultHeaderPreset: (selection?.defaultHeaderPreset ?? 'CLASSIC_CENTERED') as HeaderPresetCode,
        defaultFooterPreset: (selection?.defaultFooterPreset ?? 'OFFICIAL_QR') as FooterPresetCode,
        secondaryLogoFileId: selection?.secondaryLogoFileId ?? null,
        secondaryLogoUrl: selection?.secondaryLogoFileId
          ? `/api/public/assets/${selection.secondaryLogoFileId}`
          : null,
        headerBannerFileId: selection?.headerBannerFileId ?? null,
        headerBannerUrl: selection?.headerBannerFileId
          ? `/api/public/assets/${selection.headerBannerFileId}`
          : null,
        headerConfig: baseHeaderCfg,
        footerConfig: resolveDocumentFooterConfig(selection?.footerConfigJson),
        overrides: baseOverrides,
      },
      templatePolicy,
      activeEducationLevels: activeEducationLevels.map((l) => ({
        code: l,
        label: TEMPLATE_EDUCATION_LEVEL_LABELS[l],
      })),
      formatsMatrix: {
        boletinByLevel,
        boletinAnual: {
          layoutCode: anualRow?.layoutCode ?? getDefaultLayoutCodeForKind('BOLETIN_ANUAL'),
          customTemplateItemId: anualRow?.customTemplateItemId ?? null,
        },
        certificadoUnificado: {
          layoutCode: normalizeCertificateLayoutCode(certEstudioRow?.layoutCode),
          customTemplateItemId: certEstudioRow?.customTemplateItemId ?? null,
          showCityOnCertificates: certOpts.showCityOnCertificates !== false,
          cityExpedition: certOpts.cityExpedition ?? baseOverrides.cityExpedition ?? schoolCfg?.cityName ?? null,
        },
        fichaMatricula: {
          layoutCode: fichaRow?.layoutCode ?? getDefaultLayoutCodeForKind('FICHA_MATRICULA'),
          customTemplateItemId: fichaRow?.customTemplateItemId ?? null,
        },
        planillas: {
          planillaNotasLayoutCode:
            planillaNotasRow?.layoutCode ?? getDefaultLayoutCodeForKind('PLANILLA_NOTAS'),
          planillaAsistenciaLayoutCode:
            planillaAsistRow?.layoutCode ?? getDefaultLayoutCodeForKind('PLANILLA_ASISTENCIA'),
          listaEstudiantesLayoutCode:
            listaRow?.layoutCode ?? getDefaultLayoutCodeForKind('LISTA_ESTUDIANTES'),
        },
        quickOptions: {
          reportAccentBgHex: baseOverrides.reportAccentBgHex ?? null,
          showSecondaryLogo: Boolean(baseOverrides.showSecondaryLogo || baseHeaderCfg.showSecondaryLogo),
          allowInscriptionCertificate: baseOverrides.allowInscriptionCertificate !== false,
          showRankingPreescolar: preescolarEntry ? preescolarEntry.showStudentRanking : false,
          showRankingGeneral: generalBoletinEntry ? generalBoletinEntry.showStudentRanking : true,
        },
      },
      packages: enrichedPackages.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        minPlan: p.minPlan,
        isDefault: p.isDefault,
        isAllowed: p.isAllowed,
        isSelected: selection?.masterPackageId === p.id,
      })),
      catalogs: {
        documentKinds: DOCUMENT_KINDS.map((k) => ({
          code: k,
          label: DOCUMENT_KIND_LABELS[k],
        })),
        educationLevels: TEMPLATE_EDUCATION_LEVELS.map((l) => ({
          code: l,
          label: TEMPLATE_EDUCATION_LEVEL_LABELS[l],
        })),
        formatFamilies: FORMAT_FAMILY_CATALOG,
        headerPresets: HEADER_PRESET_CATALOG,
        footerPresets: FOOTER_PRESET_CATALOG,
        signatureSources: SIGNATURE_SOURCE_CATALOG,
        builtinLayouts: BUILTIN_DOCUMENT_LAYOUTS,
        unifiedCertificateLayouts,
        customDesigns: customDesigns.map((c) => ({
          id: c.id,
          packageCode: c.packageCode,
          packageName: c.packageName,
          documentKind: c.documentKind,
          layoutCode: c.layoutCode,
          name: c.name,
          description: c.description,
          isExclusive: c.isExclusive,
          orientation: c.orientation,
        })),
      },
      documentConfigs: docConfigs.map((row) => ({
        id: row.id,
        documentKind: row.documentKind as DocumentKindCode,
        documentLabel:
          DOCUMENT_KIND_LABELS[row.documentKind as DocumentKindCode] ?? row.documentKind,
        educationLevel: normalizeEducationLevel(row.educationLevel),
        educationLevelLabel:
          TEMPLATE_EDUCATION_LEVEL_LABELS[normalizeEducationLevel(row.educationLevel)],
        displayName: row.displayName,
        layoutCode: isCertificateDocumentKind(row.documentKind)
          ? normalizeCertificateLayoutCode(row.layoutCode)
          : row.layoutCode,
        customTemplateItemId: row.customTemplateItemId,
        themeStyleCode: row.themeStyleCode,
        headerMode: row.headerMode as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE',
        headerPresetCode: row.headerPresetCode as HeaderPresetCode | null,
        headerOverrides: row.headerOverridesJson
          ? resolveDocumentHeaderConfig(row.headerOverridesJson)
          : null,
        footerMode: row.footerMode as 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE',
        footerPresetCode: row.footerPresetCode as FooterPresetCode | null,
        footerOverrides: row.footerOverridesJson
          ? resolveDocumentFooterConfig(row.footerOverridesJson)
          : null,
        pageFormat: row.pageFormat,
        orientation: row.orientation as PdfOrientationCode,
        signatures: parseSignaturesConfig(
          row.signaturesJson,
          row.documentKind as DocumentKindCode,
        ),
        contentOptions: resolveDocumentContentOptions(row.contentOptionsJson),
        isActive: row.isActive,
        updatedAt: row.updatedAt.toISOString(),
      })),
      customSignatories: customSignatories.map((s) => ({
        id: s.id,
        code: s.code,
        category: s.category,
        fullName: s.fullName,
        roleTitle: s.roleTitle,
        hasSignature: Boolean(s.signatureFileId),
      })),
      brandingReadiness: {
        hasLogo: Boolean(schoolCfg?.logoFileId),
        hasSecondaryLogo: Boolean(selection?.secondaryLogoFileId),
        hasRectorSignature: Boolean(schoolCfg?.rectorSignatureId),
        hasSecretarySignature: Boolean(schoolCfg?.secretarySignatureId),
        brandPrimaryHex: schoolCfg?.brandPrimaryHex ?? '#1E3A8A',
      },
    };
  }

  async updateFormatsMatrix(
    dto: FormatsMatrixUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: TemplateAuditMeta,
  ) {
    const { tenant, prisma, selection } = await this.ensureBaseAndDefaults();
    const [policy, { customDesigns }, existingDocs] = await Promise.all([
      this.loadTenantTemplatePolicy(tenant.id),
      this.loadAllowedMasterCatalog(tenant.id),
      prisma.documentTemplateConfig.findMany(),
    ]);

    const findExisting = (kind: DocumentKindCode, level: TemplateEducationLevelCode) =>
      existingDocs.find(
        (r) => r.documentKind === kind && normalizeEducationLevel(r.educationLevel) === level,
      ) ?? null;

    const resolveCustomId = (
      kind: DocumentKindCode,
      layoutCode: string,
      explicitId?: string | null,
    ): string | null => {
      if (explicitId) {
        const match = customDesigns.find(
          (c) =>
            c.id === explicitId &&
            (c.documentKind === kind ||
              (isCertificateDocumentKind(kind) && isCertificateDocumentKind(c.documentKind))),
        );
        if (!match) {
          throw new DomainException(
            ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
            'El diseño personalizado seleccionado no está habilitado para esta institución.',
            HttpStatus.FORBIDDEN,
          );
        }
        return match.id;
      }
      const byCode = customDesigns.find(
        (c) =>
          c.layoutCode === layoutCode &&
          (c.documentKind === kind ||
            (isCertificateDocumentKind(kind) && isCertificateDocumentKind(c.documentKind))),
      );
      return byCode?.id ?? null;
    };

    const upsertSimpleLayout = async (params: {
      kind: DocumentKindCode;
      level: TemplateEducationLevelCode;
      layoutCode: string;
      customTemplateItemId?: string | null;
      contentPatch?: Partial<ReturnType<typeof resolveDocumentContentOptions>>;
      displayName?: string | null;
    }) => {
      const existing = findExisting(params.kind, params.level);
      const fallbackAll = findExisting(params.kind, 'ALL');
      const baseContent = resolveDocumentContentOptions(
        existing?.contentOptionsJson ?? fallbackAll?.contentOptionsJson,
      );
      const mergedContent = resolveDocumentContentOptions({
        ...baseContent,
        ...(params.contentPatch ?? {}),
      });
      const isRoster =
        params.kind === 'PLANILLA_NOTAS' || params.kind === 'PLANILLA_ASISTENCIA';
      const sigs = existing?.signaturesJson ?? fallbackAll?.signaturesJson ?? defaultSignaturesForKind(params.kind);

      await prisma.documentTemplateConfig.upsert({
        where: {
          documentKind_educationLevel: {
            documentKind: params.kind,
            educationLevel: params.level,
          },
        },
        update: {
          layoutCode: params.layoutCode,
          customTemplateItemId: params.customTemplateItemId ?? null,
          contentOptionsJson: mergedContent as unknown as TenantPrisma.InputJsonValue,
          ...(params.displayName !== undefined ? { displayName: params.displayName } : {}),
        },
        create: {
          documentKind: params.kind,
          educationLevel: params.level,
          displayName: params.displayName ?? null,
          layoutCode: params.layoutCode,
          customTemplateItemId: params.customTemplateItemId ?? null,
          themeStyleCode: fallbackAll?.themeStyleCode ?? 'INHERIT',
          headerMode: fallbackAll?.headerMode ?? (isRoster ? 'CUSTOM_PRESET' : 'INHERIT_DEFAULT'),
          headerPresetCode: fallbackAll?.headerPresetCode ?? (isRoster ? 'COMPACT_ONE_LINE' : null),
          footerMode: fallbackAll?.footerMode ?? (isRoster ? 'CUSTOM_PRESET' : 'INHERIT_DEFAULT'),
          footerPresetCode: fallbackAll?.footerPresetCode ?? (isRoster ? 'LEGAL_ONLY' : null),
          pageFormat: fallbackAll?.pageFormat ?? 'INHERIT',
          orientation: fallbackAll?.orientation ?? (isRoster ? 'LANDSCAPE' : 'PORTRAIT'),
          signaturesJson: sigs as unknown as TenantPrisma.InputJsonValue,
          contentOptionsJson: mergedContent as unknown as TenantPrisma.InputJsonValue,
          isActive: true,
        },
      });
    };

    // 1. Boletines por nivel educativo
    if (dto.boletinByLevel && dto.boletinByLevel.length > 0) {
      const canEditBoletin = policy.editableFamilies.includes('BOLETIN_PERIODO');
      const allBoletin = findExisting('BOLETIN_PERIODO', 'ALL');

      for (const entry of dto.boletinByLevel) {
        const currentRow = findExisting('BOLETIN_PERIODO', entry.educationLevel) ?? allBoletin;
        const currentLayout =
          currentRow?.layoutCode ??
          (entry.educationLevel === 'PREESCOLAR'
            ? 'boletin_preescolar_cualitativo'
            : getDefaultLayoutCodeForKind('BOLETIN_PERIODO'));
        const layoutChanged = entry.layoutCode !== currentLayout;

        if (layoutChanged) {
          this.assertLayoutAllowedByPolicy(policy, 'BOLETIN_PERIODO', entry.layoutCode, true);
        } else if (canEditBoletin) {
          this.assertLayoutAllowedByPolicy(policy, 'BOLETIN_PERIODO', entry.layoutCode, false);
        }

        const customId = resolveCustomId(
          'BOLETIN_PERIODO',
          entry.layoutCode,
          entry.customTemplateItemId,
        );
        const showRank =
          entry.showStudentRanking !== undefined
            ? entry.showStudentRanking
            : entry.educationLevel === 'PREESCOLAR'
              ? dto.quickOptions?.showRankingPreescolar
              : dto.quickOptions?.showRankingGeneral;

        await upsertSimpleLayout({
          kind: 'BOLETIN_PERIODO',
          level: entry.educationLevel,
          layoutCode: canEditBoletin ? entry.layoutCode : currentLayout,
          customTemplateItemId: canEditBoletin ? customId : currentRow?.customTemplateItemId ?? null,
          displayName:
            entry.educationLevel === 'ALL'
              ? null
              : `Boletín ${TEMPLATE_EDUCATION_LEVEL_LABELS[entry.educationLevel]}`,
          contentPatch: {
            ...(showRank !== undefined ? { showStudentRanking: showRank } : {}),
            ...(entry.layoutCode === 'boletin_preescolar_cualitativo'
              ? { showNumericScore: false, showAreaSummary: false }
              : {}),
          },
        });
      }

      // Mantener sincronizada la fila base ALL con el primer nivel general (Primaria/Secundaria/etc.)
      const generalEntry =
        dto.boletinByLevel.find((e) => e.educationLevel !== 'PREESCOLAR') ?? dto.boletinByLevel[0];
      if (generalEntry && canEditBoletin) {
        const customId = resolveCustomId(
          'BOLETIN_PERIODO',
          generalEntry.layoutCode,
          generalEntry.customTemplateItemId,
        );
        await upsertSimpleLayout({
          kind: 'BOLETIN_PERIODO',
          level: 'ALL',
          layoutCode: generalEntry.layoutCode,
          customTemplateItemId: customId,
          contentPatch:
            dto.quickOptions?.showRankingGeneral !== undefined
              ? { showStudentRanking: dto.quickOptions.showRankingGeneral }
              : undefined,
        });
      }
    }

    // 2. Informe Final Anual
    if (dto.boletinAnual) {
      const canEditAnual = policy.editableFamilies.includes('BOLETIN_ANUAL');
      const currentAnual = findExisting('BOLETIN_ANUAL', 'ALL');
      const currentLayout = currentAnual?.layoutCode ?? getDefaultLayoutCodeForKind('BOLETIN_ANUAL');
      const layoutChanged = dto.boletinAnual.layoutCode !== currentLayout;

      if (layoutChanged) {
        this.assertLayoutAllowedByPolicy(policy, 'BOLETIN_ANUAL', dto.boletinAnual.layoutCode, true);
      } else if (canEditAnual) {
        this.assertLayoutAllowedByPolicy(policy, 'BOLETIN_ANUAL', dto.boletinAnual.layoutCode, false);
      }

      if (canEditAnual) {
        const customId = resolveCustomId(
          'BOLETIN_ANUAL',
          dto.boletinAnual.layoutCode,
          dto.boletinAnual.customTemplateItemId,
        );
        await upsertSimpleLayout({
          kind: 'BOLETIN_ANUAL',
          level: 'ALL',
          layoutCode: dto.boletinAnual.layoutCode,
          customTemplateItemId: customId,
        });
      }
    }

    // 3. Certificados y Constancias (MODELO UNIFICADO -> sincroniza Estudio, Notas y Matrícula)
    if (dto.certificadoUnificado) {
      const canEditCerts = policy.editableFamilies.includes('CERTIFICADOS');
      const currentCert = findExisting('CERTIFICADO_ESTUDIO', 'ALL');
      const currentNormalized = normalizeCertificateLayoutCode(currentCert?.layoutCode);
      const nextNormalized = normalizeCertificateLayoutCode(dto.certificadoUnificado.layoutCode);
      const layoutChanged = nextNormalized !== currentNormalized;

      if (layoutChanged) {
        this.assertLayoutAllowedByPolicy(policy, 'CERTIFICADOS', nextNormalized, true);
      } else if (canEditCerts) {
        this.assertLayoutAllowedByPolicy(policy, 'CERTIFICADOS', nextNormalized, false);
      }

      const finalLayoutCode = canEditCerts ? nextNormalized : currentNormalized;
      const customId = canEditCerts
        ? resolveCustomId(
            'CERTIFICADO_ESTUDIO',
            finalLayoutCode,
            dto.certificadoUnificado.customTemplateItemId,
          )
        : currentCert?.customTemplateItemId ?? null;

      const certPatch: Partial<ReturnType<typeof resolveDocumentContentOptions>> = {};
      if (dto.certificadoUnificado.showCityOnCertificates !== undefined) {
        certPatch.showCityOnCertificates = dto.certificadoUnificado.showCityOnCertificates;
      }
      if (dto.certificadoUnificado.cityExpedition !== undefined) {
        certPatch.cityExpedition = dto.certificadoUnificado.cityExpedition || null;
      }

      for (const certKind of CERTIFICATE_DOCUMENT_KINDS) {
        await upsertSimpleLayout({
          kind: certKind,
          level: 'ALL',
          layoutCode: finalLayoutCode,
          customTemplateItemId: customId,
          contentPatch: certPatch,
        });
      }
    }

    // 4. Ficha de Matrícula
    if (dto.fichaMatricula) {
      const canEditFicha = policy.editableFamilies.includes('FICHA_MATRICULA');
      const currentFicha = findExisting('FICHA_MATRICULA', 'ALL');
      const currentLayout = currentFicha?.layoutCode ?? getDefaultLayoutCodeForKind('FICHA_MATRICULA');
      const layoutChanged = dto.fichaMatricula.layoutCode !== currentLayout;

      if (layoutChanged) {
        this.assertLayoutAllowedByPolicy(policy, 'FICHA_MATRICULA', dto.fichaMatricula.layoutCode, true);
      } else if (canEditFicha) {
        this.assertLayoutAllowedByPolicy(policy, 'FICHA_MATRICULA', dto.fichaMatricula.layoutCode, false);
      }

      if (canEditFicha) {
        const customId = resolveCustomId(
          'FICHA_MATRICULA',
          dto.fichaMatricula.layoutCode,
          dto.fichaMatricula.customTemplateItemId,
        );
        await upsertSimpleLayout({
          kind: 'FICHA_MATRICULA',
          level: 'ALL',
          layoutCode: dto.fichaMatricula.layoutCode,
          customTemplateItemId: customId,
        });
      }
    }

    // 5. Planillas y Listas (solo editable si SuperAdmin lo habilitó)
    if (dto.planillas) {
      const canEditPlanillas = policy.editableFamilies.includes('PLANILLAS');
      const planillaItems: Array<{ kind: DocumentKindCode; nextCode?: string }> = [
        { kind: 'PLANILLA_NOTAS', nextCode: dto.planillas.planillaNotasLayoutCode },
        { kind: 'PLANILLA_ASISTENCIA', nextCode: dto.planillas.planillaAsistenciaLayoutCode },
        { kind: 'LISTA_ESTUDIANTES', nextCode: dto.planillas.listaEstudiantesLayoutCode },
      ];
      for (const item of planillaItems) {
        if (!item.nextCode) continue;
        const cur = findExisting(item.kind, 'ALL');
        const curCode = cur?.layoutCode ?? getDefaultLayoutCodeForKind(item.kind);
        if (item.nextCode !== curCode) {
          this.assertLayoutAllowedByPolicy(policy, 'PLANILLAS', item.nextCode, true);
        } else if (canEditPlanillas) {
          this.assertLayoutAllowedByPolicy(policy, 'PLANILLAS', item.nextCode, false);
        }
        if (canEditPlanillas) {
          await upsertSimpleLayout({
            kind: item.kind,
            level: 'ALL',
            layoutCode: item.nextCode,
            customTemplateItemId: null,
          });
        }
      }
    }

    // 6. Opciones rápidas globales (color de informes, segundo escudo, cert. inscripción, ciudad)
    if (selection && (dto.quickOptions || dto.certificadoUnificado)) {
      const curOverrides = resolveTemplateOverrides(selection.overridesJson);
      const curHeader = resolveDocumentHeaderConfig(selection.headerConfigJson);

      const nextOverrides = resolveTemplateOverrides({
        ...curOverrides,
        ...(dto.quickOptions?.reportAccentBgHex !== undefined
          ? { reportAccentBgHex: dto.quickOptions.reportAccentBgHex || null }
          : {}),
        ...(dto.quickOptions?.showSecondaryLogo !== undefined
          ? { showSecondaryLogo: dto.quickOptions.showSecondaryLogo }
          : {}),
        ...(dto.quickOptions?.allowInscriptionCertificate !== undefined
          ? { allowInscriptionCertificate: dto.quickOptions.allowInscriptionCertificate }
          : {}),
        ...(dto.quickOptions?.showRankingGeneral !== undefined
          ? { showStudentRanking: dto.quickOptions.showRankingGeneral }
          : {}),
        ...(dto.certificadoUnificado?.cityExpedition !== undefined
          ? { cityExpedition: dto.certificadoUnificado.cityExpedition || null }
          : {}),
      });

      const nextHeader = resolveDocumentHeaderConfig({
        ...curHeader,
        ...(dto.quickOptions?.showSecondaryLogo !== undefined
          ? { showSecondaryLogo: dto.quickOptions.showSecondaryLogo }
          : {}),
      });

      await prisma.tenantTemplateSelection.update({
        where: { id: selection.id },
        data: {
          overridesJson: nextOverrides as unknown as TenantPrisma.InputJsonValue,
          headerConfigJson: nextHeader as unknown as TenantPrisma.InputJsonValue,
        },
      });
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEMPLATE_FORMATS_MATRIX_UPDATED',
      entityType: 'TENANT_TEMPLATE_SELECTION',
      entityId: selection?.id ?? tenant.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        boletinLevels: dto.boletinByLevel?.map((b) => `${b.educationLevel}:${b.layoutCode}`),
        boletinAnual: dto.boletinAnual?.layoutCode,
        certificadoUnificado: dto.certificadoUnificado?.layoutCode,
        fichaMatricula: dto.fichaMatricula?.layoutCode,
        reportAccentBgHex: dto.quickOptions?.reportAccentBgHex,
      },
    });

    return this.getTemplateStudio();
  }

  async updateBaseConfig(
    dto: DocumentBaseConfigUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: TemplateAuditMeta,
  ) {
    const { tenant, prisma, selection } = await this.ensureBaseAndDefaults();
    if (!selection) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Configuración base de plantillas no inicializada.',
        HttpStatus.NOT_FOUND,
      );
    }

    let nextPkgId = selection.masterPackageId;
    let nextPkgCode = selection.masterPackageCode;
    if (dto.masterPackageId && dto.masterPackageId !== selection.masterPackageId) {
      const { enrichedPackages } = await this.loadAllowedMasterCatalog(tenant.id);
      const target = enrichedPackages.find((p) => p.id === dto.masterPackageId);
      if (!target) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Paquete no encontrado.', HttpStatus.NOT_FOUND);
      }
      if (!target.isAllowed) {
        throw new DomainException(
          ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
          `El paquete "${target.name}" no está habilitado para esta institución en SuperAdmin.`,
          HttpStatus.FORBIDDEN,
        );
      }
      nextPkgId = target.id;
      nextPkgCode = target.code;
    }

    const mergedHeader = resolveDocumentHeaderConfig({
      ...resolveDocumentHeaderConfig(selection.headerConfigJson),
      ...(dto.headerConfigJson ?? {}),
    });
    const mergedFooter = resolveDocumentFooterConfig({
      ...resolveDocumentFooterConfig(selection.footerConfigJson),
      ...(dto.footerConfigJson ?? {}),
    });
    const mergedOverrides = resolveTemplateOverrides({
      ...resolveTemplateOverrides(selection.overridesJson),
      ...(dto.overridesJson ?? {}),
      showLogo: mergedHeader.showLogo,
      showQrCode: mergedFooter.showQrCode,
      headerNote: mergedHeader.headerNote ?? null,
      footerNote: mergedFooter.footerNote ?? null,
    });

    await prisma.tenantTemplateSelection.update({
      where: { id: selection.id },
      data: {
        masterPackageId: nextPkgId,
        masterPackageCode: nextPkgCode,
        defaultHeaderPreset: dto.defaultHeaderPreset ?? selection.defaultHeaderPreset,
        defaultFooterPreset: dto.defaultFooterPreset ?? selection.defaultFooterPreset,
        ...(dto.secondaryLogoFileId !== undefined
          ? { secondaryLogoFileId: dto.secondaryLogoFileId }
          : {}),
        ...(dto.headerBannerFileId !== undefined
          ? { headerBannerFileId: dto.headerBannerFileId }
          : {}),
        headerConfigJson: mergedHeader as unknown as TenantPrisma.InputJsonValue,
        footerConfigJson: mergedFooter as unknown as TenantPrisma.InputJsonValue,
        overridesJson: mergedOverrides as unknown as TenantPrisma.InputJsonValue,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEMPLATE_BASE_IDENTITY_UPDATED',
      entityType: 'TENANT_TEMPLATE_SELECTION',
      entityId: selection.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        masterPackageCode: nextPkgCode,
        defaultHeaderPreset: dto.defaultHeaderPreset ?? selection.defaultHeaderPreset,
        defaultFooterPreset: dto.defaultFooterPreset ?? selection.defaultFooterPreset,
      },
    });

    return this.getTemplateStudio();
  }

  async uploadBaseAsset(
    assetKind: 'SECONDARY_LOGO' | 'HEADER_BANNER',
    file: Express.Multer.File | undefined,
    actor: TenantAccessJwtPayload,
    meta: TemplateAuditMeta,
  ) {
    if (!file) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe adjuntar una imagen PNG, JPG o WEBP en el campo "file".',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { prisma, selection } = await this.ensureBaseAndDefaults();
    if (!selection) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Configuración base no inicializada.', HttpStatus.NOT_FOUND);
    }

    const saved = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname || 'membrete.png',
      declaredMime: file.mimetype || 'image/png',
      category: 'branding',
      visibility: 'PUBLIC',
      uploadedById: actor.sub,
      allowedMimes: ['image/png', 'image/jpeg', 'image/webp'],
      maxBytes: 4 * 1024 * 1024,
    });

    await prisma.tenantTemplateSelection.update({
      where: { id: selection.id },
      data:
        assetKind === 'SECONDARY_LOGO'
          ? { secondaryLogoFileId: saved.id }
          : { headerBannerFileId: saved.id },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEMPLATE_BASE_ASSET_UPLOADED',
      entityType: 'TENANT_TEMPLATE_SELECTION',
      entityId: selection.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { assetKind, fileId: saved.id },
    });

    return {
      assetKind,
      fileId: saved.id,
      publicUrl: `/api/public/assets/${saved.id}`,
    };
  }

  async upsertDocumentConfig(
    dto: DocumentTemplateConfigUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: TemplateAuditMeta,
  ) {
    const { tenant, prisma } = await this.ensureBaseAndDefaults();
    const policy = await this.loadTenantTemplatePolicy(tenant.id);
    const family = mapDocumentKindToFormatFamily(dto.documentKind);
    const existingRow = await prisma.documentTemplateConfig.findUnique({
      where: {
        documentKind_educationLevel: {
          documentKind: dto.documentKind,
          educationLevel: dto.educationLevel,
        },
      },
      select: { layoutCode: true },
    });
    const normalizedLayoutCode = isCertificateDocumentKind(dto.documentKind)
      ? normalizeCertificateLayoutCode(dto.layoutCode)
      : dto.layoutCode;
    const currentNormalized = existingRow
      ? isCertificateDocumentKind(dto.documentKind)
        ? normalizeCertificateLayoutCode(existingRow.layoutCode)
        : existingRow.layoutCode
      : null;

    if (!currentNormalized || normalizedLayoutCode !== currentNormalized) {
      this.assertLayoutAllowedByPolicy(policy, family, normalizedLayoutCode, true);
    }

    // Si referencia un diseño personalizado de db_cincod.tpl_plantillas, validar acceso del tenant
    if (dto.customTemplateItemId) {
      const { customDesigns } = await this.loadAllowedMasterCatalog(tenant.id);
      const allowed = customDesigns.find(
        (c) =>
          c.id === dto.customTemplateItemId &&
          (c.documentKind === dto.documentKind ||
            (isCertificateDocumentKind(dto.documentKind) &&
              isCertificateDocumentKind(c.documentKind))),
      );
      if (!allowed) {
        throw new DomainException(
          ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
          'El diseño personalizado seleccionado no está habilitado para esta institución.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const signaturesPayload = dto.signaturesJson ?? defaultSignaturesForKind(dto.documentKind);
    const contentPayload = resolveDocumentContentOptions(dto.contentOptionsJson ?? {});

    const saved = await prisma.documentTemplateConfig.upsert({
      where: {
        documentKind_educationLevel: {
          documentKind: dto.documentKind,
          educationLevel: dto.educationLevel,
        },
      },
      update: {
        displayName: dto.displayName ?? null,
        layoutCode: normalizedLayoutCode,
        customTemplateItemId: dto.customTemplateItemId ?? null,
        themeStyleCode: dto.themeStyleCode,
        headerMode: dto.headerMode,
        headerPresetCode: dto.headerMode === 'CUSTOM_PRESET' ? dto.headerPresetCode ?? null : null,
        headerOverridesJson:
          dto.headerMode === 'CUSTOM_PRESET' && dto.headerOverridesJson
            ? (dto.headerOverridesJson as unknown as TenantPrisma.InputJsonValue)
            : undefined,
        footerMode: dto.footerMode,
        footerPresetCode: dto.footerMode === 'CUSTOM_PRESET' ? dto.footerPresetCode ?? null : null,
        footerOverridesJson:
          dto.footerMode === 'CUSTOM_PRESET' && dto.footerOverridesJson
            ? (dto.footerOverridesJson as unknown as TenantPrisma.InputJsonValue)
            : undefined,
        pageFormat: dto.pageFormat,
        orientation: dto.orientation,
        signaturesJson: signaturesPayload as unknown as TenantPrisma.InputJsonValue,
        contentOptionsJson: contentPayload as unknown as TenantPrisma.InputJsonValue,
        isActive: dto.isActive ?? true,
      },
      create: {
        documentKind: dto.documentKind,
        educationLevel: dto.educationLevel,
        displayName: dto.displayName ?? null,
        layoutCode: normalizedLayoutCode,
        customTemplateItemId: dto.customTemplateItemId ?? null,
        themeStyleCode: dto.themeStyleCode,
        headerMode: dto.headerMode,
        headerPresetCode: dto.headerMode === 'CUSTOM_PRESET' ? dto.headerPresetCode ?? null : null,
        headerOverridesJson:
          dto.headerMode === 'CUSTOM_PRESET' && dto.headerOverridesJson
            ? (dto.headerOverridesJson as unknown as TenantPrisma.InputJsonValue)
            : undefined,
        footerMode: dto.footerMode,
        footerPresetCode: dto.footerMode === 'CUSTOM_PRESET' ? dto.footerPresetCode ?? null : null,
        footerOverridesJson:
          dto.footerMode === 'CUSTOM_PRESET' && dto.footerOverridesJson
            ? (dto.footerOverridesJson as unknown as TenantPrisma.InputJsonValue)
            : undefined,
        pageFormat: dto.pageFormat,
        orientation: dto.orientation,
        signaturesJson: signaturesPayload as unknown as TenantPrisma.InputJsonValue,
        contentOptionsJson: contentPayload as unknown as TenantPrisma.InputJsonValue,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'DOCUMENT_TEMPLATE_CONFIG_SAVED',
      entityType: 'DOCUMENT_TEMPLATE_CONFIG',
      entityId: saved.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        documentKind: saved.documentKind,
        educationLevel: saved.educationLevel,
        layoutCode: saved.layoutCode,
        headerMode: saved.headerMode,
        footerMode: saved.footerMode,
        signaturesCount: signaturesPayload.items.length,
      },
    });

    return this.getTemplateStudio();
  }

  async deleteDocumentConfig(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: TemplateAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.documentTemplateConfig.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Configuración de plantilla no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (existing.educationLevel === 'ALL') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No se puede eliminar la configuración base (Todos los niveles) de un informe; solo variantes específicas por nivel educativo.',
        HttpStatus.BAD_REQUEST,
      );
    }

    await prisma.documentTemplateConfig.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'DOCUMENT_TEMPLATE_VARIANT_DELETED',
      entityType: 'DOCUMENT_TEMPLATE_CONFIG',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
    });

    return this.getTemplateStudio();
  }

  async applyPackagePreset(
    dto: ApplyTemplatePackagePresetInput,
    actor: TenantAccessJwtPayload,
    meta: TemplateAuditMeta,
  ) {
    const { tenant, prisma, selection } = await this.ensureBaseAndDefaults();
    const { enrichedPackages } = await this.loadAllowedMasterCatalog(tenant.id);
    const pkg = enrichedPackages.find((p) => p.id === dto.masterPackageId);
    if (!pkg) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Paquete no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (!pkg.isAllowed) {
      throw new DomainException(
        ErrorCode.TEMPLATE_PACKAGE_NOT_ALLOWED,
        `El paquete "${pkg.name}" (${pkg.minPlan}) no está habilitado para este colegio en SuperAdmin.`,
        HttpStatus.FORBIDDEN,
      );
    }

    const defaultHeaderPreset: HeaderPresetCode =
      pkg.code === 'executive'
        ? 'EXECUTIVE_BANNER'
        : pkg.code === 'modern_minimal'
          ? 'MODERN_LEFT'
          : 'CLASSIC_CENTERED';

    if (selection) {
      await prisma.tenantTemplateSelection.update({
        where: { id: selection.id },
        data: {
          masterPackageId: pkg.id,
          masterPackageCode: pkg.code,
          defaultHeaderPreset,
          defaultFooterPreset: 'OFFICIAL_QR',
        },
      });
    }

    if (dto.resetDocumentOverrides) {
      const unifiedCertCode = pkg.code === 'modern_minimal' ? 'cert_formato_02' : 'cert_formato_01';
      await prisma.documentTemplateConfig.updateMany({
        where: { educationLevel: 'ALL' },
        data: { themeStyleCode: 'INHERIT' },
      });
      await prisma.documentTemplateConfig.updateMany({
        where: {
          documentKind: { in: [...CERTIFICATE_DOCUMENT_KINDS] },
          educationLevel: 'ALL',
        },
        data: { layoutCode: unifiedCertCode },
      });
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEMPLATE_PACKAGE_PRESET_APPLIED',
      entityType: 'TENANT_TEMPLATE_SELECTION',
      entityId: selection?.id ?? pkg.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        packageCode: pkg.code,
        resetDocumentOverrides: Boolean(dto.resetDocumentOverrides),
      },
    });

    return this.getTemplateStudio();
  }

  // ===========================================================================
  // 4. VISTA PREVIA PDF EN VIVO CON DATOS DE MUESTRA (NO ESCRIBE doc_emitidos)
  // ===========================================================================

  async renderSamplePreviewPdf(
    dto: DocumentTemplatePreviewInput,
    actor: TenantAccessJwtPayload,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const { selection } = await this.ensureBaseAndDefaults();

    const cfg = await prisma.schoolConfig.findFirst({
      include: {
        logoFile: { select: { storageKey: true, detectedMime: true } },
        rectorSignature: { select: { storageKey: true, detectedMime: true } },
        secretarySignature: { select: { storageKey: true, detectedMime: true } },
        rectorUser: { select: { firstName: true, lastName: true } },
        secretaryUser: { select: { firstName: true, lastName: true } },
      },
    });

    const [logoDataUri, rectorSignatureDataUri, secretarySignatureDataUri, qrSvg, spec] =
      await Promise.all([
        this.pdfRenderer.loadStoredFileAsDataUri(cfg?.logoFile),
        this.pdfRenderer.loadStoredFileAsDataUri(cfg?.rectorSignature),
        this.pdfRenderer.loadStoredFileAsDataUri(cfg?.secretarySignature),
        this.pdfRenderer.generateQrSvg('https://cincod.edu.co/verificar/CD-PREVIEW-MUESTRA'),
        this.resolveEffectiveSpec({
          documentKind: dto.documentKind,
          educationLevel: dto.educationLevel,
          actors: { issuerUserId: actor.sub },
          isPreview: true,
          baseConfigOverride: dto.baseConfigOverride,
          docConfigOverride: dto.documentConfigOverride,
        }),
      ]);

    const branding: DocumentBrandingContext = {
      officialName: cfg?.officialName || 'Institución Educativa CINCO D',
      shortName: cfg?.shortName || 'CINCO D',
      slogan: cfg?.slogan ?? null,
      daneCode: cfg?.daneCode ?? null,
      nit: cfg?.nit ?? null,
      approvalResolution: cfg?.approvalResolution ?? null,
      icfesCode: cfg?.icfesCode ?? null,
      address: cfg?.address ?? null,
      cityName: cfg?.cityName ?? null,
      departmentName: cfg?.departmentName ?? null,
      phone: cfg?.phone ?? null,
      publicEmail: cfg?.publicEmail ?? null,
      websiteUrl: cfg?.websiteUrl ?? null,
      rectorName: cfg?.rectorUser
        ? `${cfg.rectorUser.firstName} ${cfg.rectorUser.lastName}`.trim()
        : cfg?.rectorName ?? 'Rectoría Institucional',
      secretaryName: cfg?.secretaryUser
        ? `${cfg.secretaryUser.firstName} ${cfg.secretaryUser.lastName}`.trim()
        : cfg?.secretaryName ?? 'Secretaría Académica',
      brandPrimaryHex: cfg?.brandPrimaryHex || '#1E3A8A',
      brandSecondaryHex: cfg?.brandSecondaryHex || '#0F766E',
      brandAccentHex: cfg?.brandAccentHex || '#D97706',
      brandHeaderBgHex: cfg?.brandHeaderBgHex || '#0F172A',
      brandHeaderTextHex: cfg?.brandHeaderTextHex || '#FFFFFF',
      logoDataUri,
      rectorSignatureDataUri,
      secretarySignatureDataUri,
      packageCode: selection?.masterPackageCode || 'classic_institutional',
      packageName: 'Vista Previa',
      overrides: resolveTemplateOverrides({
        ...resolveTemplateOverrides(selection?.overridesJson),
        ...(dto.baseConfigOverride?.overridesJson ?? {}),
      }),
    };

    const html = buildSamplePreviewHtml(branding, spec, {
      verificationCode: 'CD-2026-MUESTRA',
      verifyUrl: 'https://tu-colegio.cincod.edu.co/verificar/CD-2026-MUESTRA',
      qrSvg,
      issuedAt: new Date(),
    });

    const landscape = spec.orientation === 'LANDSCAPE';
    const footerText = buildModularPageFooterText(branding, spec);
    const buffer = await this.pdfRenderer.renderHtmlToPdf(html, {
      format: spec.pageFormat,
      landscape,
      showPageNumbers: spec.footerConfig.showPageNumbers,
      footerText,
      margin: landscape
        ? { top: '10mm', right: '10mm', left: '10mm' }
        : { top: '11mm', right: '12mm', left: '12mm' },
    });

    return {
      buffer,
      filename: `vista_previa_${dto.documentKind.toLowerCase()}_${spec.layoutCode}.pdf`,
    };
  }

  /**
   * Resuelve branding institucional completo + ModularDocumentSpec para un certificado
   * editable de `cfg_certificados_plantillas`, heredando Layer 2 (encabezado/pie/logos)
   * y Layer 3 (firmas dinámicas del Bloque 1).
   */
  async buildCertificateModularSpecAndBranding(params: {
    documentKind: DocumentKindCode;
    templateCode: string;
    htmlTemplate: string;
    cssTemplate: string;
    headerMode: 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE';
    headerPresetCode?: HeaderPresetCode | null;
    headerOverridesJson?: unknown;
    footerMode: 'INHERIT_DEFAULT' | 'CUSTOM_PRESET' | 'NONE';
    footerPresetCode?: FooterPresetCode | null;
    footerOverridesJson?: unknown;
    pageFormat: 'INHERIT' | PdfPageFormatCode;
    orientation: PdfOrientationCode;
    signaturesJson?: unknown;
    actors: DocumentActorsInput;
    isPreview?: boolean;
  }): Promise<{
    branding: DocumentBrandingContext;
    spec: ModularDocumentSpec;
    schoolConfig: {
      normativeRulesJson: unknown;
      calendarType: string;
      countryCode: string;
      timezone: string;
      cityName: string | null;
      departmentName: string | null;
      icfesCode: string | null;
      daneCode: string | null;
    };
  }> {
    const { prisma, selection } = await this.ensureBaseAndDefaults();

    const cfg = await prisma.schoolConfig.findFirst({
      include: {
        logoFile: { select: { storageKey: true, detectedMime: true } },
        rectorSignature: { select: { storageKey: true, detectedMime: true } },
        secretarySignature: { select: { storageKey: true, detectedMime: true } },
        rectorUser: { select: { firstName: true, lastName: true } },
        secretaryUser: { select: { firstName: true, lastName: true } },
      },
    });

    const legacyOverrides = resolveTemplateOverrides(selection?.overridesJson);
    const baseHeaderPreset = (selection?.defaultHeaderPreset ?? 'CLASSIC_CENTERED') as HeaderPresetCode;
    const baseFooterPreset = (selection?.defaultFooterPreset ?? 'OFFICIAL_QR') as FooterPresetCode;
    const baseHeaderConfig = resolveDocumentHeaderConfig(selection?.headerConfigJson);
    const baseFooterConfig = resolveDocumentFooterConfig(selection?.footerConfigJson);

    const resolvedHeaderPreset: HeaderPresetCode | 'NONE' =
      params.headerMode === 'NONE'
        ? 'NONE'
        : params.headerMode === 'CUSTOM_PRESET'
          ? ((params.headerPresetCode ?? baseHeaderPreset) as HeaderPresetCode)
          : baseHeaderPreset;

    const resolvedFooterPreset: FooterPresetCode | 'NONE' =
      params.footerMode === 'NONE'
        ? 'NONE'
        : params.footerMode === 'CUSTOM_PRESET'
          ? ((params.footerPresetCode ?? baseFooterPreset) as FooterPresetCode)
          : baseFooterPreset;

    const resolvedHeaderConfig =
      params.headerMode === 'CUSTOM_PRESET'
        ? resolveDocumentHeaderConfig({
            ...baseHeaderConfig,
            ...(params.headerOverridesJson && typeof params.headerOverridesJson === 'object'
              ? params.headerOverridesJson
              : {}),
          })
        : baseHeaderConfig;

    const resolvedFooterConfig =
      params.footerMode === 'CUSTOM_PRESET'
        ? resolveDocumentFooterConfig({
            ...baseFooterConfig,
            ...(params.footerOverridesJson && typeof params.footerOverridesJson === 'object'
              ? params.footerOverridesJson
              : {}),
          })
        : baseFooterConfig;

    const resolvedPageFormat: PdfPageFormatCode =
      params.pageFormat === 'INHERIT'
        ? ((legacyOverrides.pageFormat ?? 'LETTER') as PdfPageFormatCode)
        : params.pageFormat;

    const signaturesCfg = parseSignaturesConfig(params.signaturesJson, params.documentKind);

    const [
      logoDataUri,
      rectorSignatureDataUri,
      secretarySignatureDataUri,
      secondaryLogoDataUri,
      headerBannerDataUri,
      signatures,
    ] = await Promise.all([
      this.pdfRenderer.loadStoredFileAsDataUri(cfg?.logoFile),
      this.pdfRenderer.loadStoredFileAsDataUri(cfg?.rectorSignature),
      this.pdfRenderer.loadStoredFileAsDataUri(cfg?.secretarySignature),
      this.pdfRenderer.loadStoredFileAsDataUri(selection?.secondaryLogoFile),
      this.pdfRenderer.loadStoredFileAsDataUri(selection?.headerBannerFile),
      this.resolveSignaturesForContext(signaturesCfg, params.actors, Boolean(params.isPreview)),
    ]);

    const branding: DocumentBrandingContext = {
      officialName: cfg?.officialName || 'Institución Educativa CINCO D',
      shortName: cfg?.shortName || 'CINCO D',
      slogan: cfg?.slogan ?? null,
      daneCode: cfg?.daneCode ?? null,
      nit: cfg?.nit ?? null,
      approvalResolution: cfg?.approvalResolution ?? null,
      icfesCode: cfg?.icfesCode ?? null,
      address: cfg?.address ?? null,
      cityName: cfg?.cityName ?? null,
      departmentName: cfg?.departmentName ?? null,
      phone: cfg?.phone ?? null,
      publicEmail: cfg?.publicEmail ?? null,
      websiteUrl: cfg?.websiteUrl ?? null,
      rectorName: cfg?.rectorUser
        ? `${cfg.rectorUser.firstName} ${cfg.rectorUser.lastName}`.trim()
        : cfg?.rectorName ?? 'Rectoría Institucional',
      secretaryName: cfg?.secretaryUser
        ? `${cfg.secretaryUser.firstName} ${cfg.secretaryUser.lastName}`.trim()
        : cfg?.secretaryName ?? 'Secretaría Académica',
      brandPrimaryHex: cfg?.brandPrimaryHex || '#1E3A8A',
      brandSecondaryHex: cfg?.brandSecondaryHex || '#0F766E',
      brandAccentHex: cfg?.brandAccentHex || '#D97706',
      brandHeaderBgHex: cfg?.brandHeaderBgHex || '#0F172A',
      brandHeaderTextHex: cfg?.brandHeaderTextHex || '#FFFFFF',
      logoDataUri,
      rectorSignatureDataUri,
      secretarySignatureDataUri,
      packageCode: selection?.masterPackageCode || 'classic_institutional',
      packageName: selection?.masterPackageCode || 'Institucional',
      overrides: legacyOverrides,
    };

    const spec: ModularDocumentSpec = {
      documentKind: params.documentKind,
      educationLevel: 'ALL',
      layoutCode: params.templateCode.toLowerCase(),
      renderEngine: 'CUSTOM_MUSTACHE_SAFE',
      customHtmlTemplate: params.htmlTemplate,
      customCssTemplate: params.cssTemplate,
      themeStyleCode: 'INHERIT',
      headerPreset: resolvedHeaderPreset,
      headerConfig: resolvedHeaderConfig,
      footerPreset: resolvedFooterPreset,
      footerConfig: resolvedFooterConfig,
      pageFormat: resolvedPageFormat,
      orientation: params.orientation,
      signaturesEnabled: signaturesCfg.enabled,
      signaturesLayout: signaturesCfg.layout,
      signatures,
      contentOptions: resolveDocumentContentOptions({}),
      secondaryLogoDataUri,
      headerBannerDataUri,
    };

    return {
      branding,
      spec,
      schoolConfig: {
        normativeRulesJson: cfg?.normativeRulesJson ?? {},
        calendarType: cfg?.calendarType ?? 'CALENDAR_A',
        countryCode: cfg?.countryCode ?? 'CO',
        timezone: cfg?.timezone ?? 'America/Bogota',
        cityName: cfg?.cityName ?? null,
        departmentName: cfg?.departmentName ?? null,
        icfesCode: cfg?.icfesCode ?? null,
        daneCode: cfg?.daneCode ?? null,
      },
    };
  }
}
