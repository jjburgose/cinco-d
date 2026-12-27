import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import {
  COMPONENT_SCOPE_LABELS,
  ErrorCode,
  type ComponentScopeTypeCode,
} from '@cincod/shared-types';
import type {
  ComponentSchemeItemInput,
  ComponentSchemeUpsertInput,
  TeachingLoadComponentOverrideInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { toNum, type EvaluationComponentMath } from './grading-5d.math';

type PrismaLike = TenantPrismaClient | Prisma.TransactionClient;

export interface CascadeSchemeSummary {
  id: string;
  scaleConfigId: string;
  scopeType: ComponentScopeTypeCode;
  scopeKey: string;
  scopeLabel: string;
  educationLevel: string | null;
  areaId: string | null;
  subjectId: string | null;
  teacherAssignmentId: string | null;
  name: string;
  isActive: boolean;
  createdById: string | null;
  components: Array<
    EvaluationComponentMath & {
      scaleConfigId: string;
      schemeId: string | null;
      isPeriodExam: boolean;
      colorHex: string | null;
    }
  >;
  totalWeightPct: number;
  periodExamComponent: (EvaluationComponentMath & { isPeriodExam: boolean }) | null;
}

export interface EffectiveComponentsResolution {
  effectiveScheme: CascadeSchemeSummary | null;
  inheritedFromScope: ComponentScopeTypeCode;
  inheritedFromLabel: string;
  isOverriddenAtTeachingLoad: boolean;
  canTeacherCustomize: boolean;
  components: Array<
    EvaluationComponentMath & {
      scaleConfigId: string;
      schemeId: string | null;
      isPeriodExam: boolean;
      colorHex: string | null;
    }
  >;
  periodExamComponent: (EvaluationComponentMath & { isPeriodExam: boolean }) | null;
  chain: Array<{
    scopeType: ComponentScopeTypeCode;
    scopeKey: string;
    label: string;
    configured: boolean;
    schemeId: string | null;
    schemeName: string | null;
    isEffective: boolean;
  }>;
}

export const DEFAULT_COMPONENT_PALETTE = [
  '#1D4ED8',
  '#0F766E',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#0284C7',
];

export const DEFAULT_INTEGRAL_COMPONENTS_SEED = [
  {
    code: 'COGNITIVO',
    name: 'Saber (Cognitivo)',
    weightPct: 35,
    isPeriodExam: false,
    colorHex: '#1D4ED8',
    sortOrder: 1,
  },
  {
    code: 'PROCEDIMENTAL',
    name: 'Hacer (Procedimental)',
    weightPct: 35,
    isPeriodExam: false,
    colorHex: '#0F766E',
    sortOrder: 2,
  },
  {
    code: 'ACTITUDINAL',
    name: 'Ser (Actitudinal)',
    weightPct: 10,
    isPeriodExam: false,
    colorHex: '#D97706',
    sortOrder: 3,
  },
  {
    code: 'EVALUACION_PERIODO',
    name: 'Evaluación de Periodo',
    weightPct: 20,
    isPeriodExam: true,
    colorHex: '#7C3AED',
    sortOrder: 4,
  },
] as const;

export function buildComponentScopeKey(params: {
  scopeType: ComponentScopeTypeCode;
  educationLevel?: string | null;
  areaId?: string | null;
  subjectId?: string | null;
  teacherAssignmentId?: string | null;
}): string {
  switch (params.scopeType) {
    case 'LEVEL':
      return `LEVEL:${(params.educationLevel ?? '').trim().toUpperCase()}`;
    case 'AREA':
      return `AREA:${params.areaId ?? ''}`;
    case 'SUBJECT':
      return `SUBJECT:${params.subjectId ?? ''}`;
    case 'TEACHING_LOAD':
      return `TEACHING_LOAD:${params.teacherAssignmentId ?? ''}`;
    case 'GLOBAL':
    default:
      return 'GLOBAL';
  }
}

/**
 * Función pura de resolución de cascada:
 * Prioridad estricta: TEACHING_LOAD (si allowTeacherComponentOverride o creado por manager) → SUBJECT → AREA → LEVEL → GLOBAL.
 */
export function resolveCascadeSchemesPure<T extends { scopeKey: string; scopeType: ComponentScopeTypeCode; isActive: boolean }>(
  schemes: readonly T[],
  context: {
    educationLevel?: string | null;
    areaId?: string | null;
    subjectId?: string | null;
    teacherAssignmentId?: string | null;
    allowTeacherComponentOverride?: boolean;
  },
): {
  effective: T | null;
  effectiveScopeType: ComponentScopeTypeCode;
  candidateKeys: Array<{ scopeType: ComponentScopeTypeCode; scopeKey: string }>;
} {
  const byKey = new Map<string, T>();
  for (const s of schemes) {
    if (s.isActive) {
      byKey.set(s.scopeKey, s);
    }
  }

  const candidates: Array<{ scopeType: ComponentScopeTypeCode; scopeKey: string }> = [
    { scopeType: 'GLOBAL', scopeKey: 'GLOBAL' },
  ];
  if (context.educationLevel) {
    candidates.push({
      scopeType: 'LEVEL',
      scopeKey: buildComponentScopeKey({
        scopeType: 'LEVEL',
        educationLevel: context.educationLevel,
      }),
    });
  }
  if (context.areaId) {
    candidates.push({
      scopeType: 'AREA',
      scopeKey: buildComponentScopeKey({ scopeType: 'AREA', areaId: context.areaId }),
    });
  }
  if (context.subjectId) {
    candidates.push({
      scopeType: 'SUBJECT',
      scopeKey: buildComponentScopeKey({ scopeType: 'SUBJECT', subjectId: context.subjectId }),
    });
  }
  if (context.teacherAssignmentId) {
    candidates.push({
      scopeType: 'TEACHING_LOAD',
      scopeKey: buildComponentScopeKey({
        scopeType: 'TEACHING_LOAD',
        teacherAssignmentId: context.teacherAssignmentId,
      }),
    });
  }

  // Evaluar de más específico a más general
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const c = candidates[i];
    if (c.scopeType === 'TEACHING_LOAD' && context.allowTeacherComponentOverride === false) {
      continue;
    }
    const found = byKey.get(c.scopeKey);
    if (found) {
      return {
        effective: found,
        effectiveScopeType: c.scopeType,
        candidateKeys: candidates,
      };
    }
  }

  return {
    effective: null,
    effectiveScopeType: 'GLOBAL',
    candidateKeys: candidates,
  };
}

