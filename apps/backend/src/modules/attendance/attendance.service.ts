import { HttpStatus, Injectable } from '@nestjs/common';
import type { AttendanceStatus } from '@prisma/client-tenant';
import { ErrorCode } from '@cincod/shared-types';
import {
  compareSimatGroups,
  formatAcademicGroupLabel,
  resolveInstitutionalSettings,
  type AttendanceBatchUpsertInput,
  type AttendanceExcuseUpdateInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import { getExcludedEnrollmentIdsForPeriod } from '../enrollments/enrollment-period-scope.helper';

export interface RequestAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

function normalizeDateOnlyUtc(raw: string): Date {
  const trimmed = raw.trim();
  const datePart = /^\d{4}-\d{2}-\d{2}/.test(trimmed)
    ? trimmed.slice(0, 10)
    : new Date(trimmed).toISOString().slice(0, 10);
  const parsed = new Date(`${datePart}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainException(
      ErrorCode.VALIDATION_ERROR,
      'Fecha de asistencia inválida. Usa el formato AAAA-MM-DD.',
      HttpStatus.BAD_REQUEST,
      [{ field: 'attendanceDate', message: 'Fecha inválida.' }],
    );
  }
  return parsed;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly abacService: AbacService,
  ) {}

  private assertAttendanceCapabilityEnabled() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    if (tenant.allowAttendance === false) {
      throw new DomainException(
        ErrorCode.ATTENDANCE_CAPABILITY_DISABLED,
        'La capacidad de control de asistencia se encuentra deshabilitada para esta institución desde SuperAdmin.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  // ===========================================================================
  // 1. CONTEXTO DE TRABAJO PARA ASISTENCIA (/admin y /docente)
  // ===========================================================================

  async getWorkspace(actor: TenantAccessJwtPayload) {
    this.assertAttendanceCapabilityEnabled();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ANY'),
    ]);
    const isGlobalReader = this.abacService.hasGlobalAttendanceReadRole(actor);
    const isGlobalWriter = this.abacService.hasGlobalAttendanceWriteRole(actor);

    const allowedYearWhere = isGlobalReader
      ? { deletedAt: null, status: { in: ['VIGENTE' as const, 'FINALIZADO' as const] } }
      : { deletedAt: null, status: 'VIGENTE' as const, isClosed: false };

    const [yearsRaw, periods, inactiveCatalogRows, schoolCfg] = await Promise.all([
      prisma.academicYear.findMany({
        where: allowedYearWhere,
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
      }),
      prisma.academicPeriod.findMany({
        where: { academicYear: allowedYearWhere },
        orderBy: [{ academicYear: { yearCode: 'desc' } }, { periodNumber: 'asc' }],
        select: {
          id: true,
          academicYearId: true,
          periodNumber: true,
          code: true,
          name: true,
          weightPct: true,
          status: true,
          startsAt: true,
          endsAt: true,
          gradeEntryOpensAt: true,
          gradeEntryClosesAt: true,
          recoveryOpensAt: true,
          recoveryClosesAt: true,
          closedAt: true,
        },
      }),
      prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      }),
      prisma.schoolConfig.findFirst({
        select: { normativePresetCode: true, normativeRulesJson: true },
      }),
    ]);

    const years = [...yearsRaw].sort((a, b) => {
      const aVig = a.status === 'VIGENTE' || a.isCurrent ? 1 : 0;
      const bVig = b.status === 'VIGENTE' || b.isCurrent ? 1 : 0;
      if (aVig !== bVig) return bVig - aVig;
      return b.yearCode - a.yearCode;
    });

    const periodClosingAlertDays = resolveInstitutionalSettings(
      schoolCfg?.normativeRulesJson,
      schoolCfg?.normativePresetCode,
    ).periodClosingAlertDays;

    const inactiveCatalogCodes = inactiveCatalogRows.map((c) => c.code);
    const activeGroupScopeWhere = {
      deletedAt: null,
      academicYear: allowedYearWhere,
      ...(isGlobalReader
        ? {}
        : {
            isActive: true,
            campus: { deletedAt: null, isActive: true },
            shift: { isActive: true },
            gradeLevel: { deletedAt: null, isActive: true },
            ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
          }),
      ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
      ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
    };

    if (isGlobalReader) {
      const [groups, subjects, assignments] = await Promise.all([
        prisma.academicGroup.findMany({
          where: activeGroupScopeWhere,
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: {
              select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
            },
          },
          orderBy: [
            { academicYear: { yearCode: 'desc' } },
            { gradeLevel: { sortOrder: 'asc' } },
            { code: 'asc' },
          ],
        }),
        prisma.subject.findMany({
          where: { deletedAt: null, isActive: true },
          include: { area: { select: { id: true, code: true, name: true } } },
          orderBy: { name: 'asc' },
        }),
        prisma.teacherAssignment.findMany({
          where: {
            isActive: true,
            academicGroup: activeGroupScopeWhere,
          },
          select: {
            id: true,
            academicGroupId: true,
            subjectId: true,
            subject: { select: { id: true, code: true, name: true } },
          },
        }),
      ]);

      groups.sort(compareSimatGroups);

      return {
        mode: isGlobalWriter ? 'MANAGER' : 'READER',
        periodClosingAlertDays,
        canWriteDaily: isGlobalWriter,
        years,
        periods,
        groups,
        homeroomGroupIds: groups.map((g) => g.id),
        subjects,
        assignments,
      };
    }

    // Modo DOCENTE (ABAC-01 estricto)
    const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      return {
        mode: 'TEACHER',
        periodClosingAlertDays,
        hasTeacherProfile: false,
        canWriteDaily: false,
        years,
        periods,
        groups: [],
        homeroomGroupIds: [],
        subjects: [],
        assignments: [],
      };
    }

    const [assignments, homeroomGroups] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacherProfile.id,
          isActive: true,
          academicGroup: activeGroupScopeWhere,
        },
        include: {
          academicGroup: {
            include: {
              academicYear: { select: { id: true, yearCode: true, name: true } },
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
              },
            },
          },
          subject: { include: { area: { select: { id: true, code: true, name: true } } } },
        },
      }),
      prisma.academicGroup.findMany({
        where: {
          homeroomTeacherId: teacherProfile.id,
          ...activeGroupScopeWhere,
        },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true, simatCode: true } },
          gradeLevel: {
            select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
          },
        },
      }),
    ]);

    homeroomGroups.sort(compareSimatGroups);

    const groupMap = new Map<string, (typeof homeroomGroups)[number]>();
    const subjectMap = new Map<string, (typeof assignments)[number]['subject']>();
    for (const hg of homeroomGroups) {
      groupMap.set(hg.id, hg);
    }
    for (const a of assignments) {
      groupMap.set(a.academicGroup.id, a.academicGroup);
      subjectMap.set(a.subject.id, a.subject);
    }

    return {
      mode: 'TEACHER',
      periodClosingAlertDays,
      hasTeacherProfile: true,
      canWriteDaily: homeroomGroups.length > 0,
      years,
      periods,
      groups: Array.from(groupMap.values()).sort(compareSimatGroups),
      homeroomGroupIds: homeroomGroups.map((g) => g.id),
      subjects: Array.from(subjectMap.values()),
      assignments: assignments.map((a) => ({
        id: a.id,
        academicGroupId: a.academicGroupId,
        subjectId: a.subjectId,
        subject: { id: a.subject.id, code: a.subject.code, name: a.subject.name },
      })),
    };
  }

  // ===========================================================================
  // 2. PLANILLA DE TOMA DE ASISTENCIA POR FECHA (GET + PUT BATCH)
  // ===========================================================================

  async getAttendanceSheet(
    query: {
      academicGroupId: string;
      academicPeriodId: string;
      attendanceDate: string;
      subjectId?: string | null;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const subjectId = query.subjectId || null;

    const access = await this.abacService.assertAttendanceAccess(
      actor,
      query.academicGroupId,
      subjectId,
      'read',
    );

    const period = await prisma.academicPeriod.findUnique({
      where: { id: query.academicPeriodId },
      include: { academicYear: { select: { id: true, yearCode: true, name: true } } },
    });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (period.academicYearId !== access.group.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo no corresponde al año lectivo del grupo.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const normalizedDate = normalizeDateOnlyUtc(query.attendanceDate);
    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      query.academicPeriodId,
      { academicYearId: access.group.academicYearId, periodNumber: period.periodNumber },
    );

    const [subject, enrollments] = await Promise.all([
      subjectId
        ? prisma.subject.findFirst({
            where: { id: subjectId, deletedAt: null },
            select: { id: true, code: true, name: true },
          })
        : Promise.resolve(null),
      prisma.enrollment.findMany({
        where: {
          academicGroupId: query.academicGroupId,
          academicYearId: access.group.academicYearId,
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
              documentType: true,
              documentNumber: true,
              firstName: true,
              middleName: true,
              lastName: true,
              secondLastName: true,
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
    ]);

    const enrollmentIds = enrollments.map((e) => e.id);
    const [dayRecords, periodTotals] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: {
          academicGroupId: query.academicGroupId,
          academicPeriodId: query.academicPeriodId,
          subjectId,
          attendanceDate: normalizedDate,
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
        },
      }),
      prisma.attendanceRecord.groupBy({
        by: ['enrollmentId', 'status'],
        where: {
          academicGroupId: query.academicGroupId,
          academicPeriodId: query.academicPeriodId,
          enrollmentId: { in: enrollmentIds.length > 0 ? enrollmentIds : ['__none__'] },
          ...(subjectId ? { OR: [{ subjectId }, { subjectId: null }] } : {}),
        },
        _count: { id: true },
      }),
    ]);

    const recordByEnrollment = new Map(dayRecords.map((r) => [r.enrollmentId, r]));
    const statsByEnrollment = new Map<
      string,
      { PRESENT: number; ABSENT: number; LATE: number; EXCUSED: number }
    >();
    for (const row of periodTotals) {
      const s = statsByEnrollment.get(row.enrollmentId) ?? {
        PRESENT: 0,
        ABSENT: 0,
        LATE: 0,
        EXCUSED: 0,
      };
      s[row.status] = row._count.id;
      statsByEnrollment.set(row.enrollmentId, s);
    }

    // Determinar si el actor puede escribir en esta combinación (ABAC-01 + periodo)
    let canWriteNow = actor.permissions.includes('attendance:write');
    let writeBlockedReason: string | null = null;
    if (canWriteNow) {
      const isGlobalWriter = this.abacService.hasGlobalAttendanceWriteRole(actor);
      if (period.status === 'CLOSED' && !isGlobalWriter) {
        canWriteNow = false;
        writeBlockedReason =
          'El periodo académico está cerrado. Solo coordinación o administración puede ajustar asistencias (ABAC-03).';
      } else if (!isGlobalWriter && !subjectId) {
        if (!access.teacherProfile || access.group.homeroomTeacherId !== access.teacherProfile.id) {
          canWriteNow = false;
          writeBlockedReason =
            'La asistencia diaria general solo la registra el Director de Grupo. Selecciona una asignatura de tu carga (ABAC-01).';
        }
      }
    }

    const rows = enrollments.map((enr) => {
      const existing = recordByEnrollment.get(enr.id) ?? null;
      const stats = statsByEnrollment.get(enr.id) ?? {
        PRESENT: 0,
        ABSENT: 0,
        LATE: 0,
        EXCUSED: 0,
      };
      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          ...enr.student,
          fullName: [
            enr.student.lastName,
            enr.student.secondLastName,
            enr.student.firstName,
            enr.student.middleName,
          ]
            .filter(Boolean)
            .join(' '),
        },
        recordId: existing?.id ?? null,
        status: existing?.status ?? null,
        excuseNote: existing?.excuseNote ?? null,
        excuseFileId: existing?.excuseFileId ?? null,
        periodStats: stats,
      };
    });

    const summary = {
      totalStudents: rows.length,
      recordedCount: dayRecords.length,
      presentCount: dayRecords.filter((r) => r.status === 'PRESENT').length,
      absentCount: dayRecords.filter((r) => r.status === 'ABSENT').length,
      lateCount: dayRecords.filter((r) => r.status === 'LATE').length,
      excusedCount: dayRecords.filter((r) => r.status === 'EXCUSED').length,
    };

    return {
      group: access.group,
      period,
      subject,
      attendanceDate: normalizedDate.toISOString().slice(0, 10),
      canWriteNow,
      writeBlockedReason,
      summary,
      rows,
    };
  }

  async saveAttendanceBatch(
    dto: AttendanceBatchUpsertInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const subjectId = dto.subjectId ?? null;

    const access = await this.abacService.assertAttendanceAccess(
      actor,
      dto.academicGroupId,
      subjectId,
      'write',
    );

    const period = await prisma.academicPeriod.findUnique({ where: { id: dto.academicPeriodId } });
    if (!period) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Periodo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (period.academicYearId !== access.group.academicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El periodo no corresponde al año lectivo del grupo.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (period.status === 'CLOSED' && !this.abacService.hasGlobalAttendanceWriteRole(actor)) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        `El periodo "${period.name}" está cerrado. No se puede modificar asistencia como docente (ABAC-03).`,
        HttpStatus.LOCKED,
      );
    }

    this.assertAttendanceCapabilityEnabled();
    const activeScaleRow = await prisma.gradingScaleConfig.findFirst({
      where: { isActive: true },
      select: { maxAbsencePercent: true },
      orderBy: { createdAt: 'asc' },
    });
    const maxAbsencePercent =
      activeScaleRow?.maxAbsencePercent !== undefined ? Number(activeScaleRow.maxAbsencePercent) : 25;

    const normalizedDate = normalizeDateOnlyUtc(dto.attendanceDate);
    const enrollmentIds = dto.records.map((r) => r.enrollmentId);
    const excludedEnrollmentIds = await getExcludedEnrollmentIdsForPeriod(
      prisma,
      dto.academicPeriodId,
      { academicYearId: access.group.academicYearId, periodNumber: period.periodNumber },
    );

    const validEnrollments = await prisma.enrollment.findMany({
      where: {
        id: { in: enrollmentIds },
        academicGroupId: dto.academicGroupId,
        deletedAt: null,
      },
      include: {
        student: { select: { firstName: true, lastName: true } },
      },
    });
    const enrollmentMap = new Map(validEnrollments.map((e) => [e.id, e]));
    for (const r of dto.records) {
      if (!enrollmentMap.has(r.enrollmentId)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `La matrícula ${r.enrollmentId} no pertenece al grupo seleccionado.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (excludedEnrollmentIds.has(r.enrollmentId)) {
        throw new DomainException(
          ErrorCode.ENROLLMENT_NOT_ACTIVE_IN_PERIOD,
          'Uno o más estudiantes no están habilitados (chequeados) en este periodo académico.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const schoolCfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const instSettings = resolveInstitutionalSettings(
      schoolCfg?.normativeRulesJson,
      schoolCfg?.normativePresetCode,
    );

    const highAbsenceAlerts: Array<{ studentName: string; totalAbsences: number }> = [];

    const savedCount = await prisma.$transaction(async (tx) => {
      let count = 0;

      for (const item of dto.records) {
        const existing = await tx.attendanceRecord.findFirst({
          where: {
            enrollmentId: item.enrollmentId,
            academicGroupId: dto.academicGroupId,
            academicPeriodId: dto.academicPeriodId,
            subjectId,
            attendanceDate: normalizedDate,
          },
          select: { id: true, status: true },
        });

        if (existing) {
          await tx.attendanceRecord.update({
            where: { id: existing.id },
            data: {
              status: item.status,
              excuseNote: item.excuseNote ?? null,
              excuseFileId: item.excuseFileId ?? null,
              recordedById: actor.sub,
            },
          });
        } else {
          await tx.attendanceRecord.create({
            data: {
              enrollmentId: item.enrollmentId,
              academicGroupId: dto.academicGroupId,
              academicPeriodId: dto.academicPeriodId,
              subjectId,
              attendanceDate: normalizedDate,
              status: item.status,
              excuseNote: item.excuseNote ?? null,
              excuseFileId: item.excuseFileId ?? null,
              recordedById: actor.sub,
            },
          });
        }
        count += 1;

        // Sincronizar absencesCount y absenceAlert en eva_calificaciones_periodo (si está activo en Configuración Global)
        if (instSettings.autoSyncAttendanceToGradebook) {
          if (subjectId) {
            const [totalAbs, totalSess] = await Promise.all([
              tx.attendanceRecord.count({
                where: {
                  enrollmentId: item.enrollmentId,
                  academicGroupId: dto.academicGroupId,
                  academicPeriodId: dto.academicPeriodId,
                  status: 'ABSENT',
                  OR: [{ subjectId }, { subjectId: null }],
                },
              }),
              tx.attendanceRecord.count({
                where: {
                  enrollmentId: item.enrollmentId,
                  academicGroupId: dto.academicGroupId,
                  academicPeriodId: dto.academicPeriodId,
                  OR: [{ subjectId }, { subjectId: null }],
                },
              }),
            ]);
            const absenceAlert =
              maxAbsencePercent > 0 &&
              totalSess > 0 &&
              (totalAbs / totalSess) * 100 > maxAbsencePercent + 1e-6;
            await tx.periodSubjectGrade.updateMany({
              where: {
                enrollmentId: item.enrollmentId,
                subjectId,
                academicPeriodId: dto.academicPeriodId,
              },
              data: { absencesCount: totalAbs, absenceAlert },
            });
          } else {
            // Asistencia diaria: actualizar todas las notas del periodo de ese estudiante
            const existingPeriodGrades = await tx.periodSubjectGrade.findMany({
              where: {
                enrollmentId: item.enrollmentId,
                academicPeriodId: dto.academicPeriodId,
              },
              select: { id: true, subjectId: true },
            });
            for (const pg of existingPeriodGrades) {
              const [totalAbs, totalSess] = await Promise.all([
                tx.attendanceRecord.count({
                  where: {
                    enrollmentId: item.enrollmentId,
                    academicGroupId: dto.academicGroupId,
                    academicPeriodId: dto.academicPeriodId,
                    status: 'ABSENT',
                    OR: [{ subjectId: pg.subjectId }, { subjectId: null }],
                  },
                }),
                tx.attendanceRecord.count({
                  where: {
                    enrollmentId: item.enrollmentId,
                    academicGroupId: dto.academicGroupId,
                    academicPeriodId: dto.academicPeriodId,
                    OR: [{ subjectId: pg.subjectId }, { subjectId: null }],
                  },
                }),
              ]);
              const absenceAlert =
                maxAbsencePercent > 0 &&
                totalSess > 0 &&
                (totalAbs / totalSess) * 100 > maxAbsencePercent + 1e-6;
              await tx.periodSubjectGrade.update({
                where: { id: pg.id },
                data: { absencesCount: totalAbs, absenceAlert },
              });
            }
          }
        }

        // Verificar umbral de alerta temprana por ausentismo (SIMPADE / Configuración Global)
        if (
          instSettings.simpadeInteroperability &&
          item.status === 'ABSENT' &&
          existing?.status !== 'ABSENT'
        ) {
          const periodAbsences = await tx.attendanceRecord.count({
            where: {
              enrollmentId: item.enrollmentId,
              academicPeriodId: dto.academicPeriodId,
              status: 'ABSENT',
            },
          });
          if (periodAbsences >= instSettings.attendanceAlertThreshold) {
            const enr = enrollmentMap.get(item.enrollmentId);
            if (enr) {
              highAbsenceAlerts.push({
                studentName: `${enr.student.firstName} ${enr.student.lastName}`.trim(),
                totalAbsences: periodAbsences,
              });
            }
          }
        }
      }

      return count;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ATTENDANCE_SHEET_SAVED',
      entityType: 'AttendanceRecord',
      entityId: dto.academicGroupId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      after: {
        academicGroupId: dto.academicGroupId,
        academicPeriodId: dto.academicPeriodId,
        subjectId,
        attendanceDate: normalizedDate.toISOString().slice(0, 10),
        savedCount,
        counts: {
          PRESENT: dto.records.filter((r) => r.status === 'PRESENT').length,
          ABSENT: dto.records.filter((r) => r.status === 'ABSENT').length,
          LATE: dto.records.filter((r) => r.status === 'LATE').length,
          EXCUSED: dto.records.filter((r) => r.status === 'EXCUSED').length,
        },
      },
    });

    if (highAbsenceAlerts.length > 0) {
      const names = highAbsenceAlerts
        .slice(0, 4)
        .map((a) => `${a.studentName} (${a.totalAbsences} faltas)`)
        .join(', ');
      await this.notificationsService.notifyRoles(
        ['COUNSELOR', 'ACADEMIC_COORDINATOR', 'SCHOOL_ADMIN'],
        {
          category: 'ATTENDANCE_ALERT',
          severity: 'WARNING',
          title: `Alerta de ausentismo en ${formatAcademicGroupLabel(access.group)}`,
          message: `${highAbsenceAlerts.length} estudiante(s) alcanzan ${instSettings.attendanceAlertThreshold}+ inasistencias en ${period.name}: ${names}.`,
          targetUrl: '/admin?section=ATTENDANCE_CONTROL',
          entityType: 'AcademicGroup',
          entityId: dto.academicGroupId,
        },
      );
    }

    return {
      savedCount,
      attendanceDate: normalizedDate.toISOString().slice(0, 10),
      highAbsenceAlertsCount: highAbsenceAlerts.length,
    };
  }

  // ===========================================================================
  // 3. HISTORIAL DE ASISTENCIA, EXCUSAS Y RESUMEN DE AUSENTISMO
  // ===========================================================================

  async listRecords(
    filters: {
      academicGroupId?: string;
      academicPeriodId?: string;
      subjectId?: string;
      status?: AttendanceStatus;
      dateFrom?: string;
      dateTo?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, undefined, 'ANY'),
    ]);
    const isGlobalReader = this.abacService.hasGlobalAttendanceReadRole(actor);

    let allowedGroupIds: string[] | undefined;
    if (filters.academicGroupId) {
      await this.abacService.assertAttendanceAccess(
        actor,
        filters.academicGroupId,
        filters.subjectId ?? null,
        'read',
      );
    } else if (isGlobalReader && coordinatorGroupIds !== null) {
      allowedGroupIds = coordinatorGroupIds;
      if (allowedGroupIds.length === 0) return [];
    } else if (!isGlobalReader) {
      const teacherProfile = await this.abacService.findTeacherProfileByUserId(actor.sub);
      if (!teacherProfile) return [];
      const [loads, homerooms] = await Promise.all([
        prisma.teacherAssignment.findMany({
          where: { teacherId: teacherProfile.id, isActive: true },
          select: { academicGroupId: true },
        }),
        prisma.academicGroup.findMany({
          where: { homeroomTeacherId: teacherProfile.id, deletedAt: null },
          select: { id: true },
        }),
      ]);
      allowedGroupIds = Array.from(
        new Set([...loads.map((l) => l.academicGroupId), ...homerooms.map((h) => h.id)]),
      );
      if (allowedGroupIds.length === 0) return [];
    }

    const excludedEnrollmentIds = filters.academicPeriodId
      ? await getExcludedEnrollmentIdsForPeriod(prisma, filters.academicPeriodId)
      : new Set<string>();

    const records = await prisma.attendanceRecord.findMany({
      where: {
        ...(filters.academicGroupId
          ? { academicGroupId: filters.academicGroupId }
          : allowedGroupIds
            ? { academicGroupId: { in: allowedGroupIds } }
            : {}),
        ...(allowedCampuses !== null
          ? { academicGroup: { campusId: { in: allowedCampuses } } }
          : {}),
        ...(filters.academicPeriodId ? { academicPeriodId: filters.academicPeriodId } : {}),
        ...(excludedEnrollmentIds.size > 0
          ? { enrollmentId: { notIn: Array.from(excludedEnrollmentIds) } }
          : {}),
        ...(filters.subjectId === 'DAILY'
          ? { subjectId: null }
          : filters.subjectId
            ? { subjectId: filters.subjectId }
            : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.dateFrom || filters.dateTo
          ? {
              attendanceDate: {
                ...(filters.dateFrom ? { gte: normalizeDateOnlyUtc(filters.dateFrom) } : {}),
                ...(filters.dateTo ? { lte: normalizeDateOnlyUtc(filters.dateTo) } : {}),
              },
            }
          : {}),
      },
      include: {
        enrollment: {
          include: {
            student: {
              select: {
                id: true,
                studentCode: true,
                documentType: true,
                documentNumber: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
        academicGroup: {
          select: {
            id: true,
            code: true,
            name: true,
            gradeLevel: { select: { name: true } },
            campus: { select: { name: true } },
          },
        },
        academicPeriod: { select: { id: true, periodNumber: true, name: true } },
        subject: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ attendanceDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });

    return records.map((r) => ({
      id: r.id,
      attendanceDate: r.attendanceDate.toISOString().slice(0, 10),
      status: r.status,
      excuseNote: r.excuseNote,
      excuseFileId: r.excuseFileId,
      recordedById: r.recordedById,
      enrollmentId: r.enrollmentId,
      student: {
        ...r.enrollment.student,
        fullName: `${r.enrollment.student.lastName} ${r.enrollment.student.firstName}`.trim(),
      },
      academicGroup: r.academicGroup,
      academicPeriod: r.academicPeriod,
      subject: r.subject,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async updateRecordExcuse(
    id: string,
    dto: AttendanceExcuseUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.attendanceRecord.findUnique({
      where: { id },
      include: { academicPeriod: true },
    });
    if (!existing) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Registro de asistencia no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.abacService.assertAttendanceAccess(
      actor,
      existing.academicGroupId,
      existing.subjectId,
      'write',
    );

    if (
      existing.academicPeriod.status === 'CLOSED' &&
      !this.abacService.hasGlobalAttendanceWriteRole(actor)
    ) {
      throw new DomainException(
        ErrorCode.GRADE_PERIOD_CLOSED,
        'No se puede modificar asistencia de un periodo cerrado (ABAC-03).',
        HttpStatus.LOCKED,
      );
    }

    const updated = await prisma.attendanceRecord.update({
      where: { id },
      data: {
        status: dto.status,
        excuseNote: dto.excuseNote !== undefined ? dto.excuseNote : existing.excuseNote,
        excuseFileId: dto.excuseFileId !== undefined ? dto.excuseFileId : existing.excuseFileId,
        recordedById: actor.sub,
      },
    });

    // Re-sincronizar absencesCount en calificaciones del periodo
    const periodGrades = await prisma.periodSubjectGrade.findMany({
      where: {
        enrollmentId: existing.enrollmentId,
        academicPeriodId: existing.academicPeriodId,
        ...(existing.subjectId ? { subjectId: existing.subjectId } : {}),
      },
      select: { id: true, subjectId: true },
    });
    for (const pg of periodGrades) {
      const totalAbs = await prisma.attendanceRecord.count({
        where: {
          enrollmentId: existing.enrollmentId,
          academicGroupId: existing.academicGroupId,
          academicPeriodId: existing.academicPeriodId,
          status: 'ABSENT',
          OR: [{ subjectId: pg.subjectId }, { subjectId: null }],
        },
      });
      await prisma.periodSubjectGrade.update({
        where: { id: pg.id },
        data: { absencesCount: totalAbs },
      });
    }

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ATTENDANCE_RECORD_UPDATED',
      entityType: 'AttendanceRecord',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      before: existing,
      after: updated,
    });

    return updated;
  }

  async getAttendanceSummary(
    query: { academicGroupId: string; academicPeriodId?: string; subjectId?: string },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const subjectId = query.subjectId || null;

    const access = await this.abacService.assertAttendanceAccess(
      actor,
      query.academicGroupId,
      subjectId,
      'read',
    );

    const excludedEnrollmentIds = query.academicPeriodId
      ? await getExcludedEnrollmentIdsForPeriod(prisma, query.academicPeriodId)
      : new Set<string>();

    const [enrollments, grouped] = await Promise.all([
      prisma.enrollment.findMany({
        where: {
          academicGroupId: query.academicGroupId,
          academicYearId: access.group.academicYearId,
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
              documentType: true,
              documentNumber: true,
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: [{ student: { lastName: 'asc' } }, { student: { firstName: 'asc' } }],
      }),
      prisma.attendanceRecord.groupBy({
        by: ['enrollmentId', 'status'],
        where: {
          academicGroupId: query.academicGroupId,
          ...(query.academicPeriodId ? { academicPeriodId: query.academicPeriodId } : {}),
          ...(subjectId ? { subjectId } : {}),
        },
        _count: { id: true },
      }),
    ]);

    const map = new Map<
      string,
      { PRESENT: number; ABSENT: number; LATE: number; EXCUSED: number }
    >();
    for (const g of grouped) {
      const cur = map.get(g.enrollmentId) ?? { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
      cur[g.status] = g._count.id;
      map.set(g.enrollmentId, cur);
    }

    const summaryCfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const summarySettings = resolveInstitutionalSettings(
      summaryCfg?.normativeRulesJson,
      summaryCfg?.normativePresetCode,
    );
    const criticalRatePct = Math.max(50, summarySettings.attendanceMinRatePct - 10);

    const students = enrollments.map((enr) => {
      const s = map.get(enr.id) ?? { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
      const total = s.PRESENT + s.ABSENT + s.LATE + s.EXCUSED;
      const attended = s.PRESENT + s.LATE + s.EXCUSED;
      const attendanceRatePct = total > 0 ? Number(((attended / total) * 100).toFixed(1)) : 100;
      const alertLevel: 'NORMAL' | 'WATCH' | 'CRITICAL' =
        s.ABSENT >= summarySettings.attendanceHighRiskAbsences ||
        (total >= 3 && attendanceRatePct < criticalRatePct)
          ? 'CRITICAL'
          : s.ABSENT >= summarySettings.attendanceAlertThreshold ||
              (total >= 3 && attendanceRatePct < summarySettings.attendanceMinRatePct)
            ? 'WATCH'
            : 'NORMAL';

      return {
        enrollmentId: enr.id,
        enrollmentCode: enr.enrollmentCode,
        student: {
          ...enr.student,
          fullName: `${enr.student.lastName} ${enr.student.firstName}`.trim(),
        },
        totalSessions: total,
        presentCount: s.PRESENT,
        absentCount: s.ABSENT,
        lateCount: s.LATE,
        excusedCount: s.EXCUSED,
        attendanceRatePct,
        alertLevel,
      };
    });

    const totalSessionsAll = students.reduce((acc, s) => acc + s.totalSessions, 0);
    const totalPresentAll = students.reduce(
      (acc, s) => acc + s.presentCount + s.lateCount + s.excusedCount,
      0,
    );

    return {
      group: access.group,
      kpis: {
        totalStudents: students.length,
        totalRecords: totalSessionsAll,
        overallAttendancePct:
          totalSessionsAll > 0 ? Number(((totalPresentAll / totalSessionsAll) * 100).toFixed(1)) : 100,
        totalAbsences: students.reduce((acc, s) => acc + s.absentCount, 0),
        totalLates: students.reduce((acc, s) => acc + s.lateCount, 0),
        criticalStudentsCount: students.filter((s) => s.alertLevel === 'CRITICAL').length,
        watchStudentsCount: students.filter((s) => s.alertLevel === 'WATCH').length,
      },
      students,
    };
  }
}
