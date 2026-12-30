import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client-tenant';
import {
  ErrorCode,
  type AssessmentScoreConversionModeCode,
  type QuestionTypeCode,
} from '@cincod/shared-types';
import type {
  StudentActivitySubmissionUpsertInput,
  StudentAttemptAnswerSaveInput,
  StudentAttemptSubmitInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { isEnrollmentActiveInPeriod } from '../enrollments/enrollment-period-scope.helper';
import { resolvePerformanceLevel, toNum, type PerformanceLevelMath } from '../grading-5d/grading-5d.math';
import {
  computeEffectiveTimeLimitMinutes,
  convertPointsToSieeScale,
  gradeSingleQuestion,
  sanitizeQuestionForStudent,
  shuffleQuestionIds,
} from './assessment-grading.engine';
import { OnlineAssessmentsService } from './online-assessments.service';

@Injectable()
export class StudentPortalService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
    private readonly notificationsService: NotificationsService,
    private readonly assessmentsService: OnlineAssessmentsService,
  ) {}

  async getActivitiesBoard(
    filters: { academicPeriodId?: string; subjectId?: string; studentId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(
      actor,
      filters.studentId,
    );
    const { enrollment, student, activeYear } = studentCtx;

    const [periods, assignments, activeScale] = await Promise.all([
      prisma.academicPeriod.findMany({
        where: { academicYearId: activeYear.id },
        orderBy: { periodNumber: 'asc' },
        select: {
          id: true,
          periodNumber: true,
          code: true,
          name: true,
          status: true,
          startsAt: true,
          endsAt: true,
        },
      }),
      prisma.teacherAssignment.findMany({
        where: { academicGroupId: enrollment.academicGroupId, isActive: true },
        include: {
          subject: { include: { area: { select: { id: true, name: true } } } },
          teacher: {
            include: { user: { select: { firstName: true, lastName: true } } },
          },
        },
        orderBy: { subject: { name: 'asc' } },
      }),
      prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const selectedPeriod =
      (filters.academicPeriodId
        ? periods.find((p) => p.id === filters.academicPeriodId)
        : null) ??
      periods.find((p) => p.status === 'OPEN') ??
      periods[0] ??
      null;

    const assignmentIds = assignments
      .filter((a) => !filters.subjectId || a.subjectId === filters.subjectId)
      .map((a) => a.id);

    const now = new Date();
    const isActiveInSelectedPeriod = selectedPeriod
      ? await isEnrollmentActiveInPeriod(prisma, enrollment.id, selectedPeriod.id)
      : true;

    const activities =
      selectedPeriod && isActiveInSelectedPeriod && assignmentIds.length > 0
        ? await prisma.gradeActivity.findMany({
            where: {
              teacherAssignmentId: { in: assignmentIds },
              academicPeriodId: selectedPeriod.id,
              deletedAt: null,
              isVisibleToStudents: true,
            },
            include: {
              evaluationComponent: {
                select: { id: true, code: true, name: true, weightPct: true, isPeriodExam: true, colorHex: true },
              },
              teacherAssignment: {
                include: {
                  subject: { select: { id: true, code: true, name: true } },
                  teacher: { include: { user: { select: { firstName: true, lastName: true } } } },
                },
              },
              attachmentFile: {
                select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true },
              },
              performanceLinks: {
                include: {
                  learningPerformance: {
                    select: { id: true, code: true, title: true, description: true, dimension: true },
                  },
                },
              },
              scores: {
                where: { enrollmentId: enrollment.id },
                take: 1,
              },
              submissions: {
                where: { enrollmentId: enrollment.id },
                include: {
                  attachmentFile: {
                    select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true },
                  },
                },
                take: 1,
              },
              onlineAssessment: {
                include: {
                  _count: { select: { questions: true } },
                  attempts: {
                    where: { enrollmentId: enrollment.id },
                    orderBy: { attemptNumber: 'asc' },
                  },
                },
              },
            },
            orderBy: [
              { dueDate: 'asc' },
              { orderIndex: 'asc' },
              { createdAt: 'desc' },
            ],
          })
        : [];

    const perfLevels: PerformanceLevelMath[] = (activeScale?.performanceLevels ?? []).map((l) => ({
      id: l.id,
      nationalLevel: l.nationalLevel,
      code: l.code,
      label: l.label,
      minScore: toNum(l.minScore),
      maxScore: toNum(l.maxScore),
      isPassing: l.isPassing,
      badgeColorHex: l.badgeColorHex,
      sortOrder: l.sortOrder,
    }));

    const items = activities
      .filter((a) => {
        // Si es evaluación en línea aún en borrador (DRAFT), no mostrarla al estudiante todavía
        if (a.deliveryMode === 'EVALUACION_EN_LINEA' && a.onlineAssessment?.status === 'DRAFT') {
          return false;
        }
        return true;
      })
      .map((a) => {
        const myScore = a.scores[0] ?? null;
        const mySubmission = a.submissions[0] ?? null;
        const assessment = a.onlineAssessment ?? null;
        const scoreNum = myScore ? toNum(myScore.score) : null;
        const matchedLevel = scoreNum !== null ? resolvePerformanceLevel(scoreNum, perfLevels) : null;

        let assessmentSummary = null;
        if (assessment && tenant.allowOnlineAssessments !== false) {
          const attempts = assessment.attempts;
          const activeAttempt = attempts.find((att) => att.status === 'IN_PROGRESS') ?? null;
          const completedCount = attempts.filter((att) => att.status !== 'IN_PROGRESS').length;
          const opensAt = assessment.opensAt;
          const closesAt = assessment.closesAt;
          const isBeforeOpen = Boolean(opensAt && now < opensAt);
          const isAfterClose = Boolean(closesAt && now > closesAt);
          const isClosedPeriod = selectedPeriod?.status === 'CLOSED';
          const effectiveMinutes = computeEffectiveTimeLimitMinutes(
            assessment.timeLimitMinutes,
            student.hasPiar,
            assessment.piarExtraTimePct,
          );
          const canStartNewAttempt =
            studentCtx.canSubmitWork &&
            assessment.status === 'PUBLISHED' &&
            !isClosedPeriod &&
            !isBeforeOpen &&
            !isAfterClose &&
            (Boolean(activeAttempt) || completedCount < assessment.maxAttempts);

          assessmentSummary = {
            id: assessment.id,
            status: assessment.status,
            instructions: assessment.instructions,
            opensAt: opensAt ? opensAt.toISOString() : null,
            closesAt: closesAt ? closesAt.toISOString() : null,
            baseTimeLimitMinutes: assessment.timeLimitMinutes,
            effectiveTimeLimitMinutes: effectiveMinutes,
            hasPiarExtraTime: Boolean(
              student.hasPiar && assessment.timeLimitMinutes && assessment.piarExtraTimePct > 0,
            ),
            maxAttempts: assessment.maxAttempts,
            attemptGradingRule: assessment.attemptGradingRule,
            feedbackMode: assessment.feedbackMode,
            questionsCount: assessment._count.questions,
            totalPoints: toNum(assessment.totalPoints),
            completedAttemptsCount: completedCount,
            activeAttemptId: activeAttempt?.id ?? null,
            canStartOrResume: canStartNewAttempt,
            blockedReason: !studentCtx.canSubmitWork
              ? studentCtx.isGuardianView
                ? 'Modo lectura (Acudiente)'
                : 'Modo Vista Previa (solo lectura)'
              : assessment.status !== 'PUBLISHED'
                ? 'Evaluación cerrada'
                : isClosedPeriod
                  ? 'Periodo académico cerrado'
                  : isBeforeOpen
                    ? 'Aún no está abierta'
                    : isAfterClose
                      ? 'Plazo vencido'
                      : completedCount >= assessment.maxAttempts && !activeAttempt
                        ? 'Intentos completados'
                        : null,
            attempts: attempts.map((att) => ({
              id: att.id,
              attemptNumber: att.attemptNumber,
              status: att.status,
              earnedPoints: att.earnedPoints !== null ? toNum(att.earnedPoints) : null,
              maxPoints: att.maxPoints !== null ? toNum(att.maxPoints) : null,
              percentageScore: att.percentageScore !== null ? toNum(att.percentageScore) : null,
              scaledScore: att.scaledScore !== null ? toNum(att.scaledScore) : null,
              hasPendingManualReview: att.hasPendingManualReview,
              submittedAt: att.submittedAt ? att.submittedAt.toISOString() : null,
            })),
          };
        }

        const isPastDue = Boolean(a.dueDate && now > a.dueDate);
        let studentStatus:
          | 'GRADED'
          | 'IN_PROGRESS'
          | 'PENDING_REVIEW'
          | 'SUBMITTED'
          | 'OVERDUE'
          | 'AVAILABLE' = 'AVAILABLE';
        if (assessmentSummary?.activeAttemptId) {
          studentStatus = 'IN_PROGRESS';
        } else if (
          assessmentSummary?.attempts.some((att) => att.hasPendingManualReview)
        ) {
          studentStatus = 'PENDING_REVIEW';
        } else if (scoreNum !== null) {
          studentStatus = 'GRADED';
        } else if (mySubmission && mySubmission.status !== 'DRAFT' && mySubmission.status !== 'RETURNED') {
          studentStatus = 'SUBMITTED';
        } else if (isPastDue && !a.allowLateSubmission) {
          studentStatus = 'OVERDUE';
        }

        return {
          id: a.id,
          title: a.title,
          description: a.description,
          evaluationCriteria: a.evaluationCriteria,
          piarAdaptationNote: student.hasPiar ? a.piarAdaptationNote : null,
          externalResourceUrl: a.externalResourceUrl,
          attachmentFile: a.attachmentFile,
          activityCategory: a.activityCategory,
          deliveryMode: a.deliveryMode,
          isPeriodExam: a.isPeriodExam,
          availableFrom: a.availableFrom ? a.availableFrom.toISOString() : null,
          dueDate: a.dueDate ? a.dueDate.toISOString() : null,
          allowLateSubmission: a.allowLateSubmission,
          studentStatus,
          subject: a.teacherAssignment.subject,
          teacherName: `${a.teacherAssignment.teacher.user.firstName} ${a.teacherAssignment.teacher.user.lastName}`.trim(),
          component: a.evaluationComponent
            ? {
                id: a.evaluationComponent.id,
                code: a.evaluationComponent.code,
                name: a.evaluationComponent.name,
                weightPct: toNum(a.evaluationComponent.weightPct),
                isPeriodExam: a.evaluationComponent.isPeriodExam,
                colorHex: a.evaluationComponent.colorHex,
              }
            : null,
          linkedPerformances: a.performanceLinks.map((pl) => pl.learningPerformance),
          grade:
            scoreNum !== null
              ? {
                  score: scoreNum,
                  observations: myScore?.observations ?? null,
                  performanceLevel: matchedLevel
                    ? {
                        code: matchedLevel.code,
                        label: matchedLevel.label,
                        badgeColorHex: matchedLevel.badgeColorHex,
                        isPassing: matchedLevel.isPassing,
                      }
                    : null,
                }
              : null,
          submission: mySubmission
            ? {
                id: mySubmission.id,
                status: mySubmission.status,
                textResponse: mySubmission.textResponse,
                attachmentFile: mySubmission.attachmentFile,
                submittedAt: mySubmission.submittedAt ? mySubmission.submittedAt.toISOString() : null,
                teacherFeedback: mySubmission.teacherFeedback,
                gradedAt: mySubmission.gradedAt ? mySubmission.gradedAt.toISOString() : null,
              }
            : null,
          onlineAssessment: assessmentSummary,
        };
      });

    return {
      isGuardianView: studentCtx.isGuardianView,
      canSubmitWork: studentCtx.canSubmitWork,
      allowOnlineAssessments: tenant.allowOnlineAssessments !== false,
      linkedStudents: studentCtx.linkedStudents,
      student: {
        id: student.id,
        studentCode: student.studentCode,
        fullName: `${student.firstName} ${student.lastName}`.trim(),
        hasPiar: student.hasPiar,
        groupLabel: `${enrollment.academicGroup.gradeLevel.name} · ${enrollment.academicGroup.code}`,
        campusName: enrollment.academicGroup.campus.name,
        shiftName: enrollment.academicGroup.shift.name,
      },
      academicYear: { id: activeYear.id, yearCode: activeYear.yearCode, name: activeYear.name },
      selectedPeriodId: selectedPeriod?.id ?? null,
      periods,
      subjects: assignments.map((a) => ({
        id: a.subject.id,
        code: a.subject.code,
        name: a.subject.name,
        areaName: a.subject.area.name,
        teacherName: `${a.teacher.user.firstName} ${a.teacher.user.lastName}`.trim(),
      })),
      scale: activeScale
        ? {
            minScore: toNum(activeScale.minScore),
            maxScore: toNum(activeScale.maxScore),
            passingScore: toNum(activeScale.passingScore),
            decimalPlaces: activeScale.decimalPlaces,
          }
        : { minScore: 1, maxScore: 5, passingScore: 3, decimalPlaces: 2 },
      activities: items,
    };
  }

  // ===========================================================================
  // ENTREGAS DIGITALES DEL ESTUDIANTE
  // ===========================================================================

  async uploadSubmissionFile(
    activityId: string,
    file: { buffer: Buffer; originalname: string; mimetype: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(actor);
    if (!studentCtx.canSubmitWork) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'Solo el estudiante en sesión real puede subir entregas digitales.',
        HttpStatus.FORBIDDEN,
      );
    }

    const activity = await prisma.gradeActivity.findFirst({
      where: {
        id: activityId,
        deletedAt: null,
        isVisibleToStudents: true,
        teacherAssignment: { academicGroupId: studentCtx.enrollment.academicGroupId },
      },
      select: { id: true },
    });
    if (!activity) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'No tienes acceso a esta actividad académica (ABAC-10).',
        HttpStatus.FORBIDDEN,
      );
    }

    const stored = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname,
      declaredMime: file.mimetype,
      category: 'activities',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
      maxBytes: 12 * 1024 * 1024,
    });

    return {
      fileId: stored.id,
      originalFilename: stored.originalFilename,
      detectedMime: stored.detectedMime,
      sizeBytes: stored.sizeBytes,
    };
  }

  async submitActivityWork(
    activityId: string,
    dto: StudentActivitySubmissionUpsertInput,
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(actor);
    if (!studentCtx.canSubmitWork) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'Las entregas digitales solo pueden enviarse desde la cuenta real del estudiante.',
        HttpStatus.FORBIDDEN,
      );
    }

    const activity = await prisma.gradeActivity.findFirst({
      where: {
        id: activityId,
        deletedAt: null,
        isVisibleToStudents: true,
        teacherAssignment: { academicGroupId: studentCtx.enrollment.academicGroupId },
      },
      include: {
        academicPeriod: true,
        teacherAssignment: { include: { teacher: true, subject: true } },
      },
    });

    if (!activity) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'Esta actividad no pertenece a tu grupo matriculado (ABAC-10).',
        HttpStatus.FORBIDDEN,
      );
    }
    if (activity.deliveryMode !== 'ENTREGA_DIGITAL') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Esta actividad no está configurada para entrega digital en plataforma.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (activity.academicPeriod.status === 'CLOSED') {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'El periodo académico ya se encuentra cerrado.',
        HttpStatus.LOCKED,
      );
    }

    const now = new Date();
    const isLate = Boolean(activity.dueDate && now > activity.dueDate);
    if (isLate && !activity.allowLateSubmission) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha límite de entrega ya venció y no admite entregas tardías.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const hasContent = Boolean(dto.textResponse?.trim() || dto.attachmentFileId);
    if (dto.submit && !hasContent) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Escribe tu respuesta o adjunta un archivo antes de enviar la entrega.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const nextStatus = !dto.submit ? 'DRAFT' : isLate ? 'LATE' : 'SUBMITTED';

    const saved = await prisma.studentActivitySubmission.upsert({
      where: {
        activityId_enrollmentId: {
          activityId: activity.id,
          enrollmentId: studentCtx.enrollment.id,
        },
      },
      update: {
        textResponse: dto.textResponse?.trim() || null,
        ...(dto.attachmentFileId !== undefined ? { attachmentFileId: dto.attachmentFileId } : {}),
        status: nextStatus,
        ...(dto.submit ? { submittedAt: now } : {}),
      },
      create: {
        activityId: activity.id,
        enrollmentId: studentCtx.enrollment.id,
        textResponse: dto.textResponse?.trim() || null,
        attachmentFileId: dto.attachmentFileId ?? null,
        status: nextStatus,
        submittedAt: dto.submit ? now : null,
      },
      include: {
        attachmentFile: {
          select: { id: true, originalFilename: true, detectedMime: true, sizeBytes: true },
        },
      },
    });

    if (dto.submit) {
      await this.notificationsService
        .notifyUsers({
          userIds: [activity.teacherAssignment.teacher.userId],
          category: 'ACADEMIC_ACTIVITY',
          severity: 'INFO',
          title: `Nueva entrega digital: ${activity.title}`,
          message: `${studentCtx.student.firstName} ${studentCtx.student.lastName} envió su trabajo en ${activity.teacherAssignment.subject.name}.`,
          targetUrl: '/docente?tab=grades',
          entityType: 'StudentActivitySubmission',
          entityId: saved.id,
        })
        .catch(() => {});
    }

    return saved;
  }

  // ===========================================================================
  // SALA DE EVALUACIONES EN LÍNEA (ESTUDIANTE) + AUTOCALIFICACIÓN EN SERVIDOR
  // ===========================================================================

  private buildStudentAttemptPayload(
    attempt: {
      id: string;
      attemptNumber: number;
      status: string;
      startedAt: Date;
      expiresAt: Date | null;
      submittedAt: Date | null;
      questionOrderJson: unknown;
      earnedPoints: unknown;
      maxPoints: unknown;
      percentageScore: unknown;
      scaledScore: unknown;
      hasPendingManualReview: boolean;
      teacherFeedback: string | null;
      answers: Array<{
        id: string;
        assessmentQuestionId: string;
        answerPayloadJson: unknown;
        isCorrect: boolean | null;
        earnedPoints: unknown;
        maxPoints: unknown;
        autoGraded: boolean;
        manualFeedback: string | null;
      }>;
    },
    assessment: {
      id: string;
      instructions: string | null;
      closesAt: Date | null;
      shuffleOptions: boolean;
      feedbackMode: string;
      maxAttempts: number;
      activity: { title: string; description: string | null };
      questions: Array<{
        id: string;
        orderIndex: number;
        points: unknown;
        questionType: string;
        promptText: string;
        imageFileId: string | null;
        configJson: unknown;
        explanationText: string | null;
      }>;
    },
    scale: { minScore: number; maxScore: number; passingScore: number; decimalPlaces: number },
  ) {
    const orderIds = Array.isArray(attempt.questionOrderJson)
      ? (attempt.questionOrderJson as string[])
      : assessment.questions.map((q) => q.id);

    const qById = new Map(assessment.questions.map((q) => [q.id, q]));
    const orderedQuestions = orderIds
      .map((id) => qById.get(id))
      .filter((q): q is NonNullable<typeof q> => Boolean(q));

    const ansByQ = new Map(attempt.answers.map((a) => [a.assessmentQuestionId, a]));
    const now = new Date();
    const isCompleted = attempt.status !== 'IN_PROGRESS';
    const canShowDetailedFeedback =
      isCompleted &&
      (assessment.feedbackMode === 'IMMEDIATE' ||
        (assessment.feedbackMode === 'AFTER_CLOSE' &&
          Boolean(assessment.closesAt && now > assessment.closesAt)));

    const questionsPayload = orderedQuestions.map((q, idx) => {
      const sanitized = sanitizeQuestionForStudent(
        {
          id: q.id,
          orderIndex: idx + 1,
          points: toNum(q.points),
          questionType: q.questionType as QuestionTypeCode,
          promptText: q.promptText,
          imageFileId: q.imageFileId,
          configJson: q.configJson,
        },
        assessment.shuffleOptions,
        attempt.id,
      );
      const savedAns = ansByQ.get(q.id) ?? null;

      if (!canShowDetailedFeedback) {
        return {
          ...sanitized,
          savedAnswer: savedAns?.answerPayloadJson ?? null,
          feedback: null,
        };
      }

      const gradedRef = gradeSingleQuestion(
        q.questionType as QuestionTypeCode,
        q.configJson,
        savedAns?.answerPayloadJson ?? {},
        toNum(q.points),
      );

      return {
        ...sanitized,
        savedAnswer: savedAns?.answerPayloadJson ?? null,
        feedback: {
          isCorrect: savedAns?.isCorrect ?? false,
          earnedPoints: savedAns?.earnedPoints !== null && savedAns?.earnedPoints !== undefined ? toNum(savedAns.earnedPoints) : null,
          maxPoints: toNum(q.points),
          autoGraded: savedAns?.autoGraded ?? gradedRef.autoGraded,
          explanationText: q.explanationText,
          manualFeedback: savedAns?.manualFeedback ?? null,
          correctReference: gradedRef.correctReference ?? null,
        },
      };
    });

    const remainingSeconds =
      attempt.status === 'IN_PROGRESS' && attempt.expiresAt
        ? Math.max(0, Math.floor((attempt.expiresAt.getTime() - now.getTime()) / 1000))
        : null;

    return {
      attempt: {
        id: attempt.id,
        attemptNumber: attempt.attemptNumber,
        maxAttempts: assessment.maxAttempts,
        status: attempt.status,
        startedAt: attempt.startedAt.toISOString(),
        expiresAt: attempt.expiresAt ? attempt.expiresAt.toISOString() : null,
        remainingSeconds,
        submittedAt: attempt.submittedAt ? attempt.submittedAt.toISOString() : null,
        earnedPoints: attempt.earnedPoints !== null ? toNum(attempt.earnedPoints) : null,
        maxPoints: attempt.maxPoints !== null ? toNum(attempt.maxPoints) : null,
        percentageScore: attempt.percentageScore !== null ? toNum(attempt.percentageScore) : null,
        scaledScore: attempt.scaledScore !== null ? toNum(attempt.scaledScore) : null,
        isPassing:
          attempt.scaledScore !== null
            ? toNum(attempt.scaledScore) >= scale.passingScore - 1e-6
            : null,
        hasPendingManualReview: attempt.hasPendingManualReview,
        teacherFeedback: attempt.teacherFeedback,
        canShowDetailedFeedback,
        feedbackMode: assessment.feedbackMode,
      },
      assessment: {
        id: assessment.id,
        title: assessment.activity.title,
        description: assessment.activity.description,
        instructions: assessment.instructions,
      },
      scale,
      questions: questionsPayload,
    };
  }

  async startOrResumeAttempt(assessmentId: string, actor: TenantAccessJwtPayload) {
    this.assessmentsService.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(actor);
    if (!studentCtx.canSubmitWork) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'Solo un estudiante en sesión real puede presentar evaluaciones en línea.',
        HttpStatus.FORBIDDEN,
      );
    }

    const assessment = await prisma.onlineAssessment.findUnique({
      where: { id: assessmentId },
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
        questions: { orderBy: { orderIndex: 'asc' } },
      },
    });

    if (
      !assessment ||
      assessment.activity.deletedAt ||
      assessment.activity.teacherAssignment.academicGroupId !== studentCtx.enrollment.academicGroupId
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'Esta evaluación no pertenece a tu grupo matriculado (ABAC-10).',
        HttpStatus.FORBIDDEN,
      );
    }

    if (assessment.status !== 'PUBLISHED' || !assessment.activity.isVisibleToStudents) {
      throw new DomainException(
        ErrorCode.ASSESSMENT_NOT_AVAILABLE,
        'Esta evaluación no se encuentra publicada en este momento.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (assessment.activity.academicPeriod.status === 'CLOSED') {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'El periodo académico ya se encuentra cerrado.',
        HttpStatus.LOCKED,
      );
    }
    if (assessment.questions.length === 0) {
      throw new DomainException(
        ErrorCode.ASSESSMENT_NOT_AVAILABLE,
        'La evaluación aún no contiene preguntas configuradas.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const now = new Date();
    if (assessment.opensAt && now < assessment.opensAt) {
      throw new DomainException(
        ErrorCode.ASSESSMENT_NOT_AVAILABLE,
        'Esta evaluación aún no está abierta.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (assessment.closesAt && now > assessment.closesAt) {
      throw new DomainException(
        ErrorCode.ASSESSMENT_NOT_AVAILABLE,
        'El plazo para presentar esta evaluación ha finalizado.',
        HttpStatus.FORBIDDEN,
      );
    }

    const existingAttempts = await prisma.onlineAssessmentAttempt.findMany({
      where: {
        assessmentId: assessment.id,
        enrollmentId: studentCtx.enrollment.id,
      },
      include: { answers: true },
      orderBy: { attemptNumber: 'asc' },
    });

    const scale = await this.assessmentsService.getActiveScaleConversion(prisma);

    // Si hay un intento IN_PROGRESS aún vigente, reanudarlo (resistente a cortes de internet)
    const inProgress = existingAttempts.find((a) => a.status === 'IN_PROGRESS');
    if (inProgress) {
      if (inProgress.expiresAt && now > inProgress.expiresAt) {
        // Expiró el tiempo: cerrar y autocalificar automáticamente
        return this.finalizeAttemptInternal(inProgress.id, [], actor, true);
      }
      return this.buildStudentAttemptPayload(inProgress, assessment, scale);
    }

    if (existingAttempts.length >= assessment.maxAttempts) {
      throw new DomainException(
        ErrorCode.ASSESSMENT_ATTEMPTS_EXCEEDED,
        `Ya agotaste el máximo de ${assessment.maxAttempts} intento(s) permitido(s) para esta evaluación.`,
        HttpStatus.CONFLICT,
      );
    }

    const attemptNumber = existingAttempts.length + 1;
    const effectiveMinutes = computeEffectiveTimeLimitMinutes(
      assessment.timeLimitMinutes,
      studentCtx.student.hasPiar,
      assessment.piarExtraTimePct,
    );
    let expiresAt: Date | null = effectiveMinutes
      ? new Date(now.getTime() + effectiveMinutes * 60 * 1000)
      : null;
    if (assessment.closesAt && (!expiresAt || assessment.closesAt < expiresAt)) {
      expiresAt = assessment.closesAt;
    }

    const rawQIds = assessment.questions.map((q) => q.id);
    const seed = `${assessment.id}:${studentCtx.enrollment.id}:${attemptNumber}`;
    const orderedIds = assessment.shuffleQuestions ? shuffleQuestionIds(rawQIds, seed) : rawQIds;

    const created = await prisma.onlineAssessmentAttempt.create({
      data: {
        assessmentId: assessment.id,
        enrollmentId: studentCtx.enrollment.id,
        attemptNumber,
        status: 'IN_PROGRESS',
        startedAt: now,
        expiresAt,
        questionOrderJson: orderedIds as unknown as Prisma.InputJsonValue,
        maxPoints: assessment.totalPoints,
      },
      include: { answers: true },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ASSESSMENT_ATTEMPT_STARTED',
      entityType: 'OnlineAssessmentAttempt',
      entityId: created.id,
      after: {
        assessmentId: assessment.id,
        attemptNumber,
        effectiveMinutes,
        hasPiar: studentCtx.student.hasPiar,
      },
    });

    return this.buildStudentAttemptPayload(created, assessment, scale);
  }

  async getAttempt(attemptId: string, actor: TenantAccessJwtPayload) {
    this.assessmentsService.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(actor);
    const attempt = await prisma.onlineAssessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        assessment: {
          include: {
            activity: { select: { title: true, description: true } },
            questions: { orderBy: { orderIndex: 'asc' } },
          },
        },
      },
    });
    if (!attempt || attempt.enrollmentId !== studentCtx.enrollment.id) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'No tienes permiso para acceder a este intento de evaluación (ABAC-10).',
        HttpStatus.FORBIDDEN,
      );
    }

    const scale = await this.assessmentsService.getActiveScaleConversion(prisma);
    return this.buildStudentAttemptPayload(attempt, attempt.assessment, scale);
  }

  async saveAnswerAutosave(
    attemptId: string,
    dto: StudentAttemptAnswerSaveInput,
    actor: TenantAccessJwtPayload,
  ) {
    this.assessmentsService.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(actor);
    if (!studentCtx.canSubmitWork) {
      throw new DomainException(ErrorCode.FORBIDDEN_STUDENT_SCOPE, 'Modo solo lectura.', HttpStatus.FORBIDDEN);
    }

    const attempt = await prisma.onlineAssessmentAttempt.findUnique({
      where: { id: attemptId },
      include: { assessment: { include: { questions: true } } },
    });
    if (!attempt || attempt.enrollmentId !== studentCtx.enrollment.id) {
      throw new DomainException(ErrorCode.FORBIDDEN_STUDENT_SCOPE, 'Intento no autorizado.', HttpStatus.FORBIDDEN);
    }
    if (attempt.status !== 'IN_PROGRESS') {
      throw new DomainException(
        ErrorCode.ASSESSMENT_NOT_AVAILABLE,
        'Este intento ya fue finalizado.',
        HttpStatus.CONFLICT,
      );
    }
    // Tolerancia de 15 segundos por latencia de red antes de expirar
    if (attempt.expiresAt && Date.now() > attempt.expiresAt.getTime() + 15000) {
      throw new DomainException(
        ErrorCode.ASSESSMENT_TIME_EXPIRED,
        'El tiempo límite de la evaluación ha expirado.',
        HttpStatus.LOCKED,
      );
    }

    const question = attempt.assessment.questions.find((q) => q.id === dto.assessmentQuestionId);
    if (!question) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Pregunta no pertenece a esta evaluación.', HttpStatus.NOT_FOUND);
    }

    const saved = await prisma.onlineAssessmentAnswer.upsert({
      where: {
        attemptId_assessmentQuestionId: {
          attemptId: attempt.id,
          assessmentQuestionId: question.id,
        },
      },
      update: {
        answerPayloadJson: dto.answerPayload as Prisma.InputJsonValue,
        answeredAt: new Date(),
      },
      create: {
        attemptId: attempt.id,
        assessmentQuestionId: question.id,
        answerPayloadJson: dto.answerPayload as Prisma.InputJsonValue,
        maxPoints: question.points,
        answeredAt: new Date(),
      },
    });

    return {
      saved: true,
      answerId: saved.id,
      assessmentQuestionId: saved.assessmentQuestionId,
      answeredAt: saved.answeredAt.toISOString(),
    };
  }

  async submitAttempt(
    attemptId: string,
    dto: StudentAttemptSubmitInput,
    actor: TenantAccessJwtPayload,
  ) {
    return this.finalizeAttemptInternal(attemptId, dto.answers ?? [], actor, false);
  }

  private async finalizeAttemptInternal(
    attemptId: string,
    finalAnswers: StudentAttemptAnswerSaveInput[],
    actor: TenantAccessJwtPayload,
    autoExpired: boolean,
  ) {
    this.assessmentsService.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const studentCtx = await this.abacService.resolveActiveStudentEnrollment(actor);
    if (!studentCtx.canSubmitWork) {
      throw new DomainException(ErrorCode.FORBIDDEN_STUDENT_SCOPE, 'Modo solo lectura.', HttpStatus.FORBIDDEN);
    }

    const attempt = await prisma.onlineAssessmentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        answers: true,
        assessment: {
          include: {
            activity: {
              include: {
                academicPeriod: true,
                teacherAssignment: {
                  include: {
                    teacher: true,
                    subject: true,
                    academicGroup: { include: { gradeLevel: true } },
                  },
                },
              },
            },
            questions: { orderBy: { orderIndex: 'asc' } },
          },
        },
      },
    });

    if (!attempt || attempt.enrollmentId !== studentCtx.enrollment.id) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_STUDENT_SCOPE,
        'No tienes permiso sobre este intento (ABAC-10).',
        HttpStatus.FORBIDDEN,
      );
    }

    const scale = await this.assessmentsService.getActiveScaleConversion(prisma);
    if (attempt.status !== 'IN_PROGRESS') {
      return this.buildStudentAttemptPayload(attempt, attempt.assessment, scale);
    }

    const now = new Date();
    const savedMap = new Map<string, Record<string, unknown>>();
    for (const existingAns of attempt.answers) {
      savedMap.set(
        existingAns.assessmentQuestionId,
        (existingAns.answerPayloadJson ?? {}) as Record<string, unknown>,
      );
    }
    for (const incoming of finalAnswers) {
      savedMap.set(incoming.assessmentQuestionId, incoming.answerPayload);
    }

    const { finalized, syncedScore } = await prisma.$transaction(async (tx) => {
      let earnedPoints = 0;
      let maxPoints = 0;
      let hasPendingManualReview = false;

      for (const q of attempt.assessment.questions) {
        const qMax = toNum(q.points);
        maxPoints += qMax;
        const payload = savedMap.get(q.id) ?? {};
        const graded = gradeSingleQuestion(
          q.questionType as QuestionTypeCode,
          q.configJson,
          payload,
          qMax,
        );

        if (!graded.autoGraded) {
          hasPendingManualReview = true;
        } else {
          earnedPoints += graded.earnedPoints ?? 0;
        }

        await tx.onlineAssessmentAnswer.upsert({
          where: {
            attemptId_assessmentQuestionId: {
              attemptId: attempt.id,
              assessmentQuestionId: q.id,
            },
          },
          update: {
            answerPayloadJson: payload as Prisma.InputJsonValue,
            isCorrect: graded.isCorrect,
            earnedPoints: graded.earnedPoints,
            maxPoints: qMax,
            autoGraded: graded.autoGraded,
            answeredAt: now,
          },
          create: {
            attemptId: attempt.id,
            assessmentQuestionId: q.id,
            answerPayloadJson: payload as Prisma.InputJsonValue,
            isCorrect: graded.isCorrect,
            earnedPoints: graded.earnedPoints,
            maxPoints: qMax,
            autoGraded: graded.autoGraded,
            answeredAt: now,
          },
        });
      }

      const conv = convertPointsToSieeScale(
        earnedPoints,
        maxPoints,
        scale,
        attempt.assessment.scoreConversionMode as AssessmentScoreConversionModeCode,
      );

      const nextStatus = hasPendingManualReview ? 'PENDING_MANUAL_REVIEW' : 'AUTO_GRADED';

      const updatedAttempt = await tx.onlineAssessmentAttempt.update({
        where: { id: attempt.id },
        data: {
          status: nextStatus,
          submittedAt: now,
          earnedPoints: Number(earnedPoints.toFixed(2)),
          maxPoints: Number(maxPoints.toFixed(2)),
          percentageScore: conv.percentage,
          scaledScore: conv.scaledScore,
          hasPendingManualReview,
          gradedAt: hasPendingManualReview ? null : now,
        },
        include: { answers: true },
      });

      let synced: number | null = null;
      if (!hasPendingManualReview && attempt.assessment.autoSyncToGradebook) {
        synced = await this.assessmentsService.syncStudentScoreToGradebookTx(
          tx,
          attempt.assessment,
          attempt.enrollmentId,
          null,
        );
      }

      return { finalized: updatedAttempt, syncedScore: synced };
    });

    if (finalized.hasPendingManualReview) {
      await this.notificationsService
        .notifyUsers({
          userIds: [attempt.assessment.activity.teacherAssignment.teacher.userId],
          category: 'ONLINE_ASSESSMENT',
          severity: 'INFO',
          title: `Evaluación pendiente de revisión manual: ${attempt.assessment.activity.title}`,
          message: `${studentCtx.student.firstName} ${studentCtx.student.lastName} finalizó la evaluación y tiene preguntas abiertas pendientes por calificar.`,
          targetUrl: '/docente?tab=grades',
          entityType: 'OnlineAssessmentAttempt',
          entityId: finalized.id,
        })
        .catch(() => {});
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: autoExpired ? 'ASSESSMENT_ATTEMPT_AUTO_SUBMITTED' : 'ASSESSMENT_ATTEMPT_SUBMITTED',
      entityType: 'OnlineAssessmentAttempt',
      entityId: finalized.id,
      after: {
        status: finalized.status,
        scaledScore: toNum(finalized.scaledScore),
        syncedGradebookScore: syncedScore,
      },
    });

    const payload = this.buildStudentAttemptPayload(finalized, attempt.assessment, scale);
    return { ...payload, syncedGradebookScore: syncedScore };
  }
}