export function validateComponentListWeights(
  components: ReadonlyArray<{ code: string; name: string; weightPct: number; isPeriodExam?: boolean }>,
): { valid: boolean; totalWeightPct: number; error: string | null } {
  if (components.length === 0) {
    return {
      valid: false,
      totalWeightPct: 0,
      error: 'Debe definir al menos 1 componente evaluativo.',
    };
  }
  const codes = new Set<string>();
  let periodExamCount = 0;
  let total = 0;
  for (const c of components) {
    const code = c.code.trim().toUpperCase();
    if (codes.has(code)) {
      return {
        valid: false,
        totalWeightPct: Number(total.toFixed(2)),
        error: `El código de componente "${code}" está repetido en el esquema.`,
      };
    }
    codes.add(code);
    if (c.weightPct <= 0 || c.weightPct > 100) {
      return {
        valid: false,
        totalWeightPct: Number(total.toFixed(2)),
        error: `El componente "${c.name}" debe tener un peso entre 0.01% y 100%.`,
      };
    }
    if (c.isPeriodExam) periodExamCount += 1;
    total += c.weightPct;
  }
  if (periodExamCount > 1) {
    return {
      valid: false,
      totalWeightPct: Number(total.toFixed(2)),
      error: 'Solo puede marcar máximo un componente como Evaluación de Periodo.',
    };
  }
  const roundedTotal = Number(total.toFixed(2));
  if (Math.abs(roundedTotal - 100) > 0.01) {
    return {
      valid: false,
      totalWeightPct: roundedTotal,
      error: `La suma de los componentes debe ser exactamente 100% (actual: ${roundedTotal.toFixed(2)}%).`,
    };
  }
  return { valid: true, totalWeightPct: roundedTotal, error: null };
}

