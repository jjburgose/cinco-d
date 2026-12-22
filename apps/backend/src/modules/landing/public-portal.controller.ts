import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  ENROLLMENT_REQUIREMENT_LEVELS,
  ErrorCode,
  getEnrollmentRequirementLevelLabel,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatShifts,
  pqrsCreateSchema,
} from '@cincod/shared-validation';
import { DomainException } from '../../core/exceptions/domain.exception';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import { NotificationsService } from '../notifications/notifications.service';
import { DocumentsPdfService } from '../documents-pdf/documents-pdf.service';

@ApiTags('Portal Público del Colegio (White-Label + Landing)')
@Controller('public')
@UseGuards(TenantRequiredGuard)
export class PublicPortalController {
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
        select: { moduleCode: true },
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
    ]);

    const enabledModuleCodes = enabledModules.map((m) => m.moduleCode);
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
        select: { moduleCode: true },
      }),
    ]);

    const enabledSet = new Set(enabledModules.map((m) => m.moduleCode));
    const registrationAvailable =
      Boolean(accessConfig?.allowPublicRegistration) && enabledSet.has('public_registration');

    if (!registrationAvailable) {
      return {
        available: false,
        admissionsEnabled: enabledSet.has('admissions'),
        academicYears: [],
        campuses: [],
        shifts: [],
        grades: [],
        offerCombinations: [],
      };
    }

    const [openYears, campuses, shifts, grades, inactiveCatalogRows] = await Promise.all([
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

    // En inscripciones públicas solo aparece el año EN INSCRIPCIÓN; si no existe, el año VIGENTE (nunca FINALIZADO)
    const targetInscriptionYear =
      openYears.find((y) => y.status === 'INSCRIPCION') ??
      openYears.find((y) => y.status === 'VIGENTE' || y.isCurrent) ??
      null;
    const academicYears = targetInscriptionYear ? [targetInscriptionYear] : [];

    const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);
    const activeGroups = targetInscriptionYear
      ? await prisma.academicGroup.findMany({
          where: {
            deletedAt: null,
            isActive: true,
            academicYearId: targetInscriptionYear.id,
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
          },
        })
      : [];

    // Deduplicar combinaciones (Año, Sede, Jornada, Grado) sin exponer cupos ni datos personales (Ley 1581)
    const comboMap = new Map<
      string,
      { academicYearId: string; campusId: string; shiftId: string; gradeLevelId: string }
    >();
    for (const g of activeGroups) {
      const key = `${g.academicYearId}|${g.campusId}|${g.shiftId}|${g.gradeLevelId}`;
      if (!comboMap.has(key)) {
        comboMap.set(key, {
          academicYearId: g.academicYearId,
          campusId: g.campusId,
          shiftId: g.shiftId,
          gradeLevelId: g.gradeLevelId,
        });
      }
    }

    return {
      available: true,
      admissionsEnabled: enabledSet.has('admissions'),
      academicYears,
      campuses,
      shifts: [...shifts].sort(compareSimatShifts),
      grades: [...grades].sort(compareSimatGrades),
      offerCombinations: Array.from(comboMap.values()),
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
}
