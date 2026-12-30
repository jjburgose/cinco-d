import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import {
  ErrorCode,
  type AssessmentAttemptGradingRuleCode,
  type AssessmentScoreConversionModeCode,
  type QuestionTypeCode,
} from '@cincod/shared-types';
import type {
  ManualGradeAttemptInput,
  OnlineAssessmentAttachBankInput,
  OnlineAssessmentEqualizePointsInput,
  OnlineAssessmentQuestionUpsertInput,
  OnlineAssessmentUpsertInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { getExcludedEnrollmentIdsForPeriod } from '../enrollments/enrollment-period-scope.helper';
import { toNum, type RoundingModeValue } from '../grading-5d/grading-5d.math';
import { Integral5dService } from '../grading-5d/integral-5d.service';
import {
  aggregateAttemptScores,
  convertPointsToSieeScale,
  gradeSingleQuestion,
  sanitizeQuestionForStudent,
  type ScaleConversionConfig,
} from './assessment-grading.engine';

type PrismaLike = TenantPrismaClient | Prisma.TransactionClient;

export interface AssessmentAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class OnlineAssessmentsService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly integral5dService: Integral5dService,
  ) {}

  assertOnlineAssessmentsEnabled() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    if (tenant.allowOnlineAssessments === false) {
      throw new DomainException(
        ErrorCode.ONLINE_ASSESSMENTS_DISABLED,
        'El módulo de Evaluaciones en Línea está deshabilitado para este colegio.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async getActiveScaleConversion(prisma: PrismaLike): Promise<ScaleConversionConfig & { passingScore: number }> {
    const scale =
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      })) ?? (await prisma.gradingScaleConfig.findFirst({ orderBy: { createdAt: 'asc' } }));

    if (!scale) {
      return {
        minScore: 1,
        maxScore: 5,
        passingScore: 3,
        decimalPlaces: 2,
        roundingMode: 'HALF_UP',
      };
    }

    return {
      minScore: toNum(scale.minScore),
      maxScore: toNum(scale.maxScore),
      passingScore: toNum(scale.passingScore),
      decimalPlaces: scale.decimalPlaces,
      roundingMode: scale.roundingMode as RoundingModeValue,
    };
  }

  private async recalcAssessmentTotalPoints(tx: PrismaLike, assessmentId: string) {
    const qs = await tx.onlineAssessmentQuestion.findMany({
      where: { assessmentId },
      select: { points: true },
    });
    const total = Number(qs.reduce((acc, q) => acc + toNum(q.points), 0).toFixed(2));
    await tx.onlineAssessment.update({
      where: { id: assessmentId },
      data: { totalPoints: total },
    });
    return total;
  }

  private serializeAssessment(
    a: {
      id: string;
      activityId: string;
      status: string;
      instructions: string | null;
      opensAt: Date | null;
      closesAt: Date | null;
      timeLimitMinutes: number | null;
      piarExtraTimePct: number;
      maxAttempts: number;
      attemptGradingRule: string;
      scoreConversionMode: string;
      shuffleQuestions: boolean;
      shuffleOptions: boolean;
      feedbackMode: string;
      autoSyncToGradebook: boolean;
      totalPoints: unknown;
      publishedAt: Date | null;
      questions?: Array<{
        id: string;
        sourceQuestionId: string | null;
        orderIndex: number;
        points: unknown;
        questionType: string;
        promptText: string;
        imageFileId: string | null;
        configJson: unknown;
        explanationText: string | null;
      }>;
      _count?: { attempts: number; questions: number };
    },
    scale: ScaleConversionConfig & { passingScore: number },
  ) {
    const mode = a.scoreConversionMode as AssessmentScoreConversionModeCode;
    const conversionPreview = [0, 0.3, 0.5, 0.6, 0.8, 1].map((ratio) => {
      const conv = convertPointsToSieeScale(ratio * 100, 100, scale, mode);
      return {
        pct: Math.round(ratio * 100),
        scaledScore: conv.scaledScore,
        isPassing: conv.scaledScore >= scale.passingScore - 1e-6,
      };
    });

    return {
      id: a.id,
      activityId: a.activityId,
      status: a.status,
      instructions: a.instructions,
      opensAt: a.opensAt ? a.opensAt.toISOString() : null,
      closesAt: a.closesAt ? a.closesAt.toISOString() : null,
      timeLimitMinutes: a.timeLimitMinutes,
      piarExtraTimePct: a.piarExtraTimePct,
      maxAttempts: a.maxAttempts,
      attemptGradingRule: a.attemptGradingRule,
      scoreConversionMode: a.scoreConversionMode,
      shuffleQuestions: a.shuffleQuestions,
      shuffleOptions: a.shuffleOptions,
      feedbackMode: a.feedbackMode,
      autoSyncToGradebook: a.autoSyncToGradebook,
      totalPoints: toNum(a.totalPoints),
      publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
      questions: (a.questions ?? [])
        .sort((x, y) => x.orderIndex - y.orderIndex)
        .map((q) => ({
          id: q.id,
          sourceQuestionId: q.sourceQuestionId,
          orderIndex: q.orderIndex,
          points: toNum(q.points),
          questionType: q.questionType,
          promptText: q.promptText,
          imageFileId: q.imageFileId,
          configJson: q.configJson,
          explanationText: q.explanationText,
        })),
      counts: a._count ?? { attempts: 0, questions: a.questions?.length ?? 0 },
      scale,
      conversionPreview,
    };
  }

  async getByActivity(activityId: string, actor: TenantAccessJwtPayload) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activity = await prisma.gradeActivity.findFirst({
      where: { id: activityId, deletedAt: null },
      include: {
        teacherAssignment: {
          include: {
            academicGroup: { include: { gradeLevel: true } },
            subject: true,
          },
        },
        academicPeriod: true,
        evaluationComponent: true,
        onlineAssessment: {
          include: {
            questions: { orderBy: { orderIndex: 'asc' } },
            _count: { select: { attempts: true, questions: true } },
          },
        },
      },
    });
    if (!activity) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Actividad no encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertTeacherAssignmentAccess(actor, activity.teacherAssignmentId, 'read');
    const scale = await this.getActiveScaleConversion(prisma);

    return {
      activity: {
        id: activity.id,
        title: activity.title,
        description: activity.description,
        activityCategory: activity.activityCategory,
        deliveryMode: activity.deliveryMode,
        dueDate: activity.dueDate ? activity.dueDate.toISOString() : null,
        teacherAssignmentId: activity.teacherAssignmentId,
        academicPeriodId: activity.academicPeriodId,
        subjectId: activity.teacherAssignment.subjectId,
        subjectName: activity.teacherAssignment.subject.name,
        gradeLevelId: activity.teacherAssignment.academicGroup.gradeLevelId,
        gradeLevelName: activity.teacherAssignment.academicGroup.gradeLevel.name,
        groupCode: activity.teacherAssignment.academicGroup.code,
        periodName: activity.academicPeriod.name,
        componentName: activity.evaluationComponent?.name ?? null,
      },
      scale,
      assessment: activity.onlineAssessment
        ? this.serializeAssessment(activity.onlineAssessment, scale)
        : null,
    };
  }

  async upsertAssessment(
    dto: OnlineAssessmentUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: AssessmentAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activity = await prisma.gradeActivity.findFirst({
      where: { id: dto.activityId, deletedAt: null },
      include: { academicPeriod: true },
    });
    if (!activity) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Actividad no encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertTeacherAssignmentAccess(actor, activity.teacherAssignmentId, 'write');

    const saved = await prisma.$transaction(async (tx) => {
      await tx.gradeActivity.update({
        where: { id: activity.id },
        data: { deliveryMode: 'EVALUACION_EN_LINEA' },
      });

      const existing = await tx.onlineAssessment.findUnique({ where: { activityId: activity.id } });
      if (existing) {
        return tx.onlineAssessment.update({
          where: { id: existing.id },
          data: {
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.instructions !== undefined ? { instructions: dto.instructions?.trim() || null } : {}),
            ...(dto.opensAt !== undefined ? { opensAt: dto.opensAt ? new Date(dto.opensAt) : null } : {}),
            ...(dto.closesAt !== undefined ? { closesAt: dto.closesAt ? new Date(dto.closesAt) : null } : {}),
            ...(dto.timeLimitMinutes !== undefined ? { timeLimitMinutes: dto.timeLimitMinutes } : {}),
            ...(dto.piarExtraTimePct !== undefined ? { piarExtraTimePct: dto.piarExtraTimePct } : {}),
            ...(dto.maxAttempts !== undefined ? { maxAttempts: dto.maxAttempts } : {}),
            ...(dto.attemptGradingRule !== undefined ? { attemptGradingRule: dto.attemptGradingRule } : {}),
            ...(dto.scoreConversionMode !== undefined ? { scoreConversionMode: dto.scoreConversionMode } : {}),
            ...(dto.shuffleQuestions !== undefined ? { shuffleQuestions: dto.shuffleQuestions } : {}),
            ...(dto.shuffleOptions !== undefined ? { shuffleOptions: dto.shuffleOptions } : {}),
            ...(dto.feedbackMode !== undefined ? { feedbackMode: dto.feedbackMode } : {}),
            ...(dto.autoSyncToGradebook !== undefined ? { autoSyncToGradebook: dto.autoSyncToGradebook } : {}),
          },
          include: {
            questions: { orderBy: { orderIndex: 'asc' } },
            _count: { select: { attempts: true, questions: true } },
          },
        });
      }

      return tx.onlineAssessment.create({
        data: {
          activityId: activity.id,
          status: dto.status ?? 'DRAFT',
          instructions: dto.instructions?.trim() || null,
          opensAt: dto.opensAt ? new Date(dto.opensAt) : null,
          closesAt: dto.closesAt ? new Date(dto.closesAt) : activity.dueDate,
          timeLimitMinutes: dto.timeLimitMinutes ?? 30,
          piarExtraTimePct: dto.piarExtraTimePct ?? 25,
          maxAttempts: dto.maxAttempts ?? 1,
          attemptGradingRule: dto.attemptGradingRule ?? 'HIGHEST',
          scoreConversionMode: dto.scoreConversionMode ?? 'PROPORTIONAL_FLOOR',
          shuffleQuestions: dto.shuffleQuestions ?? true,
          shuffleOptions: dto.shuffleOptions ?? true,
          feedbackMode: dto.feedbackMode ?? 'IMMEDIATE',
          autoSyncToGradebook: dto.autoSyncToGradebook ?? true,
        },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: { select: { attempts: true, questions: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ONLINE_ASSESSMENT_SAVED',
      entityType: 'OnlineAssessment',
      entityId: saved.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { activityId: activity.id, status: saved.status, maxAttempts: saved.maxAttempts },
    });

    const scale = await this.getActiveScaleConversion(prisma);
    return this.serializeAssessment(saved, scale);
  }

  private async loadAssessmentAndAssertAccess(
    prisma: PrismaLike,
    assessmentId: string,
    actor: TenantAccessJwtPayload,
    mode: 'read' | 'write',
  ) {
    const assessment = await prisma.onlineAssessment.findUnique({
      where: { id: assessmentId },
      include: {
        activity: {
          include: {
            academicPeriod: true,
            teacherAssignment: {
              include: {
                academicGroup: { include: { gradeLevel: true } },
                subject: true,
              },
            },
          },
        },
        questions: { orderBy: { orderIndex: 'asc' } },
        _count: { select: { attempts: true, questions: true } },
      },
    });
    if (!assessment || assessment.activity.deletedAt) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Evaluación en línea no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.abacService.assertTeacherAssignmentAccess(
      actor,
      assessment.activity.teacherAssignmentId,
      mode,
    );
    return assessment;
  }

  async addOrUpdateQuestion(
    assessmentId: string,
    dto: OnlineAssessmentQuestionUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: AssessmentAuditMeta,
    questionId?: string,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'write');

    const saved = await prisma.$transaction(async (tx) => {
      let sourceQuestionId = dto.sourceQuestionId ?? null;

      // Si el docente pidió guardar también en su Banco de Preguntas y es nueva
      if (!questionId && dto.saveToBank && !sourceQuestionId) {
        const bankItem = await tx.questionBankItem.create({
          data: {
            subjectId: assessment.activity.teacherAssignment.subjectId,
            gradeLevelId: assessment.activity.teacherAssignment.academicGroup.gradeLevelId,
            learningPerformanceId: dto.learningPerformanceId ?? null,
            authorUserId: actor.sub,
            scope: dto.bankScope ?? 'PERSONAL',
            questionType: dto.questionType,
            difficulty: dto.difficulty ?? 'BASIC',
            promptText: dto.promptText.trim(),
            imageFileId: dto.imageFileId ?? null,
            configJson: dto.configJson as unknown as Prisma.InputJsonValue,
            explanationText: dto.explanationText?.trim() || null,
            defaultPoints: dto.points ?? 1,
            tagsJson: [],
            isActive: true,
          },
        });
        sourceQuestionId = bankItem.id;
      }

      if (questionId) {
        await tx.onlineAssessmentQuestion.update({
          where: { id: questionId },
          data: {
            questionType: dto.questionType,
            promptText: dto.promptText.trim(),
            imageFileId: dto.imageFileId ?? null,
            configJson: dto.configJson as unknown as Prisma.InputJsonValue,
            explanationText: dto.explanationText?.trim() || null,
            points: dto.points ?? 1,
            ...(dto.orderIndex !== undefined ? { orderIndex: dto.orderIndex } : {}),
          },
        });
      } else {
        const nextOrder =
          dto.orderIndex ??
          (assessment.questions.length > 0
            ? Math.max(...assessment.questions.map((q) => q.orderIndex)) + 1
            : 1);
        await tx.onlineAssessmentQuestion.create({
          data: {
            assessmentId: assessment.id,
            sourceQuestionId,
            orderIndex: nextOrder,
            points: dto.points ?? 1,
            questionType: dto.questionType,
            promptText: dto.promptText.trim(),
            imageFileId: dto.imageFileId ?? null,
            configJson: dto.configJson as unknown as Prisma.InputJsonValue,
            explanationText: dto.explanationText?.trim() || null,
          },
        });
      }

      await this.recalcAssessmentTotalPoints(tx, assessment.id);
      return tx.onlineAssessment.findUniqueOrThrow({
        where: { id: assessment.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: { select: { attempts: true, questions: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: questionId ? 'ASSESSMENT_QUESTION_UPDATED' : 'ASSESSMENT_QUESTION_ADDED',
      entityType: 'OnlineAssessment',
      entityId: assessment.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    const scale = await this.getActiveScaleConversion(prisma);
    return this.serializeAssessment(saved, scale);
  }

  async deleteQuestion(
    assessmentId: string,
    questionId: string,
    actor: TenantAccessJwtPayload,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'write');

    const saved = await prisma.$transaction(async (tx) => {
      await tx.onlineAssessmentQuestion.deleteMany({
        where: { id: questionId, assessmentId: assessment.id },
      });
      await this.recalcAssessmentTotalPoints(tx, assessment.id);
      return tx.onlineAssessment.findUniqueOrThrow({
        where: { id: assessment.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: { select: { attempts: true, questions: true } },
        },
      });
    });

    const scale = await this.getActiveScaleConversion(prisma);
    return this.serializeAssessment(saved, scale);
  }

  async attachFromBank(
    assessmentId: string,
    dto: OnlineAssessmentAttachBankInput,
    actor: TenantAccessJwtPayload,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'write');

    const existingSourceIds = new Set(
      assessment.questions.map((q) => q.sourceQuestionId).filter((v): v is string => Boolean(v)),
    );

    let bankItems: Array<{
      id: string;
      defaultPoints: unknown;
      questionType: Prisma.EnumQuestionTypeFilter extends never ? never : typeof assessment.questions[number]['questionType'];
      promptText: string;
      imageFileId: string | null;
      configJson: unknown;
      explanationText: string | null;
    }> = [];
    if (dto.questionIds && dto.questionIds.length > 0) {
      bankItems = await prisma.questionBankItem.findMany({
        where: {
          id: { in: dto.questionIds },
          deletedAt: null,
          isActive: true,
        },
      });
    } else if (dto.randomFilter) {
      const candidates = await prisma.questionBankItem.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          subjectId: assessment.activity.teacherAssignment.subjectId,
          ...(dto.randomFilter.difficulty ? { difficulty: dto.randomFilter.difficulty } : {}),
          ...(dto.randomFilter.learningPerformanceId
            ? { learningPerformanceId: dto.randomFilter.learningPerformanceId }
            : {}),
          ...(dto.randomFilter.questionType ? { questionType: dto.randomFilter.questionType } : {}),
          ...(dto.randomFilter.onlyAutoGradable ? { questionType: { not: 'OPEN_ESSAY' } } : {}),
          id: { notIn: existingSourceIds.size > 0 ? Array.from(existingSourceIds) : ['__none__'] },
        },
      });
      // Barajar candidatos y tomar N
      for (let i = candidates.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      bankItems = candidates.slice(0, dto.randomFilter.count);
    }

    const freshItems = bankItems.filter((b) => !existingSourceIds.has(b.id));
    if (freshItems.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No se encontraron preguntas nuevas disponibles en el banco con el filtro seleccionado.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const saved = await prisma.$transaction(async (tx) => {
      let nextOrder =
        assessment.questions.length > 0
          ? Math.max(...assessment.questions.map((q) => q.orderIndex)) + 1
          : 1;

      for (const b of freshItems) {
        await tx.onlineAssessmentQuestion.create({
          data: {
            assessmentId: assessment.id,
            sourceQuestionId: b.id,
            orderIndex: nextOrder,
            points: dto.pointsPerQuestion ?? toNum(b.defaultPoints),
            questionType: b.questionType,
            promptText: b.promptText,
            imageFileId: b.imageFileId,
            configJson: b.configJson as Prisma.InputJsonValue,
            explanationText: b.explanationText,
          },
        });
        nextOrder += 1;
      }

      await this.recalcAssessmentTotalPoints(tx, assessment.id);
      return tx.onlineAssessment.findUniqueOrThrow({
        where: { id: assessment.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: { select: { attempts: true, questions: true } },
        },
      });
    });

    const scale = await this.getActiveScaleConversion(prisma);
    return {
      addedCount: freshItems.length,
      assessment: this.serializeAssessment(saved, scale),
    };
  }

  async equalizePoints(
    assessmentId: string,
    dto: OnlineAssessmentEqualizePointsInput,
    actor: TenantAccessJwtPayload,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'write');
    if (assessment.questions.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Agrega al menos una pregunta antes de repartir puntajes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const targetTotal = dto.targetTotalPoints ?? 100;
    const count = assessment.questions.length;
    const base = Math.floor((targetTotal / count) * 100) / 100;

    const saved = await prisma.$transaction(async (tx) => {
      let assigned = 0;
      for (let i = 0; i < count; i += 1) {
        const q = assessment.questions[i];
        const pts = i === count - 1 ? Number((targetTotal - assigned).toFixed(2)) : base;
        assigned = Number((assigned + pts).toFixed(2));
        await tx.onlineAssessmentQuestion.update({
          where: { id: q.id },
          data: { points: pts },
        });
      }
      await this.recalcAssessmentTotalPoints(tx, assessment.id);
      return tx.onlineAssessment.findUniqueOrThrow({
        where: { id: assessment.id },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: { select: { attempts: true, questions: true } },
        },
      });
    });

    const scale = await this.getActiveScaleConversion(prisma);
    return this.serializeAssessment(saved, scale);
  }

  async changeStatus(
    assessmentId: string,
    nextStatus: 'PUBLISHED' | 'CLOSED' | 'DRAFT',
    actor: TenantAccessJwtPayload,
    meta: AssessmentAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'write');

    if (nextStatus === 'PUBLISHED' && assessment.questions.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes agregar al menos 1 pregunta antes de publicar la evaluación para los estudiantes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const saved = await prisma.$transaction(async (tx) => {
      if (nextStatus === 'PUBLISHED') {
        await tx.gradeActivity.update({
          where: { id: assessment.activityId },
          data: { isVisibleToStudents: true, deliveryMode: 'EVALUACION_EN_LINEA' },
        });
      }
      return tx.onlineAssessment.update({
        where: { id: assessment.id },
        data: {
          status: nextStatus,
          ...(nextStatus === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
        },
        include: {
          questions: { orderBy: { orderIndex: 'asc' } },
          _count: { select: { attempts: true, questions: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: `ONLINE_ASSESSMENT_${nextStatus}`,
      entityType: 'OnlineAssessment',
      entityId: assessment.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { status: nextStatus, questionsCount: saved.questions.length },
    });

    const scale = await this.getActiveScaleConversion(prisma);
    return this.serializeAssessment(saved, scale);
  }

  /**
   * Simulador "Probar como Estudiante" (Vista Previa Docente — 0 cambios en BD).
   */
  async simulatePreview(
    assessmentId: string,
    answers: Array<{ assessmentQuestionId: string; answerPayload: Record<string, unknown> }>,
    actor: TenantAccessJwtPayload,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'read');
    const scale = await this.getActiveScaleConversion(prisma);

    const ansMap = new Map(answers.map((a) => [a.assessmentQuestionId, a.answerPayload]));
    let earned = 0;
    let maxPoints = 0;
    let hasOpenEssay = false;

    const breakdown = assessment.questions.map((q) => {
      const qMax = toNum(q.points);
      maxPoints += qMax;
      const res = gradeSingleQuestion(
        q.questionType as QuestionTypeCode,
        q.configJson,
        ansMap.get(q.id) ?? {},
        qMax,
      );
      if (!res.autoGraded) {
        hasOpenEssay = true;
      } else {
        earned += res.earnedPoints ?? 0;
      }
      return {
        questionId: q.id,
        promptText: q.promptText,
        questionType: q.questionType,
        ...res,
        explanationText: q.explanationText,
      };
    });

    const conv = convertPointsToSieeScale(
      earned,
      maxPoints,
      scale,
      assessment.scoreConversionMode as AssessmentScoreConversionModeCode,
    );

    return {
      earnedPoints: Number(earned.toFixed(2)),
      maxPoints: Number(maxPoints.toFixed(2)),
      percentageScore: conv.percentage,
      scaledScore: conv.scaledScore,
      isPassing: conv.scaledScore >= scale.passingScore - 1e-6,
      hasOpenEssay,
      breakdown,
      sanitizedQuestionsPreview: assessment.questions.map((q) =>
        sanitizeQuestionForStudent(
          {
            id: q.id,
            orderIndex: q.orderIndex,
            points: toNum(q.points),
            questionType: q.questionType as QuestionTypeCode,
            promptText: q.promptText,
            imageFileId: q.imageFileId,
            configJson: q.configJson,
          },
          assessment.shuffleOptions,
          'preview-seed',
        ),
      ),
    };
  }

  /**
   * Sincroniza la calificación oficial de un estudiante desde sus intentos completados
   * hacia `eva_notas_actividades`, recalculando `eva_calificaciones_periodo` y `eva_calificaciones_finales`.
   */
  async syncStudentScoreToGradebookTx(
    tx: PrismaLike,
    assessment: {
      id: string;
      activityId: string;
      attemptGradingRule: string;
      autoSyncToGradebook: boolean;
      activity: {
        teacherAssignmentId: string;
        academicPeriodId: string;
        academicPeriod: { status: string };
        teacherAssignment: {
          academicGroupId: string;
          subjectId: string;
          subject: { areaId: string };
          academicGroup: {
            academicYearId: string;
            gradeLevel: { educationLevel: string };
          };
        };
      };
    },
    enrollmentId: string,
    gradedById: string | null,
    forceSync = false,
  ) {
    if (!assessment.autoSyncToGradebook && !forceSync) return null;

    const scale = await this.getActiveScaleConversion(tx);
    const completedAttempts = await tx.onlineAssessmentAttempt.findMany({
      where: {
        assessmentId: assessment.id,
        enrollmentId,
        status: { in: ['AUTO_GRADED', 'GRADED'] },
        scaledScore: { not: null },
      },
      orderBy: { attemptNumber: 'asc' },
    });

    if (completedAttempts.length === 0) return null;

    const scores = completedAttempts.map((att) => toNum(att.scaledScore));
    const finalActivityScore = aggregateAttemptScores(
      scores,
      assessment.attemptGradingRule as AssessmentAttemptGradingRuleCode,
      scale,
    );

    if (finalActivityScore === null) return null;

    await tx.activityScore.upsert({
      where: {
        activityId_enrollmentId: {
          activityId: assessment.activityId,
          enrollmentId,
        },
      },
      update: {
        score: finalActivityScore,
        observations: `Calificación automática evaluación en línea (${completedAttempts.length} intento${completedAttempts.length > 1 ? 's' : ''})`,
        gradedById,
      },
      create: {
        activityId: assessment.activityId,
        enrollmentId,
        score: finalActivityScore,
        observations: `Calificación automática evaluación en línea (${completedAttempts.length} intento${completedAttempts.length > 1 ? 's' : ''})`,
        gradedById,
      },
    });

    await tx.onlineAssessmentAttempt.updateMany({
      where: { id: { in: completedAttempts.map((a) => a.id) } },
      data: { syncedToGradebookAt: new Date() },
    });

    await this.integral5dService.recalculateForActivityStudents(tx, {
      teacherAssignmentId: assessment.activity.teacherAssignmentId,
      academicGroupId: assessment.activity.teacherAssignment.academicGroupId,
      academicYearId: assessment.activity.teacherAssignment.academicGroup.academicYearId,
      subjectId: assessment.activity.teacherAssignment.subjectId,
      academicPeriodId: assessment.activity.academicPeriodId,
      periodIsClosed: assessment.activity.academicPeriod.status === 'CLOSED',
      educationLevel: assessment.activity.teacherAssignment.academicGroup.gradeLevel.educationLevel,
      areaId: assessment.activity.teacherAssignment.subject.areaId,
      enrollmentIds: [enrollmentId],
      syncDerivedPerformances: true,
      gradedById,
    });

    return finalActivityScore;
  }

  async getAssessmentResults(assessmentId: string, actor: TenantAccessJwtPayload) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'read');
    const scale = await this.getActiveScaleConversion(prisma);

    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      assessment.activity.academicPeriodId,
    );

    const [enrollments, attempts, activityScores] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          academicGroupId: assessment.activity.teacherAssignment.academicGroupId,
          status: { in: ['MATRICULADO', 'PROMOVIDO', 'REPROBADO', 'GRADUADO'] },
          deletedAt: null,
          ...(excludedEnrollmentIds.size > 0
            ? { id: { notIn: Array.from(excludedEnrollmentIds) } }
            : {}),
        },
        include: {
          student: {
            select: {
              id: true,
              studentCode: true,
              documentNumber: true,
              firstName: true,
              lastName: true,
              hasPiar: true,
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
      prisma.onlineAssessmentAttempt.findMany({
        where: { assessmentId: assessment.id },
        include: { answers: true },
        orderBy: [{ enrollmentId: 'asc' }, { attemptNumber: 'asc' }],
      }),
      prisma.activityScore.findMany({
        where: { activityId: assessment.activityId },
      }),
    ]);

    const attemptsByEnr = new Map<string, typeof attempts>();
    for (const att of attempts) {
      const arr = attemptsByEnr.get(att.enrollmentId) ?? [];
      arr.push(att);
      attemptsByEnr.set(att.enrollmentId, arr);
    }
    const gradebookScoreByEnr = new Map(activityScores.map((s) => [s.enrollmentId, toNum(s.score)]));

    // Estadística de acierto por pregunta
    const questionStats = assessment.questions.map((q) => {
      const qAnswers = attempts
        .filter((a) => a.status !== 'IN_PROGRESS')
        .flatMap((a) => a.answers)
        .filter((ans) => ans.assessmentQuestionId === q.id);
      const total = qAnswers.length;
      const correct = qAnswers.filter((ans) => ans.isCorrect === true).length;
      const avgPoints =
        total > 0
          ? Number(
              (
                qAnswers.reduce((acc, ans) => acc + (ans.earnedPoints !== null ? toNum(ans.earnedPoints) : 0), 0) /
                total
              ).toFixed(2),
            )
          : null;
      return {
        questionId: q.id,
        orderIndex: q.orderIndex,
        promptText: q.promptText,
        questionType: q.questionType,
        maxPoints: toNum(q.points),
        responsesCount: total,
        correctCount: correct,
        accuracyPct: total > 0 ? Number(((correct / total) * 100).toFixed(1)) : null,
        averagePoints: avgPoints,
      };
    });

    const studentRows = enrollments.map((enr) => {
      const list = attemptsByEnr.get(enr.id) ?? [];
      const latest = list.length > 0 ? list[list.length - 1] : null;
      const completedScores = list
        .filter((a) => (a.status === 'AUTO_GRADED' || a.status === 'GRADED') && a.scaledScore !== null)
        .map((a) => toNum(a.scaledScore));
      const officialScore = aggregateAttemptScores(
        completedScores,
        assessment.attemptGradingRule as AssessmentAttemptGradingRuleCode,
        scale,
      );
      return {
        enrollmentId: enr.id,
        student: {
          id: enr.student.id,
          studentCode: enr.student.studentCode,
          documentNumber: enr.student.documentNumber,
          fullName: `${enr.student.lastName} ${enr.student.firstName}`.trim(),
          hasPiar: enr.student.hasPiar,
        },
        attemptsCount: list.length,
        hasPendingManualReview: list.some((a) => a.hasPendingManualReview),
        latestAttempt: latest
          ? {
              id: latest.id,
              attemptNumber: latest.attemptNumber,
              status: latest.status,
              earnedPoints: latest.earnedPoints !== null ? toNum(latest.earnedPoints) : null,
              maxPoints: latest.maxPoints !== null ? toNum(latest.maxPoints) : null,
              percentageScore: latest.percentageScore !== null ? toNum(latest.percentageScore) : null,
              scaledScore: latest.scaledScore !== null ? toNum(latest.scaledScore) : null,
              submittedAt: latest.submittedAt ? latest.submittedAt.toISOString() : null,
              syncedToGradebookAt: latest.syncedToGradebookAt
                ? latest.syncedToGradebookAt.toISOString()
                : null,
            }
          : null,
        officialAssessmentScore: officialScore,
        gradebookScore: gradebookScoreByEnr.get(enr.id) ?? null,
        attempts: list.map((a) => ({
          id: a.id,
          attemptNumber: a.attemptNumber,
          status: a.status,
          scaledScore: a.scaledScore !== null ? toNum(a.scaledScore) : null,
          hasPendingManualReview: a.hasPendingManualReview,
          submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
        })),
      };
    });

    const gradedStudents = studentRows.filter((r) => r.officialAssessmentScore !== null);
    const pendingReviewCount = attempts.filter((a) => a.hasPendingManualReview).length;

    return {
      assessment: this.serializeAssessment(assessment, scale),
      summary: {
        totalStudents: studentRows.length,
        participatedCount: studentRows.filter((r) => r.attemptsCount > 0).length,
        gradedCount: gradedStudents.length,
        pendingManualReviewCount: pendingReviewCount,
        passingCount: gradedStudents.filter(
          (r) => (r.officialAssessmentScore ?? 0) >= scale.passingScore - 1e-6,
        ).length,
        averageScore:
          gradedStudents.length > 0
            ? Number(
                (
                  gradedStudents.reduce((acc, r) => acc + (r.officialAssessmentScore ?? 0), 0) /
                  gradedStudents.length
                ).toFixed(scale.decimalPlaces),
              )
            : null,
      },
      studentRows,
      questionStats,
    };
  }

  async getAttemptForReview(attemptId: string, actor: TenantAccessJwtPayload) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const attempt = await prisma.onlineAssessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        enrollment: {
          include: {
            student: {
              select: { id: true, studentCode: true, firstName: true, lastName: true, hasPiar: true },
            },
          },
        },
        assessment: {
          include: {
            activity: { select: { id: true, title: true, teacherAssignmentId: true } },
            questions: { orderBy: { orderIndex: 'asc' } },
          },
        },
        answers: true,
      },
    });
    if (!attempt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Intento no encontrado.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertTeacherAssignmentAccess(
      actor,
      attempt.assessment.activity.teacherAssignmentId,
      'read',
    );

    const ansByQ = new Map(attempt.answers.map((a) => [a.assessmentQuestionId, a]));

    return {
      attempt: {
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        startedAt: attempt.startedAt.toISOString(),
        submittedAt: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
        earnedPoints: attempt.earnedPoints !== null ? toNum(attempt.earnedPoints) : null,
        maxPoints: attempt.maxPoints !== null ? toNum(attempt.maxPoints) : null,
        percentageScore: attempt.percentageScore !== null ? toNum(attempt.percentageScore) : null,
        scaledScore: attempt.scaledScore !== null ? toNum(attempt.scaledScore) : null,
        hasPendingManualReview: attempt.hasPendingManualReview,
        teacherFeedback: attempt.teacherFeedback,
      },
      student: {
        id: attempt.enrollment.student.id,
        studentCode: attempt.enrollment.student.studentCode,
        fullName: `${attempt.enrollment.student.lastName} ${attempt.enrollment.student.firstName}`.trim(),
        hasPiar: attempt.enrollment.student.hasPiar,
      },
      items: attempt.assessment.questions.map((q) => {
        const ans = ansByQ.get(q.id) ?? null;
        return {
          questionId: q.id,
          orderIndex: q.orderIndex,
          questionType: q.questionType,
          promptText: q.promptText,
          points: toNum(q.points),
          configJson: q.configJson,
          answer: ans
            ? {
                id: ans.id,
                answerPayload: ans.answerPayloadJson,
                isCorrect: ans.isCorrect,
                earnedPoints: ans.earnedPoints !== null ? toNum(ans.earnedPoints) : null,
                maxPoints: toNum(ans.maxPoints),
                autoGraded: ans.autoGraded,
                manualFeedback: ans.manualFeedback,
              }
            : null,
        };
      }),
    };
  }

  async manualGradeAttempt(
    attemptId: string,
    dto: ManualGradeAttemptInput,
    actor: TenantAccessJwtPayload,
    meta: AssessmentAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const attempt = await prisma.onlineAssessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        enrollment: { include: { student: { select: { userId: true } } } },
        assessment: {
          include: {
            activity: {
              include: {
                academicPeriod: true,
                teacherAssignment: {
                  include: {
                    subject: true,
                    academicGroup: { include: { gradeLevel: true } },
                  },
                },
              },
            },
            questions: true,
          },
        },
        answers: true,
      },
    });
    if (!attempt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Intento no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertTeacherAssignmentAccess(
      actor,
      attempt.assessment.activity.teacherAssignmentId,
      'write',
    );
    const scale = await this.getActiveScaleConversion(prisma);

    const result = await prisma.$transaction(async (tx) => {
      for (const g of dto.grades) {
        const existingAns = attempt.answers.find((a) => a.id === g.answerId);
        if (!existingAns) continue;
        const maxPts = toNum(existingAns.maxPoints);
        const clampedPts = Math.max(0, Math.min(maxPts, g.earnedPoints));
        await tx.onlineAssessmentAnswer.update({
          where: { id: existingAns.id },
          data: {
            earnedPoints: clampedPts,
            isCorrect: clampedPts >= maxPts - 1e-6,
            manualFeedback: g.manualFeedback?.trim() || null,
          },
        });
      }

      const refreshedAnswers = await tx.onlineAssessmentAnswer.findMany({
        where: { attemptId: attempt.id },
      });
      const maxPoints = Number(
        attempt.assessment.questions.reduce((acc, q) => acc + toNum(q.points), 0).toFixed(2),
      );
      const earnedPoints = Number(
        refreshedAnswers
          .reduce((acc, a) => acc + (a.earnedPoints !== null ? toNum(a.earnedPoints) : 0), 0)
          .toFixed(2),
      );
      const stillPending = refreshedAnswers.some((a) => a.earnedPoints === null);
      const conv = convertPointsToSieeScale(
        earnedPoints,
        maxPoints,
        scale,
        attempt.assessment.scoreConversionMode as AssessmentScoreConversionModeCode,
      );

      const updatedAttempt = await tx.onlineAssessmentAttempt.update({
        where: { id: attempt.id },
        data: {
          earnedPoints,
          maxPoints,
          percentageScore: conv.percentage,
          scaledScore: conv.scaledScore,
          hasPendingManualReview: stillPending,
          status: stillPending ? 'PENDING_MANUAL_REVIEW' : 'GRADED',
          gradedAt: stillPending ? null : new Date(),
          gradedById: actor.sub,
          ...(dto.teacherFeedback !== undefined
            ? { teacherFeedback: dto.teacherFeedback?.trim() || null }
            : {}),
        },
      });

      let syncedScore: number | null = null;
      if (!stillPending && (dto.syncToGradebook || attempt.assessment.autoSyncToGradebook)) {
        syncedScore = await this.syncStudentScoreToGradebookTx(
          tx,
          attempt.assessment,
          attempt.enrollmentId,
          actor.sub,
          dto.syncToGradebook,
        );
      }

      return { updatedAttempt, syncedScore };
    });

    if (!result.updatedAttempt.hasPendingManualReview && attempt.enrollment.student.userId) {
      await this.notificationsService
        .notifyUsers({
          userIds: [attempt.enrollment.student.userId],
          category: 'ONLINE_ASSESSMENT',
          severity: 'SUCCESS',
          title: `Evaluación calificada: ${attempt.assessment.activity.title}`,
          message: `Tu docente finalizó la revisión. Calificación obtenida: ${toNum(result.updatedAttempt.scaledScore).toFixed(scale.decimalPlaces)}.`,
          targetUrl: '/familia?section=activities',
          entityType: 'OnlineAssessmentAttempt',
          entityId: attempt.id,
        })
        .catch(() => {});
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ASSESSMENT_ATTEMPT_MANUALLY_GRADED',
      entityType: 'OnlineAssessmentAttempt',
      entityId: attempt.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        scaledScore: toNum(result.updatedAttempt.scaledScore),
        syncedScore: result.syncedScore,
      },
    });

    return {
      attemptId: result.updatedAttempt.id,
      status: result.updatedAttempt.status,
      earnedPoints: toNum(result.updatedAttempt.earnedPoints),
      maxPoints: toNum(result.updatedAttempt.maxPoints),
      percentageScore: toNum(result.updatedAttempt.percentageScore),
      scaledScore: toNum(result.updatedAttempt.scaledScore),
      syncedGradebookScore: result.syncedScore,
    };
  }

  async syncAllToGradebook(assessmentId: string, actor: TenantAccessJwtPayload) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assessment = await this.loadAssessmentAndAssertAccess(prisma, assessmentId, actor, 'write');

    const distinctEnrollments = await prisma.onlineAssessmentAttempt.findMany({
      where: {
        assessmentId: assessment.id,
        status: { in: ['AUTO_GRADED', 'GRADED'] },
        scaledScore: { not: null },
      },
      select: { enrollmentId: true },
      distinct: ['enrollmentId'],
    });

    let syncedCount = 0;
    await prisma.$transaction(async (tx) => {
      for (const row of distinctEnrollments) {
        const res = await this.syncStudentScoreToGradebookTx(
          tx,
          assessment,
          row.enrollmentId,
          actor.sub,
          true,
        );
        if (res !== null) syncedCount += 1;
      }
    });

    return { syncedCount };
  }
}
