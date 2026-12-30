import { randomUUID } from 'crypto';
import type { PrismaClient as TenantPrismaClient } from '@prisma/client-tenant';
import type { PeriodGradeSourceCode, TransferGradesStatusCode } from '@cincod/shared-types';

type RawQueryable = Pick<TenantPrismaClient, '$queryRaw' | '$executeRaw' | 'academicPeriod'>;

export interface EnrollmentTransferMetaRow {
  enrollmentId: string;
  isTransferStudent: boolean;
  entryPeriodNumber: number | null;
  transferGradesStatus: TransferGradesStatusCode;
  previousInstitution: string | null;
  observations: string | null;
}

export interface EnrollmentPeriodParticipationRow {
  academicPeriodId: string;
  isActiveInSchool: boolean;
  isExternalTransfer: boolean;
  originInstitution: string | null;
  notes: string | null;
}

export interface PeriodGradeSourceRow {
  enrollmentId: string;
  subjectId: string;
  academicPeriodId: string;
  gradeSource: PeriodGradeSourceCode;
  transferOriginNote: string | null;
}

/**
 * Devuelve el conjunto de `enrollmentId` que NO están chequeados / activos
 * en el colegio para el periodo seleccionado.
 *
 * Regla central transversal (aplica en asistencia, planillas docentes,
 * convivencia, actividades/evaluaciones en línea, listados PDF y boletines masivos):
 *   Un estudiante queda EXCLUIDO del periodo P si:
 *     - Tiene fila explícita en `est_matricula_periodos` con `is_active_in_school = 0`, O
 *     - No tiene fila explícita en `est_matricula_periodos`, pero su matrícula tiene
 *       `is_transfer_student = 1` y `entry_period_number > P.periodNumber`.
 *
 * Si el esquema aún no tuviera las columnas/tabla (entorno sin migrar), retorna Set vacío
 * sin romper el sistema.
 */