@Injectable()
export class ComponentCascadeService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
    private readonly auditService: AuditService,
  ) {}

  private serializeScheme(
    scheme: {
      id: string;
      scaleConfigId: string;
      scopeType: string;
      scopeKey: string;
      educationLevel: string | null;
      areaId: string | null;
      subjectId: string | null;
      teacherAssignmentId: string | null;
      name: string;
      isActive: boolean;
      createdById: string | null;
      area?: { id: string; code: string; name: string } | null;
      subject?: { id: string; code: string; name: string; area?: { name: string } | null } | null;
      teacherAssignment?: {
        id: string;
        subject: { name: string };
        academicGroup: { code: string; gradeLevel: { name: string } };
      } | null;
      components: Array<{
        id: string;
        scaleConfigId: string;
        schemeId: string | null;
        code: string;
        name: string;
        weightPct: unknown;
        isPeriodExam: boolean;
        colorHex: string | null;
        sortOrder: number;
      }>;
    },
  ): CascadeSchemeSummary {
    const scopeType = scheme.scopeType as ComponentScopeTypeCode;
    let scopeLabel = COMPONENT_SCOPE_LABELS[scopeType]?.shortLabel ?? scopeType;
    if (scopeType === 'GLOBAL') {
      scopeLabel = 'Global Institucional';
    } else if (scopeType === 'LEVEL' && scheme.educationLevel) {
      scopeLabel = `Nivel · ${scheme.educationLevel.replace(/_/g, ' ')}`;
    } else if (scopeType === 'AREA' && scheme.area) {
      scopeLabel = `Área · ${scheme.area.name}`;
    } else if (scopeType === 'SUBJECT' && scheme.subject) {
      scopeLabel = `Asignatura · ${scheme.subject.name}`;
    } else if (scopeType === 'TEACHING_LOAD' && scheme.teacherAssignment) {
      scopeLabel = `Docente · ${scheme.teacherAssignment.academicGroup.gradeLevel.name} ${scheme.teacherAssignment.academicGroup.code} (${scheme.teacherAssignment.subject.name})`;
    }

    const components = [...scheme.components]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
      .map((c, idx) => ({
        id: c.id,
        scaleConfigId: c.scaleConfigId,
        schemeId: c.schemeId,
        code: c.code,
        name: c.name,
        weightPct: toNum(c.weightPct),
        isPeriodExam: Boolean(c.isPeriodExam),
        colorHex: c.colorHex ?? DEFAULT_COMPONENT_PALETTE[idx % DEFAULT_COMPONENT_PALETTE.length],
        sortOrder: c.sortOrder,
      }));

    const totalWeightPct = Number(
      components.reduce((acc, c) => acc + c.weightPct, 0).toFixed(2),
    );
    const periodExamComponent = components.find((c) => c.isPeriodExam) ?? null;

    return {
      id: scheme.id,
      scaleConfigId: scheme.scaleConfigId,
      scopeType,
      scopeKey: scheme.scopeKey,
      scopeLabel,
      educationLevel: scheme.educationLevel,
      areaId: scheme.areaId,
      subjectId: scheme.subjectId,
      teacherAssignmentId: scheme.teacherAssignmentId,
      name: scheme.name,
      isActive: scheme.isActive,
      createdById: scheme.createdById,
      components,
      totalWeightPct,
      periodExamComponent,
    };
  }

  async ensureGlobalScheme(prisma: PrismaLike, scaleConfigId: string) {
    const existing = await prisma.evaluationComponentScheme.findUnique({
      where: { scaleConfigId_scopeKey: { scaleConfigId, scopeKey: 'GLOBAL' } },
      include: { components: { orderBy: { sortOrder: 'asc' } } },
    });
    if (existing) {
      if (existing.components.length === 0) {
        // Vincular componentes huérfanos o sembrar base 100%
        const orphan = await prisma.evaluationComponent.findMany({
          where: { scaleConfigId, schemeId: null },
          orderBy: { sortOrder: 'asc' },
        });
        if (orphan.length > 0) {
          await prisma.evaluationComponent.updateMany({
            where: { id: { in: orphan.map((o) => o.id) } },
            data: { schemeId: existing.id },
          });
        } else {
          for (const c of DEFAULT_INTEGRAL_COMPONENTS_SEED) {
            await prisma.evaluationComponent.create({
              data: {
                scaleConfigId,
                schemeId: existing.id,
                code: c.code,
                name: c.name,
                weightPct: c.weightPct,
                isPeriodExam: c.isPeriodExam,
                colorHex: c.colorHex,
                sortOrder: c.sortOrder,
              },
            });
          }
        }
        return prisma.evaluationComponentScheme.findUniqueOrThrow({
          where: { id: existing.id },
          include: { components: { orderBy: { sortOrder: 'asc' } } },
        });
      }
      return existing;
    }

    const created = await prisma.evaluationComponentScheme.create({
      data: {
        scaleConfigId,
        scopeType: 'GLOBAL',
        scopeKey: 'GLOBAL',
        name: 'Esquema Institucional Global 5D',
        isActive: true,
      },
    });

    const unlinked = await prisma.evaluationComponent.findMany({
      where: { scaleConfigId, schemeId: null },
      orderBy: { sortOrder: 'asc' },
    });
    if (unlinked.length > 0) {
      await prisma.evaluationComponent.updateMany({
        where: { id: { in: unlinked.map((o) => o.id) } },
        data: { schemeId: created.id },
      });
    } else {
      for (const c of DEFAULT_INTEGRAL_COMPONENTS_SEED) {
        await prisma.evaluationComponent.create({
          data: {
            scaleConfigId,
            schemeId: created.id,
            code: c.code,
            name: c.name,
            weightPct: c.weightPct,
            isPeriodExam: c.isPeriodExam,
            colorHex: c.colorHex,
            sortOrder: c.sortOrder,
          },
        });
      }
    }

    return prisma.evaluationComponentScheme.findUniqueOrThrow({
      where: { id: created.id },
      include: { components: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  private async resolveActiveScale(prisma: PrismaLike, scaleConfigId?: string) {
    const scale =
      (scaleConfigId
        ? await prisma.gradingScaleConfig.findUnique({ where: { id: scaleConfigId } })
        : null) ??
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({ orderBy: { createdAt: 'asc' } }));

    if (!scale) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No existe una escala de evaluación SIEE configurada.',
        HttpStatus.NOT_FOUND,
      );
    }
    return scale;
  }

  async listSchemes(scaleConfigId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale = await this.resolveActiveScale(prisma, scaleConfigId);
    await this.ensureGlobalScheme(prisma, scale.id);

    const [schemesRaw, areas, subjects, assignments] = await Promise.all([
      prisma.evaluationComponentScheme.findMany({
        where: { scaleConfigId: scale.id },
        include: {
          area: { select: { id: true, code: true, name: true } },
          subject: {
            select: { id: true, code: true, name: true, area: { select: { name: true } } },
          },
          teacherAssignment: {
            select: {
              id: true,
              subject: { select: { name: true } },
              academicGroup: {
                select: {
                  code: true,
                  gradeLevel: { select: { name: true } },
                },
              },
            },
          },
          components: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: [{ scopeType: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.area.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.subject.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          areaId: true,
          area: { select: { id: true, name: true } },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.teacherAssignment.findMany({
        where: {
          isActive: true,
          academicGroup: {
            deletedAt: null,
            academicYear: { deletedAt: null, status: { in: ['VIGENTE', 'INSCRIPCION'] } },
          },
        },
        select: {
          id: true,
          subject: { select: { id: true, name: true } },
          academicGroup: {
            select: {
              id: true,
              code: true,
              gradeLevel: { select: { id: true, name: true, educationLevel: true, sortOrder: true } },
            },
          },
          teacher: {
            select: { user: { select: { firstName: true, lastName: true } } },
          },
        },
        take: 250,
      }),
    ]);

    const priorityOrder: Record<ComponentScopeTypeCode, number> = {
      GLOBAL: 1,
      LEVEL: 2,
      AREA: 3,
      SUBJECT: 4,
      TEACHING_LOAD: 5,
    };

    const schemes = schemesRaw
      .map((s) => this.serializeScheme(s))
      .sort(
        (a, b) =>
          priorityOrder[a.scopeType] - priorityOrder[b.scopeType] ||
          a.scopeLabel.localeCompare(b.scopeLabel, 'es'),
      );

    return {
      scaleConfigId: scale.id,
      allowTeacherComponentOverride: scale.allowTeacherComponentOverride,
      annualExamMode: scale.annualExamMode,
      annualExamWeightPct: toNum(scale.annualExamWeightPct),
      schemes,
      catalogs: {
        areas,
        subjects,
        teachingLoads: assignments.map((a) => ({
          id: a.id,
          label: `${a.academicGroup.gradeLevel.name} ${a.academicGroup.code} · ${a.subject.name} (${a.teacher.user.firstName} ${a.teacher.user.lastName})`,
          subjectId: a.subject.id,
          educationLevel: a.academicGroup.gradeLevel.educationLevel,
        })),
      },
    };
  }

  /**
   * Resuelve el esquema efectivo de componentes en cascada para una carga docente o par (grado, asignatura).
   */
  async resolveEffectiveComponents(
    prisma: PrismaLike,
    params: {
      scaleConfigId?: string;
      educationLevel?: string | null;
      areaId?: string | null;
      subjectId?: string | null;
      teacherAssignmentId?: string | null;
      allowTeacherComponentOverride?: boolean;
    },
  ): Promise<EffectiveComponentsResolution> {
    const scale = await this.resolveActiveScale(prisma, params.scaleConfigId);
    await this.ensureGlobalScheme(prisma, scale.id);

    let educationLevel = params.educationLevel ?? null;
    let areaId = params.areaId ?? null;
    let subjectId = params.subjectId ?? null;

    if (params.teacherAssignmentId && (!educationLevel || !areaId || !subjectId)) {
      const assign = await prisma.teacherAssignment.findUnique({
        where: { id: params.teacherAssignmentId },
        select: {
          subjectId: true,
          subject: { select: { areaId: true } },
          academicGroup: { select: { gradeLevel: { select: { educationLevel: true } } } },
        },
      });
      if (assign) {
        subjectId = subjectId ?? assign.subjectId;
        areaId = areaId ?? assign.subject.areaId;
        educationLevel = educationLevel ?? assign.academicGroup.gradeLevel.educationLevel;
      }
    } else if (subjectId && !areaId) {
      const subj = await prisma.subject.findUnique({
        where: { id: subjectId },
        select: { areaId: true },
      });
      areaId = subj?.areaId ?? null;
    }

    const allowTeacher =
      params.allowTeacherComponentOverride ?? scale.allowTeacherComponentOverride;

    const schemesRaw = await prisma.evaluationComponentScheme.findMany({
      where: { scaleConfigId: scale.id, isActive: true },
      include: {
        area: { select: { id: true, code: true, name: true } },
        subject: {
          select: { id: true, code: true, name: true, area: { select: { name: true } } },
        },
        teacherAssignment: {
          select: {
            id: true,
            subject: { select: { name: true } },
            academicGroup: {
              select: { code: true, gradeLevel: { select: { name: true } } },
            },
          },
        },
        components: { orderBy: { sortOrder: 'asc' } },
      },
    });

    const serialized = schemesRaw.map((s) => this.serializeScheme(s));
    const resolved = resolveCascadeSchemesPure(serialized, {
      educationLevel,
      areaId,
      subjectId,
      teacherAssignmentId: params.teacherAssignmentId,
      allowTeacherComponentOverride: allowTeacher,
    });

    const byKey = new Map(serialized.map((s) => [s.scopeKey, s]));
    const chain = resolved.candidateKeys.map((c) => {
      const matched = byKey.get(c.scopeKey) ?? null;
      return {
        scopeType: c.scopeType,
        scopeKey: c.scopeKey,
        label: matched?.scopeLabel ?? COMPONENT_SCOPE_LABELS[c.scopeType].shortLabel,
        configured: Boolean(matched),
        schemeId: matched?.id ?? null,
        schemeName: matched?.name ?? null,
        isEffective: Boolean(resolved.effective && resolved.effective.scopeKey === c.scopeKey),
      };
    });

    return {
      effectiveScheme: resolved.effective,
      inheritedFromScope: resolved.effectiveScopeType,
      inheritedFromLabel:
        resolved.effective?.scopeLabel ?? COMPONENT_SCOPE_LABELS.GLOBAL.label,
      isOverriddenAtTeachingLoad: resolved.effectiveScopeType === 'TEACHING_LOAD',
      canTeacherCustomize: Boolean(allowTeacher),
      components: resolved.effective?.components ?? [],
      periodExamComponent: resolved.effective?.periodExamComponent ?? null,
      chain,
    };
  }

  private async upsertSchemeComponentsTx(
    tx: PrismaLike,
    scaleConfigId: string,
    schemeId: string,
    components: ComponentSchemeItemInput[],
  ) {
    const existing = await tx.evaluationComponent.findMany({
      where: { schemeId },
      include: { _count: { select: { activities: true } } },
    });

    const existingById = new Map(existing.map((c) => [c.id, c]));
    const existingByCode = new Map(existing.map((c) => [c.code.toUpperCase(), c]));
    const keptIds = new Set<string>();

    // Paso 1: actualizar o crear cada componente preservando IDs (protege FK de eva_actividades)
    for (let idx = 0; idx < components.length; idx += 1) {
      const item = components[idx];
      const normCode = item.code.trim().toUpperCase();
      const matched =
        (item.id ? existingById.get(item.id) : undefined) ?? existingByCode.get(normCode);
      const color =
        item.colorHex ?? DEFAULT_COMPONENT_PALETTE[idx % DEFAULT_COMPONENT_PALETTE.length];

      if (matched) {
        keptIds.add(matched.id);
        await tx.evaluationComponent.update({
          where: { id: matched.id },
          data: {
            code: normCode,
            name: item.name.trim(),
            weightPct: item.weightPct,
            isPeriodExam: Boolean(item.isPeriodExam),
            colorHex: color,
            sortOrder: item.sortOrder ?? idx + 1,
          },
        });
      } else {
        const created = await tx.evaluationComponent.create({
          data: {
            scaleConfigId,
            schemeId,
            code: normCode,
            name: item.name.trim(),
            weightPct: item.weightPct,
            isPeriodExam: Boolean(item.isPeriodExam),
            colorHex: color,
            sortOrder: item.sortOrder ?? idx + 1,
          },
        });
        keptIds.add(created.id);
      }
    }

    // Paso 2: eliminar componentes removidos (bloqueando si ya tienen actividades con notas)
    const toRemove = existing.filter((c) => !keptIds.has(c.id));
    for (const rem of toRemove) {
      const scoresCount = await tx.activityScore.count({
        where: { activity: { evaluationComponentId: rem.id, deletedAt: null } },
      });
      if (scoresCount > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `No puedes eliminar el componente "${rem.name}" porque ya tiene ${scoresCount} calificación(es) registrada(s) en planilla. Edita su porcentaje en lugar de eliminarlo.`,
          HttpStatus.CONFLICT,
        );
      }
      await tx.evaluationComponent.delete({ where: { id: rem.id } });
    }
  }

  async upsertScheme(
    dto: ComponentSchemeUpsertInput,
    actor: TenantAccessJwtPayload,
    meta?: { ipAddress?: string; requestId?: string },
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scale = await this.resolveActiveScale(prisma, dto.scaleConfigId);

    const validation = validateComponentListWeights(dto.components);
    if (!validation.valid) {
      throw new DomainException(
        ErrorCode.INVALID_COMPONENT_WEIGHTS,
        validation.error ?? 'La suma de porcentajes de componentes debe ser 100%.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const scopeKey = buildComponentScopeKey({
      scopeType: dto.scopeType,
      educationLevel: dto.educationLevel,
      areaId: dto.areaId,
      subjectId: dto.subjectId,
      teacherAssignmentId: dto.teacherAssignmentId,
    });

    const defaultName =
      dto.name?.trim() ||
      `Esquema ${COMPONENT_SCOPE_LABELS[dto.scopeType]?.shortLabel ?? dto.scopeType}`;

    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.evaluationComponentScheme.findUnique({
        where: { scaleConfigId_scopeKey: { scaleConfigId: scale.id, scopeKey } },
      });

      const scheme = existing
        ? await tx.evaluationComponentScheme.update({
            where: { id: existing.id },
            data: {
              name: defaultName,
              isActive: dto.isActive ?? true,
            },
          })
        : await tx.evaluationComponentScheme.create({
            data: {
              scaleConfigId: scale.id,
              scopeType: dto.scopeType,
              scopeKey,
              educationLevel: dto.scopeType === 'LEVEL' ? dto.educationLevel ?? null : null,
              areaId: dto.scopeType === 'AREA' ? dto.areaId ?? null : null,
              subjectId: dto.scopeType === 'SUBJECT' ? dto.subjectId ?? null : null,
              teacherAssignmentId:
                dto.scopeType === 'TEACHING_LOAD' ? dto.teacherAssignmentId ?? null : null,
              name: defaultName,
              isActive: dto.isActive ?? true,
              createdById: actor.sub,
            },
          });

      await this.upsertSchemeComponentsTx(tx, scale.id, scheme.id, dto.components);

      return tx.evaluationComponentScheme.findUniqueOrThrow({
        where: { id: scheme.id },
        include: {
          area: { select: { id: true, code: true, name: true } },
          subject: {
            select: { id: true, code: true, name: true, area: { select: { name: true } } },
          },
          teacherAssignment: {
            select: {
              id: true,
              subject: { select: { name: true } },
              academicGroup: { select: { code: true, gradeLevel: { select: { name: true } } } },
            },
          },
          components: { orderBy: { sortOrder: 'asc' } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'COMPONENT_SCHEME_UPSERTED',
      entityType: 'EvaluationComponentScheme',
      entityId: saved.id,
      ipAddress: meta?.ipAddress,
      requestId: meta?.requestId,
      after: {
        scopeType: saved.scopeType,
        scopeKey: saved.scopeKey,
        components: saved.components.map((c) => ({
          code: c.code,
          weightPct: toNum(c.weightPct),
          isPeriodExam: c.isPeriodExam,
        })),
      },
    });

    return this.serializeScheme(saved);
  }

  /**
   * Permite al docente personalizar los componentes de su carga académica (TEACHING_LOAD)
   * únicamente cuando `eva_escalas_5d.allow_teacher_component_override === true` (o si es Manager).
   */
  async upsertTeachingLoadOverride(
    dto: TeachingLoadComponentOverrideInput,
    actor: TenantAccessJwtPayload,
    meta?: { ipAddress?: string; requestId?: string },
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await this.abacService.assertTeacherAssignmentAccess(
      actor,
      dto.teacherAssignmentId,
      'write',
    );
    const scale = await this.resolveActiveScale(prisma);

    const isManager = this.abacService.isAcademicManager(actor);
    if (!isManager && !scale.allowTeacherComponentOverride) {
      throw new DomainException(
        ErrorCode.COMPONENT_OVERRIDE_NOT_ALLOWED,
        'La institución no tiene habilitada la personalización docente de componentes evaluativos en el SIEE.',
        HttpStatus.FORBIDDEN,
      );
    }

    return this.upsertScheme(
      {
        scaleConfigId: scale.id,
        scopeType: 'TEACHING_LOAD',
        teacherAssignmentId: assignment.id,
        name:
          dto.name?.trim() ||
          `Componentes ${assignment.academicGroup.gradeLevel.name} ${assignment.academicGroup.code} — ${assignment.subject.name}`,
        isActive: true,
        components: dto.components,
      },
      actor,
      meta,
    );
  }

  async deleteTeachingLoadOverride(
    teacherAssignmentId: string,
    actor: TenantAccessJwtPayload,
    meta?: { ipAddress?: string; requestId?: string },
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.abacService.assertTeacherAssignmentAccess(actor, teacherAssignmentId, 'write');
    const scale = await this.resolveActiveScale(prisma);
    const isManager = this.abacService.isAcademicManager(actor);
    if (!isManager && !scale.allowTeacherComponentOverride) {
      throw new DomainException(
        ErrorCode.COMPONENT_OVERRIDE_NOT_ALLOWED,
        'La personalización docente de componentes está deshabilitada en el SIEE.',
        HttpStatus.FORBIDDEN,
      );
    }

    const scopeKey = buildComponentScopeKey({
      scopeType: 'TEACHING_LOAD',
      teacherAssignmentId,
    });
    const existing = await prisma.evaluationComponentScheme.findUnique({
      where: { scaleConfigId_scopeKey: { scaleConfigId: scale.id, scopeKey } },
    });
    if (!existing) {
      return { deleted: false, message: 'Esta carga docente ya hereda el esquema superior.' };
    }
    return this.deleteScheme(existing.id, actor, meta);
  }

  async deleteScheme(
    schemeId: string,
    actor: TenantAccessJwtPayload,
    meta?: { ipAddress?: string; requestId?: string },
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const scheme = await prisma.evaluationComponentScheme.findUnique({
      where: { id: schemeId },
      include: { components: true },
    });
    if (!scheme) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Esquema de componentes no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (scheme.scopeType === 'GLOBAL' || scheme.scopeKey === 'GLOBAL') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No se puede eliminar el esquema GLOBAL institucional; puedes editar sus porcentajes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const compIds = scheme.components.map((c) => c.id);
    if (compIds.length > 0) {
      const scoresCount = await prisma.activityScore.count({
        where: { activity: { evaluationComponentId: { in: compIds }, deletedAt: null } },
      });
      if (scoresCount > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `No se puede eliminar este esquema porque existen ${scoresCount} calificación(es) registrada(s) bajo sus componentes.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    await prisma.evaluationComponentScheme.delete({ where: { id: scheme.id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'COMPONENT_SCHEME_DELETED',
      entityType: 'EvaluationComponentScheme',
      entityId: scheme.id,
      ipAddress: meta?.ipAddress,
      requestId: meta?.requestId,
      before: { scopeType: scheme.scopeType, scopeKey: scheme.scopeKey, name: scheme.name },
    });

    return { deleted: true, id: scheme.id };
  }
}
