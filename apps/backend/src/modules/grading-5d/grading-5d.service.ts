import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma as TenantPrisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import { ErrorCode } from '@cincod/shared-types';
import {
  compareSimatGroups,
  formatAcademicGroupLabel,
  resolveInstitutionalSettings,
  type AcademicPeriodCreateInput,
  type AcademicPeriodGenerateInput,
  type AcademicPeriodStatusChangeInput,
  type AcademicPeriodUpdateInput,
  type AchievementIndicatorCreateInput,
  type AchievementIndicatorUpdateInput,
  type ActivityScoresBatchInput,
  type EvaluationComponentCreateInput,
  type EvaluationComponentUpdateInput,
  type GradeActivityCreateInput,
  type GradeActivityUpdateInput,
  type GradingScaleCreateInput,
  type GradingScaleUpdateInput,
  type PerformanceLevelCreateInput,
  type PerformanceLevelUpdateInput,
  type PeriodGradesBatchInput,
  type YearEndRecoveryUpsertInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  computeActivitiesPeriodScore,
  computeAnnualSubjectScore,
  computeFinalPeriodScore,
  computePeriodWindowStatus,
  resolvePerformanceLevel,
  roundScore,
  toNum,
  type EvaluationComponentMath,
  type PerformanceLevelMath,
  type ScaleMathConfig,
} from './grading-5d.math';

export interface RequestAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

type PrismaLike = TenantPrismaClient | TenantPrisma.TransactionClient;

