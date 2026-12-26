import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ErrorCode,
  getStudentConditionFromOrigin,
  resolveAcademicYearStatus,
} from '@cincod/shared-types';
import {
  compareSimatGroups,
  evaluatePublicAdmissionsWindow,
  formatAcademicGroupLabel,
  resolvePublicAdmissionsConfig,
} from '@cincod/shared-validation';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { computeSimatCompleteness } from '../enrollments/enrollments.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';

function hasPendingApplicableRequirements(
  educationLevel: string | null | undefined,
  checks: Array<{ requirement: { educationLevel: string } }>,
): boolean {
  if (!checks || checks.length === 0) return false;
  const normalizedLevel = (educationLevel || '').trim().toUpperCase();
  return checks.some(
    (chk) =>
      chk.requirement.educationLevel === normalizedLevel ||
      chk.requirement.educationLevel === 'TODOS',
  );
}

const LEVEL_ORDER: Array<{ key: string; label: string }> = [
  { key: 'PREESCOLAR', label: 'Preescolar' },
  { key: 'BASICA_PRIMARIA', label: 'Básica Primaria' },
  { key: 'BASICA_SECUNDARIA', label: 'Básica Secundaria' },
  { key: 'MEDIA', label: 'Educación Media' },
  { key: 'CLEI', label: 'CLEI (Adultos)' },
  { key: 'OTRO', label: 'Otros' },
];

