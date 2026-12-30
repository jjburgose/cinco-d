import { HttpStatus, Injectable } from '@nestjs/common';
import {
  DEFAULT_QUALITATIVE_SCALE_PREESCOLAR,
  EDUCATION_LEVELS,
  ErrorCode,
  type LevelEvaluationModeCode,
  type QualitativeScaleItem,
  type TenantGradingCapabilities,
} from '@cincod/shared-types';
import {
  compareLearningPerformances,
  extractPerformanceCodeSortOrder,
  getNextPerformanceCodeNumber,
  resolveInstitutionalSettings,
  resolveQualitativeScale,
  type LearningPerformanceCloneInput,
  type LearningPerformanceCreateInput,
  type LearningPerformanceUpdateInput,
  type PerformanceGradesBulkInput,
  type SieeLevelConfigUpsertInput,
  type StudentPiarSubjectAdjustmentUpsertInput,
} from '@cincod/shared-validation';
import type { Prisma as TenantPrisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  getExcludedEnrollmentIdsForPeriod,
  getTransferProtectedGradeKeys,
  isEnrollmentActiveInPeriod,
} from '../enrollments/enrollment-period-scope.helper';
import {
  clampScore,
  resolvePerformanceLevel,
  roundScore,
  type PerformanceLevelMath,
  type ScaleMathConfig,
} from './grading-5d.math';
import type { EffectiveLevelConfigMath } from './strategies/grading-strategy.interface';
import { PerformanceOnlyStrategy } from './strategies/performance-only.strategy';

type PrismaLike = TenantPrismaClient | TenantPrisma.TransactionClient;

export interface Phase5bRequestMeta {
  ipAddress?: string;
  requestId?: string;
}

function toNum(v: unknown): number {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && 'toNumber' in v && typeof (v as { toNumber: unknown }).toNumber === 'function') {
    return (v as { toNumber: () => number }).toNumber();
  }
  return Number(v);
}

const EDUCATION_LEVEL_ORDER: Record<string, number> = Object.fromEntries(
  EDUCATION_LEVELS.map((lvl, idx) => [lvl, idx + 1]),
);

