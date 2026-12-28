import 'dotenv/config';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import { DEFAULT_QUALITATIVE_SCALE_PREESCOLAR } from '@cincod/shared-types';
import { decryptCompactSecret } from './lib/crypto-helper';

function deterministicScore(seedIndex: number, minScore: number, maxScore: number): number {
  // Distribución realista: Superior, Alto, Básico y ~15% Bajo para probar nivelaciones
  const profile = [4.8, 4.4, 3.9, 4.6, 3.4, 2.6, 4.2, 4.9, 3.7, 2.4, 4.1, 4.5, 3.2, 4.7];
  const base = profile[seedIndex % profile.length];
  const clamped = Math.min(maxScore, Math.max(minScore, base));
  return Number(clamped.toFixed(2));
}

function resolveLevelId(
  score: number,
  levels: Array<{ id: string; minScore: number; maxScore: number }>,
): string | null {
  const exact = levels.find((l) => score >= l.minScore && score <= l.maxScore);
  if (exact) return exact.id;
  const sorted = [...levels].sort((a, b) => a.minScore - b.minScore);
  if (sorted.length === 0) return null;
  return score < sorted[0].minScore ? sorted[0].id : sorted[sorted.length - 1].id;
}

async function main(): Promise<void> {
  const slugArg = process.argv.find((a) => a.startsWith('--slug='))?.split('=')[1]?.trim();

  const masterPrisma = new MasterPrismaClient();
  try {
    const tenants = await masterPrisma.tenant.findMany({
      where: {
        deletedAt: null,
        status: 'ACTIVE',
        ...(slugArg ? { slug: slugArg } : {}),
      },
      orderBy: { slug: 'asc' },
    });

    if (tenants.length === 0) {
      console.error(`[seed-sample-grading-profiles] No se encontraron colegios activos${slugArg ? ` con slug="${slugArg}"` : ''}.`);
      process.exit(1);
    }

    for (const tenant of tenants) {
      const plainPass = decryptCompactSecret(tenant.dbPasswordEncrypted);
      const tenantUrl = `mysql://${encodeURIComponent(tenant.dbUser)}:${encodeURIComponent(plainPass)}@${tenant.dbHost}:${tenant.dbPort}/${tenant.dbName}`;
      const prisma = new TenantPrismaClient({ datasources: { db: { url: tenantUrl } } });

      try {
        const activeYear =
          (await prisma.academicYear.findFirst({
            where: { status: 'VIGENTE', deletedAt: null },
            orderBy: { yearCode: 'desc' },
          })) ??
          (await prisma.academicYear.findFirst({
            where: { deletedAt: null },
            orderBy: { yearCode: 'desc' },
          }));

        if (!activeYear) {
          console.log(`[${tenant.slug}] Sin año lectivo activo, omitiendo.`);
          continue;
        }

        const targetPeriod =
          (await prisma.academicPeriod.findFirst({
            where: { academicYearId: activeYear.id, status: 'OPEN' },
            orderBy: { periodNumber: 'desc' },
          })) ??
          (await prisma.academicPeriod.findFirst({
            where: { academicYearId: activeYear.id },
            orderBy: { periodNumber: 'desc' },
          }));

        if (!targetPeriod) {
          console.log(`[${tenant.slug}] Sin periodos académicos en ${activeYear.yearCode}, omitiendo.`);
          continue;
        }

        const scaleConfig =
          (await prisma.gradingScaleConfig.findFirst({
            where: { isActive: true },
            include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
          })) ??
          (await prisma.gradingScaleConfig.findFirst({
            include: { performanceLevels: { orderBy: { sortOrder: 'asc' } } },
          }));

        if (!scaleConfig) {
          console.log(`[${tenant.slug}] Sin escala SIEE configurada, omitiendo.`);
          continue;
        }

        const minScore = Number(scaleConfig.minScore);
        const maxScore = Number(scaleConfig.maxScore);
        const minPassing = Number(scaleConfig.passingScore);
        const perfLevels = scaleConfig.performanceLevels.map((l) => ({
          id: l.id,
          minScore: Number(l.minScore),
          maxScore: Number(l.maxScore),
        }));

        // 1. Asegurar esquema GLOBAL de componentes sumando 100.00% (INTEGRAL_5D)
        let globalScheme = await prisma.evaluationComponentScheme.findFirst({
          where: { scopeType: 'GLOBAL', isActive: true },
          include: { components: { orderBy: { sortOrder: 'asc' } } },
        });
        if (!globalScheme) {
          globalScheme = await prisma.evaluationComponentScheme.create({
            data: {
              scaleConfigId: scaleConfig.id,
              scopeType: 'GLOBAL',
              scopeKey: 'GLOBAL',
              name: 'Esquema Institucional Integral 5D (Global)',
              isActive: true,
            },
            include: { components: { orderBy: { sortOrder: 'asc' } } },
          });
        }

        let schemeComponents = globalScheme.components;
        const currentWeightSum = Number(
          schemeComponents.reduce((acc, c) => acc + Number(c.weightPct), 0).toFixed(2),
        );
        const hasPeriodExamComp = schemeComponents.some((c) => c.isPeriodExam);
        if (Math.abs(100 - currentWeightSum) >= 0.01 && currentWeightSum < 100 && !hasPeriodExamComp) {
          const remaining = Number((100 - currentWeightSum).toFixed(2));
          await prisma.evaluationComponent.create({
            data: {
              scaleConfigId: scaleConfig.id,
              schemeId: globalScheme.id,
              code: 'EVAL_PERIODO',
              name: 'Evaluación de Periodo',
              weightPct: remaining,
              isPeriodExam: true,
              colorHex: '#DC2626',
              sortOrder: schemeComponents.length + 1,
            },
          });
          schemeComponents = await prisma.evaluationComponent.findMany({
            where: { schemeId: globalScheme.id },
            orderBy: { sortOrder: 'asc' },
          });
          console.log(
            `[${tenant.slug}] Esquema GLOBAL completado a 100%: +EVAL_PERIODO (${remaining}%)`,
          );
        }

        // Cargar cargas académicas activas con estudiantes matriculados
        const allLoads = await prisma.teacherAssignment.findMany({
          where: {
            isActive: true,
            academicGroup: { academicYearId: activeYear.id, deletedAt: null },
          },
          include: {
            subject: { select: { id: true, code: true, name: true } },
            teacher: { select: { id: true, userId: true } },
            academicGroup: {
              include: {
                gradeLevel: { select: { id: true, code: true, name: true, educationLevel: true } },
              },
            },
          },
          orderBy: [{ academicGroup: { code: 'asc' } }, { subject: { name: 'asc' } }],
        });

        const enrolledRows = await prisma.enrollment.findMany({
          where: {
            academicYearId: activeYear.id,
            status: 'MATRICULADO',
            deletedAt: null,
          },
          select: {
            id: true,
            academicGroupId: true,
            student: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
        });

        const enrollmentsByGroup = new Map<string, typeof enrolledRows>();
        for (const row of enrolledRows) {
          const list = enrollmentsByGroup.get(row.academicGroupId) ?? [];
          list.push(row);
          enrollmentsByGroup.set(row.academicGroupId, list);
        }

        const loadsWithStudents = allLoads.filter(
          (l) => (enrollmentsByGroup.get(l.academicGroupId)?.length ?? 0) > 0,
        );

        const preschoolLoads = loadsWithStudents
          .filter((l) => l.academicGroup.gradeLevel.educationLevel === 'PREESCOLAR')
          .slice(0, 4);

        // Elegir cargas variadas (distintos grupos y asignaturas) para los 3 modelos numéricos
        const numericLoads: typeof loadsWithStudents = [];
        const usedKeys = new Set<string>();
        for (const l of loadsWithStudents) {
          if (l.academicGroup.gradeLevel.educationLevel === 'PREESCOLAR') continue;
          const k = `${l.academicGroupId}:${l.subjectId}`;
          if (usedKeys.has(k)) continue;
          usedKeys.add(k);
          numericLoads.push(l);
          if (numericLoads.length >= 12) break;
        }

        // Configuración cualitativa Preescolar
        const preschoolLevelCfg = await prisma.sieeLevelConfig.findFirst({
          where: { educationLevel: 'PREESCOLAR' },
        });
        const qualitativeScale = Array.isArray(preschoolLevelCfg?.qualitativeScaleJson)
          ? (preschoolLevelCfg.qualitativeScaleJson as Array<{ code: string; label: string }>)
          : [...DEFAULT_QUALITATIVE_SCALE_PREESCOLAR];

        let partialsCreated = 0;
        let partialScoresUpserted = 0;
        let perfScoresUpserted = 0;
        let piarAdjustmentsUpserted = 0;
        let compActivitiesCreated = 0;
        let compScoresUpserted = 0;
        let periodGradesUpserted = 0;
        let behaviorGradesUpserted = 0;

        // =====================================================================
        // SISTEMA 1: PARTIAL_SIMPLE (3 Parciales + Notas por Parcial)
        // =====================================================================
        const partialDefs = [
          { title: 'Parcial 1 — Diagnóstico y Taller Inicial', orderIndex: 1, weightPct: 30 },
          { title: 'Parcial 2 — Trabajo Aplicado y Quiz', orderIndex: 2, weightPct: 35 },
          { title: 'Parcial 3 — Evaluación Parcial Integradora', orderIndex: 3, weightPct: 35 },
        ];

        for (let lIdx = 0; lIdx < numericLoads.length; lIdx += 1) {
          const load = numericLoads[lIdx];
          const students = enrollmentsByGroup.get(load.academicGroupId) ?? [];

          const existingPartials = await prisma.gradeActivity.findMany({
            where: {
              teacherAssignmentId: load.id,
              academicPeriodId: targetPeriod.id,
              activityKind: 'PARTIAL',
              deletedAt: null,
            },
            orderBy: { orderIndex: 'asc' },
          });

          const partialActs = [...existingPartials];
          for (const def of partialDefs) {
            if (partialActs.length >= 3) break;
            if (partialActs.some((p) => p.title === def.title || p.orderIndex === def.orderIndex)) {
              continue;
            }
            const created = await prisma.gradeActivity.create({
              data: {
                teacherAssignmentId: load.id,
                academicPeriodId: targetPeriod.id,
                activityKind: 'PARTIAL',
                activityCategory: 'QUIZ_EVALUACION',
                deliveryMode: 'PRESENCIAL_FISICA',
                title: def.title,
                description: `Corte parcial de ejemplo para el modelo PARTIAL_SIMPLE (${load.subject.name}).`,
                weightPct: def.weightPct,
                orderIndex: def.orderIndex,
                isVisibleToStudents: true,
              },
            });
            partialActs.push(created);
            partialsCreated += 1;
          }

          for (let sIdx = 0; sIdx < students.length; sIdx += 1) {
            const st = students[sIdx];
            for (let pIdx = 0; pIdx < partialActs.length; pIdx += 1) {
              const act = partialActs[pIdx];
              const existingScore = await prisma.activityScore.findUnique({
                where: {
                  activityId_enrollmentId: { activityId: act.id, enrollmentId: st.id },
                },
                select: { id: true },
              });
              if (existingScore) continue;
              const score = deterministicScore(lIdx * 17 + sIdx * 3 + pIdx, minScore, maxScore);
              await prisma.activityScore.create({
                data: {
                  activityId: act.id,
                  enrollmentId: st.id,
                  score,
                  gradedById: load.teacher.userId,
                },
              });
              partialScoresUpserted += 1;
            }
          }
        }

        // =====================================================================
        // SISTEMA 2: PERFORMANCE_ONLY (Numérico, Preescolar Cualitativo y PIAR)
        // =====================================================================
        for (let lIdx = 0; lIdx < preschoolLoads.length; lIdx += 1) {
          const load = preschoolLoads[lIdx];
          const students = enrollmentsByGroup.get(load.academicGroupId) ?? [];
          const perfs = await prisma.learningPerformance.findMany({
            where: {
              academicYearId: activeYear.id,
              academicPeriodId: targetPeriod.id,
              gradeLevelId: load.academicGroup.gradeLevelId,
              subjectId: load.subjectId,
              isActive: true,
              deletedAt: null,
            },
            orderBy: { sortOrder: 'asc' },
          });
          if (perfs.length === 0) continue;

          for (let sIdx = 0; sIdx < students.length; sIdx += 1) {
            const st = students[sIdx];
            let lastQual = qualitativeScale[0] ?? { code: 'SUPERIOR', label: 'Alcanzado con excelencia' };
            for (let pIdx = 0; pIdx < perfs.length; pIdx += 1) {
              const perf = perfs[pIdx];
              const qItem = qualitativeScale[(sIdx + pIdx + lIdx) % Math.max(1, qualitativeScale.length)] ?? lastQual;
              lastQual = qItem;
              await prisma.learningPerformanceScore.upsert({
                where: {
                  learningPerformanceId_enrollmentId: {
                    learningPerformanceId: perf.id,
                    enrollmentId: st.id,
                  },
                },
                create: {
                  learningPerformanceId: perf.id,
                  enrollmentId: st.id,
                  numericScore: null,
                  qualitativeCode: qItem.code,
                  qualitativeLabel: qItem.label,
                  gradedById: load.teacher.userId,
                },
                update: {},
              });
              perfScoresUpserted += 1;
            }

            await prisma.periodSubjectGrade.upsert({
              where: {
                enrollmentId_subjectId_academicPeriodId: {
                  enrollmentId: st.id,
                  subjectId: load.subjectId,
                  academicPeriodId: targetPeriod.id,
                },
              },
              create: {
                enrollmentId: st.id,
                subjectId: load.subjectId,
                academicPeriodId: targetPeriod.id,
                teacherAssignmentId: load.id,
                numericScore: maxScore,
                finalPeriodScore: maxScore,
                isQualitative: true,
                qualitativeCode: lastQual.code,
                qualitativeLabel: lastQual.label,
              },
              update: {},
            });
            periodGradesUpserted += 1;
          }
        }

        for (let lIdx = 0; lIdx < numericLoads.length; lIdx += 1) {
          const load = numericLoads[lIdx];
          const students = enrollmentsByGroup.get(load.academicGroupId) ?? [];
          const perfs = await prisma.learningPerformance.findMany({
            where: {
              academicYearId: activeYear.id,
              academicPeriodId: targetPeriod.id,
              gradeLevelId: load.academicGroup.gradeLevelId,
              subjectId: load.subjectId,
              isActive: true,
              deletedAt: null,
            },
            orderBy: { sortOrder: 'asc' },
          });

          const stdPerfs = perfs.filter((p) => !p.isPiarAdapted);
          const piarPerfs = perfs.filter((p) => p.isPiarAdapted);

          for (let sIdx = 0; sIdx < students.length; sIdx += 1) {
            const st = students[sIdx];
            const isSamplePiarStudent = lIdx < 3 && sIdx === students.length - 1;

            if (isSamplePiarStudent) {
              await prisma.studentPiarSubjectAdjustment.upsert({
                where: {
                  enrollmentId_subjectId_academicPeriodId: {
                    enrollmentId: st.id,
                    subjectId: load.subjectId,
                    academicPeriodId: targetPeriod.id,
                  },
                },
                create: {
                  enrollmentId: st.id,
                  subjectId: load.subjectId,
                  academicPeriodId: targetPeriod.id,
                  hasReasonableAdjustment: true,
                  adjustmentSummary:
                    'Ajuste razonable Decreto 1421: actividades dosificadas con apoyo visual y evaluación diferenciada.',
                  adaptedObjectives:
                    'Priorizar la comprensión de conceptos esenciales mediante ejemplos concretos y acompañamiento docente.',
                  evaluationAccommodations:
                    '25% de tiempo adicional en evaluaciones en línea, lectura guiada y apoyo de organizadores gráficos.',
                  customPassingScore: Number(Math.max(minScore, minPassing - 0.5).toFixed(2)),
                  showPiarNoteOnReport: true,
                  updatedById: load.teacher.userId,
                },
                update: {},
              });
              piarAdjustmentsUpserted += 1;

              for (const pPerf of piarPerfs) {
                const sc = Number(Math.min(maxScore, minPassing + 0.6).toFixed(2));
                await prisma.learningPerformanceScore.upsert({
                  where: {
                    learningPerformanceId_enrollmentId: {
                      learningPerformanceId: pPerf.id,
                      enrollmentId: st.id,
                    },
                  },
                  create: {
                    learningPerformanceId: pPerf.id,
                    enrollmentId: st.id,
                    numericScore: sc,
                    performanceLevelId: resolveLevelId(sc, perfLevels),
                    isPiarAdjusted: true,
                    piarAdjustmentNote: 'Evaluado con ajuste razonable Decreto 1421.',
                    gradedById: load.teacher.userId,
                  },
                  update: {},
                });
                perfScoresUpserted += 1;
              }
            }

            for (let pIdx = 0; pIdx < stdPerfs.length; pIdx += 1) {
              const perf = stdPerfs[pIdx];
              const sc = deterministicScore(lIdx * 11 + sIdx * 5 + pIdx, minScore, maxScore);
              await prisma.learningPerformanceScore.upsert({
                where: {
                  learningPerformanceId_enrollmentId: {
                    learningPerformanceId: perf.id,
                    enrollmentId: st.id,
                  },
                },
                create: {
                  learningPerformanceId: perf.id,
                  enrollmentId: st.id,
                  numericScore: sc,
                  performanceLevelId: resolveLevelId(sc, perfLevels),
                  gradedById: load.teacher.userId,
                },
                update: {},
              });
              perfScoresUpserted += 1;
            }
          }
        }

        // =====================================================================
        // SISTEMA 3: INTEGRAL_5D (Actividades MEN por Componente + Vínculo N:M + Notas)
        // =====================================================================
        for (let lIdx = 0; lIdx < Math.min(10, numericLoads.length); lIdx += 1) {
          const load = numericLoads[lIdx];
          const students = enrollmentsByGroup.get(load.academicGroupId) ?? [];
          const stdPerfs = await prisma.learningPerformance.findMany({
            where: {
              academicYearId: activeYear.id,
              academicPeriodId: targetPeriod.id,
              gradeLevelId: load.academicGroup.gradeLevelId,
              subjectId: load.subjectId,
              isPiarAdapted: false,
              isActive: true,
              deletedAt: null,
            },
            orderBy: { sortOrder: 'asc' },
          });

          const existingCompActs = await prisma.gradeActivity.findMany({
            where: {
              teacherAssignmentId: load.id,
              academicPeriodId: targetPeriod.id,
              activityKind: 'COMPONENT_ACTIVITY',
              deletedAt: null,
            },
            orderBy: { orderIndex: 'asc' },
          });

          const actsByComp = new Map<string, typeof existingCompActs>();
          for (const a of existingCompActs) {
            if (!a.evaluationComponentId) continue;
            const arr = actsByComp.get(a.evaluationComponentId) ?? [];
            arr.push(a);
            actsByComp.set(a.evaluationComponentId, arr);
          }

          for (let cIdx = 0; cIdx < schemeComponents.length; cIdx += 1) {
            const comp = schemeComponents[cIdx];
            if ((actsByComp.get(comp.id)?.length ?? 0) > 0) continue;

            const isExam = comp.isPeriodExam;
            const category = isExam
              ? 'EVALUACION_PERIODO'
              : cIdx === 0
                ? 'TRABAJO_CLASE'
                : cIdx === 1
                  ? 'TAREA'
                  : 'EXPOSICION_PROYECTO';

            const title = isExam
              ? `[Ejemplo] Evaluación Acumulativa — ${load.subject.name}`
              : `[Ejemplo] ${comp.name}: Taller Aplicado de ${load.subject.name}`;

            const createdAct = await prisma.gradeActivity.create({
              data: {
                teacherAssignmentId: load.id,
                academicPeriodId: targetPeriod.id,
                evaluationComponentId: comp.id,
                activityKind: 'COMPONENT_ACTIVITY',
                activityCategory: category,
                deliveryMode: isExam ? 'PRESENCIAL_FISICA' : 'PRESENCIAL_FISICA',
                title,
                description: `Actividad normativa MEN asociada al componente ${comp.name} (${Number(comp.weightPct)}%).`,
                evaluationCriteria: 'Comprensión conceptual, procedimiento ordenado y entrega oportuna.',
                weightPct: 100,
                isPeriodExam: isExam,
                isVisibleToStudents: true,
                orderIndex: cIdx + 1,
              },
            });
            compActivitiesCreated += 1;

            if (stdPerfs.length > 0) {
              const linked = stdPerfs.slice(0, isExam ? 2 : 1);
              await prisma.gradeActivityPerformanceLink.createMany({
                data: linked.map((lp) => ({
                  activityId: createdAct.id,
                  learningPerformanceId: lp.id,
                })),
                skipDuplicates: true,
              });
            }

            actsByComp.set(comp.id, [createdAct]);
          }

          // Calificar actividades de componentes y consolidar eva_calificaciones_periodo
          const allCompActsForLoad = Array.from(actsByComp.values()).flat();
          for (let sIdx = 0; sIdx < students.length; sIdx += 1) {
            const st = students[sIdx];
            let weightedSum = 0;
            let weightTotal = 0;

            for (const comp of schemeComponents) {
              const cActs = actsByComp.get(comp.id) ?? [];
              if (cActs.length === 0) continue;
              const compScores: number[] = [];

              for (let aIdx = 0; aIdx < cActs.length; aIdx += 1) {
                const act = cActs[aIdx];
                const existingSc = await prisma.activityScore.findUnique({
                  where: {
                    activityId_enrollmentId: { activityId: act.id, enrollmentId: st.id },
                  },
                });
                if (existingSc) {
                  compScores.push(Number(existingSc.score));
                } else {
                  const sc = deterministicScore(
                    lIdx * 13 + sIdx * 7 + aIdx + comp.sortOrder,
                    minScore,
                    maxScore,
                  );
                  await prisma.activityScore.create({
                    data: {
                      activityId: act.id,
                      enrollmentId: st.id,
                      score: sc,
                      gradedById: load.teacher.userId,
                    },
                  });
                  compScores.push(sc);
                  compScoresUpserted += 1;
                }
              }

              const compAvg = compScores.reduce((acc, v) => acc + v, 0) / compScores.length;
              const w = Number(comp.weightPct);
              weightedSum += compAvg * w;
              weightTotal += w;
            }

            if (allCompActsForLoad.length > 0 && weightTotal > 0) {
              const computed = Number((weightedSum / weightTotal).toFixed(2));
              const isRecoveredExample = computed < minPassing && sIdx % 2 === 1;
              const recoveryScore = isRecoveredExample ? Number((minPassing + 0.4).toFixed(2)) : null;
              const finalScore = isRecoveredExample ? minPassing : computed;

              await prisma.periodSubjectGrade.upsert({
                where: {
                  enrollmentId_subjectId_academicPeriodId: {
                    enrollmentId: st.id,
                    subjectId: load.subjectId,
                    academicPeriodId: targetPeriod.id,
                  },
                },
                create: {
                  enrollmentId: st.id,
                  subjectId: load.subjectId,
                  academicPeriodId: targetPeriod.id,
                  teacherAssignmentId: load.id,
                  numericScore: computed,
                  recoveryScore,
                  recoveryDate: isRecoveredExample ? new Date() : null,
                  recoveryObservation: isRecoveredExample
                    ? 'Nivelación superada satisfactoriamente con taller sustentado.'
                    : null,
                  isRecovered: isRecoveredExample,
                  finalPeriodScore: finalScore,
                  performanceLevelId: resolveLevelId(finalScore, perfLevels),
                },
                update: {},
              });
              periodGradesUpserted += 1;
            }
          }
        }

        // =====================================================================
        // CONVIVENCIA DE PERIODO (Transversal a los 3 modelos)
        // =====================================================================
        const behaviorGroupIds = Array.from(
          new Set(numericLoads.map((l) => l.academicGroupId)),
        ).slice(0, 6);

        const behaviorObs = [
          'Excelente actitud, respeto y trabajo colaborativo en el aula.',
          'Cumple con los acuerdos de convivencia y participa positivamente.',
          'Buen trato con compañeros y docentes; demuestra responsabilidad.',
          'Avanza positivamente en autorregulación y seguimiento de normas.',
        ];

        for (let gIdx = 0; gIdx < behaviorGroupIds.length; gIdx += 1) {
          const groupId = behaviorGroupIds[gIdx];
          const students = enrollmentsByGroup.get(groupId) ?? [];
          const sampleLoad = numericLoads.find((l) => l.academicGroupId === groupId);

          for (let sIdx = 0; sIdx < students.length; sIdx += 1) {
            const st = students[sIdx];
            const bScore = Number(
              Math.min(maxScore, Math.max(minPassing + 0.6, 4.0 + ((gIdx + sIdx) % 10) * 0.1)).toFixed(2),
            );
            await prisma.behaviorPeriodGrade.upsert({
              where: {
                enrollmentId_academicPeriodId: {
                  enrollmentId: st.id,
                  academicPeriodId: targetPeriod.id,
                },
              },
              create: {
                enrollmentId: st.id,
                academicPeriodId: targetPeriod.id,
                academicGroupId: groupId,
                numericScore: bScore,
                performanceLevelId: resolveLevelId(bScore, perfLevels),
                observation: behaviorObs[(gIdx + sIdx) % behaviorObs.length],
                gradedById: sampleLoad?.teacher.userId ?? null,
              },
              update: {},
            });
            behaviorGradesUpserted += 1;
          }
        }

        console.log(`\n[${tenant.slug}] === Datos de ejemplo cargados (${activeYear.yearCode} · ${targetPeriod.name}) ===`);
        console.log(`  PARTIAL_SIMPLE:   +${partialsCreated} parciales, +${partialScoresUpserted} notas parciales`);
        console.log(`  PERFORMANCE_ONLY: +${perfScoresUpserted} notas de desempeños (incl. Preescolar cualitativo), +${piarAdjustmentsUpserted} ajustes PIAR`);
        console.log(`  INTEGRAL_5D:      +${compActivitiesCreated} actividades MEN por componente, +${compScoresUpserted} notas actividades, +${periodGradesUpserted} definitivas periodo`);
        console.log(`  CONVIVENCIA:      +${behaviorGradesUpserted} valoraciones de convivencia`);
      } finally {
        await prisma.$disconnect();
      }
    }
  } finally {
    await masterPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed-sample-grading-profiles] ERROR:', err);
  process.exit(1);
});