@Injectable()
export class SchoolDashboardService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly abacService: AbacService,
  ) {}

  async getExecutiveDashboard(
    filters: { academicYearId?: string; campusId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar indicadores de esta sede educativa.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [
      schoolConfig,
      yearsRaw,
      campuses,
      activeTeachers,
      openPqrsCount,
      pendingRequests,
      studentsDirectory,
      tenantModules,
      accessConfig,
    ] = await Promise.all([
      prisma.schoolConfig.findFirst({
        select: {
          officialName: true,
          shortName: true,
          normativePresetCode: true,
          normativeRulesJson: true,
          calendarType: true,
        },
      }),
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: {
          id: true,
          yearCode: true,
          name: true,
          status: true,
          startsAt: true,
          endsAt: true,
          isCurrent: true,
          isClosed: true,
        },
      }),
      prisma.campus.findMany({
        where: {
          deletedAt: null,
          ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
        },
        orderBy: [{ isMain: 'desc' }, { isActive: 'desc' }, { name: 'asc' }],
        include: {
          coordinatorUser: {
            select: { firstName: true, lastName: true, email: true },
          },
        },
      }),
      prisma.teacherProfile.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          teacherAssignments: {
            where: { isActive: true },
            select: {
              id: true,
              weeklyHours: true,
              academicGroupId: true,
              subjectId: true,
              academicGroup: {
                select: { academicYearId: true, campusId: true, deletedAt: true },
              },
            },
          },
        },
      }),
      prisma.pqrsSubmission.count({ where: { status: 'OPEN' } }),
      prisma.publicRegistrationRequest.findMany({
        where: { status: 'PENDING' },
        select: { id: true, payloadJson: true },
      }),
      prisma.student.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          documentType: true,
          documentNumber: true,
          firstName: true,
          lastName: true,
          birthDate: true,
          biologicalSex: true,
          residenceAddress: true,
          residenceZone: true,
          stratum: true,
          epsName: true,
          bloodType: true,
          hasPiar: true,
          conflictVictim: true,
          _count: { select: { guardians: true } },
        },
      }),
      prisma.tenantModule.findMany({
        where: { moduleCode: { in: ['admissions', 'public_registration'] } },
        select: { moduleCode: true, isEnabled: true, settingsJson: true },
      }),
      prisma.accessConfig.findFirst({
        select: { allowPublicRegistration: true, approvalMode: true },
      }),
    ]);

    const years = yearsRaw.map((y) => ({
      ...y,
      status: resolveAcademicYearStatus(y),
    }));
    const pendingRegistrationsCount = pendingRequests.length;
    const waitlistedWebRequestsCount = pendingRequests.filter((req) => {
      const payload =
        req.payloadJson && typeof req.payloadJson === 'object'
          ? (req.payloadJson as Record<string, unknown>)
          : null;
      return Boolean(payload?.waitlisted);
    }).length;

    const admissionsMod = tenantModules.find((m) => m.moduleCode === 'admissions');
    const publicRegMod = tenantModules.find((m) => m.moduleCode === 'public_registration');
    const admissionsEnabled = Boolean(admissionsMod?.isEnabled);
    const publicRegistrationModuleEnabled = Boolean(publicRegMod?.isEnabled);
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const admissionsWindow = evaluatePublicAdmissionsWindow(admissionsConfig);

    const selectedYear =
      (filters.academicYearId ? years.find((y) => y.id === filters.academicYearId) : null) ??
      years.find((y) => y.status === 'VIGENTE' || y.isCurrent) ??
      years[0] ??
      null;

    const inscriptionYear =
      years
        .filter((y) => y.status === 'INSCRIPCION')
        .sort((a, b) => b.yearCode - a.yearCode)[0] ?? null;
    const admissionsTargetYear = inscriptionYear ?? selectedYear ?? null;

    const activeCampuses = campuses.filter((c) => c.isActive);
    const mainCampus = activeCampuses.find((c) => c.isMain) ?? activeCampuses[0] ?? null;

    const effectiveCampusWhere = filters.campusId
      ? { campusId: filters.campusId }
      : allowedCampuses !== null
        ? { campusId: { in: allowedCampuses } }
        : {};

    const [groups, enrollments, curriculumPlans, inactiveCatalogRows] = selectedYear
      ? await Promise.all([
          prisma.academicGroup.findMany({
            where: {
              deletedAt: null,
              academicYearId: selectedYear.id,
              ...effectiveCampusWhere,
            },
            include: {
              campus: { select: { id: true, code: true, name: true, isActive: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true, isActive: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  simatGradeCode: true,
                  educationLevel: true,
                  sortOrder: true,
                  isActive: true,
                },
              },
            },
          }),
          prisma.enrollment.findMany({
            where: {
              deletedAt: null,
              academicYearId: selectedYear.id,
              academicGroup: effectiveCampusWhere,
            },
            orderBy: { updatedAt: 'desc' },
            include: {
              student: {
                select: {
                  id: true,
                  firstName: true,
                  middleName: true,
                  lastName: true,
                  secondLastName: true,
                  biologicalSex: true,
                  hasPiar: true,
                  conflictVictim: true,
                  _count: { select: { guardians: true } },
                },
              },
              academicGroup: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  campusId: true,
                  campus: { select: { id: true, code: true, name: true } },
                  gradeLevel: { select: { id: true, name: true, educationLevel: true } },
                },
              },
              withdrawalCause: {
                select: { id: true, simpadeCode: true, category: true, name: true },
              },
              simpadeProfile: {
                select: { riskLevel: true, riskScore: true },
              },
              requirementChecks: {
                where: {
                  isSubmitted: false,
                  requirement: { isActive: true, deletedAt: null },
                },
                select: {
                  requirement: { select: { educationLevel: true } },
                },
              },
            },
          }),
          prisma.curriculumPlan.findMany({
            where: { academicYearId: selectedYear.id },
            select: { gradeLevelId: true, subjectId: true },
          }),
          prisma.groupCatalog.findMany({
            where: { isActive: false },
            select: { code: true },
          }),
        ])
      : [[], [], [], []];

    const inactiveCatalogSet = new Set(
      inactiveCatalogRows.map((c) => c.code.trim().toUpperCase()),
    );
    const activeGroups = groups
      .filter(
        (g) =>
          g.isActive &&
          g.campus.isActive &&
          g.shift.isActive &&
          g.gradeLevel.isActive &&
          !inactiveCatalogSet.has(g.code.trim().toUpperCase()),
      )
      .sort(compareSimatGroups);

    // 1. KPIs de Matrícula, Cupo y Retiros (solo MATRICULADO ocupa cupo en aca_grupos)
    const enrolledActive = enrollments.filter((e) => e.status === 'MATRICULADO').length;
    const enrolledInscrito = enrollments.filter((e) => e.status === 'INSCRITO').length;
    const enrolledTotalOccupying = enrolledActive;
    const promotedOrGraduated = enrollments.filter(
      (e) => e.status === 'PROMOVIDO' || e.status === 'GRADUADO',
    ).length;
    const withdrawnEnrollments = enrollments.filter((e) => e.status === 'RETIRADO');
    const withdrawnCount = withdrawnEnrollments.length;

    const dropoutBase = enrolledTotalOccupying + withdrawnCount;
    const dropoutRatePct =
      dropoutBase > 0 ? Math.round((withdrawnCount / dropoutBase) * 1000) / 10 : 0;

    const totalCapacity = activeGroups.reduce((acc, g) => acc + g.maxCapacity, 0);
    const totalEnrolledCounter = activeGroups.reduce((acc, g) => acc + g.enrolledCount, 0);
    const availableSeats = Math.max(0, totalCapacity - totalEnrolledCounter);
    const occupancyPct =
      totalCapacity > 0 ? Math.round((totalEnrolledCounter / totalCapacity) * 1000) / 10 : 0;

    // 2. Planta Docente y Carga del Año/Sede
    let totalTeacherWeeklyHours = 0;
    const activeTeacherIdsInScope = new Set<string>();
    const assignedGroupSubjects = new Set<string>();
    const teachersByCampus = new Map<string, Set<string>>();

    for (const teacher of activeTeachers) {
      for (const asg of teacher.teacherAssignments) {
        if (asg.academicGroup.deletedAt) continue;
        if (selectedYear && asg.academicGroup.academicYearId !== selectedYear.id) continue;
        if (filters.campusId && asg.academicGroup.campusId !== filters.campusId) continue;
        if (allowedCampuses !== null && !allowedCampuses.includes(asg.academicGroup.campusId)) {
          continue;
        }
        totalTeacherWeeklyHours += asg.weeklyHours;
        activeTeacherIdsInScope.add(teacher.id);
        assignedGroupSubjects.add(`${asg.academicGroupId}:${asg.subjectId}`);

        const cSet = teachersByCampus.get(asg.academicGroup.campusId) ?? new Set<string>();
        cSet.add(teacher.id);
        teachersByCampus.set(asg.academicGroup.campusId, cSet);
      }
    }

    const activeTeachersCount = activeTeachers.length;
    const studentTeacherRatio =
      activeTeachersCount > 0
        ? Math.round((enrolledTotalOccupying / activeTeachersCount) * 10) / 10
        : 0;

    // 3. SIMPADE Riesgo, PIAR, PAE, Transporte, Sexo biológico
    const activeEnrollmentsList = enrollments.filter(
      (e) => e.status === 'MATRICULADO' || e.status === 'INSCRITO',
    );
    const simpadeRisk = { low: 0, medium: 0, high: 0, critical: 0, highAndCritical: 0 };
    const enrollmentsBySex = { M: 0, F: 0, INTERSEX: 0, UNSPECIFIED: 0 };
    let piarEnrolledCount = 0;
    let paeBeneficiariesCount = 0;
    let transportBeneficiariesCount = 0;

    for (const enr of activeEnrollmentsList) {
      const sex = enr.student.biologicalSex as keyof typeof enrollmentsBySex;
      if (sex in enrollmentsBySex) enrollmentsBySex[sex] += 1;
      if (enr.student.hasPiar) piarEnrolledCount += 1;
      if (enr.receivesPae) paeBeneficiariesCount += 1;
      if (enr.usesSchoolTransport) transportBeneficiariesCount += 1;

      const lvl = enr.simpadeProfile?.riskLevel ?? 'LOW';
      if (lvl === 'LOW') simpadeRisk.low += 1;
      else if (lvl === 'MEDIUM') simpadeRisk.medium += 1;
      else if (lvl === 'HIGH') simpadeRisk.high += 1;
      else if (lvl === 'CRITICAL') simpadeRisk.critical += 1;
    }
    simpadeRisk.highAndCritical = simpadeRisk.high + simpadeRisk.critical;

    // 4. Retiros por Categoría y Causa SIMPADE
    const catMap = new Map<
      string,
      { category: string; count: number; causes: Map<string, { simpadeCode: string; name: string; count: number }> }
    >();
    const causeTotals = new Map<
      string,
      { simpadeCode: string; category: string; name: string; count: number }
    >();

    for (const w of withdrawnEnrollments) {
      const cat = w.withdrawalCause?.category ?? 'SIN_CLASIFICAR';
      const code = w.withdrawalCause?.simpadeCode ?? 'N/A';
      const name = w.withdrawalCause?.name ?? 'Sin causa especificada';

      const catEntry = catMap.get(cat) ?? { category: cat, count: 0, causes: new Map() };
      catEntry.count += 1;
      const cEntry = catEntry.causes.get(code) ?? { simpadeCode: code, name, count: 0 };
      cEntry.count += 1;
      catEntry.causes.set(code, cEntry);
      catMap.set(cat, catEntry);

      const tot = causeTotals.get(code) ?? { simpadeCode: code, category: cat, name, count: 0 };
      tot.count += 1;
      causeTotals.set(code, tot);
    }

    const withdrawalsByCategory = Array.from(catMap.values())
      .map((item) => ({
        category: item.category,
        count: item.count,
        pct: withdrawnCount > 0 ? Math.round((item.count / withdrawnCount) * 1000) / 10 : 0,
        causes: Array.from(item.causes.values()).sort((a, b) => b.count - a.count),
      }))
      .sort((a, b) => b.count - a.count);

    const topWithdrawalCause =
      Array.from(causeTotals.values()).sort((a, b) => b.count - a.count)[0] ?? null;

    // 5. Ocupación por Nivel Educativo
    const levelBuckets = new Map<
      string,
      { groupsCount: number; capacity: number; enrolled: number }
    >();
    for (const g of activeGroups) {
      const lvlKey = g.gradeLevel.educationLevel || 'OTRO';
      const b = levelBuckets.get(lvlKey) ?? { groupsCount: 0, capacity: 0, enrolled: 0 };
      b.groupsCount += 1;
      b.capacity += g.maxCapacity;
      b.enrolled += g.enrolledCount;
      levelBuckets.set(lvlKey, b);
    }

    const byEducationLevel = LEVEL_ORDER.map((def) => {
      const b = levelBuckets.get(def.key) ?? { groupsCount: 0, capacity: 0, enrolled: 0 };
      return {
        level: def.key,
        label: def.label,
        groupsCount: b.groupsCount,
        capacity: b.capacity,
        enrolled: b.enrolled,
        available: Math.max(0, b.capacity - b.enrolled),
        occupancyPct: b.capacity > 0 ? Math.round((b.enrolled / b.capacity) * 1000) / 10 : 0,
      };
    }).filter((row) => row.groupsCount > 0);

    // 6. Salud de Datos SIMAT y Cobertura Académica
    const rules = (schoolConfig?.normativeRulesJson ?? {}) as Record<string, unknown>;
    const simatEnabled =
      rules.simatInteroperability !== undefined
        ? Boolean(rules.simatInteroperability)
        : schoolConfig?.normativePresetCode === 'COLOMBIA_MEN';

    let completenessSum = 0;
    let studentsIncompleteSimatCount = 0;
    let studentsWithoutGuardianCount = 0;
    let totalPiarDirectoryCount = 0;

    for (const st of studentsDirectory) {
      const comp = computeSimatCompleteness(st, st._count.guardians, simatEnabled);
      completenessSum += comp.percent;
      if (comp.percent < 80) studentsIncompleteSimatCount += 1;
      if (st._count.guardians === 0) studentsWithoutGuardianCount += 1;
      if (st.hasPiar) totalPiarDirectoryCount += 1;
    }

    const avgSimatCompletenessPct =
      studentsDirectory.length > 0 ? Math.round(completenessSum / studentsDirectory.length) : 100;

    const groupsWithoutHomeroomCount = activeGroups.filter((g) => !g.homeroomTeacherId).length;
    const enrollmentsWithPendingRequirementsCount = activeEnrollmentsList.filter((enr) =>
      hasPendingApplicableRequirements(
        enr.academicGroup.gradeLevel.educationLevel,
        enr.requirementChecks,
      ),
    ).length;

    // 6.5 Resumen Ejecutivo de Inscripciones y Convocatoria Web (módulo admissions)
    let admissionsSummary = {
      enabled: admissionsEnabled,
      publicRegistrationModuleEnabled,
      allowPublicRegistration: Boolean(accessConfig?.allowPublicRegistration),
      window: admissionsWindow,
      allowCurrentYearTransfers: admissionsConfig.allowCurrentYearTransfers,
      requireEmailOtp: admissionsConfig.requireEmailOtp,
      quotaDisplayMode: admissionsConfig.quotaDisplayMode,
      targetYear: admissionsTargetYear
        ? {
            id: admissionsTargetYear.id,
            yearCode: admissionsTargetYear.yearCode,
            name: admissionsTargetYear.name,
            status: admissionsTargetYear.status,
          }
        : null,
      hasDedicatedInscriptionYear: Boolean(inscriptionYear),
      pendingWebRequests: pendingRegistrationsCount,
      waitlistedWebRequests: waitlistedWebRequestsCount,
      inscritoTotal: 0,
      inscritoNew: 0,
      inscritoReturning: 0,
      matriculadoTotal: 0,
      cancelledTotal: 0,
      conversionPct: 0,
      inscritoWithoutGuardian: 0,
      inscritoWithPendingRequirements: 0,
      targetYearCapacity: 0,
      targetYearEnrolled: 0,
      targetYearAvailableSeats: 0,
    };

    if (admissionsEnabled && admissionsTargetYear) {
      let targetEnrollments: Array<{
        status: string;
        originType: string;
        previousEnrollmentId: string | null;
        student: { _count: { guardians: number } };
        academicGroup: { gradeLevel: { educationLevel: string } };
        requirementChecks: Array<{ requirement: { educationLevel: string } }>;
      }> = [];
      let targetActiveGroups: Array<{ maxCapacity: number; enrolledCount: number }> = [];

      if (selectedYear && admissionsTargetYear.id === selectedYear.id) {
        targetEnrollments = enrollments;
        targetActiveGroups = activeGroups;
      } else {
        const [rawTargetGroups, rawTargetEnrollments] = await Promise.all([
          prisma.academicGroup.findMany({
            where: {
              deletedAt: null,
              academicYearId: admissionsTargetYear.id,
              ...effectiveCampusWhere,
            },
            select: {
              code: true,
              isActive: true,
              maxCapacity: true,
              enrolledCount: true,
              campus: { select: { isActive: true } },
              shift: { select: { isActive: true } },
              gradeLevel: { select: { isActive: true } },
            },
          }),
          prisma.enrollment.findMany({
            where: {
              deletedAt: null,
              academicYearId: admissionsTargetYear.id,
              academicGroup: effectiveCampusWhere,
              status: { in: ['INSCRITO', 'MATRICULADO', 'CANCELADO'] },
            },
            select: {
              status: true,
              originType: true,
              previousEnrollmentId: true,
              student: { select: { _count: { select: { guardians: true } } } },
              academicGroup: { select: { gradeLevel: { select: { educationLevel: true } } } },
              requirementChecks: {
                where: {
                  isSubmitted: false,
                  requirement: { isActive: true, deletedAt: null },
                },
                select: {
                  requirement: { select: { educationLevel: true } },
                },
              },
            },
          }),
        ]);

        targetActiveGroups = rawTargetGroups.filter(
          (g) =>
            g.isActive &&
            g.campus.isActive &&
            g.shift.isActive &&
            g.gradeLevel.isActive &&
            !inactiveCatalogSet.has(g.code.trim().toUpperCase()),
        );
        targetEnrollments = rawTargetEnrollments;
      }

      const inscritos = targetEnrollments.filter((e) => e.status === 'INSCRITO');
      const inscritoNew = inscritos.filter(
        (e) =>
          getStudentConditionFromOrigin(e.originType, Boolean(e.previousEnrollmentId)) === 'NUEVO',
      ).length;
      const inscritoReturning = inscritos.length - inscritoNew;
      const matriculadoTotal = targetEnrollments.filter((e) => e.status === 'MATRICULADO').length;
      const cancelledTotal = targetEnrollments.filter((e) => e.status === 'CANCELADO').length;
      const totalPipeline = inscritos.length + matriculadoTotal;
      const conversionPct =
        totalPipeline > 0 ? Math.round((matriculadoTotal / totalPipeline) * 1000) / 10 : 0;
      const inscritoWithoutGuardian = inscritos.filter((e) => e.student._count.guardians === 0).length;
      const inscritoWithPendingRequirements = inscritos.filter((e) =>
        hasPendingApplicableRequirements(
          e.academicGroup.gradeLevel.educationLevel,
          e.requirementChecks,
        ),
      ).length;
      const targetYearCapacity = targetActiveGroups.reduce((acc, g) => acc + g.maxCapacity, 0);
      const targetYearEnrolled = targetActiveGroups.reduce((acc, g) => acc + g.enrolledCount, 0);

      admissionsSummary = {
        ...admissionsSummary,
        inscritoTotal: inscritos.length,
        inscritoNew,
        inscritoReturning,
        matriculadoTotal,
        cancelledTotal,
        conversionPct,
        inscritoWithoutGuardian,
        inscritoWithPendingRequirements,
        targetYearCapacity,
        targetYearEnrolled,
        targetYearAvailableSeats: Math.max(0, targetYearCapacity - targetYearEnrolled),
      };
    }

    const groupsNearCapacity = activeGroups
      .map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        gradeName: g.gradeLevel.name,
        campusName: g.campus.name,
        shiftName: g.shift.name,
        enrolledCount: g.enrolledCount,
        maxCapacity: g.maxCapacity,
        availableSeats: Math.max(0, g.maxCapacity - g.enrolledCount),
        occupancyPct:
          g.maxCapacity > 0 ? Math.round((g.enrolledCount / g.maxCapacity) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.occupancyPct - a.occupancyPct)
      .slice(0, 5);

    // Asignaturas de malla curricular sin carga docente en los grupos activos del año
    const subjectsByGrade = new Map<string, string[]>();
    for (const plan of curriculumPlans) {
      const arr = subjectsByGrade.get(plan.gradeLevelId) ?? [];
      arr.push(plan.subjectId);
      subjectsByGrade.set(plan.gradeLevelId, arr);
    }

    let unassignedCurriculumCount = 0;
    for (const g of activeGroups) {
      const gradeSubjects = subjectsByGrade.get(g.gradeLevelId) ?? [];
      for (const subjectId of gradeSubjects) {
        if (!assignedGroupSubjects.has(`${g.id}:${subjectId}`)) {
          unassignedCurriculumCount += 1;
        }
      }
    }

    // 7. Actividad reciente y alertas SIMPADE Alto/Crítico
    const recentEnrollments = enrollments.slice(0, 6).map((e) => ({
      id: e.id,
      enrollmentCode: e.enrollmentCode,
      studentName: [e.student.firstName, e.student.middleName, e.student.lastName, e.student.secondLastName]
        .filter(Boolean)
        .join(' '),
      groupName: formatAcademicGroupLabel(e.academicGroup),
      gradeName: e.academicGroup.gradeLevel.name,
      campusName: e.academicGroup.campus.name,
      status: e.status,
      riskLevel: e.simpadeProfile?.riskLevel ?? 'LOW',
      enrolledAt: e.enrolledAt.toISOString(),
      withdrawnAt: e.withdrawnAt ? e.withdrawnAt.toISOString() : null,
      withdrawalCauseName: e.withdrawalCause?.name ?? null,
    }));

    const highRiskAlerts = activeEnrollmentsList
      .filter(
        (e) =>
          e.simpadeProfile?.riskLevel === 'HIGH' || e.simpadeProfile?.riskLevel === 'CRITICAL',
      )
      .sort((a, b) => Number(b.simpadeProfile?.riskScore ?? 0) - Number(a.simpadeProfile?.riskScore ?? 0))
      .slice(0, 5)
      .map((e) => ({
        id: e.id,
        enrollmentCode: e.enrollmentCode,
        studentName: [e.student.firstName, e.student.lastName].filter(Boolean).join(' '),
        groupName: formatAcademicGroupLabel(e.academicGroup),
        campusName: e.academicGroup.campus.name,
        riskLevel: e.simpadeProfile!.riskLevel,
        riskScore: Number(e.simpadeProfile!.riskScore),
      }));

    // 8. Consolidado Ejecutivo por Sede (DataTable — solo sedes activas)
    const campusesInTable = filters.campusId
      ? activeCampuses.filter((c) => c.id === filters.campusId)
      : activeCampuses;

    const campusesWithGroupsSet = new Set(activeGroups.map((g) => g.campusId));

    const campusSummary = campusesInTable.map((c) => {
      const cGroups = activeGroups.filter((g) => g.campusId === c.id);
      const cCap = cGroups.reduce((a, g) => a + g.maxCapacity, 0);
      const cEnr = cGroups.reduce((a, g) => a + g.enrolledCount, 0);
      const cEnrollments = enrollments.filter((e) => e.academicGroup.campusId === c.id);
      const cWithdrawn = cEnrollments.filter((e) => e.status === 'RETIRADO').length;
      const cHighRisk = cEnrollments.filter(
        (e) =>
          (e.status === 'MATRICULADO' || e.status === 'INSCRITO') &&
          (e.simpadeProfile?.riskLevel === 'HIGH' || e.simpadeProfile?.riskLevel === 'CRITICAL'),
      ).length;

      return {
        id: c.id,
        code: c.code,
        name: c.name,
        isMain: c.isMain,
        isActive: c.isActive,
        zoneType: c.zoneType ?? 'URBANA',
        coordinatorName: c.coordinatorUser
          ? `${c.coordinatorUser.firstName} ${c.coordinatorUser.lastName}`.trim()
          : null,
        groupsCount: cGroups.length,
        maxCapacity: cCap,
        enrolledCount: cEnr,
        availableSeats: Math.max(0, cCap - cEnr),
        occupancyPct: cCap > 0 ? Math.round((cEnr / cCap) * 1000) / 10 : 0,
        withdrawnCount: cWithdrawn,
        highRiskCount: cHighRisk,
        teachersAssignedCount: teachersByCampus.get(c.id)?.size ?? 0,
      };
    });

    return {
      context: {
        schoolName: schoolConfig?.officialName ?? 'Institución Educativa',
        shortName: schoolConfig?.shortName ?? 'Colegio',
        normativePresetCode: schoolConfig?.normativePresetCode ?? 'COLOMBIA_MEN',
        calendarType: schoolConfig?.calendarType ?? 'CALENDAR_A',
        selectedYear,
        availableYears: years,
        availableCampuses: activeCampuses.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          isMain: c.isMain,
        })),
        selectedCampusId: filters.campusId ?? null,
        generatedAt: new Date().toISOString(),
      },
      kpis: {
        enrolledActive,
        enrolledInscrito,
        enrolledTotalOccupying,
        promotedOrGraduated,
        withdrawnCount,
        dropoutRatePct,
        topWithdrawalCause,
        totalCapacity,
        availableSeats,
        occupancyPct,
        activeGroupsCount: activeGroups.length,
        activeCampusesCount: activeCampuses.length,
        totalCampusesCount: campuses.length,
        campusesWithGroupsCount: campusesWithGroupsSet.size,
        mainCampus: mainCampus
          ? { id: mainCampus.id, code: mainCampus.code, name: mainCampus.name }
          : null,
        activeTeachersCount,
        teachersWithLoadInScope: activeTeacherIdsInScope.size,
        totalTeacherWeeklyHours,
        studentTeacherRatio,
        totalStudentsDirectory: studentsDirectory.length,
        piarEnrolledCount,
        totalPiarDirectoryCount,
        paeBeneficiariesCount,
        transportBeneficiariesCount,
        simpadeRisk,
        pendingOperations: {
          openPqrs: openPqrsCount,
          pendingRegistrations: pendingRegistrationsCount,
          totalPending: openPqrsCount + pendingRegistrationsCount,
        },
      },
      charts: {
        byEducationLevel,
        withdrawalsByCategory,
        enrollmentsBySex,
      },
      health: {
        simatEnabled,
        avgSimatCompletenessPct,
        studentsIncompleteSimatCount,
        studentsWithoutGuardianCount,
        enrollmentsWithPendingRequirementsCount,
        groupsWithoutHomeroomCount,
        unassignedCurriculumCount,
        groupsNearCapacity,
      },
      admissions: admissionsSummary,
      recentActivity: {
        recentEnrollments,
        highRiskAlerts,
      },
      campusSummary,
    };
  }
}
