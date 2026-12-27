import type {
  Prisma as TenantPrisma,
  PrismaClient as TenantPrismaClient,
} from '../../apps/backend/node_modules/@prisma/client-tenant';

const DEFAULT_PREESCOLAR_QUALITATIVE_SCALE = [
  {
    nationalLevel: 'SUPERIOR',
    code: 'SUPERIOR',
    shortCode: 'S',
    label: 'Alcanzado con Excelencia',
    description: 'Evidencia dominio sobresaliente y autónomo de la dimensión o desempeño.',
    colorHex: '#15803D',
    numericEquivalent: 4.8,
    isPassing: true,
    sortOrder: 1,
  },
  {
    nationalLevel: 'ALTO',
    code: 'ALTO',
    shortCode: 'A',
    label: 'Alcanzado',
    description: 'Alcanza satisfactoriamente los logros esperados para el periodo.',
    colorHex: '#1D4ED8',
    numericEquivalent: 4.25,
    isPassing: true,
    sortOrder: 2,
  },
  {
    nationalLevel: 'BASICO',
    code: 'BASICO',
    shortCode: 'B',
    label: 'En Proceso',
    description: 'Avanza progresivamente en el desarrollo de la habilidad con acompañamiento.',
    colorHex: '#D97706',
    numericEquivalent: 3.5,
    isPassing: true,
    sortOrder: 3,
  },
  {
    nationalLevel: 'BAJO',
    code: 'BAJO',
    shortCode: 'RA',
    label: 'Requiere Apoyo',
    description: 'Requiere estrategias pedagógicas de refuerzo y acompañamiento continuo.',
    colorHex: '#DC2626',
    numericEquivalent: 2.0,
    isPassing: false,
    sortOrder: 4,
  },
];

/**
 * Sincronización idempotente Fase 5B (Módulo 2 — PERFORMANCE_ONLY):
 * - Asegura configuraciones base por nivel educativo en `eva_siee_niveles`
 *   para la escala SIEE activa (Preescolar cualitativo + Primaria/Secundaria/Media/CLEI numéricos)
 *   sin sobrescribir personalizaciones previas del colegio.
 */
export async function syncTenantGradingPhase5B(tenantPrisma: TenantPrismaClient): Promise<void> {
  const activeScale =
    (await tenantPrisma.gradingScaleConfig.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })) ??
    (await tenantPrisma.gradingScaleConfig.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    }));

  if (!activeScale) return;

  const existing = await tenantPrisma.sieeLevelConfig.findMany({
    where: { scaleConfigId: activeScale.id },
    select: { educationLevel: true },
  });
  const existingSet = new Set(existing.map((e) => e.educationLevel));

  const defaults: Array<{
    educationLevel: string;
    evaluationMode: 'NUMERIC' | 'QUALITATIVE';
    showNumericScoreOnReport: boolean;
    qualitativeScaleJson?: TenantPrisma.InputJsonValue;
    narrativeTemplate?: string | null;
  }> = [
    {
      educationLevel: 'PREESCOLAR',
      evaluationMode: 'QUALITATIVE',
      showNumericScoreOnReport: false,
      qualitativeScaleJson:
        DEFAULT_PREESCOLAR_QUALITATIVE_SCALE as unknown as TenantPrisma.InputJsonValue,
      narrativeTemplate:
        'Valoración cualitativa de dimensiones del desarrollo infantil (Decreto 2247 de 1997).',
    },
    { educationLevel: 'BASICA_PRIMARIA', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
    { educationLevel: 'BASICA_SECUNDARIA', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
    { educationLevel: 'MEDIA', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
    { educationLevel: 'CLEI', evaluationMode: 'NUMERIC', showNumericScoreOnReport: true },
  ];

  for (const cfg of defaults) {
    if (!existingSet.has(cfg.educationLevel)) {
      await tenantPrisma.sieeLevelConfig.create({
        data: {
          scaleConfigId: activeScale.id,
          educationLevel: cfg.educationLevel,
          evaluationMode: cfg.evaluationMode,
          showNumericScoreOnReport: cfg.showNumericScoreOnReport,
          allowPerformanceWeights: false,
          qualitativeScaleJson: cfg.qualitativeScaleJson,
          narrativeTemplate: cfg.narrativeTemplate ?? null,
          isActive: true,
        },
      });
    }
  }
}
