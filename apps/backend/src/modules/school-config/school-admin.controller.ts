import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { z } from 'zod';
import {
  DEFAULT_GLOBAL_REPORTS,
  ErrorCode,
  LEGACY_CERTIFICATE_DOCUMENT_KINDS,
  SYSTEM_CERTIFICATE_CODES,
  getReportCategoryLabel,
} from '@cincod/shared-types';
import {
  accessConfigUpdateSchema,
  approveRegistrationOptionsSchema,
  campusCreateSchema,
  campusUpdateSchema,
  googleSmtpOauthStartSchema,
  institutionalSettingsUpdateSchema,
  normalizedEmailSchema,
  resolveInstitutionalSettings,
  schoolConfigUpdateSchema,
  smtpConfigUpsertSchema,
  smtpTestConnectionSchema,
  strongPasswordSchema,
  tenantReportConfigUpdateSchema,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MailService } from '../../core/mail/mail.service';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SchoolConfigSummaryService } from './school-config-summary.service';
import { SchoolDashboardService } from './school-dashboard.service';

const createUserSchema = z.object({
  email: normalizedEmailSchema,
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional(),
  password: strongPasswordSchema.optional(),
  roleCodes: z.array(z.string().min(2).max(64)).min(1),
});

const updateUserSchema = z.object({
  firstName: z.string().trim().min(2).max(100).optional(),
  lastName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  status: z.enum(['ACTIVE', 'PENDING_APPROVAL', 'SUSPENDED', 'INACTIVE']).optional(),
  roleCodes: z.array(z.string().min(2).max(64)).min(1).optional(),
});

const toggleModuleSchema = z.object({
  isEnabled: z.boolean(),
});

const rejectSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional(),
});