@Injectable()
export class Grading5dService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly abacService: AbacService,
  ) {}

  private async getClosedJustificationMinLength(): Promise<number> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    return resolveInstitutionalSettings(cfg?.normativeRulesJson, cfg?.normativePresetCode)
      .closedPeriodJustificationMinLength;
  }

  // ===========================================================================
  // HELPERS DE SERIALIZACIÓN Y ESCALA ACTIVA
  // ===========================================================================

  private serializeScale(scale: {
    id: string;
    name: string;
    minScore: unknown;
    maxScore: unknown;
    passingScore: unknown;
    decimalPlaces: number;
    roundingMode: 'HALF_UP' | 'TRUNCATE' | 'CEIL';
    evaluationModel: 'DIRECT_PERIOD_GRADE' | 'WEIGHTED_COMPONENTS' | 'ACHIEVEMENT_INDICATORS';
    periodsCount: number;
    enablePeriodRecovery: boolean;
    enableYearEndRecovery: boolean;
    maxFailedAreasToPromote: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    performanceLevels?: Array<{
      id: string;
      scaleConfigId: string;
      code: string;
      label: string;
      minScore: unknown;
      maxScore: unknown;
      isPassing: boolean;
      badgeColorHex: string;
      sortOrder: number;
    }>;
    evaluationComponents?: Array<{
      id: string;
      scaleConfigId: string;
      code: string;
      name: string;
      weightPct: unknown;
      sortOrder: number;
    }>;
  }) {
    const performanceLevels = (scale.performanceLevels ?? [])
      .map((l) => ({
        id: l.id,
        scaleConfigId: l.scaleConfigId,
        code: l.code,
        label: l.label,
        minScore: toNum(l.minScore),
        maxScore: toNum(l.maxScore),
        isPassing: l.isPassing,
        badgeColorHex: l.badgeColorHex,
        sortOrder: l.sortOrder,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const evaluationComponents = (scale.evaluationComponents ?? [])
      .map((c) => ({
        id: c.id,
        scaleConfigId: c.scaleConfigId,
        code: c.code,
        name: c.name,
        weightPct: toNum(c.weightPct),
        sortOrder: c.sortOrder,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const componentsTotalWeightPct = Number(
      evaluationComponents.reduce((acc, c) => acc + c.weightPct, 0).toFixed(2),
    );

    return {
      id: scale.id,
      name: scale.name,
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      periodsCount: scale.periodsCount,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
      isActive: scale.isActive,
      createdAt: scale.createdAt.toISOString(),
      updatedAt: scale.updatedAt.toISOString(),
      performanceLevels,
      evaluationComponents,
      componentsTotalWeightPct,
    };
  }

  private async getActiveScaleFull(prisma: PrismaLike) {
    const scale =
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      }));

    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala de evaluación 5D configurada en la institución.',
        HttpStatus.NOT_FOUND,
      );
    }

    return this.serializeScale(scale);
  }

  private toScaleMath(scale: ReturnType<Grading5dService['serializeScale']>): ScaleMathConfig {
    return {
      minScore: scale.minScore,
      maxScore: scale.maxScore,
      passingScore: scale.passingScore,
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
    };
  }

  private assertScoreInScaleRange(
    score: number,
    scale: ScaleMathConfig,
    fieldPath: string,
    label = 'La calificación',
  ) {
    if (score < scale.minScore - 1e-6 || score > scale.maxScore + 1e-6) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `${label} (${score}) debe estar dentro de la escala institucional [${scale.minScore} – ${scale.maxScore}].`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: fieldPath,
            message: `Debe estar entre ${scale.minScore} y ${scale.maxScore}.`,
          },
        ],
      );
    }
  }

  private serializePeriod(
    period: {
      id: string;
      academicYearId: string;
      periodNumber: number;
      name: string;
      weightPct: unknown;
      startsAt: Date;
      endsAt: Date;
      gradeEntryOpensAt: Date;
      gradeEntryClosesAt: Date;
      status: 'UPCOMING' | 'OPEN' | 'CLOSED';
      closedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      academicYear?: { id: string; yearCode: number; name: string; isCurrent: boolean; isClosed: boolean };
      _count?: {
        indicators: number;
        activities: number;
        periodGrades: number;
        attendance: number;
      };
    },
    now = new Date(),
  ) {
    const windowStatus = computePeriodWindowStatus(period, now);
    return {
      id: period.id,
      academicYearId: period.academicYearId,
      periodNumber: period.periodNumber,
      name: period.name,
      weightPct: toNum(period.weightPct),
      startsAt: period.startsAt.toISOString(),
      endsAt: period.endsAt.toISOString(),
      gradeEntryOpensAt: period.gradeEntryOpensAt.toISOString(),
      gradeEntryClosesAt: period.gradeEntryClosesAt.toISOString(),
      status: period.status,
      closedAt: period.closedAt ? period.closedAt.toISOString() : null,
      windowStatus,
      isTeacherWindowOpen: windowStatus === 'WINDOW_OPEN',
      academicYear: period.academicYear ?? undefined,
      counts: period._count ?? undefined,
      createdAt: period.createdAt.toISOString(),
      updatedAt: period.updatedAt.toISOString(),
    };
  }

  // ===========================================================================
  // 1. CONTEXTO DE TRABAJO PARA /admin Y /docente (RESPETA ABAC-01 Y ABAC-04)
  // ===========================================================================

  async getWorkspaceContext(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ACADEMIC'),
    ]);
    const isGlobalReader = this.abacService.hasGlobalGradesReadRole(actor);
    const isManager = this.abacService.isAcademicManager(actor);

    const [activeScale, years, periodsRaw] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicYear.findMany({
        where: { deletedAt: null, status: { not: 'FINALIZADO' }, isClosed: false },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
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
      prisma.academicPeriod.findMany({
        where: { academicYear: { deletedAt: null, status: { not: 'FINALIZADO' }, isClosed: false } },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
          },
          _count: {
            select: { indicators: true, activities: true, periodGrades: true, attendance: true },
          },
        },
        orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
      }),
    ]);

    const now = new Date();
    const periods = periodsRaw.map((p) => this.serializePeriod(p, now));
    const inactiveCatalogCodes = (
      await prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      })
    ).map((c) => c.code);
    const activeGroupScopeWhere = {
      deletedAt: null,
      isActive: true,
      academicYear: { deletedAt: null, status: { not: 'FINALIZADO' as const }, isClosed: false },
      campus: { deletedAt: null, isActive: true },
      shift: { isActive: true },
      gradeLevel: { deletedAt: null, isActive: true },
      ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
      ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
      ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
    };

    if (isGlobalReader) {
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
              include: {
                user: { select: { id: true, firstName: true, lastName: true, email: true } },
              },
            },
          },
          orderBy: [
            { academicYear: { yearCode: 'desc' } },
            { gradeLevel: { sortOrder: 'asc' } },
            { code: 'asc' },
          ],
        }),
        prisma.subject.findMany({
          where: { deletedAt: null, isActive: true },
          include: { area: { select: { id: true, code: true, name: true, sortOrder: true } } },
          orderBy: [{ area: { sortOrder: 'asc' } }, { name: 'asc' }],
        }),
        prisma.teacherAssignment.findMany({
          where: {
            isActive: true,
            academicGroup: activeGroupScopeWhere,
          },
          include: {
            teacher: {
              include: {
                user: { select: { id: true, firstName: true, lastName: true, email: true } },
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
              include: { area: { select: { id: true, code: true, name: true } } },
            },
          },
          orderBy: [
            { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
            { academicGroup: { code: 'asc' } },
            { subject: { name: 'asc' } },
          ],
        }),
      ]);

      groups.sort(compareSimatGroups);
      assignments.sort((a, b) => {
        const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
        if (groupCmp !== 0) return groupCmp;
        return a.subject.name.localeCompare(b.subject.name, 'es', {
          numeric: true,
          sensitivity: 'base',
        });
      });

      return {
        mode: isManager ? 'MANAGER' : 'READER',
        canManageConfig: actor.permissions.includes('grading_config:manage'),
        canManagePeriods: actor.permissions.includes('periods:manage'),
        canModifyClosed: actor.permissions.includes('grades:modify_closed'),
        activeScale,
        years,
        periods,
        groups,
        homeroomGroups: [],
        subjects,
        assignments,
      };
    }

    // Modo DOCENTE (ABAC-01 estricto)
    const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      return {
        mode: 'TEACHER',
        hasTeacherProfile: false,
        canManageConfig: false,
        canManagePeriods: false,
        canModifyClosed: actor.permissions.includes('grades:modify_closed'),
        activeScale,
        years,
        periods,
        groups: [],
        homeroomGroups: [],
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
          teacher: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
          academicGroup: {
            include: {
              academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
              },
            },
          },
          subject: {
            include: { area: { select: { id: true, code: true, name: true, sortOrder: true } } },
          },
        },
        orderBy: [
          { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
          { academicGroup: { code: 'asc' } },
          { subject: { name: 'asc' } },
        ],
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
        },
        orderBy: [{ gradeLevel: { sortOrder: 'asc' } }, { code: 'asc' }],
      }),
    ]);

    assignments.sort((a, b) => {
      const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
      if (groupCmp !== 0) return groupCmp;
      return a.subject.name.localeCompare(b.subject.name, 'es', {
        numeric: true,
        sensitivity: 'base',
      });
    });
    homeroomGroups.sort(compareSimatGroups);

    const groupMap = new Map<string, (typeof assignments)[number]['academicGroup']>();
    const subjectMap = new Map<string, (typeof assignments)[number]['subject']>();
    for (const a of assignments) {
      groupMap.set(a.academicGroup.id, a.academicGroup);
      subjectMap.set(a.subject.id, a.subject);
    }
    for (const hg of homeroomGroups) {
      if (!groupMap.has(hg.id)) {
        groupMap.set(hg.id, hg);
      }
    }

    return {
      mode: 'TEACHER',
      hasTeacherProfile: true,
      teacherProfile,
      canManageConfig: false,
      canManagePeriods: false,
      canModifyClosed: actor.permissions.includes('grades:modify_closed'),
      activeScale,
      years,
      periods,
      groups: Array.from(groupMap.values()).sort(compareSimatGroups),
      homeroomGroups,
      subjects: Array.from(subjectMap.values()),
      assignments,
    };
  }

  // ===========================================================================
  // 2. ESCALA 5D (eva_escalas_5d), DESEMPEÑOS Y COMPONENTES
  // ===========================================================================

  async listScales() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scales = await prisma.gradingScaleConfig.findMany({
      include: {
        performanceLevels: { orderBy: { sortOrder: 'asc' } },
        evaluationComponents: { orderBy: { sortOrder: 'asc' } },
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
    return scales.map((s) => this.serializeScale(s));
  }

  async getActiveScale() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return this.getActiveScaleFull(prisma);
  }

  async createScale(
    dto: GradingScaleCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const created = await prisma.$transaction(async (tx) => {
      if (dto.isActive) {
        await tx.gradingScaleConfig.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });
      }
      return tx.gradingScaleConfig.create({
        data: {
          name: dto.name,
          minScore: dto.minScore,
          maxScore: dto.maxScore,
          passingScore: dto.passingScore,
          decimalPlaces: dto.decimalPlaces,
          roundingMode: dto.roundingMode,
          evaluationModel: dto.evaluationModel,
          periodsCount: dto.periodsCount,
          enablePeriodRecovery: dto.enablePeriodRecovery,
          enableYearEndRecovery: dto.enableYearEndRecovery,
          maxFailedAreasToPromote: dto.maxFailedAreasToPromote,
          isActive: dto.isActive,
        },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADING_SCALE_CREATED',
      entityType: 'GradingScaleConfig',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return this.serializeScale(created);
  }

  async updateScale(
    id: string,
    dto: GradingScaleUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradingScaleConfig.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Escala de evaluación 5D no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextMin = dto.minScore ?? toNum(existing.minScore);
    const nextMax = dto.maxScore ?? toNum(existing.maxScore);
    const nextPass = dto.passingScore ?? toNum(existing.passingScore);

    if (nextMax <= nextMin) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La nota máxima debe ser mayor que la nota mínima.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'maxScore', message: 'Debe ser mayor que la nota mínima.' }],
      );
    }
    if (nextPass < nextMin || nextPass > nextMax) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La nota aprobatoria debe estar dentro del rango [mínima, máxima].',
        HttpStatus.BAD_REQUEST,
        [{ field: 'passingScore', message: 'Debe estar dentro del rango configurado.' }],
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (dto.isActive === true) {
        await tx.gradingScaleConfig.updateMany({
          where: { isActive: true, id: { not: id } },
          data: { isActive: false },
        });
      }
      return tx.gradingScaleConfig.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.minScore !== undefined ? { minScore: dto.minScore } : {}),
          ...(dto.maxScore !== undefined ? { maxScore: dto.maxScore } : {}),
          ...(dto.passingScore !== undefined ? { passingScore: dto.passingScore } : {}),
          ...(dto.decimalPlaces !== undefined ? { decimalPlaces: dto.decimalPlaces } : {}),
          ...(dto.roundingMode !== undefined ? { roundingMode: dto.roundingMode } : {}),
          ...(dto.evaluationModel !== undefined ? { evaluationModel: dto.evaluationModel } : {}),
          ...(dto.periodsCount !== undefined ? { periodsCount: dto.periodsCount } : {}),
          ...(dto.enablePeriodRecovery !== undefined
            ? { enablePeriodRecovery: dto.enablePeriodRecovery }
            : {}),
          ...(dto.enableYearEndRecovery !== undefined
            ? { enableYearEndRecovery: dto.enableYearEndRecovery }
            : {}),
          ...(dto.maxFailedAreasToPromote !== undefined
            ? { maxFailedAreasToPromote: dto.maxFailedAreasToPromote }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADING_SCALE_UPDATED',
      entityType: 'GradingScaleConfig',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return this.serializeScale(updated);
  }

  async activateScale(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    return this.updateScale(id, { isActive: true }, actor, meta);
  }

  // --- Niveles de desempeño (eva_desempenos_5d) ---

  private async validatePerformanceLevelRange(
    prisma: PrismaLike,
    scaleConfigId: string,
    minScore: number,
    maxScore: number,
    excludeId?: string,
  ) {
    const scale = await prisma.gradingScaleConfig.findUnique({
      where: { id: scaleConfigId },
      include: { performanceLevels: true },
    });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Escala de evaluación 5D no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const scaleMin = toNum(scale.minScore);
    const scaleMax = toNum(scale.maxScore);
    if (minScore < scaleMin - 1e-6 || maxScore > scaleMax + 1e-6) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El rango [${minScore} – ${maxScore}] debe estar contenido dentro de la escala [${scaleMin} – ${scaleMax}].`,
        HttpStatus.BAD_REQUEST,
        [{ field: 'minScore', message: `Debe estar entre ${scaleMin} y ${scaleMax}.` }],
      );
    }

    for (const lvl of scale.performanceLevels) {
      if (excludeId && lvl.id === excludeId) continue;
      const lMin = toNum(lvl.minScore);
      const lMax = toNum(lvl.maxScore);
      const overlaps = minScore <= lMax - 1e-6 && maxScore >= lMin + 1e-6;
      const exactTouchSame = Math.abs(minScore - lMax) < 1e-6 || Math.abs(maxScore - lMin) < 1e-6;
      if (overlaps || exactTouchSame) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El rango [${minScore} – ${maxScore}] se solapa con el nivel "${lvl.label}" [${lMin} – ${lMax}]. Ajusta los límites (ej. 3.99 y 4.00).`,
          HttpStatus.CONFLICT,
          [{ field: 'minScore', message: `Se solapa con ${lvl.code} (${lMin}–${lMax}).` }],
        );
      }
    }
  }

  async createPerformanceLevel(
    dto: PerformanceLevelCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.validatePerformanceLevelRange(prisma, dto.scaleConfigId, dto.minScore, dto.maxScore);

    const dup = await prisma.performanceLevel.findUnique({
      where: { scaleConfigId_code: { scaleConfigId: dto.scaleConfigId, code: dto.code } },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un nivel de desempeño con código "${dto.code}" en esta escala.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Código duplicado en esta escala.' }],
      );
    }

    const created = await prisma.performanceLevel.create({
      data: {
        scaleConfigId: dto.scaleConfigId,
        code: dto.code,
        label: dto.label,
        minScore: dto.minScore,
        maxScore: dto.maxScore,
        isPassing: dto.isPassing,
        badgeColorHex: dto.badgeColorHex,
        sortOrder: dto.sortOrder,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PERFORMANCE_LEVEL_CREATED',
      entityType: 'PerformanceLevel',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return {
      ...created,
      minScore: toNum(created.minScore),
      maxScore: toNum(created.maxScore),
    };
  }

  async updatePerformanceLevel(
    id: string,
    dto: PerformanceLevelUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.performanceLevel.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Nivel de desempeño no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextMin = dto.minScore ?? toNum(existing.minScore);
    const nextMax = dto.maxScore ?? toNum(existing.maxScore);
    if (nextMax < nextMin) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La nota máxima del nivel debe ser mayor o igual a la nota mínima.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'maxScore', message: 'Debe ser mayor o igual a la mínima.' }],
      );
    }

    await this.validatePerformanceLevelRange(prisma, existing.scaleConfigId, nextMin, nextMax, id);

    if (dto.code && dto.code !== existing.code) {
      const dup = await prisma.performanceLevel.findUnique({
        where: { scaleConfigId_code: { scaleConfigId: existing.scaleConfigId, code: dto.code } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe un nivel con código "${dto.code}" en esta escala.`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: 'Código duplicado en esta escala.' }],
        );
      }
    }

    const updated = await prisma.performanceLevel.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.label !== undefined ? { label: dto.label } : {}),
        ...(dto.minScore !== undefined ? { minScore: dto.minScore } : {}),
        ...(dto.maxScore !== undefined ? { maxScore: dto.maxScore } : {}),
        ...(dto.isPassing !== undefined ? { isPassing: dto.isPassing } : {}),
        ...(dto.badgeColorHex !== undefined ? { badgeColorHex: dto.badgeColorHex } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PERFORMANCE_LEVEL_UPDATED',
      entityType: 'PerformanceLevel',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return {
      ...updated,
      minScore: toNum(updated.minScore),
      maxScore: toNum(updated.maxScore),
    };
  }

  async deletePerformanceLevel(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.performanceLevel.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Nivel de desempeño no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await prisma.performanceLevel.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PERFORMANCE_LEVEL_DELETED',
      entityType: 'PerformanceLevel',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // --- Componentes de evaluación 5D (eva_componentes_5d) ---

  private async validateComponentsTotalWeight(
    prisma: PrismaLike,
    scaleConfigId: string,
    nextWeightPct: number,
    excludeId?: string,
  ) {
    const comps = await prisma.evaluationComponent.findMany({
      where: { scaleConfigId },
      select: { id: true, weightPct: true },
    });
    const currentOtherSum = comps
      .filter((c) => c.id !== excludeId)
      .reduce((acc, c) => acc + toNum(c.weightPct), 0);

    if (currentOtherSum + nextWeightPct > 100.001) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La suma de porcentajes de componentes (${(currentOtherSum + nextWeightPct).toFixed(2)}%) supera el 100%. Disponible: ${Math.max(0, 100 - currentOtherSum).toFixed(2)}%.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'weightPct',
            message: `Máximo disponible: ${Math.max(0, 100 - currentOtherSum).toFixed(2)}%.`,
          },
        ],
      );
    }
  }

  async createEvaluationComponent(
    dto: EvaluationComponentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale = await prisma.gradingScaleConfig.findUnique({ where: { id: dto.scaleConfigId } });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Escala de evaluación 5D no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const dup = await prisma.evaluationComponent.findUnique({
      where: { scaleConfigId_code: { scaleConfigId: dto.scaleConfigId, code: dto.code } },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un componente con código "${dto.code}" en esta escala.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Código duplicado en esta escala.' }],
      );
    }

    await this.validateComponentsTotalWeight(prisma, dto.scaleConfigId, dto.weightPct);

    const created = await prisma.evaluationComponent.create({
      data: {
        scaleConfigId: dto.scaleConfigId,
        code: dto.code,
        name: dto.name,
        weightPct: dto.weightPct,
        sortOrder: dto.sortOrder,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'EVALUATION_COMPONENT_CREATED',
      entityType: 'EvaluationComponent',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return { ...created, weightPct: toNum(created.weightPct) };
  }

  async updateEvaluationComponent(
    id: string,
    dto: EvaluationComponentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.evaluationComponent.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Componente de evaluación no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.code && dto.code !== existing.code) {
      const dup = await prisma.evaluationComponent.findUnique({
        where: { scaleConfigId_code: { scaleConfigId: existing.scaleConfigId, code: dto.code } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe un componente con código "${dto.code}" en esta escala.`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: 'Código duplicado en esta escala.' }],
        );
      }
    }

    if (dto.weightPct !== undefined) {
      await this.validateComponentsTotalWeight(prisma, existing.scaleConfigId, dto.weightPct, id);
    }

    const updated = await prisma.evaluationComponent.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.weightPct !== undefined ? { weightPct: dto.weightPct } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'EVALUATION_COMPONENT_UPDATED',
      entityType: 'EvaluationComponent',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return { ...updated, weightPct: toNum(updated.weightPct) };
  }

  async deleteEvaluationComponent(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.evaluationComponent.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Componente de evaluación no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await prisma.evaluationComponent.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'EVALUATION_COMPONENT_DELETED',
      entityType: 'EvaluationComponent',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 3. PERIODOS ACADÉMICOS Y VENTANAS ABAC-02 / ABAC-03 (eva_periodos)
  // ===========================================================================

  async listPeriods(academicYearId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const periods = await prisma.academicPeriod.findMany({
      where: academicYearId ? { academicYearId } : undefined,
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
        },
        _count: {
          select: { indicators: true, activities: true, periodGrades: true, attendance: true },
        },
      },
      orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
    });
    const now = new Date();
    return periods.map((p) => this.serializePeriod(p, now));
  }

  private async validatePeriodsTotalWeight(
    prisma: PrismaLike,
    academicYearId: string,
    nextWeightPct: number,
    excludeId?: string,
  ) {
    const periods = await prisma.academicPeriod.findMany({
      where: { academicYearId },
      select: { id: true, weightPct: true },
    });
    const otherSum = periods
      .filter((p) => p.id !== excludeId)
      .reduce((acc, p) => acc + toNum(p.weightPct), 0);

    if (otherSum + nextWeightPct > 100.001) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La suma de pesos de periodos del año lectivo (${(otherSum + nextWeightPct).toFixed(2)}%) supera el 100%. Disponible: ${Math.max(0, 100 - otherSum).toFixed(2)}%.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'weightPct',
            message: `Máximo disponible: ${Math.max(0, 100 - otherSum).toFixed(2)}%.`,
          },
        ],
      );
    }
  }

  async createPeriod(
    dto: AcademicPeriodCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Año lectivo no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const dup = await prisma.academicPeriod.findUnique({
      where: {
        academicYearId_periodNumber: {
          academicYearId: dto.academicYearId,
          periodNumber: dto.periodNumber,
        },
      },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe el periodo #${dto.periodNumber} para el año lectivo ${year.name}.`,
        HttpStatus.CONFLICT,
        [{ field: 'periodNumber', message: 'Número de periodo duplicado en este año.' }],
      );
    }

    await this.validatePeriodsTotalWeight(prisma, dto.academicYearId, dto.weightPct);

    const created = await prisma.academicPeriod.create({
      data: {
        academicYearId: dto.academicYearId,
        periodNumber: dto.periodNumber,
        name: dto.name,
        weightPct: dto.weightPct,
        startsAt: new Date(dto.startsAt),
        endsAt: new Date(dto.endsAt),
        gradeEntryOpensAt: new Date(dto.gradeEntryOpensAt),
        gradeEntryClosesAt: new Date(dto.gradeEntryClosesAt),
        status: dto.status ?? 'UPCOMING',
        closedAt: dto.status === 'CLOSED' ? new Date() : null,
      },
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
        },
        _count: {
          select: { indicators: true, activities: true, periodGrades: true, attendance: true },
        },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIOD_CREATED',
      entityType: 'AcademicPeriod',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return this.serializePeriod(created);
  }

  async generatePeriodsForYear(
    dto: AcademicPeriodGenerateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Año lectivo no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const existingCount = await prisma.academicPeriod.count({
      where: { academicYearId: year.id },
    });
    if (existingCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año lectivo ${year.name} ya tiene ${existingCount} periodo(s) creado(s). Edítalos individualmente o elimínalos antes de regenerar.`,
        HttpStatus.CONFLICT,
      );
    }

    const activeScale = await this.getActiveScaleFull(prisma);
    const count = dto.periodsCount ?? activeScale.periodsCount;
    const totalMs = Math.max(1000 * 60 * 60 * 24 * count, year.endsAt.getTime() - year.startsAt.getTime());
    const sliceMs = Math.floor(totalMs / count);
    const baseWeight = Math.floor((100 / count) * 100) / 100;
    const now = new Date();

    const createdPeriods = await prisma.$transaction(async (tx) => {
      const rows = [];
      for (let i = 0; i < count; i += 1) {
        const startsAt = new Date(year.startsAt.getTime() + sliceMs * i);
        const endsAt =
          i === count - 1
            ? new Date(year.endsAt.getTime())
            : new Date(year.startsAt.getTime() + sliceMs * (i + 1) - 1000);
        const weightPct =
          i === count - 1
            ? Number((100 - baseWeight * (count - 1)).toFixed(2))
            : baseWeight;

        const isFirstOpen = i === 0 && dto.openFirstPeriod !== false;
        let gradeEntryOpensAt = new Date(startsAt.getTime());
        let gradeEntryClosesAt = new Date(endsAt.getTime());

        if (isFirstOpen) {
          if (now < gradeEntryOpensAt) {
            gradeEntryOpensAt = new Date(now.getTime() - 60 * 60 * 1000);
          }
          if (now > gradeEntryClosesAt) {
            gradeEntryClosesAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
          }
        }

        const p = await tx.academicPeriod.create({
          data: {
            academicYearId: year.id,
            periodNumber: i + 1,
            name: `Periodo ${i + 1}`,
            weightPct,
            startsAt,
            endsAt,
            gradeEntryOpensAt,
            gradeEntryClosesAt,
            status: isFirstOpen ? 'OPEN' : 'UPCOMING',
          },
          include: {
            academicYear: {
              select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
            },
            _count: {
              select: { indicators: true, activities: true, periodGrades: true, attendance: true },
            },
          },
        });
        rows.push(p);
      }
      return rows;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIODS_GENERATED',
      entityType: 'AcademicYear',
      entityId: year.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        academicYearId: year.id,
        count,
        periodIds: createdPeriods.map((p) => p.id),
      },
    });

    if (dto.openFirstPeriod !== false && createdPeriods[0]) {
      await this.notificationsService.notifyRoles(['TEACHER'], {
        category: 'GRADING_PERIOD',
        severity: 'INFO',
        title: `Periodo habilitado: ${createdPeriods[0].name} (${year.yearCode})`,
        message: `La ventana de digitación de calificaciones 5D para ${createdPeriods[0].name} ya se encuentra abierta.`,
        targetUrl: '/docente?section=grades',
        entityType: 'AcademicPeriod',
        entityId: createdPeriods[0].id,
      });
    }

    return createdPeriods.map((p) => this.serializePeriod(p, now));
  }

  async updatePeriod(
    id: string,
    dto: AcademicPeriodUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicPeriod.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.periodNumber !== undefined && dto.periodNumber !== existing.periodNumber) {
      const dup = await prisma.academicPeriod.findUnique({
        where: {
          academicYearId_periodNumber: {
            academicYearId: existing.academicYearId,
            periodNumber: dto.periodNumber,
          },
        },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe el periodo #${dto.periodNumber} en este año lectivo.`,
          HttpStatus.CONFLICT,
          [{ field: 'periodNumber', message: 'Número de periodo duplicado.' }],
        );
      }
    }

    if (dto.weightPct !== undefined) {
      await this.validatePeriodsTotalWeight(prisma, existing.academicYearId, dto.weightPct, id);
    }

    const nextStartsAt = dto.startsAt ? new Date(dto.startsAt) : existing.startsAt;
    const nextEndsAt = dto.endsAt ? new Date(dto.endsAt) : existing.endsAt;
    const nextOpensAt = dto.gradeEntryOpensAt
      ? new Date(dto.gradeEntryOpensAt)
      : existing.gradeEntryOpensAt;
    const nextClosesAt = dto.gradeEntryClosesAt
      ? new Date(dto.gradeEntryClosesAt)
      : existing.gradeEntryClosesAt;

    if (nextEndsAt <= nextStartsAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de cierre del periodo debe ser posterior al inicio.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'endsAt', message: 'Debe ser posterior a la fecha de inicio.' }],
      );
    }
    if (nextClosesAt <= nextOpensAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El cierre de ventana de digitación debe ser posterior a la apertura.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'gradeEntryClosesAt', message: 'Debe ser posterior a la apertura.' }],
      );
    }

    const updated = await prisma.academicPeriod.update({
      where: { id },
      data: {
        ...(dto.periodNumber !== undefined ? { periodNumber: dto.periodNumber } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.weightPct !== undefined ? { weightPct: dto.weightPct } : {}),
        startsAt: nextStartsAt,
        endsAt: nextEndsAt,
        gradeEntryOpensAt: nextOpensAt,
        gradeEntryClosesAt: nextClosesAt,
        ...(dto.status !== undefined
          ? {
              status: dto.status,
              closedAt: dto.status === 'CLOSED' ? existing.closedAt ?? new Date() : null,
            }
          : {}),
      },
      include: {
        academicYear: {
          select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
        },
        _count: {
          select: { indicators: true, activities: true, periodGrades: true, attendance: true },
        },
      },
    });

    if (dto.status === 'CLOSED' && existing.status !== 'CLOSED') {
      await prisma.periodSubjectGrade.updateMany({
        where: { academicPeriodId: id },
        data: { isLocked: true },
      });
      await this.recalculateFinalsForPeriod(prisma, id, existing.academicYearId);
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIOD_UPDATED',
      entityType: 'AcademicPeriod',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return this.serializePeriod(updated);
  }

  async changePeriodStatus(
    id: string,
    dto: AcademicPeriodStatusChangeInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicPeriod.findUnique({
      where: { id },
      include: { academicYear: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const nextOpensAt = dto.gradeEntryOpensAt
      ? new Date(dto.gradeEntryOpensAt)
      : existing.gradeEntryOpensAt;
    const nextClosesAt = dto.gradeEntryClosesAt
      ? new Date(dto.gradeEntryClosesAt)
      : existing.gradeEntryClosesAt;

    if (nextClosesAt <= nextOpensAt) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de cierre de ventana debe ser posterior a la apertura.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const { updated, lockedCount, recalculatedCount } = await prisma.$transaction(async (tx) => {
      const updatedPeriod = await tx.academicPeriod.update({
        where: { id },
        data: {
          status: dto.status,
          gradeEntryOpensAt: nextOpensAt,
          gradeEntryClosesAt: nextClosesAt,
          closedAt: dto.status === 'CLOSED' ? new Date() : null,
        },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
          },
          _count: {
            select: { indicators: true, activities: true, periodGrades: true, attendance: true },
          },
        },
      });

      let locked = 0;
      let recalc = 0;

      if (dto.status === 'CLOSED') {
        const res = await tx.periodSubjectGrade.updateMany({
          where: { academicPeriodId: id },
          data: { isLocked: true },
        });
        locked = res.count;
        recalc = await this.recalculateFinalsForPeriod(tx, id, existing.academicYearId);
      } else if (dto.status === 'OPEN' && existing.status === 'CLOSED') {
        const res = await tx.periodSubjectGrade.updateMany({
          where: { academicPeriodId: id },
          data: { isLocked: false },
        });
        locked = res.count;
      }

      return { updated: updatedPeriod, lockedCount: locked, recalculatedCount: recalc };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action:
        dto.status === 'CLOSED'
          ? 'ACADEMIC_PERIOD_CLOSED'
          : dto.status === 'OPEN'
            ? 'ACADEMIC_PERIOD_OPENED'
            : 'ACADEMIC_PERIOD_STATUS_CHANGED',
      entityType: 'AcademicPeriod',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: { status: existing.status, closedAt: existing.closedAt },
      after: {
        status: updated.status,
        closedAt: updated.closedAt,
        reason: dto.reason ?? null,
        lockedCount,
        recalculatedCount,
      },
    });

    if (dto.status === 'OPEN') {
      await this.notificationsService.notifyRoles(['TEACHER'], {
        category: 'GRADING_PERIOD',
        severity: 'INFO',
        title: `Ventana 5D abierta: ${updated.name}`,
        message: `Ya puedes registrar actividades y calificaciones para ${updated.name} (${existing.academicYear.name}) hasta ${nextClosesAt.toLocaleString('es-CO')}.`,
        targetUrl: '/docente?section=grades',
        entityType: 'AcademicPeriod',
        entityId: updated.id,
      });
    } else if (dto.status === 'CLOSED') {
      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'ACADEMIC_COORDINATOR', 'TEACHER'], {
        category: 'GRADING_PERIOD',
        severity: 'WARNING',
        title: `Periodo cerrado e inmutable: ${updated.name}`,
        message: `Se cerraron y bloquearon ${lockedCount} calificaciones (ABAC-03) y se recalcularon ${recalculatedCount} definitivas acumuladas.`,
        targetUrl: '/admin?section=GRADING_PERIODS',
        entityType: 'AcademicPeriod',
        entityId: updated.id,
      });
    }

    return {
      period: this.serializePeriod(updated),
      lockedCount,
      recalculatedCount,
    };
  }

  async deletePeriod(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicPeriod.findUnique({
      where: { id },
      include: {
        _count: {
          select: { activities: true, periodGrades: true, attendance: true },
        },
      },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (
      existing._count.periodGrades > 0 ||
      existing._count.activities > 0 ||
      existing._count.attendance > 0
    ) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'No se puede eliminar un periodo que ya contiene calificaciones, actividades o registros de asistencia.',
        HttpStatus.CONFLICT,
      );
    }

    await prisma.academicPeriod.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_PERIOD_DELETED',
      entityType: 'AcademicPeriod',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 4. LOGROS E INDICADORES (eva_logros)
  // ===========================================================================

  async listIndicators(
    filters: { academicPeriodId?: string; subjectId?: string; academicYearId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const isGlobalReader = this.abacService.hasGlobalGradesReadRole(actor);

    let allowedSubjectIds: string[] | undefined;
    if (!isGlobalReader) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile || !teacherProfile.isActive) {
        return [];
      }
      const loads = await prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacherProfile.id,
          isActive: true,
          academicGroup: {
            deletedAt: null,
            ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
          },
        },
        select: { subjectId: true },
        distinct: ['subjectId'],
      });
      allowedSubjectIds = loads.map((l) => l.subjectId);
      if (filters.subjectId && !allowedSubjectIds.includes(filters.subjectId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No tienes carga docente en esta asignatura para consultar sus logros (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
      if (allowedSubjectIds.length === 0) return [];
    }

    return prisma.achievementIndicator.findMany({
      where: {
        ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        ...(filters.subjectId
          ? { subjectId: filters.subjectId }
          : allowedSubjectIds
            ? { subjectId: { in: allowedSubjectIds } }
            : {}),
        ...(filters.academicYearId
          ? { academicPeriod: { academicYearId: filters.academicYearId } }
          : {}),
      },
      include: {
        academicPeriod: {
          select: { id: true, periodNumber: true, name: true, status: true, academicYearId: true },
        },
        subject: {
          select: {
            id: true,
            code: true,
            name: true,
            area: { select: { id: true, code: true, name: true } },
          },
        },
      },
      orderBy: [
        { academicPeriod: { periodNumber: 'asc' } },
        { subject: { name: 'asc' } },
        { code: 'asc' },
      ],
    });
  }

  async createIndicator(
    dto: AchievementIndicatorCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherSubjectAccess(
      actor,
      dto.subjectId,
      period.academicYearId,
      'write',
    );

    if (period.status === 'CLOSED' && !actor.permissions.includes('grades:modify_closed')) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se pueden agregar logros a un periodo académico cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    const dup = await prisma.achievementIndicator.findUnique({
      where: {
        academicPeriodId_subjectId_code: {
          academicPeriodId: dto.academicPeriodId,
          subjectId: dto.subjectId,
          code: dto.code,
        },
      },
    });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe el logro con código "${dto.code}" para esta asignatura y periodo.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: 'Código de logro duplicado en este periodo.' }],
      );
    }

    const created = await prisma.achievementIndicator.create({
      data: {
        academicPeriodId: dto.academicPeriodId,
        subjectId: dto.subjectId,
        code: dto.code,
        description: dto.description,
      },
      include: {
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        subject: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACHIEVEMENT_INDICATOR_CREATED',
      entityType: 'AchievementIndicator',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: created,
    });

    return created;
  }

  async updateIndicator(
    id: string,
    dto: AchievementIndicatorUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.achievementIndicator.findUnique({
      where: { id },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Logro no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherSubjectAccess(
      actor,
      existing.subjectId,
      existing.academicPeriod.academicYearId,
      'write',
    );

    if (
      existing.academicPeriod.status === 'CLOSED' &&
      !actor.permissions.includes('grades:modify_closed')
    ) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se pueden modificar logros en un periodo cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    if (dto.code && dto.code !== existing.code) {
      const dup = await prisma.achievementIndicator.findUnique({
        where: {
          academicPeriodId_subjectId_code: {
            academicPeriodId: existing.academicPeriodId,
            subjectId: existing.subjectId,
            code: dto.code,
          },
        },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe el logro "${dto.code}" para esta asignatura y periodo.`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: 'Código de logro duplicado.' }],
        );
      }
    }

    const updated = await prisma.achievementIndicator.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
      },
      include: {
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        subject: { select: { id: true, code: true, name: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACHIEVEMENT_INDICATOR_UPDATED',
      entityType: 'AchievementIndicator',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return updated;
  }

  async deleteIndicator(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.achievementIndicator.findUnique({
      where: { id },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Logro no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherSubjectAccess(
      actor,
      existing.subjectId,
      existing.academicPeriod.academicYearId,
      'write',
    );

    if (
      existing.academicPeriod.status === 'CLOSED' &&
      !actor.permissions.includes('grades:modify_closed')
    ) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se pueden eliminar logros en un periodo cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    await prisma.achievementIndicator.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACHIEVEMENT_INDICATOR_DELETED',
      entityType: 'AchievementIndicator',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 5. ACTIVIDADES EVALUATIVAS (eva_actividades) — ABAC-01, ABAC-02, ABAC-03
  // ===========================================================================

  async listActivities(
    filters: {
      teacherAssignmentId?: string;
      academicGroupId?: string;
      subjectId?: string;
      academicPeriodId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    if (filters.teacherAssignmentId) {
      await this.abacService.assertTeacherAssignmentAccess(
        actor,
        filters.teacherAssignmentId,
        'read',
      );
    } else if (filters.academicGroupId && filters.subjectId) {
      await this.abacService.assertTeacherLoadAccess(
        actor,
        filters.academicGroupId,
        filters.subjectId,
        'read',
      );
    } else if (!this.abacService.hasGlobalGradesReadRole(actor)) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile) return [];
      const rows = await prisma.gradeActivity.findMany({
        where: {
          deletedAt: null,
          teacherAssignment: { teacherId: teacherProfile.id, isActive: true },
          ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        },
        include: {
          evaluationComponent: true,
          academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
          teacherAssignment: {
            include: {
              academicGroup: { select: { id: true, code: true, name: true } },
              subject: { select: { id: true, code: true, name: true } },
            },
          },
          _count: { select: { scores: true } },
        },
        orderBy: [{ createdAt: 'asc' }],
      });
      return rows.map((r) => ({ ...r, weightPct: toNum(r.weightPct) }));
    }

    const rows = await prisma.gradeActivity.findMany({
      where: {
        deletedAt: null,
        ...(filters.teacherAssignmentId
          ? { teacherAssignmentId: filters.teacherAssignmentId }
          : {}),
        ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        ...(filters.academicGroupId || filters.subjectId
          ? {
              teacherAssignment: {
                ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
                ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
              },
            }
          : {}),
      },
      include: {
        evaluationComponent: true,
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        teacherAssignment: {
          include: {
            academicGroup: { select: { id: true, code: true, name: true } },
            subject: { select: { id: true, code: true, name: true } },
          },
        },
        _count: { select: { scores: true } },
      },
      orderBy: [{ evaluationComponent: { sortOrder: 'asc' } }, { createdAt: 'asc' }],
    });

    return rows.map((r) => ({
      ...r,
      weightPct: toNum(r.weightPct),
      evaluationComponent: r.evaluationComponent
        ? { ...r.evaluationComponent, weightPct: toNum(r.evaluationComponent.weightPct) }
        : null,
    }));
  }

  async createActivity(
    dto: GradeActivityCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );

    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (period.academicYearId !== assignment.academicGroup.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo seleccionado no corresponde al año lectivo del grupo asignado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const minReasonLength = await this.getClosedJustificationMinLength();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      minReasonLength,
    });

    if (dto.evaluationComponentId) {
      const comp = await prisma.evaluationComponent.findUnique({
        where: { id: dto.evaluationComponentId },
      });
      if (!comp) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Componente de evaluación 5D no encontrado.',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const created = await prisma.gradeActivity.create({
      data: {
        teacherAssignmentId: dto.teacherAssignmentId,
        academicPeriodId: dto.academicPeriodId,
        evaluationComponentId: dto.evaluationComponentId ?? null,
        title: dto.title,
        description: dto.description ?? null,
        weightPct: dto.weightPct,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      },
      include: {
        evaluationComponent: true,
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_ACTIVITY_CREATED_IN_CLOSED_PERIOD'
        : 'GRADE_ACTIVITY_CREATED',
      entityType: 'GradeActivity',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        ...created,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return {
      ...created,
      weightPct: toNum(created.weightPct),
      evaluationComponent: created.evaluationComponent
        ? { ...created.evaluationComponent, weightPct: toNum(created.evaluationComponent.weightPct) }
        : null,
    };
  }

  async updateActivity(
    id: string,
    dto: GradeActivityUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeActivity.findFirst({
      where: { id, deletedAt: null },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actividad evaluativa no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    const minReasonLength = await this.getClosedJustificationMinLength();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason: dto.closedModifyReason, minReasonLength },
    );

    const updated = await prisma.gradeActivity.update({
      where: { id },
      data: {
        ...(dto.evaluationComponentId !== undefined
          ? { evaluationComponentId: dto.evaluationComponentId }
          : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.weightPct !== undefined ? { weightPct: dto.weightPct } : {}),
        ...(dto.dueDate !== undefined ? { dueDate: dto.dueDate ? new Date(dto.dueDate) : null } : {}),
      },
      include: {
        evaluationComponent: true,
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_ACTIVITY_UPDATED_IN_CLOSED_PERIOD'
        : 'GRADE_ACTIVITY_UPDATED',
      entityType: 'GradeActivity',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: { ...updated, closedModifyReason: windowCheck.closedModifyReason },
    });

    return {
      ...updated,
      weightPct: toNum(updated.weightPct),
      evaluationComponent: updated.evaluationComponent
        ? { ...updated.evaluationComponent, weightPct: toNum(updated.evaluationComponent.weightPct) }
        : null,
    };
  }

  async deleteActivity(
    id: string,
    closedModifyReason: string | undefined,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeActivity.findFirst({
      where: { id, deletedAt: null },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actividad evaluativa no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    const minReasonLength = await this.getClosedJustificationMinLength();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason, minReasonLength },
    );

    await prisma.gradeActivity.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_ACTIVITY_DELETED',
      entityType: 'GradeActivity',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: { deletedAt: new Date().toISOString(), closedModifyReason: windowCheck.closedModifyReason },
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 6. PLANILLA 5D POR PERIODO (LECTURA + GUARDADO BATCH + CÁLCULO AUTOMÁTICO)
  // ===========================================================================

  async getGradebookSheet(
    query: { academicGroupId: string; subjectId: string; academicPeriodId: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const access = await this.abacService.assertTeacherLoadAccess(
      actor,
      query.academicGroupId,
      query.subjectId,
      'read',
    );

    const [activeScale, period, subject] = await Promise.all([
      this.getActiveScaleFull(prisma),
      prisma.academicPeriod.findUnique({
        where: { id: query.academicPeriodId },
        include: {
          academicYear: {
            select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true },
          },
        },
      }),
      prisma.subject.findFirst({
        where: { id: query.subjectId, deletedAt: null },
        include: { area: { select: { id: true, code: true, name: true } } },
      }),
    ]);

    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (!subject) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Asignatura no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (period.academicYearId !== access.group.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo académico no pertenece al año lectivo del grupo seleccionado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Matrículas activas del grupo
    const enrollments = await prisma.enrollment.findMany({
      where: {
        academicGroupId: query.academicGroupId,
        academicYearId: access.group.academicYearId,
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
            hasPiar: true,
          },
        },
      },
      orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
    });

    // Actividades del grupo+asignatura en el periodo
    const activitiesRaw = await prisma.gradeActivity.findMany({
      where: {
        academicPeriodId: query.academicPeriodId,
        deletedAt: null,
        teacherAssignment: {
          academicGroupId: query.academicGroupId,
          subjectId: query.subjectId,
          ...(access.isTeacherScoped && access.teacherAssignment
            ? { id: access.teacherAssignment.id }
            : {}),
        },
      },
      include: {
        evaluationComponent: true,
        scores: true,
      },
      orderBy: [{ evaluationComponent: { sortOrder: 'asc' } }, { createdAt: 'asc' }],
    });

    const enrollmentIds = enrollments.map((e) => e.id);

    const [periodGrades, indicators, absenceGroups] = await Promise.all([
      prisma.periodSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          subjectId: query.subjectId,
          academicPeriodId: query.academicPeriodId,
        },
        include: { performanceLevel: true },
      }),
      prisma.achievementIndicator.findMany({
        where: {
          academicPeriodId: query.academicPeriodId,
          subjectId: query.subjectId,
        },
        orderBy: { code: 'asc' },
      }),
      prisma.attendanceRecord.groupBy({
        by: ['enrollmentId'],
        where: {
          academicGroupId: query.academicGroupId,
          academicPeriodId: query.academicPeriodId,
          status: 'ABSENT',
          OR: [{ subjectId: query.subjectId }, { subjectId: null }],
        },
        _count: { id: true },
      }),
    ]);

    const gradeByEnrollment = new Map(periodGrades.map((g) => [g.enrollmentId, g]));
    const absencesByEnrollment = new Map(
      absenceGroups.map((row) => [row.enrollmentId, row._count.id]),
    );

    const scaleMath = this.toScaleMath(activeScale);
    const activitiesMath = activitiesRaw.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: toNum(a.weightPct),
    }));

    // Mapa actividad -> enrollmentId -> score
    const scoreMatrix = new Map<string, Map<string, { score: number; observations: string | null }>>();
    for (const act of activitiesRaw) {
      for (const s of act.scores) {
        let studentMap = scoreMatrix.get(s.enrollmentId);
        if (!studentMap) {
          studentMap = new Map();
          scoreMatrix.set(s.enrollmentId, studentMap);
        }
        studentMap.set(act.id, { score: toNum(s.score), observations: s.observations });
      }
    }

    const serializedPeriod = this.serializePeriod(period);
    const anyLocked = periodGrades.some((g) => g.isLocked);
    const isClosedOrLocked = period.status === 'CLOSED' || anyLocked;
    const isManager = this.abacService.isAcademicManager(actor);
    const canModifyClosed = actor.permissions.includes('grades:modify_closed');
    const canWrite = actor.permissions.includes('grades:write');

    const canEditNow =
      canWrite &&
      (isClosedOrLocked
        ? canModifyClosed
        : isManager || serializedPeriod.isTeacherWindowOpen);

    const rows = enrollments.map((enr) => {
      const saved = gradeByEnrollment.get(enr.id) ?? null;
      const studentActScores = scoreMatrix.get(enr.id) ?? new Map();
      const numericMap = new Map<string, number>();
      const activityScoresRecord: Record<string, { score: number; observations: string | null }> = {};
      for (const [actId, entry] of studentActScores.entries()) {
        numericMap.set(actId, entry.score);
        activityScoresRecord[actId] = entry;
      }

      const computed = computeActivitiesPeriodScore(
        scaleMath,
        activeScale.evaluationComponents,
        activitiesMath,
        numericMap,
      );

      const trackedAbsences = absencesByEnrollment.get(enr.id) ?? 0;

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          ...enr.student,
          fullName: [
            enr.student.lastName,
            enr.student.secondLastName,
            enr.student.firstName,
            enr.student.middleName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        activityScores: activityScoresRecord,
        componentBreakdown: computed.componentBreakdown,
        computedNumericScore: computed.numericScore,
        grade: saved
          ? {
              id: saved.id,
              numericScore: toNum(saved.numericScore),
              recoveryScore: saved.recoveryScore !== null ? toNum(saved.recoveryScore) : null,
              finalPeriodScore: toNum(saved.finalPeriodScore),
              performanceLevelId: saved.performanceLevelId,
              performanceLevel: saved.performanceLevel
                ? {
                    id: saved.performanceLevel.id,
                    code: saved.performanceLevel.code,
                    label: saved.performanceLevel.label,
                    isPassing: saved.performanceLevel.isPassing,
                    badgeColorHex: saved.performanceLevel.badgeColorHex,
                  }
                : null,
              absencesCount: saved.absencesCount,
              teacherComments: saved.teacherComments,
              isLocked: saved.isLocked,
              closedModifyReason: saved.closedModifyReason,
              closedModifiedById: saved.closedModifiedById,
              updatedAt: saved.updatedAt.toISOString(),
            }
          : null,
        trackedAttendanceAbsences: trackedAbsences,
      };
    });

    const gradedRows = rows.filter((r) => r.grade !== null);
    const avgScore =
      gradedRows.length > 0
        ? roundScore(
            gradedRows.reduce((acc, r) => acc + (r.grade?.finalPeriodScore ?? 0), 0) /
              gradedRows.length,
            activeScale.decimalPlaces,
            activeScale.roundingMode,
          )
        : null;
    const passingCount = gradedRows.filter(
      (r) => (r.grade?.finalPeriodScore ?? 0) >= activeScale.passingScore - 1e-6,
    ).length;

    return {
      scale: activeScale,
      period: serializedPeriod,
      group: access.group,
      subject,
      teacherAssignment: access.teacherAssignment,
      indicators,
      activities: activitiesRaw.map((a) => ({
        id: a.id,
        teacherAssignmentId: a.teacherAssignmentId,
        academicPeriodId: a.academicPeriodId,
        evaluationComponentId: a.evaluationComponentId,
        evaluationComponent: a.evaluationComponent
          ? {
              id: a.evaluationComponent.id,
              code: a.evaluationComponent.code,
              name: a.evaluationComponent.name,
              weightPct: toNum(a.evaluationComponent.weightPct),
            }
          : null,
        title: a.title,
        description: a.description,
        weightPct: toNum(a.weightPct),
        dueDate: a.dueDate ? a.dueDate.toISOString() : null,
      })),
      permissions: {
        canEditNow,
        requiresClosedOverride: isClosedOrLocked && canModifyClosed,
        isClosedOrLocked,
        abacReason: !canEditNow
          ? isClosedOrLocked
            ? 'Periodo cerrado o notas bloqueadas (ABAC-03).'
            : 'Ventana temporal de digitación cerrada para docentes (ABAC-02).'
          : null,
      },
      summary: {
        totalStudents: rows.length,
        gradedCount: gradedRows.length,
        passingCount,
        failingCount: gradedRows.length - passingCount,
        averageScore: avgScore,
      },
      rows,
    };
  }

  async saveActivityScoresBatch(
    dto: ActivityScoresBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activity = await prisma.gradeActivity.findFirst({
      where: { id: dto.activityId, deletedAt: null },
      include: {
        academicPeriod: true,
        teacherAssignment: {
          include: { academicGroup: true, subject: true },
        },
      },
    });
    if (!activity) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Actividad evaluativa no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherAssignmentAccess(
      actor,
      activity.teacherAssignmentId,
      'write',
    );

    const activeScale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(activeScale);

    const enrollmentIds = dto.scores.map((s) => s.enrollmentId);
    const existingGrades = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollmentId: { in: enrollmentIds },
        subjectId: activity.teacherAssignment.subjectId,
        academicPeriodId: activity.academicPeriodId,
      },
    });
    const hasLockedGrade = existingGrades.some((g) => g.isLocked);

    const minReasonLength = await this.getClosedJustificationMinLength();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      activity.academicPeriod,
      {
        hasLockedGrade,
        closedModifyReason: dto.closedModifyReason,
        minReasonLength,
      },
    );

    // Validar rango de todas las notas contra la escala 5D
    for (let i = 0; i < dto.scores.length; i += 1) {
      this.assertScoreInScaleRange(
        dto.scores[i].score,
        scaleMath,
        `scores.${i}.score`,
        'La nota de la actividad',
      );
    }

    // Verificar que las matrículas pertenecen al grupo
    const validEnrollments = await prisma.enrollment.findMany({
      where: {
        id: { in: enrollmentIds },
        academicGroupId: activity.teacherAssignment.academicGroupId,
        deletedAt: null,
      },
      select: { id: true },
    });
    const validSet = new Set(validEnrollments.map((e) => e.id));
    for (const s of dto.scores) {
      if (!validSet.has(s.enrollmentId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La matrícula ${s.enrollmentId} no pertenece al grupo de esta actividad.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of dto.scores) {
        const rounded = roundScore(item.score, scaleMath.decimalPlaces, scaleMath.roundingMode);
        await tx.activityScore.upsert({
          where: {
            activityId_enrollmentId: {
              activityId: activity.id,
              enrollmentId: item.enrollmentId,
            },
          },
          update: {
            score: rounded,
            observations: item.observations ?? null,
          },
          create: {
            activityId: activity.id,
            enrollmentId: item.enrollmentId,
            score: rounded,
            observations: item.observations ?? null,
          },
        });
      }

      // Recalcular PeriodSubjectGrade y FinalSubjectGrade para cada estudiante afectado
      await this.recalculatePeriodAndFinalForEnrollments(
        tx,
        {
          academicGroupId: activity.teacherAssignment.academicGroupId,
          subjectId: activity.teacherAssignment.subjectId,
          academicPeriodId: activity.academicPeriodId,
          academicYearId: activity.academicPeriod.academicYearId,
          teacherAssignmentId: activity.teacherAssignmentId,
          enrollmentIds,
          periodIsClosed: activity.academicPeriod.status === 'CLOSED',
          closedOverride: windowCheck.isClosedOverride
            ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
            : null,
        },
        activeScale,
      );
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'ACTIVITY_SCORES_SAVED',
      entityType: 'GradeActivity',
      entityId: activity.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        activityId: activity.id,
        count: dto.scores.length,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    if (windowCheck.isClosedOverride) {
      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'RECTOR'], {
        category: 'GRADING_AUDIT',
        severity: 'WARNING',
        title: `Modificación auditada en periodo cerrado (${activity.academicPeriod.name})`,
        message: `${actor.email} modificó ${dto.scores.length} nota(s) de actividad en ${activity.teacherAssignment.subject.name}. Motivo: "${windowCheck.closedModifyReason}".`,
        targetUrl: '/admin?section=GRADING_GRADEBOOK',
        entityType: 'AcademicPeriod',
        entityId: activity.academicPeriodId,
      });
    }

    return { savedCount: dto.scores.length, activityId: activity.id };
  }

  async savePeriodGradesBatch(
    dto: PeriodGradesBatchInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const access = await this.abacService.assertTeacherLoadAccess(
      actor,
      dto.academicGroupId,
      dto.subjectId,
      'write',
    );

    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (period.academicYearId !== access.group.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo seleccionado no corresponde al año lectivo del grupo.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const activeScale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(activeScale);

    const enrollmentIds = dto.entries.map((e) => e.enrollmentId);
    const existingGrades = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollmentId: { in: enrollmentIds },
        subjectId: dto.subjectId,
        academicPeriodId: dto.academicPeriodId,
      },
    });
    const existingMap = new Map(existingGrades.map((g) => [g.enrollmentId, g]));
    const hasLockedGrade = existingGrades.some((g) => g.isLocked);

    // Evaluar ABAC-03 y ABAC-02
    const minReasonLength = await this.getClosedJustificationMinLength();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      hasLockedGrade,
      closedModifyReason: dto.closedModifyReason,
      minReasonLength,
    });

    // Validar matrículas del grupo
    const validEnrollments = await prisma.enrollment.findMany({
      where: {
        id: { in: enrollmentIds },
        academicGroupId: dto.academicGroupId,
        deletedAt: null,
      },
      select: { id: true },
    });
    const validSet = new Set(validEnrollments.map((e) => e.id));

    for (let i = 0; i < dto.entries.length; i += 1) {
      const entry = dto.entries[i];
      if (!validSet.has(entry.enrollmentId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La matrícula ${entry.enrollmentId} no corresponde al grupo seleccionado.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (entry.numericScore !== undefined) {
        this.assertScoreInScaleRange(
          entry.numericScore,
          scaleMath,
          `entries.${i}.numericScore`,
          'La nota del periodo',
        );
      }
      if (entry.recoveryScore !== undefined && entry.recoveryScore !== null) {
        if (!scaleMath.enablePeriodRecovery) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'La escala 5D activa tiene deshabilitadas las nivelaciones de periodo.',
            HttpStatus.BAD_REQUEST,
            [{ field: `entries.${i}.recoveryScore`, message: 'Nivelaciones de periodo deshabilitadas.' }],
          );
        }
        this.assertScoreInScaleRange(
          entry.recoveryScore,
          scaleMath,
          `entries.${i}.recoveryScore`,
          'La nota de nivelación',
        );
      }
      if (entry.activityScores) {
        for (const aScore of entry.activityScores) {
          if (aScore.score !== null) {
            this.assertScoreInScaleRange(
              aScore.score,
              scaleMath,
              `entries.${i}.activityScores`,
              'La nota de actividad',
            );
          }
        }
      }
    }

    // Actividades activas del grupo+asignatura+periodo
    const activities = await prisma.gradeActivity.findMany({
      where: {
        academicPeriodId: dto.academicPeriodId,
        deletedAt: null,
        teacherAssignment: {
          academicGroupId: dto.academicGroupId,
          subjectId: dto.subjectId,
        },
      },
      select: { id: true, evaluationComponentId: true, weightPct: true },
    });
    const allowedActivityIds = new Set(activities.map((a) => a.id));
    const activitiesMath = activities.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: toNum(a.weightPct),
    }));

    const resolvedAssignmentId = dto.teacherAssignmentId ?? access.teacherAssignment?.id ?? null;

    const beforeSnapshot = existingGrades.map((g) => ({
      enrollmentId: g.enrollmentId,
      numericScore: toNum(g.numericScore),
      recoveryScore: g.recoveryScore !== null ? toNum(g.recoveryScore) : null,
      finalPeriodScore: toNum(g.finalPeriodScore),
      isLocked: g.isLocked,
    }));

    const savedGrades = await prisma.$transaction(async (tx) => {
      const results = [];

      // Contar ausencias actuales desde asi_asistencias
      const absenceRows = await tx.attendanceRecord.groupBy({
        by: ['enrollmentId'],
        where: {
          academicGroupId: dto.academicGroupId,
          academicPeriodId: dto.academicPeriodId,
          enrollmentId: { in: enrollmentIds },
          status: 'ABSENT',
          OR: [{ subjectId: dto.subjectId }, { subjectId: null }],
        },
        _count: { id: true },
      });
      const absenceMap = new Map(absenceRows.map((r) => [r.enrollmentId, r._count.id]));

      for (const entry of dto.entries) {
        // 1. Guardar notas de actividades si se enviaron en la planilla
        if (entry.activityScores && entry.activityScores.length > 0) {
          for (const aScore of entry.activityScores) {
            if (!allowedActivityIds.has(aScore.activityId)) continue;
            if (aScore.score === null) {
              await tx.activityScore.deleteMany({
                where: { activityId: aScore.activityId, enrollmentId: entry.enrollmentId },
              });
            } else {
              const roundedAct = roundScore(
                aScore.score,
                scaleMath.decimalPlaces,
                scaleMath.roundingMode,
              );
              await tx.activityScore.upsert({
                where: {
                  activityId_enrollmentId: {
                    activityId: aScore.activityId,
                    enrollmentId: entry.enrollmentId,
                  },
                },
                update: {
                  score: roundedAct,
                  observations: aScore.observations ?? null,
                },
                create: {
                  activityId: aScore.activityId,
                  enrollmentId: entry.enrollmentId,
                  score: roundedAct,
                  observations: aScore.observations ?? null,
                },
              });
            }
          }
        }

        // 2. Determinar numericScore (auto-calculado desde actividades o digitado directo)
        let numericScoreToUse: number | null =
          entry.numericScore !== undefined ? entry.numericScore : null;

        if (
          scaleMath.evaluationModel !== 'DIRECT_PERIOD_GRADE' &&
          activitiesMath.length > 0 &&
          entry.activityScores !== undefined
        ) {
          const allActScores = await tx.activityScore.findMany({
            where: {
              enrollmentId: entry.enrollmentId,
              activityId: { in: Array.from(allowedActivityIds) },
            },
            select: { activityId: true, score: true },
          });
          const scoreMap = new Map(allActScores.map((s) => [s.activityId, toNum(s.score)]));
          const computed = computeActivitiesPeriodScore(
            scaleMath,
            activeScale.evaluationComponents,
            activitiesMath,
            scoreMap,
          );
          if (computed.numericScore !== null) {
            numericScoreToUse = computed.numericScore;
          }
        }

        const existing = existingMap.get(entry.enrollmentId) ?? null;
        if (numericScoreToUse === null) {
          if (existing) {
            numericScoreToUse = toNum(existing.numericScore);
          } else {
            // Si no se envió nota ni actividades calificadas para este estudiante, omitir
            continue;
          }
        }

        const nextRecovery =
          entry.recoveryScore !== undefined
            ? entry.recoveryScore
            : existing?.recoveryScore !== null && existing?.recoveryScore !== undefined
              ? toNum(existing.recoveryScore)
              : null;

        const computedScores = computeFinalPeriodScore(numericScoreToUse, nextRecovery, scaleMath);
        const level = resolvePerformanceLevel(
          computedScores.finalPeriodScore,
          activeScale.performanceLevels as PerformanceLevelMath[],
        );

        const absencesCount =
          entry.absencesCount !== undefined
            ? entry.absencesCount
            : existing?.absencesCount ?? absenceMap.get(entry.enrollmentId) ?? 0;

        const saved = await tx.periodSubjectGrade.upsert({
          where: {
            enrollmentId_subjectId_academicPeriodId: {
              enrollmentId: entry.enrollmentId,
              subjectId: dto.subjectId,
              academicPeriodId: dto.academicPeriodId,
            },
          },
          update: {
            teacherAssignmentId: resolvedAssignmentId,
            numericScore: computedScores.numericScore,
            recoveryScore: computedScores.recoveryScore,
            finalPeriodScore: computedScores.finalPeriodScore,
            performanceLevelId: level?.id ?? null,
            absencesCount,
            ...(entry.teacherComments !== undefined
              ? { teacherComments: entry.teacherComments }
              : {}),
            isLocked: period.status === 'CLOSED' ? true : existing?.isLocked ?? false,
            ...(windowCheck.isClosedOverride
              ? {
                  closedModifyReason: windowCheck.closedModifyReason,
                  closedModifiedById: actor.sub,
                }
              : {}),
          },
          create: {
            enrollmentId: entry.enrollmentId,
            subjectId: dto.subjectId,
            academicPeriodId: dto.academicPeriodId,
            teacherAssignmentId: resolvedAssignmentId,
            numericScore: computedScores.numericScore,
            recoveryScore: computedScores.recoveryScore,
            finalPeriodScore: computedScores.finalPeriodScore,
            performanceLevelId: level?.id ?? null,
            absencesCount,
            teacherComments: entry.teacherComments ?? null,
            isLocked: period.status === 'CLOSED',
            closedModifyReason: windowCheck.isClosedOverride
              ? windowCheck.closedModifyReason
              : null,
            closedModifiedById: windowCheck.isClosedOverride ? actor.sub : null,
          },
        });

        results.push(saved);

        // 3. Recalcular definitiva anual acumulada (eva_calificaciones_finales)
        await this.recalculateSingleFinalGrade(
          tx,
          entry.enrollmentId,
          dto.subjectId,
          period.academicYearId,
          activeScale,
        );
      }

      return results;
    });

    const afterSnapshot = savedGrades.map((g) => ({
      enrollmentId: g.enrollmentId,
      numericScore: toNum(g.numericScore),
      recoveryScore: g.recoveryScore !== null ? toNum(g.recoveryScore) : null,
      finalPeriodScore: toNum(g.finalPeriodScore),
      isLocked: g.isLocked,
    }));

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'PERIOD_GRADES_SAVED',
      entityType: 'PeriodSubjectGrade',
      entityId: dto.academicPeriodId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: beforeSnapshot,
      after: {
        academicGroupId: dto.academicGroupId,
        subjectId: dto.subjectId,
        academicPeriodId: dto.academicPeriodId,
        closedModifyReason: windowCheck.closedModifyReason,
        savedCount: savedGrades.length,
        grades: afterSnapshot,
      },
    });

    if (windowCheck.isClosedOverride) {
      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'RECTOR'], {
        category: 'GRADING_AUDIT',
        severity: 'WARNING',
        title: `Override ABAC-03 en periodo cerrado (${period.name})`,
        message: `${actor.email} modificó ${savedGrades.length} calificación(es) bloqueadas en ${formatAcademicGroupLabel(access.group)}. Justificación: "${windowCheck.closedModifyReason}".`,
        targetUrl: '/admin?section=GRADING_GRADEBOOK',
        entityType: 'AcademicPeriod',
        entityId: period.id,
      });
    }

    return {
      savedCount: savedGrades.length,
      isClosedOverride: windowCheck.isClosedOverride,
      grades: afterSnapshot,
    };
  }

  private async recalculatePeriodAndFinalForEnrollments(
    tx: PrismaLike,
    params: {
      academicGroupId: string;
      subjectId: string;
      academicPeriodId: string;
      academicYearId: string;
      teacherAssignmentId: string;
      enrollmentIds: string[];
      periodIsClosed: boolean;
      closedOverride: { reason: string; modifiedById: string } | null;
    },
    activeScale: ReturnType<Grading5dService['serializeScale']>,
  ) {
    const scaleMath = this.toScaleMath(activeScale);
    const activities = await tx.gradeActivity.findMany({
      where: {
        academicPeriodId: params.academicPeriodId,
        deletedAt: null,
        teacherAssignment: {
          academicGroupId: params.academicGroupId,
          subjectId: params.subjectId,
        },
      },
      select: { id: true, evaluationComponentId: true, weightPct: true },
    });
    const activitiesMath = activities.map((a) => ({
      id: a.id,
      evaluationComponentId: a.evaluationComponentId,
      weightPct: toNum(a.weightPct),
    }));
    const activityIds = activities.map((a) => a.id);

    for (const enrollmentId of params.enrollmentIds) {
      const scores = await tx.activityScore.findMany({
        where: { enrollmentId, activityId: { in: activityIds } },
        select: { activityId: true, score: true },
      });
      const scoreMap = new Map(scores.map((s) => [s.activityId, toNum(s.score)]));
      const computed = computeActivitiesPeriodScore(
        scaleMath,
        activeScale.evaluationComponents as EvaluationComponentMath[],
        activitiesMath,
        scoreMap,
      );
      if (computed.numericScore === null) continue;

      const existing = await tx.periodSubjectGrade.findUnique({
        where: {
          enrollmentId_subjectId_academicPeriodId: {
            enrollmentId,
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
          },
        },
      });

      const recovery =
        existing?.recoveryScore !== null && existing?.recoveryScore !== undefined
          ? toNum(existing.recoveryScore)
          : null;
      const finalCalc = computeFinalPeriodScore(computed.numericScore, recovery, scaleMath);
      const level = resolvePerformanceLevel(
        finalCalc.finalPeriodScore,
        activeScale.performanceLevels as PerformanceLevelMath[],
      );

      await tx.periodSubjectGrade.upsert({
        where: {
          enrollmentId_subjectId_academicPeriodId: {
            enrollmentId,
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
          },
        },
        update: {
          teacherAssignmentId: params.teacherAssignmentId,
          numericScore: finalCalc.numericScore,
          finalPeriodScore: finalCalc.finalPeriodScore,
          performanceLevelId: level?.id ?? null,
          ...(params.closedOverride
            ? {
                closedModifyReason: params.closedOverride.reason,
                closedModifiedById: params.closedOverride.modifiedById,
              }
            : {}),
        },
        create: {
          enrollmentId,
          subjectId: params.subjectId,
          academicPeriodId: params.academicPeriodId,
          teacherAssignmentId: params.teacherAssignmentId,
          numericScore: finalCalc.numericScore,
          recoveryScore: null,
          finalPeriodScore: finalCalc.finalPeriodScore,
          performanceLevelId: level?.id ?? null,
          isLocked: params.periodIsClosed,
          closedModifyReason: params.closedOverride?.reason ?? null,
          closedModifiedById: params.closedOverride?.modifiedById ?? null,
        },
      });

      await this.recalculateSingleFinalGrade(
        tx,
        enrollmentId,
        params.subjectId,
        params.academicYearId,
        activeScale,
      );
    }
  }

  private async recalculateSingleFinalGrade(
    tx: PrismaLike,
    enrollmentId: string,
    subjectId: string,
    academicYearId: string,
    activeScale: ReturnType<Grading5dService['serializeScale']>,
  ) {
    const scaleMath = this.toScaleMath(activeScale);
    const periodGrades = await tx.periodSubjectGrade.findMany({
      where: {
        enrollmentId,
        subjectId,
        academicPeriod: { academicYearId },
      },
      include: {
        academicPeriod: { select: { weightPct: true } },
      },
    });

    if (periodGrades.length === 0) return null;

    const existingFinal = await tx.finalSubjectGrade.findUnique({
      where: {
        enrollmentId_subjectId_academicYearId: { enrollmentId, subjectId, academicYearId },
      },
    });

    const yearEndRecovery =
      existingFinal?.yearEndRecovery !== null && existingFinal?.yearEndRecovery !== undefined
        ? toNum(existingFinal.yearEndRecovery)
        : null;

    const calc = computeAnnualSubjectScore(
      periodGrades.map((pg) => ({
        periodWeightPct: toNum(pg.academicPeriod.weightPct),
        finalPeriodScore: toNum(pg.finalPeriodScore),
      })),
      yearEndRecovery,
      scaleMath,
    );

    const level = resolvePerformanceLevel(
      calc.finalScore,
      activeScale.performanceLevels as PerformanceLevelMath[],
    );

    return tx.finalSubjectGrade.upsert({
      where: {
        enrollmentId_subjectId_academicYearId: { enrollmentId, subjectId, academicYearId },
      },
      update: {
        accumulatedScore: calc.accumulatedScore,
        finalScore: calc.finalScore,
        performanceLevelId: level?.id ?? null,
        isPassed: calc.isPassed,
      },
      create: {
        enrollmentId,
        subjectId,
        academicYearId,
        accumulatedScore: calc.accumulatedScore,
        yearEndRecovery: calc.yearEndRecovery,
        finalScore: calc.finalScore,
        performanceLevelId: level?.id ?? null,
        isPassed: calc.isPassed,
      },
    });
  }

  private async recalculateFinalsForPeriod(
    tx: PrismaLike,
    academicPeriodId: string,
    academicYearId: string,
  ): Promise<number> {
    const activeScale = await this.getActiveScaleFull(tx);
    const pairs = await tx.periodSubjectGrade.findMany({
      where: { academicPeriodId },
      select: { enrollmentId: true, subjectId: true },
      distinct: ['enrollmentId', 'subjectId'],
    });

    let count = 0;
    for (const pair of pairs) {
      await this.recalculateSingleFinalGrade(
        tx,
        pair.enrollmentId,
        pair.subjectId,
        academicYearId,
        activeScale,
      );
      count += 1;
    }
    return count;
  }

  // ===========================================================================
  // 7. CONSOLIDADO ANUAL, NIVELACIÓN FIN DE AÑO Y PROMOCIÓN POR ÁREAS
  // ===========================================================================

  async getConsolidatedGrades(
    query: { academicGroupId: string; subjectId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: query.academicGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: { select: { id: true, code: true, name: true } },
        shift: { select: { id: true, code: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
      },
    });
    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ACADEMIC');

    // ABAC-01 para docentes
    let allowedSubjectIds: string[] | null = null;
    if (!this.abacService.hasGlobalGradesReadRole(actor)) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile || !teacherProfile.isActive) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No tienes un perfil docente activo para consultar consolidados (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
      const isHomeroom = group.homeroomTeacherId === teacherProfile.id;
      if (!isHomeroom) {
        const loads = await prisma.teacherAssignment.findMany({
          where: {
            teacherId: teacherProfile.id,
            academicGroupId: group.id,
            isActive: true,
          },
          select: { subjectId: true },
        });
        allowedSubjectIds = loads.map((l) => l.subjectId);
        if (allowedSubjectIds.length === 0) {
          throw new DomainException(
            ErrorCode.FORBIDDEN_TEACHER_LOAD,
            'No tienes carga académica ni dirección de grupo en el grupo seleccionado (ABAC-01).',
            HttpStatus.FORBIDDEN,
          );
        }
        if (query.subjectId && !allowedSubjectIds.includes(query.subjectId)) {
          throw new DomainException(
            ErrorCode.FORBIDDEN_TEACHER_LOAD,
            'No tienes asignada esta asignatura en el grupo seleccionado (ABAC-01).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const [activeScale, periodsRaw, enrollments, curriculumPlans] = await Promise.all([
      this.getActiveScaleFull(prisma),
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
        where: {
          academicYearId: group.academicYearId,
          gradeLevelId: group.gradeLevelId,
        },
        include: {
          subject: { include: { area: true } },
        },
      }),
    ]);

    const enrollmentIds = enrollments.map((e) => e.id);
    const subjectFilter = query.subjectId
      ? query.subjectId
      : allowedSubjectIds
        ? { in: allowedSubjectIds }
        : undefined;

    const [periodGrades, finalGrades] = await Promise.all([
      prisma.periodSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          academicPeriod: { academicYearId: group.academicYearId },
          ...(subjectFilter ? { subjectId: subjectFilter } : {}),
        },
        include: {
          subject: { include: { area: true } },
          performanceLevel: true,
        },
      }),
      prisma.finalSubjectGrade.findMany({
        where: {
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          academicYearId: group.academicYearId,
          ...(subjectFilter ? { subjectId: subjectFilter } : {}),
        },
        include: {
          subject: { include: { area: true } },
          performanceLevel: true,
        },
      }),
    ]);

    // Catálogo de asignaturas relevantes
    const subjectInfoMap = new Map<
      string,
      {
        id: string;
        code: string;
        name: string;
        areaId: string;
        areaCode: string;
        areaName: string;
        areaWeightPct: number;
      }
    >();

    for (const cp of curriculumPlans) {
      if (query.subjectId && cp.subjectId !== query.subjectId) continue;
      if (allowedSubjectIds && !allowedSubjectIds.includes(cp.subjectId)) continue;
      subjectInfoMap.set(cp.subjectId, {
        id: cp.subject.id,
        code: cp.subject.code,
        name: cp.subject.name,
        areaId: cp.subject.area.id,
        areaCode: cp.subject.area.code,
        areaName: cp.subject.area.name,
        areaWeightPct: toNum(cp.areaWeightPct),
      });
    }
    for (const pg of periodGrades) {
      if (!subjectInfoMap.has(pg.subjectId)) {
        subjectInfoMap.set(pg.subjectId, {
          id: pg.subject.id,
          code: pg.subject.code,
          name: pg.subject.name,
          areaId: pg.subject.area.id,
          areaCode: pg.subject.area.code,
          areaName: pg.subject.area.name,
          areaWeightPct: 100,
        });
      }
    }

    const scaleMath = this.toScaleMath(activeScale);
    const periods = periodsRaw.map((p) => this.serializePeriod(p));
    const subjectsList = Array.from(subjectInfoMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    const rows = enrollments.map((enr) => {
      const enrPeriodGrades = periodGrades.filter((g) => g.enrollmentId === enr.id);
      const enrFinalGrades = finalGrades.filter((g) => g.enrollmentId === enr.id);

      const subjectSummaries = subjectsList.map((subj) => {
        const pMap: Record<string, number | null> = {};
        for (const p of periods) {
          const found = enrPeriodGrades.find(
            (g) => g.subjectId === subj.id && g.academicPeriodId === p.id,
          );
          pMap[p.id] = found ? toNum(found.finalPeriodScore) : null;
        }
        const fg = enrFinalGrades.find((f) => f.subjectId === subj.id) ?? null;

        return {
          subjectId: subj.id,
          subjectCode: subj.code,
          subjectName: subj.name,
          areaId: subj.areaId,
          areaName: subj.areaName,
          areaWeightPct: subj.areaWeightPct,
          periodScores: pMap,
          accumulatedScore: fg ? toNum(fg.accumulatedScore) : null,
          yearEndRecovery: fg && fg.yearEndRecovery !== null ? toNum(fg.yearEndRecovery) : null,
          finalScore: fg ? toNum(fg.finalScore) : null,
          isPassed: fg ? fg.isPassed : null,
          performanceLevel: fg?.performanceLevel
            ? {
                code: fg.performanceLevel.code,
                label: fg.performanceLevel.label,
                badgeColorHex: fg.performanceLevel.badgeColorHex,
              }
            : null,
        };
      });

      // Evaluación de áreas para criterio de promoción (maxFailedAreasToPromote)
      const areaBuckets = new Map<
        string,
        { areaId: string; areaName: string; weightedSum: number; weightSum: number }
      >();
      for (const ss of subjectSummaries) {
        if (ss.finalScore === null) continue;
        const b = areaBuckets.get(ss.areaId) ?? {
          areaId: ss.areaId,
          areaName: ss.areaName,
          weightedSum: 0,
          weightSum: 0,
        };
        const w = ss.areaWeightPct > 0 ? ss.areaWeightPct : 100;
        b.weightedSum += ss.finalScore * w;
        b.weightSum += w;
        areaBuckets.set(ss.areaId, b);
      }

      const areaResults = Array.from(areaBuckets.values()).map((b) => {
        const areaScore = roundScore(
          b.weightedSum / b.weightSum,
          scaleMath.decimalPlaces,
          scaleMath.roundingMode,
        );
        return {
          areaId: b.areaId,
          areaName: b.areaName,
          areaScore,
          isPassed: areaScore >= scaleMath.passingScore - 1e-6,
        };
      });

      const failedAreasCount = areaResults.filter((a) => !a.isPassed).length;
      const evaluatedSubjects = subjectSummaries.filter((s) => s.finalScore !== null);
      const generalAverage =
        evaluatedSubjects.length > 0
          ? roundScore(
              evaluatedSubjects.reduce((acc, s) => acc + (s.finalScore ?? 0), 0) /
                evaluatedSubjects.length,
              scaleMath.decimalPlaces,
              scaleMath.roundingMode,
            )
          : null;

      let promotionStatus: 'SIN_NOTAS' | 'PROMOVIBLE' | 'EN_RIESGO_NIVELACION' | 'NO_PROMOVIBLE' =
        'SIN_NOTAS';
      if (areaResults.length > 0) {
        if (failedAreasCount === 0) {
          promotionStatus = 'PROMOVIBLE';
        } else if (failedAreasCount <= scaleMath.maxFailedAreasToPromote) {
          promotionStatus = 'EN_RIESGO_NIVELACION';
        } else {
          promotionStatus = 'NO_PROMOVIBLE';
        }
      }

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          ...enr.student,
          fullName: [
            enr.student.lastName,
            enr.student.secondLastName,
            enr.student.firstName,
            enr.student.middleName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        subjects: subjectSummaries,
        areas: areaResults,
        generalAverage,
        failedAreasCount,
        promotionStatus,
      };
    });

    return {
      scale: activeScale,
      group,
      periods,
      subjects: subjectsList,
      rows,
    };
  }

  async recalculateGroupFinals(
    academicGroupId: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: academicGroupId, deletedAt: null },
    });
    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.abacService.assertCampusAccess(actor.sub, group.campusId);
    await this.abacService.assertCoordinatorGroupAccess(actor, group.id, group.academicYearId, 'ACADEMIC');

    const activeScale = await this.getActiveScaleFull(prisma);
    const pairs = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollment: { academicGroupId },
        academicPeriod: { academicYearId: group.academicYearId },
      },
      select: { enrollmentId: true, subjectId: true },
      distinct: ['enrollmentId', 'subjectId'],
    });

    await prisma.$transaction(async (tx) => {
      for (const pair of pairs) {
        await this.recalculateSingleFinalGrade(
          tx,
          pair.enrollmentId,
          pair.subjectId,
          group.academicYearId,
          activeScale,
        );
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'FINAL_GRADES_RECALCULATED',
      entityType: 'AcademicGroup',
      entityId: academicGroupId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: { recalculatedCount: pairs.length },
    });

    return { recalculatedCount: pairs.length };
  }

  async saveYearEndRecovery(
    dto: YearEndRecoveryUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: dto.enrollmentId, academicYearId: dto.academicYearId, deletedAt: null },
      include: { academicYear: true, academicGroup: true },
    });
    if (!enrollment) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Matrícula no encontrada para el año lectivo indicado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertTeacherLoadAccess(
      actor,
      enrollment.academicGroupId,
      dto.subjectId,
      'write',
    );

    if (enrollment.academicYear.isClosed && !actor.permissions.includes('grades:modify_closed')) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'El año lectivo está cerrado. Se requiere permiso grades:modify_closed para modificar la nivelación final (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    const activeScale = await this.getActiveScaleFull(prisma);
    const scaleMath = this.toScaleMath(activeScale);

    if (!scaleMath.enableYearEndRecovery && dto.yearEndRecovery !== null) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La escala 5D activa tiene deshabilitada la nivelación de fin de año.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.yearEndRecovery !== null) {
      this.assertScoreInScaleRange(
        dto.yearEndRecovery,
        scaleMath,
        'yearEndRecovery',
        'La nivelación de fin de año',
      );
    }

    const existing = await prisma.finalSubjectGrade.findUnique({
      where: {
        enrollmentId_subjectId_academicYearId: {
          enrollmentId: dto.enrollmentId,
          subjectId: dto.subjectId,
          academicYearId: dto.academicYearId,
        },
      },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Aún no existe calificación acumulada anual para registrar nivelación final.',
        HttpStatus.NOT_FOUND,
      );
    }

    const accumulated = toNum(existing.accumulatedScore);
    const roundedRecovery =
      dto.yearEndRecovery !== null
        ? roundScore(dto.yearEndRecovery, scaleMath.decimalPlaces, scaleMath.roundingMode)
        : null;
    const finalScore =
      roundedRecovery !== null ? Math.max(accumulated, roundedRecovery) : accumulated;
    const level = resolvePerformanceLevel(
      finalScore,
      activeScale.performanceLevels as PerformanceLevelMath[],
    );

    const updated = await prisma.finalSubjectGrade.update({
      where: { id: existing.id },
      data: {
        yearEndRecovery: roundedRecovery,
        finalScore,
        performanceLevelId: level?.id ?? null,
        isPassed: finalScore >= scaleMath.passingScore - 1e-6,
      },
      include: { performanceLevel: true },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'YEAR_END_RECOVERY_SAVED',
      entityType: 'FinalSubjectGrade',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: { ...updated, reason: dto.reason ?? null },
    });

    return {
      ...updated,
      accumulatedScore: toNum(updated.accumulatedScore),
      yearEndRecovery: updated.yearEndRecovery !== null ? toNum(updated.yearEndRecovery) : null,
      finalScore: toNum(updated.finalScore),
    };
  }
}