export async function getExcludedEnrollmentIdsForPeriod(
  prisma: RawQueryable,
  academicPeriodId: string,
  options?: { academicYearId?: string; periodNumber?: number },
): Promise<Set<string>> {
  let academicYearId = options?.academicYearId;
  let periodNumber = options?.periodNumber;

  if (!academicYearId || periodNumber === undefined) {
    const period = await prisma.academicPeriod.findUnique({
      where: { id: academicPeriodId },
      select: { academicYearId: true, periodNumber: true },
    });
    if (!period) return new Set<string>();
    academicYearId = period.academicYearId;
    periodNumber = period.periodNumber;
  }

  try {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT e.id
      FROM est_matriculas e
      LEFT JOIN est_matricula_periodos mp
        ON mp.enrollment_id = e.id AND mp.academic_period_id = ${academicPeriodId}
      WHERE e.academic_year_id = ${academicYearId}
        AND e.deleted_at IS NULL
        AND (
          mp.is_active_in_school = 0
          OR (
            mp.id IS NULL
            AND e.is_transfer_student = 1
            AND e.entry_period_number IS NOT NULL
            AND e.entry_period_number > ${periodNumber}
          )
        )
    `;
    return new Set(rows.map((r) => r.id));
  } catch {
    return new Set<string>();
  }
}

/**
 * Verifica si una matrícula específica está activa (chequeada) en el periodo dado.
 */
export async function isEnrollmentActiveInPeriod(
  prisma: RawQueryable,
  enrollmentId: string,
  academicPeriodId: string,
): Promise<boolean> {
  const period = await prisma.academicPeriod.findUnique({
    where: { id: academicPeriodId },
    select: { academicYearId: true, periodNumber: true },
  });
  if (!period) return true;

  try {
    const rows = await prisma.$queryRaw<
      Array<{
        is_transfer_student: number | boolean;
        entry_period_number: number | null;
        mp_active: number | boolean | null;
      }>
    >`
      SELECT
        e.is_transfer_student,
        e.entry_period_number,
        mp.is_active_in_school AS mp_active
      FROM est_matriculas e
      LEFT JOIN est_matricula_periodos mp
        ON mp.enrollment_id = e.id AND mp.academic_period_id = ${academicPeriodId}
      WHERE e.id = ${enrollmentId}
        AND e.deleted_at IS NULL
      LIMIT 1
    `;
    const row = rows[0];
    if (!row) return false;
    if (row.mp_active !== null && row.mp_active !== undefined) {
      return Boolean(Number(row.mp_active));
    }
    const isTransfer = Boolean(Number(row.is_transfer_student));
    if (isTransfer && row.entry_period_number !== null && row.entry_period_number > period.periodNumber) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

/**
 * Devuelve los `enrollmentId` excluidos para un conjunto de fechas en un año lectivo,
 * resolviendo el periodo académico al que corresponde una fecha (p. ej. toma de asistencia).
 */
export async function resolveAcademicPeriodIdForDate(
  prisma: RawQueryable,
  academicYearId: string,
  date: Date,
): Promise<{ id: string; periodNumber: number } | null> {
  const period = await prisma.academicPeriod.findFirst({
    where: {
      academicYearId,
      startsAt: { lte: date },
      endsAt: { gte: date },
    },
    select: { id: true, periodNumber: true },
    orderBy: { periodNumber: 'asc' },
  });
  return period ?? null;
}

/**
 * Devuelve el conjunto de claves `${enrollmentId}::${subjectId}` cuyas notas de periodo
 * tienen origen `TRANSFER` en `eva_calificaciones_periodo`, para evitar que un recálculo
 * masivo de planilla docente (PARTIAL_SIMPLE / PERFORMANCE_ONLY / INTEGRAL_5D) las sobrescriba.
 */
export async function getTransferProtectedGradeKeys(
  prisma: Pick<TenantPrismaClient, '$queryRaw'>,
  academicPeriodId: string,
  subjectId?: string,
): Promise<Set<string>> {
  try {
    const rows = subjectId
      ? await prisma.$queryRaw<Array<{ enrollment_id: string; subject_id: string }>>`
          SELECT enrollment_id, subject_id
          FROM eva_calificaciones_periodo
          WHERE academic_period_id = ${academicPeriodId}
            AND subject_id = ${subjectId}
            AND grade_source = 'TRANSFER'
        `
      : await prisma.$queryRaw<Array<{ enrollment_id: string; subject_id: string }>>`
          SELECT enrollment_id, subject_id
          FROM eva_calificaciones_periodo
          WHERE academic_period_id = ${academicPeriodId}
            AND grade_source = 'TRANSFER'
        `;
    return new Set(rows.map((r) => `${r.enrollment_id}::${r.subject_id}`));
  } catch {
    return new Set<string>();
  }
}

/**
 * Lee `grade_source` y `transfer_origin_note` de `eva_calificaciones_periodo` para una matrícula.
 */
export async function getPeriodGradeSourcesForEnrollment(
  prisma: Pick<TenantPrismaClient, '$queryRaw'>,
  enrollmentId: string,
): Promise<Map<string, PeriodGradeSourceRow>> {
  const map = new Map<string, PeriodGradeSourceRow>();
  try {
    const rows = await prisma.$queryRaw<
      Array<{
        enrollment_id: string;
        subject_id: string;
        academic_period_id: string;
        grade_source: string | null;
        transfer_origin_note: string | null;
      }>
    >`
      SELECT enrollment_id, subject_id, academic_period_id, grade_source, transfer_origin_note
      FROM eva_calificaciones_periodo
      WHERE enrollment_id = ${enrollmentId}
    `;
    for (const r of rows) {
      const src = (r.grade_source ?? 'TEACHER').toUpperCase();
      const normalized: PeriodGradeSourceCode =
        src === 'TRANSFER'
          ? 'TRANSFER'
          : src === 'HISTORICAL_IMPORT'
            ? 'HISTORICAL_IMPORT'
            : 'TEACHER';
      map.set(`${r.subject_id}::${r.academic_period_id}`, {
        enrollmentId: r.enrollment_id,
        subjectId: r.subject_id,
        academicPeriodId: r.academic_period_id,
        gradeSource: normalized,
        transferOriginNote: r.transfer_origin_note ?? null,
      });
    }
  } catch {
    // fallback silencioso si no existen columnas
  }
  return map;
}

/**
 * Lee los metadatos de traslado de una lista de matrículas.
 */
export async function getEnrollmentsTransferMetaMap(
  prisma: Pick<TenantPrismaClient, '$queryRaw'>,
  enrollmentIds: string[],
): Promise<Map<string, EnrollmentTransferMetaRow>> {
  const map = new Map<string, EnrollmentTransferMetaRow>();
  if (enrollmentIds.length === 0) return map;

  try {
    const placeholders = enrollmentIds.map(() => '?').join(', ');
    const rows = await (prisma as unknown as { $queryRawUnsafe: <T>(q: string, ...args: unknown[]) => Promise<T> }).$queryRawUnsafe<
      Array<{
        id: string;
        is_transfer_student: number | boolean;
        entry_period_number: number | null;
        transfer_grades_status: string | null;
        previous_institution: string | null;
        observations: string | null;
      }>
    >(
      `SELECT id, is_transfer_student, entry_period_number, transfer_grades_status, previous_institution, observations
       FROM est_matriculas
       WHERE id IN (${placeholders})`,
      ...enrollmentIds,
    );
    for (const r of rows) {
      const st = (r.transfer_grades_status ?? 'NOT_APPLICABLE').toUpperCase();
      const normalizedStatus: TransferGradesStatusCode =
        st === 'PENDING' || st === 'PARTIAL' || st === 'COMPLETED' ? st : 'NOT_APPLICABLE';
      map.set(r.id, {
        enrollmentId: r.id,
        isTransferStudent: Boolean(Number(r.is_transfer_student)),
        entryPeriodNumber: r.entry_period_number ?? null,
        transferGradesStatus: normalizedStatus,
        previousInstitution: r.previous_institution ?? null,
        observations: r.observations ?? null,
      });
    }
  } catch {
    // fallback silencioso
  }
  return map;
}

/**
 * Aplica al crear o actualizar una matrícula la bandera de traslado, su periodo de ingreso
 * y las exclusiones iniciales en `est_matricula_periodos` para todos los periodos < entryPeriodNumber.
 */
export async function syncInitialTransferEnrollmentConfig(
  prisma: RawQueryable,
  params: {
    enrollmentId: string;
    academicYearId: string;
    isTransferStudent: boolean;
    entryPeriodNumber: number | null;
    previousInstitution?: string | null;
    updatedById?: string | null;
  },
): Promise<void> {
  const entryPeriod = params.isTransferStudent ? (params.entryPeriodNumber ?? 1) : null;
  const status: TransferGradesStatusCode =
    params.isTransferStudent && entryPeriod !== null && entryPeriod > 1
      ? 'PENDING'
      : params.isTransferStudent
        ? 'COMPLETED'
        : 'NOT_APPLICABLE';

  try {
    await prisma.$executeRaw`
      UPDATE est_matriculas
      SET
        is_transfer_student = ${params.isTransferStudent ? 1 : 0},
        entry_period_number = ${entryPeriod},
        transfer_grades_status = ${status},
        updated_at = NOW(3)
      WHERE id = ${params.enrollmentId}
    `;

    const periods = await prisma.academicPeriod.findMany({
      where: { academicYearId: params.academicYearId },
      select: { id: true, periodNumber: true },
      orderBy: { periodNumber: 'asc' },
    });

    if (params.isTransferStudent && entryPeriod !== null) {
      for (const p of periods) {
        const isActiveInSchool = p.periodNumber >= entryPeriod;
        const isExternalTransfer = p.periodNumber < entryPeriod;
        const rowId = randomUUID();
        await prisma.$executeRaw`
          INSERT INTO est_matricula_periodos (
            id, enrollment_id, academic_period_id,
            is_active_in_school, is_external_transfer, origin_institution,
            updated_by_id, created_at, updated_at
          ) VALUES (
            ${rowId}, ${params.enrollmentId}, ${p.id},
            ${isActiveInSchool ? 1 : 0}, ${isExternalTransfer ? 1 : 0},
            ${isExternalTransfer ? (params.previousInstitution?.trim() || null) : null},
            ${params.updatedById ?? null}, NOW(3), NOW(3)
          )
          ON DUPLICATE KEY UPDATE
            is_active_in_school = VALUES(is_active_in_school),
            is_external_transfer = VALUES(is_external_transfer),
            origin_institution = VALUES(origin_institution),
            updated_by_id = VALUES(updated_by_id),
            updated_at = NOW(3)
        `;
      }
    }
  } catch {
    // tolerante si el entorno aún no tiene las columnas
  }
}

/**
 * Lee las filas explícitas de `est_matricula_periodos` para una matrícula.
 */
export async function getEnrollmentPeriodParticipations(
  prisma: Pick<TenantPrismaClient, '$queryRaw'>,
  enrollmentId: string,
): Promise<Map<string, EnrollmentPeriodParticipationRow>> {
  const map = new Map<string, EnrollmentPeriodParticipationRow>();
  try {
    const rows = await prisma.$queryRaw<
      Array<{
        academic_period_id: string;
        is_active_in_school: number | boolean;
        is_external_transfer: number | boolean;
        origin_institution: string | null;
        notes: string | null;
      }>
    >`
      SELECT academic_period_id, is_active_in_school, is_external_transfer, origin_institution, notes
      FROM est_matricula_periodos
      WHERE enrollment_id = ${enrollmentId}
    `;
    for (const r of rows) {
      map.set(r.academic_period_id, {
        academicPeriodId: r.academic_period_id,
        isActiveInSchool: Boolean(Number(r.is_active_in_school)),
        isExternalTransfer: Boolean(Number(r.is_external_transfer)),
        originInstitution: r.origin_institution ?? null,
        notes: r.notes ?? null,
      });
    }
  } catch {
    // fallback silencioso
  }
  return map;
}