@ApiTags('Administración del Colegio (SCHOOL_ADMIN)')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class SchoolAdminController {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly masterPrisma: MasterPrismaService,
    private readonly passwordService: PasswordService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly mailService: MailService,
    private readonly notificationsService: NotificationsService,
    private readonly schoolDashboardService: SchoolDashboardService,
    private readonly schoolConfigSummaryService: SchoolConfigSummaryService,
    private readonly enrollmentsService: EnrollmentsService,
  ) {}

  @Get('configuration-summary')
  @RequirePermissions('school_config:read')
  @ApiOperation({
    summary:
      'Resumen consolidado de toda la configuración institucional ordenado de lo más crítico a lo complementario',
  })
  getConfigurationSummary() {
    return this.schoolConfigSummaryService.getConfigurationSummary();
  }

  @Get('dashboard')
  @RequirePermissions('academic:read')
  @ApiOperation({
    summary: 'Panel ejecutivo consolidado del colegio (matrícula, retiros SIMPADE, sedes, docentes, salud SIMAT)',
  })
  getExecutiveDashboard(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.schoolDashboardService.getExecutiveDashboard(
      { academicYearId, campusId },
      actor,
    );
  }

  private async enrichSchoolConfig<
    T extends {
      logoFileId: string | null;
      bannerFileId: string | null;
      loginBackgroundFileId?: string | null;
      rectorSignatureId: string | null;
      secretarySignatureId: string | null;
      rectorName: string | null;
      secretaryName: string | null;
      rectorUser?: { id: string; email: string; firstName: string; lastName: string; phone: string | null; status: string } | null;
      secretaryUser?: { id: string; email: string; firstName: string; lastName: string; phone: string | null; status: string } | null;
      normativePresetCode?: string | null;
      normativeRulesJson?: unknown;
    },
  >(cfg: T | null) {
    if (!cfg) return null;
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tplSel = await prisma.tenantTemplateSelection.findFirst({
      where: { isActive: true },
      orderBy: { updatedAt: 'desc' },
      select: { secondaryLogoFileId: true },
    });
    const secondaryLogoFileId = tplSel?.secondaryLogoFileId ?? null;
    return {
      ...cfg,
      institutionalSettings: resolveInstitutionalSettings(
        cfg.normativeRulesJson,
        cfg.normativePresetCode,
      ),
      rectorName: cfg.rectorUser
        ? `${cfg.rectorUser.firstName} ${cfg.rectorUser.lastName}`.trim()
        : cfg.rectorName,
      secretaryName: cfg.secretaryUser
        ? `${cfg.secretaryUser.firstName} ${cfg.secretaryUser.lastName}`.trim()
        : cfg.secretaryName,
      logoUrl: cfg.logoFileId ? `/api/public/assets/${cfg.logoFileId}` : null,
      secondaryLogoFileId,
      secondaryLogoUrl: secondaryLogoFileId
        ? `/api/public/assets/${secondaryLogoFileId}`
        : null,
      bannerUrl: cfg.bannerFileId ? `/api/public/assets/${cfg.bannerFileId}` : null,
      loginBackgroundUrl: cfg.loginBackgroundFileId
        ? `/api/public/assets/${cfg.loginBackgroundFileId}`
        : null,
      rectorSignatureUrl: cfg.rectorSignatureId ? `/api/public/assets/${cfg.rectorSignatureId}` : null,
      secretarySignatureUrl: cfg.secretarySignatureId
        ? `/api/public/assets/${cfg.secretarySignatureId}`
        : null,
    };
  }

  @Get('school-config')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Obtiene configuración institucional, directivos vinculados y White-Label CSS' })
  async getSchoolConfig() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      include: {
        rectorUser: {
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
        },
        secretaryUser: {
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
        },
      },
    });
    return this.enrichSchoolConfig(cfg);
  }

  @Patch('school-config')
  @RequirePermissions('school_config:update')
  @ApiOperation({ summary: 'Actualiza datos institucionales, directivos vinculados, White-Label CSS y pie de página' })
  async updateSchoolConfig(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const extraFileIds = z
      .object({
        logoFileId: z.string().uuid().nullable().optional(),
        secondaryLogoFileId: z.string().uuid().nullable().optional(),
        bannerFileId: z.string().uuid().nullable().optional(),
        loginBackgroundFileId: z.string().uuid().nullable().optional(),
        rectorSignatureId: z.string().uuid().nullable().optional(),
        secretarySignatureId: z.string().uuid().nullable().optional(),
        socialLinksJson: z.record(z.unknown()).nullable().optional(),
        customCssTokensJson: z.record(z.unknown()).nullable().optional(),
      })
      .merge(schoolConfigUpdateSchema);

    const dto = parseWithZod(extraFileIds, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.schoolConfig.findFirst();
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Configuración del colegio no inicializada.', HttpStatus.NOT_FOUND);
    }

    // Validar y sincronizar directivos vinculados desde usuarios registrados (seg_usuarios)
    const NON_STAFF_ROLES = new Set(['STUDENT', 'GUARDIAN', 'ASPIRANT']);
    let syncedRectorName: string | null | undefined = dto.rectorName;
    let syncedRectorSignatureId: string | null | undefined = dto.rectorSignatureId;
    if (dto.rectorUserId !== undefined) {
      if (dto.rectorUserId === null) {
        syncedRectorName = dto.rectorName ?? null;
        if (dto.rectorSignatureId === undefined) syncedRectorSignatureId = null;
      } else {
        const rectorUser = await prisma.user.findUnique({
          where: { id: dto.rectorUserId },
          include: { userRoles: { include: { role: { select: { code: true } } } } },
        });
        if (!rectorUser || rectorUser.deletedAt) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'El usuario seleccionado como Rector(a) no existe en la institución.',
            HttpStatus.BAD_REQUEST,
          );
        }
        const roleCodes = rectorUser.userRoles.map((ur) => ur.role.code);
        if (roleCodes.length > 0 && roleCodes.every((c) => NON_STAFF_ROLES.has(c))) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'El usuario seleccionado como Rector(a) debe pertenecer al personal institucional (no estudiante, acudiente ni aspirante).',
            HttpStatus.BAD_REQUEST,
          );
        }
        syncedRectorName = `${rectorUser.firstName} ${rectorUser.lastName}`.trim();
        if (dto.rectorSignatureId === undefined && rectorUser.id !== current.rectorUserId) {
          syncedRectorSignatureId = rectorUser.signatureFileId ?? null;
        }
      }
    }

    let syncedSecretaryName: string | null | undefined = dto.secretaryName;
    let syncedSecretarySignatureId: string | null | undefined = dto.secretarySignatureId;
    if (dto.secretaryUserId !== undefined) {
      if (dto.secretaryUserId === null) {
        syncedSecretaryName = dto.secretaryName ?? null;
        if (dto.secretarySignatureId === undefined) syncedSecretarySignatureId = null;
      } else {
        const secUser = await prisma.user.findUnique({
          where: { id: dto.secretaryUserId },
          include: { userRoles: { include: { role: { select: { code: true } } } } },
        });
        if (!secUser || secUser.deletedAt) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'El usuario seleccionado como Secretario(a) Académico(a) no existe en la institución.',
            HttpStatus.BAD_REQUEST,
          );
        }
        const roleCodes = secUser.userRoles.map((ur) => ur.role.code);
        if (roleCodes.length > 0 && roleCodes.every((c) => NON_STAFF_ROLES.has(c))) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'El usuario seleccionado como Secretario(a) Académico(a) debe pertenecer al personal institucional (no estudiante, acudiente ni aspirante).',
            HttpStatus.BAD_REQUEST,
          );
        }
        syncedSecretaryName = `${secUser.firstName} ${secUser.lastName}`.trim();
        if (dto.secretarySignatureId === undefined && secUser.id !== current.secretaryUserId) {
          syncedSecretarySignatureId = secUser.signatureFileId ?? null;
        }
      }
    }

    const {
      normativeRulesJson,
      socialLinksJson,
      customCssTokensJson,
      secondaryLogoFileId,
      ...scalarFields
    } = dto;
    const updated = await prisma.schoolConfig.update({
      where: { id: current.id },
      data: {
        ...scalarFields,
        ...(syncedRectorName !== undefined ? { rectorName: syncedRectorName } : {}),
        ...(syncedRectorSignatureId !== undefined ? { rectorSignatureId: syncedRectorSignatureId } : {}),
        ...(syncedSecretaryName !== undefined ? { secretaryName: syncedSecretaryName } : {}),
        ...(syncedSecretarySignatureId !== undefined
          ? { secretarySignatureId: syncedSecretarySignatureId }
          : {}),
        ...(normativeRulesJson !== undefined
          ? { normativeRulesJson: normativeRulesJson as TenantPrisma.InputJsonValue }
          : {}),
        ...(socialLinksJson !== undefined
          ? {
              socialLinksJson:
                socialLinksJson === null
                  ? undefined
                  : (socialLinksJson as TenantPrisma.InputJsonValue),
            }
          : {}),
        ...(customCssTokensJson !== undefined
          ? {
              customCssTokensJson:
                customCssTokensJson === null
                  ? undefined
                  : (customCssTokensJson as TenantPrisma.InputJsonValue),
            }
          : {}),
      },
      include: {
        rectorUser: {
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
        },
        secretaryUser: {
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
        },
      },
    });

    // Sincronización bidireccional: reflejar firma de Rectoría/Secretaría hacia seg_usuarios
    if (dto.rectorSignatureId !== undefined && updated.rectorUserId) {
      await prisma.user.update({
        where: { id: updated.rectorUserId },
        data: {
          signatureFileId: dto.rectorSignatureId,
          signatureUpdatedAt: new Date(),
        },
      });
    }
    if (dto.secretarySignatureId !== undefined && updated.secretaryUserId) {
      await prisma.user.update({
        where: { id: updated.secretaryUserId },
        data: {
          signatureFileId: dto.secretarySignatureId,
          signatureUpdatedAt: new Date(),
        },
      });
    }

    // Sincronizar Segundo Escudo con cfg_plantillas.secondary_logo_file_id (reflejado en Plantillas PDF)
    if (secondaryLogoFileId !== undefined) {
      const existingSel = await prisma.tenantTemplateSelection.findFirst({
        where: { isActive: true },
        orderBy: { updatedAt: 'desc' },
      });
      if (existingSel) {
        const curHeader =
          existingSel.headerConfigJson && typeof existingSel.headerConfigJson === 'object'
            ? (existingSel.headerConfigJson as Record<string, unknown>)
            : {};
        const curOverrides =
          existingSel.overridesJson && typeof existingSel.overridesJson === 'object'
            ? (existingSel.overridesJson as Record<string, unknown>)
            : {};
        const hasSecond = Boolean(secondaryLogoFileId);
        await prisma.tenantTemplateSelection.update({
          where: { id: existingSel.id },
          data: {
            secondaryLogoFileId,
            headerConfigJson: {
              ...curHeader,
              showSecondaryLogo: hasSecond,
            },
            overridesJson: {
              ...curOverrides,
              showSecondaryLogo: hasSecond,
            },
          },
        });
      } else if (secondaryLogoFileId) {
        const defaultPkg = await this.masterPrisma.templatePackage.findFirst({
          where: { isActive: true, deletedAt: null },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        });
        if (defaultPkg) {
          await prisma.tenantTemplateSelection.create({
            data: {
              masterPackageId: defaultPkg.id,
              masterPackageCode: defaultPkg.code,
              reportCardTemplateKey: `${defaultPkg.code}_report_card`,
              certificateTemplateKey: `${defaultPkg.code}_certificate`,
              rosterTemplateKey: `${defaultPkg.code}_roster`,
              defaultHeaderPreset: 'CLASSIC_CENTERED',
              defaultFooterPreset: 'OFFICIAL_QR',
              secondaryLogoFileId,
              headerConfigJson: { showLogo: true, showSecondaryLogo: true },
              overridesJson: { showLogo: true, showSecondaryLogo: true },
              isActive: true,
            },
          });
        }
      }
    }

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'SCHOOL_CONFIG_UPDATED',
      entityType: 'SCHOOL_CONFIG',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: current,
      after: updated,
    });

    return this.enrichSchoolConfig(updated);
  }

  @Get('institutional-settings')
  @RequirePermissions('school_config:read')
  @ApiOperation({
    summary:
      'Obtiene las variables operativas globales administradas por la institución (cupos, acudientes, asistencia, SIMPADE, periodos, convivencia y códigos)',
  })
  async getInstitutionalSettings() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const [cfg, activeScale] = await Promise.all([
      prisma.schoolConfig.findFirst({
        select: { normativePresetCode: true, normativeRulesJson: true },
      }),
      prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: {
          periodsCount: true,
          maxAbsencePercent: true,
          allowTeacherComponentOverride: true,
          annualExamMode: true,
          annualExamWeightPct: true,
          enableBehaviorGrading: true,
          enablePeriodRecovery: true,
          periodRecoveryRule: true,
          showRecoveryBadgeOnReport: true,
          enableYearEndRecovery: true,
        },
      }),
    ]);

    const resolved = resolveInstitutionalSettings(cfg?.normativeRulesJson, cfg?.normativePresetCode);
    const allowAttendance = tenant.allowAttendance ?? true;
    const allowBehaviorModule = tenant.allowBehaviorModule ?? true;

    return {
      ...resolved,
      academicPeriodsPerYear: activeScale?.periodsCount ?? resolved.academicPeriodsPerYear,
      maxAbsencePercent:
        activeScale !== null ? Number(activeScale.maxAbsencePercent) : resolved.maxAbsencePercent,
      enablePeriodRecovery: activeScale?.enablePeriodRecovery ?? resolved.enablePeriodRecovery,
      periodRecoveryRule: activeScale?.periodRecoveryRule ?? resolved.periodRecoveryRule,
      showRecoveryBadgeOnReport:
        activeScale?.showRecoveryBadgeOnReport ?? resolved.showRecoveryBadgeOnReport,
      enableYearEndRecovery: activeScale?.enableYearEndRecovery ?? resolved.enableYearEndRecovery,
      allowTeacherComponentOverride:
        activeScale?.allowTeacherComponentOverride ?? resolved.allowTeacherComponentOverride,
      annualExamMode: activeScale?.annualExamMode ?? resolved.annualExamMode,
      annualExamWeightPct:
        activeScale !== null ? Number(activeScale.annualExamWeightPct) : resolved.annualExamWeightPct,
      enableBehaviorGrading: allowBehaviorModule
        ? (activeScale?.enableBehaviorGrading ?? resolved.enableBehaviorGrading)
        : false,
      capabilities: {
        gradingProfile: tenant.gradingProfile ?? 'PERFORMANCE_ONLY',
        allowAttendance,
        allowBehaviorModule,
        allowLessonPlans: tenant.allowLessonPlans ?? false,
        allowOnlineAssessments: tenant.allowOnlineAssessments ?? true,
      },
    };
  }

  @Patch('institutional-settings')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary: 'Actualiza las variables operativas globales administradas por la institución y sincroniza reglas SIEE',
  })
  async updateInstitutionalSettings(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(institutionalSettingsUpdateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const allowAttendance = tenant.allowAttendance ?? true;
    const allowBehaviorModule = tenant.allowBehaviorModule ?? true;

    const current = await prisma.schoolConfig.findFirst({
      select: { id: true, normativePresetCode: true, normativeRulesJson: true },
    });
    if (!current) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Configuración del colegio no inicializada.',
        HttpStatus.NOT_FOUND,
      );
    }

    // Validar que academicPeriodsPerYear no sea inferior a los periodos ya creados en años activos
    if (dto.academicPeriodsPerYear !== undefined) {
      const activeYears = await prisma.academicYear.findMany({
        where: { deletedAt: null, status: { in: ['VIGENTE', 'INSCRIPCION'] }, isClosed: false },
        select: {
          id: true,
          name: true,
          yearCode: true,
          _count: { select: { periods: true } },
        },
      });
      const exceeding = activeYears.find((y) => y._count.periods > dto.academicPeriodsPerYear!);
      if (exceeding) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `No puedes reducir la cantidad de periodos a ${dto.academicPeriodsPerYear} porque "${exceeding.name}" ya tiene ${exceeding._count.periods} periodo(s) creados. Elimina primero los periodos sobrantes.`,
          HttpStatus.BAD_REQUEST,
          [
            {
              field: 'academicPeriodsPerYear',
              message: `El año ${exceeding.yearCode} ya tiene ${exceeding._count.periods} periodos creados.`,
            },
          ],
        );
      }
    }

    const prevResolved = resolveInstitutionalSettings(
      current.normativeRulesJson,
      current.normativePresetCode,
    );
    const existingObj =
      current.normativeRulesJson &&
      typeof current.normativeRulesJson === 'object' &&
      !Array.isArray(current.normativeRulesJson)
        ? (current.normativeRulesJson as Record<string, unknown>)
        : {};
    const mergedRaw = {
      ...existingObj,
      ...prevResolved,
      ...dto,
      enableBehaviorGrading: allowBehaviorModule
        ? (dto.enableBehaviorGrading ?? prevResolved.enableBehaviorGrading)
        : false,
    };
    const nextResolved = resolveInstitutionalSettings(mergedRaw, current.normativePresetCode);

    await prisma.$transaction(async (tx) => {
      await tx.schoolConfig.update({
        where: { id: current.id },
        data: {
          normativeRulesJson: {
            ...existingObj,
            ...nextResolved,
          } as TenantPrisma.InputJsonValue,
        },
      });

      // Sincronizar hacia la escala SIEE activa (eva_escalas_5d) como fuente operativa de evaluación
      const activeScale = await tx.gradingScaleConfig.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (activeScale) {
        await tx.gradingScaleConfig.update({
          where: { id: activeScale.id },
          data: {
            periodsCount: nextResolved.academicPeriodsPerYear,
            maxAbsencePercent: nextResolved.maxAbsencePercent,
            enablePeriodRecovery: nextResolved.enablePeriodRecovery,
            periodRecoveryRule: nextResolved.periodRecoveryRule,
            showRecoveryBadgeOnReport: nextResolved.showRecoveryBadgeOnReport,
            enableYearEndRecovery: nextResolved.enableYearEndRecovery,
            allowTeacherComponentOverride: nextResolved.allowTeacherComponentOverride,
            annualExamMode: nextResolved.annualExamMode,
            annualExamWeightPct:
              nextResolved.annualExamMode === 'WEIGHTED_ANNUAL'
                ? nextResolved.annualExamWeightPct
                : 0,
            enableBehaviorGrading: allowBehaviorModule ? nextResolved.enableBehaviorGrading : false,
            maxFailedAreasToPromote: nextResolved.promotionFailAreasThreshold,
          },
        });
      }
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'INSTITUTIONAL_SETTINGS_UPDATED',
      entityType: 'SCHOOL_CONFIG',
      entityId: current.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: prevResolved,
      after: nextResolved,
    });

    return {
      ...nextResolved,
      capabilities: {
        gradingProfile: tenant.gradingProfile ?? 'PERFORMANCE_ONLY',
        allowAttendance,
        allowBehaviorModule,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // GESTIÓN DE SEDES EDUCATIVAS (aca_sedes) — CON SEDE PRINCIPAL ÚNICA (is_main)
  // ---------------------------------------------------------------------------

  @Get('campuses')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Lista sedes educativas del colegio (Sede Principal primero; soporta ?onlyActive=true)' })
  async listCampuses(@Query('onlyActive') onlyActive?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.campus.findMany({
      where: {
        deletedAt: null,
        ...(onlyActive === 'true' ? { isActive: true } : {}),
      },
      orderBy: [{ isMain: 'desc' }, { isActive: 'desc' }, { name: 'asc' }],
      include: {
        coordinatorUser: {
          select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
        },
      },
    });
  }

  @Post('campuses')
  @RequirePermissions('school_config:update')
  @ApiOperation({ summary: 'Crea una nueva sede educativa y gestiona atómicamente la Sede Principal' })
  async createCampus(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(campusCreateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const duplicate = await prisma.campus.findFirst({
      where: { code: dto.code, deletedAt: null },
    });
    if (duplicate) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una sede con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
      );
    }

    if (dto.coordinatorUserId) {
      const coord = await prisma.user.findUnique({ where: { id: dto.coordinatorUserId } });
      if (!coord || coord.deletedAt) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El coordinador seleccionado no existe en el directorio de usuarios.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.campus.count({ where: { deletedAt: null } });
      const shouldBeMain = existingCount === 0 ? true : Boolean(dto.isMain);

      if (shouldBeMain) {
        await tx.campus.updateMany({
          where: { isMain: true, deletedAt: null },
          data: { isMain: false },
        });
      }

      const campus = await tx.campus.create({
        data: {
          code: dto.code,
          name: dto.name,
          daneCampusCode: dto.daneCampusCode || null,
          icfesCode: dto.icfesCode || null,
          institutionCharacter: dto.institutionCharacter || null,
          simatConsecutive: dto.simatConsecutive || null,
          address: dto.address || null,
          cityName: dto.cityName || null,
          departmentName: dto.departmentName || null,
          divipolaMunicipality: dto.divipolaMunicipality || null,
          zoneType: dto.zoneType || null,
          phone: dto.phone || null,
          email: dto.email || null,
          scheduleInfo: dto.scheduleInfo || null,
          coordinatorUserId: dto.coordinatorUserId || null,
          isMain: shouldBeMain,
          isActive: shouldBeMain ? true : (dto.isActive ?? true),
        },
        include: {
          coordinatorUser: {
            select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
          },
        },
      });

      if (shouldBeMain) {
        const cfg = await tx.schoolConfig.findFirst();
        if (cfg) {
          await tx.schoolConfig.update({
            where: { id: cfg.id },
            data: {
              address: campus.address ?? cfg.address,
              cityName: campus.cityName ?? cfg.cityName,
              departmentName: campus.departmentName ?? cfg.departmentName,
              phone: campus.phone ?? cfg.phone,
              publicEmail: campus.email ?? cfg.publicEmail,
            },
          });
        }
      }

      return campus;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CAMPUS_CREATED',
      entityType: 'CAMPUS',
      entityId: created.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: created,
    });

    return created;
  }

  @Patch('campuses/:id')
  @RequirePermissions('school_config:update')
  @ApiOperation({ summary: 'Actualiza los datos de una sede educativa' })
  async updateCampus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(campusUpdateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const current = await prisma.campus.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Sede educativa no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.campus.findFirst({
        where: { code: dto.code, deletedAt: null, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra sede con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    if (current.isMain && dto.isMain === false) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe existir una Sede Principal. Para cambiarla, marca otra sede como principal.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (current.isMain && dto.isActive === false) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No puedes desactivar la Sede Principal. Designa primero otra sede como principal.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.coordinatorUserId) {
      const coord = await prisma.user.findUnique({ where: { id: dto.coordinatorUserId } });
      if (!coord || coord.deletedAt) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El coordinador seleccionado no existe en el directorio de usuarios.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const becomingMain = dto.isMain === true;
      if (becomingMain) {
        await tx.campus.updateMany({
          where: { isMain: true, deletedAt: null, id: { not: id } },
          data: { isMain: false },
        });
      }

      const campus = await tx.campus.update({
        where: { id },
        data: {
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.daneCampusCode !== undefined ? { daneCampusCode: dto.daneCampusCode || null } : {}),
          ...(dto.icfesCode !== undefined ? { icfesCode: dto.icfesCode || null } : {}),
          ...(dto.institutionCharacter !== undefined
            ? { institutionCharacter: dto.institutionCharacter || null }
            : {}),
          ...(dto.simatConsecutive !== undefined ? { simatConsecutive: dto.simatConsecutive || null } : {}),
          ...(dto.address !== undefined ? { address: dto.address || null } : {}),
          ...(dto.cityName !== undefined ? { cityName: dto.cityName || null } : {}),
          ...(dto.departmentName !== undefined ? { departmentName: dto.departmentName || null } : {}),
          ...(dto.divipolaMunicipality !== undefined
            ? { divipolaMunicipality: dto.divipolaMunicipality || null }
            : {}),
          ...(dto.zoneType !== undefined ? { zoneType: dto.zoneType || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone || null } : {}),
          ...(dto.email !== undefined ? { email: dto.email || null } : {}),
          ...(dto.scheduleInfo !== undefined ? { scheduleInfo: dto.scheduleInfo || null } : {}),
          ...(dto.coordinatorUserId !== undefined
            ? { coordinatorUserId: dto.coordinatorUserId || null }
            : {}),
          ...(becomingMain ? { isMain: true, isActive: true } : {}),
          ...(dto.isActive !== undefined && !becomingMain ? { isActive: dto.isActive } : {}),
        },
        include: {
          coordinatorUser: {
            select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
          },
        },
      });

      if (campus.isMain) {
        const cfg = await tx.schoolConfig.findFirst();
        if (cfg) {
          await tx.schoolConfig.update({
            where: { id: cfg.id },
            data: {
              address: campus.address ?? cfg.address,
              cityName: campus.cityName ?? cfg.cityName,
              departmentName: campus.departmentName ?? cfg.departmentName,
              phone: campus.phone ?? cfg.phone,
              publicEmail: campus.email ?? cfg.publicEmail,
            },
          });
        }
      }

      return campus;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CAMPUS_UPDATED',
      entityType: 'CAMPUS',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: current,
      after: updated,
    });

    return updated;
  }

  @Post('campuses/:id/set-main')
  @RequirePermissions('school_config:update')
  @ApiOperation({ summary: 'Designa atómicamente una sede como Sede Principal del colegio' })
  async setMainCampus(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.campus.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Sede educativa no encontrada.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.campus.updateMany({
        where: { isMain: true, deletedAt: null },
        data: { isMain: false },
      });
      const main = await tx.campus.update({
        where: { id },
        data: { isMain: true, isActive: true },
        include: {
          coordinatorUser: {
            select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true },
          },
        },
      });

      const cfg = await tx.schoolConfig.findFirst();
      if (cfg) {
        await tx.schoolConfig.update({
          where: { id: cfg.id },
          data: {
            address: main.address ?? cfg.address,
            cityName: main.cityName ?? cfg.cityName,
            departmentName: main.departmentName ?? cfg.departmentName,
            phone: main.phone ?? cfg.phone,
            publicEmail: main.email ?? cfg.publicEmail,
          },
        });
      }

      return main;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CAMPUS_SET_MAIN',
      entityType: 'CAMPUS',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { id: updated.id, code: updated.code, name: updated.name },
    });

    return updated;
  }

  @Delete('campuses/:id')
  @RequirePermissions('school_config:update')
  @ApiOperation({ summary: 'Archiva (borrado lógico) una sede no principal' })
  async deleteCampus(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.campus.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Sede educativa no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (target.isMain) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No puedes eliminar la Sede Principal. Designa primero otra sede como principal.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const activeGroups = await prisma.academicGroup.count({
      where: { campusId: id, deletedAt: null },
    });
    if (activeGroups > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La sede tiene ${activeGroups} grupo(s) académico(s) asociados. Desactívala o reasigna los grupos antes de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.campus.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false, isMain: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CAMPUS_DELETED',
      entityType: 'CAMPUS',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: target,
    });

    return { id, deleted: true };
  }

  @Get('access-config')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Obtiene política de acceso y registro público (cfg_acceso)' })
  async getAccessConfig() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.accessConfig.findFirst();
  }

  @Patch('access-config')
  @RequirePermissions('access_policy:update')
  @ApiOperation({ summary: 'Configura registro público (abierto/cerrado, roles permitidos, modo aprobación)' })
  async updateAccessConfig(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(accessConfigUpdateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.accessConfig.findFirst();
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Política de acceso no inicializada.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.accessConfig.update({
      where: { id: current.id },
      data: {
        allowPublicRegistration: dto.allowPublicRegistration,
        allowedSelfRegisterRoles: dto.allowedSelfRegisterRoles,
        approvalMode: dto.approvalMode,
        allowPasswordLogin: dto.allowPasswordLogin,
        allowEmailOtpLogin: dto.allowEmailOtpLogin,
        otpExpiryMinutes: dto.otpExpiryMinutes,
        otpMaxAttempts: dto.otpMaxAttempts,
        requireHabeasDataConsent: dto.requireHabeasDataConsent,
        habeasDataPolicyText: dto.habeasDataPolicyText ?? current.habeasDataPolicyText,
      },
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'ACCESS_CONFIG_UPDATED',
      entityType: 'ACCESS_CONFIG',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: current,
      after: updated,
    });

    return updated;
  }

  @Get('modules')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Lista feature flags del colegio (cfg_modulos) junto con habilitación del plan' })
  async listModules() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const [tenantModules, entitlements] = await Promise.all([
      prisma.tenantModule.findMany({ orderBy: { moduleCode: 'asc' } }),
      this.masterPrisma.tenantModuleEntitlement.findMany({
        where: { tenantId: tenant.id },
        include: {
          module: {
            select: { code: true, category: true, isCore: true, minPlan: true, sortOrder: true },
          },
        },
      }),
    ]);

    const entMap = new Map(entitlements.map((e) => [e.module.code, e]));
    return tenantModules
      .map((tm) => {
        const ent = entMap.get(tm.moduleCode);
        return {
          ...tm,
          allowedByPlan: ent ? ent.isAllowed : true,
          planReason: ent?.reason ?? null,
          minPlan: ent?.module.minPlan ?? 'STARTER',
          isCore: ent?.module.isCore ?? false,
          category: ent?.module.category ?? 'GENERAL',
          sortOrder: ent?.module.sortOrder ?? 99,
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  // ---------------------------------------------------------------------------
  // INFORMES DISPONIBLES POR MÓDULOS APROBADOS + CONFIGURACIÓN LOCAL (cfg_informes)
  // ---------------------------------------------------------------------------

  private async ensureMasterReportsSeeded() {
    // Asegurar nuevos certificados del catálogo global y desactivar los 3 legados si aún están activos
    await this.masterPrisma.globalReport.updateMany({
      where: { code: { in: [...LEGACY_CERTIFICATE_DOCUMENT_KINDS] }, isActive: true },
      data: { isActive: false },
    });

    const existing = await this.masterPrisma.globalReport.findMany({
      select: { code: true },
    });
    const existingSet = new Set(existing.map((e) => e.code));
    const missing = DEFAULT_GLOBAL_REPORTS.filter((r) => !existingSet.has(r.code));
    if (missing.length === 0) return;

    const mods = await this.masterPrisma.globalModule.findMany({ select: { code: true } });
    const modSet = new Set(mods.map((m) => m.code));
    for (const rep of missing) {
      await this.masterPrisma.globalReport.upsert({
        where: { code: rep.code },
        update: {},
        create: {
          code: rep.code,
          name: rep.name,
          category: rep.category,
          moduleCode: rep.moduleCode && modSet.has(rep.moduleCode) ? rep.moduleCode : null,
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

  @Get('reports')
  @RequirePermissions('school_config:read')
  @ApiOperation({
    summary:
      'Lista los informes autorizados para el colegio según sus módulos aprobados por SuperAdmin junto con estado y descripción propia (cfg_informes) y certificados personalizados',
  })
  async listTenantReports() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    await this.ensureMasterReportsSeeded();

    const [globalReports, entitlements, tenantModules, localConfigs, certTemplates] = await Promise.all([
      this.masterPrisma.globalReport.findMany({
        where: { isActive: true },
        include: {
          module: { select: { code: true, name: true, category: true, isCore: true } },
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.masterPrisma.tenantModuleEntitlement.findMany({
        where: { tenantId: tenant.id },
        include: { module: { select: { code: true, name: true, isCore: true } } },
      }),
      prisma.tenantModule.findMany({ select: { moduleCode: true, name: true, isEnabled: true } }),
      prisma.tenantReportConfig.findMany(),
      prisma.certificateTemplate
        .findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] })
        .catch(() => []),
    ]);

    const entitlementByCode = new Map(entitlements.map((e) => [e.module.code, e]));
    const tenantModByCode = new Map(tenantModules.map((m) => [m.moduleCode, m]));
    const localByCode = new Map(localConfigs.map((c) => [c.reportCode, c]));
    const certByCode = new Map(certTemplates.map((c) => [c.code, c]));
    const systemCertSet = new Set<string>(SYSTEM_CERTIFICATE_CODES);

    const mappedGlobal = globalReports
      .filter((rep) => {
        if (!rep.moduleCode) return true;
        const ent = entitlementByCode.get(rep.moduleCode);
        if (ent) return ent.isAllowed;
        return Boolean(rep.module?.isCore);
      })
      .map((rep) => {
        const local = localByCode.get(rep.code);
        const tm = rep.moduleCode ? tenantModByCode.get(rep.moduleCode) : null;
        const moduleEnabledInTenant = rep.moduleCode ? (tm ? tm.isEnabled : true) : true;
        const certTpl = systemCertSet.has(rep.code) ? certByCode.get(rep.code) : undefined;
        const certTemplateActive = certTpl ? certTpl.isActive : true;
        const isEnabled = (local ? local.isEnabled : rep.defaultVisible) && certTemplateActive;

        return {
          code: rep.code,
          name: certTpl?.name ? `${certTpl.name} (QR)` : rep.name,
          category: rep.category,
          categoryLabel: getReportCategoryLabel(rep.category),
          moduleCode: rep.moduleCode,
          moduleName: rep.module?.name ?? (rep.moduleCode ? tm?.name ?? rep.moduleCode : 'Núcleo Institucional'),
          moduleEnabledInTenant,
          systemDescription: rep.systemDescription,
          customDescription: local?.customDescription ?? certTpl?.description ?? null,
          documentKind: rep.documentKind,
          targetTab: rep.targetTab,
          certificateTemplateCode: certTpl ? certTpl.code : systemCertSet.has(rep.code) ? rep.code : null,
          isCustomCertificate: false,
          isImplemented: rep.isImplemented,
          isEnabled,
          effectivelyVisible: isEnabled && moduleEnabledInTenant,
          sortOrder: rep.sortOrder,
        };
      });

    // Agregar certificados personalizados creados por el colegio en cfg_certificados_plantillas
    const customCertReports = certTemplates
      .filter((tpl) => !tpl.isSystem)
      .map((tpl, idx) => {
        const local = localByCode.get(tpl.code);
        const isEnabled = (local ? local.isEnabled : true) && tpl.isActive;
        return {
          code: tpl.code,
          name: `${tpl.name} (QR)`,
          category: 'CERTIFICADOS',
          categoryLabel: getReportCategoryLabel('CERTIFICADOS'),
          moduleCode: null,
          moduleName: 'Certificado Personalizado',
          moduleEnabledInTenant: true,
          systemDescription:
            tpl.description?.trim() ||
            'Certificado o constancia personalizada configurada por la institución en el Editor de Certificados con consecutivo anual y QR verificable.',
          customDescription: local?.customDescription ?? null,
          documentKind: 'CERTIFICADO_PERSONALIZADO',
          targetTab: 'CERTIFICATES',
          certificateTemplateCode: tpl.code,
          isCustomCertificate: true,
          isImplemented: true,
          isEnabled,
          effectivelyVisible: isEnabled,
          sortOrder: 7.5 + idx * 0.01,
        };
      });

    return [...mappedGlobal, ...customCertReports].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'),
    );
  }

  @Patch('reports/:code')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary:
      'Activa/desactiva un informe autorizado para el colegio y actualiza su descripción institucional propia (cfg_informes)',
  })
  async updateTenantReportConfig(
    @Param('code') code: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(tenantReportConfigUpdateSchema, body);
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    await this.ensureMasterReportsSeeded();

    const report = await this.masterPrisma.globalReport.findUnique({
      where: { code },
      include: { module: { select: { code: true, name: true, isCore: true } } },
    });
    const customCertTpl =
      !report || !report.isActive
        ? await prisma.certificateTemplate.findUnique({ where: { code } })
        : null;

    if ((!report || !report.isActive) && !customCertTpl) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Informe no encontrado o inactivo en el catálogo global.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (report?.moduleCode) {
      const ent = await this.masterPrisma.tenantModuleEntitlement.findFirst({
        where: { tenantId: tenant.id, module: { code: report.moduleCode } },
      });
      const allowedBySuperAdmin = ent ? ent.isAllowed : Boolean(report.module?.isCore);
      if (!allowedBySuperAdmin) {
        throw new DomainException(
          ErrorCode.MODULE_DISABLED,
          `Este informe pertenece al módulo "${report.module?.name ?? report.moduleCode}", el cual no está habilitado en el plan de la institución.`,
          HttpStatus.FORBIDDEN,
        );
      }

      if (dto.isEnabled === true) {
        const tm = await prisma.tenantModule.findUnique({
          where: { moduleCode: report.moduleCode },
        });
        if (tm && !tm.isEnabled) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Primero debes activar el módulo "${tm.name}" en Seguridad → Módulos del Sistema para habilitar este informe.`,
            HttpStatus.BAD_REQUEST,
          );
        }
      }
    }

    const before = await prisma.tenantReportConfig.findUnique({
      where: { reportCode: code },
    });

    const defaultVisible = report ? report.defaultVisible : (customCertTpl?.isActive ?? true);
    const nextEnabled =
      dto.isEnabled !== undefined ? dto.isEnabled : (before?.isEnabled ?? defaultVisible);
    const nextCustomDescription =
      dto.customDescription !== undefined
        ? dto.customDescription?.trim() || null
        : (before?.customDescription ?? null);

    // Sincronizar también el estado activo en cfg_certificados_plantillas si aplica
    if (dto.isEnabled !== undefined) {
      await prisma.certificateTemplate.updateMany({
        where: { code },
        data: { isActive: dto.isEnabled },
      });
    }

    const saved = await prisma.tenantReportConfig.upsert({
      where: { reportCode: code },
      create: {
        reportCode: code,
        isEnabled: nextEnabled,
        customDescription: nextCustomDescription,
      },
      update: {
        isEnabled: nextEnabled,
        customDescription: nextCustomDescription,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TENANT_REPORT_CONFIG_UPDATED',
      entityType: 'TENANT_REPORT_CONFIG',
      entityId: saved.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before,
      after: saved,
    });

    const tm = report?.moduleCode
      ? await prisma.tenantModule.findUnique({ where: { moduleCode: report.moduleCode } })
      : null;
    const moduleEnabledInTenant = report?.moduleCode ? (tm ? tm.isEnabled : true) : true;

    if (!report && customCertTpl) {
      return {
        code: customCertTpl.code,
        name: `${customCertTpl.name} (QR)`,
        category: 'CERTIFICADOS',
        categoryLabel: getReportCategoryLabel('CERTIFICADOS'),
        moduleCode: null,
        moduleName: 'Certificado Personalizado',
        moduleEnabledInTenant: true,
        systemDescription:
          customCertTpl.description?.trim() ||
          'Certificado o constancia personalizada configurada por la institución.',
        customDescription: saved.customDescription,
        documentKind: 'CERTIFICADO_PERSONALIZADO',
        targetTab: 'CERTIFICATES',
        certificateTemplateCode: customCertTpl.code,
        isCustomCertificate: true,
        isImplemented: true,
        isEnabled: saved.isEnabled,
        effectivelyVisible: saved.isEnabled,
        sortOrder: 7.5,
      };
    }

    const r = report!;
    return {
      code: r.code,
      name: r.name,
      category: r.category,
      categoryLabel: getReportCategoryLabel(r.category),
      moduleCode: r.moduleCode,
      moduleName: r.module?.name ?? (r.moduleCode ? tm?.name ?? r.moduleCode : 'Núcleo Institucional'),
      moduleEnabledInTenant,
      systemDescription: r.systemDescription,
      customDescription: saved.customDescription,
      documentKind: r.documentKind,
      targetTab: r.targetTab,
      isImplemented: r.isImplemented,
      isEnabled: saved.isEnabled,
      effectivelyVisible: saved.isEnabled && moduleEnabledInTenant,
      sortOrder: r.sortOrder,
    };
  }

  @Patch('modules/:moduleCode')
  @RequirePermissions('modules:toggle')
  @ApiOperation({ summary: 'Activa o desactiva un módulo del colegio respetando el plan de plataforma' })
  async toggleModule(
    @Param('moduleCode') moduleCode: string,
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(toggleModuleSchema, body);
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    if (dto.isEnabled) {
      const globalMod = await this.masterPrisma.globalModule.findUnique({ where: { code: moduleCode } });
      if (globalMod) {
        const ent = await this.masterPrisma.tenantModuleEntitlement.findUnique({
          where: { tenantId_moduleId: { tenantId: tenant.id, moduleId: globalMod.id } },
        });
        if (ent && !ent.isAllowed) {
          throw new DomainException(
            ErrorCode.FORBIDDEN,
            `El módulo "${moduleCode}" no está habilitado en el plan de suscripción del colegio.`,
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const updated = await prisma.tenantModule.update({
      where: { moduleCode },
      data: { isEnabled: dto.isEnabled },
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'TENANT_MODULE_TOGGLED',
      entityType: 'TENANT_MODULE',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { moduleCode, isEnabled: dto.isEnabled },
    });

    return updated;
  }

  @Post('files/upload')
  @RequirePermissions('school_config:update')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Sube un archivo institucional aislado con validación MIME y magic bytes' })
  async uploadFile(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('category') categoryQuery: string | undefined,
    @Query('visibility') visibilityQuery: string | undefined,
    @CurrentUser() user: TenantAccessJwtPayload,
  ) {
    if (!file) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Debe adjuntar un archivo en el campo "file".', HttpStatus.BAD_REQUEST);
    }

    const allowedCategories = ['branding', 'landing', 'documents', 'avatars'] as const;
    const category = allowedCategories.includes(categoryQuery as (typeof allowedCategories)[number])
      ? (categoryQuery as (typeof allowedCategories)[number])
      : 'branding';

    const allowedVisibilities = ['PUBLIC', 'SCHOOL_INTERNAL', 'RESTRICTED_SENSITIVE'] as const;
    const visibility = allowedVisibilities.includes(
      visibilityQuery as (typeof allowedVisibilities)[number],
    )
      ? (visibilityQuery as (typeof allowedVisibilities)[number])
      : 'PUBLIC';

    const saved = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname,
      declaredMime: file.mimetype,
      category,
      visibility,
      uploadedById: user.sub,
    });

    return {
      ...saved,
      publicUrl: saved.visibility === 'PUBLIC' ? `/api/public/assets/${saved.id}` : null,
    };
  }

  @Get('roles')
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'Lista roles y permisos RBAC del colegio' })
  async listRoles() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.role.findMany({
      include: {
        rolePermissions: { include: { permission: { select: { code: true, moduleCode: true } } } },
      },
      orderBy: { code: 'asc' },
    });
  }

  @Get('users')
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'Lista usuarios del colegio con sus roles asignados' })
  async listUsers() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        userRoles: { include: { role: { select: { code: true, name: true } } } },
      },
    });

    return users.map((u) => ({
      id: u.id,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      phone: u.phone,
      status: u.status,
      hasPassword: Boolean(u.passwordHash),
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      roles: u.userRoles.map((ur) => ur.role),
    }));
  }

  @Post('users')
  @RequirePermissions('users:create')
  @ApiOperation({ summary: 'Crea un usuario interno del colegio por correo electrónico y asigna roles' })
  async createUser(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(createUserSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const exists = await prisma.user.findUnique({ where: { email: dto.email } });
    if (exists) {
      throw new DomainException(ErrorCode.CONFLICT, 'Ya existe un usuario con ese correo electrónico.', HttpStatus.CONFLICT);
    }

    const roles = await prisma.role.findMany({ where: { code: { in: dto.roleCodes } } });
    if (roles.length === 0) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Los roles especificados no existen.', HttpStatus.BAD_REQUEST);
    }

    // Regla preventiva: solo puede existir un usuario activo con rol RECTOR por institución
    if (dto.roleCodes.includes('RECTOR')) {
      const existingRector = await prisma.user.findFirst({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          userRoles: { some: { role: { code: 'RECTOR' } } },
        },
        select: { id: true, firstName: true, lastName: true, email: true },
      });
      if (existingRector) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe un(a) Rector(a) activo(a) en la institución (${existingRector.firstName} ${existingRector.lastName} — ${existingRector.email}). Retira primero el rol Rector(a) al usuario anterior antes de asignarlo a otra persona.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const passwordHash = dto.password ? this.passwordService.hashPassword(dto.password) : null;
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: dto.email,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone ?? null,
          passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      });
      for (const role of roles) {
        await tx.userRole.create({ data: { userId: user.id, roleId: role.id, campusId: null } });
      }
      return user;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ADMIN_USER_CREATED',
      entityType: 'USER',
      entityId: created.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { email: created.email, roles: dto.roleCodes },
    });

    return {
      id: created.id,
      email: created.email,
      firstName: created.firstName,
      lastName: created.lastName,
      status: created.status,
      roles: roles.map((r) => ({ code: r.code, name: r.name })),
    };
  }

  @Patch('users/:id')
  @RequirePermissions('users:update')
  @ApiOperation({ summary: 'Actualiza estado, datos o roles de un usuario del colegio' })
  async updateUser(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(updateUserSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    // Regla preventiva: solo puede existir un usuario activo con rol RECTOR por institución
    const nextStatus = dto.status ?? user.status;
    if (dto.roleCodes?.includes('RECTOR') && nextStatus === 'ACTIVE') {
      const existingRector = await prisma.user.findFirst({
        where: {
          id: { not: id },
          deletedAt: null,
          status: 'ACTIVE',
          userRoles: { some: { role: { code: 'RECTOR' } } },
        },
        select: { id: true, firstName: true, lastName: true, email: true },
      });
      if (existingRector) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe un(a) Rector(a) activo(a) en la institución (${existingRector.firstName} ${existingRector.lastName} — ${existingRector.email}). Retira primero el rol Rector(a) al usuario anterior antes de asignarlo a otra persona.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });

      if (dto.roleCodes) {
        const roles = await tx.role.findMany({ where: { code: { in: dto.roleCodes } } });
        await tx.userRole.deleteMany({ where: { userId: id } });
        for (const role of roles) {
          await tx.userRole.create({ data: { userId: id, roleId: role.id, campusId: null } });
        }
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ADMIN_USER_UPDATED',
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: dto,
    });

    return { id, updated: true };
  }

  @Get('registrations')
  @RequirePermissions('users:approve_registration')
  @ApiOperation({
    summary:
      'Lista solicitudes de registro público con vista previa de reconciliación (estudiante/acudiente existente y diff de contacto)',
  })
  async listRegistrations() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const rows = await prisma.publicRegistrationRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return this.enrollmentsService.buildPublicRegistrationReconciliation(rows);
  }

  @Post('registrations/:id/approve')
  @RequirePermissions('users:approve_registration')
  @ApiOperation({
    summary:
      'Aprueba una solicitud de registro público, reconcilia estudiante/acudiente sin duplicados y opcionalmente crea inscripción (INSCRITO)',
  })
  async approveRegistration(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const options = parseWithZod(approveRegistrationOptionsSchema, body ?? {});
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const request = await prisma.publicRegistrationRequest.findUnique({ where: { id } });
    if (!request || request.status !== 'PENDING' || !request.createdUserId) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Solicitud pendiente no encontrada.', HttpStatus.NOT_FOUND);
    }

    const role = await prisma.role.findUnique({ where: { code: request.requestedRoleCode } });
    if (!role) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Rol solicitado no existe.', HttpStatus.NOT_FOUND);
    }

    const reconciliation = await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: request.createdUserId! },
        data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
      });
      const existingRole = await tx.userRole.findFirst({
        where: { userId: request.createdUserId!, roleId: role.id, campusId: null },
        select: { id: true },
      });
      if (!existingRole) {
        await tx.userRole.create({
          data: { userId: request.createdUserId!, roleId: role.id, campusId: null },
        });
      }
      const rec = await this.enrollmentsService.reconcileRegistrationInTx(tx, request, options);
      await tx.publicRegistrationRequest.update({
        where: { id },
        data: { status: 'APPROVED', reviewedById: actor.sub, reviewedAt: new Date() },
      });
      return rec;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PUBLIC_REGISTRATION_APPROVED',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { options, reconciliation },
    });

    await this.notificationsService.notifyUser(request.createdUserId, {
      category: 'PUBLIC_REGISTRATION',
      severity: 'SUCCESS',
      title: 'Tu cuenta fue aprobada',
      message: reconciliation.enrollmentCode
        ? `El colegio activó tu acceso y registró tu inscripción (${reconciliation.enrollmentCode}).`
        : 'El colegio activó tu acceso a la plataforma CINCO D (5D).',
      targetUrl: '/familia',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: id,
    });

    return { id, status: 'APPROVED', reconciliation };
  }

  @Post('registrations/:id/reject')
  @RequirePermissions('users:approve_registration')
  @ApiOperation({ summary: 'Rechaza una solicitud de registro público' })
  async rejectRegistration(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(rejectSchema, body ?? {});
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const request = await prisma.publicRegistrationRequest.findUnique({ where: { id } });
    if (!request || request.status !== 'PENDING') {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Solicitud pendiente no encontrada.', HttpStatus.NOT_FOUND);
    }

    await prisma.$transaction(async (tx) => {
      if (request.createdUserId) {
        // Solo inactivar cuentas legacy que aún estén PENDING_APPROVAL y sin otras solicitudes activas;
        // nunca desactivar cuentas activas de acudientes/aspirantes que pueden consultar el motivo o inscribir otro hijo.
        const [owner, otherActiveReqs] = await Promise.all([
          tx.user.findUnique({
            where: { id: request.createdUserId },
            select: { status: true },
          }),
          tx.publicRegistrationRequest.count({
            where: {
              createdUserId: request.createdUserId,
              id: { not: id },
              status: { in: ['PENDING', 'APPROVED'] },
            },
          }),
        ]);
        if (owner?.status === 'PENDING_APPROVAL' && otherActiveReqs === 0) {
          await tx.user.update({
            where: { id: request.createdUserId },
            data: { status: 'INACTIVE' },
          });
        }
      }
      await tx.publicRegistrationRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectionReason: dto.reason ?? null,
          reviewedById: actor.sub,
          reviewedAt: new Date(),
        },
      });
    });

    if (request.createdUserId) {
      await this.notificationsService.notifyUser(request.createdUserId, {
        category: 'PUBLIC_REGISTRATION',
        severity: 'WARNING',
        title: 'Tu solicitud de inscripción fue revisada',
        message: dto.reason
          ? `Motivo registrado por Secretaría: ${dto.reason}`
          : 'Tu solicitud de inscripción fue rechazada. Ingresa a Mis Inscripciones para revisar o radicar una nueva.',
        targetUrl: '/inscripciones',
        entityType: 'PUBLIC_REGISTRATION_REQUEST',
        entityId: id,
      });
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PUBLIC_REGISTRATION_REJECTED',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { reason: dto.reason },
    });

    return { id, status: 'REJECTED' };
  }

  private extractRequestOrigin(req: AuthenticatedTenantRequest): string | undefined {
    const rawProto = req.headers['x-forwarded-proto'];
    const proto =
      typeof rawProto === 'string' && rawProto.trim()
        ? rawProto.split(',')[0].trim()
        : req.protocol || 'http';
    const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
    const host = typeof rawHost === 'string' && rawHost.trim() ? rawHost.split(',')[0].trim() : '';
    return host ? `${proto}://${host}` : undefined;
  }

  @Get('smtp')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary:
      'Consulta la configuración SMTP del colegio (cfg_smtp), estado de clave .env, Google OAuth 2.0 y respaldo global',
  })
  async getTenantSmtp(@Req() req: AuthenticatedTenantRequest) {
    return this.mailService.getTenantSmtpSummary(this.extractRequestOrigin(req));
  }

  @Patch('smtp')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary:
      'Guarda o desactiva el servidor SMTP propio del colegio cifrando credenciales con SMTP_ENCRYPTION_KEY (.env)',
  })
  async updateTenantSmtp(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(smtpConfigUpsertSchema, body);
    const result = await this.mailService.saveTenantSmtpConfig(
      dto,
      actor.sub,
      this.extractRequestOrigin(req),
    );
    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TENANT_SMTP_CONFIG_UPDATED',
      entityType: 'TENANT_SMTP_CONFIG',
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: result.auditBefore,
      after: result.auditAfter,
    });
    return result.summary;
  }

  @Post('smtp/oauth/google/start')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary:
      'Genera la URL firmada de autorización Google OAuth 2.0 (XOAUTH2) para conectar Gmail / Workspace del colegio',
  })
  async startTenantGoogleOAuth(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(googleSmtpOauthStartSchema, body ?? {});
    return this.mailService.startGoogleOAuthFlow({
      scope: 'TENANT',
      actorId: actor.sub,
      actorEmail: actor.email,
      dto,
      requestOrigin: this.extractRequestOrigin(req),
    });
  }

  @Delete('smtp/oauth/google')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary: 'Revoca y desconecta la cuenta Google OAuth 2.0 del SMTP propio del colegio',
  })
  async disconnectTenantGoogleOAuth(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const summary = await this.mailService.disconnectTenantGoogleOAuth(
      actor.sub,
      this.extractRequestOrigin(req),
    );
    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TENANT_SMTP_GOOGLE_OAUTH_DISCONNECTED',
      entityType: 'TENANT_SMTP_CONFIG',
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
    return summary;
  }

  @Post('smtp/test')
  @RequirePermissions('school_config:update')
  @ApiOperation({
    summary: 'Prueba conexión SMTP y envía un correo de verificación al destinatario indicado',
  })
  async testTenantSmtp(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(smtpTestConnectionSchema, body);
    const result = await this.mailService.testTenantSmtpConfig(dto);
    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TENANT_SMTP_CONFIG_TESTED',
      entityType: 'TENANT_SMTP_CONFIG',
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: {
        ok: result.ok,
        source: result.source,
        sentTo: result.sentTo,
        latencyMs: result.latencyMs,
      },
    });
    return result;
  }

  @Get('audit')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Consulta eventos recientes de auditoría inmutable (aud_eventos)' })
  async listAudit() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
