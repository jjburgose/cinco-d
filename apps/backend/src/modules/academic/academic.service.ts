import { HttpStatus, Injectable } from '@nestjs/common';
import {
  COORDINATOR_TYPE_LABELS,
  ErrorCode,
  GRADING_PROFILE_CATALOG,
  getAcademicYearStatusLabel,
  getPromotionRuleMeta,
  resolveAcademicYearStatus,
  type CoordinatorTypeCode,
  type GradingProfileCode,
} from '@cincod/shared-types';
import {
  compareGroupCatalogItems,
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  evaluatePublicAdmissionsWindow,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveInstitutionalSettings,
  resolvePublicAdmissionsConfig,
  type AcademicGroupBulkDeleteInput,
  type AcademicGroupBulkGenerateInput,
  type AcademicGroupBulkUpdateInput,
  type AcademicGroupCloneYearInput,
  type AcademicGroupCreateInput,
  type AcademicGroupUpdateInput,
  type AcademicYearCreateInput,
  type AcademicYearUpdateInput,
  type AreaCreateInput,
  type AreaUpdateInput,
  type CoordinatorAssignmentBatchSaveInput,
  type CoordinatorCloneYearInput,
  type CurriculumPlanCloneInput,
  type CurriculumPlanCreateInput,
  type CurriculumPlanUpdateInput,
  type GradeLevelCreateInput,
  type GradeLevelUpdateInput,
  type GroupCatalogCreateInput,
  type GroupCatalogUpdateInput,
  type ShiftCreateInput,
  type ShiftUpdateInput,
  type SubjectCreateInput,
  type SubjectUpdateInput,
  type TeacherAssignmentBatchSaveInput,
  type TeacherAssignmentCreateInput,
  type TeacherAssignmentUpdateInput,
  type TeacherProfileCreateInput,
  type TeacherProfileUpdateInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';

export interface RequestAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

export type ReadinessItemStatus = 'READY' | 'WARNING' | 'MISSING' | 'OPTIONAL';

export type ReadinessCategoryKey =
  | 'INSTITUTION_BASE'
  | 'ACADEMIC_OFFER'
  | 'GRADING_SIEE'
  | 'ENROLLMENT_OPERATIONS';

export interface AcademicYearReadinessCheck {
  key: string;
  category: ReadinessCategoryKey;
  title: string;
  status: ReadinessItemStatus;
  required: boolean;
  metricLabel: string;
  summary: string;
  details: string[];
  progressPct?: number | null;
  actionLabel?: string;
  targetSection?: string;
  targetTab?: string;
}

const READINESS_EDUCATION_LEVEL_LABELS: Record<string, string> = {
  PREESCOLAR: 'Preescolar',
  BASICA_PRIMARIA: 'Básica Primaria',
  BASICA_SECUNDARIA: 'Básica Secundaria',
  MEDIA: 'Educación Media',
  CLEI: 'CLEI (Adultos)',
  OTRO: 'Otro',
};

const READINESS_CATEGORIES_META: Array<{
  key: ReadinessCategoryKey;
  title: string;
  subtitle: string;
}> = [
  {
    key: 'INSTITUTION_BASE',
    title: 'Estructura Base e Institución',
    subtitle: 'Vigencia del año, identidad legal, firmas y catálogos SIMAT activos.',
  },
  {
    key: 'ACADEMIC_OFFER',
    title: 'Oferta Académica, Malla y Planta Docente',
    subtitle: 'Grados, grupos con cupos, áreas/asignaturas, malla curricular, carga y coordinadores.',
  },
  {
    key: 'GRADING_SIEE',
    title: 'Sistema de Evaluación SIEE 5D y Periodos',
    subtitle: 'Escala numérica/cualitativa, Escala Nacional, componentes y ventanas ABAC de periodos.',
  },
  {
    key: 'ENROLLMENT_OPERATIONS',
    title: 'Matrículas, Promoción y Operación',
    subtitle: 'Requisitos, continuidad estudiantil, inscripciones web, plantillas PDF y correo SMTP.',
  },
];

@Injectable()
export class AcademicService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly masterPrisma: MasterPrismaService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly abacService: AbacService,
  ) {}

  // ===========================================================================
  // RESUMEN Y CATÁLOGOS DE APOYO
  // ===========================================================================

  private async getInactiveCatalogCodes(): Promise<string[]> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const inactive = await prisma.groupCatalog.findMany({
      where: { isActive: false },
      select: { code: true },
    });
    return inactive.map((c) => c.code);
  }

  async getSummary(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    const campusFilter = allowedCampuses !== null ? { in: allowedCampuses } : undefined;
    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();

    const [
      currentYear,
      yearsCount,
      campusesCount,
      shiftsCount,
      gradesCount,
      areasCount,
      subjectsCount,
      teachersCount,
      groups,
    ] = await Promise.all([
      prisma.academicYear.findFirst({ where: { isCurrent: true, deletedAt: null } }),
      prisma.academicYear.count({ where: { deletedAt: null } }),
      prisma.campus.count({
        where: { deletedAt: null, isActive: true, ...(campusFilter ? { id: campusFilter } : {}) },
      }),
      prisma.shift.count({ where: { isActive: true } }),
      prisma.gradeLevel.count({ where: { deletedAt: null, isActive: true } }),
      prisma.area.count({ where: { deletedAt: null } }),
      prisma.subject.count({ where: { deletedAt: null, isActive: true } }),
      prisma.teacherProfile.count({ where: { deletedAt: null, isActive: true } }),
      prisma.academicGroup.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          campus: { isActive: true, deletedAt: null },
          shift: { isActive: true },
          gradeLevel: { isActive: true, deletedAt: null },
          ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
          ...(campusFilter ? { campusId: campusFilter } : {}),
        },
        select: {
          id: true,
          academicYearId: true,
          maxCapacity: true,
          enrolledCount: true,
        },
      }),
    ]);

    const currentYearGroups = currentYear
      ? groups.filter((g) => g.academicYearId === currentYear.id)
      : groups;
    const totalCapacity = currentYearGroups.reduce((acc, g) => acc + g.maxCapacity, 0);
    const totalEnrolled = currentYearGroups.reduce((acc, g) => acc + g.enrolledCount, 0);

    return {
      currentYear,
      counts: {
        years: yearsCount,
        campuses: campusesCount,
        shifts: shiftsCount,
        grades: gradesCount,
        groups: currentYearGroups.length,
        totalGroupsAllYears: groups.length,
        areas: areasCount,
        subjects: subjectsCount,
        teachers: teachersCount,
      },
      capacity: {
        totalCapacity,
        totalEnrolled,
        availableSeats: Math.max(0, totalCapacity - totalEnrolled),
        occupancyPct: totalCapacity > 0 ? Math.round((totalEnrolled / totalCapacity) * 100) : 0,
      },
    };
  }

  async listCampusesForAcademic(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    return prisma.campus.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
      },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
    });
  }

  // ===========================================================================
  // 1. AÑOS LECTIVOS (aca_anios_lectivos: INSCRIPCION / VIGENTE / FINALIZADO)
  // ===========================================================================

  async listAcademicYears(scope?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const normalizedScope = (scope ?? 'ALL').trim().toUpperCase();

    const allYears = await prisma.academicYear.findMany({
      where: { deletedAt: null },
      orderBy: [{ yearCode: 'desc' }],
      include: {
        _count: {
          select: {
            groups: { where: { deletedAt: null } },
            enrollments: { where: { deletedAt: null } },
            curriculumPlans: true,
            periods: true,
          },
        },
      },
    });

    if (normalizedScope === 'INSCRIPTION') {
      const inscriptionYear = allYears.find((y) => y.status === 'INSCRIPCION');
      if (inscriptionYear) return [inscriptionYear];
      const currentYear = allYears.find((y) => y.status === 'VIGENTE' || y.isCurrent);
      return currentYear ? [currentYear] : [];
    }

    if (normalizedScope === 'ACTIVE' || normalizedScope === 'ENROLLMENT') {
      return allYears.filter((y) => y.status !== 'FINALIZADO' && !y.isClosed);
    }

    if (normalizedScope === 'DIRECTORY') {
      return allYears.filter((y) => y.status !== 'INSCRIPCION');
    }

    if (normalizedScope === 'OPERATION') {
      const currentYear = allYears.find((y) => y.status === 'VIGENTE' || y.isCurrent);
      return currentYear ? [currentYear] : [];
    }

    return allYears;
  }

  async getAcademicYearReadiness(
    academicYearId: string | undefined,
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    const campusFilter = allowedCampuses !== null ? { in: allowedCampuses } : undefined;

    const gradingProfile: GradingProfileCode = tenant.gradingProfile ?? 'PERFORMANCE_ONLY';
    const allowQualitativeLevels = tenant.allowQualitativeLevels ?? true;
    const gradingProfileMeta =
      GRADING_PROFILE_CATALOG.find((p) => p.code === gradingProfile) ?? GRADING_PROFILE_CATALOG[1];

    const [
      allYearsRaw,
      schoolConfig,
      campuses,
      shifts,
      grades,
      groupCatalog,
      areasCount,
      activeSubjectsCount,
      activeTeachersCount,
      activeCoordinatorUsersCount,
      allScales,
      activeRequirements,
      activeEnrollmentStatusesCount,
      tenantModules,
      accessConfig,
      pendingWebRequestsCount,
      documentTemplateConfigs,
      tenantSmtpConfig,
      platformSmtpConfig,
    ] = await Promise.all([
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
        select: {
          id: true,
          yearCode: true,
          name: true,
          status: true,
          startsAt: true,
          endsAt: true,
          isCurrent: true,
          isClosed: true,
        },
      }),
      prisma.schoolConfig.findFirst({
        select: {
          officialName: true,
          daneCode: true,
          nit: true,
          logoFileId: true,
          rectorUserId: true,
          rectorName: true,
          rectorSignatureId: true,
          secretaryUserId: true,
          secretaryName: true,
          secretarySignatureId: true,
          normativeRulesJson: true,
        },
      }),
      prisma.campus.findMany({
        where: {
          deletedAt: null,
          ...(campusFilter ? { id: campusFilter } : {}),
        },
        select: { id: true, name: true, isMain: true, isActive: true },
      }),
      prisma.shift.findMany({
        select: { id: true, code: true, name: true, simatCode: true, isActive: true },
      }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          code: true,
          name: true,
          simatGradeCode: true,
          educationLevel: true,
          sortOrder: true,
          isActive: true,
        },
      }),
      prisma.groupCatalog.findMany({
        select: { id: true, code: true, name: true, isActive: true },
      }),
      prisma.area.count({ where: { deletedAt: null } }),
      prisma.subject.count({ where: { deletedAt: null, isActive: true } }),
      prisma.teacherProfile.count({ where: { deletedAt: null, isActive: true } }),
      prisma.user.count({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          userRoles: {
            some: {
              role: { code: { in: ['ACADEMIC_COORDINATOR', 'DISCIPLINE_COORDINATOR'] } },
            },
          },
        },
      }),
      prisma.gradingScaleConfig.findMany({
        orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
        include: {
          performanceLevels: {
            select: {
              id: true,
              code: true,
              nationalLevel: true,
              minScore: true,
              maxScore: true,
            },
          },
          levelConfigs: {
            where: { isActive: true },
            select: { id: true, educationLevel: true, evaluationMode: true },
          },
          componentSchemes: {
            where: { isActive: true },
            include: {
              components: { select: { id: true, weightPct: true } },
            },
          },
          evaluationComponents: {
            where: { schemeId: null },
            select: { id: true, weightPct: true },
          },
        },
      }),
      prisma.enrollmentRequirement.findMany({
        where: { isActive: true, deletedAt: null },
        select: { id: true, educationLevel: true },
      }),
      prisma.enrollmentStatusCatalog.count({ where: { isActive: true } }),
      prisma.tenantModule.findMany({
        where: { moduleCode: { in: ['admissions', 'public_registration'] } },
        select: { moduleCode: true, isEnabled: true, settingsJson: true },
      }),
      prisma.accessConfig.findFirst({
        select: { allowPublicRegistration: true },
      }),
      prisma.publicRegistrationRequest.count({ where: { status: 'PENDING' } }),
      prisma.documentTemplateConfig.findMany({
        select: { documentKind: true, educationLevel: true },
      }),
      prisma.tenantSmtpConfig.findFirst({
        select: {
          useCustomSmtp: true,
          host: true,
          authMethod: true,
          oauthConnectedEmail: true,
          lastTestStatus: true,
        },
      }),
      this.masterPrisma.platformSmtpConfig
        .findFirst({
          select: {
            isEnabled: true,
            host: true,
            authMethod: true,
            oauthConnectedEmail: true,
            lastTestStatus: true,
          },
        })
        .catch(() => null),
    ]);

    const allYears = allYearsRaw.map((y) => ({
      ...y,
      status: resolveAcademicYearStatus(y),
    }));
    const inscriptionYear =
      allYears.find((y) => y.status === 'INSCRIPCION') ?? null;
    const currentYear =
      allYears.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? null;

    let targetYear = inscriptionYear ?? currentYear ?? allYears[0] ?? null;
    if (academicYearId) {
      const requested = allYears.find((y) => y.id === academicYearId);
      if (!requested) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Año lectivo no encontrado para evaluar alistamiento.',
          HttpStatus.NOT_FOUND,
        );
      }
      targetYear = requested;
    }

    const activeCampuses = campuses.filter((c) => c.isActive);
    const hasMainCampus = activeCampuses.some((c) => c.isMain);
    const activeShifts = shifts.filter((s) => s.isActive);
    const activeGrades = grades.filter((g) => g.isActive).sort(compareSimatGrades);
    const activeGroupCatalog = groupCatalog.filter((gc) => gc.isActive);
    const inactiveCatalogCodeSet = new Set(
      groupCatalog.filter((gc) => !gc.isActive).map((gc) => gc.code.trim().toUpperCase()),
    );

    const institutionalSettings = resolveInstitutionalSettings(schoolConfig?.normativeRulesJson);
    const admissionsMod = tenantModules.find((m) => m.moduleCode === 'admissions');
    const publicRegMod = tenantModules.find((m) => m.moduleCode === 'public_registration');
    const admissionsEnabled = Boolean(admissionsMod?.isEnabled);
    const publicRegistrationModuleEnabled = Boolean(publicRegMod?.isEnabled);
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const admissionsWindow = evaluatePublicAdmissionsWindow(admissionsConfig);

    // Consultas indexadas filtradas estrictamente por el año evaluado
    const [
      targetGroupsRaw,
      targetCurriculumPlans,
      targetTeacherAssignments,
      targetCoordinatorAssignments,
      targetPeriods,
      targetEnrollmentStatusGroups,
      missingPrimaryGuardianCount,
      pendingPromotionFromCurrentCount,
    ] = targetYear
      ? await Promise.all([
          prisma.academicGroup.findMany({
            where: {
              deletedAt: null,
              academicYearId: targetYear.id,
              ...(campusFilter ? { campusId: campusFilter } : {}),
            },
            select: {
              id: true,
              code: true,
              name: true,
              maxCapacity: true,
              enrolledCount: true,
              isActive: true,
              homeroomTeacherId: true,
              gradeLevelId: true,
              campus: { select: { isActive: true } },
              shift: { select: { isActive: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  simatGradeCode: true,
                  educationLevel: true,
                  sortOrder: true,
                  isActive: true,
                },
              },
            },
          }),
          prisma.curriculumPlan.findMany({
            where: { academicYearId: targetYear.id },
            select: { gradeLevelId: true, subjectId: true },
          }),
          prisma.teacherAssignment.findMany({
            where: {
              isActive: true,
              academicGroup: {
                academicYearId: targetYear.id,
                deletedAt: null,
                ...(campusFilter ? { campusId: campusFilter } : {}),
              },
            },
            select: { academicGroupId: true, subjectId: true },
          }),
          prisma.groupCoordinatorAssignment.findMany({
            where: {
              academicYearId: targetYear.id,
              isActive: true,
              ...(campusFilter ? { academicGroup: { campusId: campusFilter } } : {}),
            },
            select: { academicGroupId: true, coordinatorType: true },
          }),
          prisma.academicPeriod.findMany({
            where: { academicYearId: targetYear.id },
            orderBy: { periodNumber: 'asc' },
            select: {
              id: true,
              periodNumber: true,
              name: true,
              weightPct: true,
              startsAt: true,
              endsAt: true,
              gradeEntryOpensAt: true,
              gradeEntryClosesAt: true,
              status: true,
            },
          }),
          prisma.enrollment.groupBy({
            by: ['status'],
            where: {
              academicYearId: targetYear.id,
              deletedAt: null,
              ...(campusFilter ? { academicGroup: { campusId: campusFilter } } : {}),
            },
            _count: { _all: true },
          }),
          prisma.enrollment.count({
            where: {
              academicYearId: targetYear.id,
              deletedAt: null,
              status: { in: ['INSCRITO', 'MATRICULADO'] },
              ...(campusFilter ? { academicGroup: { campusId: campusFilter } } : {}),
              student: {
                guardians: { none: { isPrimaryGuardian: true } },
              },
            },
          }),
          targetYear.status === 'INSCRIPCION' && currentYear && currentYear.id !== targetYear.id
            ? prisma.enrollment.count({
                where: {
                  academicYearId: currentYear.id,
                  deletedAt: null,
                  status: 'MATRICULADO',
                  ...(campusFilter ? { academicGroup: { campusId: campusFilter } } : {}),
                  nextEnrollments: {
                    none: {
                      academicYearId: targetYear.id,
                      deletedAt: null,
                      status: { not: 'CANCELADO' },
                    },
                  },
                },
              })
            : Promise.resolve(0),
        ])
      : [[], [], [], [], [], [], 0, 0];

    const activeTargetGroups = targetGroupsRaw.filter(
      (g) =>
        g.isActive &&
        g.campus.isActive &&
        g.shift.isActive &&
        g.gradeLevel.isActive &&
        !inactiveCatalogCodeSet.has(g.code.trim().toUpperCase()),
    );

    const offeredGradeIdSet = new Set(activeTargetGroups.map((g) => g.gradeLevelId));
    const offeredGrades = activeGrades.filter((g) => offeredGradeIdSet.has(g.id));
    const offeredEducationLevels = new Set(
      activeTargetGroups.map((g) => g.gradeLevel.educationLevel),
    );
    const totalTargetCapacity = activeTargetGroups.reduce((acc, g) => acc + g.maxCapacity, 0);
    const zeroCapacityGroupsCount = activeTargetGroups.filter((g) => g.maxCapacity <= 0).length;

    const checks: AcademicYearReadinessCheck[] = [];

    const formatListPreview = (items: string[], max = 5) =>
      items.length <= max
        ? items.join(', ')
        : `${items.slice(0, max).join(', ')} y ${items.length - max} más`;

    // -------------------------------------------------------------------------
    // CATEGORÍA 1: ESTRUCTURA BASE E INSTITUCIÓN
    // -------------------------------------------------------------------------

    // 1.1 Año Lectivo Aperturado
    if (!targetYear) {
      checks.push({
        key: 'ACADEMIC_YEAR_OPEN',
        category: 'INSTITUTION_BASE',
        title: 'Año Lectivo Aperturado',
        status: 'MISSING',
        required: true,
        metricLabel: '0 años activos',
        summary: 'Aún no hay ningún año lectivo creado para iniciar la operación académica.',
        details: ['Crea el año lectivo inicial con sus fechas de inicio y finalización.'],
        progressPct: 0,
        actionLabel: 'Aperturar Año',
        targetSection: 'ACADEMIC_YEARS',
        targetTab: 'FORM',
      });
    } else {
      const validDates = targetYear.endsAt > targetYear.startsAt;
      const startIso = targetYear.startsAt.toISOString().slice(0, 10);
      const endIso = targetYear.endsAt.toISOString().slice(0, 10);
      if (!validDates) {
        checks.push({
          key: 'ACADEMIC_YEAR_OPEN',
          category: 'INSTITUTION_BASE',
          title: 'Año Lectivo Aperturado',
          status: 'MISSING',
          required: true,
          metricLabel: `${targetYear.yearCode} · Fechas inválidas`,
          summary: `La fecha de finalización de ${targetYear.name} debe ser posterior a la fecha de inicio.`,
          details: [`Fechas actuales: ${startIso} a ${endIso}`],
          progressPct: 50,
          actionLabel: 'Corregir Fechas',
          targetSection: 'ACADEMIC_YEARS',
          targetTab: 'EDIT_TARGET_YEAR',
        });
      } else if (!inscriptionYear && targetYear.status === 'VIGENTE') {
        checks.push({
          key: 'ACADEMIC_YEAR_OPEN',
          category: 'INSTITUTION_BASE',
          title: 'Año Lectivo Siguiente en Inscripción',
          status: 'WARNING',
          required: true,
          metricLabel: `Solo Vigente (${targetYear.yearCode})`,
          summary: `El año ${targetYear.yearCode} está vigente (${startIso} a ${endIso}), pero aún no has aperturado ${targetYear.yearCode + 1} en estado En Inscripción para preparar el nuevo año.`,
          details: [
            `Apertura el año ${targetYear.yearCode + 1} en estado En Inscripción para clonar grupos, periodos y preparar matrículas.`,
          ],
          progressPct: 50,
          actionLabel: `Aperturar ${targetYear.yearCode + 1}`,
          targetSection: 'ACADEMIC_YEARS',
          targetTab: 'FORM',
        });
      } else {
        checks.push({
          key: 'ACADEMIC_YEAR_OPEN',
          category: 'INSTITUTION_BASE',
          title: 'Año Lectivo Aperturado',
          status: 'READY',
          required: true,
          metricLabel: `${targetYear.yearCode} · ${getAcademicYearStatusLabel(targetYear.status)}`,
          summary: `${targetYear.name} configurado del ${startIso} al ${endIso}.`,
          details: [],
          progressPct: 100,
          actionLabel: 'Editar Año',
          targetSection: 'ACADEMIC_YEARS',
          targetTab: 'EDIT_TARGET_YEAR',
        });
      }
    }

    // 1.2 Sedes, Jornadas, Grados y Catálogo SIMAT de Grupos
    {
      const missingCatalogs: Array<{ label: string; section: string }> = [];
      if (activeCampuses.length === 0) {
        missingCatalogs.push({ label: 'Al menos 1 sede educativa activa', section: 'CAMPUSES' });
      }
      if (activeShifts.length === 0) {
        missingCatalogs.push({ label: 'Al menos 1 jornada escolar activa', section: 'ACADEMIC_SHIFTS' });
      }
      if (activeGrades.length === 0) {
        missingCatalogs.push({ label: 'Al menos 1 grado / CLEI activo', section: 'ACADEMIC_GRADES' });
      }
      if (activeGroupCatalog.length === 0) {
        missingCatalogs.push({
          label: 'Al menos 1 código activo en Grupos (Catálogo SIMAT)',
          section: 'ACADEMIC_GROUP_CATALOG',
        });
      }

      const catalogProgress = Math.round(((4 - missingCatalogs.length) / 4) * 100);
      if (missingCatalogs.length > 0) {
        checks.push({
          key: 'STRUCTURAL_CATALOGS',
          category: 'INSTITUTION_BASE',
          title: 'Sedes, Jornadas, Grados y Catálogo',
          status: 'MISSING',
          required: true,
          metricLabel: `${activeCampuses.length} sedes · ${activeShifts.length} jornadas · ${activeGrades.length} grados`,
          summary: 'Faltan catálogos base activos indispensables para construir la oferta anual.',
          details: missingCatalogs.map((m) => `Falta: ${m.label}`),
          progressPct: catalogProgress,
          actionLabel: 'Configurar Catálogo',
          targetSection: missingCatalogs[0].section,
        });
      } else if (!hasMainCampus) {
        checks.push({
          key: 'STRUCTURAL_CATALOGS',
          category: 'INSTITUTION_BASE',
          title: 'Sedes, Jornadas, Grados y Catálogo',
          status: 'WARNING',
          required: true,
          metricLabel: `${activeCampuses.length} sedes · ${activeShifts.length} jornadas · ${activeGrades.length} grados · ${activeGroupCatalog.length} códigos`,
          summary: 'Todos los catálogos tienen registros activos, pero ninguna sede está marcada como Sede Principal.',
          details: ['Designa una sede principal para encabezados, certificados y selección predeterminada.'],
          progressPct: 90,
          actionLabel: 'Ir a Sedes',
          targetSection: 'CAMPUSES',
        });
      } else {
        checks.push({
          key: 'STRUCTURAL_CATALOGS',
          category: 'INSTITUTION_BASE',
          title: 'Sedes, Jornadas, Grados y Catálogo',
          status: 'READY',
          required: true,
          metricLabel: `${activeCampuses.length} sedes · ${activeShifts.length} jornadas · ${activeGrades.length} grados · ${activeGroupCatalog.length} códigos`,
          summary: 'Estructura base SIMAT completa y activa para ofertar grupos y matrículas.',
          details: [],
          progressPct: 100,
          actionLabel: 'Ver Grados y CLEI',
          targetSection: 'ACADEMIC_GRADES',
        });
      }
    }

    // 1.3 Identidad Institucional, Rectoría y Firmas Digitales
    {
      const missingItems: string[] = [];
      const hasDane = Boolean(schoolConfig?.daneCode?.trim());
      const hasLogo = Boolean(schoolConfig?.logoFileId);
      const hasRector = Boolean(schoolConfig?.rectorUserId || schoolConfig?.rectorName?.trim());
      const hasSecretary = Boolean(
        schoolConfig?.secretaryUserId || schoolConfig?.secretaryName?.trim(),
      );
      const hasRectorSig = Boolean(schoolConfig?.rectorSignatureId);
      const hasSecretarySig = Boolean(schoolConfig?.secretarySignatureId);

      if (!hasDane) missingItems.push('Código DANE sin registrar');
      if (!hasLogo) missingItems.push('Escudo institucional pendiente');
      if (!hasRector) missingItems.push('Rector(a) sin designar');
      if (!hasSecretary) missingItems.push('Secretaría Académica sin designar');
      if (hasRector && !hasRectorSig) missingItems.push('Firma digital de Rectoría sin cargar');
      if (hasSecretary && !hasSecretarySig) missingItems.push('Firma digital de Secretaría sin cargar');

      const completedPieces =
        (hasDane ? 1 : 0) +
        (hasLogo ? 1 : 0) +
        (hasRector ? 1 : 0) +
        (hasSecretary ? 1 : 0) +
        (hasRectorSig ? 1 : 0) +
        (hasSecretarySig ? 1 : 0);
      const pct = Math.round((completedPieces / 6) * 100);
      const onlySignaturesMissing = hasDane && hasLogo && hasRector && hasSecretary && (!hasRectorSig || !hasSecretarySig);

      checks.push({
        key: 'INSTITUTION_GOVERNANCE_SIGNATURES',
        category: 'INSTITUTION_BASE',
        title: 'Identidad, Gobierno y Firmas',
        status: missingItems.length === 0 ? 'READY' : 'WARNING',
        required: false,
        metricLabel:
          missingItems.length === 0
            ? 'DANE, Escudo y Firmas listos'
            : `${completedPieces}/6 elementos listos`,
        summary:
          missingItems.length === 0
            ? 'Datos institucionales, Rectoría, Secretaría y firmas digitales configurados para PDF y QR.'
            : 'Completa los datos legales y firmas para emitir Fichas de Matrícula, Boletines y Certificados.',
        details: missingItems,
        progressPct: pct,
        actionLabel: onlySignaturesMissing ? 'Cargar Firmas' : 'Datos de la Institución',
        targetSection: onlySignaturesMissing ? 'CONFIG_SIGNATURES' : 'INSTITUTION',
        targetTab: !hasRector || !hasSecretary ? 'GOVERNANCE' : undefined,
      });
    }

    // -------------------------------------------------------------------------
    // CATEGORÍA 2: OFERTA ACADÉMICA, MALLA Y PLANTA DOCENTE
    // -------------------------------------------------------------------------

    // 2.1 Grados y Grupos Ofertados (Cupos)
    {
      const missingGrades = activeGrades.filter((g) => !offeredGradeIdSet.has(g.id));
      const coveragePct =
        activeGrades.length > 0
          ? Math.round((offeredGrades.length / activeGrades.length) * 100)
          : 0;

      if (!targetYear || activeTargetGroups.length === 0) {
        checks.push({
          key: 'GROUPS_AND_QUOTAS',
          category: 'ACADEMIC_OFFER',
          title: 'Grados y Grupos Ofertados (Cupos)',
          status: 'MISSING',
          required: true,
          metricLabel: '0 grupos ofertados',
          summary: targetYear
            ? `No hay grupos activos creados para ${targetYear.yearCode}. Genera la oferta masiva o clona los grupos del año anterior.`
            : 'Primero apertura un año lectivo para crear la oferta de grupos.',
          details:
            activeGrades.length > 0
              ? [`${activeGrades.length} grado(s) activo(s) sin grupos asignados en este año.`]
              : [],
          progressPct: 0,
          actionLabel: 'Configurar Grupos',
          targetSection: 'ACADEMIC_GROUPS',
        });
      } else if (missingGrades.length > 0 || zeroCapacityGroupsCount > 0) {
        const details: string[] = [];
        if (missingGrades.length > 0) {
          details.push(
            `Grados activos sin grupo ofertado (${missingGrades.length}): ${formatListPreview(missingGrades.map((g) => g.name))}`,
          );
        }
        if (zeroCapacityGroupsCount > 0) {
          details.push(`${zeroCapacityGroupsCount} grupo(s) tienen cupo máximo en 0.`);
        }
        checks.push({
          key: 'GROUPS_AND_QUOTAS',
          category: 'ACADEMIC_OFFER',
          title: 'Grados y Grupos Ofertados (Cupos)',
          status: 'WARNING',
          required: true,
          metricLabel: `${activeTargetGroups.length} grupos · ${offeredGrades.length}/${activeGrades.length} grados · ${totalTargetCapacity.toLocaleString('es-CO')} cupos`,
          summary: `Oferta parcial en ${targetYear.yearCode}: revisa grados activos sin grupo o cupos pendientes.`,
          details,
          progressPct: coveragePct,
          actionLabel: 'Completar Grupos',
          targetSection: 'ACADEMIC_GROUPS',
        });
      } else {
        checks.push({
          key: 'GROUPS_AND_QUOTAS',
          category: 'ACADEMIC_OFFER',
          title: 'Grados y Grupos Ofertados (Cupos)',
          status: 'READY',
          required: true,
          metricLabel: `${activeTargetGroups.length} grupos · ${offeredGrades.length}/${activeGrades.length} grados · ${totalTargetCapacity.toLocaleString('es-CO')} cupos`,
          summary: `Todos los grados activos tienen grupos ofertados y cupos configurados para ${targetYear.yearCode}.`,
          details: [],
          progressPct: 100,
          actionLabel: 'Ver Grupos y Cupos',
          targetSection: 'ACADEMIC_GROUPS',
        });
      }
    }

    // 2.2 Áreas, Asignaturas y Malla Curricular
    const curriculumSubjectsByGrade = new Map<string, Set<string>>();
    for (const row of targetCurriculumPlans) {
      let set = curriculumSubjectsByGrade.get(row.gradeLevelId);
      if (!set) {
        set = new Set<string>();
        curriculumSubjectsByGrade.set(row.gradeLevelId, set);
      }
      set.add(row.subjectId);
    }

    {
      const referenceGrades = offeredGrades.length > 0 ? offeredGrades : activeGrades;
      const gradesWithCurriculum = referenceGrades.filter(
        (g) => (curriculumSubjectsByGrade.get(g.id)?.size ?? 0) > 0,
      );
      const gradesWithoutCurriculum = referenceGrades.filter(
        (g) => (curriculumSubjectsByGrade.get(g.id)?.size ?? 0) === 0,
      );
      const coveragePct =
        referenceGrades.length > 0
          ? Math.round((gradesWithCurriculum.length / referenceGrades.length) * 100)
          : 0;

      if (areasCount === 0 || activeSubjectsCount === 0) {
        checks.push({
          key: 'CURRICULUM_PLAN',
          category: 'ACADEMIC_OFFER',
          title: 'Áreas, Asignaturas y Malla Curricular',
          status: 'MISSING',
          required: true,
          metricLabel: `${areasCount} áreas · ${activeSubjectsCount} asignaturas`,
          summary: 'Registra primero las Áreas y Asignaturas activas para poder estructurar la malla curricular.',
          details: [
            ...(areasCount === 0 ? ['Faltan áreas académicas.'] : []),
            ...(activeSubjectsCount === 0 ? ['Faltan asignaturas activas.'] : []),
          ],
          progressPct: 0,
          actionLabel: areasCount === 0 ? 'Crear Áreas' : 'Crear Asignaturas',
          targetSection: areasCount === 0 ? 'ACADEMIC_AREAS' : 'ACADEMIC_SUBJECTS',
        });
      } else if (!targetYear || targetCurriculumPlans.length === 0) {
        checks.push({
          key: 'CURRICULUM_PLAN',
          category: 'ACADEMIC_OFFER',
          title: 'Áreas, Asignaturas y Malla Curricular',
          status: 'MISSING',
          required: true,
          metricLabel: `0 ítems en malla (${areasCount} áreas · ${activeSubjectsCount} asig.)`,
          summary: targetYear
            ? `El año ${targetYear.yearCode} no tiene malla curricular configurada. Puedes clonarla desde el año anterior en Malla Curricular.`
            : 'Crea un año lectivo para configurar su malla curricular.',
          details:
            referenceGrades.length > 0
              ? [`${referenceGrades.length} grado(s) sin asignaturas asignadas en la malla.`]
              : [],
          progressPct: 0,
          actionLabel: 'Configurar Malla',
          targetSection: 'ACADEMIC_CURRICULUM',
        });
      } else if (gradesWithoutCurriculum.length > 0) {
        checks.push({
          key: 'CURRICULUM_PLAN',
          category: 'ACADEMIC_OFFER',
          title: 'Áreas, Asignaturas y Malla Curricular',
          status: 'WARNING',
          required: true,
          metricLabel: `${gradesWithCurriculum.length}/${referenceGrades.length} grados · ${targetCurriculumPlans.length} asignaturas`,
          summary: `Falta malla curricular en ${gradesWithoutCurriculum.length} grado(s) ofertado(s) de ${targetYear.yearCode}.`,
          details: [
            `Sin malla: ${formatListPreview(gradesWithoutCurriculum.map((g) => g.name))}`,
          ],
          progressPct: coveragePct,
          actionLabel: 'Completar Malla',
          targetSection: 'ACADEMIC_CURRICULUM',
        });
      } else {
        checks.push({
          key: 'CURRICULUM_PLAN',
          category: 'ACADEMIC_OFFER',
          title: 'Áreas, Asignaturas y Malla Curricular',
          status: 'READY',
          required: true,
          metricLabel: `${gradesWithCurriculum.length}/${referenceGrades.length} grados · ${targetCurriculumPlans.length} registros`,
          summary: `El 100% de los grados ofertados en ${targetYear.yearCode} cuenta con malla curricular e intensidad horaria.`,
          details: [],
          progressPct: 100,
          actionLabel: 'Ver Malla',
          targetSection: 'ACADEMIC_CURRICULUM',
        });
      }
    }

    // 2.3 Planta Docente, Carga Académica y Directores de Grupo
    {
      const assignedSlotKeySet = new Set(
        targetTeacherAssignments.map((a) => `${a.academicGroupId}:${a.subjectId}`),
      );
      let expectedSlotsCount = 0;
      let assignedSlotsCount = 0;

      for (const grp of activeTargetGroups) {
        const gradeSubjects = curriculumSubjectsByGrade.get(grp.gradeLevelId);
        if (!gradeSubjects) continue;
        for (const subjectId of gradeSubjects) {
          expectedSlotsCount += 1;
          if (assignedSlotKeySet.has(`${grp.id}:${subjectId}`)) {
            assignedSlotsCount += 1;
          }
        }
      }

      const groupsWithHomeroomCount = activeTargetGroups.filter(
        (g) => Boolean(g.homeroomTeacherId),
      ).length;
      const missingHomeroomCount = Math.max(0, activeTargetGroups.length - groupsWithHomeroomCount);
      const loadCoveragePct =
        expectedSlotsCount > 0
          ? Math.round((assignedSlotsCount / expectedSlotsCount) * 100)
          : 0;

      if (activeTeachersCount === 0) {
        checks.push({
          key: 'TEACHING_STAFF_AND_LOAD',
          category: 'ACADEMIC_OFFER',
          title: 'Planta Docente y Carga Académica',
          status: 'MISSING',
          required: true,
          metricLabel: '0 docentes activos',
          summary: 'No hay docentes registrados en la planta docente activa del colegio.',
          details: ['Registra los docentes activos para asignar asignaturas y direcciones de grupo.'],
          progressPct: 0,
          actionLabel: 'Registrar Docentes',
          targetSection: 'ACADEMIC_TEACHERS',
        });
      } else if (expectedSlotsCount === 0) {
        checks.push({
          key: 'TEACHING_STAFF_AND_LOAD',
          category: 'ACADEMIC_OFFER',
          title: 'Planta Docente y Carga Académica',
          status: 'WARNING',
          required: true,
          metricLabel: `${activeTeachersCount} docentes · Pendiente oferta/malla`,
          summary: `Hay ${activeTeachersCount} docente(s) activo(s), pero primero debes definir grupos y malla curricular para asignar carga.`,
          details: [],
          progressPct: 0,
          actionLabel: 'Ir a Carga Académica',
          targetSection: 'ACADEMIC_ASSIGNMENTS',
        });
      } else if (assignedSlotsCount === 0) {
        checks.push({
          key: 'TEACHING_STAFF_AND_LOAD',
          category: 'ACADEMIC_OFFER',
          title: 'Planta Docente y Carga Académica',
          status: 'MISSING',
          required: true,
          metricLabel: `0/${expectedSlotsCount} cargas (0%) · ${groupsWithHomeroomCount}/${activeTargetGroups.length} directores`,
          summary: `Ninguna asignatura de los grupos de ${targetYear?.yearCode ?? ''} tiene docente asignado todavía.`,
          details: [
            `${expectedSlotsCount} asignación(es) docente(s) pendientes.`,
            ...(missingHomeroomCount > 0
              ? [`${missingHomeroomCount} grupo(s) sin director de grupo.`]
              : []),
          ],
          progressPct: 0,
          actionLabel: 'Asignar Carga',
          targetSection: 'ACADEMIC_ASSIGNMENTS',
        });
      } else if (assignedSlotsCount < expectedSlotsCount || missingHomeroomCount > 0) {
        const missingSlots = expectedSlotsCount - assignedSlotsCount;
        const details: string[] = [];
        if (missingSlots > 0) {
          details.push(
            `${missingSlots} combinación(es) grupo–asignatura de la malla sin docente asignado.`,
          );
        }
        if (missingHomeroomCount > 0) {
          details.push(`${missingHomeroomCount} grupo(s) sin director de grupo designado.`);
        }
        checks.push({
          key: 'TEACHING_STAFF_AND_LOAD',
          category: 'ACADEMIC_OFFER',
          title: 'Planta Docente y Carga Académica',
          status: 'WARNING',
          required: true,
          metricLabel: `${assignedSlotsCount}/${expectedSlotsCount} cargas (${loadCoveragePct}%) · ${groupsWithHomeroomCount}/${activeTargetGroups.length} directores`,
          summary: `Avance parcial en asignación docente (${activeTeachersCount} docentes activos disponibles).`,
          details,
          progressPct: loadCoveragePct,
          actionLabel: 'Completar Carga',
          targetSection: 'ACADEMIC_ASSIGNMENTS',
        });
      } else {
        checks.push({
          key: 'TEACHING_STAFF_AND_LOAD',
          category: 'ACADEMIC_OFFER',
          title: 'Planta Docente y Carga Académica',
          status: 'READY',
          required: true,
          metricLabel: `${assignedSlotsCount}/${expectedSlotsCount} cargas (100%) · ${groupsWithHomeroomCount}/${activeTargetGroups.length} directores`,
          summary: `Toda la malla curricular de todos los grupos está cubierta con docentes y directores de grupo.`,
          details: [],
          progressPct: 100,
          actionLabel: 'Ver Carga',
          targetSection: 'ACADEMIC_ASSIGNMENTS',
        });
      }
    }

    // 2.4 Coordinadores por Grupo (ABAC-09)
    {
      if (activeCoordinatorUsersCount === 0) {
        checks.push({
          key: 'COORDINATORS_ASSIGNMENT',
          category: 'ACADEMIC_OFFER',
          title: 'Coordinadores por Grupo',
          status: 'OPTIONAL',
          required: false,
          metricLabel: 'Sin coordinadores registrados',
          summary:
            'Opcional: actualmente no hay usuarios activos con rol Coordinador Académico o de Convivencia.',
          details: [],
          progressPct: null,
          actionLabel: 'Ir a Coordinadores',
          targetSection: 'ACADEMIC_COORDINATORS',
        });
      } else if (activeTargetGroups.length === 0) {
        checks.push({
          key: 'COORDINATORS_ASSIGNMENT',
          category: 'ACADEMIC_OFFER',
          title: 'Coordinadores por Grupo',
          status: 'OPTIONAL',
          required: false,
          metricLabel: `${activeCoordinatorUsersCount} coordinador(es) · Sin grupos`,
          summary: 'Crea los grupos del año antes de distribuir las coordinaciones anuales.',
          details: [],
          progressPct: 0,
          actionLabel: 'Ir a Coordinadores',
          targetSection: 'ACADEMIC_COORDINATORS',
        });
      } else {
        const activeGroupIdSet = new Set(activeTargetGroups.map((g) => g.id));
        const coveredGroupIds = new Set(
          targetCoordinatorAssignments
            .filter((c) => activeGroupIdSet.has(c.academicGroupId))
            .map((c) => c.academicGroupId),
        );
        const pct = Math.round((coveredGroupIds.size / activeTargetGroups.length) * 100);
        const uncoveredCount = activeTargetGroups.length - coveredGroupIds.size;

        checks.push({
          key: 'COORDINATORS_ASSIGNMENT',
          category: 'ACADEMIC_OFFER',
          title: 'Coordinadores por Grupo',
          status: uncoveredCount === 0 ? 'READY' : 'WARNING',
          required: false,
          metricLabel: `${coveredGroupIds.size}/${activeTargetGroups.length} grupos (${pct}%)`,
          summary:
            uncoveredCount === 0
              ? `Todos los grupos tienen coordinación asignada (${activeCoordinatorUsersCount} coordinador(es) activo(s)).`
              : `Hay ${uncoveredCount} grupo(s) sin coordinador asignado; puedes clonarlos del año anterior.`,
          details:
            uncoveredCount > 0
              ? [`${activeCoordinatorUsersCount} coordinador(es) activo(s) disponibles para asignar.`]
              : [],
          progressPct: pct,
          actionLabel: uncoveredCount === 0 ? 'Ver Coordinadores' : 'Asignar Coordinadores',
          targetSection: 'ACADEMIC_COORDINATORS',
        });
      }
    }

    // -------------------------------------------------------------------------
    // CATEGORÍA 3: SISTEMA DE EVALUACIÓN SIEE 5D Y PERIODOS
    // -------------------------------------------------------------------------

    const activeScale =
      (targetYear ? allScales.find((s) => s.academicYearId === targetYear.id) : null) ??
      allScales.find((s) => s.isActive) ??
      allScales[0] ??
      null;

    // 3.1 Escala de Calificación y Reglas SIEE (adaptado al perfil activo)
    {
      if (!activeScale) {
        checks.push({
          key: 'GRADING_SCALE_SIEE',
          category: 'GRADING_SIEE',
          title: 'Escala de Calificación y Reglas SIEE',
          status: 'MISSING',
          required: true,
          metricLabel: `Sin escala · ${gradingProfileMeta.shortName}`,
          summary: 'No existe una escala numérica SIEE activa configurada para calificar.',
          details: ['Inicializa el preset Colombia MEN o crea la escala institucional en Escala y Reglas SIEE.'],
          progressPct: 0,
          actionLabel: 'Configurar SIEE',
          targetSection: 'GRADING_SCALE',
        });
      } else {
        const minS = Number(activeScale.minScore);
        const maxS = Number(activeScale.maxScore);
        const passS = Number(activeScale.passingScore);
        const validScaleBounds = minS < passS && passS <= maxS;

        const nationalSet = new Set(
          activeScale.performanceLevels.map((pl) =>
            (pl.nationalLevel ?? pl.code ?? '').trim().toUpperCase(),
          ),
        );
        const expectedNational = ['SUPERIOR', 'ALTO', 'BASICO', 'BAJO'];
        const missingNational = expectedNational.filter((n) => !nationalSet.has(n));

        const sieeWarnings: string[] = [];
        if (!validScaleBounds) {
          sieeWarnings.push(`Rango de escala inconsistente (${minS} – ${maxS}, aprueba ${passS}).`);
        }
        if (missingNational.length > 0) {
          sieeWarnings.push(`Niveles de Escala Nacional faltantes: ${missingNational.join(', ')}.`);
        }

        if (gradingProfile === 'INTEGRAL_5D') {
          const globalScheme = activeScale.componentSchemes.find((sc) => sc.scopeType === 'GLOBAL');
          const globalComponents = globalScheme?.components ?? activeScale.evaluationComponents;
          const totalCompWeight = globalComponents.reduce(
            (acc, c) => acc + Number(c.weightPct),
            0,
          );
          if (globalComponents.length === 0) {
            sieeWarnings.push(
              'El perfil Integral 5D requiere definir el esquema GLOBAL de componentes (100%).',
            );
          } else if (Math.abs(totalCompWeight - 100) > 0.05) {
            sieeWarnings.push(
              `Los componentes globales suman ${totalCompWeight.toFixed(1)}% (deben sumar 100%).`,
            );
          }
        }

        if (
          (gradingProfile === 'PERFORMANCE_ONLY' || gradingProfile === 'INTEGRAL_5D') &&
          allowQualitativeLevels &&
          offeredEducationLevels.has('PREESCOLAR')
        ) {
          const hasPreescolarConfig = activeScale.levelConfigs.some(
            (lc) => lc.educationLevel === 'PREESCOLAR',
          );
          if (!hasPreescolarConfig) {
            sieeWarnings.push(
              'Hay grupos de Preescolar ofertados sin configuración cualitativa (Decreto 2247) en Niveles Educativos SIEE.',
            );
          }
        }

        const isCritical = !validScaleBounds || activeScale.performanceLevels.length < 2;
        checks.push({
          key: 'GRADING_SCALE_SIEE',
          category: 'GRADING_SIEE',
          title: 'Escala de Calificación y Reglas SIEE',
          status: isCritical ? 'MISSING' : sieeWarnings.length > 0 ? 'WARNING' : 'READY',
          required: true,
          metricLabel: `${minS.toFixed(1)}–${maxS.toFixed(1)} (aprueba ${passS.toFixed(1)}) · ${gradingProfileMeta.shortName}`,
          summary:
            sieeWarnings.length === 0
              ? `Escala, ${activeScale.performanceLevels.length} niveles de desempeño y reglas del perfil ${gradingProfileMeta.shortName} listos.`
              : `Escala activa con observaciones para el perfil ${gradingProfileMeta.shortName}.`,
          details: sieeWarnings,
          progressPct: isCritical ? 25 : sieeWarnings.length > 0 ? 75 : 100,
          actionLabel: sieeWarnings.length === 0 ? 'Ver Reglas SIEE' : 'Ajustar SIEE',
          targetSection: 'GRADING_SCALE',
        });
      }
    }

    // 3.2 Periodos Académicos y Ventanas ABAC
    {
      const expectedPeriodsCount =
        activeScale?.periodsCount ?? institutionalSettings.academicPeriodsPerYear ?? 4;
      const totalPeriodWeight = targetPeriods.reduce((acc, p) => acc + Number(p.weightPct), 0);
      const openPeriodsCount = targetPeriods.filter((p) => p.status === 'OPEN').length;
      const upcomingPeriodsCount = targetPeriods.filter((p) => p.status === 'UPCOMING').length;
      const invalidWindowCount = targetPeriods.filter(
        (p) => p.endsAt <= p.startsAt || p.gradeEntryClosesAt <= p.gradeEntryOpensAt,
      ).length;

      if (!targetYear || targetPeriods.length === 0) {
        checks.push({
          key: 'ACADEMIC_PERIODS',
          category: 'GRADING_SIEE',
          title: 'Periodos Académicos y Ventanas ABAC',
          status: 'MISSING',
          required: true,
          metricLabel: `0/${expectedPeriodsCount} periodos`,
          summary: targetYear
            ? `No se han creado los periodos académicos para ${targetYear.yearCode}. Genéralos automáticamente o regístralos manualmente.`
            : 'Crea un año lectivo para generar sus periodos académicos.',
          details: [`Se esperan ${expectedPeriodsCount} periodo(s) con suma total de 100%.`],
          progressPct: 0,
          actionLabel: 'Generar Periodos',
          targetSection: 'GRADING_PERIODS',
        });
      } else {
        const periodWarnings: string[] = [];
        if (targetPeriods.length < expectedPeriodsCount) {
          periodWarnings.push(
            `Faltan ${expectedPeriodsCount - targetPeriods.length} periodo(s) por registrar según la configuración SIEE (${expectedPeriodsCount}).`,
          );
        } else if (targetPeriods.length > expectedPeriodsCount) {
          periodWarnings.push(
            `Hay ${targetPeriods.length} periodos registrados pero la configuración SIEE espera ${expectedPeriodsCount}.`,
          );
        }
        if (Math.abs(totalPeriodWeight - 100) > 0.05) {
          periodWarnings.push(
            `La ponderación de los periodos suma ${totalPeriodWeight.toFixed(1)}% (debe sumar exactamente 100%).`,
          );
        }
        if (invalidWindowCount > 0) {
          periodWarnings.push(
            `${invalidWindowCount} periodo(s) tienen fechas o ventanas de digitación inconsistentes.`,
          );
        }
        if (
          targetYear.status === 'VIGENTE' &&
          openPeriodsCount === 0 &&
          upcomingPeriodsCount > 0
        ) {
          periodWarnings.push(
            'El año está VIGENTE pero ningún periodo está en estado ABIERTO para digitación docente.',
          );
        }

        const pct = Math.min(
          100,
          Math.round((targetPeriods.length / Math.max(1, expectedPeriodsCount)) * 100),
        );
        checks.push({
          key: 'ACADEMIC_PERIODS',
          category: 'GRADING_SIEE',
          title: 'Periodos Académicos y Ventanas ABAC',
          status: periodWarnings.length > 0 ? 'WARNING' : 'READY',
          required: true,
          metricLabel: `${targetPeriods.length}/${expectedPeriodsCount} periodos · ${Math.round(totalPeriodWeight)}% · ${openPeriodsCount} abierto(s)`,
          summary:
            periodWarnings.length === 0
              ? `Calendario completo de ${targetPeriods.length} periodos con ventanas ABAC y ponderación del 100%.`
              : `Periodos creados en ${targetYear.yearCode} con ajustes pendientes antes de calificar.`,
          details: periodWarnings,
          progressPct: periodWarnings.length === 0 ? 100 : Math.min(90, pct),
          actionLabel: periodWarnings.length === 0 ? 'Ver Periodos' : 'Configurar Periodos',
          targetSection: 'GRADING_PERIODS',
        });
      }
    }

    // -------------------------------------------------------------------------
    // CATEGORÍA 4: MATRÍCULAS, PROMOCIÓN Y OPERACIÓN
    // -------------------------------------------------------------------------

    // 4.1 Requisitos de Matrícula y Regla de Promoción
    {
      const promotionMeta = getPromotionRuleMeta(institutionalSettings.promotionRuleType);
      const reqLevels = new Set(activeRequirements.map((r) => r.educationLevel));
      const hasTodosReq = reqLevels.has('TODOS');
      const uncoveredLevels = Array.from(offeredEducationLevels).filter(
        (lvl) => !hasTodosReq && !reqLevels.has(lvl),
      );

      if (activeEnrollmentStatusesCount < 2) {
        checks.push({
          key: 'ENROLLMENT_REQUIREMENTS_AND_RULES',
          category: 'ENROLLMENT_OPERATIONS',
          title: 'Requisitos de Matrícula y Promoción',
          status: 'MISSING',
          required: true,
          metricLabel: `${activeEnrollmentStatusesCount} estados activos`,
          summary: 'Faltan estados de matrícula activos (Inscrito / Matriculado) en el catálogo.',
          details: ['Verifica el catálogo de estados de matrícula y requisitos documentales.'],
          progressPct: 0,
          actionLabel: 'Configurar Requisitos',
          targetSection: 'ENROLLMENT_REQUIREMENTS',
        });
      } else if (activeRequirements.length === 0 || uncoveredLevels.length > 0) {
        const details: string[] = [];
        if (activeRequirements.length === 0) {
          details.push('No hay requisitos documentales activos para el checklist de matrícula.');
        } else if (uncoveredLevels.length > 0) {
          details.push(
            `Niveles ofertados sin requisitos configurados: ${uncoveredLevels
              .map((l) => READINESS_EDUCATION_LEVEL_LABELS[l] ?? l)
              .join(', ')}`,
          );
        }
        checks.push({
          key: 'ENROLLMENT_REQUIREMENTS_AND_RULES',
          category: 'ENROLLMENT_OPERATIONS',
          title: 'Requisitos de Matrícula y Promoción',
          status: 'WARNING',
          required: false,
          metricLabel: `${activeRequirements.length} requisitos · ${promotionMeta.shortLabel}`,
          summary: `Regla de promoción "${promotionMeta.shortLabel}" activa; revisa requisitos documentales por nivel.`,
          details,
          progressPct: activeRequirements.length === 0 ? 40 : 75,
          actionLabel: 'Configurar Requisitos',
          targetSection: 'ENROLLMENT_REQUIREMENTS',
        });
      } else {
        checks.push({
          key: 'ENROLLMENT_REQUIREMENTS_AND_RULES',
          category: 'ENROLLMENT_OPERATIONS',
          title: 'Requisitos de Matrícula y Promoción',
          status: 'READY',
          required: false,
          metricLabel: `${activeRequirements.length} requisitos · ${promotionMeta.shortLabel}`,
          summary: `Requisitos documentales activos y regla de promoción "${promotionMeta.shortLabel}" listos.`,
          details: [],
          progressPct: 100,
          actionLabel: 'Ver Requisitos',
          targetSection: 'ENROLLMENT_REQUIREMENTS',
        });
      }
    }

    // 4.2 Continuidad, Promoción y Matrículas del Año
    {
      const statusCountMap = new Map<string, number>();
      for (const row of targetEnrollmentStatusGroups) {
        statusCountMap.set(row.status, row._count._all);
      }
      const inscritoCount = statusCountMap.get('INSCRITO') ?? 0;
      const matriculadoCount = statusCountMap.get('MATRICULADO') ?? 0;
      const totalActiveFlow = inscritoCount + matriculadoCount;

      const details: string[] = [];
      if (pendingPromotionFromCurrentCount > 0 && currentYear) {
        details.push(
          `${pendingPromotionFromCurrentCount.toLocaleString('es-CO')} estudiante(s) del año vigente ${currentYear.yearCode} aún pendientes de promoción/continuidad hacia ${targetYear?.yearCode ?? ''}.`,
        );
      }
      if (inscritoCount > 0) {
        details.push(
          `${inscritoCount.toLocaleString('es-CO')} estudiante(s) en estado INSCRITO pendientes de formalizar matrícula.`,
        );
      }
      if (missingPrimaryGuardianCount > 0) {
        details.push(
          `${missingPrimaryGuardianCount.toLocaleString('es-CO')} estudiante(s) sin acudiente principal asignado.`,
        );
      }

      const isVigente = targetYear?.status === 'VIGENTE';
      let status: ReadinessItemStatus;
      let summary: string;

      if (!targetYear) {
        status = 'MISSING';
        summary = 'Sin año lectivo seleccionado para consultar matrículas.';
      } else if (isVigente) {
        if (matriculadoCount === 0) {
          status = 'MISSING';
          summary = `El año vigente ${targetYear.yearCode} no registra estudiantes en estado MATRICULADO.`;
        } else if (details.length > 0) {
          status = 'WARNING';
          summary = `${matriculadoCount.toLocaleString('es-CO')} matriculados activos con pendientes por completar.`;
        } else {
          status = 'READY';
          summary = `${matriculadoCount.toLocaleString('es-CO')} estudiantes matriculados con acudiente principal al día.`;
        }
      } else {
        // Año EN INSCRIPCIÓN (o histórico)
        if (totalActiveFlow === 0) {
          status = 'WARNING';
          summary = `Aún no hay estudiantes inscritos ni matriculados en ${targetYear.yearCode}.`;
        } else if (details.length > 0) {
          status = 'WARNING';
          summary = `Proceso de continuidad/matrícula en curso para ${targetYear.yearCode}.`;
        } else {
          status = 'READY';
          summary = `${matriculadoCount.toLocaleString('es-CO')} estudiantes formalizados en ${targetYear.yearCode} sin pendientes.`;
        }
      }

      const targetSection =
        pendingPromotionFromCurrentCount > 0 && targetYear?.status === 'INSCRIPCION'
          ? 'ENROLLMENT_PROMOTION'
          : inscritoCount > 0 && admissionsEnabled
            ? 'ENROLLMENT_INSCRIPTIONS'
            : 'ENROLLMENT_MATRICULAS';

      const actionLabel =
        targetSection === 'ENROLLMENT_PROMOTION'
          ? 'Ir a Promoción'
          : targetSection === 'ENROLLMENT_INSCRIPTIONS'
            ? 'Ver Inscritos'
            : 'Ir a Matrículas';

      checks.push({
        key: 'PROMOTION_AND_ENROLLMENTS',
        category: 'ENROLLMENT_OPERATIONS',
        title: 'Promoción, Continuidad y Matrículas',
        status,
        required: Boolean(isVigente),
        metricLabel: `${matriculadoCount.toLocaleString('es-CO')} mat. · ${inscritoCount.toLocaleString('es-CO')} insc.`,
        summary,
        details,
        progressPct:
          totalActiveFlow > 0
            ? Math.round((matriculadoCount / totalActiveFlow) * 100)
            : 0,
        actionLabel,
        targetSection,
        targetTab: targetSection === 'ENROLLMENT_INSCRIPTIONS' ? 'LIST' : undefined,
      });
    }

    // 4.3 Convocatoria e Inscripciones Web (si módulo admissions está activo)
    if (admissionsEnabled) {
      const windowStatusLabels: Record<string, string> = {
        OPEN: 'Abierta',
        NOT_OPEN_YET: 'Programada',
        CLOSED: 'Cerrada',
        DISABLED: 'Desactivada',
      };
      const winLabel = windowStatusLabels[admissionsWindow.status] ?? admissionsWindow.status;
      const publicRegActive = Boolean(
        publicRegistrationModuleEnabled && accessConfig?.allowPublicRegistration,
      );
      const isInscriptionTarget = targetYear?.status === 'INSCRIPCION';
      const details: string[] = [];
      if (isInscriptionTarget && !publicRegistrationModuleEnabled) {
        details.push('El módulo de registro público está apagado en Módulos del Colegio.');
      } else if (isInscriptionTarget && !accessConfig?.allowPublicRegistration) {
        details.push('El registro público está apagado en Configuración de Acceso.');
      }
      if (isInscriptionTarget && !admissionsWindow.isOpen) {
        details.push(
          admissionsWindow.reasonMessage ||
            'La ventana de convocatoria web no está abierta actualmente.',
        );
      }
      if (pendingWebRequestsCount > 0) {
        details.push(
          `${pendingWebRequestsCount} solicitud(es) web en estado PENDIENTE esperando revisión.`,
        );
      }

      const isWarning = details.length > 0;
      const targetSection =
        pendingWebRequestsCount > 0
          ? 'ENROLLMENT_INSCRIPTIONS'
          : isInscriptionTarget && !publicRegActive && publicRegistrationModuleEnabled
            ? 'ACCESS'
            : 'ACADEMIC_PUBLIC_ADMISSIONS';

      checks.push({
        key: 'PUBLIC_ADMISSIONS_PORTAL',
        category: 'ENROLLMENT_OPERATIONS',
        title: 'Convocatoria e Inscripciones Web',
        status: isWarning ? 'WARNING' : 'READY',
        required: false,
        metricLabel: `Ventana ${winLabel} · ${pendingWebRequestsCount} pendientes`,
        summary:
          !isWarning
            ? 'Portal público de inscripciones habilitado y sin solicitudes atrasadas.'
            : pendingWebRequestsCount > 0
              ? `Hay ${pendingWebRequestsCount} solicitud(es) web por revisar y aprobar.`
              : !publicRegActive
                ? 'Habilita el registro público si deseas recibir solicitudes web de aspirantes.'
                : 'Activa o programa las fechas de convocatoria web si recibirás aspirantes en línea.',
        details,
        progressPct: isWarning ? 50 : 100,
        actionLabel:
          pendingWebRequestsCount > 0
            ? 'Revisar Solicitudes'
            : targetSection === 'ACCESS'
              ? 'Configurar Acceso'
              : 'Configurar Web',
        targetSection,
        targetTab: pendingWebRequestsCount > 0 ? 'WEB_REQUESTS' : undefined,
      });
    }

    // 4.4 Plantillas Documentales PDF y Correo SMTP
    {
      const configuredKinds = new Set(documentTemplateConfigs.map((t) => t.documentKind));
      const essentialKinds = ['FICHA_MATRICULA', 'BOLETIN_PERIODO', 'CERTIFICADO_ESTUDIO'];
      const missingKinds = essentialKinds.filter((k) => !configuredKinds.has(k));

      const tenantSmtpReady = Boolean(
        tenantSmtpConfig?.useCustomSmtp &&
          (tenantSmtpConfig.host?.trim() || tenantSmtpConfig.oauthConnectedEmail?.trim()),
      );
      const platformSmtpReady = Boolean(
        platformSmtpConfig?.isEnabled &&
          (platformSmtpConfig.host?.trim() || platformSmtpConfig.oauthConnectedEmail?.trim()),
      );
      const envSmtpReady = Boolean(process.env.SMTP_HOST?.trim());
      const smtpReady = tenantSmtpReady || platformSmtpReady || envSmtpReady;
      const smtpSource = tenantSmtpReady
        ? 'Propio del colegio'
        : platformSmtpReady
          ? 'Global plataforma'
          : envSmtpReady
            ? 'Respaldo servidor'
            : 'Sin configurar';

      const details: string[] = [];
      if (missingKinds.length > 0) {
        details.push(`Plantillas PDF por revisar: ${missingKinds.join(', ')}`);
      }
      if (!smtpReady) {
        details.push(
          'No hay servidor SMTP ni Google OAuth configurado para envío de códigos OTP y notificaciones.',
        );
      }

      checks.push({
        key: 'TEMPLATES_AND_SMTP',
        category: 'ENROLLMENT_OPERATIONS',
        title: 'Plantillas PDF y Correo SMTP',
        status: details.length === 0 ? 'READY' : 'WARNING',
        required: false,
        metricLabel: `${configuredKinds.size} plantillas · SMTP: ${smtpSource}`,
        summary:
          details.length === 0
            ? 'Plantillas documentales PDF con QR y envío de correo electrónico listos para operar.'
            : 'Revisa las plantillas PDF o la conexión de correo SMTP para notificaciones y OTP.',
        details,
        progressPct: details.length === 0 ? 100 : 50,
        actionLabel: !smtpReady ? 'Configurar SMTP' : 'Ver Plantillas PDF',
        targetSection: !smtpReady ? 'CONFIG_SMTP' : 'REPORTS_TEMPLATES',
      });
    }

    // Resumen global y por categoría
    const requiredItems = checks.filter((c) => c.required);
    const requiredScoreSum = requiredItems.reduce(
      (acc, c) => acc + (c.status === 'READY' ? 1 : c.status === 'WARNING' ? 0.5 : 0),
      0,
    );
    const readinessPct =
      requiredItems.length > 0
        ? Math.round((requiredScoreSum / requiredItems.length) * 100)
        : 100;

    const readyCount = checks.filter((c) => c.status === 'READY').length;
    const warningCount = checks.filter((c) => c.status === 'WARNING').length;
    const missingCount = checks.filter((c) => c.status === 'MISSING').length;
    const optionalCount = checks.filter((c) => c.status === 'OPTIONAL').length;
    const missingRequiredCount = requiredItems.filter((c) => c.status === 'MISSING').length;
    const canStartYear = missingRequiredCount === 0;

    const statusLabel =
      missingRequiredCount > 0
        ? 'Requiere configuración inicial'
        : warningCount > 0
          ? 'En preparación (con observaciones)'
          : 'Listo para iniciar';

    const categories = READINESS_CATEGORIES_META.map((cat) => {
      const catChecks = checks.filter((c) => c.category === cat.key);
      return {
        ...cat,
        readyCount: catChecks.filter((c) => c.status === 'READY').length,
        warningCount: catChecks.filter((c) => c.status === 'WARNING').length,
        missingCount: catChecks.filter((c) => c.status === 'MISSING').length,
        optionalCount: catChecks.filter((c) => c.status === 'OPTIONAL').length,
        totalCount: catChecks.length,
      };
    });

    return {
      targetYear: targetYear
        ? {
            id: targetYear.id,
            yearCode: targetYear.yearCode,
            name: targetYear.name,
            status: targetYear.status,
            startsAt: targetYear.startsAt.toISOString(),
            endsAt: targetYear.endsAt.toISOString(),
          }
        : null,
      hasInscriptionYear: Boolean(inscriptionYear),
      currentYear: currentYear
        ? { id: currentYear.id, yearCode: currentYear.yearCode, name: currentYear.name }
        : null,
      inscriptionYear: inscriptionYear
        ? { id: inscriptionYear.id, yearCode: inscriptionYear.yearCode, name: inscriptionYear.name }
        : null,
      gradingProfile,
      gradingProfileName: gradingProfileMeta.shortName,
      admissionsEnabled,
      summary: {
        readinessPct,
        totalChecks: checks.length,
        requiredChecks: requiredItems.length,
        readyCount,
        warningCount,
        missingCount,
        optionalCount,
        missingRequiredCount,
        canStartYear,
        statusLabel,
      },
      categories,
      checks,
      generatedAt: new Date().toISOString(),
    };
  }

  async createAcademicYear(
    dto: AcademicYearCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicYear.findUnique({ where: { yearCode: dto.yearCode } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un año lectivo registrado para el código ${dto.yearCode}.`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const activeYears = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const currentYear = activeYears.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? null;
      const existingInscription = activeYears.find((y) => y.status === 'INSCRIPCION') ?? null;
      const maxExistingYear = activeYears[0] ?? null; // ordenado desc por yearCode

      let targetStatus: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO';
      if (activeYears.length === 0) {
        targetStatus = 'VIGENTE';
      } else if (dto.status) {
        targetStatus = dto.status;
      } else if (dto.isCurrent === true) {
        targetStatus = 'VIGENTE';
      } else if (dto.isClosed === true) {
        targetStatus = 'FINALIZADO';
      } else if (currentYear && dto.yearCode > currentYear.yearCode) {
        targetStatus = 'INSCRIPCION';
      } else if (currentYear && dto.yearCode < currentYear.yearCode) {
        targetStatus = 'FINALIZADO';
      } else {
        targetStatus = 'INSCRIPCION';
      }

      if (targetStatus === 'INSCRIPCION') {
        if (maxExistingYear && dto.yearCode < maxExistingYear.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El estado EN INSCRIPCIÓN solo está permitido para el mayor año lectivo (actualmente existe ${maxExistingYear.yearCode}).`,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: 'yearCode',
                message: `Debe ser mayor o igual al mayor año registrado (${maxExistingYear.yearCode}).`,
              },
            ],
          );
        }
        if (currentYear && dto.yearCode <= currentYear.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Un año lectivo en estado EN INSCRIPCIÓN debe ser posterior al año vigente actual (${currentYear.yearCode}).`,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: 'yearCode',
                message: `Debe ser mayor al año vigente (${currentYear.yearCode}).`,
              },
            ],
          );
        }
        if (existingInscription) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            `Ya existe el año ${existingInscription.yearCode} en estado EN INSCRIPCIÓN. Pásalo a Vigente o finalízalo antes de aperturar otro.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      if (targetStatus === 'VIGENTE') {
        await tx.academicYear.updateMany({
          where: {
            deletedAt: null,
            OR: [{ status: 'VIGENTE' }, { isCurrent: true }, { yearCode: { lt: dto.yearCode } }],
          },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
        await tx.academicYear.updateMany({
          where: {
            deletedAt: null,
            status: 'INSCRIPCION',
            yearCode: { lte: dto.yearCode },
          },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
      }

      const isCurrent = targetStatus === 'VIGENTE';
      const isClosed = targetStatus === 'FINALIZADO';

      if (existing && existing.deletedAt) {
        return tx.academicYear.update({
          where: { id: existing.id },
          data: {
            name: dto.name,
            startsAt: new Date(dto.startsAt),
            endsAt: new Date(dto.endsAt),
            status: targetStatus,
            isCurrent,
            isClosed,
            deletedAt: null,
          },
        });
      }

      return tx.academicYear.create({
        data: {
          yearCode: dto.yearCode,
          name: dto.name,
          startsAt: new Date(dto.startsAt),
          endsAt: new Date(dto.endsAt),
          status: targetStatus,
          isCurrent,
          isClosed,
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_CREATED',
      entityType: 'ACADEMIC_YEAR',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    let clonedGroupsCount = 0;
    let clonedPeriodsCount = 0;

    if (
      created.status !== 'FINALIZADO' &&
      !created.isClosed &&
      dto.cloneGroupsFromYearId &&
      dto.cloneGroupsFromYearId !== created.id
    ) {
      const cloned = await this.cloneGroupsFromYear(
        {
          sourceAcademicYearId: dto.cloneGroupsFromYearId,
          targetAcademicYearId: created.id,
          copyHomeroomTeachers: Boolean(dto.copyHomeroomTeachers),
          copyCoordinators: dto.copyCoordinators ?? true,
        },
        actor,
        meta,
      );
      clonedGroupsCount = cloned.createdCount;
    }

    if (
      created.status !== 'FINALIZADO' &&
      !created.isClosed &&
      dto.clonePeriodsFromYearId &&
      dto.clonePeriodsFromYearId !== created.id
    ) {
      const sourceYear = await prisma.academicYear.findFirst({
        where: { id: dto.clonePeriodsFromYearId, deletedAt: null },
        select: { id: true, yearCode: true },
      });
      if (sourceYear) {
        const yearShift = created.yearCode - sourceYear.yearCode;
        const shiftDateYears = (dt: Date) => {
          const next = new Date(dt.getTime());
          next.setUTCFullYear(next.getUTCFullYear() + yearShift);
          return next;
        };
        const sourcePeriods = await prisma.academicPeriod.findMany({
          where: { academicYearId: sourceYear.id },
          orderBy: { periodNumber: 'asc' },
        });
        for (const p of sourcePeriods) {
          const dupPeriod = await prisma.academicPeriod.findUnique({
            where: {
              academicYearId_periodNumber: {
                academicYearId: created.id,
                periodNumber: p.periodNumber,
              },
            },
            select: { id: true },
          });
          if (dupPeriod) continue;
          await prisma.academicPeriod.create({
            data: {
              academicYearId: created.id,
              periodNumber: p.periodNumber,
              name: p.name,
              weightPct: p.weightPct,
              startsAt: shiftDateYears(p.startsAt),
              endsAt: shiftDateYears(p.endsAt),
              gradeEntryOpensAt: shiftDateYears(p.gradeEntryOpensAt),
              gradeEntryClosesAt: shiftDateYears(p.gradeEntryClosesAt),
              status: 'UPCOMING',
              closedAt: null,
            },
          });
          clonedPeriodsCount += 1;
        }
      }
    }

    return {
      ...created,
      clonedGroupsCount,
      clonedPeriodsCount,
    };
  }

  async updateAcademicYear(
    id: string,
    dto: AcademicYearUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.academicYear.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextYearCode = dto.yearCode ?? current.yearCode;
    if (dto.yearCode !== undefined && dto.yearCode !== current.yearCode) {
      const dup = await prisma.academicYear.findFirst({
        where: { yearCode: dto.yearCode, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro año lectivo con el código ${dto.yearCode}.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const nextStartsAt = dto.startsAt ? new Date(dto.startsAt) : current.startsAt;
    const nextEndsAt = dto.endsAt ? new Date(dto.endsAt) : current.endsAt;
    if (nextEndsAt.getTime() <= nextStartsAt.getTime()) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de finalización debe ser posterior a la fecha de inicio.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'endsAt', message: 'La fecha de finalización debe ser posterior a la fecha de inicio.' }],
      );
    }

    let nextStatus: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO' = current.status;
    if (dto.status) {
      nextStatus = dto.status;
    } else if (dto.isCurrent === true) {
      nextStatus = 'VIGENTE';
    } else if (dto.isClosed === true) {
      nextStatus = 'FINALIZADO';
    } else if (dto.isClosed === false && current.status === 'FINALIZADO') {
      nextStatus = 'INSCRIPCION';
    }

    if (current.status === 'INSCRIPCION' && nextStatus === 'FINALIZADO') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Un año en estado EN INSCRIPCIÓN aún no ha cursado vigencia y no puede pasar directamente a FINALIZADO. Si no lo necesitas, elimínalo (si no tiene datos) o pásalo a VIGENTE.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const allActive = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const maxYearCode = Math.max(
        nextYearCode,
        ...allActive.filter((y) => y.id !== id).map((y) => y.yearCode),
      );
      const otherCurrent =
        allActive.find((y) => y.id !== id && (y.status === 'VIGENTE' || y.isCurrent)) ?? null;

      if ((current.status === 'VIGENTE' || current.isCurrent) && nextStatus === 'FINALIZADO') {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Para finalizar el año lectivo VIGENTE utiliza la acción "Finalizar" en el directorio (requiere tener aperturado el siguiente año en estado EN INSCRIPCIÓN).',
          HttpStatus.BAD_REQUEST,
        );
      }

      if (nextStatus === 'INSCRIPCION') {
        if (nextYearCode < maxYearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El estado EN INSCRIPCIÓN solo está permitido para el mayor año lectivo (${maxYearCode}).`,
            HttpStatus.BAD_REQUEST,
          );
        }
        if (otherCurrent && nextYearCode <= otherCurrent.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Solo un año posterior al vigente actual (${otherCurrent.yearCode}) puede estar en estado EN INSCRIPCIÓN.`,
            HttpStatus.BAD_REQUEST,
          );
        }
        if ((current.status === 'VIGENTE' || current.isCurrent) && !otherCurrent) {
          const prevYear = allActive.find((y) => y.id !== id && y.yearCode < nextYearCode) ?? null;
          if (!prevYear) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              'No puedes pasar el único año lectivo a EN INSCRIPCIÓN sin otro año anterior que asuma como VIGENTE.',
              HttpStatus.BAD_REQUEST,
            );
          }
          await tx.academicYear.update({
            where: { id: prevYear.id },
            data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
          });
        }
        const otherIns = allActive.find((y) => y.id !== id && y.status === 'INSCRIPCION');
        if (otherIns) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            `Ya existe el año ${otherIns.yearCode} en estado EN INSCRIPCIÓN. Pásalo a Vigente o reactiva otro año primero.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      if (nextStatus === 'VIGENTE' && current.status !== 'VIGENTE') {
        const prevVigente = otherCurrent;
        // Cualquier año anterior al nuevo vigente queda FINALIZADO
        await tx.academicYear.updateMany({
          where: {
            deletedAt: null,
            id: { not: id },
            OR: [{ yearCode: { lt: nextYearCode } }, { status: 'VIGENTE' }, { isCurrent: true }],
          },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
        // Si se reactiva un año anterior y el año mayor era el vigente anterior, el mayor pasa automáticamente a INSCRIPCION
        if (
          prevVigente &&
          prevVigente.yearCode > nextYearCode &&
          prevVigente.yearCode === maxYearCode
        ) {
          await tx.academicYear.updateMany({
            where: { deletedAt: null, status: 'INSCRIPCION', id: { not: prevVigente.id } },
            data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
          });
          await tx.academicYear.update({
            where: { id: prevVigente.id },
            data: { status: 'INSCRIPCION', isCurrent: false, isClosed: false },
          });
        }
      }

      return tx.academicYear.update({
        where: { id },
        data: {
          ...(dto.yearCode !== undefined ? { yearCode: nextYearCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
          ...(dto.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
          status: nextStatus,
          isCurrent: nextStatus === 'VIGENTE',
          isClosed: nextStatus === 'FINALIZADO',
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_UPDATED',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async setAcademicYearInscription(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const result = await prisma.$transaction(async (tx) => {
      const allActive = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const maxYear = allActive[0] ?? null;
      if (!maxYear || target.yearCode < maxYear.yearCode) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El estado EN INSCRIPCIÓN solo está permitido para el mayor año lectivo (${maxYear?.yearCode ?? target.yearCode}).`,
          HttpStatus.BAD_REQUEST,
        );
      }

      let restoredVigente: { id: string; yearCode: number; name: string } | null = null;
      if (target.status === 'VIGENTE' || target.isCurrent) {
        const prevYear = allActive.find((y) => y.id !== id && y.yearCode < target.yearCode) ?? null;
        if (!prevYear) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'No puedes pasar el único año lectivo a EN INSCRIPCIÓN porque la institución quedaría sin un año VIGENTE.',
            HttpStatus.BAD_REQUEST,
          );
        }
        await tx.academicYear.update({
          where: { id: prevYear.id },
          data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
        });
        restoredVigente = { id: prevYear.id, yearCode: prevYear.yearCode, name: prevYear.name };
      } else {
        const currentYear =
          allActive.find((y) => y.id !== id && (y.status === 'VIGENTE' || y.isCurrent)) ?? null;
        if (currentYear && target.yearCode <= currentYear.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Solo un año posterior al año vigente actual (${currentYear.yearCode}) puede habilitarse en estado EN INSCRIPCIÓN.`,
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      await tx.academicYear.updateMany({
        where: { deletedAt: null, id: { not: id }, status: 'INSCRIPCION' },
        data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
      });

      const updated = await tx.academicYear.update({
        where: { id },
        data: { status: 'INSCRIPCION', isCurrent: false, isClosed: false },
      });

      return { updated, restoredVigente };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_SET_INSCRIPTION',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { status: target.status },
      after: {
        id: result.updated.id,
        yearCode: result.updated.yearCode,
        status: result.updated.status,
        restoredVigente: result.restoredVigente,
      },
    });

    return {
      ...result.updated,
      restoredVigente: result.restoredVigente,
    };
  }

  async setCurrentAcademicYear(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const result = await prisma.$transaction(async (tx) => {
      const allActive = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const maxYear = allActive[0] ?? null;
      const prevVigente =
        allActive.find((y) => y.id !== id && (y.status === 'VIGENTE' || y.isCurrent)) ?? null;

      // Cualquier vigente anterior y años anteriores al nuevo vigente pasan a FINALIZADO
      await tx.academicYear.updateMany({
        where: {
          deletedAt: null,
          id: { not: id },
          OR: [{ status: 'VIGENTE' }, { isCurrent: true }, { yearCode: { lt: target.yearCode } }],
        },
        data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
      });

      // Si se reactiva un año anterior (ej. 2026) y el mayor año (ej. 2027) estaba VIGENTE, el mayor vuelve automáticamente a INSCRIPCION
      let movedToInscription: { id: string; yearCode: number; name: string } | null = null;
      if (
        prevVigente &&
        maxYear &&
        prevVigente.id === maxYear.id &&
        prevVigente.yearCode > target.yearCode
      ) {
        await tx.academicYear.updateMany({
          where: { deletedAt: null, status: 'INSCRIPCION', id: { not: prevVigente.id } },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
        await tx.academicYear.update({
          where: { id: prevVigente.id },
          data: { status: 'INSCRIPCION', isCurrent: false, isClosed: false },
        });
        movedToInscription = {
          id: prevVigente.id,
          yearCode: prevVigente.yearCode,
          name: prevVigente.name,
        };
      }

      const updated = await tx.academicYear.update({
        where: { id },
        data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
      });

      return { updated, movedToInscription };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_SET_CURRENT',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        id: result.updated.id,
        yearCode: result.updated.yearCode,
        name: result.updated.name,
        status: result.updated.status,
        movedToInscription: result.movedToInscription,
      },
    });

    return {
      ...result.updated,
      movedToInscription: result.movedToInscription,
    };
  }

  async finalizeAcademicYear(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (target.status !== 'VIGENTE' && !target.isCurrent) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La opción Finalizar aplica únicamente al año lectivo VIGENTE actual (un año en Inscripción aún no ha iniciado y un año Finalizado ya se encuentra cerrado).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const nextInscription = await tx.academicYear.findFirst({
        where: {
          deletedAt: null,
          id: { not: id },
          status: 'INSCRIPCION',
          yearCode: { gt: target.yearCode },
        },
        orderBy: { yearCode: 'asc' },
      });

      if (!nextInscription) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `Antes de finalizar el año vigente (${target.yearCode}), apertura primero el siguiente año lectivo (${target.yearCode + 1}) en estado EN INSCRIPCIÓN para que asuma como nuevo año vigente sin dejar la institución sin vigencia activa.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      // Finalizar el vigente actual (y cualquier año previo abierto) y promover automáticamente el año EN INSCRIPCIÓN a VIGENTE
      await tx.academicYear.updateMany({
        where: {
          deletedAt: null,
          id: { not: nextInscription.id },
          OR: [{ id }, { status: 'VIGENTE' }, { isCurrent: true }, { yearCode: { lt: nextInscription.yearCode } }],
        },
        data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
      });

      const finalized = await tx.academicYear.findUniqueOrThrow({ where: { id } });
      const promoted = await tx.academicYear.update({
        where: { id: nextInscription.id },
        data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
      });

      return { finalized, promoted };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_FINALIZED',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { status: target.status },
      after: {
        finalizedYear: {
          id: result.finalized.id,
          yearCode: result.finalized.yearCode,
          status: result.finalized.status,
        },
        promotedToCurrentYear: {
          id: result.promoted.id,
          yearCode: result.promoted.yearCode,
          name: result.promoted.name,
          status: result.promoted.status,
        },
      },
    });

    return {
      ...result.finalized,
      promotedYear: {
        id: result.promoted.id,
        yearCode: result.promoted.yearCode,
        name: result.promoted.name,
        status: result.promoted.status,
      },
    };
  }

  async deleteAcademicYear(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (target.isCurrent) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No puedes archivar el año lectivo vigente.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [groupsCount, enrollmentsCount] = await Promise.all([
      prisma.academicGroup.count({ where: { academicYearId: id, deletedAt: null } }),
      prisma.enrollment.count({ where: { academicYearId: id, deletedAt: null } }),
    ]);

    if (groupsCount > 0 || enrollmentsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año lectivo tiene ${groupsCount} grupo(s) y ${enrollmentsCount} matrícula(s). Ciérralo en lugar de eliminarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.academicYear.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'FINALIZADO', isCurrent: false, isClosed: true },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_DELETED',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 2. JORNADAS (aca_jornadas)
  // ===========================================================================

  async listShifts(onlyActive = false) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const shifts = await prisma.shift.findMany({
      where: onlyActive ? { isActive: true } : undefined,
      include: {
        _count: {
          select: { groups: { where: { deletedAt: null } } },
        },
      },
    });
    return shifts.sort(compareSimatShifts);
  }

  async createShift(dto: ShiftCreateInput, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const dup = await prisma.shift.findUnique({ where: { code: dto.code } });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una jornada con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created = await prisma.shift.create({
      data: {
        code: dto.code,
        name: dto.name,
        simatCode: dto.simatCode || null,
        startsTime: dto.startsTime || null,
        endsTime: dto.endsTime || null,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SHIFT_CREATED',
      entityType: 'SHIFT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateShift(
    id: string,
    dto: ShiftUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.shift.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Jornada no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.shift.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra jornada con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.shift.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.simatCode !== undefined ? { simatCode: dto.simatCode || null } : {}),
        ...(dto.startsTime !== undefined ? { startsTime: dto.startsTime || null } : {}),
        ...(dto.endsTime !== undefined ? { endsTime: dto.endsTime || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SHIFT_UPDATED',
      entityType: 'SHIFT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteShift(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.shift.findUnique({ where: { id } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Jornada no encontrada.', HttpStatus.NOT_FOUND);
    }

    const groupsCount = await prisma.academicGroup.count({ where: { shiftId: id, deletedAt: null } });
    if (groupsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La jornada tiene ${groupsCount} grupo(s) asociados. Desactívala en lugar de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.shift.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SHIFT_DELETED',
      entityType: 'SHIFT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 3. GRADOS / CLEI (aca_grados)
  // ===========================================================================

  async listGrades(onlyActive = false) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const grades = await prisma.gradeLevel.findMany({
      where: {
        deletedAt: null,
        ...(onlyActive ? { isActive: true } : {}),
      },
      include: {
        _count: {
          select: {
            groups: { where: { deletedAt: null } },
            curriculumPlans: true,
          },
        },
      },
    });
    return grades.sort(compareSimatGrades);
  }

  async createGrade(
    dto: GradeLevelCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeLevel.findUnique({ where: { code: dto.code } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un grado/CLEI con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created =
      existing && existing.deletedAt
        ? await prisma.gradeLevel.update({
            where: { id: existing.id },
            data: {
              name: dto.name,
              simatGradeCode: dto.simatGradeCode || null,
              educationLevel: dto.educationLevel,
              educationMode: dto.educationMode,
              mediaCharacter: dto.mediaCharacter,
              specialtyCode: dto.specialtyCode || null,
              methodologyCode: dto.methodologyCode || null,
              sortOrder: dto.sortOrder,
              isActive: dto.isActive ?? true,
              deletedAt: null,
            },
          })
        : await prisma.gradeLevel.create({
            data: {
              code: dto.code,
              name: dto.name,
              simatGradeCode: dto.simatGradeCode || null,
              educationLevel: dto.educationLevel,
              educationMode: dto.educationMode,
              mediaCharacter: dto.mediaCharacter,
              specialtyCode: dto.specialtyCode || null,
              methodologyCode: dto.methodologyCode || null,
              sortOrder: dto.sortOrder,
              isActive: dto.isActive ?? true,
            },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_LEVEL_CREATED',
      entityType: 'GRADE_LEVEL',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateGrade(
    id: string,
    dto: GradeLevelUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.gradeLevel.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grado / CLEI no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.gradeLevel.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro grado con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.gradeLevel.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.simatGradeCode !== undefined ? { simatGradeCode: dto.simatGradeCode || null } : {}),
        ...(dto.educationLevel !== undefined ? { educationLevel: dto.educationLevel } : {}),
        ...(dto.educationMode !== undefined ? { educationMode: dto.educationMode } : {}),
        ...(dto.mediaCharacter !== undefined ? { mediaCharacter: dto.mediaCharacter } : {}),
        ...(dto.specialtyCode !== undefined ? { specialtyCode: dto.specialtyCode || null } : {}),
        ...(dto.methodologyCode !== undefined ? { methodologyCode: dto.methodologyCode || null } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_LEVEL_UPDATED',
      entityType: 'GRADE_LEVEL',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteGrade(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.gradeLevel.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grado / CLEI no encontrado.', HttpStatus.NOT_FOUND);
    }

    const [groupsCount, plansCount] = await Promise.all([
      prisma.academicGroup.count({ where: { gradeLevelId: id, deletedAt: null } }),
      prisma.curriculumPlan.count({ where: { gradeLevelId: id } }),
    ]);

    if (groupsCount > 0 || plansCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El grado tiene ${groupsCount} grupo(s) y ${plansCount} registro(s) de malla curricular. Desactívalo en lugar de eliminarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.gradeLevel.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_LEVEL_DELETED',
      entityType: 'GRADE_LEVEL',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 3.5 CATÁLOGO MAESTRO DE GRUPOS (aca_catalogo_grupos)
  // ===========================================================================

  async listGroupCatalog(onlyActive = false) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [items, groupCounts] = await Promise.all([
      prisma.groupCatalog.findMany({
        where: onlyActive ? { isActive: true } : undefined,
      }),
      prisma.academicGroup.groupBy({
        by: ['code'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    const countByCode = new Map<string, number>();
    for (const row of groupCounts) {
      countByCode.set(row.code.trim().toUpperCase(), row._count._all);
    }

    return items
      .sort(compareGroupCatalogItems)
      .map((item) => ({
        ...item,
        _count: {
          groups: countByCode.get(item.code.trim().toUpperCase()) ?? 0,
        },
      }));
  }

  async createGroupCatalog(
    dto: GroupCatalogCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const code = dto.code.trim().toUpperCase();
    const dup = await prisma.groupCatalog.findUnique({ where: { code } });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un grupo en el catálogo con el código "${code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${code}" ya está registrado.` }],
      );
    }

    const created = await prisma.groupCatalog.create({
      data: {
        code,
        name: dto.name?.trim() || null,
        sortOrder: dto.sortOrder ?? 0,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_CATALOG_CREATED',
      entityType: 'GROUP_CATALOG',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return { ...created, _count: { groups: 0 } };
  }

  async updateGroupCatalog(
    id: string,
    dto: GroupCatalogUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.groupCatalog.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo del catálogo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextCode = dto.code !== undefined ? dto.code.trim().toUpperCase() : current.code;
    const nextName = dto.name !== undefined ? dto.name?.trim() || null : current.name;
    const codeChanged = nextCode !== current.code;

    if (codeChanged) {
      const dup = await prisma.groupCatalog.findFirst({
        where: { code: nextCode, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro grupo en el catálogo con el código SIMAT "${nextCode}".`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: `El código "${nextCode}" ya está registrado.` }],
        );
      }
    }

    const { updated, propagatedGroupsCount } = await prisma.$transaction(async (tx) => {
      let updatedGroups = 0;

      if (codeChanged) {
        const linkedGroups = await tx.academicGroup.findMany({
          where: { code: current.code },
          select: {
            id: true,
            academicYearId: true,
            campusId: true,
            shiftId: true,
            gradeLevelId: true,
            deletedAt: true,
          },
        });

        if (linkedGroups.length > 0) {
          const existingTargetGroups = await tx.academicGroup.findMany({
            where: { code: nextCode },
            select: {
              id: true,
              academicYearId: true,
              campusId: true,
              shiftId: true,
              gradeLevelId: true,
              deletedAt: true,
              _count: {
                select: {
                  enrollments: true,
                  attendanceRecords: true,
                  teacherAssignments: true,
                },
              },
            },
          });

          const targetByTuple = new Map(
            existingTargetGroups.map((g) => [
              `${g.academicYearId}|${g.campusId}|${g.shiftId}|${g.gradeLevelId}`,
              g,
            ]),
          );

          for (const grp of linkedGroups) {
            const tupleKey = `${grp.academicYearId}|${grp.campusId}|${grp.shiftId}|${grp.gradeLevelId}`;
            const collision = targetByTuple.get(tupleKey);
            if (!collision) continue;

            if (!collision.deletedAt) {
              throw new DomainException(
                ErrorCode.CONFLICT,
                `No se puede cambiar el código "${current.code}" a "${nextCode}" porque ya existe un grupo ofertado con el código "${nextCode}" en el mismo año, sede, jornada y grado.`,
                HttpStatus.CONFLICT,
                [{ field: 'code', message: `El código "${nextCode}" colisiona con un grupo ofertado existente.` }],
              );
            }

            // Si la colisión es con un registro eliminado sin dependencias, limpiarlo para permitir el renombrado
            const hasDeps =
              collision._count.enrollments > 0 ||
              collision._count.attendanceRecords > 0 ||
              collision._count.teacherAssignments > 0;
            if (hasDeps) {
              throw new DomainException(
                ErrorCode.CONFLICT,
                `No se puede cambiar el código "${current.code}" a "${nextCode}" porque existe un registro histórico con el código "${nextCode}" en la misma combinación académica.`,
                HttpStatus.CONFLICT,
                [{ field: 'code', message: `Existe un registro histórico con código "${nextCode}".` }],
              );
            }
            await tx.academicGroup.delete({ where: { id: collision.id } });
          }

          const renameRes = await tx.academicGroup.updateMany({
            where: { code: current.code },
            data: {
              code: nextCode,
              ...(dto.syncGroupNames && dto.name !== undefined ? { name: nextName } : {}),
            },
          });
          updatedGroups = renameRes.count;
        }
      } else if (dto.syncGroupNames && dto.name !== undefined) {
        const nameRes = await tx.academicGroup.updateMany({
          where: { code: current.code, deletedAt: null },
          data: { name: nextName },
        });
        updatedGroups = nameRes.count;
      }

      const saved = await tx.groupCatalog.update({
        where: { id },
        data: {
          ...(dto.code !== undefined ? { code: nextCode } : {}),
          ...(dto.name !== undefined ? { name: nextName } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      return { updated: saved, propagatedGroupsCount: updatedGroups };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_CATALOG_UPDATED',
      entityType: 'GROUP_CATALOG',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: { ...updated, propagatedGroupsCount },
    });

    const groupsCount = await prisma.academicGroup.count({
      where: { code: updated.code, deletedAt: null },
    });

    return { ...updated, propagatedGroupsCount, _count: { groups: groupsCount } };
  }

  async deleteGroupCatalog(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.groupCatalog.findUnique({ where: { id } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo del catálogo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const groupsCount = await prisma.academicGroup.count({
      where: { code: target.code, deletedAt: null },
    });
    if (groupsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El grupo "${target.code}" está asociado a ${groupsCount} grupo(s) ofertado(s). Desactívalo en lugar de eliminarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.groupCatalog.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_CATALOG_DELETED',
      entityType: 'GROUP_CATALOG',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 4. GRUPOS ACADÉMICOS Y CONTROL DE CUPOS (aca_grupos — SELECT ... FOR UPDATE)
  // ===========================================================================

  async listGroups(
    filters: {
      academicYearId?: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      onlyActive?: boolean;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, filters.academicYearId, 'ANY'),
    ]);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar grupos de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (coordinatorGroupIds !== null && coordinatorGroupIds.length === 0) {
      return [];
    }

    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();
    const inactiveCodeSet = new Set(inactiveCatalogCodes.map((c) => c.trim().toUpperCase()));

    const groups = await prisma.academicGroup.findMany({
      where: {
        deletedAt: null,
        ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
        ...(filters.onlyActive
          ? {
              isActive: true,
              campus: { isActive: true, deletedAt: null },
              shift: { isActive: true },
              gradeLevel: { isActive: true, deletedAt: null },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
            }
          : {}),
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.campusId
          ? { campusId: filters.campusId }
          : allowedCampuses !== null
            ? { campusId: { in: allowedCampuses } }
            : {}),
        ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
        ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
      },
      orderBy: [
        { academicYear: { yearCode: 'desc' } },
        { gradeLevel: { sortOrder: 'asc' } },
        { code: 'asc' },
      ],
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
        },
        campus: { select: { id: true, code: true, name: true, isMain: true, isActive: true } },
        shift: { select: { id: true, code: true, name: true, simatCode: true, isActive: true } },
        gradeLevel: {
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            sortOrder: true,
            educationLevel: true,
            educationMode: true,
            isActive: true,
          },
        },
        homeroomTeacher: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
        _count: {
          select: {
            teacherAssignments: { where: { isActive: true } },
            enrollments: { where: { deletedAt: null } },
            attendanceRecords: true,
          },
        },
        enrollments: {
          where: { deletedAt: null, status: { in: ['INSCRITO', 'MATRICULADO'] } },
          select: { status: true },
        },
      },
    });

    return groups
      .sort(compareSimatGroups)
      .map((g) => {
        const inscribedCount = g.enrollments.filter((e) => e.status === 'INSCRITO').length;
        const matriculatedCount = g.enrollments.filter((e) => e.status === 'MATRICULADO').length;
        const totalEnrollmentsCount = g._count.enrollments;
        const deleteReasons: string[] = [];
        if (totalEnrollmentsCount > 0) {
          deleteReasons.push(`${totalEnrollmentsCount} estudiante(s) registrado(s)`);
        }
        if (g._count.attendanceRecords > 0) {
          deleteReasons.push(`${g._count.attendanceRecords} registro(s) de asistencia`);
        }
        if (g._count.teacherAssignments > 0) {
          deleteReasons.push(`${g._count.teacherAssignments} carga(s) docente(s) activa(s)`);
        }
        const canDelete = deleteReasons.length === 0;
        const deleteBlockReason =
          deleteReasons.length > 0 ? `Protegido: tiene ${deleteReasons.join(', ')}.` : null;
        const catalogActive = !inactiveCodeSet.has(g.code.trim().toUpperCase());
        const isEffectivelyActive =
          g.isActive && g.campus.isActive && g.shift.isActive && g.gradeLevel.isActive && catalogActive;
        const { enrollments: _ignoredEnrollments, ...rest } = g;
        return {
          ...rest,
          catalogActive,
          isEffectivelyActive,
          inscribedCount,
          matriculatedCount,
          totalEnrollmentsCount,
          canDelete,
          deleteBlockReason,
          availableSeats: Math.max(0, g.maxCapacity - g.enrolledCount),
          occupancyPct: g.maxCapacity > 0 ? Math.min(100, Math.round((g.enrolledCount / g.maxCapacity) * 100)) : 0,
        };
      });
  }

  async getOfferStats(
    filters: {
      academicYearId?: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
      onlyActive?: boolean;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const groups = await this.listGroups({ ...filters, onlyActive: filters.onlyActive ?? true }, actor);

    const byGradeMap = new Map<
      string,
      {
        gradeLevelId: string;
        gradeCode: string;
        gradeName: string;
        simatGradeCode: string | null;
        sortOrder: number;
        educationLevel: string;
        groupsCount: number;
        maxCapacity: number;
        enrolledCount: number;
        inscribedCount: number;
        availableSeats: number;
        occupancyPct: number;
      }
    >();

    for (const g of groups) {
      const existing = byGradeMap.get(g.gradeLevelId);
      if (existing) {
        existing.groupsCount += 1;
        existing.maxCapacity += g.maxCapacity;
        existing.enrolledCount += g.enrolledCount;
        existing.inscribedCount += g.inscribedCount;
      } else {
        byGradeMap.set(g.gradeLevelId, {
          gradeLevelId: g.gradeLevelId,
          gradeCode: g.gradeLevel.code,
          gradeName: g.gradeLevel.name,
          simatGradeCode: g.gradeLevel.simatGradeCode ?? null,
          sortOrder: g.gradeLevel.sortOrder,
          educationLevel: g.gradeLevel.educationLevel,
          groupsCount: 1,
          maxCapacity: g.maxCapacity,
          enrolledCount: g.enrolledCount,
          inscribedCount: g.inscribedCount,
          availableSeats: 0,
          occupancyPct: 0,
        });
      }
    }

    const byGrade = Array.from(byGradeMap.values())
      .sort((a, b) =>
        compareSimatGrades(
          {
            simatGradeCode: a.simatGradeCode,
            sortOrder: a.sortOrder,
            code: a.gradeCode,
            name: a.gradeName,
          },
          {
            simatGradeCode: b.simatGradeCode,
            sortOrder: b.sortOrder,
            code: b.gradeCode,
            name: b.gradeName,
          },
        ),
      )
      .map((row) => ({
        ...row,
        availableSeats: Math.max(0, row.maxCapacity - row.enrolledCount),
        occupancyPct:
          row.maxCapacity > 0 ? Math.min(100, Math.round((row.enrolledCount / row.maxCapacity) * 100)) : 0,
      }));

    const totals = groups.reduce(
      (acc, g) => {
        acc.groupsCount += 1;
        acc.maxCapacity += g.maxCapacity;
        acc.enrolledCount += g.enrolledCount;
        acc.inscribedCount += g.inscribedCount;
        return acc;
      },
      { groupsCount: 0, maxCapacity: 0, enrolledCount: 0, inscribedCount: 0 },
    );

    return {
      totals: {
        ...totals,
        availableSeats: Math.max(0, totals.maxCapacity - totals.enrolledCount),
        occupancyPct:
          totals.maxCapacity > 0
            ? Math.min(100, Math.round((totals.enrolledCount / totals.maxCapacity) * 100))
            : 0,
      },
      byGrade,
      byGroup: groups.map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        academicYearId: g.academicYearId,
        campusId: g.campusId,
        campusName: g.campus.name,
        shiftId: g.shiftId,
        shiftName: g.shift.name,
        gradeLevelId: g.gradeLevelId,
        gradeCode: g.gradeLevel.code,
        gradeName: g.gradeLevel.name,
        homeroomTeacherId: g.homeroomTeacherId,
        homeroomTeacherName: g.homeroomTeacher
          ? `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`.trim()
          : null,
        maxCapacity: g.maxCapacity,
        enrolledCount: g.enrolledCount,
        inscribedCount: g.inscribedCount,
        totalEnrollmentsCount: g.totalEnrollmentsCount,
        availableSeats: g.availableSeats,
        occupancyPct: g.occupancyPct,
        canDelete: g.canDelete,
        isActive: g.isActive,
      })),
    };
  }

  async createGroup(
    dto: AcademicGroupCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.abacService.assertCampusAccess(actor.sub, dto.campusId);

    const [year, campus, shift, grade] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
      prisma.campus.findFirst({ where: { id: dto.campusId, deletedAt: null, isActive: true } }),
      prisma.shift.findFirst({ where: { id: dto.shiftId, isActive: true } }),
      prisma.gradeLevel.findFirst({ where: { id: dto.gradeLevelId, deletedAt: null, isActive: true } }),
    ]);

    if (!year) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El año lectivo no existe.', HttpStatus.BAD_REQUEST);
    }
    if (year.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${year.name} se encuentra cerrado y no admite nuevos grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!campus) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'La sede educativa no existe o está inactiva.', HttpStatus.BAD_REQUEST);
    }
    if (!shift) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'La jornada no existe o está inactiva.', HttpStatus.BAD_REQUEST);
    }
    if (!grade) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El grado/CLEI no existe o está inactivo.', HttpStatus.BAD_REQUEST);
    }

    const normalizedCode = dto.code.trim().toUpperCase();
    const catalogEntry = await prisma.groupCatalog.findUnique({ where: { code: normalizedCode } });
    if (catalogEntry && !catalogEntry.isActive) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El grupo "${normalizedCode}" se encuentra inactivo en el Catálogo de Grupos. Actívalo primero en Configuración → Catálogo de Grupos.`,
        HttpStatus.BAD_REQUEST,
        [{ field: 'code', message: `El grupo "${normalizedCode}" está inactivo en el catálogo.` }],
      );
    }

    if (dto.homeroomTeacherId) {
      const teacher = await prisma.teacherProfile.findFirst({
        where: { id: dto.homeroomTeacherId, deletedAt: null, isActive: true },
      });
      if (!teacher) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El docente director de grupo seleccionado no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const existingSameTuple = await prisma.academicGroup.findUnique({
      where: {
        academicYearId_campusId_shiftId_gradeLevelId_code: {
          academicYearId: dto.academicYearId,
          campusId: dto.campusId,
          shiftId: dto.shiftId,
          gradeLevelId: dto.gradeLevelId,
          code: dto.code,
        },
      },
    });
    if (existingSameTuple && !existingSameTuple.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe el grupo "${dto.code}" para ese año, sede, jornada y grado.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El grupo "${dto.code}" ya existe en esa combinación.` }],
      );
    }

    const normalizedName =
      dto.name !== undefined ? dto.name?.trim() || null : catalogEntry?.name?.trim() || null;

    const created = existingSameTuple?.deletedAt
      ? await prisma.academicGroup.update({
          where: { id: existingSameTuple.id },
          data: {
            name: normalizedName,
            homeroomTeacherId: dto.homeroomTeacherId || null,
            maxCapacity: dto.maxCapacity,
            isActive: dto.isActive ?? true,
            deletedAt: null,
          },
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
            homeroomTeacher: {
              include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
            },
          },
        })
      : await prisma.academicGroup.create({
          data: {
            academicYearId: dto.academicYearId,
            campusId: dto.campusId,
            shiftId: dto.shiftId,
            gradeLevelId: dto.gradeLevelId,
            code: dto.code,
            name: normalizedName,
            homeroomTeacherId: dto.homeroomTeacherId || null,
            maxCapacity: dto.maxCapacity,
            enrolledCount: 0,
            isActive: dto.isActive ?? true,
          },
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
            homeroomTeacher: {
              include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
            },
          },
        });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_CREATED',
      entityType: 'ACADEMIC_GROUP',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return {
      ...created,
      availableSeats: created.maxCapacity,
      occupancyPct: 0,
    };
  }

  async updateGroup(
    id: string,
    dto: AcademicGroupUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicGroup.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, existing.campusId);
    if (dto.campusId && dto.campusId !== existing.campusId) {
      await this.abacService.assertCampusAccess(actor.sub, dto.campusId);
      const nextCampus = await prisma.campus.findFirst({
        where: { id: dto.campusId, deletedAt: null, isActive: true },
      });
      if (!nextCampus) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La sede seleccionada no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'campusId', message: 'Selecciona una sede activa.' }],
        );
      }
    }
    if (dto.shiftId && dto.shiftId !== existing.shiftId) {
      const nextShift = await prisma.shift.findFirst({
        where: { id: dto.shiftId, isActive: true },
      });
      if (!nextShift) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La jornada seleccionada no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'shiftId', message: 'Selecciona una jornada activa.' }],
        );
      }
    }
    if (dto.gradeLevelId && dto.gradeLevelId !== existing.gradeLevelId) {
      const nextGrade = await prisma.gradeLevel.findFirst({
        where: { id: dto.gradeLevelId, deletedAt: null, isActive: true },
      });
      if (!nextGrade) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grado/CLEI seleccionado no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'gradeLevelId', message: 'Selecciona un grado activo.' }],
        );
      }
    }
    if (dto.code && dto.code.trim().toUpperCase() !== existing.code.trim().toUpperCase()) {
      const catEntry = await prisma.groupCatalog.findUnique({
        where: { code: dto.code.trim().toUpperCase() },
      });
      if (catEntry && !catEntry.isActive) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El grupo "${dto.code}" está inactivo en el Catálogo de Grupos.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'code', message: 'Selecciona un grupo activo del catálogo.' }],
        );
      }
    }

    if (dto.homeroomTeacherId) {
      const teacher = await prisma.teacherProfile.findFirst({
        where: { id: dto.homeroomTeacherId, deletedAt: null, isActive: true },
      });
      if (!teacher) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El docente director de grupo no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const instSettings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );

    const updated = await prisma.$transaction(async (tx) => {
      // Bloqueo pesimista sobre la fila del grupo para validar cambios de cupo máximo de forma atómica
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; max_capacity: number; enrolled_count: number }>
      >`SELECT id, max_capacity, enrolled_count FROM aca_grupos WHERE id = ${id} FOR UPDATE`;

      const locked = lockedRows[0];
      if (!locked) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
      }

      if (
        instSettings.enforceGroupCapacity &&
        dto.maxCapacity !== undefined &&
        dto.maxCapacity < Number(locked.enrolled_count)
      ) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `No puedes reducir el cupo máximo a ${dto.maxCapacity} porque actualmente hay ${locked.enrolled_count} estudiante(s) matriculados o inscritos.`,
          HttpStatus.CONFLICT,
          [
            {
              field: 'maxCapacity',
              message: `Debe ser mayor o igual a ${locked.enrolled_count} (cupos ocupados).`,
            },
          ],
        );
      }

      return tx.academicGroup.update({
        where: { id },
        data: {
          ...(dto.academicYearId !== undefined ? { academicYearId: dto.academicYearId } : {}),
          ...(dto.campusId !== undefined ? { campusId: dto.campusId } : {}),
          ...(dto.shiftId !== undefined ? { shiftId: dto.shiftId } : {}),
          ...(dto.gradeLevelId !== undefined ? { gradeLevelId: dto.gradeLevelId } : {}),
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.name !== undefined ? { name: dto.name?.trim() || null } : {}),
          ...(dto.homeroomTeacherId !== undefined ? { homeroomTeacherId: dto.homeroomTeacherId || null } : {}),
          ...(dto.maxCapacity !== undefined ? { maxCapacity: dto.maxCapacity } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true } },
          gradeLevel: { select: { id: true, code: true, name: true } },
          homeroomTeacher: {
            include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
          },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_UPDATED',
      entityType: 'ACADEMIC_GROUP',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
      after: updated,
    });

    return {
      ...updated,
      availableSeats: Math.max(0, updated.maxCapacity - updated.enrolledCount),
      occupancyPct:
        updated.maxCapacity > 0
          ? Math.min(100, Math.round((updated.enrolledCount / updated.maxCapacity) * 100))
          : 0,
    };
  }

  async recalculateGroupCapacity(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicGroup.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, existing.campusId);

    const synced = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${id} FOR UPDATE`;
      const activeCount = await tx.enrollment.count({
        where: {
          academicGroupId: id,
          deletedAt: null,
          status: 'MATRICULADO',
        },
      });
      return tx.academicGroup.update({
        where: { id },
        data: { enrolledCount: activeCount },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_CAPACITY_SYNCED',
      entityType: 'ACADEMIC_GROUP',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { enrolledCount: existing.enrolledCount },
      after: { enrolledCount: synced.enrolledCount, maxCapacity: synced.maxCapacity },
    });

    return {
      ...synced,
      availableSeats: Math.max(0, synced.maxCapacity - synced.enrolledCount),
    };
  }

  async deleteGroup(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicGroup.findUnique({
      where: { id },
      include: { gradeLevel: { select: { name: true } } },
    });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, target.campusId);

    const targetLabel = formatAcademicGroupLabel(target);

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${id} FOR UPDATE`;

      const [activeEnrollments, allEnrollments, attendanceCount, activeTeacherAssignments, allTeacherAssignments] =
        await Promise.all([
          tx.enrollment.count({ where: { academicGroupId: id, deletedAt: null } }),
          tx.enrollment.count({ where: { academicGroupId: id } }),
          tx.attendanceRecord.count({ where: { academicGroupId: id } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id, isActive: true } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id } }),
        ]);

      if (activeEnrollments > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El grupo ${targetLabel} tiene ${activeEnrollments} estudiante(s) registrado(s). No se puede eliminar mientras existan estudiantes en el grupo.`,
          HttpStatus.CONFLICT,
        );
      }
      if (attendanceCount > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El grupo ${targetLabel} tiene ${attendanceCount} registro(s) históricos de asistencia. Desactívalo en lugar de eliminarlo.`,
          HttpStatus.CONFLICT,
        );
      }
      if (activeTeacherAssignments > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El grupo ${targetLabel} tiene ${activeTeacherAssignments} carga(s) docente(s) activa(s). Retira primero la asignación docente antes de eliminarlo.`,
          HttpStatus.CONFLICT,
        );
      }

      if (allEnrollments === 0 && allTeacherAssignments === 0) {
        await tx.academicGroup.delete({ where: { id } });
      } else {
        await tx.academicGroup.update({
          where: { id },
          data: { deletedAt: new Date(), isActive: false },
        });
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_DELETED',
      entityType: 'ACADEMIC_GROUP',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async bulkGenerateGroups(
    dto: AcademicGroupBulkGenerateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    for (const campusId of dto.campusIds) {
      await this.abacService.assertCampusAccess(actor.sub, campusId);
    }

    const [year, campuses, shifts, grades] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
      prisma.campus.findMany({ where: { id: { in: dto.campusIds }, deletedAt: null, isActive: true } }),
      prisma.shift.findMany({ where: { id: { in: dto.shiftIds }, isActive: true } }),
      prisma.gradeLevel.findMany({
        where: { id: { in: dto.gradeLevelIds }, deletedAt: null, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
    ]);

    if (!year) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Año lectivo no encontrado.', HttpStatus.BAD_REQUEST);
    }
    if (year.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${year.name} está cerrado y no permite generar nuevos grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (campuses.length === 0 || shifts.length === 0 || grades.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Verifica que las sedes, jornadas y grados seleccionados se encuentren activos.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const uniqueCodes = Array.from(new Set(dto.groupCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)));
    const catalogEntries = await prisma.groupCatalog.findMany({
      where: { code: { in: uniqueCodes } },
      select: { code: true, name: true, isActive: true },
    });
    const inactiveCodesInRequest = catalogEntries.filter((c) => !c.isActive);
    if (inactiveCodesInRequest.length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `Los siguientes códigos están inactivos en el Catálogo de Grupos: ${inactiveCodesInRequest.map((c) => c.code).join(', ')}.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    const catalogNameByCode = new Map(
      catalogEntries.map((c) => [c.code.trim().toUpperCase(), c.name?.trim() || null]),
    );
    const totalRequested = campuses.length * shifts.length * grades.length * uniqueCodes.length;
    if (totalRequested > 300) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La matriz solicitada genera ${totalRequested} grupos (límite máximo por lote: 300). Divide la operación por sede o jornada.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    let createdCount = 0;
    let reactivatedCount = 0;
    let skippedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const campus of campuses) {
        for (const shift of shifts) {
          for (const grade of grades) {
            for (const code of uniqueCodes) {
              const defaultCatalogName = catalogNameByCode.get(code) ?? null;
              const existing = await tx.academicGroup.findUnique({
                where: {
                  academicYearId_campusId_shiftId_gradeLevelId_code: {
                    academicYearId: year.id,
                    campusId: campus.id,
                    shiftId: shift.id,
                    gradeLevelId: grade.id,
                    code,
                  },
                },
              });

              if (existing && !existing.deletedAt) {
                skippedCount += 1;
                continue;
              }

              if (existing && existing.deletedAt) {
                await tx.academicGroup.update({
                  where: { id: existing.id },
                  data: {
                    name: defaultCatalogName,
                    maxCapacity: dto.maxCapacity,
                    isActive: true,
                    deletedAt: null,
                  },
                });
                reactivatedCount += 1;
              } else {
                await tx.academicGroup.create({
                  data: {
                    academicYearId: year.id,
                    campusId: campus.id,
                    shiftId: shift.id,
                    gradeLevelId: grade.id,
                    code,
                    name: defaultCatalogName,
                    maxCapacity: dto.maxCapacity,
                    enrolledCount: 0,
                    isActive: true,
                  },
                });
                createdCount += 1;
              }
            }
          }
        }
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUPS_BULK_GENERATED',
      entityType: 'ACADEMIC_GROUP',
      entityId: year.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        academicYearId: year.id,
        totalRequested,
        createdCount,
        reactivatedCount,
        skippedCount,
        maxCapacity: dto.maxCapacity,
      },
    });

    return {
      academicYearId: year.id,
      totalRequested,
      createdCount: createdCount + reactivatedCount,
      reactivatedCount,
      skippedCount,
    };
  }

  async cloneGroupsFromYear(
    dto: AcademicGroupCloneYearInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (dto.sourceAcademicYearId === dto.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El año lectivo origen y destino deben ser diferentes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [sourceYear, targetYear] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.sourceAcademicYearId, deletedAt: null } }),
      prisma.academicYear.findFirst({ where: { id: dto.targetAcademicYearId, deletedAt: null } }),
    ]);

    if (!sourceYear || !targetYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo origen o destino no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (targetYear.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año destino ${targetYear.name} está cerrado y no admite nuevos grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.campusIds && dto.campusIds.length > 0) {
      for (const cId of dto.campusIds) {
        await this.abacService.assertCampusAccess(actor.sub, cId);
      }
    }

    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();
    const sourceGroups = await prisma.academicGroup.findMany({
      where: {
        academicYearId: sourceYear.id,
        deletedAt: null,
        isActive: true,
        campus: { isActive: true, deletedAt: null },
        shift: { isActive: true },
        gradeLevel: { isActive: true, deletedAt: null },
        ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
        ...(dto.campusIds && dto.campusIds.length > 0
          ? { campusId: { in: dto.campusIds } }
          : allowedCampuses !== null
            ? { campusId: { in: allowedCampuses } }
            : {}),
      },
      include: {
        homeroomTeacher: { select: { id: true, isActive: true, deletedAt: true } },
        coordinatorAssignments: {
          where: { isActive: true },
          include: {
            user: { select: { id: true, status: true, deletedAt: true } },
          },
        },
      },
    });

    let createdCount = 0;
    let skippedCount = 0;
    let copiedCoordinatorsCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const src of sourceGroups) {
        const existing = await tx.academicGroup.findUnique({
          where: {
            academicYearId_campusId_shiftId_gradeLevelId_code: {
              academicYearId: targetYear.id,
              campusId: src.campusId,
              shiftId: src.shiftId,
              gradeLevelId: src.gradeLevelId,
              code: src.code,
            },
          },
        });

        if (existing && !existing.deletedAt) {
          skippedCount += 1;
          continue;
        }

        const homeroomTeacherId =
          dto.copyHomeroomTeachers && src.homeroomTeacher && src.homeroomTeacher.isActive && !src.homeroomTeacher.deletedAt
            ? src.homeroomTeacher.id
            : null;

        let targetGroupId: string;
        if (existing && existing.deletedAt) {
          const restored = await tx.academicGroup.update({
            where: { id: existing.id },
            data: {
              name: src.name,
              maxCapacity: src.maxCapacity,
              homeroomTeacherId,
              isActive: true,
              deletedAt: null,
            },
          });
          targetGroupId = restored.id;
        } else {
          const created = await tx.academicGroup.create({
            data: {
              academicYearId: targetYear.id,
              campusId: src.campusId,
              shiftId: src.shiftId,
              gradeLevelId: src.gradeLevelId,
              code: src.code,
              name: src.name,
              maxCapacity: src.maxCapacity,
              homeroomTeacherId,
              enrolledCount: 0,
              isActive: true,
            },
          });
          targetGroupId = created.id;
        }
        createdCount += 1;

        if (dto.copyCoordinators !== false && src.coordinatorAssignments.length > 0) {
          for (const ca of src.coordinatorAssignments) {
            if (!ca.user || ca.user.deletedAt || ca.user.status !== 'ACTIVE') continue;
            await tx.groupCoordinatorAssignment.upsert({
              where: {
                academicGroupId_coordinatorType: {
                  academicGroupId: targetGroupId,
                  coordinatorType: ca.coordinatorType,
                },
              },
              update: {
                academicYearId: targetYear.id,
                userId: ca.userId,
                isActive: true,
                notes: ca.notes,
              },
              create: {
                academicYearId: targetYear.id,
                academicGroupId: targetGroupId,
                userId: ca.userId,
                coordinatorType: ca.coordinatorType,
                isActive: true,
                notes: ca.notes,
              },
            });
            copiedCoordinatorsCount += 1;
          }
        }
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUPS_CLONED',
      entityType: 'ACADEMIC_GROUP',
      entityId: targetYear.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        sourceAcademicYearId: sourceYear.id,
        targetAcademicYearId: targetYear.id,
        createdCount,
        skippedCount,
        copyHomeroomTeachers: dto.copyHomeroomTeachers ?? false,
        copyCoordinators: dto.copyCoordinators ?? true,
        copiedCoordinatorsCount,
      },
    });

    return {
      sourceAcademicYearId: sourceYear.id,
      targetAcademicYearId: targetYear.id,
      createdCount,
      skippedCount,
      copiedCoordinatorsCount,
      totalSource: sourceGroups.length,
    };
  }

  async bulkUpdateGroups(
    dto: AcademicGroupBulkUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const sortedItems = [...dto.items].sort((a, b) => a.id.localeCompare(b.id));

    // Validar docentes activos si se envían
    const teacherIds = Array.from(
      new Set(
        sortedItems
          .map((it) => it.homeroomTeacherId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    );
    if (teacherIds.length > 0) {
      const activeTeachers = await prisma.teacherProfile.findMany({
        where: { id: { in: teacherIds }, deletedAt: null, isActive: true },
        select: { id: true },
      });
      const activeSet = new Set(activeTeachers.map((t) => t.id));
      for (const tid of teacherIds) {
        if (!activeSet.has(tid)) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'Uno de los directores de grupo seleccionados no existe o está inactivo.',
            HttpStatus.BAD_REQUEST,
          );
        }
      }
    }

    const cfgBulk = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const instSettingsBulk = resolveInstitutionalSettings(
      cfgBulk?.normativeRulesJson,
      cfgBulk?.normativePresetCode,
    );

    const updatedCount = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const item of sortedItems) {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            campus_id: string;
            code: string;
            name: string | null;
            max_capacity: number;
            enrolled_count: number;
            deleted_at: Date | null;
          }>
        >`SELECT id, campus_id, code, name, max_capacity, enrolled_count, deleted_at FROM aca_grupos WHERE id = ${item.id} FOR UPDATE`;
        const locked = lockedRows[0];
        if (!locked || locked.deleted_at) {
          throw new DomainException(ErrorCode.NOT_FOUND, `Grupo ${item.id} no encontrado.`, HttpStatus.NOT_FOUND);
        }

        await this.abacService.assertCampusAccess(actor.sub, locked.campus_id);

        if (
          instSettingsBulk.enforceGroupCapacity &&
          item.maxCapacity !== undefined &&
          item.maxCapacity < Number(locked.enrolled_count)
        ) {
          throw new DomainException(
            ErrorCode.GROUP_CAPACITY_EXCEEDED,
            `No puedes reducir el cupo de ${formatAcademicGroupShortLabel(locked)} a ${item.maxCapacity} porque tiene ${locked.enrolled_count} estudiante(s) matriculado(s).`,
            HttpStatus.CONFLICT,
          );
        }

        await tx.academicGroup.update({
          where: { id: item.id },
          data: {
            ...(item.maxCapacity !== undefined ? { maxCapacity: item.maxCapacity } : {}),
            ...(item.homeroomTeacherId !== undefined ? { homeroomTeacherId: item.homeroomTeacherId } : {}),
            ...(item.isActive !== undefined ? { isActive: item.isActive } : {}),
          },
        });
        count += 1;
      }
      return count;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUPS_BULK_UPDATED',
      entityType: 'ACADEMIC_GROUP',
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { updatedCount, items: sortedItems },
    });

    return { updatedCount };
  }

  async bulkDeleteGroups(
    dto: AcademicGroupBulkDeleteInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const deletedIds: string[] = [];
    const skipped: Array<{ id: string; name: string; reason: string }> = [];

    for (const id of Array.from(new Set(dto.ids))) {
      const target = await prisma.academicGroup.findUnique({
        where: { id },
        include: { gradeLevel: { select: { name: true } } },
      });
      if (!target || target.deletedAt) {
        skipped.push({ id, name: id, reason: 'Grupo no encontrado o ya eliminado.' });
        continue;
      }
      await this.abacService.assertCampusAccess(actor.sub, target.campusId);

      const targetLabel = formatAcademicGroupLabel(target);

      const blockReason = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${id} FOR UPDATE`;

        const [
          activeEnrollments,
          allEnrollments,
          attendanceCount,
          activeTeacherAssignments,
          allTeacherAssignments,
        ] = await Promise.all([
          tx.enrollment.count({ where: { academicGroupId: id, deletedAt: null } }),
          tx.enrollment.count({ where: { academicGroupId: id } }),
          tx.attendanceRecord.count({ where: { academicGroupId: id } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id, isActive: true } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id } }),
        ]);

        if (activeEnrollments > 0) {
          return `Tiene ${activeEnrollments} estudiante(s) registrado(s).`;
        }
        if (attendanceCount > 0) {
          return `Tiene ${attendanceCount} registro(s) históricos de asistencia.`;
        }
        if (activeTeacherAssignments > 0) {
          return `Tiene ${activeTeacherAssignments} carga(s) docente(s) activa(s).`;
        }

        if (allEnrollments === 0 && allTeacherAssignments === 0) {
          await tx.academicGroup.delete({ where: { id } });
        } else {
          await tx.academicGroup.update({
            where: { id },
            data: { deletedAt: new Date(), isActive: false },
          });
        }
        return null;
      });

      if (blockReason) {
        skipped.push({ id, name: targetLabel, reason: blockReason });
        continue;
      }
      deletedIds.push(id);
    }

    if (deletedIds.length > 0) {
      await this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'ACADEMIC_GROUPS_BULK_DELETED',
        entityType: 'ACADEMIC_GROUP',
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: { deletedIds, skippedCount: skipped.length },
      });
    }

    return {
      deletedCount: deletedIds.length,
      blockedCount: skipped.length,
      deletedIds,
      skipped,
    };
  }

  // ===========================================================================
  // 5. ÁREAS Y ASIGNATURAS (aca_areas, aca_asignaturas)
  // ===========================================================================

  async listAreas() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.area.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { subjects: { where: { deletedAt: null } } },
        },
      },
    });
  }

  async createArea(dto: AreaCreateInput, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.area.findUnique({ where: { code: dto.code } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un área con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created =
      existing && existing.deletedAt
        ? await prisma.area.update({
            where: { id: existing.id },
            data: {
              name: dto.name,
              isMandatory: dto.isMandatory ?? true,
              sortOrder: dto.sortOrder,
              deletedAt: null,
            },
          })
        : await prisma.area.create({
            data: {
              code: dto.code,
              name: dto.name,
              isMandatory: dto.isMandatory ?? true,
              sortOrder: dto.sortOrder,
            },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'AREA_CREATED',
      entityType: 'AREA',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateArea(
    id: string,
    dto: AreaUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.area.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Área académica no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.area.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra área con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.area.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.isMandatory !== undefined ? { isMandatory: dto.isMandatory } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'AREA_UPDATED',
      entityType: 'AREA',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteArea(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.area.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Área académica no encontrada.', HttpStatus.NOT_FOUND);
    }

    const activeSubjects = await prisma.subject.count({ where: { areaId: id, deletedAt: null } });
    if (activeSubjects > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El área tiene ${activeSubjects} asignatura(s) activas. Reasigna o archiva primero sus asignaturas.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.area.update({ where: { id }, data: { deletedAt: new Date() } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'AREA_DELETED',
      entityType: 'AREA',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async listSubjects(areaId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.subject.findMany({
      where: {
        deletedAt: null,
        ...(areaId ? { areaId } : {}),
      },
      orderBy: [{ area: { sortOrder: 'asc' } }, { name: 'asc' }],
      include: {
        area: { select: { id: true, code: true, name: true, isMandatory: true } },
        _count: {
          select: {
            curriculumPlans: true,
            teacherAssignments: { where: { isActive: true } },
          },
        },
      },
    });
  }

  async createSubject(
    dto: SubjectCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const area = await prisma.area.findFirst({ where: { id: dto.areaId, deletedAt: null } });
    if (!area) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El área académica seleccionada no existe.', HttpStatus.BAD_REQUEST);
    }

    const existing = await prisma.subject.findUnique({ where: { code: dto.code } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una asignatura con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created =
      existing && existing.deletedAt
        ? await prisma.subject.update({
            where: { id: existing.id },
            data: {
              areaId: dto.areaId,
              name: dto.name,
              description: dto.description || null,
              isActive: dto.isActive ?? true,
              deletedAt: null,
            },
            include: { area: { select: { id: true, code: true, name: true } } },
          })
        : await prisma.subject.create({
            data: {
              areaId: dto.areaId,
              code: dto.code,
              name: dto.name,
              description: dto.description || null,
              isActive: dto.isActive ?? true,
            },
            include: { area: { select: { id: true, code: true, name: true } } },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SUBJECT_CREATED',
      entityType: 'SUBJECT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateSubject(
    id: string,
    dto: SubjectUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.subject.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignatura no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.subject.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra asignatura con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    if (dto.areaId) {
      const area = await prisma.area.findFirst({ where: { id: dto.areaId, deletedAt: null } });
      if (!area) {
        throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El área académica seleccionada no existe.', HttpStatus.BAD_REQUEST);
      }
    }

    const updated = await prisma.subject.update({
      where: { id },
      data: {
        ...(dto.areaId !== undefined ? { areaId: dto.areaId } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: { area: { select: { id: true, code: true, name: true } } },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SUBJECT_UPDATED',
      entityType: 'SUBJECT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteSubject(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.subject.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignatura no encontrada.', HttpStatus.NOT_FOUND);
    }

    const [plansCount, assignmentsCount] = await Promise.all([
      prisma.curriculumPlan.count({ where: { subjectId: id } }),
      prisma.teacherAssignment.count({ where: { subjectId: id, isActive: true } }),
    ]);

    if (plansCount > 0 || assignmentsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La asignatura está en ${plansCount} malla(s) y ${assignmentsCount} carga(s) docente activa(s). Desactívala en lugar de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.subject.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SUBJECT_DELETED',
      entityType: 'SUBJECT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 6. MALLA CURRICULAR (aca_mallas_curriculares)
  // ===========================================================================

  async listCurriculumPlans(filters: { academicYearId?: string; gradeLevelId?: string }) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plans = await prisma.curriculumPlan.findMany({
      where: {
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
      },
      orderBy: [
        { academicYear: { yearCode: 'desc' } },
        { gradeLevel: { sortOrder: 'asc' } },
        { subject: { area: { sortOrder: 'asc' } } },
        { subject: { name: 'asc' } },
      ],
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
        subject: {
          include: {
            area: { select: { id: true, code: true, name: true, isMandatory: true, sortOrder: true } },
          },
        },
      },
    });

    return plans
      .sort((a, b) => {
        if (a.academicYear.yearCode !== b.academicYear.yearCode) {
          return b.academicYear.yearCode - a.academicYear.yearCode;
        }
        const gradeCmp = compareSimatGrades(a.gradeLevel, b.gradeLevel);
        if (gradeCmp !== 0) return gradeCmp;
        const areaCmp = (a.subject.area.sortOrder ?? 0) - (b.subject.area.sortOrder ?? 0);
        if (areaCmp !== 0) return areaCmp;
        return a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' });
      })
      .map((p) => ({
        ...p,
        areaWeightPct: Number(p.areaWeightPct),
      }));
  }

  async createCurriculumPlan(
    dto: CurriculumPlanCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [year, grade, subject] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
      prisma.gradeLevel.findFirst({ where: { id: dto.gradeLevelId, deletedAt: null, isActive: true } }),
      prisma.subject.findFirst({ where: { id: dto.subjectId, deletedAt: null, isActive: true } }),
    ]);

    if (!year || !grade || !subject) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Verifica que el año lectivo, grado y asignatura existan y estén activos.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const dup = await prisma.curriculumPlan.findUnique({
      where: {
        academicYearId_gradeLevelId_subjectId: {
          academicYearId: dto.academicYearId,
          gradeLevelId: dto.gradeLevelId,
          subjectId: dto.subjectId,
        },
      },
    });

    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La asignatura "${subject.name}" ya está asignada en la malla de ${grade.name} (${year.name}).`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.curriculumPlan.create({
      data: {
        academicYearId: dto.academicYearId,
        gradeLevelId: dto.gradeLevelId,
        subjectId: dto.subjectId,
        weeklyHours: dto.weeklyHours,
        areaWeightPct: dto.areaWeightPct,
        isRequired: dto.isRequired ?? true,
      },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_CREATED',
      entityType: 'CURRICULUM_PLAN',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return { ...created, areaWeightPct: Number(created.areaWeightPct) };
  }

  async updateCurriculumPlan(
    id: string,
    dto: CurriculumPlanUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.curriculumPlan.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Registro de malla curricular no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.curriculumPlan.update({
      where: { id },
      data: {
        ...(dto.weeklyHours !== undefined ? { weeklyHours: dto.weeklyHours } : {}),
        ...(dto.areaWeightPct !== undefined ? { areaWeightPct: dto.areaWeightPct } : {}),
        ...(dto.isRequired !== undefined ? { isRequired: dto.isRequired } : {}),
      },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_UPDATED',
      entityType: 'CURRICULUM_PLAN',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return { ...updated, areaWeightPct: Number(updated.areaWeightPct) };
  }

  async deleteCurriculumPlan(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.curriculumPlan.findUnique({ where: { id } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Registro de malla curricular no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.curriculumPlan.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_DELETED',
      entityType: 'CURRICULUM_PLAN',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async cloneCurriculumPlans(
    dto: CurriculumPlanCloneInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (dto.sourceAcademicYearId === dto.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El año origen y el año destino deben ser diferentes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const sourceRows = await prisma.curriculumPlan.findMany({
      where: {
        academicYearId: dto.sourceAcademicYearId,
        ...(dto.gradeLevelId ? { gradeLevelId: dto.gradeLevelId } : {}),
      },
    });

    if (sourceRows.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontraron asignaturas en la malla del año origen.',
        HttpStatus.NOT_FOUND,
      );
    }

    let createdCount = 0;
    let skippedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const row of sourceRows) {
        const exists = await tx.curriculumPlan.findUnique({
          where: {
            academicYearId_gradeLevelId_subjectId: {
              academicYearId: dto.targetAcademicYearId,
              gradeLevelId: row.gradeLevelId,
              subjectId: row.subjectId,
            },
          },
        });
        if (exists) {
          skippedCount += 1;
          continue;
        }
        await tx.curriculumPlan.create({
          data: {
            academicYearId: dto.targetAcademicYearId,
            gradeLevelId: row.gradeLevelId,
            subjectId: row.subjectId,
            weeklyHours: row.weeklyHours,
            areaWeightPct: row.areaWeightPct,
            isRequired: row.isRequired,
          },
        });
        createdCount += 1;
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_CLONED',
      entityType: 'CURRICULUM_PLAN',
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { ...dto, createdCount, skippedCount },
    });

    return { createdCount, skippedCount, totalSource: sourceRows.length };
  }

  // ===========================================================================
  // 7. DOCENTES (aca_docentes) Y CARGA DOCENTE (aca_carga_docente)
  // ===========================================================================

  async listTeachers() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const teachers = await prisma.teacherProfile.findMany({
      where: { deletedAt: null },
      orderBy: [{ isActive: 'desc' }, { user: { lastName: 'asc' } }],
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            status: true,
          },
        },
        teacherAssignments: {
          where: { isActive: true },
          select: { id: true, weeklyHours: true, academicGroupId: true },
        },
        homeroomGroups: {
          where: { deletedAt: null, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true } },
          },
        },
      },
    });

    return teachers.map((t) => ({
      ...t,
      totalWeeklyHours: t.teacherAssignments.reduce((acc, a) => acc + a.weeklyHours, 0),
      activeAssignmentsCount: t.teacherAssignments.length,
    }));
  }

  async listTeacherCandidateUsers() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existingProfiles = await prisma.teacherProfile.findMany({
      where: { deletedAt: null },
      select: { userId: true },
    });
    const linkedIds = new Set(existingProfiles.map((p) => p.userId));

    const users = await prisma.user.findMany({
      where: { deletedAt: null, status: 'ACTIVE' },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      include: {
        userRoles: { include: { role: { select: { code: true, name: true } } } },
      },
    });

    return users
      .filter((u) => !linkedIds.has(u.id))
      .map((u) => ({
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        roles: u.userRoles.map((ur) => ur.role),
      }));
  }

  async createTeacherProfile(
    dto: TeacherProfileCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const user = await prisma.user.findFirst({ where: { id: dto.userId, deletedAt: null } });
    if (!user) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El usuario seleccionado no existe en la institución.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await prisma.teacherProfile.findUnique({ where: { userId: dto.userId } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Este usuario ya tiene un perfil docente registrado.',
        HttpStatus.CONFLICT,
      );
    }

    if (dto.employeeCode) {
      const codeDup = await prisma.teacherProfile.findFirst({
        where: { employeeCode: dto.employeeCode, ...(existing ? { id: { not: existing.id } } : {}) },
      });
      if (codeDup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El código de empleado "${dto.employeeCode}" ya pertenece a otro docente.`,
          HttpStatus.CONFLICT,
          [{ field: 'employeeCode', message: 'Este código de empleado ya está en uso.' }],
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      // Garantizar que el usuario posea el rol TEACHER si aún no lo tiene
      const teacherRole = await tx.role.findUnique({ where: { code: 'TEACHER' } });
      if (teacherRole) {
        const hasTeacherRole = await tx.userRole.findFirst({
          where: { userId: dto.userId, roleId: teacherRole.id },
        });
        if (!hasTeacherRole) {
          await tx.userRole.create({
            data: { userId: dto.userId, roleId: teacherRole.id, campusId: null },
          });
        }
      }

      if (existing && existing.deletedAt) {
        return tx.teacherProfile.update({
          where: { id: existing.id },
          data: {
            employeeCode: dto.employeeCode || null,
            specialty: dto.specialty || null,
            scalingGrade: dto.scalingGrade || null,
            isActive: dto.isActive ?? true,
            deletedAt: null,
          },
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
          },
        });
      }

      return tx.teacherProfile.create({
        data: {
          userId: dto.userId,
          employeeCode: dto.employeeCode || null,
          specialty: dto.specialty || null,
          scalingGrade: dto.scalingGrade || null,
          isActive: dto.isActive ?? true,
        },
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_PROFILE_CREATED',
      entityType: 'TEACHER_PROFILE',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateTeacherProfile(
    id: string,
    dto: TeacherProfileUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.teacherProfile.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Perfil docente no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.employeeCode && dto.employeeCode !== current.employeeCode) {
      const dup = await prisma.teacherProfile.findFirst({
        where: { employeeCode: dto.employeeCode, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El código de empleado "${dto.employeeCode}" ya está en uso.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.teacherProfile.update({
      where: { id },
      data: {
        ...(dto.employeeCode !== undefined ? { employeeCode: dto.employeeCode || null } : {}),
        ...(dto.specialty !== undefined ? { specialty: dto.specialty || null } : {}),
        ...(dto.scalingGrade !== undefined ? { scalingGrade: dto.scalingGrade || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_PROFILE_UPDATED',
      entityType: 'TEACHER_PROFILE',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteTeacherProfile(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.teacherProfile.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Perfil docente no encontrado.', HttpStatus.NOT_FOUND);
    }

    const activeAssignments = await prisma.teacherAssignment.count({
      where: { teacherId: id, isActive: true },
    });
    if (activeAssignments > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El docente tiene ${activeAssignments} carga(s) académicas activas. Retira o reasigna su carga antes de archivarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.teacherProfile.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_PROFILE_DELETED',
      entityType: 'TEACHER_PROFILE',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async listTeacherAssignments(
    filters: {
      academicYearId?: string;
      teacherId?: string;
      academicGroupId?: string;
      subjectId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        ...(filters.teacherId ? { teacherId: filters.teacherId } : {}),
        ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
        ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        academicGroup: {
          deletedAt: null,
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
          ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
        },
      },
      include: {
        teacher: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
        academicGroup: {
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
          },
        },
        subject: {
          include: {
            area: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    return assignments.sort((a, b) => {
      const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
      if (groupCmp !== 0) return groupCmp;
      return a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' });
    });
  }

  async createTeacherAssignment(
    dto: TeacherAssignmentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();
    const [teacher, group, subject] = await Promise.all([
      prisma.teacherProfile.findFirst({
        where: { id: dto.teacherId, deletedAt: null, isActive: true },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
      prisma.academicGroup.findFirst({
        where: {
          id: dto.academicGroupId,
          deletedAt: null,
          isActive: true,
          campus: { isActive: true, deletedAt: null },
          shift: { isActive: true },
          gradeLevel: { isActive: true, deletedAt: null },
          ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
        },
        include: { gradeLevel: true, academicYear: true },
      }),
      prisma.subject.findFirst({
        where: { id: dto.subjectId, deletedAt: null, isActive: true },
      }),
    ]);

    if (!teacher) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Docente no encontrado o inactivo.', HttpStatus.BAD_REQUEST);
    }
    if (!group) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Grupo académico no encontrado o inactivo.', HttpStatus.BAD_REQUEST);
    }
    await this.abacService.assertCampusAccess(actor.sub, group.campusId);

    if (!subject) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Asignatura no encontrada o inactiva.', HttpStatus.BAD_REQUEST);
    }

    const dup = await prisma.teacherAssignment.findUnique({
      where: {
        academicGroupId_subjectId_teacherId: {
          academicGroupId: dto.academicGroupId,
          subjectId: dto.subjectId,
          teacherId: dto.teacherId,
        },
      },
    });
    const groupLabel = formatAcademicGroupLabel(group);
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El docente ya tiene asignada "${subject.name}" en ${groupLabel}.`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.teacherAssignment.create({
      data: {
        teacherId: dto.teacherId,
        academicGroupId: dto.academicGroupId,
        subjectId: dto.subjectId,
        weeklyHours: dto.weeklyHours,
        isActive: dto.isActive ?? true,
      },
      include: {
        teacher: {
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
        academicGroup: {
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
          },
        },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_ASSIGNMENT_CREATED',
      entityType: 'TEACHER_ASSIGNMENT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    // Alerta SSE en vivo para el docente asignado
    await this.notificationsService
      .notifyUser(teacher.userId, {
        category: 'ACADEMIC_LOAD',
        severity: 'INFO',
        title: `Nueva carga académica asignada (${groupLabel})`,
        message: `Se te asignó ${subject.name} (${dto.weeklyHours} h/sem) en ${groupLabel} (${group.academicYear.name}).`,
        targetUrl: '/docente',
        entityType: 'TEACHER_ASSIGNMENT',
        entityId: created.id,
      })
      .catch(() => {});

    return created;
  }

  async updateTeacherAssignment(
    id: string,
    dto: TeacherAssignmentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.teacherAssignment.findUnique({
      where: { id },
      include: { academicGroup: true },
    });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignación de carga docente no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

    if (dto.teacherId && dto.teacherId !== current.teacherId) {
      const targetTeacher = await prisma.teacherProfile.findFirst({
        where: { id: dto.teacherId, deletedAt: null, isActive: true },
        select: { id: true },
      });
      if (!targetTeacher) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El docente seleccionado no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const duplicate = await prisma.teacherAssignment.findUnique({
        where: {
          academicGroupId_subjectId_teacherId: {
            academicGroupId: current.academicGroupId,
            subjectId: current.subjectId,
            teacherId: dto.teacherId,
          },
        },
        include: { _count: { select: { activities: true, periodGrades: true } } },
      });

      if (duplicate && duplicate.id !== current.id) {
        if (duplicate.isActive) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            'El docente destino ya tiene esta asignatura activa en el mismo grupo.',
            HttpStatus.CONFLICT,
          );
        }
        // Si existe una asignación histórica inactiva del docente destino, migramos sus registros antes de reasignar
        await prisma.$transaction(async (tx) => {
          if (duplicate._count.activities > 0) {
            await tx.gradeActivity.updateMany({
              where: { teacherAssignmentId: duplicate.id },
              data: { teacherAssignmentId: current.id },
            });
          }
          if (duplicate._count.periodGrades > 0) {
            await tx.periodSubjectGrade.updateMany({
              where: { teacherAssignmentId: duplicate.id },
              data: { teacherAssignmentId: current.id },
            });
          }
          await tx.teacherAssignment.delete({ where: { id: duplicate.id } });
        });
      }
    }

    const updated = await prisma.teacherAssignment.update({
      where: { id },
      data: {
        ...(dto.teacherId !== undefined ? { teacherId: dto.teacherId } : {}),
        ...(dto.weeklyHours !== undefined ? { weeklyHours: dto.weeklyHours } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        teacher: {
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
        academicGroup: {
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
          },
        },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_ASSIGNMENT_UPDATED',
      entityType: 'TEACHER_ASSIGNMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteTeacherAssignment(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.teacherAssignment.findUnique({
      where: { id },
      include: {
        academicGroup: true,
        _count: { select: { activities: true, periodGrades: true } },
      },
    });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignación docente no encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, target.academicGroup.campusId);

    if (target._count.activities > 0 || target._count.periodGrades > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Esta asignación ya tiene ${target._count.activities} actividad(es) y ${target._count.periodGrades} calificación(es) registrada(s). Para no perder las notas, cambia de docente en el tablero o desactiva la asignación en lugar de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.teacherAssignment.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_ASSIGNMENT_DELETED',
      entityType: 'TEACHER_ASSIGNMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async batchSaveTeacherAssignments(
    dto: TeacherAssignmentBatchSaveInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    // Deduplicar operaciones por clave canónica (prevalece el último valor enviado)
    const assignmentOpsMap = new Map<
      string,
      { academicGroupId: string; subjectId: string; teacherId: string | null; weeklyHours?: number }
    >();
    for (const item of dto.assignments) {
      assignmentOpsMap.set(`${item.academicGroupId}:${item.subjectId}`, item);
    }
    const assignmentOps = Array.from(assignmentOpsMap.values());

    const homeroomOpsMap = new Map<string, { academicGroupId: string; homeroomTeacherId: string | null }>();
    for (const item of dto.homeroomChanges) {
      homeroomOpsMap.set(item.academicGroupId, item);
    }
    const homeroomOps = Array.from(homeroomOpsMap.values());

    const assignmentGroupIds = Array.from(new Set(assignmentOps.map((a) => a.academicGroupId)));
    const uniqueGroupIds = Array.from(
      new Set([...assignmentGroupIds, ...homeroomOps.map((h) => h.academicGroupId)]),
    );
    const uniqueSubjectIds = Array.from(new Set(assignmentOps.map((a) => a.subjectId)));
    const uniqueTeacherIds = Array.from(
      new Set([
        ...assignmentOps
          .map((a) => a.teacherId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
        ...homeroomOps
          .map((h) => h.homeroomTeacherId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ]),
    );

    // Una sola ronda en paralelo para validar año, permisos ABAC-04, grupos, asignaturas, docentes y malla
    const [academicYear, allowedCampuses, groups, subjects, teachers, curriculumPlans] =
      await Promise.all([
        prisma.academicYear.findFirst({
          where: { id: dto.academicYearId, deletedAt: null },
          select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
        }),
        this.abacService.getUserAllowedCampusIds(actor.sub),
        prisma.academicGroup.findMany({
          where: { id: { in: uniqueGroupIds }, deletedAt: null },
          include: {
            gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true } },
            academicYear: { select: { id: true, yearCode: true, name: true } },
          },
        }),
        uniqueSubjectIds.length > 0
          ? prisma.subject.findMany({
              where: { id: { in: uniqueSubjectIds }, deletedAt: null, isActive: true },
              select: { id: true, name: true, code: true },
            })
          : Promise.resolve([]),
        uniqueTeacherIds.length > 0
          ? prisma.teacherProfile.findMany({
              where: { id: { in: uniqueTeacherIds }, deletedAt: null, isActive: true },
              include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
            })
          : Promise.resolve([]),
        uniqueSubjectIds.length > 0
          ? prisma.curriculumPlan.findMany({
              where: {
                academicYearId: dto.academicYearId,
                subjectId: { in: uniqueSubjectIds },
              },
              select: { gradeLevelId: true, subjectId: true, weeklyHours: true },
            })
          : Promise.resolve([]),
      ]);

    if (!academicYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (resolveAcademicYearStatus(academicYear) === 'FINALIZADO' || academicYear.isClosed) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'No es posible modificar la carga académica de un año lectivo finalizado.',
        HttpStatus.CONFLICT,
      );
    }

    const groupMap = new Map(groups.map((g) => [g.id, g]));
    for (const gid of uniqueGroupIds) {
      const grp = groupMap.get(gid);
      if (!grp || !grp.isActive) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Uno de los grupos seleccionados no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (grp.academicYearId !== academicYear.id) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El grupo ${formatAcademicGroupLabel(grp)} no pertenece al año lectivo ${academicYear.yearCode}.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (allowedCampuses !== null && !allowedCampuses.includes(grp.campusId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
          'No tienes permisos para administrar la carga académica de una de las sedes seleccionadas.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    for (const sid of uniqueSubjectIds) {
      if (!subjectMap.has(sid)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Una de las asignaturas seleccionadas no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const teacherMap = new Map(teachers.map((t) => [t.id, t]));
    for (const tid of uniqueTeacherIds) {
      if (!teacherMap.has(tid)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Uno de los docentes seleccionados no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const planHoursMap = new Map(
      curriculumPlans.map((p) => [`${p.gradeLevelId}:${p.subjectId}`, p.weeklyHours]),
    );

    const notificationAccumulator = new Map<
      string,
      { userId: string; assigned: string[]; reassigned: string[]; homerooms: string[] }
    >();
    const touchNotification = (teacherId: string) => {
      let bucket = notificationAccumulator.get(teacherId);
      if (!bucket) {
        const t = teacherMap.get(teacherId)!;
        bucket = { userId: t.userId, assigned: [], reassigned: [], homerooms: [] };
        notificationAccumulator.set(teacherId, bucket);
      }
      return bucket;
    };

    const effectiveHomeroomUpdates: Array<{
      academicGroupId: string;
      homeroomTeacherId: string | null;
      homeroomTeacher: {
        id: string;
        user: { id: string; email: string; firstName: string; lastName: string };
      } | null;
    }> = [];

    const summary = await prisma.$transaction(async (tx) => {
      let assignedCount = 0;
      let reassignedCount = 0;
      let unassignedCount = 0;
      let deactivatedWithGradesCount = 0;
      let homeroomUpdatedCount = 0;

      // 1 sola consulta para cargar TODAS las asignaciones existentes del lote
      const allExistingRows =
        assignmentOps.length > 0
          ? await tx.teacherAssignment.findMany({
              where: {
                academicGroupId: { in: assignmentGroupIds },
                subjectId: { in: uniqueSubjectIds },
              },
              include: {
                _count: { select: { activities: true, periodGrades: true } },
              },
            })
          : [];

      const existingBySlot = new Map<string, typeof allExistingRows>();
      for (const row of allExistingRows) {
        const k = `${row.academicGroupId}:${row.subjectId}`;
        const list = existingBySlot.get(k);
        if (list) list.push(row);
        else existingBySlot.set(k, [row]);
      }

      const toCreate: Array<{
        teacherId: string;
        academicGroupId: string;
        subjectId: string;
        weeklyHours: number;
        isActive: boolean;
      }> = [];
      const toDeleteIds: string[] = [];
      const toDeactivateIds: string[] = [];
      const bulkSingleUpdates = new Map<
        string,
        { teacherId: string; weeklyHours: number; ids: string[] }
      >();
      const multiRowMergeOps: Array<{
        canonicalId: string;
        secondaryRows: typeof allExistingRows;
        teacherId: string;
        weeklyHours: number;
      }> = [];

      for (const op of assignmentOps) {
        const group = groupMap.get(op.academicGroupId)!;
        const subject = subjectMap.get(op.subjectId)!;
        const groupLabel = formatAcademicGroupLabel(group);
        const existingRows = existingBySlot.get(`${op.academicGroupId}:${op.subjectId}`) ?? [];

        if (op.teacherId === null) {
          for (const row of existingRows) {
            const hasGradesData = row._count.activities > 0 || row._count.periodGrades > 0;
            if (!hasGradesData) {
              toDeleteIds.push(row.id);
              if (row.isActive) unassignedCount += 1;
            } else if (row.isActive) {
              toDeactivateIds.push(row.id);
              unassignedCount += 1;
              deactivatedWithGradesCount += 1;
            }
          }
          continue;
        }

        const activeRows = existingRows.filter((r) => r.isActive);
        const resolvedHours =
          op.weeklyHours ??
          planHoursMap.get(`${group.gradeLevelId}:${op.subjectId}`) ??
          activeRows[0]?.weeklyHours ??
          existingRows[0]?.weeklyHours ??
          1;

        if (
          existingRows.length === 1 &&
          existingRows[0].isActive &&
          existingRows[0].teacherId === op.teacherId
        ) {
          if (existingRows[0].weeklyHours !== resolvedHours) {
            const key = `${op.teacherId}|${resolvedHours}`;
            const bucket = bulkSingleUpdates.get(key) ?? {
              teacherId: op.teacherId,
              weeklyHours: resolvedHours,
              ids: [],
            };
            bucket.ids.push(existingRows[0].id);
            bulkSingleUpdates.set(key, bucket);
          }
          continue;
        }

        if (existingRows.length === 0) {
          toCreate.push({
            teacherId: op.teacherId,
            academicGroupId: op.academicGroupId,
            subjectId: op.subjectId,
            weeklyHours: resolvedHours,
            isActive: true,
          });
          assignedCount += 1;
          touchNotification(op.teacherId).assigned.push(`${subject.name} (${groupLabel})`);
          continue;
        }

        const wasReassign = activeRows.some((r) => r.teacherId !== op.teacherId);
        const wasFreshAssign = activeRows.length === 0;

        if (existingRows.length === 1) {
          const key = `${op.teacherId}|${resolvedHours}`;
          const bucket = bulkSingleUpdates.get(key) ?? {
            teacherId: op.teacherId,
            weeklyHours: resolvedHours,
            ids: [],
          };
          bucket.ids.push(existingRows[0].id);
          bulkSingleUpdates.set(key, bucket);
        } else {
          const sortedCandidates = [...existingRows].sort((a, b) => {
            const dataA = a._count.activities + a._count.periodGrades;
            const dataB = b._count.activities + b._count.periodGrades;
            if (dataB !== dataA) return dataB - dataA;
            if (Number(b.isActive) !== Number(a.isActive)) {
              return Number(b.isActive) - Number(a.isActive);
            }
            const matchA = Number(a.teacherId === op.teacherId);
            const matchB = Number(b.teacherId === op.teacherId);
            return matchB - matchA;
          });
          multiRowMergeOps.push({
            canonicalId: sortedCandidates[0].id,
            secondaryRows: sortedCandidates.slice(1),
            teacherId: op.teacherId,
            weeklyHours: resolvedHours,
          });
        }

        if (wasReassign) {
          reassignedCount += 1;
          touchNotification(op.teacherId).reassigned.push(`${subject.name} (${groupLabel})`);
        } else if (wasFreshAssign) {
          assignedCount += 1;
          touchNotification(op.teacherId).assigned.push(`${subject.name} (${groupLabel})`);
        }
      }

      // Ejecutar escrituras por lote (mínimas consultas SQL dentro de la transacción)
      if (toDeleteIds.length > 0) {
        await tx.teacherAssignment.deleteMany({ where: { id: { in: toDeleteIds } } });
      }
      if (toDeactivateIds.length > 0) {
        await tx.teacherAssignment.updateMany({
          where: { id: { in: toDeactivateIds } },
          data: { isActive: false },
        });
      }
      if (toCreate.length > 0) {
        await tx.teacherAssignment.createMany({ data: toCreate });
      }
      for (const bucket of bulkSingleUpdates.values()) {
        await tx.teacherAssignment.updateMany({
          where: { id: { in: bucket.ids } },
          data: {
            teacherId: bucket.teacherId,
            weeklyHours: bucket.weeklyHours,
            isActive: true,
          },
        });
      }
      for (const mergeOp of multiRowMergeOps) {
        const secActivityIds = mergeOp.secondaryRows
          .filter((s) => s._count.activities > 0)
          .map((s) => s.id);
        const secGradeIds = mergeOp.secondaryRows
          .filter((s) => s._count.periodGrades > 0)
          .map((s) => s.id);
        const secIds = mergeOp.secondaryRows.map((s) => s.id);

        if (secActivityIds.length > 0) {
          await tx.gradeActivity.updateMany({
            where: { teacherAssignmentId: { in: secActivityIds } },
            data: { teacherAssignmentId: mergeOp.canonicalId },
          });
        }
        if (secGradeIds.length > 0) {
          await tx.periodSubjectGrade.updateMany({
            where: { teacherAssignmentId: { in: secGradeIds } },
            data: { teacherAssignmentId: mergeOp.canonicalId },
          });
        }
        await tx.teacherAssignment.deleteMany({ where: { id: { in: secIds } } });
        await tx.teacherAssignment.update({
          where: { id: mergeOp.canonicalId },
          data: {
            teacherId: mergeOp.teacherId,
            weeklyHours: mergeOp.weeklyHours,
            isActive: true,
          },
        });
      }

      // Agrupar cambios de dirección de grupo por docente destino (1 updateMany por docente)
      const homeroomsByTeacher = new Map<string | null, string[]>();
      for (const hOp of homeroomOps) {
        const group = groupMap.get(hOp.academicGroupId)!;
        if (group.homeroomTeacherId === hOp.homeroomTeacherId) continue;

        const list = homeroomsByTeacher.get(hOp.homeroomTeacherId) ?? [];
        list.push(hOp.academicGroupId);
        homeroomsByTeacher.set(hOp.homeroomTeacherId, list);
        homeroomUpdatedCount += 1;

        const targetTeacher = hOp.homeroomTeacherId
          ? teacherMap.get(hOp.homeroomTeacherId) ?? null
          : null;
        effectiveHomeroomUpdates.push({
          academicGroupId: hOp.academicGroupId,
          homeroomTeacherId: hOp.homeroomTeacherId,
          homeroomTeacher: targetTeacher
            ? { id: targetTeacher.id, user: targetTeacher.user }
            : null,
        });

        if (hOp.homeroomTeacherId) {
          touchNotification(hOp.homeroomTeacherId).homerooms.push(formatAcademicGroupLabel(group));
        }
      }

      for (const [targetHomeroomTeacherId, groupIds] of homeroomsByTeacher) {
        await tx.academicGroup.updateMany({
          where: { id: { in: groupIds } },
          data: { homeroomTeacherId: targetHomeroomTeacherId },
        });
      }

      return {
        assignedCount,
        reassignedCount,
        unassignedCount,
        deactivatedWithGradesCount,
        homeroomUpdatedCount,
      };
    });

    // En paralelo: consultar asignaciones actualizadas de los grupos tocados, auditar y emitir alertas SSE
    const notificationPromises: Array<Promise<unknown>> = [];
    for (const [, bucket] of notificationAccumulator) {
      const parts: string[] = [];
      if (bucket.assigned.length > 0) {
        parts.push(`${bucket.assigned.length} asignatura(s) nueva(s)`);
      }
      if (bucket.reassigned.length > 0) {
        parts.push(`${bucket.reassigned.length} asignatura(s) reasignada(s)`);
      }
      if (bucket.homerooms.length > 0) {
        parts.push(`dirección de grupo en ${bucket.homerooms.join(', ')}`);
      }
      if (parts.length === 0) continue;

      notificationPromises.push(
        this.notificationsService
          .notifyUser(bucket.userId, {
            category: 'ACADEMIC_LOAD',
            severity: 'INFO',
            title: `Actualización de carga académica (${academicYear.yearCode})`,
            message: `Se actualizó tu carga en ${academicYear.name}: ${parts.join(' · ')}.`,
            targetUrl: '/docente',
            entityType: 'TEACHER_ASSIGNMENT',
          })
          .catch(() => {}),
      );
    }

    const [updatedAssignments] = await Promise.all([
      assignmentGroupIds.length > 0
        ? prisma.teacherAssignment.findMany({
            where: { academicGroupId: { in: assignmentGroupIds } },
            include: {
              teacher: {
                include: {
                  user: { select: { id: true, email: true, firstName: true, lastName: true } },
                },
              },
              academicGroup: {
                include: {
                  academicYear: { select: { id: true, yearCode: true, name: true } },
                  campus: { select: { id: true, code: true, name: true } },
                  shift: { select: { id: true, code: true, name: true, simatCode: true } },
                  gradeLevel: {
                    select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
                  },
                },
              },
              subject: {
                include: {
                  area: { select: { id: true, code: true, name: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'TEACHER_ASSIGNMENTS_BATCH_SAVED',
        entityType: 'TEACHER_ASSIGNMENT',
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: {
          academicYearId: academicYear.id,
          academicYearCode: academicYear.yearCode,
          ...summary,
          assignmentsProcessed: assignmentOps.length,
          homeroomsProcessed: homeroomOps.length,
        },
      }),
      ...notificationPromises,
    ]);

    return {
      ...summary,
      affectedGroupIds: assignmentGroupIds,
      updatedAssignments,
      homeroomUpdates: effectiveHomeroomUpdates,
    };
  }

  // ===========================================================================
  // 8. PORTAL DOCENTE — MI CARGA ACADÉMICA (ABAC-01)
  // ===========================================================================

  async getMyTeacherLoad(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const teacher = await this.abacService.findTeacherProfileByUserId(actor.sub);
    if (!teacher) {
      return {
        hasProfile: false,
        teacher: null,
        activeYear: null,
        totalWeeklyHours: 0,
        assignments: [],
        homeroomGroups: [],
      };
    }

    const activeYear =
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true },
      })) ??
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null },
        orderBy: { yearCode: 'desc' },
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true },
      }));

    const yearFilter = activeYear ? { academicYearId: activeYear.id } : {};

    const [assignments, homeroomGroups] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacher.id,
          isActive: true,
          academicGroup: { deletedAt: null, isActive: true, ...yearFilter },
        },
        orderBy: [
          { academicGroup: { academicYear: { yearCode: 'desc' } } },
          { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
          { academicGroup: { code: 'asc' } },
        ],
        include: {
          academicGroup: {
            include: {
              academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
            },
          },
          subject: { include: { area: { select: { id: true, code: true, name: true } } } },
        },
      }),
      prisma.academicGroup.findMany({
        where: { homeroomTeacherId: teacher.id, deletedAt: null, isActive: true, ...yearFilter },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true, simatCode: true } },
          gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
        },
      }),
    ]);

    assignments.sort((a, b) => {
      const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
      if (groupCmp !== 0) return groupCmp;
      return a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' });
    });
    homeroomGroups.sort(compareSimatGroups);

    return {
      hasProfile: true,
      teacher,
      activeYear,
      totalWeeklyHours: assignments.reduce((acc, a) => acc + a.weeklyHours, 0),
      assignments,
      homeroomGroups,
    };
  }

  // ===========================================================================
  // 9. ASIGNACIÓN ANUAL DE COORDINADORES POR GRUPO (aca_asignacion_coordinadores)
  // ===========================================================================

  async getCoordinatorsBoard(
    filters: {
      academicYearId?: string;
      campusId?: string;
      shiftId?: string;
      educationLevel?: string;
      gradeLevelId?: string;
      coordinatorType?: CoordinatorTypeCode;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar coordinadores de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [years, campuses, shifts, grades, inactiveCatalogRows, staffUsers] = await Promise.all([
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
        select: {
          id: true,
          yearCode: true,
          name: true,
          status: true,
          isCurrent: true,
          isClosed: true,
        },
      }),
      prisma.campus.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
        },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: {
          id: true,
          code: true,
          name: true,
          isMain: true,
          coordinatorUserId: true,
          coordinatorUser: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              signatureFileId: true,
            },
          },
        },
      }),
      prisma.shift.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, simatCode: true },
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
      prisma.user.findMany({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          userRoles: {
            some: {
              role: {
                code: {
                  in: [
                    'ACADEMIC_COORDINATOR',
                    'DISCIPLINE_COORDINATOR',
                    'RECTOR',
                    'SCHOOL_ADMIN',
                    'TEACHER',
                  ],
                },
              },
            },
          },
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          signatureFileId: true,
          signatureTitle: true,
          userRoles: {
            select: {
              campusId: true,
              role: { select: { code: true, name: true } },
            },
          },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
    ]);

    shifts.sort(compareSimatShifts);
    grades.sort(compareSimatGrades);

    const normalizedYears = years.map((y) => ({
      ...y,
      status: resolveAcademicYearStatus(y),
    }));

    const selectedYear =
      (filters.academicYearId
        ? normalizedYears.find((y) => y.id === filters.academicYearId)
        : null) ??
      normalizedYears.find((y) => y.status === 'VIGENTE') ??
      normalizedYears.find((y) => y.status === 'INSCRIPCION') ??
      normalizedYears[0] ??
      null;

    const inactiveCatalogCodes = inactiveCatalogRows.map((r) => r.code);
    const coordinatorGroupIds = selectedYear
      ? await this.abacService.getCoordinatorScopedGroupIds(actor, selectedYear.id, 'ANY')
      : null;

    const groupsRaw = selectedYear
      ? coordinatorGroupIds !== null && coordinatorGroupIds.length === 0
        ? []
        : await prisma.academicGroup.findMany({
            where: {
              academicYearId: selectedYear.id,
              deletedAt: null,
              isActive: true,
              campus: { deletedAt: null, isActive: true },
              shift: { isActive: true },
              gradeLevel: {
                deletedAt: null,
                isActive: true,
                ...(filters.educationLevel ? { educationLevel: filters.educationLevel } : {}),
              },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
              ...(filters.campusId
                ? { campusId: filters.campusId }
                : allowedCampuses !== null
                  ? { campusId: { in: allowedCampuses } }
                  : {}),
              ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
              ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
              ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
            },
            include: {
              academicYear: {
                select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
              },
              campus: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  isMain: true,
                  coordinatorUserId: true,
                  coordinatorUser: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      email: true,
                      signatureFileId: true,
                    },
                  },
                },
              },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  simatGradeCode: true,
                  educationLevel: true,
                  sortOrder: true,
                },
              },
              homeroomTeacher: {
                include: {
                  user: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      email: true,
                      signatureFileId: true,
                    },
                  },
                },
              },
              coordinatorAssignments: {
                where: {
                  isActive: true,
                  ...(filters.coordinatorType ? { coordinatorType: filters.coordinatorType } : {}),
                },
                include: {
                  user: {
                    select: {
                      id: true,
                      email: true,
                      firstName: true,
                      lastName: true,
                      signatureFileId: true,
                      signatureTitle: true,
                    },
                  },
                },
              },
            },
          })
      : [];

    groupsRaw.sort(compareSimatGroups);

    const eligibleUsers = staffUsers.map((u) => {
      const roleCodes = Array.from(new Set(u.userRoles.map((ur) => ur.role.code)));
      const hasCoordinatorOrDirectiveRole = roleCodes.some(
        (c) =>
          c === 'ACADEMIC_COORDINATOR' ||
          c === 'DISCIPLINE_COORDINATOR' ||
          c === 'RECTOR' ||
          c === 'SCHOOL_ADMIN',
      );
      return {
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        phone: u.phone,
        roles: roleCodes,
        roleLabels: Array.from(new Set(u.userRoles.map((ur) => ur.role.name))),
        isTeacherOnly: !hasCoordinatorOrDirectiveRole && roleCodes.includes('TEACHER'),
        hasSignature: Boolean(u.signatureFileId),
        signatureTitle: u.signatureTitle,
      };
    });

    const groups = groupsRaw.map((g) => {
      const byType: Record<
        CoordinatorTypeCode,
        {
          id: string;
          userId: string;
          fullName: string;
          email: string;
          hasSignature: boolean;
          signatureTitle: string | null;
          notes: string | null;
        } | null
      > = {
        ACADEMIC: null,
        DISCIPLINE: null,
        GENERAL: null,
      };

      for (const ca of g.coordinatorAssignments) {
        byType[ca.coordinatorType] = {
          id: ca.id,
          userId: ca.userId,
          fullName: `${ca.user.firstName} ${ca.user.lastName}`.trim(),
          email: ca.user.email,
          hasSignature: Boolean(ca.user.signatureFileId),
          signatureTitle: ca.user.signatureTitle,
          notes: ca.notes,
        };
      }

      return {
        id: g.id,
        academicYearId: g.academicYearId,
        code: g.code,
        name: g.name,
        shortLabel: formatAcademicGroupShortLabel(g),
        enrolledCount: g.enrolledCount,
        maxCapacity: g.maxCapacity,
        campus: {
          id: g.campus.id,
          code: g.campus.code,
          name: g.campus.name,
          isMain: g.campus.isMain,
          fallbackCoordinator: g.campus.coordinatorUser
            ? {
                id: g.campus.coordinatorUser.id,
                fullName: `${g.campus.coordinatorUser.firstName} ${g.campus.coordinatorUser.lastName}`.trim(),
                hasSignature: Boolean(g.campus.coordinatorUser.signatureFileId),
              }
            : null,
        },
        shift: g.shift,
        gradeLevel: g.gradeLevel,
        homeroomTeacher: g.homeroomTeacher
          ? {
              teacherId: g.homeroomTeacher.id,
              userId: g.homeroomTeacher.user.id,
              fullName: `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`.trim(),
              hasSignature: Boolean(g.homeroomTeacher.user.signatureFileId),
            }
          : null,
        coordinators: byType,
        hasAnyCoordinator: Boolean(byType.ACADEMIC || byType.DISCIPLINE || byType.GENERAL),
      };
    });

    // Resumen consolidado por coordinador asignado en el año seleccionado
    const summaryMap = new Map<
      string,
      {
        userId: string;
        fullName: string;
        email: string;
        hasSignature: boolean;
        signatureTitle: string | null;
        roles: string[];
        coordinatorTypes: Set<CoordinatorTypeCode>;
        groupIds: Set<string>;
        groupLabels: string[];
        totalStudents: number;
        campuses: Set<string>;
        educationLevels: Set<string>;
      }
    >();

    const userRolesLookup = new Map(eligibleUsers.map((u) => [u.id, u.roleLabels]));

    for (const g of groups) {
      const types: CoordinatorTypeCode[] = ['ACADEMIC', 'DISCIPLINE', 'GENERAL'];
      for (const t of types) {
        const assigned = g.coordinators[t];
        if (!assigned) continue;
        let entry = summaryMap.get(assigned.userId);
        if (!entry) {
          entry = {
            userId: assigned.userId,
            fullName: assigned.fullName,
            email: assigned.email,
            hasSignature: assigned.hasSignature,
            signatureTitle: assigned.signatureTitle,
            roles: userRolesLookup.get(assigned.userId) ?? [],
            coordinatorTypes: new Set<CoordinatorTypeCode>(),
            groupIds: new Set<string>(),
            groupLabels: [],
            totalStudents: 0,
            campuses: new Set<string>(),
            educationLevels: new Set<string>(),
          };
          summaryMap.set(assigned.userId, entry);
        }
        entry.coordinatorTypes.add(t);
        if (!entry.groupIds.has(g.id)) {
          entry.groupIds.add(g.id);
          entry.groupLabels.push(`${g.gradeLevel.name} ${g.shortLabel}`);
          entry.totalStudents += g.enrolledCount;
        }
        entry.campuses.add(g.campus.name);
        entry.educationLevels.add(g.gradeLevel.educationLevel);
      }
    }

    const summary = Array.from(summaryMap.values())
      .map((s) => ({
        userId: s.userId,
        fullName: s.fullName,
        email: s.email,
        hasSignature: s.hasSignature,
        signatureTitle: s.signatureTitle,
        roles: s.roles,
        coordinatorTypes: Array.from(s.coordinatorTypes),
        coordinatorTypeLabels: Array.from(s.coordinatorTypes).map(
          (t) => COORDINATOR_TYPE_LABELS[t],
        ),
        groupsCount: s.groupIds.size,
        groupLabels: s.groupLabels,
        totalStudents: s.totalStudents,
        campuses: Array.from(s.campuses),
        educationLevels: Array.from(s.educationLevels),
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es', { sensitivity: 'base' }));

    const stats = {
      totalGroups: groups.length,
      groupsWithAcademic: groups.filter((g) => Boolean(g.coordinators.ACADEMIC || g.coordinators.GENERAL)).length,
      groupsWithDiscipline: groups.filter((g) => Boolean(g.coordinators.DISCIPLINE || g.coordinators.GENERAL)).length,
      groupsUnassigned: groups.filter((g) => !g.hasAnyCoordinator).length,
      activeCoordinatorsCount: summary.length,
      coordinatorsWithSignature: summary.filter((s) => s.hasSignature).length,
    };

    return {
      selectedYear,
      isReadOnly: selectedYear ? selectedYear.status === 'FINALIZADO' || selectedYear.isClosed : true,
      years: normalizedYears,
      campuses,
      shifts,
      grades,
      eligibleUsers,
      groups,
      summary,
      stats,
    };
  }

  async batchSaveGroupCoordinators(
    dto: CoordinatorAssignmentBatchSaveInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    const yearStatus = resolveAcademicYearStatus(year);
    if (yearStatus === 'FINALIZADO' || year.isClosed) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año lectivo ${year.name} se encuentra finalizado (solo lectura) y no permite modificar coordinadores.`,
        HttpStatus.CONFLICT,
      );
    }

    // Deduplicar por (academicGroupId, coordinatorType) conservando el último cambio enviado
    const dedupMap = new Map<string, (typeof dto.assignments)[number]>();
    for (const item of dto.assignments) {
      dedupMap.set(`${item.academicGroupId}::${item.coordinatorType}`, item);
    }
    const ops = Array.from(dedupMap.values());
    const groupIds = Array.from(new Set(ops.map((o) => o.academicGroupId)));
    const userIds = Array.from(
      new Set(ops.map((o) => o.userId).filter((id): id is string => Boolean(id))),
    );

    const [allowedCampuses, coordScopedGroups, targetGroups, targetUsers] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, year.id, 'ANY'),
      prisma.academicGroup.findMany({
        where: { id: { in: groupIds }, deletedAt: null },
        select: {
          id: true,
          academicYearId: true,
          campusId: true,
          code: true,
          name: true,
          gradeLevel: { select: { name: true } },
        },
      }),
      userIds.length > 0
        ? prisma.user.findMany({
            where: { id: { in: userIds }, deletedAt: null, status: 'ACTIVE' },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              signatureFileId: true,
              signatureTitle: true,
              userRoles: { select: { role: { select: { code: true } } } },
            },
          })
        : Promise.resolve([]),
    ]);

    const groupById = new Map(targetGroups.map((g) => [g.id, g]));
    for (const gId of groupIds) {
      const grp = groupById.get(gId);
      if (!grp || grp.academicYearId !== year.id) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Uno o más grupos seleccionados no existen o no pertenecen al año lectivo indicado.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (allowedCampuses !== null && !allowedCampuses.includes(grp.campusId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
          'No tienes permisos para modificar coordinadores en grupos de esa sede (ABAC-04).',
          HttpStatus.FORBIDDEN,
        );
      }
      if (coordScopedGroups !== null && !coordScopedGroups.includes(grp.id)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
          'No tienes permisos sobre uno de los grupos seleccionados (ABAC-09).',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const userById = new Map(targetUsers.map((u) => [u.id, u]));
    const allowedRoles = new Set([
      'ACADEMIC_COORDINATOR',
      'DISCIPLINE_COORDINATOR',
      'RECTOR',
      'SCHOOL_ADMIN',
      ...(dto.allowTeachersAsCoordinators !== false ? ['TEACHER'] : []),
    ]);

    for (const uId of userIds) {
      const usr = userById.get(uId);
      if (!usr) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Uno o más usuarios seleccionados como coordinadores no existen o no están activos.',
          HttpStatus.NOT_FOUND,
        );
      }
      const hasValidRole = usr.userRoles.some((ur) => allowedRoles.has(ur.role.code));
      if (!hasValidRole) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El usuario ${usr.firstName} ${usr.lastName} no posee un rol habilitado para asignación de coordinación.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const existingRows = await prisma.groupCoordinatorAssignment.findMany({
      where: { academicGroupId: { in: groupIds } },
    });
    const existingByKey = new Map(
      existingRows.map((r) => [`${r.academicGroupId}::${r.coordinatorType}`, r]),
    );

    let createdCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    const assignedCountByUser = new Map<string, number>();

    await prisma.$transaction(async (tx) => {
      for (const op of ops) {
        const key = `${op.academicGroupId}::${op.coordinatorType}`;
        const existing = existingByKey.get(key);

        if (op.userId === null) {
          if (existing) {
            await tx.groupCoordinatorAssignment.delete({ where: { id: existing.id } });
            removedCount += 1;
          }
          continue;
        }

        if (existing) {
          const changed =
            existing.userId !== op.userId ||
            !existing.isActive ||
            (op.notes !== undefined && existing.notes !== op.notes);
          if (changed) {
            await tx.groupCoordinatorAssignment.update({
              where: { id: existing.id },
              data: {
                academicYearId: year.id,
                userId: op.userId,
                isActive: true,
                ...(op.notes !== undefined ? { notes: op.notes } : {}),
              },
            });
            updatedCount += 1;
            if (existing.userId !== op.userId) {
              assignedCountByUser.set(op.userId, (assignedCountByUser.get(op.userId) ?? 0) + 1);
            }
          }
        } else {
          await tx.groupCoordinatorAssignment.create({
            data: {
              academicYearId: year.id,
              academicGroupId: op.academicGroupId,
              userId: op.userId,
              coordinatorType: op.coordinatorType,
              isActive: true,
              notes: op.notes ?? null,
            },
          });
          createdCount += 1;
          assignedCountByUser.set(op.userId, (assignedCountByUser.get(op.userId) ?? 0) + 1);
        }
      }
    });

    const refreshedRows = await prisma.groupCoordinatorAssignment.findMany({
      where: { academicGroupId: { in: groupIds }, isActive: true },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            signatureFileId: true,
            signatureTitle: true,
          },
        },
      },
    });

    const notificationPromises = Array.from(assignedCountByUser.entries())
      .filter(([uId]) => uId !== actor.sub)
      .map(([uId, count]) =>
        this.notificationsService
          .notifyUser(uId, {
            category: 'ACADEMIC_COORDINATORS',
            severity: 'INFO',
            title: `Coordinación anual asignada (${year.name})`,
            message: `Se te asignaron ${count} grupo(s) en la coordinación del año lectivo ${year.name}.`,
            targetUrl: '/admin?section=ACADEMIC_COORDINATORS',
            entityType: 'ACADEMIC_YEAR',
            entityId: year.id,
          })
          .catch(() => {}),
      );

    await Promise.all([
      this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'GROUP_COORDINATORS_BATCH_SAVED',
        entityType: 'GROUP_COORDINATOR_ASSIGNMENT',
        entityId: year.id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: {
          academicYearId: year.id,
          academicYearName: year.name,
          createdCount,
          updatedCount,
          removedCount,
          affectedGroupsCount: groupIds.length,
        },
      }),
      ...notificationPromises,
    ]);

    return {
      academicYearId: year.id,
      createdCount,
      updatedCount,
      removedCount,
      affectedGroupIds: groupIds,
      updatedAssignments: refreshedRows.map((r) => ({
        id: r.id,
        academicGroupId: r.academicGroupId,
        coordinatorType: r.coordinatorType,
        userId: r.userId,
        fullName: `${r.user.firstName} ${r.user.lastName}`.trim(),
        email: r.user.email,
        hasSignature: Boolean(r.user.signatureFileId),
        signatureTitle: r.user.signatureTitle,
        notes: r.notes,
      })),
    };
  }

  async cloneCoordinatorsFromYear(
    dto: CoordinatorCloneYearInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [sourceYear, targetYear] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.sourceAcademicYearId, deletedAt: null } }),
      prisma.academicYear.findFirst({ where: { id: dto.targetAcademicYearId, deletedAt: null } }),
    ]);

    if (!sourceYear || !targetYear) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Año lectivo origen o destino no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const targetStatus = resolveAcademicYearStatus(targetYear);
    if (targetStatus === 'FINALIZADO' || targetYear.isClosed) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año destino ${targetYear.name} está finalizado y no admite clonación de coordinadores.`,
        HttpStatus.CONFLICT,
      );
    }

    const [sourceAssignments, targetGroups, existingTargetAssignments] = await Promise.all([
      prisma.groupCoordinatorAssignment.findMany({
        where: {
          academicYearId: sourceYear.id,
          isActive: true,
          ...(dto.coordinatorTypes?.length
            ? { coordinatorType: { in: dto.coordinatorTypes } }
            : {}),
          academicGroup: {
            deletedAt: null,
            ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
          },
          user: { deletedAt: null, status: 'ACTIVE' },
        },
        include: {
          academicGroup: {
            select: { campusId: true, shiftId: true, gradeLevelId: true, code: true },
          },
        },
      }),
      prisma.academicGroup.findMany({
        where: {
          academicYearId: targetYear.id,
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
        },
        select: { id: true, campusId: true, shiftId: true, gradeLevelId: true, code: true },
      }),
      prisma.groupCoordinatorAssignment.findMany({
        where: { academicYearId: targetYear.id },
        select: { id: true, academicGroupId: true, coordinatorType: true },
      }),
    ]);

    const targetGroupBySig = new Map(
      targetGroups.map((g) => [`${g.campusId}::${g.shiftId}::${g.gradeLevelId}::${g.code}`, g]),
    );
    const existingTargetKeys = new Set(
      existingTargetAssignments.map((a) => `${a.academicGroupId}::${a.coordinatorType}`),
    );

    let copiedCount = 0;
    let skippedExistingCount = 0;
    let unmatchedGroupCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const src of sourceAssignments) {
        const sig = `${src.academicGroup.campusId}::${src.academicGroup.shiftId}::${src.academicGroup.gradeLevelId}::${src.academicGroup.code}`;
        const targetGroup = targetGroupBySig.get(sig);
        if (!targetGroup) {
          unmatchedGroupCount += 1;
          continue;
        }
        const key = `${targetGroup.id}::${src.coordinatorType}`;
        if (existingTargetKeys.has(key) && !dto.overwriteExisting) {
          skippedExistingCount += 1;
          continue;
        }

        await tx.groupCoordinatorAssignment.upsert({
          where: {
            academicGroupId_coordinatorType: {
              academicGroupId: targetGroup.id,
              coordinatorType: src.coordinatorType,
            },
          },
          update: {
            academicYearId: targetYear.id,
            userId: src.userId,
            isActive: true,
            notes: src.notes,
          },
          create: {
            academicYearId: targetYear.id,
            academicGroupId: targetGroup.id,
            userId: src.userId,
            coordinatorType: src.coordinatorType,
            isActive: true,
            notes: src.notes,
          },
        });
        copiedCount += 1;
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_COORDINATORS_CLONED',
      entityType: 'GROUP_COORDINATOR_ASSIGNMENT',
      entityId: targetYear.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        sourceAcademicYearId: sourceYear.id,
        targetAcademicYearId: targetYear.id,
        copiedCount,
        skippedExistingCount,
        unmatchedGroupCount,
        overwriteExisting: Boolean(dto.overwriteExisting),
      },
    });

    return {
      sourceAcademicYearId: sourceYear.id,
      targetAcademicYearId: targetYear.id,
      copiedCount,
      skippedExistingCount,
      unmatchedGroupCount,
    };
  }
}
