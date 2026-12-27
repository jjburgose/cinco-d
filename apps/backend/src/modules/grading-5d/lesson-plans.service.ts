import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import {
  ErrorCode,
  type GradingProfileCode,
  type LessonPlanApprovalModeCode,
  type TenantGradingCapabilities,
} from '@cincod/shared-types';
import {
  extractPerformanceCodeSortOrder,
  resolveInstitutionalSettings,
  type LessonPlanActivityItemInput,
  type LessonPlanCloneInput,
  type LessonPlanCreateInput,
  type LessonPlanPerformanceItemInput,
  type LessonPlanPublishInput,
  type LessonPlanReviewInput,
  type LessonPlanUpdateInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { ComponentCascadeService } from './component-cascade.service';
import { toNum } from './grading-5d.math';

type PrismaLike = TenantPrismaClient | Prisma.TransactionClient;

export interface LessonPlanAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class LessonPlansService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly componentCascadeService: ComponentCascadeService,
  ) {}

  private getCapabilities(): TenantGradingCapabilities {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    return {
      gradingProfile: (tenant.gradingProfile ?? 'PERFORMANCE_ONLY') as GradingProfileCode,
      allowAttendance: tenant.allowAttendance ?? true,
      allowBehaviorModule: tenant.allowBehaviorModule ?? true,
      allowPiarAdjustments: tenant.allowPiarAdjustments ?? true,
      allowQualitativeLevels: tenant.allowQualitativeLevels ?? true,
      allowLessonPlans: tenant.allowLessonPlans ?? false,
      allowOnlineAssessments: tenant.allowOnlineAssessments ?? true,
    };
  }

  private assertLessonPlansEnabled(): TenantGradingCapabilities {
    const caps = this.getCapabilities();
    if (!caps.allowLessonPlans) {
      throw new DomainException(
        ErrorCode.LESSON_PLANS_DISABLED,
        'El módulo de Planeaciones Docentes está deshabilitado para esta institución (allow_lesson_plans = false).',
        HttpStatus.FORBIDDEN,
      );
    }
    return caps;
  }

  private async getLessonPlanApprovalMode(prisma: PrismaLike): Promise<LessonPlanApprovalModeCode> {
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    return resolveInstitutionalSettings(cfg?.normativeRulesJson, cfg?.normativePresetCode)
      .lessonPlanApprovalMode;
  }

  /**
   * Alcance estricto ABAC-09 para Planeaciones Docentes:
   * - SCHOOL_ADMIN / RECTOR / SECRETARY -> `null` (pueden consultar todas las planeaciones del colegio).
   * - ACADEMIC_COORDINATOR / DISCIPLINE_COORDINATOR (sin rol directivo global) ->
   *   retorna SIEMPRE la lista exacta de grupos asignados en `aca_asignacion_coordinadores`
   *   (incluso `[]` si no tiene grupos asignados, NUNCA `null`, evitando fugas a todo el colegio).
   */
  private async getStrictCoordinatorLessonPlanScope(
    prisma: PrismaLike,
    actor: TenantAccessJwtPayload,
    academicYearIds?: string[] | null,
  ): Promise<{
    isCoordinatorScoped: boolean;
    groupIds: string[] | null;
    assignedGroups: Array<{ id: string; code: string; name: string | null; gradeName: string }>;
  }> {
    if (!this.abacService.isCoordinatorScopedRole(actor)) {
      return { isCoordinatorScoped: false, groupIds: null, assignedGroups: [] };
    }

    const rows = await prisma.groupCoordinatorAssignment.findMany({
      where: {
        userId: actor.sub,
        isActive: true,
        coordinatorType: { in: ['ACADEMIC', 'GENERAL'] },
        ...(academicYearIds && academicYearIds.length > 0
          ? { academicYearId: { in: academicYearIds } }
          : {}),
        academicGroup: { deletedAt: null },
      },
      select: {
        academicGroupId: true,
        academicGroup: {
          select: {
            id: true,
            code: true,
            name: true,
            gradeLevel: { select: { name: true, sortOrder: true } },
          },
        },
      },
      orderBy: [
        { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
        { academicGroup: { code: 'asc' } },
      ],
    });

    const seen = new Set<string>();
    const assignedGroups: Array<{ id: string; code: string; name: string | null; gradeName: string }> =
      [];
    for (const r of rows) {
      if (seen.has(r.academicGroupId)) continue;
      seen.add(r.academicGroupId);
      assignedGroups.push({
        id: r.academicGroup.id,
        code: r.academicGroup.code,
        name: r.academicGroup.name,
        gradeName: r.academicGroup.gradeLevel.name,
      });
    }

    return {
      isCoordinatorScoped: true,
      groupIds: Array.from(seen),
      assignedGroups,
    };
  }

  /**
   * Construye la lista exacta de IDs de planeaciones visibles para un coordinador acotado por grupos.
   * Valida coincidencia exacta de grupo para `TEACHING_LOAD` y coincidencia exacta de
   * `(teacherProfileId, subjectId, gradeLevelId, academicYearId)` en sus grupos asignados para `GRADE_SUBJECT`.
   */
  private async filterPlansForCoordinatorGroups<
    T extends {
      targetScope: string;
      teacherAssignmentId: string | null;
      teacherProfileId: string;
      subjectId: string;
      gradeLevelId: string;
      academicYearId: string;
    },
  >(prisma: PrismaLike, plans: T[], coordGroupIds: string[]): Promise<T[]> {
    if (coordGroupIds.length === 0 || plans.length === 0) return [];

    const coordAssignments = await prisma.teacherAssignment.findMany({
      where: {
        isActive: true,
        academicGroupId: { in: coordGroupIds },
        academicGroup: { deletedAt: null },
      },
      select: {
        id: true,
        teacherId: true,
        subjectId: true,
        academicGroup: { select: { academicYearId: true, gradeLevelId: true } },
      },
    });

    const allowedAssignIds = new Set(coordAssignments.map((a) => a.id));
    const allowedGradeSubjectKeys = new Set(
      coordAssignments.map(
        (a) =>
          `${a.teacherId}|${a.subjectId}|${a.academicGroup.gradeLevelId}|${a.academicGroup.academicYearId}`,
      ),
    );

    return plans.filter((plan) => {
      if (plan.targetScope === 'TEACHING_LOAD' && plan.teacherAssignmentId) {
        return allowedAssignIds.has(plan.teacherAssignmentId);
      }
      const key = `${plan.teacherProfileId}|${plan.subjectId}|${plan.gradeLevelId}|${plan.academicYearId}`;
      return allowedGradeSubjectKeys.has(key);
    });
  }

  private async assertCoordinatorPlanScope(
    prisma: PrismaLike,
    plan: {
      academicYearId: string;
      targetScope: string;
      teacherAssignmentId: string | null;
      teacherProfileId: string;
      subjectId: string;
      gradeLevelId: string;
      teacherAssignment?: { academicGroupId: string } | null;
    },
    actor: TenantAccessJwtPayload,
  ): Promise<void> {
    if (!this.abacService.isCoordinatorScopedRole(actor)) return;

    const scope = await this.getStrictCoordinatorLessonPlanScope(prisma, actor, [
      plan.academicYearId,
    ]);
    const allowedGroupIds = scope.groupIds ?? [];

    if (allowedGroupIds.length === 0) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
        'No tienes grupos asignados bajo tu coordinación académica para este año lectivo (ABAC-09).',
        HttpStatus.FORBIDDEN,
      );
    }

    if (plan.targetScope === 'TEACHING_LOAD' && plan.teacherAssignment) {
      if (!allowedGroupIds.includes(plan.teacherAssignment.academicGroupId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
          'Esta planeación corresponde a un grupo que no está asignado a tu coordinación académica (ABAC-09).',
          HttpStatus.FORBIDDEN,
        );
      }
      return;
    }

    const matchingCoordLoad = await prisma.teacherAssignment.findFirst({
      where: {
        isActive: true,
        teacherId: plan.teacherProfileId,
        subjectId: plan.subjectId,
        academicGroupId: { in: allowedGroupIds },
        academicGroup: {
          academicYearId: plan.academicYearId,
          gradeLevelId: plan.gradeLevelId,
          deletedAt: null,
        },
      },
      select: { id: true },
    });

    if (!matchingCoordLoad) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
        'Esta planeación no corresponde a ningún grupo asignado a tu coordinación académica (ABAC-09).',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async getWorkspace(actor: TenantAccessJwtPayload) {
    const caps = this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampusIds = await this.abacService.getUserAllowedCampusIds(actor.sub);
    const isManager = this.abacService.isAcademicManager(actor);
    const isReader = this.abacService.hasGlobalGradesReadRole(actor);
    const canReview = actor.permissions.includes('lesson_plans:review');
    const canPublish = actor.permissions.includes('lesson_plans:publish');

    const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
    const isTeacherOnly = !isReader;

    const years = await prisma.academicYear.findMany({
      where: {
        deletedAt: null,
        status: isTeacherOnly ? 'VIGENTE' : { in: ['VIGENTE', 'FINALIZADO'] },
      },
      orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
      select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
    });
    const yearIds = years.map((y) => y.id);

    const periods = yearIds.length
      ? await prisma.academicPeriod.findMany({
          where: { academicYearId: { in: yearIds } },
          orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
          select: {
            id: true,
            academicYearId: true,
            periodNumber: true,
            code: true,
            name: true,
            status: true,
            startsAt: true,
            endsAt: true,
          },
        })
      : [];

    const [lessonPlanApprovalMode, coordScope] = await Promise.all([
      this.getLessonPlanApprovalMode(prisma),
      this.getStrictCoordinatorLessonPlanScope(prisma, actor, yearIds.length > 0 ? yearIds : null),
    ]);
    const coordGroupIds = coordScope.groupIds;

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        isActive: true,
        ...(isTeacherOnly && teacherProfile ? { teacherId: teacherProfile.id } : {}),
        ...(isTeacherOnly && !teacherProfile ? { id: '__none__' } : {}),
        academicGroup: {
          deletedAt: null,
          isActive: true,
          academicYearId: { in: yearIds.length > 0 ? yearIds : ['__none__'] },
          ...(allowedCampusIds ? { campusId: { in: allowedCampusIds } } : {}),
          ...(coordGroupIds !== null ? { id: { in: coordGroupIds.length > 0 ? coordGroupIds : ['__none__'] } } : {}),
        },
      },
      include: {
        teacher: {
          include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
        academicGroup: {
          include: {
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, educationLevel: true, sortOrder: true },
            },
          },
        },
      },
      orderBy: [
        { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
        { academicGroup: { code: 'asc' } },
        { subject: { name: 'asc' } },
      ],
    });

    let pendingReviewCount = 0;
    if (canReview) {
      const submittedPlans = await prisma.lessonPlan.findMany({
        where: {
          deletedAt: null,
          status: 'SUBMITTED',
          academicYearId: { in: yearIds.length > 0 ? yearIds : ['__none__'] },
        },
        select: {
          id: true,
          targetScope: true,
          teacherAssignmentId: true,
          teacherProfileId: true,
          subjectId: true,
          gradeLevelId: true,
          academicYearId: true,
        },
      });
      if (coordGroupIds !== null) {
        const scopedPending = await this.filterPlansForCoordinatorGroups(
          prisma,
          submittedPlans,
          coordGroupIds,
        );
        pendingReviewCount = scopedPending.length;
      } else {
        pendingReviewCount = submittedPlans.length;
      }
    }

    return {
      gradingProfile: caps.gradingProfile,
      capabilities: caps,
      lessonPlanApprovalMode,
      isCoordinatorScoped: coordScope.isCoordinatorScoped,
      assignedGroups: coordScope.assignedGroups,
      mode: isManager ? 'MANAGER' : isReader ? 'READER' : 'TEACHER',
      canReview,
      canPublish,
      hasTeacherProfile: Boolean(teacherProfile),
      teacherProfileId: teacherProfile?.id ?? null,
      pendingReviewCount,
      years,
      periods,
      assignments: assignments.map((a) => ({
        id: a.id,
        teacherId: a.teacherId,
        academicGroupId: a.academicGroupId,
        subjectId: a.subjectId,
        academicYearId: a.academicGroup.academicYearId,
        gradeLevelId: a.academicGroup.gradeLevelId,
        weeklyHours: a.weeklyHours,
        teacherName: `${a.teacher.user.firstName} ${a.teacher.user.lastName}`.trim(),
        subject: a.subject,
        academicGroup: a.academicGroup,
      })),
    };
  }

  private serializePlanSummary(
    plan: {
      id: string;
      academicYearId: string;
      academicPeriodId: string;
      subjectId: string;
      gradeLevelId: string;
      teacherProfileId: string;
      targetScope: string;
      teacherAssignmentId: string | null;
      title: string;
      status: string;
      version: number;
      estimatedWeeks: number | null;
      submittedAt: Date | null;
      reviewedAt: Date | null;
      reviewNotes: string | null;
      publishedAt: Date | null;
      publishedSummaryJson: unknown;
      createdAt: Date;
      updatedAt: Date;
      academicYear: { id: string; yearCode: number; name: string };
      academicPeriod: { id: string; periodNumber: number; name: string; status: string };
      subject: { id: string; code: string; name: string; area: { id: string; name: string } };
      gradeLevel: { id: string; code: string; name: string; educationLevel: string };
      teacherProfile: {
        id: string;
        user: { id: string; firstName: string; lastName: string; email: string };
      };
      teacherAssignment?: {
        id: string;
        academicGroup: { id: string; code: string; name: string | null };
      } | null;
      reviewedBy?: { id: string; firstName: string; lastName: string } | null;
      publishedBy?: { id: string; firstName: string; lastName: string } | null;
      _count?: { performances: number; activities: number; reviewLogs: number };
    },
  ) {
    return {
      id: plan.id,
      academicYearId: plan.academicYearId,
      academicPeriodId: plan.academicPeriodId,
      subjectId: plan.subjectId,
      gradeLevelId: plan.gradeLevelId,
      teacherProfileId: plan.teacherProfileId,
      targetScope: plan.targetScope,
      teacherAssignmentId: plan.teacherAssignmentId,
      title: plan.title,
      status: plan.status,
      version: plan.version,
      estimatedWeeks: plan.estimatedWeeks,
      submittedAt: plan.submittedAt ? plan.submittedAt.toISOString() : null,
      reviewedAt: plan.reviewedAt ? plan.reviewedAt.toISOString() : null,
      reviewNotes: plan.reviewNotes,
      publishedAt: plan.publishedAt ? plan.publishedAt.toISOString() : null,
      publishedSummary: plan.publishedSummaryJson ?? null,
      createdAt: plan.createdAt.toISOString(),
      updatedAt: plan.updatedAt.toISOString(),
      academicYear: plan.academicYear,
      academicPeriod: plan.academicPeriod,
      subject: plan.subject,
      gradeLevel: plan.gradeLevel,
      teacher: {
        id: plan.teacherProfile.id,
        userId: plan.teacherProfile.user.id,
        fullName: `${plan.teacherProfile.user.firstName} ${plan.teacherProfile.user.lastName}`.trim(),
        email: plan.teacherProfile.user.email,
      },
      teacherAssignment: plan.teacherAssignment
        ? {
            id: plan.teacherAssignment.id,
            groupId: plan.teacherAssignment.academicGroup.id,
            groupCode: plan.teacherAssignment.academicGroup.code,
            groupName: plan.teacherAssignment.academicGroup.name,
          }
        : null,
      reviewedByName: plan.reviewedBy
        ? `${plan.reviewedBy.firstName} ${plan.reviewedBy.lastName}`.trim()
        : null,
      publishedByName: plan.publishedBy
        ? `${plan.publishedBy.firstName} ${plan.publishedBy.lastName}`.trim()
        : null,
      counts: plan._count ?? { performances: 0, activities: 0, reviewLogs: 0 },
    };
  }

  async listLessonPlans(
    filters: {
      academicYearId?: string;
      academicPeriodId?: string;
      status?: string;
      subjectId?: string;
      gradeLevelId?: string;
      onlyPendingReview?: boolean;
    },
    actor: TenantAccessJwtPayload,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const isReader = this.abacService.hasGlobalGradesReadRole(actor);
    const teacherProfile = !isReader
      ? await this.abacService.findTeacherProfileByUserId(actor.sub)
      : null;

    if (!isReader && !teacherProfile) {
      return [];
    }

    const coordScope = isReader
      ? await this.getStrictCoordinatorLessonPlanScope(
          prisma,
          actor,
          filters.academicYearId ? [filters.academicYearId] : null,
        )
      : { isCoordinatorScoped: false, groupIds: null, assignedGroups: [] };
    const coordGroupIds = coordScope.groupIds;

    if (coordGroupIds !== null && coordGroupIds.length === 0) {
      return [];
    }

    const plans = await prisma.lessonPlan.findMany({
      where: {
        deletedAt: null,
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
        ...(filters.onlyPendingReview
          ? { status: 'SUBMITTED' }
          : filters.status && filters.status !== 'ALL'
            ? { status: filters.status as Prisma.EnumLessonPlanStatusFilter }
            : {}),
        ...(!isReader && teacherProfile ? { teacherProfileId: teacherProfile.id } : {}),
      },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        subject: {
          select: { id: true, code: true, name: true, area: { select: { id: true, name: true } } },
        },
        gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
        teacherProfile: {
          select: {
            id: true,
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
        },
        teacherAssignment: {
          select: {
            id: true,
            academicGroup: { select: { id: true, code: true, name: true } },
          },
        },
        reviewedBy: { select: { id: true, firstName: true, lastName: true } },
        publishedBy: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { performances: true, activities: true, reviewLogs: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
    });

    const visiblePlans =
      coordGroupIds !== null
        ? await this.filterPlansForCoordinatorGroups(prisma, plans, coordGroupIds)
        : plans;

    return visiblePlans.map((p) => this.serializePlanSummary(p));
  }

  private async loadPlanAndAssertAccess(
    prisma: PrismaLike,
    id: string,
    actor: TenantAccessJwtPayload,
    mode: 'read' | 'write' | 'review',
  ) {
    const plan = await prisma.lessonPlan.findFirst({
      where: { id, deletedAt: null },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true, status: true, isClosed: true } },
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        subject: {
          select: { id: true, code: true, name: true, areaId: true, area: { select: { id: true, name: true } } },
        },
        gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
        teacherProfile: {
          select: {
            id: true,
            userId: true,
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
        },
        teacherAssignment: {
          select: {
            id: true,
            academicGroupId: true,
            academicGroup: { select: { id: true, code: true, name: true, campusId: true } },
          },
        },
        reviewedBy: { select: { id: true, firstName: true, lastName: true } },
        publishedBy: { select: { id: true, firstName: true, lastName: true } },
        performances: { orderBy: [{ isPiarAdapted: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }] },
        activities: {
          include: {
            evaluationComponent: { select: { id: true, code: true, name: true, weightPct: true, isPeriodExam: true } },
            performanceLinks: { select: { lessonPlanPerformanceId: true } },
          },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
        },
        reviewLogs: {
          include: { actor: { select: { id: true, firstName: true, lastName: true, email: true } } },
          orderBy: { createdAt: 'desc' },
        },
        _count: { select: { performances: true, activities: true, reviewLogs: true } },
      },
    });

    if (!plan) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Planeación docente no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const isManager = this.abacService.isAcademicManager(actor);
    const isReader = this.abacService.hasGlobalGradesReadRole(actor);

    if (mode === 'review') {
      if (!actor.permissions.includes('lesson_plans:review')) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'No tienes permiso para revisar o aprobar planeaciones docentes.',
          HttpStatus.FORBIDDEN,
        );
      }
      if (plan.teacherAssignment) {
        await this.abacService.assertCampusAccess(actor.sub, plan.teacherAssignment.academicGroup.campusId);
      }
      await this.assertCoordinatorPlanScope(prisma, plan, actor);
      return plan;
    }

    if (mode === 'read' && isReader) {
      if (plan.teacherAssignment) {
        await this.abacService.assertCampusAccess(actor.sub, plan.teacherAssignment.academicGroup.campusId);
      }
      await this.assertCoordinatorPlanScope(prisma, plan, actor);
      return plan;
    }

    if (mode === 'write' && isManager) {
      if (plan.teacherAssignment) {
        await this.abacService.assertCampusAccess(actor.sub, plan.teacherAssignment.academicGroup.campusId);
      }
      await this.assertCoordinatorPlanScope(prisma, plan, actor);
      return plan;
    }

    // Validación docente propietario (ABAC-01)
    if (plan.teacherProfile.userId !== actor.sub) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'Solo puedes consultar o editar tus propias planeaciones docentes (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    return plan;
  }

  async getLessonPlan(id: string, actor: TenantAccessJwtPayload) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plan = await this.loadPlanAndAssertAccess(prisma, id, actor, 'read');

    const coordScope = await this.getStrictCoordinatorLessonPlanScope(prisma, actor, [
      plan.academicYearId,
    ]);
    const coordGroupIds = coordScope.groupIds;

    const [effectiveComponents, eligibleAssignments] = await Promise.all([
      this.componentCascadeService.resolveEffectiveComponents(prisma, {
        educationLevel: plan.gradeLevel.educationLevel,
        areaId: plan.subject.areaId,
        subjectId: plan.subjectId,
        teacherAssignmentId: plan.teacherAssignmentId,
      }),
      prisma.teacherAssignment.findMany({
        where: {
          isActive: true,
          teacherId: plan.teacherProfileId,
          subjectId: plan.subjectId,
          ...(coordGroupIds !== null
            ? { academicGroupId: { in: coordGroupIds.length > 0 ? coordGroupIds : ['__none__'] } }
            : {}),
          academicGroup: {
            academicYearId: plan.academicYearId,
            gradeLevelId: plan.gradeLevelId,
            deletedAt: null,
            isActive: true,
          },
        },
        include: {
          academicGroup: {
            select: { id: true, code: true, name: true, shift: { select: { name: true } } },
          },
        },
        orderBy: { academicGroup: { code: 'asc' } },
      }),
    ]);

    return {
      ...this.serializePlanSummary(plan),
      standardsDba: plan.standardsDba,
      learningObjectives: plan.learningObjectives,
      thematicUnits: plan.thematicUnits,
      methodology: plan.methodology,
      resources: plan.resources,
      evaluationCriteria: plan.evaluationCriteria,
      piarStrategies: plan.piarStrategies,
      performances: plan.performances.map((p) => ({
        id: p.id,
        sourcePerformanceId: p.sourcePerformanceId,
        code: p.code,
        title: p.title,
        description: p.description,
        dimension: p.dimension,
        weightPct: p.weightPct !== null ? toNum(p.weightPct) : null,
        isPiarAdapted: p.isPiarAdapted,
        piarNotes: p.piarNotes,
        sortOrder: p.sortOrder,
      })),
      activities: plan.activities.map((a) => ({
        id: a.id,
        evaluationComponentId: a.evaluationComponentId,
        componentCode: a.componentCode ?? a.evaluationComponent?.code ?? null,
        evaluationComponent: a.evaluationComponent
          ? {
              ...a.evaluationComponent,
              weightPct: toNum(a.evaluationComponent.weightPct),
            }
          : null,
        activityCategory: a.activityCategory,
        deliveryMode: a.deliveryMode,
        isPeriodExam: a.isPeriodExam,
        title: a.title,
        description: a.description,
        evaluationCriteria: a.evaluationCriteria,
        piarAdaptationNote: a.piarAdaptationNote,
        weightPct: a.weightPct !== null ? toNum(a.weightPct) : null,
        plannedDueDate: a.plannedDueDate ? a.plannedDueDate.toISOString() : null,
        orderIndex: a.orderIndex,
        linkedPerformanceIds: a.performanceLinks.map((pl) => pl.lessonPlanPerformanceId),
      })),
      reviewLogs: plan.reviewLogs.map((log) => ({
        id: log.id,
        action: log.action,
        fromStatus: log.fromStatus,
        toStatus: log.toStatus,
        version: log.version,
        notes: log.notes,
        actorName: log.actor
          ? `${log.actor.firstName} ${log.actor.lastName}`.trim()
          : 'Sistema',
        createdAt: log.createdAt.toISOString(),
      })),
      effectiveComponents,
      eligibleAssignments: eligibleAssignments.map((a) => ({
        id: a.id,
        groupId: a.academicGroup.id,
        groupCode: a.academicGroup.code,
        groupName: a.academicGroup.name,
        shiftName: a.academicGroup.shift.name,
      })),
    };
  }

  private async syncPlanChildrenTx(
    tx: PrismaLike,
    lessonPlanId: string,
    performances?: LessonPlanPerformanceItemInput[],
    activities?: LessonPlanActivityItemInput[],
  ) {
    const perfIdByKey = new Map<string, string>();

    if (performances !== undefined) {
      await tx.lessonPlanActivityPerformance.deleteMany({
        where: { activity: { lessonPlanId } },
      });
      await tx.lessonPlanPerformance.deleteMany({ where: { lessonPlanId } });

      for (let i = 0; i < performances.length; i += 1) {
        const p = performances[i];
        const code =
          p.code?.trim().toUpperCase() ||
          `${p.isPiarAdapted ? 'PIAR' : 'DES'}-${String(i + 1).padStart(2, '0')}`;
        const createdPerf = await tx.lessonPlanPerformance.create({
          data: {
            lessonPlanId,
            sourcePerformanceId: p.sourcePerformanceId ?? null,
            code,
            title: p.title.trim(),
            description: p.description.trim(),
            dimension: p.dimension ?? null,
            weightPct: p.weightPct ?? null,
            isPiarAdapted: Boolean(p.isPiarAdapted),
            piarNotes: p.piarNotes?.trim() || null,
            sortOrder: p.sortOrder ?? extractPerformanceCodeSortOrder(code, i + 1),
          },
        });
        if (p.tempKey) perfIdByKey.set(p.tempKey, createdPerf.id);
        if (p.id) perfIdByKey.set(p.id, createdPerf.id);
        perfIdByKey.set(code, createdPerf.id);
      }
    } else {
      const existingPerfs = await tx.lessonPlanPerformance.findMany({ where: { lessonPlanId } });
      for (const ep of existingPerfs) {
        perfIdByKey.set(ep.id, ep.id);
        perfIdByKey.set(ep.code, ep.id);
      }
    }

    if (activities !== undefined) {
      await tx.lessonPlanActivity.deleteMany({ where: { lessonPlanId } });
      for (let i = 0; i < activities.length; i += 1) {
        const a = activities[i];
        const createdAct = await tx.lessonPlanActivity.create({
          data: {
            lessonPlanId,
            evaluationComponentId: a.evaluationComponentId ?? null,
            componentCode: a.componentCode?.trim().toUpperCase() || null,
            activityCategory: a.activityCategory ?? (a.isPeriodExam ? 'EVALUACION_PERIODO' : 'TAREA'),
            deliveryMode: a.deliveryMode ?? 'PRESENCIAL_FISICA',
            isPeriodExam: Boolean(a.isPeriodExam),
            title: a.title.trim(),
            description: a.description?.trim() || null,
            evaluationCriteria: a.evaluationCriteria?.trim() || null,
            piarAdaptationNote: a.piarAdaptationNote?.trim() || null,
            weightPct: a.weightPct ?? 100,
            plannedDueDate: a.plannedDueDate ? new Date(a.plannedDueDate) : null,
            orderIndex: a.orderIndex ?? i + 1,
          },
        });

        const linkedIds = Array.from(
          new Set(
            (a.linkedPerformanceKeys ?? [])
              .map((k) => perfIdByKey.get(k) ?? null)
              .filter((v): v is string => Boolean(v)),
          ),
        );
        if (linkedIds.length > 0) {
          await tx.lessonPlanActivityPerformance.createMany({
            data: linkedIds.map((lessonPlanPerformanceId) => ({
              lessonPlanActivityId: createdAct.id,
              lessonPlanPerformanceId,
            })),
            skipDuplicates: true,
          });
        }
      }
    }
  }

  async createLessonPlan(
    dto: LessonPlanCreateInput,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const period = await prisma.academicPeriod.findUnique({
      where: { id: dto.academicPeriodId },
      include: { academicYear: true },
    });
    if (!period) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Periodo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    let teacherProfileId: string | null = null;
    let resolvedAssignmentId: string | null = dto.teacherAssignmentId ?? null;
    let resolvedSubjectId = dto.subjectId;
    let resolvedGradeLevelId = dto.gradeLevelId;

    if (dto.teacherAssignmentId) {
      const assign = await this.abacService.assertTeacherAssignmentAccess(
        actor,
        dto.teacherAssignmentId,
        'write',
      );
      teacherProfileId = assign.teacherId;
      resolvedSubjectId = assign.subjectId;
      resolvedGradeLevelId = assign.academicGroup.gradeLevelId;
      resolvedAssignmentId = assign.id;
    } else {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'Selecciona una carga docente o inicia sesión con un perfil docente activo para crear planeaciones.',
          HttpStatus.FORBIDDEN,
        );
      }
      const matchingLoad = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: teacherProfile.id,
          subjectId: dto.subjectId,
          isActive: true,
          academicGroup: {
            academicYearId: period.academicYearId,
            gradeLevelId: dto.gradeLevelId,
            deletedAt: null,
          },
        },
        select: { id: true },
      });
      if (!matchingLoad && !this.abacService.isAcademicManager(actor)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No tienes carga docente activa en el grado y asignatura seleccionados (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
      teacherProfileId = teacherProfile.id;
    }

    const createdId = await prisma.$transaction(async (tx) => {
      const plan = await tx.lessonPlan.create({
        data: {
          academicYearId: period.academicYearId,
          academicPeriodId: period.id,
          subjectId: resolvedSubjectId,
          gradeLevelId: resolvedGradeLevelId,
          teacherProfileId: teacherProfileId!,
          targetScope: dto.targetScope,
          teacherAssignmentId: dto.targetScope === 'TEACHING_LOAD' ? resolvedAssignmentId : resolvedAssignmentId,
          title: dto.title.trim(),
          standardsDba: dto.standardsDba?.trim() || null,
          learningObjectives: dto.learningObjectives?.trim() || null,
          thematicUnits: dto.thematicUnits?.trim() || null,
          methodology: dto.methodology?.trim() || null,
          resources: dto.resources?.trim() || null,
          evaluationCriteria: dto.evaluationCriteria?.trim() || null,
          piarStrategies: dto.piarStrategies?.trim() || null,
          estimatedWeeks: dto.estimatedWeeks ?? null,
          status: 'DRAFT',
          version: 1,
        },
      });

      await this.syncPlanChildrenTx(tx, plan.id, dto.performances, dto.activities);
      return plan.id;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LESSON_PLAN_CREATED',
      entityType: 'LessonPlan',
      entityId: createdId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { title: dto.title, targetScope: dto.targetScope },
    });

    return this.getLessonPlan(createdId, actor);
  }

  async updateLessonPlan(
    id: string,
    dto: LessonPlanUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plan = await this.loadPlanAndAssertAccess(prisma, id, actor, 'write');

    if (plan.status !== 'DRAFT' && plan.status !== 'CHANGES_REQUESTED') {
      throw new DomainException(
        ErrorCode.LESSON_PLAN_INVALID_STATE,
        `No puedes editar una planeación en estado ${plan.status}. Solo se editan planeaciones en Borrador o Devueltas con Observaciones.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.lessonPlan.update({
        where: { id: plan.id },
        data: {
          ...(dto.targetScope !== undefined ? { targetScope: dto.targetScope } : {}),
          ...(dto.teacherAssignmentId !== undefined
            ? { teacherAssignmentId: dto.teacherAssignmentId }
            : {}),
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.standardsDba !== undefined ? { standardsDba: dto.standardsDba?.trim() || null } : {}),
          ...(dto.learningObjectives !== undefined
            ? { learningObjectives: dto.learningObjectives?.trim() || null }
            : {}),
          ...(dto.thematicUnits !== undefined ? { thematicUnits: dto.thematicUnits?.trim() || null } : {}),
          ...(dto.methodology !== undefined ? { methodology: dto.methodology?.trim() || null } : {}),
          ...(dto.resources !== undefined ? { resources: dto.resources?.trim() || null } : {}),
          ...(dto.evaluationCriteria !== undefined
            ? { evaluationCriteria: dto.evaluationCriteria?.trim() || null }
            : {}),
          ...(dto.piarStrategies !== undefined
            ? { piarStrategies: dto.piarStrategies?.trim() || null }
            : {}),
          ...(dto.estimatedWeeks !== undefined ? { estimatedWeeks: dto.estimatedWeeks } : {}),
        },
      });

      if (dto.performances !== undefined || dto.activities !== undefined) {
        await this.syncPlanChildrenTx(tx, plan.id, dto.performances, dto.activities);
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LESSON_PLAN_UPDATED',
      entityType: 'LessonPlan',
      entityId: plan.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { title: dto.title ?? plan.title },
    });

    return this.getLessonPlan(plan.id, actor);
  }

  async submitLessonPlan(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plan = await this.loadPlanAndAssertAccess(prisma, id, actor, 'write');

    if (plan.status !== 'DRAFT' && plan.status !== 'CHANGES_REQUESTED') {
      throw new DomainException(
        ErrorCode.LESSON_PLAN_INVALID_STATE,
        `La planeación en estado ${plan.status} no puede enviarse nuevamente a revisión.`,
        HttpStatus.CONFLICT,
      );
    }
    if (plan.performances.length === 0 && plan.activities.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Antes de enviar la planeación a Coordinación debes registrar al menos un desempeño o una actividad evaluativa.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const nextVersion = plan.status === 'CHANGES_REQUESTED' ? plan.version + 1 : plan.version;
    const approvalMode = await this.getLessonPlanApprovalMode(prisma);

    // MODO APROBACIÓN AUTOMÁTICA (configuración interna del colegio)
    if (approvalMode === 'AUTO_APPROVE') {
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.lessonPlan.update({
          where: { id: plan.id },
          data: {
            status: 'APPROVED',
            version: nextVersion,
            submittedAt: now,
            reviewedAt: now,
            reviewedById: actor.sub,
            reviewNotes: 'Aprobada automáticamente según la configuración interna del colegio.',
          },
        });
        await tx.lessonPlanReviewLog.create({
          data: {
            lessonPlanId: plan.id,
            actorUserId: actor.sub,
            action: 'APPROVED',
            fromStatus: plan.status,
            toStatus: 'APPROVED',
            version: nextVersion,
            notes: 'Aprobación automática habilitada en Configuración Global del colegio.',
          },
        });
      });

      let publishResult = null;
      const canAutoPublish =
        plan.academicPeriod.status !== 'CLOSED' ||
        actor.permissions.includes('grades:modify_closed');
      if (canAutoPublish) {
        const refreshedPlan = await this.loadPlanAndAssertAccess(prisma, plan.id, actor, 'write');
        publishResult = await this.publishPlanInternal(prisma, refreshedPlan, {}, actor);
      }

      await this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: publishResult
          ? 'LESSON_PLAN_AUTO_APPROVED_AND_PUBLISHED'
          : 'LESSON_PLAN_AUTO_APPROVED',
        entityType: 'LessonPlan',
        entityId: plan.id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: {
          approvalMode,
          status: publishResult ? 'PUBLISHED' : 'APPROVED',
          version: nextVersion,
          publishResult,
        },
      });

      const detail = await this.getLessonPlan(plan.id, actor);
      return { ...detail, autoApproved: true, publishResult };
    }

    // MODO REVISIÓN POR COORDINACIÓN ACADÉMICA (método predeterminado)
    await prisma.$transaction(async (tx) => {
      await tx.lessonPlan.update({
        where: { id: plan.id },
        data: {
          status: 'SUBMITTED',
          version: nextVersion,
          submittedAt: new Date(),
        },
      });
      await tx.lessonPlanReviewLog.create({
        data: {
          lessonPlanId: plan.id,
          actorUserId: actor.sub,
          action: plan.status === 'CHANGES_REQUESTED' ? 'RESUBMITTED' : 'SUBMITTED',
          fromStatus: plan.status,
          toStatus: 'SUBMITTED',
          version: nextVersion,
          notes: 'Enviada para revisión y aprobación de Coordinación Académica.',
        },
      });
    });

    // Notificar exclusivamente a los Coordinadores Académicos asignados a los grupos de esta planeación
    const recipientIds = new Set<string>();
    const targetGroupIds = new Set<string>();
    if (plan.targetScope === 'TEACHING_LOAD' && plan.teacherAssignment?.academicGroupId) {
      targetGroupIds.add(plan.teacherAssignment.academicGroupId);
    } else {
      const matchingLoads = await prisma.teacherAssignment.findMany({
        where: {
          isActive: true,
          teacherId: plan.teacherProfileId,
          subjectId: plan.subjectId,
          academicGroup: {
            academicYearId: plan.academicYearId,
            gradeLevelId: plan.gradeLevelId,
            deletedAt: null,
          },
        },
        select: { academicGroupId: true },
      });
      matchingLoads.forEach((l) => targetGroupIds.add(l.academicGroupId));
    }

    for (const groupId of targetGroupIds) {
      const resolvedCoord = await this.abacService.resolveGroupCoordinatorUser(groupId, 'ACADEMIC');
      if (resolvedCoord?.user.id) recipientIds.add(resolvedCoord.user.id);
    }

    if (recipientIds.size === 0) {
      const admins = await prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          deletedAt: null,
          userRoles: {
            some: { role: { code: { in: ['SCHOOL_ADMIN'] } } },
          },
        },
        select: { id: true },
        take: 10,
      });
      admins.forEach((m) => recipientIds.add(m.id));
    }
    recipientIds.delete(actor.sub);

    if (recipientIds.size > 0) {
      const teacherName = `${plan.teacherProfile.user.firstName} ${plan.teacherProfile.user.lastName}`.trim();
      await this.notificationsService
        .notifyUsers({
          userIds: Array.from(recipientIds),
          category: 'LESSON_PLAN',
          severity: 'INFO',
          title: `Planeación recibida para revisión: ${plan.subject.name}`,
          message: `${teacherName} envió "${plan.title}" (${plan.gradeLevel.name} · ${plan.academicPeriod.name}) para aprobación académica.`,
          targetUrl: '/admin?section=LESSON_PLANS',
          entityType: 'LessonPlan',
          entityId: plan.id,
        })
        .catch(() => {});
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LESSON_PLAN_SUBMITTED',
      entityType: 'LessonPlan',
      entityId: plan.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { status: 'SUBMITTED', version: nextVersion },
    });

    return this.getLessonPlan(plan.id, actor);
  }

  private async publishPlanInternal(
    prisma: TenantPrismaClient,
    plan: Awaited<ReturnType<LessonPlansService['loadPlanAndAssertAccess']>>,
    dto: LessonPlanPublishInput,
    actor: TenantAccessJwtPayload,
  ) {
    const caps = this.getCapabilities();
    if (plan.academicPeriod.status === 'CLOSED' && !actor.permissions.includes('grades:modify_closed')) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'El periodo académico de esta planeación está cerrado y no admite publicación en planilla (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    // Resolver cargas docentes destino (si publica un coordinador acotado, limitar a sus grupos asignados)
    const coordScope = await this.getStrictCoordinatorLessonPlanScope(prisma, actor, [
      plan.academicYearId,
    ]);
    const coordGroupIds = coordScope.groupIds;

    const candidateAssignments = await prisma.teacherAssignment.findMany({
      where: {
        isActive: true,
        teacherId: plan.teacherProfileId,
        subjectId: plan.subjectId,
        ...(coordGroupIds !== null
          ? { academicGroupId: { in: coordGroupIds.length > 0 ? coordGroupIds : ['__none__'] } }
          : {}),
        academicGroup: {
          academicYearId: plan.academicYearId,
          gradeLevelId: plan.gradeLevelId,
          deletedAt: null,
          isActive: true,
        },
        ...(plan.targetScope === 'TEACHING_LOAD' && plan.teacherAssignmentId
          ? { id: plan.teacherAssignmentId }
          : {}),
      },
      include: {
        academicGroup: {
          select: {
            id: true,
            code: true,
            name: true,
            gradeLevel: { select: { educationLevel: true, name: true } },
          },
        },
      },
    });

    const targetAssignments =
      dto.targetAssignmentIds && dto.targetAssignmentIds.length > 0
        ? candidateAssignments.filter((a) => dto.targetAssignmentIds!.includes(a.id))
        : candidateAssignments;

    if (targetAssignments.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No se encontraron cargas docentes activas elegibles para publicar esta planeación en planilla.',
        HttpStatus.BAD_REQUEST,
      );
    }

    let createdPerformances = 0;
    let updatedPerformances = 0;
    let createdActivities = 0;
    let updatedActivities = 0;
    let linkedCount = 0;

    await prisma.$transaction(async (tx) => {
      // 1. Publicar desempeños (en PERFORMANCE_ONLY e INTEGRAL_5D, o si la planeación tiene desempeños)
      const publishedPerfIdByPlanPerfId = new Map<string, string>();
      if (caps.gradingProfile !== 'PARTIAL_SIMPLE' || plan.performances.length > 0) {
        const useAssignmentScope =
          plan.targetScope === 'TEACHING_LOAD' && targetAssignments.length === 1;
        const perfAssignmentId = useAssignmentScope ? targetAssignments[0].id : null;

        for (const pp of plan.performances) {
          let existingPerf =
            (pp.sourcePerformanceId
              ? await tx.learningPerformance.findFirst({
                  where: { id: pp.sourcePerformanceId, deletedAt: null },
                })
              : null) ??
            (await tx.learningPerformance.findFirst({
              where: {
                lessonPlanPerformanceId: pp.id,
                academicPeriodId: plan.academicPeriodId,
                deletedAt: null,
              },
            }));

          if (existingPerf) {
            existingPerf = await tx.learningPerformance.update({
              where: { id: existingPerf.id },
              data: {
                code: pp.code,
                title: pp.title,
                description: pp.description,
                dimension: pp.dimension,
                weightPct: pp.weightPct,
                isPiarAdapted: pp.isPiarAdapted,
                piarNotes: pp.piarNotes,
                sortOrder: pp.sortOrder,
                isActive: true,
              },
            });
            updatedPerformances += 1;
          } else {
            existingPerf = await tx.learningPerformance.create({
              data: {
                academicYearId: plan.academicYearId,
                academicPeriodId: plan.academicPeriodId,
                subjectId: plan.subjectId,
                gradeLevelId: plan.gradeLevelId,
                teacherAssignmentId: perfAssignmentId,
                code: pp.code,
                title: pp.title,
                description: pp.description,
                dimension: pp.dimension,
                weightPct: pp.weightPct,
                isPiarAdapted: pp.isPiarAdapted,
                piarNotes: pp.piarNotes,
                sortOrder: pp.sortOrder,
                isActive: true,
                lessonPlanPerformanceId: pp.id,
                createdById: actor.sub,
              },
            });
            createdPerformances += 1;
          }
          publishedPerfIdByPlanPerfId.set(pp.id, existingPerf.id);
        }
      }

      // 2. Publicar actividades (en INTEGRAL_5D como COMPONENT_ACTIVITY con vínculo dual, y en PARTIAL_SIMPLE como PARTIAL)
      if (caps.gradingProfile === 'INTEGRAL_5D' || caps.gradingProfile === 'PARTIAL_SIMPLE') {
        for (const assign of targetAssignments) {
          const cascade =
            caps.gradingProfile === 'INTEGRAL_5D'
              ? await this.componentCascadeService.resolveEffectiveComponents(tx, {
                  educationLevel: assign.academicGroup.gradeLevel.educationLevel,
                  areaId: plan.subject.areaId,
                  subjectId: plan.subjectId,
                  teacherAssignmentId: assign.id,
                })
              : null;

          for (const pa of plan.activities) {
            let resolvedComponentId: string | null = null;
            if (caps.gradingProfile === 'INTEGRAL_5D' && cascade && cascade.components.length > 0) {
              const byId = pa.evaluationComponentId
                ? cascade.components.find((c) => c.id === pa.evaluationComponentId)
                : null;
              const byCode = pa.componentCode
                ? cascade.components.find(
                    (c) => c.code.toUpperCase() === pa.componentCode!.toUpperCase(),
                  )
                : null;
              const byExam = pa.isPeriodExam
                ? cascade.components.find((c) => c.isPeriodExam)
                : null;
              resolvedComponentId = (byId ?? byCode ?? byExam ?? cascade.components[0]).id;
            }

            const existingAct = await tx.gradeActivity.findFirst({
              where: {
                teacherAssignmentId: assign.id,
                academicPeriodId: plan.academicPeriodId,
                lessonPlanActivityId: pa.id,
                deletedAt: null,
              },
            });

            const activityKind =
              caps.gradingProfile === 'PARTIAL_SIMPLE' ? 'PARTIAL' : 'COMPONENT_ACTIVITY';

            const savedAct = existingAct
              ? await tx.gradeActivity.update({
                  where: { id: existingAct.id },
                  data: {
                    evaluationComponentId: resolvedComponentId,
                    activityKind,
                    activityCategory: pa.activityCategory,
                    deliveryMode: pa.deliveryMode,
                    isPeriodExam: pa.isPeriodExam,
                    title: pa.title,
                    description: pa.description,
                    evaluationCriteria: pa.evaluationCriteria,
                    piarAdaptationNote: pa.piarAdaptationNote,
                    weightPct: pa.weightPct,
                    dueDate: pa.plannedDueDate,
                    orderIndex: pa.orderIndex,
                  },
                })
              : await tx.gradeActivity.create({
                  data: {
                    teacherAssignmentId: assign.id,
                    academicPeriodId: plan.academicPeriodId,
                    evaluationComponentId: resolvedComponentId,
                    activityKind,
                    activityCategory: pa.activityCategory,
                    deliveryMode: pa.deliveryMode,
                    isPeriodExam: pa.isPeriodExam,
                    title: pa.title,
                    description: pa.description,
                    evaluationCriteria: pa.evaluationCriteria,
                    piarAdaptationNote: pa.piarAdaptationNote,
                    weightPct: pa.weightPct,
                    dueDate: pa.plannedDueDate,
                    orderIndex: pa.orderIndex,
                    isVisibleToStudents: true,
                    lessonPlanActivityId: pa.id,
                  },
                });

            if (existingAct) updatedActivities += 1;
            else createdActivities += 1;

            // Vínculos duales actividad ↔ desempeño
            if (pa.performanceLinks.length > 0) {
              const perfIds = pa.performanceLinks
                .map((pl) => publishedPerfIdByPlanPerfId.get(pl.lessonPlanPerformanceId))
                .filter((id): id is string => Boolean(id));
              if (perfIds.length > 0) {
                await tx.gradeActivityPerformanceLink.createMany({
                  data: perfIds.map((learningPerformanceId) => ({
                    activityId: savedAct.id,
                    learningPerformanceId,
                  })),
                  skipDuplicates: true,
                });
                linkedCount += perfIds.length;
              }
            }
          }
        }
      }

      const summary = {
        profile: caps.gradingProfile,
        createdPerformances,
        updatedPerformances,
        createdActivities,
        updatedActivities,
        linkedCount,
        targetGroups: targetAssignments.map((a) => ({
          assignmentId: a.id,
          groupCode: a.academicGroup.code,
          gradeName: a.academicGroup.gradeLevel.name,
        })),
        publishedAt: new Date().toISOString(),
      };

      await tx.lessonPlan.update({
        where: { id: plan.id },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
          publishedById: actor.sub,
          publishedSummaryJson: summary as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.lessonPlanReviewLog.create({
        data: {
          lessonPlanId: plan.id,
          actorUserId: actor.sub,
          action: 'PUBLISHED',
          fromStatus: plan.status,
          toStatus: 'PUBLISHED',
          version: plan.version,
          notes: `Publicada en planilla (${caps.gradingProfile}): ${createdPerformances + updatedPerformances} desempeño(s), ${createdActivities + updatedActivities} actividad(es) en ${targetAssignments.length} grupo(s).`,
        },
      });
    });

    return {
      profile: caps.gradingProfile,
      createdPerformances,
      updatedPerformances,
      createdActivities,
      updatedActivities,
      linkedCount,
      targetGroupsCount: targetAssignments.length,
    };
  }

  async reviewLessonPlan(
    id: string,
    dto: LessonPlanReviewInput,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plan = await this.loadPlanAndAssertAccess(prisma, id, actor, 'review');

    if (plan.status !== 'SUBMITTED') {
      throw new DomainException(
        ErrorCode.LESSON_PLAN_INVALID_STATE,
        `Solo se pueden revisar planeaciones en estado SUBMITTED (estado actual: ${plan.status}).`,
        HttpStatus.CONFLICT,
      );
    }

    if (dto.action === 'REQUEST_CHANGES') {
      await prisma.$transaction(async (tx) => {
        await tx.lessonPlan.update({
          where: { id: plan.id },
          data: {
            status: 'CHANGES_REQUESTED',
            reviewedById: actor.sub,
            reviewedAt: new Date(),
            reviewNotes: dto.reviewNotes?.trim() || null,
          },
        });
        await tx.lessonPlanReviewLog.create({
          data: {
            lessonPlanId: plan.id,
            actorUserId: actor.sub,
            action: 'CHANGES_REQUESTED',
            fromStatus: 'SUBMITTED',
            toStatus: 'CHANGES_REQUESTED',
            version: plan.version,
            notes: dto.reviewNotes?.trim() || null,
          },
        });
      });

      await this.notificationsService
        .notifyUsers({
          userIds: [plan.teacherProfile.userId],
          category: 'LESSON_PLAN',
          severity: 'WARNING',
          title: `Planeación devuelta con observaciones: ${plan.title}`,
          message: dto.reviewNotes?.trim() || 'Coordinación Académica solicitó ajustes antes de aprobar.',
          targetUrl: '/docente?tab=lesson_plans',
          entityType: 'LessonPlan',
          entityId: plan.id,
        })
        .catch(() => {});

      await this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'LESSON_PLAN_CHANGES_REQUESTED',
        entityType: 'LessonPlan',
        entityId: plan.id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: { status: 'CHANGES_REQUESTED', reviewNotes: dto.reviewNotes },
      });

      return this.getLessonPlan(plan.id, actor);
    }

    // APPROVE o APPROVE_AND_PUBLISH
    await prisma.$transaction(async (tx) => {
      await tx.lessonPlan.update({
        where: { id: plan.id },
        data: {
          status: 'APPROVED',
          reviewedById: actor.sub,
          reviewedAt: new Date(),
          reviewNotes: dto.reviewNotes?.trim() || null,
        },
      });
      await tx.lessonPlanReviewLog.create({
        data: {
          lessonPlanId: plan.id,
          actorUserId: actor.sub,
          action: 'APPROVED',
          fromStatus: 'SUBMITTED',
          toStatus: 'APPROVED',
          version: plan.version,
          notes: dto.reviewNotes?.trim() || 'Planeación aprobada por Coordinación Académica.',
        },
      });
    });

    let publishResult = null;
    if (dto.action === 'APPROVE_AND_PUBLISH') {
      const refreshedPlan = await this.loadPlanAndAssertAccess(prisma, plan.id, actor, 'review');
      publishResult = await this.publishPlanInternal(
        prisma,
        refreshedPlan,
        { targetAssignmentIds: dto.targetAssignmentIds },
        actor,
      );
    }

    await this.notificationsService
      .notifyUsers({
        userIds: [plan.teacherProfile.userId],
        category: 'LESSON_PLAN',
        severity: 'SUCCESS',
        title:
          dto.action === 'APPROVE_AND_PUBLISH'
            ? `Planeación aprobada y publicada: ${plan.title}`
            : `Planeación aprobada: ${plan.title}`,
        message:
          dto.action === 'APPROVE_AND_PUBLISH' && publishResult
            ? `Coordinación aprobó y publicó ${publishResult.createdPerformances + publishResult.updatedPerformances} desempeño(s) y ${publishResult.createdActivities + publishResult.updatedActivities} actividad(es) en tu planilla.`
            : 'Coordinación Académica aprobó tu planeación. Ya puedes publicarla a tu planilla.',
        targetUrl: '/docente?tab=lesson_plans',
        entityType: 'LessonPlan',
        entityId: plan.id,
      })
      .catch(() => {});

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action:
        dto.action === 'APPROVE_AND_PUBLISH'
          ? 'LESSON_PLAN_APPROVED_AND_PUBLISHED'
          : 'LESSON_PLAN_APPROVED',
      entityType: 'LessonPlan',
      entityId: plan.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { status: dto.action === 'APPROVE_AND_PUBLISH' ? 'PUBLISHED' : 'APPROVED', publishResult },
    });

    const detail = await this.getLessonPlan(plan.id, actor);
    return { ...detail, publishResult };
  }

  async publishLessonPlan(
    id: string,
    dto: LessonPlanPublishInput,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plan = await this.loadPlanAndAssertAccess(prisma, id, actor, 'write');

    if (plan.status !== 'APPROVED' && plan.status !== 'PUBLISHED') {
      throw new DomainException(
        ErrorCode.LESSON_PLAN_INVALID_STATE,
        `Solo se pueden publicar en planilla las planeaciones aprobadas por Coordinación (estado actual: ${plan.status}).`,
        HttpStatus.CONFLICT,
      );
    }

    const publishResult = await this.publishPlanInternal(prisma, plan, dto, actor);

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LESSON_PLAN_PUBLISHED',
      entityType: 'LessonPlan',
      entityId: plan.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: publishResult,
    });

    const detail = await this.getLessonPlan(plan.id, actor);
    return { ...detail, publishResult };
  }

  async cloneLessonPlan(
    id: string,
    dto: LessonPlanCloneInput,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const source = await this.loadPlanAndAssertAccess(prisma, id, actor, 'read');

    const targetPeriod = await prisma.academicPeriod.findUnique({
      where: { id: dto.targetAcademicPeriodId },
    });
    if (!targetPeriod) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo destino no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const cloneInput: LessonPlanCreateInput = {
      academicYearId: targetPeriod.academicYearId,
      academicPeriodId: targetPeriod.id,
      subjectId: source.subjectId,
      gradeLevelId: source.gradeLevelId,
      targetScope: source.targetScope,
      teacherAssignmentId: dto.targetAssignmentId ?? source.teacherAssignmentId,
      title: dto.title?.trim() || `${source.title} (Copia)`,
      standardsDba: source.standardsDba,
      learningObjectives: source.learningObjectives,
      thematicUnits: source.thematicUnits,
      methodology: source.methodology,
      resources: source.resources,
      evaluationCriteria: source.evaluationCriteria,
      piarStrategies: source.piarStrategies,
      estimatedWeeks: source.estimatedWeeks,
      performances: source.performances.map((p) => ({
        tempKey: p.id,
        code: p.code,
        title: p.title,
        description: p.description,
        dimension: (p.dimension as LessonPlanPerformanceItemInput['dimension']) ?? null,
        weightPct: p.weightPct !== null ? toNum(p.weightPct) : null,
        isPiarAdapted: p.isPiarAdapted,
        piarNotes: p.piarNotes,
        sortOrder: p.sortOrder,
      })),
      activities: source.activities.map((a) => ({
        evaluationComponentId: a.evaluationComponentId,
        componentCode: a.componentCode,
        activityCategory: a.activityCategory,
        deliveryMode: a.deliveryMode,
        isPeriodExam: a.isPeriodExam,
        title: a.title,
        description: a.description,
        evaluationCriteria: a.evaluationCriteria,
        piarAdaptationNote: a.piarAdaptationNote,
        weightPct: a.weightPct !== null ? toNum(a.weightPct) : null,
        plannedDueDate: null,
        orderIndex: a.orderIndex,
        linkedPerformanceKeys: a.performanceLinks.map((pl) => pl.lessonPlanPerformanceId),
      })),
    };

    return this.createLessonPlan(cloneInput, actor, meta);
  }

  async deleteLessonPlan(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: LessonPlanAuditMeta,
  ) {
    this.assertLessonPlansEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plan = await this.loadPlanAndAssertAccess(prisma, id, actor, 'write');

    if (plan.status === 'PUBLISHED') {
      throw new DomainException(
        ErrorCode.LESSON_PLAN_INVALID_STATE,
        'Una planeación ya publicada en planilla no se elimina; archívala o crea una nueva.',
        HttpStatus.CONFLICT,
      );
    }

    await prisma.lessonPlan.update({
      where: { id: plan.id },
      data: { deletedAt: new Date() },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LESSON_PLAN_DELETED',
      entityType: 'LessonPlan',
      entityId: plan.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { title: plan.title, status: plan.status },
    });

    return { deleted: true, id: plan.id };
  }
}
