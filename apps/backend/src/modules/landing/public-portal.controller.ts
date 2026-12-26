import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ENROLLMENT_REQUIREMENT_LEVELS,
  ErrorCode,
  getAcademicYearStatusLabel,
  getEnrollmentRequirementLevelLabel,
  getEnrollmentStatusMeta,
  type PublicOfferQuotaStatus,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatShifts,
  evaluatePublicAdmissionsWindow,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  pqrsCreateSchema,
  publicEnrollmentLookupSchema,
  resolveInstitutionalSettings,
  resolvePublicAdmissionsConfig,
} from '@cincod/shared-validation';
import { DomainException } from '../../core/exceptions/domain.exception';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import { NotificationsService } from '../notifications/notifications.service';
import { DocumentsPdfService } from '../documents-pdf/documents-pdf.service';

function normalizeDocForLookup(val: string | null | undefined): string {
  return (val ?? '').trim().replace(/[\s.-]+/g, '').toUpperCase();
}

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

@ApiTags('Portal Público del Colegio (White-Label + Landing)')
@Controller('public')
@UseGuards(TenantRequiredGuard)
export class PublicPortalController {
  private readonly enrollmentLookupRateByIp = new Map<string, number[]>();

  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly storageService: StorageService,
    private readonly notificationsService: NotificationsService,
    private readonly documentsPdfService: DocumentsPdfService,
  ) {}

  @Get('bootstrap')
  @ApiOperation({ summary: 'Bootstrap público del colegio: White-Label CSS, módulos habilitados y landing modular' })
  async getBootstrap() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const [
      schoolConfig,
      accessConfig,
      enabledModules,
      landingModules,
      campuses,
      recentPosts,
      memories,
      documents,
      enrollmentRequirements,
      openAcademicYears,
    ] = await Promise.all([
      prisma.schoolConfig.findFirst({
        include: {
          rectorUser: {
            select: { firstName: true, lastName: true, email: true },
          },
          secretaryUser: {
            select: { firstName: true, lastName: true, email: true },
          },
        },
      }),
      prisma.accessConfig.findFirst({
        select: {
          allowPublicRegistration: true,
          allowedSelfRegisterRoles: true,
          approvalMode: true,
          allowPasswordLogin: true,
          allowEmailOtpLogin: true,
          requireHabeasDataConsent: true,
          habeasDataPolicyText: true,
        },
      }),
      prisma.tenantModule.findMany({
        where: { isEnabled: true },
        select: { moduleCode: true, settingsJson: true },
      }),
      prisma.landingModule.findMany({
        where: { isEnabled: true },
        orderBy: { sortOrder: 'asc' },
      }),
      prisma.campus.findMany({
        where: { deletedAt: null, isActive: true },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        include: {
          coordinatorUser: {
            select: { firstName: true, lastName: true, email: true },
          },
        },
      }),
      prisma.landingPost.findMany({
        where: { isPublished: true, deletedAt: null },
        orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
        take: 6,
      }),
      prisma.institutionalMemory.findMany({
        where: { isPublished: true, deletedAt: null },
        orderBy: [{ year: 'desc' }, { sortOrder: 'asc' }],
        take: 8,
      }),
      prisma.institutionalDocument.findMany({
        where: { isPublished: true, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        take: 20,
      }),
      prisma.enrollmentRequirement.findMany({
        where: { isActive: true, showOnPublicPortal: true, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { description: 'asc' }],
        select: {
          id: true,
          educationLevel: true,
          description: true,
          sortOrder: true,
        },
      }),
      prisma.academicYear.findMany({
        where: { deletedAt: null, status: { in: ['INSCRIPCION', 'VIGENTE'] }, isClosed: false },
        orderBy: [{ yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true },
      }),
    ]);

    const institutionalSettings = resolveInstitutionalSettings(
      schoolConfig?.normativeRulesJson,
      schoolConfig?.normativePresetCode,
    );

    const enabledModuleCodes = enabledModules.map((m) => m.moduleCode);
    const admissionsModuleRow = enabledModules.find((m) => m.moduleCode === 'admissions');
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsModuleRow?.settingsJson);
    const admissionsWindow = evaluatePublicAdmissionsWindow(admissionsConfig);
    const registrationAvailable =
      Boolean(accessConfig?.allowPublicRegistration) &&
      enabledModuleCodes.includes('public_registration');

    const serializedCampuses = campuses.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      daneCampusCode: c.daneCampusCode,
      simatConsecutive: c.simatConsecutive,
      address: c.address,
      cityName: c.cityName,
      departmentName: c.departmentName,
      divipolaMunicipality: c.divipolaMunicipality,
      zoneType: c.zoneType,
      phone: c.phone,
      email: c.email,
      scheduleInfo: c.scheduleInfo,
      isMain: c.isMain,
      coordinatorName: c.coordinatorUser
        ? `${c.coordinatorUser.firstName} ${c.coordinatorUser.lastName}`.trim()
        : null,
      coordinatorEmail: c.coordinatorUser?.email ?? null,
    }));
    const mainCampus = serializedCampuses.find((c) => c.isMain) ?? serializedCampuses[0] ?? null;

    return {
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        subdomain: tenant.subdomain,
        name: tenant.name,
      },
      schoolConfig: schoolConfig
        ? {
            ...schoolConfig,
            rectorName: schoolConfig.rectorUser
              ? `${schoolConfig.rectorUser.firstName} ${schoolConfig.rectorUser.lastName}`.trim()
              : schoolConfig.rectorName,
            rectorEmail: schoolConfig.rectorUser?.email ?? null,
            secretaryName: schoolConfig.secretaryUser
              ? `${schoolConfig.secretaryUser.firstName} ${schoolConfig.secretaryUser.lastName}`.trim()
              : schoolConfig.secretaryName,
            secretaryEmail: schoolConfig.secretaryUser?.email ?? null,
            // La Sede Principal provee la fuente única de contacto institucional para el portal
            address: mainCampus?.address || schoolConfig.address,
            cityName: mainCampus?.cityName || schoolConfig.cityName,
            departmentName: mainCampus?.departmentName || schoolConfig.departmentName,
            phone: mainCampus?.phone || schoolConfig.phone,
            publicEmail: mainCampus?.email || schoolConfig.publicEmail,
            logoUrl: schoolConfig.logoFileId ? `/api/public/assets/${schoolConfig.logoFileId}` : null,
            bannerUrl: schoolConfig.bannerFileId ? `/api/public/assets/${schoolConfig.bannerFileId}` : null,
            loginBackgroundUrl: schoolConfig.loginBackgroundFileId
              ? `/api/public/assets/${schoolConfig.loginBackgroundFileId}`
              : null,
          }
        : null,
      mainCampus,
      campuses: serializedCampuses,
      accessConfig: accessConfig
        ? {
            ...accessConfig,
            allowPublicRegistration: registrationAvailable,
          }
        : null,
      enabledModules: enabledModuleCodes,
      admissionsEnabled: enabledModuleCodes.includes('admissions'),
      publicEnrollmentLookupEnabled: institutionalSettings.showPublicEnrollmentLookup,
      publicEnrollmentLookupYears: openAcademicYears.map((y) => ({
        id: y.id,
        yearCode: y.yearCode,
        name: y.name,
        status: y.status,
        statusLabel: getAcademicYearStatusLabel(y.status),
      })),
      admissionsConfig: enabledModuleCodes.includes('admissions')
        ? {
            enabled: admissionsConfig.enabled,
            windowStatus: admissionsWindow.status,
            isOpen: admissionsWindow.isOpen,
            opensAt: admissionsWindow.opensAt,
            closesAt: admissionsWindow.closesAt,
            welcomeTitle: admissionsConfig.welcomeTitle,
            welcomeMessage: admissionsConfig.welcomeMessage,
            closedMessage: admissionsWindow.reasonMessage,
            termsAndConditionsText: admissionsConfig.termsAndConditionsText,
            requireEmailOtp: admissionsConfig.requireEmailOtp,
            quotaDisplayMode: admissionsConfig.quotaDisplayMode,
          }
        : null,
      landingModules,
      recentPosts,
      memories,
      documents: documents.map((d) => ({
        ...d,
        downloadUrl: `/api/public/assets/${d.fileId}`,
      })),
      enrollmentRequirements: (() => {
        const orderMap = new Map<string, number>(
          ENROLLMENT_REQUIREMENT_LEVELS.map((l) => [l.code, l.sortOrder]),
        );
        const byLevel = new Map<
          string,
          {
            educationLevel: string;
            label: string;
            sortOrder: number;
            items: Array<{ id: string; description: string; sortOrder: number }>;
          }
        >();
        for (const req of enrollmentRequirements) {
          const entry = byLevel.get(req.educationLevel) ?? {
            educationLevel: req.educationLevel,
            label: getEnrollmentRequirementLevelLabel(req.educationLevel),
            sortOrder: orderMap.get(req.educationLevel) ?? 99,
            items: [],
          };
          entry.items.push({
            id: req.id,
            description: req.description,
            sortOrder: req.sortOrder,
          });
          byLevel.set(req.educationLevel, entry);
        }
        return Array.from(byLevel.values()).sort(
          (a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label),
        );
      })(),
    };
  }

  @Get('offer')
  @ApiOperation({
    summary:
      'Oferta académica pública no sensible (Años abiertos, Sedes, Jornadas, Grados y combinaciones con grupos activos)',
  })
  async getPublicOffer() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const [accessConfig, enabledModules] = await Promise.all([
      prisma.accessConfig.findFirst({ select: { allowPublicRegistration: true } }),
      prisma.tenantModule.findMany({
        where: { isEnabled: true, moduleCode: { in: ['public_registration', 'admissions'] } },
        select: { moduleCode: true, settingsJson: true },
      }),
    ]);

    const enabledSet = new Set(enabledModules.map((m) => m.moduleCode));
    const admissionsMod = enabledModules.find((m) => m.moduleCode === 'admissions');
    const admissionsEnabled = enabledSet.has('admissions');
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const admissionsWindow = evaluatePublicAdmissionsWindow(admissionsConfig);
    const registrationAvailable =
      Boolean(accessConfig?.allowPublicRegistration) && enabledSet.has('public_registration');

    if (!registrationAvailable || (admissionsEnabled && !admissionsWindow.isOpen)) {
      return {
        available: false,
        admissionsEnabled,
        admissionsConfig,
        window: admissionsWindow,
        academicYears: [],
        campuses: [],
        shifts: [],
        grades: [],
        offerCombinations: [],
      };
    }

    const [openYears, campusesAll, shiftsAll, gradesAll, inactiveCatalogRows] = await Promise.all([
      prisma.academicYear.findMany({
        where: { deletedAt: null, status: { in: ['INSCRIPCION', 'VIGENTE'] }, isClosed: false },
        orderBy: [{ yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true },
      }),
      prisma.campus.findMany({
        where: { deletedAt: null, isActive: true },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true, isMain: true, address: true, cityName: true },
      }),
      prisma.shift.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, simatCode: true, startsTime: true, endsTime: true },
      }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          simatGradeCode: true,
          educationLevel: true,
          sortOrder: true,
        },
      }),
      prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      }),
    ]);

    // Año EN INSCRIPCIÓN por defecto; si allowCurrentYearTransfers está activo también expone el año VIGENTE
    const inscriptionYear = openYears.find((y) => y.status === 'INSCRIPCION') ?? null;
    const currentYear = openYears.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? null;
    const academicYears: typeof openYears = [];
    if (inscriptionYear) academicYears.push(inscriptionYear);
    if (
      currentYear &&
      (!inscriptionYear || (admissionsConfig.allowCurrentYearTransfers && currentYear.id !== inscriptionYear.id))
    ) {
      academicYears.push(currentYear);
    }

    const allowedCampusSet =
      admissionsConfig.allowedCampusIds.length > 0
        ? new Set(admissionsConfig.allowedCampusIds)
        : null;
    const allowedShiftSet =
      admissionsConfig.allowedShiftIds.length > 0
        ? new Set(admissionsConfig.allowedShiftIds)
        : null;
    const allowedGradeSet =
      admissionsConfig.allowedGradeLevelIds.length > 0
        ? new Set(admissionsConfig.allowedGradeLevelIds)
        : null;

    const targetYearIds = academicYears.map((y) => y.id);
    const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);
    const activeGroups =
      targetYearIds.length > 0
        ? await prisma.academicGroup.findMany({
            where: {
              deletedAt: null,
              isActive: true,
              academicYearId: { in: targetYearIds },
              campus: { deletedAt: null, isActive: true },
              shift: { isActive: true },
              gradeLevel: { deletedAt: null, isActive: true },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
            },
            select: {
              academicYearId: true,
              campusId: true,
              shiftId: true,
              gradeLevelId: true,
              maxCapacity: true,
              enrolledCount: true,
            },
          })
        : [];

    // Agrupar combinaciones permitidas calculando estado orientativo de cupos SIN exponer números exactos (Ley 1581)
    const comboMap = new Map<
      string,
      {
        academicYearId: string;
        campusId: string;
        shiftId: string;
        gradeLevelId: string;
        remainingSeats: number;
      }
    >();
    for (const g of activeGroups) {
      if (allowedCampusSet && !allowedCampusSet.has(g.campusId)) continue;
      if (allowedShiftSet && !allowedShiftSet.has(g.shiftId)) continue;
      if (allowedGradeSet && !allowedGradeSet.has(g.gradeLevelId)) continue;
      const key = `${g.academicYearId}|${g.campusId}|${g.shiftId}|${g.gradeLevelId}`;
      const free = Math.max(0, g.maxCapacity - g.enrolledCount);
      const prev = comboMap.get(key);
      if (!prev) {
        comboMap.set(key, {
          academicYearId: g.academicYearId,
          campusId: g.campusId,
          shiftId: g.shiftId,
          gradeLevelId: g.gradeLevelId,
          remainingSeats: free,
        });
      } else {
        prev.remainingSeats += free;
      }
    }

    const offerCombinations = Array.from(comboMap.values()).map((c) => {
      let quotaStatus: PublicOfferQuotaStatus | null = null;
      if (admissionsConfig.quotaDisplayMode !== 'HIDDEN') {
        if (c.remainingSeats <= 0) quotaStatus = 'FULL';
        else if (c.remainingSeats <= admissionsConfig.lowSeatsThreshold) quotaStatus = 'LOW';
        else quotaStatus = 'AVAILABLE';
      }
      return {
        academicYearId: c.academicYearId,
        campusId: c.campusId,
        shiftId: c.shiftId,
        gradeLevelId: c.gradeLevelId,
        quotaStatus,
      };
    });

    const usedCampusIds = new Set(offerCombinations.map((c) => c.campusId));
    const usedShiftIds = new Set(offerCombinations.map((c) => c.shiftId));
    const usedGradeIds = new Set(offerCombinations.map((c) => c.gradeLevelId));

    const campuses = campusesAll.filter((c) => usedCampusIds.has(c.id));
    const shifts = shiftsAll.filter((s) => usedShiftIds.has(s.id)).sort(compareSimatShifts);
    const grades = gradesAll.filter((g) => usedGradeIds.has(g.id)).sort(compareSimatGrades);

    return {
      available: true,
      admissionsEnabled,
      admissionsConfig,
      window: admissionsWindow,
      academicYears,
      campuses,
      shifts,
      grades,
      offerCombinations,
    };
  }

  @Get('posts')
  @ApiOperation({ summary: 'Lista paginada de noticias, eventos y comunicados públicos' })
  async listPublicPosts(
    @Query('type') type?: string,
    @Query('page') pageQuery?: string,
    @Query('limit') limitQuery?: string,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const page = Math.max(1, Number(pageQuery) || 1);
    const limit = Math.max(1, Math.min(50, Number(limitQuery) || 6));
    const where = {
      isPublished: true,
      deletedAt: null,
      ...(type && ['NEWS', 'EVENT', 'ANNOUNCEMENT'].includes(type)
        ? { postType: type as 'NEWS' | 'EVENT' | 'ANNOUNCEMENT' }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.landingPost.count({ where }),
      prisma.landingPost.findMany({
        where,
        orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  @Get('memories')
  @ApiOperation({ summary: 'Lista paginada de memorias institucionales filtrables por año' })
  async listPublicMemories(
    @Query('year') year?: string,
    @Query('page') pageQuery?: string,
    @Query('limit') limitQuery?: string,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const page = Math.max(1, Number(pageQuery) || 1);
    const limit = Math.max(1, Math.min(50, Number(limitQuery) || 6));
    const parsedYear = year ? Number(year) : undefined;
    const where = {
      isPublished: true,
      deletedAt: null,
      ...(parsedYear && !Number.isNaN(parsedYear) ? { year: parsedYear } : {}),
    };

    const [total, items, allYears] = await Promise.all([
      prisma.institutionalMemory.count({ where }),
      prisma.institutionalMemory.findMany({
        where,
        orderBy: [{ year: 'desc' }, { sortOrder: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.institutionalMemory.findMany({
        where: { isPublished: true, deletedAt: null },
        select: { year: true },
        distinct: ['year'],
        orderBy: { year: 'desc' },
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      availableYears: allYears.map((y) => y.year),
    };
  }

  @Get('documents')
  @ApiOperation({ summary: 'Lista paginada de documentos públicos de transparencia (PEI, Manual, SIEE)' })
  async listPublicDocuments(
    @Query('category') category?: string,
    @Query('page') pageQuery?: string,
    @Query('limit') limitQuery?: string,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const page = Math.max(1, Number(pageQuery) || 1);
    const limit = Math.max(1, Math.min(50, Number(limitQuery) || 6));
    const where = {
      isPublished: true,
      deletedAt: null,
      ...(category && category !== 'ALL' ? { category } : {}),
    };

    const [total, docs, allCats] = await Promise.all([
      prisma.institutionalDocument.count({ where }),
      prisma.institutionalDocument.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.institutionalDocument.findMany({
        where: { isPublished: true, deletedAt: null },
        select: { category: true },
        distinct: ['category'],
      }),
    ]);

    return {
      items: docs.map((d) => ({ ...d, downloadUrl: `/api/public/assets/${d.fileId}` })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      availableCategories: allCats.map((c) => c.category),
    };
  }

  @Post('pqrs')
  @ApiOperation({ summary: 'Radica una petición, queja, reclamo, sugerencia o contacto (PQRS)' })
  async submitPqrs(@Body() body: unknown) {
    const dto = parseWithZod(pqrsCreateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const radicado = `PQRS-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;

    const created = await prisma.pqrsSubmission.create({
      data: {
        radicado,
        pqrsType: dto.pqrsType,
        senderName: dto.senderName,
        senderEmail: dto.senderEmail,
        senderPhone: dto.senderPhone ?? null,
        subject: dto.subject,
        message: dto.message,
      },
    });

    await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'SECRETARY'], {
      category: 'PQRS',
      severity: 'WARNING',
      title: `Nueva PQRS radicada (${created.radicado})`,
      message: `${dto.senderName}: ${dto.subject}`,
      targetUrl: '/admin?section=LANDING_CONTENT&tab=PQRS',
      entityType: 'PQRS',
      entityId: created.id,
    });

    return {
      radicado: created.radicado,
      status: created.status,
      message: 'Tu solicitud fue radicada exitosamente.',
    };
  }

  @Get('assets/:fileId')
  @ApiOperation({ summary: 'Sirve un archivo público del colegio desde /storage/tenants/{slug}' })
  async servePublicAsset(@Param('fileId') fileId: string, @Res() res: Response) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const record = await prisma.storedFile.findUnique({ where: { id: fileId } });

    if (!record || record.deletedAt || record.visibility !== 'PUBLIC') {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Recurso público no encontrado.', HttpStatus.NOT_FOUND);
    }

    const buffer = await this.storageService.readTenantFile(record.storageKey);
    res.setHeader('Content-Type', record.detectedMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buffer);
  }

  @Get('verify-document/:code')
  @ApiOperation({
    summary:
      'Verifica públicamente la autenticidad, vigencia e integridad SHA-256 de un PDF emitido mediante su código QR (doc_emitidos)',
  })
  verifyDocument(@Param('code') code: string) {
    return this.documentsPdfService.verifyPublicDocument(code);
  }

  @Post('enrollment-lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Consulta pública rápida de matrícula del estudiante (sede, jornada, grado, grupo y estado) en años lectivos vigentes o en inscripción',
  })
  async lookupPublicEnrollment(@Body() body: unknown, @Req() req: Request) {
    const dto = parseWithZod(publicEnrollmentLookupSchema, body);
    if (dto.websiteHoneypot && dto.websiteHoneypot.trim().length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Solicitud rechazada por validación de seguridad.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const forwarded = req.headers['x-forwarded-for'];
    const rawIp =
      typeof forwarded === 'string'
        ? forwarded.split(',')[0]?.trim()
        : Array.isArray(forwarded)
          ? forwarded[0]?.trim()
          : req.ip;
    const ipKey = (rawIp || 'unknown').slice(0, 45);
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;

    if (this.enrollmentLookupRateByIp.size > 500) {
      for (const [key, timestamps] of this.enrollmentLookupRateByIp.entries()) {
        const fresh = timestamps.filter((ts) => now - ts < windowMs);
        if (fresh.length === 0) {
          this.enrollmentLookupRateByIp.delete(key);
        } else {
          this.enrollmentLookupRateByIp.set(key, fresh);
        }
      }
    }

    const prevHits = (this.enrollmentLookupRateByIp.get(ipKey) ?? []).filter(
      (ts) => now - ts < windowMs,
    );
    if (prevHits.length >= 20) {
      throw new DomainException(
        'RATE_LIMIT_EXCEEDED',
        'Has realizado demasiadas consultas en poco tiempo. Espera unos minutos antes de intentar nuevamente.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    prevHits.push(now);
    this.enrollmentLookupRateByIp.set(ipKey, prevHits);

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [schoolConfig, openYears] = await Promise.all([
      prisma.schoolConfig.findFirst({
        select: { normativePresetCode: true, normativeRulesJson: true },
      }),
      prisma.academicYear.findMany({
        where: { deletedAt: null, status: { in: ['INSCRIPCION', 'VIGENTE'] }, isClosed: false },
        orderBy: [{ yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true },
      }),
    ]);

    const institutionalSettings = resolveInstitutionalSettings(
      schoolConfig?.normativeRulesJson,
      schoolConfig?.normativePresetCode,
    );
    if (!institutionalSettings.showPublicEnrollmentLookup) {
      throw new DomainException(
        ErrorCode.PUBLIC_ENROLLMENT_LOOKUP_DISABLED,
        'La consulta pública de matrícula no se encuentra habilitada por la institución.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (openYears.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actualmente no hay un año lectivo vigente ni en proceso de inscripción habilitado para consulta.',
        HttpStatus.NOT_FOUND,
      );
    }

    const openYearIds = openYears.map((y) => y.id);
    const dayStartUtc = new Date(`${dto.birthDate}T00:00:00.000Z`);
    const dayEndUtc = new Date(dayStartUtc.getTime() + 24 * 60 * 60 * 1000);

    const candidates = await prisma.student.findMany({
      where: {
        deletedAt: null,
        birthDate: { gte: dayStartUtc, lt: dayEndUtc },
        enrollments: {
          some: {
            deletedAt: null,
            academicYearId: { in: openYearIds },
          },
        },
      },
      select: {
        id: true,
        documentType: true,
        documentNumber: true,
        firstName: true,
        middleName: true,
        lastName: true,
        secondLastName: true,
      },
    });

    const matchedStudents = candidates.filter(
      (s) => normalizeDocForLookup(s.documentNumber) === dto.documentNumber,
    );

    if (matchedStudents.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No encontramos matrícula ni inscripción registrada en el año lectivo vigente o en inscripción para el documento y fecha de nacimiento ingresados.',
        HttpStatus.NOT_FOUND,
      );
    }

    const matchedStudentIds = matchedStudents.map((s) => s.id);
    const [enrollments, statusCatalog] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          deletedAt: null,
          studentId: { in: matchedStudentIds },
          academicYearId: { in: openYearIds },
        },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, status: true },
          },
          academicGroup: {
            select: {
              id: true,
              code: true,
              name: true,
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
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
        orderBy: [{ academicYear: { yearCode: 'desc' } }, { enrolledAt: 'desc' }],
      }),
      prisma.enrollmentStatusCatalog.findMany({
        select: { code: true, description: true, certificateLabel: true },
      }),
    ]);

    if (enrollments.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No encontramos matrícula ni inscripción registrada en el año lectivo vigente o en inscripción para el documento y fecha de nacimiento ingresados.',
        HttpStatus.NOT_FOUND,
      );
    }

    const primaryStudent =
      matchedStudents.find((s) => s.id === enrollments[0].studentId) ?? matchedStudents[0];
    const statusMap = new Map(statusCatalog.map((row) => [row.code, row]));

    return {
      student: {
        fullName: buildNaturalStudentName(primaryStudent),
        documentType: primaryStudent.documentType,
        documentNumberMasked: maskDocumentNumber(primaryStudent.documentNumber),
      },
      enrollments: enrollments.map((enr) => {
        const catalogStatus = statusMap.get(enr.status);
        const fallbackMeta = getEnrollmentStatusMeta(enr.status);
        return {
          enrollmentCode: enr.enrollmentCode,
          academicYear: {
            yearCode: enr.academicYear.yearCode,
            name: enr.academicYear.name,
            status: enr.academicYear.status,
            statusLabel: getAcademicYearStatusLabel(enr.academicYear.status),
          },
          campus: {
            code: enr.academicGroup.campus.code,
            name: enr.academicGroup.campus.name,
          },
          shift: {
            code: enr.academicGroup.shift.code,
            name: enr.academicGroup.shift.name,
          },
          grade: {
            code: enr.academicGroup.gradeLevel.code,
            name: enr.academicGroup.gradeLevel.name,
            educationLevel: enr.academicGroup.gradeLevel.educationLevel,
          },
          group: {
            code: enr.academicGroup.code,
            name: enr.academicGroup.name,
            shortLabel: formatAcademicGroupShortLabel({
              code: enr.academicGroup.code,
              name: enr.academicGroup.name,
            }),
            label: formatAcademicGroupLabel({
              code: enr.academicGroup.code,
              name: enr.academicGroup.name,
              gradeLevel: { name: enr.academicGroup.gradeLevel.name },
            }),
          },
          status: enr.status,
          statusLabel: catalogStatus?.description || fallbackMeta.description,
          enrolledAt: enr.enrolledAt.toISOString(),
        };
      }),
    };
  }
}
