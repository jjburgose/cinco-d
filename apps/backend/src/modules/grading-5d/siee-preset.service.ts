import { Injectable } from '@nestjs/common';
import type { PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import type { GradingProfileCode, NationalPerformanceLevelCode } from '@cincod/shared-types';

const COLOMBIA_MEN_SIEE_DEFAULTS = {
  scaleName: 'Escala Nacional 5D — Decreto 1290 de 2009',
  levels: [
    {
      nationalLevel: 'SUPERIOR' as NationalPerformanceLevelCode,
      code: 'SUPERIOR',
      label: 'Desempeño Superior',
      minScore: 4.6,
      maxScore: 5.0,
      isPassing: true,
      badgeColorHex: '#15803D',
      sortOrder: 1,
    },
    {
      nationalLevel: 'ALTO' as NationalPerformanceLevelCode,
      code: 'ALTO',
      label: 'Desempeño Alto',
      minScore: 4.0,
      maxScore: 4.59,
      isPassing: true,
      badgeColorHex: '#1D4ED8',
      sortOrder: 2,
    },
    {
      nationalLevel: 'BASICO' as NationalPerformanceLevelCode,
      code: 'BASICO',
      label: 'Desempeño Básico',
      minScore: 3.0,
      maxScore: 3.99,
      isPassing: true,
      badgeColorHex: '#D97706',
      sortOrder: 3,
    },
    {
      nationalLevel: 'BAJO' as NationalPerformanceLevelCode,
      code: 'BAJO',
      label: 'Desempeño Bajo',
      minScore: 1.0,
      maxScore: 2.99,
      isPassing: false,
      badgeColorHex: '#DC2626',
      sortOrder: 4,
    },
  ],
} as const;

export interface SeedColombiaMenResult {
  scaleId: string;
  scaleCreated: boolean;
  levelsCreated: number;
  periodsCreated: number;
  academicYearId: string | null;
}

/**
 * Seeder idempotente `SieePresetService` (COLOMBIA_MEN — Decreto 1290 de 2009).
 * Precarga:
 * - Escala numérica 1.00–5.00, mínima aprobatoria 3.00, redondeo HALF_UP (2 decimales).
 * - 4 niveles nacionales: Superior (4.60–5.00), Alto (4.00–4.59), Básico (3.00–3.99), Bajo (1.00–2.99).
 * - 4 periodos académicos de 25.00% con ventanas de digitación y nivelación (si el año no tiene periodos).
 * - Nivelaciones activas con `CAP_AT_MIN_PASSING` y `% máximo de inasistencia = 25%`.
 */
@Injectable()
export class SieePresetService {
  async seedColombiaMen(
    prisma: TenantPrismaClient,
    options?: {
      academicYearId?: string | null;
      gradingProfile?: GradingProfileCode;
      resetExistingScale?: boolean;
    },
  ): Promise<SeedColombiaMenResult> {
    const targetYear =
      (options?.academicYearId
        ? await prisma.academicYear.findFirst({
            where: { id: options.academicYearId, deletedAt: null },
          })
        : null) ??
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null, status: { in: ['VIGENTE', 'INSCRIPCION'] }, isClosed: false },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
      })) ??
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      }));

    const existingScale =
      (targetYear
        ? await prisma.gradingScaleConfig.findFirst({
            where: { academicYearId: targetYear.id },
            include: { performanceLevels: true },
          })
        : null) ??
      (await prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: { performanceLevels: true },
        orderBy: { createdAt: 'asc' },
      })) ??
      (await prisma.gradingScaleConfig.findFirst({
        include: { performanceLevels: true },
        orderBy: { createdAt: 'asc' },
      }));

    const evaluationModel =
      options?.gradingProfile === 'PARTIAL_SIMPLE'
        ? 'DIRECT_PERIOD_GRADE'
        : options?.gradingProfile === 'PERFORMANCE_ONLY'
          ? 'ACHIEVEMENT_INDICATORS'
          : 'WEIGHTED_COMPONENTS';

    let scaleId: string;
    let scaleCreated = false;
    let levelsCreated = 0;

    if (!existingScale) {
      const created = await prisma.gradingScaleConfig.create({
        data: {
          academicYearId: targetYear?.id ?? null,
          name: COLOMBIA_MEN_SIEE_DEFAULTS.scaleName,
          minScore: 1.0,
          maxScore: 5.0,
          passingScore: 3.0,
          decimalPlaces: 2,
          roundingMode: 'HALF_UP',
          evaluationModel,
          periodsCount: 4,
          maxAbsencePercent: 25.0,
          allowPartialWeights: false,
          enableBehaviorGrading: true,
          enablePeriodRecovery: true,
          periodRecoveryRule: 'CAP_AT_MIN_PASSING',
          showRecoveryBadgeOnReport: true,
          enableYearEndRecovery: true,
          maxFailedAreasToPromote: 2,
          isActive: true,
        },
      });
      scaleId = created.id;
      scaleCreated = true;

      for (const lvl of COLOMBIA_MEN_SIEE_DEFAULTS.levels) {
        await prisma.performanceLevel.create({
          data: {
            scaleConfigId: created.id,
            nationalLevel: lvl.nationalLevel,
            code: lvl.code,
            label: lvl.label,
            minScore: lvl.minScore,
            maxScore: lvl.maxScore,
            isPassing: lvl.isPassing,
            badgeColorHex: lvl.badgeColorHex,
            sortOrder: lvl.sortOrder,
          },
        });
        levelsCreated += 1;
      }
    } else {
      scaleId = existingScale.id;
      if (options?.resetExistingScale) {
        await prisma.gradingScaleConfig.update({
          where: { id: existingScale.id },
          data: {
            minScore: 1.0,
            maxScore: 5.0,
            passingScore: 3.0,
            decimalPlaces: 2,
            roundingMode: 'HALF_UP',
            evaluationModel,
            periodsCount: 4,
            maxAbsencePercent: 25.0,
            enablePeriodRecovery: true,
            periodRecoveryRule: 'CAP_AT_MIN_PASSING',
            showRecoveryBadgeOnReport: true,
            isActive: true,
          },
        });
      }

      // Asegurar los 4 niveles nacionales si la escala aún no los tiene
      if (existingScale.performanceLevels.length === 0) {
        for (const lvl of COLOMBIA_MEN_SIEE_DEFAULTS.levels) {
          await prisma.performanceLevel.create({
            data: {
              scaleConfigId: existingScale.id,
              nationalLevel: lvl.nationalLevel,
              code: lvl.code,
              label: lvl.label,
              minScore: lvl.minScore,
              maxScore: lvl.maxScore,
              isPassing: lvl.isPassing,
              badgeColorHex: lvl.badgeColorHex,
              sortOrder: lvl.sortOrder,
            },
          });
          levelsCreated += 1;
        }
      } else {
        // Rellenar nationalLevel si estaba vacío en registros previos
        for (const lvl of existingScale.performanceLevels) {
          if (!lvl.nationalLevel) {
            const match = COLOMBIA_MEN_SIEE_DEFAULTS.levels.find(
              (p) => p.code === lvl.code.toUpperCase(),
            );
            const fallback = !lvl.isPassing
              ? 'BAJO'
              : lvl.sortOrder <= 1
                ? 'SUPERIOR'
                : lvl.sortOrder === 2
                  ? 'ALTO'
                  : 'BASICO';
            await prisma.performanceLevel.update({
              where: { id: lvl.id },
              data: { nationalLevel: match?.nationalLevel ?? fallback },
            });
          }
        }
      }
    }

    let periodsCreated = 0;
    if (targetYear) {
      const existingPeriodsCount = await prisma.academicPeriod.count({
        where: { academicYearId: targetYear.id },
      });

      if (existingPeriodsCount === 0) {
        const pCount = 4;
        const totalMs = Math.max(
          1000 * 60 * 60 * 24 * pCount,
          targetYear.endsAt.getTime() - targetYear.startsAt.getTime(),
        );
        const sliceMs = Math.floor(totalMs / pCount);
        const now = new Date();

        for (let i = 0; i < pCount; i += 1) {
          const startsAt = new Date(targetYear.startsAt.getTime() + sliceMs * i);
          const endsAt =
            i === pCount - 1
              ? new Date(targetYear.endsAt.getTime())
              : new Date(targetYear.startsAt.getTime() + sliceMs * (i + 1) - 1000);
          let opensAt = new Date(startsAt.getTime());
          let closesAt = new Date(endsAt.getTime());
          if (i === 0) {
            if (now < opensAt) opensAt = new Date(now.getTime() - 60 * 60 * 1000);
            if (now > closesAt) closesAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
          }

          await prisma.academicPeriod.create({
            data: {
              academicYearId: targetYear.id,
              periodNumber: i + 1,
              code: `P${i + 1}`,
              name: `Periodo ${i + 1}`,
              weightPct: 25.0,
              startsAt,
              endsAt,
              gradeEntryOpensAt: opensAt,
              gradeEntryClosesAt: closesAt,
              recoveryOpensAt: opensAt,
              recoveryClosesAt: new Date(closesAt.getTime() + 7 * 24 * 60 * 60 * 1000),
              status: i === 0 ? 'OPEN' : 'UPCOMING',
            },
          });
          periodsCreated += 1;
        }
      }
    }

    return {
      scaleId,
      scaleCreated,
      levelsCreated,
      periodsCreated,
      academicYearId: targetYear?.id ?? null,
    };
  }
}
