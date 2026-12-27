import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client-tenant';
import { ErrorCode } from '@cincod/shared-types';
import type {
  QuestionBankItemCreateInput,
  QuestionBankItemUpdateInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { toNum } from '../grading-5d/grading-5d.math';

export interface QuestionBankAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class QuestionBankService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
  ) {}

  private assertOnlineAssessmentsEnabled() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    if (tenant.allowOnlineAssessments === false) {
      throw new DomainException(
        ErrorCode.ONLINE_ASSESSMENTS_DISABLED,
        'El módulo de Evaluaciones en Línea y Banco de Preguntas está deshabilitado para este colegio.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private serializeQuestion(q: {
    id: string;
    subjectId: string;
    gradeLevelId: string | null;
    learningPerformanceId: string | null;
    authorUserId: string;
    scope: string;
    questionType: string;
    difficulty: string;
    promptText: string;
    imageFileId: string | null;
    configJson: unknown;
    explanationText: string | null;
    defaultPoints: unknown;
    tagsJson: unknown;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    subject?: { id: string; code: string; name: string } | null;
    gradeLevel?: { id: string; code: string; name: string } | null;
    learningPerformance?: { id: string; code: string; title: string } | null;
    author?: { id: string; firstName: string; lastName: string } | null;
    _count?: { assessmentQuestions: number };
  }) {
    return {
      id: q.id,
      subjectId: q.subjectId,
      gradeLevelId: q.gradeLevelId,
      learningPerformanceId: q.learningPerformanceId,
      authorUserId: q.authorUserId,
      scope: q.scope,
      questionType: q.questionType,
      difficulty: q.difficulty,
      promptText: q.promptText,
      imageFileId: q.imageFileId,
      configJson: q.configJson,
      explanationText: q.explanationText,
      defaultPoints: toNum(q.defaultPoints),
      tags: Array.isArray(q.tagsJson) ? (q.tagsJson as string[]) : [],
      isActive: q.isActive,
      createdAt: q.createdAt.toISOString(),
      updatedAt: q.updatedAt.toISOString(),
      subject: q.subject ?? null,
      gradeLevel: q.gradeLevel ?? null,
      learningPerformance: q.learningPerformance ?? null,
      authorName: q.author ? `${q.author.firstName} ${q.author.lastName}`.trim() : null,
      usageCount: q._count?.assessmentQuestions ?? 0,
    };
  }

  async listQuestions(
    filters: {
      subjectId?: string;
      gradeLevelId?: string;
      learningPerformanceId?: string;
      questionType?: string;
      difficulty?: string;
      scope?: string;
      search?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const isManager = this.abacService.hasGlobalGradesReadRole(actor);

    let allowedSubjectIds: string[] | null = null;
    if (!isManager) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (teacherProfile) {
        const loads = await prisma.teacherAssignment.findMany({
          where: { teacherId: teacherProfile.id, isActive: true },
          select: { subjectId: true },
          distinct: ['subjectId'],
        });
        allowedSubjectIds = loads.map((l) => l.subjectId);
      } else {
        allowedSubjectIds = [];
      }
    }

    const rows = await prisma.questionBankItem.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
        ...(filters.learningPerformanceId
          ? { learningPerformanceId: filters.learningPerformanceId }
          : {}),
        ...(filters.questionType && filters.questionType !== 'ALL'
          ? { questionType: filters.questionType as Prisma.EnumQuestionTypeFilter }
          : {}),
        ...(filters.difficulty && filters.difficulty !== 'ALL'
          ? { difficulty: filters.difficulty as Prisma.EnumQuestionDifficultyFilter }
          : {}),
        ...(filters.scope === 'PERSONAL'
          ? { authorUserId: actor.sub, scope: 'PERSONAL' }
          : filters.scope === 'INSTITUTIONAL'
            ? { scope: 'INSTITUTIONAL' }
            : !isManager
              ? { OR: [{ authorUserId: actor.sub }, { scope: 'INSTITUTIONAL' }] }
              : {}),
        ...(allowedSubjectIds !== null && !filters.subjectId
          ? {
              OR: [
                { authorUserId: actor.sub },
                {
                  scope: 'INSTITUTIONAL',
                  subjectId: { in: allowedSubjectIds.length > 0 ? allowedSubjectIds : ['__none__'] },
                },
              ],
            }
          : {}),
        ...(filters.search?.trim()
          ? { promptText: { contains: filters.search.trim() } }
          : {}),
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        learningPerformance: { select: { id: true, code: true, title: true } },
        author: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { assessmentQuestions: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: 300,
    });

    return rows.map((r) => this.serializeQuestion(r));
  }

  async createQuestion(
    dto: QuestionBankItemCreateInput,
    actor: TenantAccessJwtPayload,
    meta: QuestionBankAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.abacService.assertTeacherSubjectAccess(actor, dto.subjectId, undefined, 'write');

    const created = await prisma.questionBankItem.create({
      data: {
        subjectId: dto.subjectId,
        gradeLevelId: dto.gradeLevelId ?? null,
        learningPerformanceId: dto.learningPerformanceId ?? null,
        authorUserId: actor.sub,
        scope: dto.scope ?? 'PERSONAL',
        questionType: dto.questionType,
        difficulty: dto.difficulty ?? 'BASIC',
        promptText: dto.promptText.trim(),
        imageFileId: dto.imageFileId ?? null,
        configJson: dto.configJson as unknown as Prisma.InputJsonValue,
        explanationText: dto.explanationText?.trim() || null,
        defaultPoints: dto.defaultPoints ?? 1,
        tagsJson: (dto.tags ?? []) as unknown as Prisma.InputJsonValue,
        isActive: dto.isActive ?? true,
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        learningPerformance: { select: { id: true, code: true, title: true } },
        author: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { assessmentQuestions: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'QUESTION_BANK_ITEM_CREATED',
      entityType: 'QuestionBankItem',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { subjectId: created.subjectId, questionType: created.questionType, scope: created.scope },
    });

    return this.serializeQuestion(created);
  }

  async updateQuestion(
    id: string,
    dto: QuestionBankItemUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: QuestionBankAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.questionBankItem.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Pregunta no encontrada en el banco.', HttpStatus.NOT_FOUND);
    }

    const isManager = this.abacService.isAcademicManager(actor);
    if (!isManager && existing.authorUserId !== actor.sub) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Solo el autor o Coordinación Académica pueden modificar esta pregunta del banco.',
        HttpStatus.FORBIDDEN,
      );
    }

    const updated = await prisma.questionBankItem.update({
      where: { id },
      data: {
        ...(dto.gradeLevelId !== undefined ? { gradeLevelId: dto.gradeLevelId } : {}),
        ...(dto.learningPerformanceId !== undefined
          ? { learningPerformanceId: dto.learningPerformanceId }
          : {}),
        ...(dto.scope !== undefined ? { scope: dto.scope } : {}),
        ...(dto.questionType !== undefined ? { questionType: dto.questionType } : {}),
        ...(dto.difficulty !== undefined ? { difficulty: dto.difficulty } : {}),
        ...(dto.promptText !== undefined ? { promptText: dto.promptText.trim() } : {}),
        ...(dto.imageFileId !== undefined ? { imageFileId: dto.imageFileId } : {}),
        ...(dto.configJson !== undefined
          ? { configJson: dto.configJson as unknown as Prisma.InputJsonValue }
          : {}),
        ...(dto.explanationText !== undefined
          ? { explanationText: dto.explanationText?.trim() || null }
          : {}),
        ...(dto.defaultPoints !== undefined ? { defaultPoints: dto.defaultPoints } : {}),
        ...(dto.tags !== undefined ? { tagsJson: dto.tags as unknown as Prisma.InputJsonValue } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        learningPerformance: { select: { id: true, code: true, title: true } },
        author: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { assessmentQuestions: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'QUESTION_BANK_ITEM_UPDATED',
      entityType: 'QuestionBankItem',
      entityId: updated.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { questionType: updated.questionType, scope: updated.scope },
    });

    return this.serializeQuestion(updated);
  }

  async duplicateQuestion(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: QuestionBankAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const source = await prisma.questionBankItem.findFirst({ where: { id, deletedAt: null } });
    if (!source) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Pregunta no encontrada.', HttpStatus.NOT_FOUND);
    }

    const created = await prisma.questionBankItem.create({
      data: {
        subjectId: source.subjectId,
        gradeLevelId: source.gradeLevelId,
        learningPerformanceId: source.learningPerformanceId,
        authorUserId: actor.sub,
        scope: 'PERSONAL',
        questionType: source.questionType,
        difficulty: source.difficulty,
        promptText: `${source.promptText} (Copia)`,
        imageFileId: source.imageFileId,
        configJson: source.configJson as Prisma.InputJsonValue,
        explanationText: source.explanationText,
        defaultPoints: source.defaultPoints,
        tagsJson: (source.tagsJson ?? []) as Prisma.InputJsonValue,
        isActive: true,
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        learningPerformance: { select: { id: true, code: true, title: true } },
        author: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { assessmentQuestions: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'QUESTION_BANK_ITEM_DUPLICATED',
      entityType: 'QuestionBankItem',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { sourceId: source.id },
    });

    return this.serializeQuestion(created);
  }

  async deleteQuestion(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: QuestionBankAuditMeta,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.questionBankItem.findFirst({ where: { id, deletedAt: null } });
    if (!existing) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Pregunta no encontrada.', HttpStatus.NOT_FOUND);
    }
    const isManager = this.abacService.isAcademicManager(actor);
    if (!isManager && existing.authorUserId !== actor.sub) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Solo el autor o Coordinación Académica pueden eliminar esta pregunta.',
        HttpStatus.FORBIDDEN,
      );
    }

    await prisma.questionBankItem.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'QUESTION_BANK_ITEM_DELETED',
      entityType: 'QuestionBankItem',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return { deleted: true, id };
  }

  async uploadQuestionImage(
    file: { buffer: Buffer; originalname: string; mimetype: string },
    actor: TenantAccessJwtPayload,
  ) {
    this.assertOnlineAssessmentsEnabled();
    const stored = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname,
      declaredMime: file.mimetype,
      category: 'assessments',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
      allowedMimes: ['image/png', 'image/jpeg', 'image/webp'],
      maxBytes: 5 * 1024 * 1024,
    });

    return {
      fileId: stored.id,
      originalFilename: stored.originalFilename,
      detectedMime: stored.detectedMime,
      sizeBytes: stored.sizeBytes,
    };
  }
}
