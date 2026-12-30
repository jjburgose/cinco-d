import { Injectable } from '@nestjs/common';
import {
  ANNUAL_EXAM_MODE_LABELS,
  BUILTIN_DOCUMENT_LAYOUTS,
  ENROLLMENT_PROFILE_CATALOG,
  GRADING_PROFILE_CATALOG,
  LESSON_PLAN_APPROVAL_MODE_LABELS,
  LEVEL_EVALUATION_MODE_LABELS,
  PERIOD_RECOVERY_RULE_LABELS,
  UNIFIED_CERTIFICATE_LAYOUTS,
  formatPromotionRuleSummary,
  resolveAcademicYearStatus,
  type EnrollmentProfileCode,
  type GradingProfileCode,
} from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatShifts,
  evaluatePublicAdmissionsWindow,
  resolveInstitutionalSettings,
  resolvePublicAdmissionsConfig,
} from '@cincod/shared-validation';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';

function toNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export type ConfigBlockStatus = 'READY' | 'WARNING' | 'INFO';

@Injectable()
export class SchoolConfigSummaryService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly masterPrisma: MasterPrismaService,
  ) {}

  async getConfigurationSummary() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenantCtx = this.tenantContextStorage.getTenantOrThrow();

    const [
      schoolConfig,
      accessConfig,
      smtpConfig,
      yearsRaw,
      campuses,
      shiftsRaw,
      gradesRaw,
      groupCatalogCount,
      areasRaw,
      subjectsCount,
    ] = await Promise.all([
      prisma.schoolConfig.findFirst({
        include: {
          rectorUser: { select: { id: true, firstName: true, lastName: true, email: true } },
          secretaryUser: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.accessConfig.findFirst(),
      prisma.tenantSmtpConfig.findFirst({ where: { configKey: 'DEFAULT' } }),
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        include: {
          periods: {
            orderBy: { periodNumber: 'asc' },
            select: { id: true, periodNumber: true, code: true, name: true, status: true, weightPct: true },
          },
        },
        orderBy: { yearCode: 'desc' },
      }),
      prisma.campus.findMany({
        where: { deletedAt: null, isActive: true },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true, isMain: true, address: true },
      }),
      prisma.shift.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, simatCode: true },
      }),
      prisma.gradeLevel.findMany({
        where: { deletedAt: null, isActive: true },
        select: {
          id: true,
          code: true,
          name: true,
          educationLevel: true,
          simatGradeCode: true,
          sortOrder: true,
        },
      }),
      prisma.groupCatalog.count({ where: { isActive: true } }),
      prisma.area.findMany({
        where: { deletedAt: null },
        select: { id: true, isMandatory: true },
      }),
      prisma.subject.count({ where: { deletedAt: null, isActive: true } }),
    ]);

    const [
      activeTeachersCount,
      requirementsRaw,
      signatoriesRaw,
      activeScale,
      templateSelection,
      docTemplateConfigs,
      tenantModules,
      tenantReports,
      landingModules,
    ] = await Promise.all([
      prisma.teacherProfile.count({ where: { deletedAt: null, isActive: true } }),
      prisma.enrollmentRequirement.findMany({
        where: { deletedAt: null, isActive: true },
        select: { id: true, educationLevel: true, showOnPublicPortal: true },
      }),
      prisma.documentSignatory.findMany({
        where: { isActive: true },
        select: {
          id: true,
          category: true,
          fullName: true,
          roleTitle: true,
          signatureFileId: true,
        },
        orderBy: { sortOrder: 'asc' },
      }),
      prisma.gradingScaleConfig.findFirst({
        where: { isActive: true },
        include: {
          performanceLevels: { orderBy: { sortOrder: 'asc' } },
          levelConfigs: { where: { isActive: true } },
          evaluationComponents: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.tenantTemplateSelection.findFirst({ where: { isActive: true } }),
      prisma.documentTemplateConfig.findMany({ where: { isActive: true } }),
      prisma.tenantModule.findMany({ orderBy: { moduleCode: 'asc' } }),
      prisma.tenantReportConfig.findMany(),
      prisma.landingModule.findMany({ orderBy: { sortOrder: 'asc' } }),
    ]);

    const [masterTenant, masterReportCount, masterSmtpGlobal] = await Promise.all([
      this.masterPrisma.tenant.findUnique({
        where: { id: tenantCtx.id },
        select: {
          id: true,
          slug: true,
          subscriptionPlan: true,
          maxStudents: true,
          storageQuotaMb: true,
          customDomain: true,
          gradingProfile: true,
          allowAttendance: true,
          allowBehaviorModule: true,
          allowPiarAdjustments: true,
          allowQualitativeLevels: true,
          allowLessonPlans: true,
          allowOnlineAssessments: true,
          moduleEntitlements: {
            where: { isAllowed: true },
            select: { module: { select: { code: true, name: true } } },
          },
        },
      }),
      this.masterPrisma.globalReport.count({ where: { isActive: true } }),
      this.masterPrisma.platformSmtpConfig.findFirst({
        where: { configKey: 'DEFAULT' },
        select: {
          isEnabled: true,
          authMethod: true,
          host: true,
          fromName: true,
          fromEmail: true,
          oauthConnectedEmail: true,
        },
      }),
    ]);

    // Leer enrollment_profile en maestro con query raw tolerante
    let enrollmentProfile: EnrollmentProfileCode = 'BASIC';
    try {
      const rows = await this.masterPrisma.$queryRaw<Array<{ enrollment_profile: string | null }>>`
        SELECT enrollment_profile FROM ten_colegios WHERE id = ${tenantCtx.id} LIMIT 1
      `;
      if ((rows[0]?.enrollment_profile ?? '').trim().toUpperCase() === 'COMPLETE') {
        enrollmentProfile = 'COMPLETE';
      }
    } catch {
      enrollmentProfile = 'BASIC';
    }

    const settings = resolveInstitutionalSettings(
      schoolConfig?.normativeRulesJson,
      schoolConfig?.normativePresetCode,
    );
    const publicAdmissions = resolvePublicAdmissionsConfig(schoolConfig?.normativeRulesJson);
    const publicAdmissionsWindow = evaluatePublicAdmissionsWindow(publicAdmissions);

    const shifts = [...shiftsRaw].sort(compareSimatShifts);
    const grades = [...gradesRaw].sort(compareSimatGrades);
    const activeEducationLevels = Array.from(new Set(grades.map((g) => g.educationLevel)));

    const currentYear =
      yearsRaw.find((y) => resolveAcademicYearStatus(y) === 'VIGENTE') ??
      yearsRaw.find((y) => y.isCurrent) ??
      yearsRaw[0] ??
      null;
    const inscriptionYear =
      yearsRaw.find((y) => resolveAcademicYearStatus(y) === 'INSCRIPCION') ?? null;
    const referenceYear = currentYear ?? inscriptionYear;

    // Métricas dependientes del año de referencia (grupos, malla, carga, coordinadores)
    const [groupsInRefYear, curriculumInRefYear, assignmentsInRefYear, coordinatorsInRefYear] =
      referenceYear
        ? await Promise.all([
            prisma.academicGroup.findMany({
              where: { academicYearId: referenceYear.id, deletedAt: null, isActive: true },
              select: { id: true, maxCapacity: true, enrolledCount: true },
            }),
            prisma.curriculumPlan.findMany({
              where: { academicYearId: referenceYear.id },
              select: { id: true, gradeLevelId: true },
            }),
            prisma.teacherAssignment.count({
              where: {
                isActive: true,
                academicGroup: { academicYearId: referenceYear.id, deletedAt: null },
              },
            }),
            prisma.groupCoordinatorAssignment.count({
              where: { academicYearId: referenceYear.id, isActive: true },
            }),
          ])
        : [[], [], 0, 0];

    const totalCapacity = groupsInRefYear.reduce((acc, g) => acc + g.maxCapacity, 0);
    const totalEnrolled = groupsInRefYear.reduce((acc, g) => acc + g.enrolledCount, 0);
    const gradesWithCurriculumCount = new Set(curriculumInRefYear.map((c) => c.gradeLevelId)).size;

    // -------------------------------------------------------------------------
    // BLOQUE 1: IDENTIDAD INSTITUCIONAL, NORMATIVA Y GOBIERNO DIRECTIVO
    // -------------------------------------------------------------------------
    const rectorName = schoolConfig?.rectorUser
      ? `${schoolConfig.rectorUser.firstName} ${schoolConfig.rectorUser.lastName}`.trim()
      : schoolConfig?.rectorName?.trim() || null;
    const secretaryName = schoolConfig?.secretaryUser
      ? `${schoolConfig.secretaryUser.firstName} ${schoolConfig.secretaryUser.lastName}`.trim()
      : schoolConfig?.secretaryName?.trim() || null;
    const signatoriesWithImage = signatoriesRaw.filter((s) => Boolean(s.signatureFileId)).length;

    const identityWarnings: string[] = [];
    if (!schoolConfig?.daneCode) identityWarnings.push('Falta código DANE');
    if (!schoolConfig?.nit) identityWarnings.push('Falta NIT institucional');
    if (!schoolConfig?.approvalResolution) identityWarnings.push('Falta resolución de aprobación');
    if (!rectorName) identityWarnings.push('Falta asignar Rector(a)');
    if (!schoolConfig?.logoFileId) identityWarnings.push('Falta cargar el escudo principal');
    if (signatoriesWithImage === 0) identityWarnings.push('Sin firmas digitales cargadas');

    // -------------------------------------------------------------------------
    // BLOQUE 2: AÑOS LECTIVOS Y ESTRUCTURA ACADÉMICA BASE
    // -------------------------------------------------------------------------
    const structureWarnings: string[] = [];
    if (!currentYear) structureWarnings.push('No hay año lectivo en estado VIGENTE');
    if (campuses.length === 0) structureWarnings.push('Sin sedes activas');
    if (shifts.length === 0) structureWarnings.push('Sin jornadas activas');
    if (grades.length === 0) structureWarnings.push('Sin grados activos');
    if (groupsInRefYear.length === 0) structureWarnings.push('Sin grupos ofertados en el año activo');
    if (currentYear && currentYear.periods.length === 0) {
      structureWarnings.push(`El año ${currentYear.yearCode} no tiene periodos académicos generados`);
    }

    // -------------------------------------------------------------------------
    // BLOQUE 3: PLAN DE ESTUDIOS Y PLANTA ACADÉMICA
    // -------------------------------------------------------------------------
    const curriculumWarnings: string[] = [];
    if (areasRaw.length === 0) curriculumWarnings.push('Sin áreas académicas');
    if (subjectsCount === 0) curriculumWarnings.push('Sin asignaturas activas');
    if (curriculumInRefYear.length === 0) curriculumWarnings.push('Sin malla curricular registrada');
    else if (grades.length > 0 && gradesWithCurriculumCount < grades.length) {
      curriculumWarnings.push(
        `Malla cubre ${gradesWithCurriculumCount} de ${grades.length} grados activos`,
      );
    }
    if (activeTeachersCount === 0) curriculumWarnings.push('Sin docentes activos');
    if (assignmentsInRefYear === 0) curriculumWarnings.push('Sin carga académica asignada');

    // -------------------------------------------------------------------------
    // BLOQUE 4: EVALUACIÓN SIEE, ESCALA 5D Y PROMOCIÓN
    // -------------------------------------------------------------------------
    const gradingProfileCode: GradingProfileCode =
      (masterTenant?.gradingProfile as GradingProfileCode | undefined) ?? 'PERFORMANCE_ONLY';
    const gradingProfileMeta =
      GRADING_PROFILE_CATALOG.find((p) => p.code === gradingProfileCode) ??
      GRADING_PROFILE_CATALOG[1];

    const evaluationWarnings: string[] = [];
    if (!activeScale) evaluationWarnings.push('Sin escala de calificación 5D activa');
    else if (activeScale.performanceLevels.length < 2) {
      evaluationWarnings.push('Niveles de desempeño SIEE incompletos');
    }

    // -------------------------------------------------------------------------
    // BLOQUE 5: INSCRIPCIONES, MATRÍCULAS, ASISTENCIA Y SIMAT/SIMPADE
    // -------------------------------------------------------------------------
    const enrollmentProfileMeta =
      ENROLLMENT_PROFILE_CATALOG.find((p) => p.code === enrollmentProfile) ??
      ENROLLMENT_PROFILE_CATALOG[0];
    const admissionsWarnings: string[] = [];
    if (requirementsRaw.length === 0) admissionsWarnings.push('Sin requisitos de matrícula definidos');

    // -------------------------------------------------------------------------
    // BLOQUE 6: FORMATOS DOCUMENTALES PDF E INFORMES
    // -------------------------------------------------------------------------
    const resolveLayoutLabel = (layoutCode: string | null | undefined): string => {
      if (!layoutCode) return 'Predeterminado';
      const certMatch = UNIFIED_CERTIFICATE_LAYOUTS.find((c) => c.code === layoutCode);
      if (certMatch) return certMatch.name;
      const builtIn = BUILTIN_DOCUMENT_LAYOUTS.find((b) => b.code === layoutCode);
      return builtIn?.name ?? layoutCode;
    };

    const findFormatLayout = (docKind: string, level: string) => {
      const exact = docTemplateConfigs.find(
        (d) => d.documentKind === docKind && d.educationLevel === level,
      );
      if (exact) return resolveLayoutLabel(exact.layoutCode);
      const fallback = docTemplateConfigs.find(
        (d) => d.documentKind === docKind && d.educationLevel === 'ALL',
      );
      return fallback ? resolveLayoutLabel(fallback.layoutCode) : 'Predeterminado';
    };

    const disabledReportsCount = tenantReports.filter((r) => !r.isEnabled).length;
    const enabledReportsCount = Math.max(0, masterReportCount - disabledReportsCount);
    const pdfWarnings: string[] = [];
    if (!templateSelection) pdfWarnings.push('Sin paquete de plantillas seleccionado');

    // -------------------------------------------------------------------------
    // BLOQUE 7: CORREO SMTP, ACCESO, SEGURIDAD, MÓDULOS Y PORTAL WEB
    // -------------------------------------------------------------------------
    const usesOwnSmtp = Boolean(smtpConfig?.useCustomSmtp);
    const smtpStatusLabel = usesOwnSmtp
      ? smtpConfig?.authMethod === 'GOOGLE_OAUTH2'
        ? smtpConfig.oauthConnectedEmail
          ? `Google OAuth 2.0 propio (${smtpConfig.oauthConnectedEmail})`
          : 'Google OAuth 2.0 propio (pendiente conectar)'
        : smtpConfig?.host
          ? `SMTP propio (${smtpConfig.host}:${smtpConfig.port})`
          : 'SMTP propio sin servidor'
      : masterSmtpGlobal?.isEnabled
        ? `Respaldo global de plataforma (${masterSmtpGlobal.fromEmail})`
        : 'Respaldo local (.env)';

    const allowedModuleCodes = new Set(
      (masterTenant?.moduleEntitlements ?? []).map((e) => e.module.code),
    );
    const modulesSummary = tenantModules.map((m) => ({
      code: m.moduleCode,
      name: m.name,
      isEnabled: m.isEnabled,
      allowedByPlan: allowedModuleCodes.size === 0 || allowedModuleCodes.has(m.moduleCode),
    }));
    const activeModulesCount = modulesSummary.filter((m) => m.isEnabled && m.allowedByPlan).length;
    const enabledLandingSections = landingModules.filter((m) => m.isEnabled);

    const infraWarnings: string[] = [];
    if (
      usesOwnSmtp &&
      smtpConfig?.authMethod === 'GOOGLE_OAUTH2' &&
      !smtpConfig.oauthConnectedEmail
    ) {
      infraWarnings.push('SMTP propio Google OAuth 2.0 pendiente de autorización');
    }

    // Salud global ponderada (bloques 1..6 críticos + bloque 7)
    const blockStatuses: Array<{ id: string; status: ConfigBlockStatus; warningsCount: number }> = [
      {
        id: 'IDENTITY',
        status: identityWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: identityWarnings.length,
      },
      {
        id: 'STRUCTURE',
        status: structureWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: structureWarnings.length,
      },
      {
        id: 'CURRICULUM',
        status: curriculumWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: curriculumWarnings.length,
      },
      {
        id: 'EVALUATION',
        status: evaluationWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: evaluationWarnings.length,
      },
      {
        id: 'ADMISSIONS',
        status: admissionsWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: admissionsWarnings.length,
      },
      {
        id: 'DOCUMENTS',
        status: pdfWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: pdfWarnings.length,
      },
      {
        id: 'INFRASTRUCTURE',
        status: infraWarnings.length === 0 ? 'READY' : 'WARNING',
        warningsCount: infraWarnings.length,
      },
    ];

    const readyBlocksCount = blockStatuses.filter((b) => b.status === 'READY').length;
    const totalWarningsCount = blockStatuses.reduce((acc, b) => acc + b.warningsCount, 0);
    const overallPercent = Math.round((readyBlocksCount / blockStatuses.length) * 100);

    return {
      generatedAt: new Date().toISOString(),
      tenant: {
        slug: tenantCtx.slug,
        subdomain: tenantCtx.subdomain,
        customDomain: masterTenant?.customDomain ?? null,
        subscriptionPlan: masterTenant?.subscriptionPlan ?? 'STANDARD',
        maxStudents: masterTenant?.maxStudents ?? 1500,
        storageQuotaMb: masterTenant?.storageQuotaMb ?? 10240,
      },
      overview: {
        overallPercent,
        readyBlocksCount,
        totalBlocksCount: blockStatuses.length,
        totalWarningsCount,
      },
      blocks: {
        // 1. IDENTIDAD INSTITUCIONAL Y GOBIERNO (MÁS IMPORTANTE)
        identity: {
          priority: 1,
          status: blockStatuses[0].status,
          warnings: identityWarnings,
          officialName: schoolConfig?.officialName ?? tenantCtx.name,
          shortName: schoolConfig?.shortName ?? tenantCtx.name,
          daneCode: schoolConfig?.daneCode ?? null,
          nit: schoolConfig?.nit ?? null,
          approvalResolution: schoolConfig?.approvalResolution ?? null,
          icfesCode: schoolConfig?.icfesCode ?? null,
          calendarType: schoolConfig?.calendarType ?? 'CALENDAR_A',
          normativePresetCode: schoolConfig?.normativePresetCode ?? 'COLOMBIA_MEN',
          cityName: schoolConfig?.cityName ?? null,
          departmentName: schoolConfig?.departmentName ?? null,
          address: schoolConfig?.address ?? null,
          phone: schoolConfig?.phone ?? null,
          publicEmail: schoolConfig?.publicEmail ?? null,
          rectorName,
          secretaryName,
          hasPrimaryLogo: Boolean(schoolConfig?.logoFileId),
          hasSecondaryLogo: Boolean(templateSelection?.secondaryLogoFileId),
          activeSignatoriesCount: signatoriesRaw.length,
          signatoriesWithImageCount: signatoriesWithImage,
        },
        // 2. AÑOS LECTIVOS Y ESTRUCTURA ACADÉMICA BASE
        structure: {
          priority: 2,
          status: blockStatuses[1].status,
          warnings: structureWarnings,
          totalYearsCount: yearsRaw.length,
          currentYear: currentYear
            ? {
                id: currentYear.id,
                yearCode: currentYear.yearCode,
                name: currentYear.name,
                status: resolveAcademicYearStatus(currentYear),
                periodsCount: currentYear.periods.length,
                openPeriodsCount: currentYear.periods.filter((p) => p.status === 'OPEN').length,
                closedPeriodsCount: currentYear.periods.filter((p) => p.status === 'CLOSED').length,
              }
            : null,
          inscriptionYear: inscriptionYear
            ? {
                id: inscriptionYear.id,
                yearCode: inscriptionYear.yearCode,
                name: inscriptionYear.name,
              }
            : null,
          campusesCount: campuses.length,
          mainCampusName: campuses.find((c) => c.isMain)?.name ?? campuses[0]?.name ?? null,
          shiftsCount: shifts.length,
          shiftNames: shifts.map((s) => s.name),
          gradesCount: grades.length,
          educationLevels: activeEducationLevels,
          groupCatalogCount,
          groupsCountInRefYear: groupsInRefYear.length,
          totalCapacityInRefYear: totalCapacity,
          totalEnrolledInRefYear: totalEnrolled,
          occupancyPct:
            totalCapacity > 0 ? Math.round((totalEnrolled / totalCapacity) * 100) : 0,
        },
        // 3. PLAN DE ESTUDIOS Y PLANTA ACADÉMICA
        curriculum: {
          priority: 3,
          status: blockStatuses[2].status,
          warnings: curriculumWarnings,
          referenceYearCode: referenceYear?.yearCode ?? null,
          areasCount: areasRaw.length,
          mandatoryAreasCount: areasRaw.filter((a) => a.isMandatory).length,
          subjectsCount,
          curriculumItemsCount: curriculumInRefYear.length,
          gradesWithCurriculumCount,
          totalActiveGradesCount: grades.length,
          activeTeachersCount,
          activeTeachingLoadsCount: assignmentsInRefYear,
          activeCoordinatorsCount: coordinatorsInRefYear,
        },
        // 4. SISTEMA DE EVALUACIÓN SIEE, ESCALA 5D Y PROMOCIÓN
        evaluation: {
          priority: 4,
          status: blockStatuses[3].status,
          warnings: evaluationWarnings,
          gradingProfileCode,
          gradingProfileName: gradingProfileMeta.name,
          capabilities: {
            allowAttendance: masterTenant?.allowAttendance ?? true,
            allowBehaviorModule: masterTenant?.allowBehaviorModule ?? true,
            allowPiarAdjustments: masterTenant?.allowPiarAdjustments ?? true,
            allowQualitativeLevels: masterTenant?.allowQualitativeLevels ?? true,
            allowLessonPlans: masterTenant?.allowLessonPlans ?? false,
            allowOnlineAssessments: masterTenant?.allowOnlineAssessments ?? true,
          },
          activeScale: activeScale
            ? {
                name: activeScale.name,
                minScore: toNum(activeScale.minScore),
                maxScore: toNum(activeScale.maxScore),
                passingScore: toNum(activeScale.passingScore),
                decimalPlaces: activeScale.decimalPlaces,
                roundingMode: activeScale.roundingMode,
                periodsCount: activeScale.periodsCount,
                performanceLevels: activeScale.performanceLevels.map((l) => ({
                  code: l.code,
                  label: l.label,
                  minScore: toNum(l.minScore),
                  maxScore: toNum(l.maxScore),
                  badgeColorHex: l.badgeColorHex,
                  isPassing: l.isPassing,
                })),
                levelModes: activeScale.levelConfigs.map((lc) => ({
                  educationLevel: lc.educationLevel,
                  evaluationMode: lc.evaluationMode,
                  evaluationModeLabel:
                    LEVEL_EVALUATION_MODE_LABELS[
                      lc.evaluationMode as keyof typeof LEVEL_EVALUATION_MODE_LABELS
                    ]?.shortLabel ?? lc.evaluationMode,
                  showNumericScoreOnReport: lc.showNumericScoreOnReport,
                })),
              }
            : null,
          periodsPerYear: settings.academicPeriodsPerYear,
          periodClosingAlertDays: settings.periodClosingAlertDays,
          enablePeriodRecovery: settings.enablePeriodRecovery,
          periodRecoveryRuleLabel:
            PERIOD_RECOVERY_RULE_LABELS[settings.periodRecoveryRule]?.label ??
            settings.periodRecoveryRule,
          enableYearEndRecovery: settings.enableYearEndRecovery,
          annualExamModeLabel:
            ANNUAL_EXAM_MODE_LABELS[settings.annualExamMode]?.label ?? settings.annualExamMode,
          lessonPlanApprovalLabel:
            LESSON_PLAN_APPROVAL_MODE_LABELS[settings.lessonPlanApprovalMode]?.label ??
            settings.lessonPlanApprovalMode,
          enableBehaviorGrading: settings.enableBehaviorGrading,
          allowEditClosedPeriodGrades: settings.allowEditClosedPeriodGrades,
          allowDirectGradeEditInTransferMatrix: settings.allowDirectGradeEditInTransferMatrix,
          closedPeriodJustificationMinLength: settings.closedPeriodJustificationMinLength,
          promotionSummary: formatPromotionRuleSummary({
            ruleType: settings.promotionRuleType,
            failSubjectsThreshold: settings.promotionFailSubjectsThreshold,
            failAreasThreshold: settings.promotionFailAreasThreshold,
            passingScore: activeScale ? toNum(activeScale.passingScore, 3) : 3,
            requireGeneralAverage: settings.promotionRequireGeneralAverage,
          }),
          maxAbsencePercent: settings.maxAbsencePercent,
        },
        // 5. INSCRIPCIONES, MATRÍCULAS, ASISTENCIA Y SIMAT/SIMPADE
        admissions: {
          priority: 5,
          status: blockStatuses[4].status,
          warnings: admissionsWarnings,
          enrollmentProfileCode: enrollmentProfile,
          enrollmentProfileName: enrollmentProfileMeta.name,
          enforceGroupCapacity: settings.enforceGroupCapacity,
          defaultGroupCapacity: settings.defaultGroupCapacity,
          requirePrimaryGuardianOnEnrollment: settings.requirePrimaryGuardianOnEnrollment,
          allowDirectEnrollmentWithoutInscription: settings.allowDirectEnrollmentWithoutInscription,
          requireGroupOnInscription: settings.requireGroupOnInscription,
          enrollmentCodePrefix: settings.enrollmentCodePrefix,
          inscriptionCodePrefix: settings.inscriptionCodePrefix,
          activeRequirementsCount: requirementsRaw.length,
          publicRequirementsCount: requirementsRaw.filter((r) => r.showOnPublicPortal).length,
          publicAdmissionsWindowStatus: publicAdmissionsWindow.status,
          publicAdmissionsQuotaMode: publicAdmissions.quotaDisplayMode,
          showPublicEnrollmentLookup: settings.showPublicEnrollmentLookup,
          simatInteroperability: settings.simatInteroperability,
          simpadeInteroperability: settings.simpadeInteroperability,
          autoSyncAttendanceToGradebook: settings.autoSyncAttendanceToGradebook,
          attendanceAlertThreshold: settings.attendanceAlertThreshold,
          attendanceHighRiskAbsences: settings.attendanceHighRiskAbsences,
          attendanceMinRatePct: settings.attendanceMinRatePct,
        },
        // 6. FORMATOS DOCUMENTALES PDF E INFORMES
        documents: {
          priority: 6,
          status: blockStatuses[5].status,
          warnings: pdfWarnings,
          activePackageCode: templateSelection?.masterPackageCode ?? 'classic_institutional',
          defaultHeaderPreset: templateSelection?.defaultHeaderPreset ?? 'CLASSIC_CENTERED',
          defaultFooterPreset: templateSelection?.defaultFooterPreset ?? 'OFFICIAL_QR',
          hasHeaderBanner: Boolean(templateSelection?.headerBannerFileId),
          formatsByLevel: {
            preescolar: findFormatLayout('BOLETIN_PERIODO', 'PREESCOLAR'),
            primaria: findFormatLayout('BOLETIN_PERIODO', 'BASICA_PRIMARIA'),
            secundaria: findFormatLayout('BOLETIN_PERIODO', 'BASICA_SECUNDARIA'),
            media: findFormatLayout('BOLETIN_PERIODO', 'MEDIA'),
            informeFinal: findFormatLayout('BOLETIN_ANUAL', 'ALL'),
            certificados: findFormatLayout('CERTIFICADO_ESTUDIO', 'ALL'),
          },
          enabledReportsCount,
          totalReportsCount: masterReportCount,
          reportsPerPage: settings.reportsPerPage,
          allowStaffSelfSignatureManagement: settings.allowStaffSelfSignatureManagement,
        },
        // 7. INFRAESTRUCTURA, CORREO SMTP, SEGURIDAD, MÓDULOS Y PORTAL WEB (COMPLEMENTARIO)
        infrastructure: {
          priority: 7,
          status: blockStatuses[6].status,
          warnings: infraWarnings,
          smtpModeLabel: smtpStatusLabel,
          usesOwnSmtp,
          smtpFromEmail: usesOwnSmtp
            ? (smtpConfig?.fromEmail ?? null)
            : (masterSmtpGlobal?.fromEmail ?? null),
          allowPasswordLogin: accessConfig?.allowPasswordLogin ?? true,
          allowEmailOtpLogin: accessConfig?.allowEmailOtpLogin ?? true,
          allowPublicRegistration: accessConfig?.allowPublicRegistration ?? false,
          registrationApprovalMode: accessConfig?.approvalMode ?? 'MANUAL_REVIEW',
          requireHabeasDataConsent: accessConfig?.requireHabeasDataConsent ?? true,
          maxFailedLoginAttempts: accessConfig?.maxFailedLoginAttempts ?? 5,
          activeModulesCount,
          totalModulesCount: modulesSummary.length,
          modules: modulesSummary,
          brandPrimaryHex: schoolConfig?.brandPrimaryHex ?? '#1E3A8A',
          brandSecondaryHex: schoolConfig?.brandSecondaryHex ?? '#0F766E',
          brandAccentHex: schoolConfig?.brandAccentHex ?? '#D97706',
          hasLoginBackground: Boolean(schoolConfig?.loginBackgroundFileId),
          enabledLandingSectionsCount: enabledLandingSections.length,
          totalLandingSectionsCount: landingModules.length,
        },
      },
    };
  }
}