@Injectable()
export class PerformanceOnlyService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
    private readonly performanceOnlyStrategy: PerformanceOnlyStrategy,
  ) {}

  private getCapabilities(): TenantGradingCapabilities {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    return {
      gradingProfile: tenant.gradingProfile ?? 'PERFORMANCE_ONLY',
      allowAttendance: tenant.allowAttendance ?? true,
      allowBehaviorModule: tenant.allowBehaviorModule ?? true,
      allowPiarAdjustments: tenant.allowPiarAdjustments ?? true,
      allowQualitativeLevels: tenant.allowQualitativeLevels ?? true,
      allowLessonPlans: tenant.allowLessonPlans ?? false,
      allowOnlineAssessments: tenant.allowOnlineAssessments ?? true,
    };
  }

  private async getClosedPeriodPolicy(): Promise<{
    minReasonLength: number;
    allowClosedPeriodEdit: boolean;
  }> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const settings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );
    return {
      minReasonLength: settings.closedPeriodJustificationMinLength,
      allowClosedPeriodEdit: settings.allowEditClosedPeriodGrades,
    };
  }

  private async getActiveScaleFull(prisma: PrismaLike) {
    const scale =
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
          levelConfigs: true,
        },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
          levelConfigs: true,
        },
        orderBy: { createdAt: 'asc' },
      }));

    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una configuración SIEE activa en el colegio.',
        HttpStatus.NOT_FOUND,
      );
    }

    return {
      ...scale,
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      maxAbsencePercent: toNum(scale.maxAbsencePercent),
      performanceLevels: scale.performanceLevels.map((l) => ({
        id: l.id,
        nationalLevel: l.nationalLevel ?? null,
        code: l.code,
        label: l.label,
        minScore: toNum(l.minScore),
        maxScore: toNum(l.maxScore),
        isPassing: l.isPassing,
        badgeColorHex: l.badgeColorHex,
        sortOrder: l.sortOrder,
      })) as PerformanceLevelMath[],
    };
  }

  private toScaleMath(scale: Awaited<ReturnType<PerformanceOnlyService['getActiveScaleFull']>>): ScaleMathConfig {
    return {
      minScore: scale.minScore,
      maxScore: scale.maxScore,
      passingScore: scale.passingScore,
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode,
      evaluationModel: scale.evaluationModel,
      enablePeriodRecovery: scale.enablePeriodRecovery,
      periodRecoveryRule: scale.periodRecoveryRule,
      allowPartialWeights: scale.allowPartialWeights,
      maxAbsencePercent: scale.maxAbsencePercent,
      enableBehaviorGrading: scale.enableBehaviorGrading,
      showRecoveryBadgeOnReport: scale.showRecoveryBadgeOnReport,
      enableYearEndRecovery: scale.enableYearEndRecovery,
      maxFailedAreasToPromote: scale.maxFailedAreasToPromote,
    };
  }

  private serializeLevelConfig(
    raw: {
      id: string;
      scaleConfigId: string;
      educationLevel: string;
      evaluationMode: LevelEvaluationModeCode;
      showNumericScoreOnReport: boolean;
      allowPerformanceWeights: boolean;
      passingScoreOverride: unknown;
      qualitativeScaleJson: unknown;
      narrativeTemplate: string | null;
      isActive: boolean;
      createdAt: Date;
      updatedAt: Date;
    },
    allowQualitativeLevels: boolean,
  ) {
    const storedMode = raw.evaluationMode;
    const effectiveMode: LevelEvaluationModeCode =
      !allowQualitativeLevels && (storedMode === 'QUALITATIVE' || storedMode === 'MIXED')
        ? 'NUMERIC'
        : storedMode;
    const qualScale =
      effectiveMode === 'QUALITATIVE' || effectiveMode === 'MIXED' || raw.qualitativeScaleJson
        ? resolveQualitativeScale(raw.qualitativeScaleJson)
        : [];
    return {
      id: raw.id,
      scaleConfigId: raw.scaleConfigId,
      educationLevel: raw.educationLevel,
      evaluationMode: storedMode,
      effectiveEvaluationMode: effectiveMode,
      showNumericScoreOnReport:
        effectiveMode === 'NUMERIC' ? true : raw.showNumericScoreOnReport,
      allowPerformanceWeights: raw.allowPerformanceWeights,
      passingScoreOverride:
        raw.passingScoreOverride !== null && raw.passingScoreOverride !== undefined
          ? toNum(raw.passingScoreOverride)
          : null,
      qualitativeScale: qualScale,
      narrativeTemplate: raw.narrativeTemplate ?? null,
      isActive: raw.isActive,
      createdAt: raw.createdAt.toISOString(),
      updatedAt: raw.updatedAt.toISOString(),
    };
  }

  // ===========================================================================
  // 1. CONFIGURACIONES POR NIVEL EDUCATIVO (eva_siee_niveles)
  // ===========================================================================

  async resolveEffectiveLevelConfig(
    prisma: PrismaLike,
    scaleConfigId: string,
    educationLevel: string,
    allowQualitativeLevels?: boolean,
  ): Promise<
    EffectiveLevelConfigMath & {
      id: string | null;
      isConfigured: boolean;
      narrativeTemplate: string | null;
    }
  > {
    const canQualitative = allowQualitativeLevels ?? this.getCapabilities().allowQualitativeLevels;
    const normLevel = educationLevel.trim().toUpperCase();
    const record = await prisma.sieeLevelConfig.findFirst({
      where: { scaleConfigId, educationLevel: normLevel, isActive: true },
    });

    if (!record) {
      return {
        id: null,
        isConfigured: false,
        educationLevel: normLevel,
        evaluationMode: 'NUMERIC',
        showNumericScoreOnReport: true,
        allowPerformanceWeights: false,
        passingScoreOverride: null,
        qualitativeScale: [],
        narrativeTemplate: null,
      };
    }

    const effectiveMode: LevelEvaluationModeCode =
      !canQualitative && (record.evaluationMode === 'QUALITATIVE' || record.evaluationMode === 'MIXED')
        ? 'NUMERIC'
        : record.evaluationMode;

    return {
      id: record.id,
      isConfigured: true,
      educationLevel: record.educationLevel,
      evaluationMode: effectiveMode,
      showNumericScoreOnReport:
        effectiveMode === 'NUMERIC' ? true : record.showNumericScoreOnReport,
      allowPerformanceWeights: record.allowPerformanceWeights,
      passingScoreOverride:
        record.passingScoreOverride !== null && record.passingScoreOverride !== undefined
          ? toNum(record.passingScoreOverride)
          : null,
      qualitativeScale:
        effectiveMode === 'QUALITATIVE' || effectiveMode === 'MIXED'
          ? resolveQualitativeScale(record.qualitativeScaleJson)
          : [],
      narrativeTemplate: record.narrativeTemplate ?? null,
    };
  }

  async listSieeLevelConfigs(scaleConfigId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();
    const activeScale = scaleConfigId
      ? await prisma.gradingScaleConfig.findUnique({ where: { id: scaleConfigId } })
      : await prisma.gradingScaleConfig.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        });

    if (!activeScale) {
      return {
        scaleConfigId: null,
        allowQualitativeLevels: capabilities.allowQualitativeLevels,
        allowPiarAdjustments: capabilities.allowPiarAdjustments,
        levelConfigs: [],
      };
    }

    const rows = await prisma.sieeLevelConfig.findMany({
      where: { scaleConfigId: activeScale.id },
    });

    rows.sort(
      (a, b) =>
        (EDUCATION_LEVEL_ORDER[a.educationLevel] ?? 99) -
          (EDUCATION_LEVEL_ORDER[b.educationLevel] ?? 99) ||
        a.educationLevel.localeCompare(b.educationLevel),
    );

    return {
      scaleConfigId: activeScale.id,
      allowQualitativeLevels: capabilities.allowQualitativeLevels,
      allowPiarAdjustments: capabilities.allowPiarAdjustments,
      levelConfigs: rows.map((r) =>
        this.serializeLevelConfig(r, capabilities.allowQualitativeLevels),
      ),
    };
  }

  async upsertSieeLevelConfig(
    dto: SieeLevelConfigUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();

    if (
      (dto.evaluationMode === 'QUALITATIVE' || dto.evaluationMode === 'MIXED') &&
      !capabilities.allowQualitativeLevels
    ) {
      throw new DomainException(
        ErrorCode.QUALITATIVE_LEVELS_DISABLED,
        'La capacidad de niveles cualitativos está deshabilitada para este colegio por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    const scale = dto.scaleConfigId
      ? await prisma.gradingScaleConfig.findUnique({ where: { id: dto.scaleConfigId } })
      : await prisma.gradingScaleConfig.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala SIEE activa para configurar niveles educativos.',
        HttpStatus.NOT_FOUND,
      );
    }

    const minScore = toNum(scale.minScore);
    const maxScore = toNum(scale.maxScore);

    if (
      dto.passingScoreOverride !== null &&
      dto.passingScoreOverride !== undefined &&
      (dto.passingScoreOverride < minScore - 1e-6 || dto.passingScoreOverride > maxScore + 1e-6)
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La nota mínima aprobatoria del nivel (${dto.passingScoreOverride}) debe estar entre ${minScore} y ${maxScore}.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'passingScoreOverride',
            message: `Debe estar dentro de [${minScore}, ${maxScore}].`,
          },
        ],
      );
    }

    let qualJson: QualitativeScaleItem[] | null = null;
    if (dto.evaluationMode === 'QUALITATIVE' || dto.evaluationMode === 'MIXED') {
      const items =
        dto.qualitativeScaleJson && dto.qualitativeScaleJson.length > 0
          ? dto.qualitativeScaleJson
          : DEFAULT_QUALITATIVE_SCALE_PREESCOLAR.map((i) => ({ ...i }));
      const seenCodes = new Set<string>();
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const code = item.code.trim().toUpperCase();
        if (seenCodes.has(code)) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            `El código cualitativo "${code}" está repetido.`,
            HttpStatus.CONFLICT,
            [{ field: `qualitativeScaleJson.${i}.code`, message: 'Código repetido.' }],
          );
        }
        seenCodes.add(code);
        if (item.numericEquivalent < minScore - 1e-6 || item.numericEquivalent > maxScore + 1e-6) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El equivalente numérico (${item.numericEquivalent}) de "${item.label}" debe estar entre ${minScore} y ${maxScore}.`,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: `qualitativeScaleJson.${i}.numericEquivalent`,
                message: `Debe estar dentro de [${minScore}, ${maxScore}].`,
              },
            ],
          );
        }
      }
      qualJson = items.map((item, idx) => ({
        ...item,
        code: item.code.trim().toUpperCase(),
        shortCode: item.shortCode.trim().toUpperCase(),
        sortOrder: item.sortOrder ?? idx + 1,
      }));
    }

    const saved = await prisma.sieeLevelConfig.upsert({
      where: {
        scaleConfigId_educationLevel: {
          scaleConfigId: scale.id,
          educationLevel: dto.educationLevel,
        },
      },
      update: {
        evaluationMode: dto.evaluationMode,
        showNumericScoreOnReport:
          dto.evaluationMode === 'QUALITATIVE'
            ? Boolean(dto.showNumericScoreOnReport)
            : dto.showNumericScoreOnReport,
        allowPerformanceWeights: dto.allowPerformanceWeights,
        passingScoreOverride: dto.passingScoreOverride ?? null,
        qualitativeScaleJson:
          qualJson !== null ? (qualJson as unknown as TenantPrisma.InputJsonValue) : undefined,
        narrativeTemplate: dto.narrativeTemplate ?? null,
        isActive: dto.isActive ?? true,
      },
      create: {
        scaleConfigId: scale.id,
        educationLevel: dto.educationLevel,
        evaluationMode: dto.evaluationMode,
        showNumericScoreOnReport:
          dto.evaluationMode === 'QUALITATIVE' ? false : dto.showNumericScoreOnReport,
        allowPerformanceWeights: dto.allowPerformanceWeights,
        passingScoreOverride: dto.passingScoreOverride ?? null,
        qualitativeScaleJson:
          qualJson !== null ? (qualJson as unknown as TenantPrisma.InputJsonValue) : undefined,
        narrativeTemplate: dto.narrativeTemplate ?? null,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIEE_LEVEL_CONFIG_SAVED',
      entityType: 'SieeLevelConfig',
      entityId: saved.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: saved,
    });

    return this.serializeLevelConfig(saved, capabilities.allowQualitativeLevels);
  }

  async deleteSieeLevelConfig(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.sieeLevelConfig.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Configuración de nivel SIEE no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await prisma.sieeLevelConfig.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIEE_LEVEL_CONFIG_DELETED',
      entityType: 'SieeLevelConfig',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { id, deleted: true };
  }

  async seedDefaultSieeLevelConfigs(
    scaleConfigId: string | undefined,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();
    const scale = scaleConfigId
      ? await prisma.gradingScaleConfig.findUnique({ where: { id: scaleConfigId } })
      : await prisma.gradingScaleConfig.findFirst({
          where: { isActive: true },
          orderBy: { createdAt: 'asc' },
        });
    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala SIEE activa.',
        HttpStatus.NOT_FOUND,
      );
    }

    const defaults: Array<{
      educationLevel: (typeof EDUCATION_LEVELS)[number];
      evaluationMode: LevelEvaluationModeCode;
      showNumericScoreOnReport: boolean;
      qualitativeScaleJson?: TenantPrisma.InputJsonValue;
      narrativeTemplate?: string | null;
    }> = [
      {
        educationLevel: 'PREESCOLAR',
        evaluationMode: capabilities.allowQualitativeLevels ? 'QUALITATIVE' : 'NUMERIC',
        showNumericScoreOnReport: !capabilities.allowQualitativeLevels,
        qualitativeScaleJson: capabilities.allowQualitativeLevels
          ? (DEFAULT_QUALITATIVE_SCALE_PREESCOLAR as unknown as TenantPrisma.InputJsonValue)
          : undefined,
        narrativeTemplate:
          'Valoración cualitativa de dimensiones del desarrollo infantil (Decreto 2247 de 1997).',
      },
      { educationLevel: 'BASICA_PRIMARIA', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
      { educationLevel: 'BASICA_SECUNDARIA', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
      { educationLevel: 'MEDIA', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
      { educationLevel: 'CLEI', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
    ];

    let created = 0;
    for (const def of defaults) {
      const existing = await prisma.sieeLevelConfig.findUnique({
        where: {
          scaleConfigId_educationLevel: {
            scaleConfigId: scale.id,
            educationLevel: def.educationLevel,
          },
        },
      });
      if (!existing) {
        await prisma.sieeLevelConfig.create({
          data: {
            scaleConfigId: scale.id,
            educationLevel: def.educationLevel,
            evaluationMode: def.evaluationMode,
            showNumericScoreOnReport: def.showNumericScoreOnReport,
            allowPerformanceWeights: false,
            qualitativeScaleJson: def.qualitativeScaleJson,
            narrativeTemplate: def.narrativeTemplate ?? null,
            isActive: true,
          },
        });
        created += 1;
      }
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIEE_LEVEL_CONFIGS_SEEDED',
      entityType: 'GradingScaleConfig',
      entityId: scale.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: { created },
    });

    const list = await this.listSieeLevelConfigs(scale.id);
    return { created, ...list };
  }

  // ===========================================================================
  // 2. BANCO DE DESEMPEÑOS DE APRENDIZAJE (eva_desempenos_aprendizaje)
  // ===========================================================================

  private serializePerformance(p: {
    id: string;
    academicYearId: string;
    academicPeriodId: string;
    subjectId: string;
    gradeLevelId: string | null;
    teacherAssignmentId: string | null;
    code: string;
    title: string;
    description: string;
    dimension: string | null;
    weightPct: unknown;
    isPiarAdapted: boolean;
    piarNotes: string | null;
    sortOrder: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    gradeLevel?: { id: string; code: string; name: string; educationLevel: string } | null;
    subject?: { id: string; code: string; name: string } | null;
    academicPeriod?: { id: string; periodNumber: number; name: string; status: string } | null;
    _count?: { scores: number };
  }) {
    return {
      id: p.id,
      academicYearId: p.academicYearId,
      academicPeriodId: p.academicPeriodId,
      subjectId: p.subjectId,
      gradeLevelId: p.gradeLevelId,
      teacherAssignmentId: p.teacherAssignmentId,
      scope: p.teacherAssignmentId ? ('GROUP_ASSIGNMENT' as const) : ('GRADE_BANK' as const),
      code: p.code,
      title: p.title,
      description: p.description,
      dimension: p.dimension,
      weightPct: p.weightPct !== null && p.weightPct !== undefined ? toNum(p.weightPct) : null,
      isPiarAdapted: p.isPiarAdapted,
      piarNotes: p.piarNotes,
      sortOrder: p.sortOrder,
      isActive: p.isActive,
      gradeLevel: p.gradeLevel ?? null,
      subject: p.subject ?? null,
      academicPeriod: p.academicPeriod ?? null,
      scoresCount: p._count?.scores ?? 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  private buildApplicablePerformanceWhere(params: {
    academicPeriodId: string;
    subjectId: string;
    gradeLevelId?: string | null;
    teacherAssignmentId?: string | null;
    onlyActive?: boolean;
    includePiar?: boolean;
  }): TenantPrisma.LearningPerformanceWhereInput {
    const orClauses: TenantPrisma.LearningPerformanceWhereInput[] = [];
    if (params.teacherAssignmentId) {
      orClauses.push({ teacherAssignmentId: params.teacherAssignmentId });
    }
    if (params.gradeLevelId) {
      orClauses.push({ teacherAssignmentId: null, gradeLevelId: params.gradeLevelId });
    }
    orClauses.push({ teacherAssignmentId: null, gradeLevelId: null });

    return {
      academicPeriodId: params.academicPeriodId,
      subjectId: params.subjectId,
      deletedAt: null,
      ...(params.onlyActive ? { isActive: true } : {}),
      ...(params.includePiar === false ? { isPiarAdapted: false } : {}),
      OR: orClauses,
    };
  }

  async listLearningPerformances(
    query: {
      academicPeriodId?: string;
      subjectId?: string;
      gradeLevelId?: string;
      teacherAssignmentId?: string;
      includePiar?: boolean;
      onlyActive?: boolean;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    let resolvedGradeLevelId = query.gradeLevelId ?? null;
    let resolvedSubjectId = query.subjectId;

    if (query.teacherAssignmentId) {
      const assignment = await this.abacService.assertTeacherAssignmentAccess(
        actor,
        query.teacherAssignmentId,
        'read',
      );
      resolvedGradeLevelId = resolvedGradeLevelId ?? assignment.academicGroup.gradeLevelId;
      resolvedSubjectId = resolvedSubjectId ?? assignment.subjectId;
    } else if (resolvedSubjectId) {
      await this.abacService.assertTeacherSubjectAccess(actor, resolvedSubjectId, undefined, 'read');
    }

    const where: TenantPrisma.LearningPerformanceWhereInput =
      query.academicPeriodId && resolvedSubjectId
        ? this.buildApplicablePerformanceWhere({
            academicPeriodId: query.academicPeriodId,
            subjectId: resolvedSubjectId,
            gradeLevelId: resolvedGradeLevelId,
            teacherAssignmentId: query.teacherAssignmentId ?? null,
            onlyActive: query.onlyActive,
            includePiar: query.includePiar,
          })
        : {
            deletedAt: null,
            ...(query.academicPeriodId ? { academicPeriodId: query.academicPeriodId } : {}),
            ...(resolvedSubjectId ? { subjectId: resolvedSubjectId } : {}),
            ...(resolvedGradeLevelId ? { gradeLevelId: resolvedGradeLevelId } : {}),
            ...(query.teacherAssignmentId ? { teacherAssignmentId: query.teacherAssignmentId } : {}),
            ...(query.onlyActive ? { isActive: true } : {}),
            ...(query.includePiar === false ? { isPiarAdapted: false } : {}),
          };

    const rows = await prisma.learningPerformance.findMany({
      where,
      include: {
        gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
        subject: { select: { id: true, code: true, name: true } },
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        _count: { select: { scores: true } },
      },
      orderBy: [{ isPiarAdapted: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }, { createdAt: 'asc' }],
    });

    rows.sort(compareLearningPerformances);

    return rows.map((r) => this.serializePerformance(r));
  }

  async createLearningPerformance(
    dto: LearningPerformanceCreateInput,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();

    if (dto.isPiarAdapted && !capabilities.allowPiarAdjustments) {
      throw new DomainException(
        ErrorCode.PIAR_ADJUSTMENTS_DISABLED,
        'Los desempeños y ajustes PIAR están deshabilitados para este colegio por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    let resolvedGradeLevelId = dto.gradeLevelId ?? null;
    let resolvedSubjectId = dto.subjectId;
    let educationLevelForWeights: string | null = null;

    if (dto.teacherAssignmentId) {
      const assignment = await this.abacService.assertTeacherAssignmentAccess(
        actor,
        dto.teacherAssignmentId,
        'write',
      );
      resolvedGradeLevelId = resolvedGradeLevelId ?? assignment.academicGroup.gradeLevelId;
      resolvedSubjectId = assignment.subjectId;
      educationLevelForWeights = assignment.academicGroup.gradeLevel.educationLevel;
    } else {
      await this.abacService.assertTeacherSubjectAccess(actor, dto.subjectId, undefined, 'write');
      if (resolvedGradeLevelId) {
        const gl = await prisma.gradeLevel.findUnique({
          where: { id: resolvedGradeLevelId },
          select: { id: true, educationLevel: true },
        });
        if (!gl) {
          throw new DomainException(ErrorCode.NOT_FOUND, 'Grado no encontrado.', HttpStatus.NOT_FOUND);
        }
        educationLevelForWeights = gl.educationLevel;
      }
    }

    const [period, subject, activeScale, closedPolicy] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      prisma.subject.findFirst({ where: { id: resolvedSubjectId, deletedAt: null } }),
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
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

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    const levelConfig = educationLevelForWeights
      ? await this.resolveEffectiveLevelConfig(
          prisma,
          activeScale.id,
          educationLevelForWeights,
          capabilities.allowQualitativeLevels,
        )
      : null;

    const existingList = await prisma.learningPerformance.findMany({
      where: this.buildApplicablePerformanceWhere({
        academicPeriodId: dto.academicPeriodId,
        subjectId: resolvedSubjectId,
        gradeLevelId: resolvedGradeLevelId,
        teacherAssignmentId: dto.teacherAssignmentId ?? null,
        onlyActive: false,
      }),
      select: { id: true, code: true, weightPct: true, isPiarAdapted: true, isActive: true },
    });

    const allowWeights = Boolean(levelConfig?.allowPerformanceWeights ?? activeScale.allowPartialWeights);
    const effectiveWeight = allowWeights ? (dto.weightPct ?? null) : null;
    if (allowWeights && effectiveWeight !== null && !dto.isPiarAdapted) {
      const currentSum = existingList
        .filter((e) => e.isActive && !e.isPiarAdapted && e.weightPct !== null)
        .reduce((acc, e) => acc + toNum(e.weightPct), 0);
      if (currentSum + effectiveWeight > 100.01) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La suma de pesos de desempeños (${(currentSum + effectiveWeight).toFixed(2)}%) supera el 100%.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'weightPct', message: `Peso disponible: ${(100 - currentSum).toFixed(2)}%.` }],
        );
      }
    }

    const prefix = dto.isPiarAdapted ? 'PIAR' : 'DES';
    let finalCode = dto.code?.trim().toUpperCase();
    if (!finalCode) {
      let seq = getNextPerformanceCodeNumber(existingList, Boolean(dto.isPiarAdapted));
      const usedCodes = new Set(existingList.map((e) => e.code.toUpperCase()));
      do {
        finalCode = `${prefix}-${String(seq).padStart(2, '0')}`;
        seq += 1;
      } while (usedCodes.has(finalCode));
    }

    const derivedSortOrder = extractPerformanceCodeSortOrder(
      finalCode,
      dto.sortOrder ?? existingList.length + 1,
    );

    const created = await prisma.learningPerformance.create({
      data: {
        academicYearId: period.academicYearId,
        academicPeriodId: dto.academicPeriodId,
        subjectId: resolvedSubjectId,
        gradeLevelId: resolvedGradeLevelId,
        teacherAssignmentId: dto.teacherAssignmentId ?? null,
        code: finalCode,
        title: dto.title.trim(),
        description: dto.description.trim(),
        dimension: dto.dimension ?? null,
        weightPct: effectiveWeight,
        isPiarAdapted: Boolean(dto.isPiarAdapted),
        piarNotes: dto.isPiarAdapted ? (dto.piarNotes?.trim() || null) : null,
        sortOrder: derivedSortOrder,
        isActive: dto.isActive ?? true,
        createdById: actor.sub,
      },
      include: {
        gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
        subject: { select: { id: true, code: true, name: true } },
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        _count: { select: { scores: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'LEARNING_PERFORMANCE_CREATED_CLOSED_PERIOD'
        : 'LEARNING_PERFORMANCE_CREATED',
      entityType: 'LearningPerformance',
      entityId: created.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: { ...created, closedModifyReason: windowCheck.closedModifyReason },
    });

    return this.serializePerformance(created);
  }

  async updateLearningPerformance(
    id: string,
    dto: LearningPerformanceUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();
    const existing = await prisma.learningPerformance.findFirst({
      where: { id, deletedAt: null },
      include: {
        academicPeriod: true,
        gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
        teacherAssignment: { include: { academicGroup: { include: { gradeLevel: true } } } },
      },
    });

    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Desempeño de aprendizaje no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (dto.isPiarAdapted && !capabilities.allowPiarAdjustments) {
      throw new DomainException(
        ErrorCode.PIAR_ADJUSTMENTS_DISABLED,
        'Los ajustes PIAR están deshabilitados para este colegio por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (existing.teacherAssignmentId) {
      await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    } else {
      await this.abacService.assertTeacherSubjectAccess(
        actor,
        existing.subjectId,
        existing.academicYearId,
        'write',
      );
    }

    const [activeScale, closedPolicy] = await Promise.all([
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason: dto.closedModifyReason, ...closedPolicy },
    );

    const eduLevel =
      existing.teacherAssignment?.academicGroup.gradeLevel.educationLevel ??
      existing.gradeLevel?.educationLevel ??
      null;
    const levelConfig = eduLevel
      ? await this.resolveEffectiveLevelConfig(
          prisma,
          activeScale.id,
          eduLevel,
          capabilities.allowQualitativeLevels,
        )
      : null;

    const allowWeights = Boolean(levelConfig?.allowPerformanceWeights ?? activeScale.allowPartialWeights);
    const nextIsPiar = dto.isPiarAdapted !== undefined ? dto.isPiarAdapted : existing.isPiarAdapted;

    if (allowWeights && dto.weightPct !== undefined && dto.weightPct !== null && !nextIsPiar) {
      const siblings = await prisma.learningPerformance.findMany({
        where: {
          ...this.buildApplicablePerformanceWhere({
            academicPeriodId: existing.academicPeriodId,
            subjectId: existing.subjectId,
            gradeLevelId: existing.gradeLevelId,
            teacherAssignmentId: existing.teacherAssignmentId,
            onlyActive: true,
          }),
          id: { not: id },
          isPiarAdapted: false,
        },
        select: { weightPct: true },
      });
      const othersSum = siblings.reduce(
        (acc, s) => acc + (s.weightPct !== null ? toNum(s.weightPct) : 0),
        0,
      );
      if (othersSum + dto.weightPct > 100.01) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La suma de pesos de desempeños (${(othersSum + dto.weightPct).toFixed(2)}%) supera el 100%.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'weightPct', message: `Peso disponible: ${(100 - othersSum).toFixed(2)}%.` }],
        );
      }
    }

    const normalizedCode = dto.code !== undefined ? dto.code.trim().toUpperCase() : undefined;
    const derivedSortOrder =
      normalizedCode !== undefined
        ? extractPerformanceCodeSortOrder(normalizedCode, dto.sortOrder ?? existing.sortOrder)
        : dto.sortOrder;

    const updated = await prisma.learningPerformance.update({
      where: { id },
      data: {
        ...(normalizedCode !== undefined ? { code: normalizedCode } : {}),
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
        ...(dto.dimension !== undefined ? { dimension: dto.dimension } : {}),
        ...(dto.weightPct !== undefined
          ? { weightPct: allowWeights ? dto.weightPct : null }
          : {}),
        ...(dto.isPiarAdapted !== undefined ? { isPiarAdapted: dto.isPiarAdapted } : {}),
        ...(dto.piarNotes !== undefined ? { piarNotes: dto.piarNotes?.trim() || null } : {}),
        ...(derivedSortOrder !== undefined ? { sortOrder: derivedSortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
        subject: { select: { id: true, code: true, name: true } },
        academicPeriod: { select: { id: true, periodNumber: true, name: true, status: true } },
        _count: { select: { scores: true } },
      },
    });

    if (dto.weightPct !== undefined || dto.isActive !== undefined) {
      await this.recalculateAffectedByPerformanceChange(
        prisma,
        existing.academicPeriodId,
        existing.subjectId,
        existing.academicYearId,
        existing.id,
        existing.academicPeriod.status === 'CLOSED',
        windowCheck.isClosedOverride
          ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
          : null,
      );
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LEARNING_PERFORMANCE_UPDATED',
      entityType: 'LearningPerformance',
      entityId: updated.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return this.serializePerformance(updated);
  }

  async deleteLearningPerformance(
    id: string,
    closedModifyReason: string | undefined,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.learningPerformance.findFirst({
      where: { id, deletedAt: null },
      include: { academicPeriod: true },
    });

    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Desempeño de aprendizaje no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (existing.teacherAssignmentId) {
      await this.abacService.assertTeacherAssignmentAccess(actor, existing.teacherAssignmentId, 'write');
    } else {
      await this.abacService.assertTeacherSubjectAccess(
        actor,
        existing.subjectId,
        existing.academicYearId,
        'write',
      );
    }

    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason, ...closedPolicy },
    );

    const affectedScores = await prisma.learningPerformanceScore.findMany({
      where: { learningPerformanceId: id },
      select: { enrollmentId: true },
      distinct: ['enrollmentId'],
    });

    await prisma.learningPerformance.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    if (affectedScores.length > 0) {
      await this.recalculatePerformancePeriodGradesForEnrollments(
        prisma,
        {
          enrollmentIds: affectedScores.map((s) => s.enrollmentId),
          subjectId: existing.subjectId,
          academicPeriodId: existing.academicPeriodId,
          academicYearId: existing.academicYearId,
          teacherAssignmentId: existing.teacherAssignmentId,
          periodIsClosed: existing.academicPeriod.status === 'CLOSED',
          closedOverride: windowCheck.isClosedOverride
            ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
            : null,
        },
      );
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LEARNING_PERFORMANCE_DELETED',
      entityType: 'LearningPerformance',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { id, deleted: true };
  }

  async cloneLearningPerformances(
    dto: LearningPerformanceCloneInput,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();

    if (dto.sourceAcademicPeriodId === dto.targetAcademicPeriodId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo origen y el periodo destino deben ser diferentes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    let resolvedGradeLevelId = dto.gradeLevelId ?? null;
    if (dto.teacherAssignmentId) {
      const assignment = await this.abacService.assertTeacherAssignmentAccess(
        actor,
        dto.teacherAssignmentId,
        'write',
      );
      resolvedGradeLevelId = resolvedGradeLevelId ?? assignment.academicGroup.gradeLevelId;
    } else {
      await this.abacService.assertTeacherSubjectAccess(actor, dto.subjectId, undefined, 'write');
    }

    const [targetPeriod, closedPolicy] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.targetAcademicPeriodId } }),
      this.getClosedPeriodPolicy(),
    ]);
    if (!targetPeriod) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo destino no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    this.abacService.assertGradeWriteWindowAndLock(actor, targetPeriod, closedPolicy);

    const [sources, existingTarget] = await Promise.all([
      prisma.learningPerformance.findMany({
        where: this.buildApplicablePerformanceWhere({
          academicPeriodId: dto.sourceAcademicPeriodId,
          subjectId: dto.subjectId,
          gradeLevelId: resolvedGradeLevelId,
          teacherAssignmentId: dto.teacherAssignmentId ?? null,
          onlyActive: true,
          includePiar: dto.includePiarAdapted && capabilities.allowPiarAdjustments,
        }),
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      }),
      prisma.learningPerformance.findMany({
        where: this.buildApplicablePerformanceWhere({
          academicPeriodId: dto.targetAcademicPeriodId,
          subjectId: dto.subjectId,
          gradeLevelId: resolvedGradeLevelId,
          teacherAssignmentId: dto.teacherAssignmentId ?? null,
          onlyActive: false,
        }),
        select: { code: true },
      }),
    ]);

    sources.sort(compareLearningPerformances);
    const existingCodes = new Set(existingTarget.map((e) => e.code.toUpperCase()));
    let clonedCount = 0;

    for (const src of sources) {
      if (existingCodes.has(src.code.toUpperCase())) continue;
      await prisma.learningPerformance.create({
        data: {
          academicYearId: targetPeriod.academicYearId,
          academicPeriodId: dto.targetAcademicPeriodId,
          subjectId: dto.subjectId,
          gradeLevelId: resolvedGradeLevelId ?? src.gradeLevelId,
          teacherAssignmentId: dto.teacherAssignmentId ?? null,
          code: src.code,
          title: src.title,
          description: src.description,
          dimension: src.dimension,
          weightPct: src.weightPct,
          isPiarAdapted: src.isPiarAdapted,
          piarNotes: src.piarNotes,
          sortOrder: extractPerformanceCodeSortOrder(src.code, src.sortOrder),
          isActive: true,
          createdById: actor.sub,
        },
      });
      existingCodes.add(src.code.toUpperCase());
      clonedCount += 1;
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'LEARNING_PERFORMANCES_CLONED',
      entityType: 'AcademicPeriod',
      entityId: dto.targetAcademicPeriodId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        sourceAcademicPeriodId: dto.sourceAcademicPeriodId,
        targetAcademicPeriodId: dto.targetAcademicPeriodId,
        subjectId: dto.subjectId,
        clonedCount,
      },
    });

    return { clonedCount, skippedCount: sources.length - clonedCount };
  }

  // ===========================================================================
  // 3. GUARDADO EN LOTE DE NOTAS POR DESEMPEÑO (eva_notas_desempenos)
  // ===========================================================================

  async savePerformanceGradesBulk(
    dto: PerformanceGradesBulkInput,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );

    if (dto.grades.some((g) => g.isPiarAdjusted) && !capabilities.allowPiarAdjustments) {
      throw new DomainException(
        ErrorCode.PIAR_ADJUSTMENTS_DISABLED,
        'Los ajustes PIAR en calificación están deshabilitados para este colegio por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [period, activeScale, closedPolicy] = await Promise.all([
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const levelConfig = await this.resolveEffectiveLevelConfig(
      prisma,
      activeScale.id,
      assignment.academicGroup.gradeLevel.educationLevel,
      capabilities.allowQualitativeLevels,
    );
    const scaleMath = this.toScaleMath(activeScale);
    const performanceIds = Array.from(new Set(dto.grades.map((g) => g.learningPerformanceId)));
    const enrollmentIds = Array.from(new Set(dto.grades.map((g) => g.enrollmentId)));

    const [validPerformances, validEnrollments, lockedGradesCount] = await Promise.all([
      prisma.learningPerformance.findMany({
        where: {
          ...this.buildApplicablePerformanceWhere({
            academicPeriodId: dto.academicPeriodId,
            subjectId: assignment.subjectId,
            gradeLevelId: assignment.academicGroup.gradeLevelId,
            teacherAssignmentId: dto.teacherAssignmentId,
            onlyActive: true,
          }),
          id: { in: performanceIds },
        },
        select: { id: true, isPiarAdapted: true },
      }),
      prisma.enrollment.findMany({
        where: {
          id: { in: enrollmentIds },
          academicGroupId: assignment.academicGroupId,
          academicYearId: assignment.academicGroup.academicYearId,
          deletedAt: null,
        },
        select: { id: true },
      }),
      prisma.periodSubjectGrade.count({
        where: {
          enrollmentId: { in: enrollmentIds },
          subjectId: assignment.subjectId,
          academicPeriodId: dto.academicPeriodId,
          isLocked: true,
        },
      }),
    ]);

    if (validPerformances.length !== performanceIds.length) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Uno o más desempeños no pertenecen a esta asignatura, grado o periodo.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (validEnrollments.length !== enrollmentIds.length) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Una o más matrículas no pertenecen al grupo académico de esta carga docente.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      dto.academicPeriodId,
      { academicYearId: assignment.academicGroup.academicYearId, periodNumber: period.periodNumber },
    );
    if (enrollmentIds.some((id) => excludedEnrollmentIds.has(id))) {
      throw new DomainException(
        ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
        'Uno o más estudiantes no están habilitados (chequeados) en este periodo académico.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      hasLockedGrade: lockedGradesCount > 0,
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    const isQualitative = levelConfig.evaluationMode === 'QUALITATIVE';
    const isMixed = levelConfig.evaluationMode === 'MIXED';
    const qualScale = levelConfig.qualitativeScale;

    // Validar y normalizar cada valoración antes de iniciar la transacción
    const normalizedItems = dto.grades.map((item, idx) => {
      const hasNumeric = item.numericScore !== null && item.numericScore !== undefined;
      const hasQualCode = Boolean(item.qualitativeCode && item.qualitativeCode.trim().length > 0);

      if (!hasNumeric && !hasQualCode) {
        return {
          ...item,
          clear: true as const,
          resolvedNumeric: null,
          resolvedQualCode: null,
          resolvedQualLabel: null,
          resolvedLevelId: null,
        };
      }

      if (isQualitative) {
        let qualItem: QualitativeScaleItem | null = null;
        if (hasQualCode) {
          const codeNorm = item.qualitativeCode!.trim().toUpperCase();
          qualItem =
            qualScale.find((q) => q.code.toUpperCase() === codeNorm) ??
            qualScale.find((q) => q.shortCode.toUpperCase() === codeNorm) ??
            qualScale.find((q) => q.nationalLevel.toUpperCase() === codeNorm) ??
            null;
          if (!qualItem) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              `El código cualitativo "${item.qualitativeCode}" no pertenece a la escala configurada para ${levelConfig.educationLevel}.`,
              HttpStatus.BAD_REQUEST,
              [{ field: `grades.${idx}.qualitativeCode`, message: 'Código cualitativo inválido.' }],
            );
          }
        } else if (hasNumeric) {
          const numVal = clampScore(item.numericScore!, scaleMath.minScore, scaleMath.maxScore);
          const matchedLvl = resolvePerformanceLevel(numVal, activeScale.performanceLevels);
          qualItem =
            (matchedLvl?.nationalLevel
              ? qualScale.find((q) => q.nationalLevel === matchedLvl.nationalLevel)
              : null) ??
            qualScale[0] ??
            null;
        }

        const resolvedNum = qualItem
          ? roundScore(
              clampScore(qualItem.numericEquivalent, scaleMath.minScore, scaleMath.maxScore),
              scaleMath.decimalPlaces,
              scaleMath.roundingMode,
            )
          : null;
        const matchedLevel = qualItem
          ? activeScale.performanceLevels.find((l) => l.nationalLevel === qualItem!.nationalLevel) ??
            (resolvedNum !== null
              ? resolvePerformanceLevel(resolvedNum, activeScale.performanceLevels)
              : null)
          : null;

        return {
          ...item,
          clear: false as const,
          resolvedNumeric: resolvedNum,
          resolvedQualCode: qualItem?.code ?? null,
          resolvedQualLabel: qualItem?.label ?? null,
          resolvedLevelId: matchedLevel?.id ?? null,
        };
      }

      // Modo NUMERIC o MIXED
      if (!hasNumeric) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debe ingresar una nota numérica válida para el desempeño.',
          HttpStatus.BAD_REQUEST,
          [{ field: `grades.${idx}.numericScore`, message: 'Nota numérica obligatoria.' }],
        );
      }
      const rawScore = item.numericScore!;
      if (rawScore < scaleMath.minScore - 1e-6 || rawScore > scaleMath.maxScore + 1e-6) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La valoración del desempeño (${rawScore}) debe estar entre ${scaleMath.minScore} y ${scaleMath.maxScore}.`,
          HttpStatus.BAD_REQUEST,
          [
            {
              field: `grades.${idx}.numericScore`,
              message: `Rango válido: ${scaleMath.minScore} a ${scaleMath.maxScore}.`,
            },
          ],
        );
      }
      const rounded = roundScore(rawScore, scaleMath.decimalPlaces, scaleMath.roundingMode);
      const matchedLevel = resolvePerformanceLevel(rounded, activeScale.performanceLevels);
      const mixedQual =
        isMixed && qualScale.length > 0
          ? (matchedLevel?.nationalLevel
              ? qualScale.find((q) => q.nationalLevel === matchedLevel.nationalLevel)
              : null) ?? null
          : null;

      return {
        ...item,
        clear: false as const,
        resolvedNumeric: rounded,
        resolvedQualCode: mixedQual?.code ?? null,
        resolvedQualLabel: mixedQual?.label ?? null,
        resolvedLevelId: matchedLevel?.id ?? null,
      };
    });

    await prisma.$transaction(async (tx) => {
      for (const item of normalizedItems) {
        if (item.clear) {
          await tx.learningPerformanceScore.deleteMany({
            where: {
              learningPerformanceId: item.learningPerformanceId,
              enrollmentId: item.enrollmentId,
            },
          });
        } else {
          await tx.learningPerformanceScore.upsert({
            where: {
              learningPerformanceId_enrollmentId: {
                learningPerformanceId: item.learningPerformanceId,
                enrollmentId: item.enrollmentId,
              },
            },
            update: {
              numericScore: item.resolvedNumeric,
              qualitativeCode: item.resolvedQualCode,
              qualitativeLabel: item.resolvedQualLabel,
              performanceLevelId: item.resolvedLevelId,
              isPiarAdjusted: Boolean(item.isPiarAdjusted),
              piarAdjustmentNote: item.piarAdjustmentNote ?? null,
              observation: item.observation ?? null,
              gradedById: actor.sub,
            },
            create: {
              learningPerformanceId: item.learningPerformanceId,
              enrollmentId: item.enrollmentId,
              numericScore: item.resolvedNumeric,
              qualitativeCode: item.resolvedQualCode,
              qualitativeLabel: item.resolvedQualLabel,
              performanceLevelId: item.resolvedLevelId,
              isPiarAdjusted: Boolean(item.isPiarAdjusted),
              piarAdjustmentNote: item.piarAdjustmentNote ?? null,
              observation: item.observation ?? null,
              gradedById: actor.sub,
            },
          });
        }
      }

      await this.recalculatePerformancePeriodGradesForEnrollments(tx, {
        enrollmentIds,
        subjectId: assignment.subjectId,
        academicPeriodId: dto.academicPeriodId,
        academicYearId: assignment.academicGroup.academicYearId,
        teacherAssignmentId: dto.teacherAssignmentId,
        periodIsClosed: period.status === 'CLOSED',
        closedOverride: windowCheck.isClosedOverride
          ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
          : null,
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: windowCheck.isClosedOverride
        ? 'GRADE_MODIFIED_IN_CLOSED_PERIOD'
        : 'PERFORMANCE_GRADES_BULK_SAVED',
      entityType: 'PeriodSubjectGrade',
      entityId: dto.academicPeriodId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        teacherAssignmentId: dto.teacherAssignmentId,
        academicPeriodId: dto.academicPeriodId,
        evaluationMode: levelConfig.evaluationMode,
        savedItems: dto.grades.length,
        affectedStudents: enrollmentIds.length,
        closedModifyReason: windowCheck.closedModifyReason,
      },
    });

    return {
      savedItems: dto.grades.length,
      affectedStudents: enrollmentIds.length,
      evaluationMode: levelConfig.evaluationMode,
      isClosedOverride: windowCheck.isClosedOverride,
    };
  }

  // ===========================================================================
  // 4. AJUSTES RAZONABLES PIAR POR ASIGNATURA Y PERIODO (eva_ajustes_piar_periodo)
  // ===========================================================================

  async listPiarAdjustments(
    query: { academicGroupId: string; subjectId: string; academicPeriodId: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();
    if (!capabilities.allowPiarAdjustments) {
      throw new DomainException(
        ErrorCode.PIAR_ADJUSTMENTS_DISABLED,
        'El módulo de ajustes PIAR está deshabilitado para este colegio por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    await this.abacService.assertTeacherLoadAccess(
      actor,
      query.academicGroupId,
      query.subjectId,
      'read',
    );

    const rows = await prisma.studentPiarSubjectAdjustment.findMany({
      where: {
        subjectId: query.subjectId,
        academicPeriodId: query.academicPeriodId,
        enrollment: { academicGroupId: query.academicGroupId, deletedAt: null },
      },
      include: {
        enrollment: {
          include: {
            student: {
              select: {
                id: true,
                studentCode: true,
                firstName: true,
                lastName: true,
                hasPiar: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return rows.map((r) => ({
      id: r.id,
      enrollmentId: r.enrollmentId,
      subjectId: r.subjectId,
      academicPeriodId: r.academicPeriodId,
      hasReasonableAdjustment: r.hasReasonableAdjustment,
      adjustmentSummary: r.adjustmentSummary,
      adaptedObjectives: r.adaptedObjectives,
      evaluationAccommodations: r.evaluationAccommodations,
      customPassingScore:
        r.customPassingScore !== null && r.customPassingScore !== undefined
          ? toNum(r.customPassingScore)
          : null,
      showPiarNoteOnReport: r.showPiarNoteOnReport,
      student: r.enrollment.student,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async upsertPiarAdjustment(
    dto: StudentPiarSubjectAdjustmentUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const capabilities = this.getCapabilities();
    if (!capabilities.allowPiarAdjustments) {
      throw new DomainException(
        ErrorCode.PIAR_ADJUSTMENTS_DISABLED,
        'El módulo de ajustes PIAR está deshabilitado para este colegio por SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [enrollment, period, activeScale, closedPolicy] = await Promise.all([
      prisma.enrollment.findFirst({
        where: { id: dto.enrollmentId, deletedAt: null },
        include: {
          student: { select: { id: true, firstName: true, lastName: true, hasPiar: true } },
          academicGroup: { include: { gradeLevel: true } },
        },
      }),
      prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } }),
      this.getActiveScaleFull(prisma),
      this.getClosedPeriodPolicy(),
    ]);

    if (!enrollment) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Matrícula no encontrada.', HttpStatus.NOT_FOUND);
    }
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (!enrollment.student.hasPiar) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El estudiante ${enrollment.student.firstName} ${enrollment.student.lastName} no tiene activo el indicador PIAR en su ficha SIMAT (Decreto 1421 de 2017). Actívalo primero en su ficha estudiantil.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const isActiveInPeriod = await isEnrollmentActiveInPeriod(
      prisma,
      enrollment.id,
      dto.academicPeriodId,
    );
    if (!isActiveInPeriod) {
      throw new DomainException(
        ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
        'El estudiante no está habilitado (chequeado) en el periodo académico seleccionado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const access = await this.abacService.assertTeacherLoadAccess(
      actor,
      enrollment.academicGroupId,
      dto.subjectId,
      'write',
    );

    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(actor, period, {
      closedModifyReason: dto.closedModifyReason,
      ...closedPolicy,
    });

    if (
      dto.customPassingScore !== null &&
      dto.customPassingScore !== undefined &&
      (dto.customPassingScore < activeScale.minScore - 1e-6 ||
        dto.customPassingScore > activeScale.maxScore + 1e-6)
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La nota mínima aprobatoria PIAR (${dto.customPassingScore}) debe estar entre ${activeScale.minScore} y ${activeScale.maxScore}.`,
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'customPassingScore',
            message: `Debe estar entre ${activeScale.minScore} y ${activeScale.maxScore}.`,
          },
        ],
      );
    }

    const saved = await prisma.studentPiarSubjectAdjustment.upsert({
      where: {
        enrollmentId_subjectId_academicPeriodId: {
          enrollmentId: dto.enrollmentId,
          subjectId: dto.subjectId,
          academicPeriodId: dto.academicPeriodId,
        },
      },
      update: {
        hasReasonableAdjustment: dto.hasReasonableAdjustment,
        adjustmentSummary: dto.adjustmentSummary.trim(),
        adaptedObjectives: dto.adaptedObjectives?.trim() || null,
        evaluationAccommodations: dto.evaluationAccommodations?.trim() || null,
        customPassingScore: dto.customPassingScore ?? null,
        showPiarNoteOnReport: dto.showPiarNoteOnReport ?? true,
        updatedById: actor.sub,
      },
      create: {
        enrollmentId: dto.enrollmentId,
        subjectId: dto.subjectId,
        academicPeriodId: dto.academicPeriodId,
        hasReasonableAdjustment: dto.hasReasonableAdjustment,
        adjustmentSummary: dto.adjustmentSummary.trim(),
        adaptedObjectives: dto.adaptedObjectives?.trim() || null,
        evaluationAccommodations: dto.evaluationAccommodations?.trim() || null,
        customPassingScore: dto.customPassingScore ?? null,
        showPiarNoteOnReport: dto.showPiarNoteOnReport ?? true,
        updatedById: actor.sub,
      },
    });

    // Recalcular si ya tiene notas por desempeño (por ejemplo, si cambió customPassingScore o hasReasonableAdjustment)
    await this.recalculatePerformancePeriodGradesForEnrollments(prisma, {
      enrollmentIds: [dto.enrollmentId],
      subjectId: dto.subjectId,
      academicPeriodId: dto.academicPeriodId,
      academicYearId: enrollment.academicYearId,
      teacherAssignmentId: access.teacherAssignment?.id ?? null,
      periodIsClosed: period.status === 'CLOSED',
      closedOverride: windowCheck.isClosedOverride
        ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
        : null,
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PIAR_SUBJECT_ADJUSTMENT_SAVED',
      entityType: 'StudentPiarSubjectAdjustment',
      entityId: saved.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: saved,
    });

    return {
      id: saved.id,
      enrollmentId: saved.enrollmentId,
      subjectId: saved.subjectId,
      academicPeriodId: saved.academicPeriodId,
      hasReasonableAdjustment: saved.hasReasonableAdjustment,
      adjustmentSummary: saved.adjustmentSummary,
      adaptedObjectives: saved.adaptedObjectives,
      evaluationAccommodations: saved.evaluationAccommodations,
      customPassingScore:
        saved.customPassingScore !== null && saved.customPassingScore !== undefined
          ? toNum(saved.customPassingScore)
          : null,
      showPiarNoteOnReport: saved.showPiarNoteOnReport,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async deletePiarAdjustment(
    id: string,
    closedModifyReason: string | undefined,
    actor: TenantAccessJwtPayload,
    meta: Phase5bRequestMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.studentPiarSubjectAdjustment.findUnique({
      where: { id },
      include: {
        academicPeriod: true,
        enrollment: { select: { id: true, academicGroupId: true, academicYearId: true } },
      },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Ajuste PIAR no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const access = await this.abacService.assertTeacherLoadAccess(
      actor,
      existing.enrollment.academicGroupId,
      existing.subjectId,
      'write',
    );
    const closedPolicy = await this.getClosedPeriodPolicy();
    const windowCheck = this.abacService.assertGradeWriteWindowAndLock(
      actor,
      existing.academicPeriod,
      { closedModifyReason, ...closedPolicy },
    );

    await prisma.studentPiarSubjectAdjustment.delete({ where: { id } });

    await this.recalculatePerformancePeriodGradesForEnrollments(prisma, {
      enrollmentIds: [existing.enrollmentId],
      subjectId: existing.subjectId,
      academicPeriodId: existing.academicPeriodId,
      academicYearId: existing.enrollment.academicYearId,
      teacherAssignmentId: access.teacherAssignment?.id ?? null,
      periodIsClosed: existing.academicPeriod.status === 'CLOSED',
      closedOverride: windowCheck.isClosedOverride
        ? { reason: windowCheck.closedModifyReason!, modifiedById: actor.sub }
        : null,
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PIAR_SUBJECT_ADJUSTMENT_DELETED',
      entityType: 'StudentPiarSubjectAdjustment',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 5. ENRIQUECIMIENTO DE PLANILLA Y RECÁLCULO CONSOLIDADO (5B)
  // ===========================================================================

  async getGradebookPerformanceContext(
    prisma: PrismaLike,
    params: {
      scaleConfigId: string;
      educationLevel: string;
      academicPeriodId: string;
      subjectId: string;
      gradeLevelId: string;
      teacherAssignmentId: string | null;
      enrollmentIds: string[];
    },
  ) {
    const capabilities = this.getCapabilities();
    const [levelConfig, performancesRaw, piarAdjustmentsRaw] = await Promise.all([
      this.resolveEffectiveLevelConfig(
        prisma,
        params.scaleConfigId,
        params.educationLevel,
        capabilities.allowQualitativeLevels,
      ),
      prisma.learningPerformance.findMany({
        where: this.buildApplicablePerformanceWhere({
          academicPeriodId: params.academicPeriodId,
          subjectId: params.subjectId,
          gradeLevelId: params.gradeLevelId,
          teacherAssignmentId: params.teacherAssignmentId,
          onlyActive: true,
          includePiar: capabilities.allowPiarAdjustments,
        }),
        include: {
          scores: {
            where: {
              enrollmentId: {
                in: params.enrollmentIds.length > 0 ? params.enrollmentIds : ['__none__'],
              },
            },
          },
          _count: { select: { scores: true } },
        },
        orderBy: [{ isPiarAdapted: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }, { createdAt: 'asc' }],
      }),
      capabilities.allowPiarAdjustments
        ? prisma.studentPiarSubjectAdjustment.findMany({
            where: {
              enrollmentId: {
                in: params.enrollmentIds.length > 0 ? params.enrollmentIds : ['__none__'],
              },
              subjectId: params.subjectId,
              academicPeriodId: params.academicPeriodId,
            },
          })
        : Promise.resolve([]),
    ]);

    performancesRaw.sort(compareLearningPerformances);

    const scoresByEnrollment = new Map<
      string,
      Record<
        string,
        {
          numericScore: number | null;
          qualitativeCode: string | null;
          qualitativeLabel: string | null;
          performanceLevelId: string | null;
          isPiarAdjusted: boolean;
          piarAdjustmentNote: string | null;
          observation: string | null;
        }
      >
    >();

    for (const perf of performancesRaw) {
      for (const s of perf.scores) {
        const entry = scoresByEnrollment.get(s.enrollmentId) ?? {};
        entry[perf.id] = {
          numericScore:
            s.numericScore !== null && s.numericScore !== undefined ? toNum(s.numericScore) : null,
          qualitativeCode: s.qualitativeCode ?? null,
          qualitativeLabel: s.qualitativeLabel ?? null,
          performanceLevelId: s.performanceLevelId ?? null,
          isPiarAdjusted: s.isPiarAdjusted,
          piarAdjustmentNote: s.piarAdjustmentNote ?? null,
          observation: s.observation ?? null,
        };
        scoresByEnrollment.set(s.enrollmentId, entry);
      }
    }

    const piarByEnrollment = new Map(
      piarAdjustmentsRaw.map((adj) => [
        adj.enrollmentId,
        {
          id: adj.id,
          hasReasonableAdjustment: adj.hasReasonableAdjustment,
          adjustmentSummary: adj.adjustmentSummary,
          adaptedObjectives: adj.adaptedObjectives,
          evaluationAccommodations: adj.evaluationAccommodations,
          customPassingScore:
            adj.customPassingScore !== null && adj.customPassingScore !== undefined
              ? toNum(adj.customPassingScore)
              : null,
          showPiarNoteOnReport: adj.showPiarNoteOnReport,
          updatedAt: adj.updatedAt.toISOString(),
        },
      ]),
    );

    const standardPerfs = performancesRaw.filter((p) => !p.isPiarAdapted);
    const declaredWeights = standardPerfs
      .map((p) => (p.weightPct !== null && p.weightPct !== undefined ? toNum(p.weightPct) : null))
      .filter((w): w is number => w !== null && w > 0);
    const totalWeightPct = Number(declaredWeights.reduce((acc, w) => acc + w, 0).toFixed(2));
    const isWeightedActive =
      levelConfig.allowPerformanceWeights &&
      standardPerfs.length > 0 &&
      declaredWeights.length === standardPerfs.length &&
      Math.abs(totalWeightPct - 100) <= 0.01;

    return {
      levelConfig,
      performanceWeightsSummary: {
        allowPerformanceWeights: levelConfig.allowPerformanceWeights,
        totalWeightPct,
        isWeightedActive,
      },
      learningPerformances: performancesRaw.map((p) => this.serializePerformance(p)),
      scoresByEnrollment,
      piarByEnrollment,
    };
  }

  private async recalculateAffectedByPerformanceChange(
    prisma: PrismaLike,
    academicPeriodId: string,
    subjectId: string,
    academicYearId: string,
    learningPerformanceId: string,
    periodIsClosed: boolean,
    closedOverride: { reason: string; modifiedById: string } | null,
  ) {
    const scored = await prisma.learningPerformanceScore.findMany({
      where: { learningPerformanceId },
      select: { enrollmentId: true },
      distinct: ['enrollmentId'],
    });
    if (scored.length === 0) return;

    await this.recalculatePerformancePeriodGradesForEnrollments(prisma, {
      enrollmentIds: scored.map((s) => s.enrollmentId),
      subjectId,
      academicPeriodId,
      academicYearId,
      teacherAssignmentId: null,
      periodIsClosed,
      closedOverride,
    });
  }

  async recalculatePerformancePeriodGradesForEnrollments(
    tx: PrismaLike,
    params: {
      enrollmentIds: string[];
      subjectId: string;
      academicPeriodId: string;
      academicYearId: string;
      teacherAssignmentId: string | null;
      periodIsClosed: boolean;
      closedOverride: { reason: string; modifiedById: string } | null;
    },
  ) {
    if (params.enrollmentIds.length === 0) return;

    const capabilities = this.getCapabilities();
    const activeScale = await this.getActiveScaleFull(tx);
    const scaleMath = this.toScaleMath(activeScale);

    const enrollments = await tx.enrollment.findMany({
      where: { id: { in: params.enrollmentIds }, deletedAt: null },
      include: {
        student: { select: { id: true, hasPiar: true } },
        academicGroup: { include: { gradeLevel: true } },
      },
    });
    if (enrollments.length === 0) return;

    const firstGroup = enrollments[0].academicGroup;
    const levelConfig = await this.resolveEffectiveLevelConfig(
      tx,
      activeScale.id,
      firstGroup.gradeLevel.educationLevel,
      capabilities.allowQualitativeLevels,
    );

    const transferProtectedKeys = await getTransferProtectedGradeKeys(
      tx,
      params.academicPeriodId,
      params.subjectId,
    );

    const [performances, scores, existingGrades, piarAdjustments, absenceGroups, sessionGroups] =
      await Promise.all([
        tx.learningPerformance.findMany({
          where: this.buildApplicablePerformanceWhere({
            academicPeriodId: params.academicPeriodId,
            subjectId: params.subjectId,
            gradeLevelId: firstGroup.gradeLevelId,
            teacherAssignmentId: params.teacherAssignmentId,
            onlyActive: true,
            includePiar: capabilities.allowPiarAdjustments,
          }),
          orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
        }),
        tx.learningPerformanceScore.findMany({
          where: {
            enrollmentId: { in: params.enrollmentIds },
            learningPerformance: {
              academicPeriodId: params.academicPeriodId,
              subjectId: params.subjectId,
              deletedAt: null,
              isActive: true,
            },
          },
        }),
        tx.periodSubjectGrade.findMany({
          where: {
            enrollmentId: { in: params.enrollmentIds },
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
          },
        }),
        capabilities.allowPiarAdjustments
          ? tx.studentPiarSubjectAdjustment.findMany({
              where: {
                enrollmentId: { in: params.enrollmentIds },
                subjectId: params.subjectId,
                academicPeriodId: params.academicPeriodId,
              },
            })
          : Promise.resolve([]),
        tx.attendanceRecord.groupBy({
          by: ['enrollmentId'],
          where: {
            enrollmentId: { in: params.enrollmentIds },
            academicPeriodId: params.academicPeriodId,
            status: 'ABSENT',
            OR: [{ subjectId: params.subjectId }, { subjectId: null }],
          },
          _count: { id: true },
        }),
        tx.attendanceRecord.groupBy({
          by: ['enrollmentId'],
          where: {
            enrollmentId: { in: params.enrollmentIds },
            academicPeriodId: params.academicPeriodId,
            OR: [{ subjectId: params.subjectId }, { subjectId: null }],
          },
          _count: { id: true },
        }),
      ]);

    const existingGradeMap = new Map(existingGrades.map((g) => [g.enrollmentId, g]));
    const piarMap = new Map(piarAdjustments.map((a) => [a.enrollmentId, a]));
    const absMap = new Map(absenceGroups.map((a) => [a.enrollmentId, a._count.id]));
    const sesMap = new Map(sessionGroups.map((a) => [a.enrollmentId, a._count.id]));

    const scoresByEnr = new Map<string, typeof scores>();
    for (const s of scores) {
      const arr = scoresByEnr.get(s.enrollmentId) ?? [];
      arr.push(s);
      scoresByEnr.set(s.enrollmentId, arr);
    }

    const perfMath = performances.map((p) => ({
      id: p.id,
      weightPct: p.weightPct !== null && p.weightPct !== undefined ? toNum(p.weightPct) : null,
      isPiarAdapted: p.isPiarAdapted,
    }));

    for (const enr of enrollments) {
      const enrScores = scoresByEnr.get(enr.id) ?? [];
      const prevGrade = existingGradeMap.get(enr.id) ?? null;
      const piarAdj = piarMap.get(enr.id) ?? null;

      const numericMap = new Map<string, number>();
      const qualMap = new Map<string, string>();
      let hasAnyPiarCell = false;

      for (const s of enrScores) {
        if (s.numericScore !== null && s.numericScore !== undefined) {
          numericMap.set(s.learningPerformanceId, toNum(s.numericScore));
        }
        if (s.qualitativeCode) {
          qualMap.set(s.learningPerformanceId, s.qualitativeCode);
        }
        if (s.isPiarAdjusted) hasAnyPiarCell = true;
      }

      const isPiarEvaluated = Boolean(
        enr.student.hasPiar &&
          capabilities.allowPiarAdjustments &&
          (hasAnyPiarCell ||
            piarAdj?.hasReasonableAdjustment ||
            enrScores.some((s) =>
              performances.some((p) => p.id === s.learningPerformanceId && p.isPiarAdapted),
            )),
      );

      const calc = this.performanceOnlyStrategy.calculatePeriodGrade({
        scale: scaleMath,
        performanceLevels: activeScale.performanceLevels,
        learningPerformances: perfMath,
        levelConfig,
        scoresByAssessmentId: numericMap,
        qualitativeCodesByAssessmentId: qualMap,
        recoveryScore:
          prevGrade?.recoveryScore !== null && prevGrade?.recoveryScore !== undefined
            ? toNum(prevGrade.recoveryScore)
            : null,
        piarCustomPassingScore:
          piarAdj?.hasReasonableAdjustment &&
          piarAdj.customPassingScore !== null &&
          piarAdj.customPassingScore !== undefined
            ? toNum(piarAdj.customPassingScore)
            : null,
        isPiarEvaluated,
        absencesCount: prevGrade?.absencesCount ?? absMap.get(enr.id) ?? 0,
        totalAttendanceSessions: sesMap.get(enr.id) ?? 0,
      });

      if (transferProtectedKeys.has(`${enr.id}::${params.subjectId}`)) {
        continue;
      }

      if (calc.computedScore === null || calc.finalScore === null) {
        if (prevGrade) {
          await tx.periodSubjectGrade.delete({ where: { id: prevGrade.id } });
        }
      } else {
        await tx.periodSubjectGrade.upsert({
          where: {
            enrollmentId_subjectId_academicPeriodId: {
              enrollmentId: enr.id,
              subjectId: params.subjectId,
              academicPeriodId: params.academicPeriodId,
            },
          },
          update: {
            teacherAssignmentId: params.teacherAssignmentId ?? prevGrade?.teacherAssignmentId ?? null,
            numericScore: calc.computedScore,
            finalPeriodScore: calc.finalScore,
            isRecovered: calc.isRecovered,
            performanceLevelId: calc.performanceLevel?.id ?? null,
            isQualitative: Boolean(calc.isQualitative),
            qualitativeCode: calc.qualitativeCode ?? null,
            qualitativeLabel: calc.qualitativeLabel ?? null,
            isPiarEvaluated: Boolean(calc.isPiarEvaluated),
            absencesCount: prevGrade?.absencesCount ?? absMap.get(enr.id) ?? 0,
            absenceAlert: calc.absenceAlert,
            isLocked: params.periodIsClosed || Boolean(prevGrade?.isLocked),
            ...(params.closedOverride
              ? {
                  closedModifyReason: params.closedOverride.reason,
                  closedModifiedById: params.closedOverride.modifiedById,
                }
              : {}),
          },
          create: {
            enrollmentId: enr.id,
            subjectId: params.subjectId,
            academicPeriodId: params.academicPeriodId,
            teacherAssignmentId: params.teacherAssignmentId,
            numericScore: calc.computedScore,
            finalPeriodScore: calc.finalScore,
            isRecovered: calc.isRecovered,
            performanceLevelId: calc.performanceLevel?.id ?? null,
            isQualitative: Boolean(calc.isQualitative),
            qualitativeCode: calc.qualitativeCode ?? null,
            qualitativeLabel: calc.qualitativeLabel ?? null,
            isPiarEvaluated: Boolean(calc.isPiarEvaluated),
            absencesCount: absMap.get(enr.id) ?? 0,
            absenceAlert: calc.absenceAlert,
            isLocked: params.periodIsClosed,
            closedModifyReason: params.closedOverride?.reason ?? null,
            closedModifiedById: params.closedOverride?.modifiedById ?? null,
          },
        });
      }

      // Recalcular definitiva anual (eva_calificaciones_finales)
      await this.recalculateSingleAnnualGrade(
        tx,
        enr.id,
        params.subjectId,
        params.academicYearId,
        scaleMath,
        activeScale.performanceLevels,
      );
    }
  }

  private async recalculateSingleAnnualGrade(
    tx: PrismaLike,
    enrollmentId: string,
    subjectId: string,
    academicYearId: string,
    scaleMath: ScaleMathConfig,
    performanceLevels: PerformanceLevelMath[],
  ) {
    const [periodGrades, existingFinal] = await Promise.all([
      tx.periodSubjectGrade.findMany({
        where: {
          enrollmentId,
          subjectId,
          academicPeriod: { academicYearId },
        },
        include: { academicPeriod: { select: { weightPct: true } } },
      }),
      tx.finalSubjectGrade.findUnique({
        where: {
          enrollmentId_subjectId_academicYearId: {
            enrollmentId,
            subjectId,
            academicYearId,
          },
        },
      }),
    ]);

    if (periodGrades.length === 0) {
      if (existingFinal) {
        await tx.finalSubjectGrade.delete({ where: { id: existingFinal.id } });
      }
      return;
    }

    const annual = this.performanceOnlyStrategy.calculateAnnualGrade({
      scale: scaleMath,
      performanceLevels,
      periodEntries: periodGrades.map((pg) => ({
        periodWeightPct: toNum(pg.academicPeriod.weightPct),
        finalPeriodScore: toNum(pg.finalPeriodScore),
        absencesCount: pg.absencesCount,
      })),
      finalExamScore:
        existingFinal?.finalExamScore !== null && existingFinal?.finalExamScore !== undefined
          ? toNum(existingFinal.finalExamScore)
          : null,
      yearEndRecovery:
        existingFinal?.yearEndRecovery !== null && existingFinal?.yearEndRecovery !== undefined
          ? toNum(existingFinal.yearEndRecovery)
          : null,
    });

    await tx.finalSubjectGrade.upsert({
      where: {
        enrollmentId_subjectId_academicYearId: {
          enrollmentId,
          subjectId,
          academicYearId,
        },
      },
      update: {
        accumulatedScore: annual.periodsWeightedScore,
        finalScore: annual.finalScore,
        performanceLevelId: annual.performanceLevel?.id ?? null,
        totalAbsences: annual.totalAbsences,
        isPassed: annual.isPassed,
        promotionStatus: annual.promotionStatus,
      },
      create: {
        enrollmentId,
        subjectId,
        academicYearId,
        accumulatedScore: annual.periodsWeightedScore,
        finalExamScore: annual.finalExamScore,
        yearEndRecovery: annual.yearEndRecovery,
        finalScore: annual.finalScore,
        performanceLevelId: annual.performanceLevel?.id ?? null,
        totalAbsences: annual.totalAbsences,
        isPassed: annual.isPassed,
        promotionStatus: annual.promotionStatus,
      },
    });
  }
}
