import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@cincod/shared-types';
import {
  compareSimatGrades,
  compareSimatGroups,
  compareSimatShifts,
  formatAcademicGroupLabel,
  formatAcademicGroupShortLabel,
  resolveInstitutionalSettings,
  type AcademicGroupBulkDeleteInput,
  type AcademicGroupBulkGenerateInput,
  type AcademicGroupBulkUpdateInput,
  type AcademicGroupCloneYearInput,
  type AcademicGroupCreateInput,
  type AcademicGroupUpdateInput,
  type AcademicYearCreateInput,
  type AcademicYearUpdateInput,
  type AreaCreateInput,
  type AreaUpdateInput,
  type CurriculumPlanCloneInput,
  type CurriculumPlanCreateInput,
  type CurriculumPlanUpdateInput,
  type GradeLevelCreateInput,
  type GradeLevelUpdateInput,
  type ShiftCreateInput,
  type ShiftUpdateInput,
  type SubjectCreateInput,
  type SubjectUpdateInput,
  type TeacherAssignmentCreateInput,
  type TeacherAssignmentUpdateInput,
  type TeacherProfileCreateInput,
  type TeacherProfileUpdateInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { NotificationsService } from '../notifications/notifications.service';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';

export interface RequestAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class AcademicService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly abacService: AbacService,
  ) {}

  // ===========================================================================
  // RESUMEN Y CATÁLOGOS DE APOYO
  // ===========================================================================

  async getSummary(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    const campusFilter = allowedCampuses !== null ? { in: allowedCampuses } : undefined;

    const [
      currentYear,
      yearsCount,
      campusesCount,
      shiftsCount,
      gradesCount,
      areasCount,
      subjectsCount,
      teachersCount,
      groups,
    ] = await Promise.all([
      prisma.academicYear.findFirst({ where: { isCurrent: true, deletedAt: null } }),
      prisma.academicYear.count({ where: { deletedAt: null } }),
      prisma.campus.count({
        where: { deletedAt: null, isActive: true, ...(campusFilter ? { id: campusFilter } : {}) },
      }),
      prisma.shift.count({ where: { isActive: true } }),
      prisma.gradeLevel.count({ where: { deletedAt: null, isActive: true } }),
      prisma.area.count({ where: { deletedAt: null } }),
      prisma.subject.count({ where: { deletedAt: null, isActive: true } }),
      prisma.teacherProfile.count({ where: { deletedAt: null, isActive: true } }),
      prisma.academicGroup.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          ...(campusFilter ? { campusId: campusFilter } : {}),
        },
        select: {
          id: true,
          academicYearId: true,
          maxCapacity: true,
          enrolledCount: true,
        },
      }),
    ]);

    const currentYearGroups = currentYear
      ? groups.filter((g) => g.academicYearId === currentYear.id)
      : groups;
    const totalCapacity = currentYearGroups.reduce((acc, g) => acc + g.maxCapacity, 0);
    const totalEnrolled = currentYearGroups.reduce((acc, g) => acc + g.enrolledCount, 0);

    return {
      currentYear,
      counts: {
        years: yearsCount,
        campuses: campusesCount,
        shifts: shiftsCount,
        grades: gradesCount,
        groups: currentYearGroups.length,
        totalGroupsAllYears: groups.length,
        areas: areasCount,
        subjects: subjectsCount,
        teachers: teachersCount,
      },
      capacity: {
        totalCapacity,
        totalEnrolled,
        availableSeats: Math.max(0, totalCapacity - totalEnrolled),
        occupancyPct: totalCapacity > 0 ? Math.round((totalEnrolled / totalCapacity) * 100) : 0,
      },
    };
  }

  async listCampusesForAcademic(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    return prisma.campus.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
      },
      orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
    });
  }

  // ===========================================================================
  // 1. AÑOS LECTIVOS (aca_anios_lectivos)
  // ===========================================================================

  async listAcademicYears() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.academicYear.findMany({
      where: { deletedAt: null },
      orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
      include: {
        _count: {
          select: {
            groups: { where: { deletedAt: null } },
            enrollments: { where: { deletedAt: null } },
            curriculumPlans: true,
          },
        },
      },
    });
  }

  async createAcademicYear(
    dto: AcademicYearCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicYear.findUnique({ where: { yearCode: dto.yearCode } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un año lectivo registrado para el código ${dto.yearCode}.`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const activeCount = await tx.academicYear.count({ where: { deletedAt: null } });
      const shouldBeCurrent = activeCount === 0 ? true : Boolean(dto.isCurrent);

      if (shouldBeCurrent) {
        await tx.academicYear.updateMany({
          where: { isCurrent: true, deletedAt: null },
          data: { isCurrent: false },
        });
      }

      if (existing && existing.deletedAt) {
        return tx.academicYear.update({
          where: { id: existing.id },
          data: {
            name: dto.name,
            startsAt: new Date(dto.startsAt),
            endsAt: new Date(dto.endsAt),
            isCurrent: shouldBeCurrent,
            isClosed: shouldBeCurrent ? false : Boolean(dto.isClosed),
            deletedAt: null,
          },
        });
      }

      return tx.academicYear.create({
        data: {
          yearCode: dto.yearCode,
          name: dto.name,
          startsAt: new Date(dto.startsAt),
          endsAt: new Date(dto.endsAt),
          isCurrent: shouldBeCurrent,
          isClosed: shouldBeCurrent ? false : Boolean(dto.isClosed),
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_CREATED',
      entityType: 'ACADEMIC_YEAR',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateAcademicYear(
    id: string,
    dto: AcademicYearUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.academicYear.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.yearCode !== undefined && dto.yearCode !== current.yearCode) {
      const dup = await prisma.academicYear.findFirst({
        where: { yearCode: dto.yearCode, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro año lectivo con el código ${dto.yearCode}.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const nextStartsAt = dto.startsAt ? new Date(dto.startsAt) : current.startsAt;
    const nextEndsAt = dto.endsAt ? new Date(dto.endsAt) : current.endsAt;
    if (nextEndsAt.getTime() <= nextStartsAt.getTime()) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La fecha de finalización debe ser posterior a la fecha de inicio.',
        HttpStatus.BAD_REQUEST,
        [{ field: 'endsAt', message: 'La fecha de finalización debe ser posterior a la fecha de inicio.' }],
      );
    }

    if (current.isCurrent && dto.isClosed === true) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No puedes cerrar el año lectivo vigente. Activa primero el siguiente año lectivo.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const becomingCurrent = dto.isCurrent === true;
      if (becomingCurrent) {
        await tx.academicYear.updateMany({
          where: { isCurrent: true, deletedAt: null, id: { not: id } },
          data: { isCurrent: false },
        });
      }

      return tx.academicYear.update({
        where: { id },
        data: {
          ...(dto.yearCode !== undefined ? { yearCode: dto.yearCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
          ...(dto.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
          ...(becomingCurrent ? { isCurrent: true, isClosed: false } : {}),
          ...(dto.isCurrent === false && !current.isCurrent ? { isCurrent: false } : {}),
          ...(dto.isClosed !== undefined && !becomingCurrent ? { isClosed: dto.isClosed } : {}),
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_UPDATED',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async setCurrentAcademicYear(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.academicYear.updateMany({
        where: { isCurrent: true, deletedAt: null },
        data: { isCurrent: false },
      });
      return tx.academicYear.update({
        where: { id },
        data: { isCurrent: true, isClosed: false },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_SET_CURRENT',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { id: updated.id, yearCode: updated.yearCode, name: updated.name },
    });

    return updated;
  }

  async deleteAcademicYear(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (target.isCurrent) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No puedes archivar el año lectivo vigente.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const [groupsCount, enrollmentsCount] = await Promise.all([
      prisma.academicGroup.count({ where: { academicYearId: id, deletedAt: null } }),
      prisma.enrollment.count({ where: { academicYearId: id, deletedAt: null } }),
    ]);

    if (groupsCount > 0 || enrollmentsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año lectivo tiene ${groupsCount} grupo(s) y ${enrollmentsCount} matrícula(s). Ciérralo en lugar de eliminarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.academicYear.update({
      where: { id },
      data: { deletedAt: new Date(), isCurrent: false, isClosed: true },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_DELETED',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 2. JORNADAS (aca_jornadas)
  // ===========================================================================

  async listShifts() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const shifts = await prisma.shift.findMany({
      include: {
        _count: {
          select: { groups: { where: { deletedAt: null } } },
        },
      },
    });
    return shifts.sort(compareSimatShifts);
  }

  async createShift(dto: ShiftCreateInput, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const dup = await prisma.shift.findUnique({ where: { code: dto.code } });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una jornada con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created = await prisma.shift.create({
      data: {
        code: dto.code,
        name: dto.name,
        simatCode: dto.simatCode || null,
        startsTime: dto.startsTime || null,
        endsTime: dto.endsTime || null,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SHIFT_CREATED',
      entityType: 'SHIFT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateShift(
    id: string,
    dto: ShiftUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.shift.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Jornada no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.shift.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra jornada con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.shift.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.simatCode !== undefined ? { simatCode: dto.simatCode || null } : {}),
        ...(dto.startsTime !== undefined ? { startsTime: dto.startsTime || null } : {}),
        ...(dto.endsTime !== undefined ? { endsTime: dto.endsTime || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SHIFT_UPDATED',
      entityType: 'SHIFT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteShift(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.shift.findUnique({ where: { id } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Jornada no encontrada.', HttpStatus.NOT_FOUND);
    }

    const groupsCount = await prisma.academicGroup.count({ where: { shiftId: id, deletedAt: null } });
    if (groupsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La jornada tiene ${groupsCount} grupo(s) asociados. Desactívala en lugar de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.shift.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SHIFT_DELETED',
      entityType: 'SHIFT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 3. GRADOS / CLEI (aca_grados)
  // ===========================================================================

  async listGrades() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const grades = await prisma.gradeLevel.findMany({
      where: { deletedAt: null },
      include: {
        _count: {
          select: {
            groups: { where: { deletedAt: null } },
            curriculumPlans: true,
          },
        },
      },
    });
    return grades.sort(compareSimatGrades);
  }

  async createGrade(
    dto: GradeLevelCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.gradeLevel.findUnique({ where: { code: dto.code } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un grado/CLEI con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created =
      existing && existing.deletedAt
        ? await prisma.gradeLevel.update({
            where: { id: existing.id },
            data: {
              name: dto.name,
              simatGradeCode: dto.simatGradeCode || null,
              educationLevel: dto.educationLevel,
              educationMode: dto.educationMode,
              mediaCharacter: dto.mediaCharacter,
              specialtyCode: dto.specialtyCode || null,
              methodologyCode: dto.methodologyCode || null,
              sortOrder: dto.sortOrder,
              isActive: dto.isActive ?? true,
              deletedAt: null,
            },
          })
        : await prisma.gradeLevel.create({
            data: {
              code: dto.code,
              name: dto.name,
              simatGradeCode: dto.simatGradeCode || null,
              educationLevel: dto.educationLevel,
              educationMode: dto.educationMode,
              mediaCharacter: dto.mediaCharacter,
              specialtyCode: dto.specialtyCode || null,
              methodologyCode: dto.methodologyCode || null,
              sortOrder: dto.sortOrder,
              isActive: dto.isActive ?? true,
            },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_LEVEL_CREATED',
      entityType: 'GRADE_LEVEL',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateGrade(
    id: string,
    dto: GradeLevelUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.gradeLevel.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grado / CLEI no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.gradeLevel.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro grado con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.gradeLevel.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.simatGradeCode !== undefined ? { simatGradeCode: dto.simatGradeCode || null } : {}),
        ...(dto.educationLevel !== undefined ? { educationLevel: dto.educationLevel } : {}),
        ...(dto.educationMode !== undefined ? { educationMode: dto.educationMode } : {}),
        ...(dto.mediaCharacter !== undefined ? { mediaCharacter: dto.mediaCharacter } : {}),
        ...(dto.specialtyCode !== undefined ? { specialtyCode: dto.specialtyCode || null } : {}),
        ...(dto.methodologyCode !== undefined ? { methodologyCode: dto.methodologyCode || null } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_LEVEL_UPDATED',
      entityType: 'GRADE_LEVEL',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteGrade(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.gradeLevel.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grado / CLEI no encontrado.', HttpStatus.NOT_FOUND);
    }

    const [groupsCount, plansCount] = await Promise.all([
      prisma.academicGroup.count({ where: { gradeLevelId: id, deletedAt: null } }),
      prisma.curriculumPlan.count({ where: { gradeLevelId: id } }),
    ]);

    if (groupsCount > 0 || plansCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El grado tiene ${groupsCount} grupo(s) y ${plansCount} registro(s) de malla curricular. Desactívalo en lugar de eliminarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.gradeLevel.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GRADE_LEVEL_DELETED',
      entityType: 'GRADE_LEVEL',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 4. GRUPOS ACADÉMICOS Y CONTROL DE CUPOS (aca_grupos — SELECT ... FOR UPDATE)
  // ===========================================================================

  async listGroups(
    filters: {
      academicYearId?: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar grupos de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    const groups = await prisma.academicGroup.findMany({
      where: {
        deletedAt: null,
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.campusId
          ? { campusId: filters.campusId }
          : allowedCampuses !== null
            ? { campusId: { in: allowedCampuses } }
            : {}),
        ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
        ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
      },
      orderBy: [
        { academicYear: { yearCode: 'desc' } },
        { gradeLevel: { sortOrder: 'asc' } },
        { code: 'asc' },
      ],
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true, isClosed: true } },
        campus: { select: { id: true, code: true, name: true, isMain: true } },
        shift: { select: { id: true, code: true, name: true, simatCode: true } },
        gradeLevel: {
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            sortOrder: true,
            educationLevel: true,
            educationMode: true,
          },
        },
        homeroomTeacher: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
        _count: {
          select: {
            teacherAssignments: { where: { isActive: true } },
            enrollments: { where: { deletedAt: null } },
            attendanceRecords: true,
          },
        },
        enrollments: {
          where: { deletedAt: null, status: { in: ['INSCRITO', 'MATRICULADO'] } },
          select: { status: true },
        },
      },
    });

    return groups
      .sort(compareSimatGroups)
      .map((g) => {
        const inscribedCount = g.enrollments.filter((e) => e.status === 'INSCRITO').length;
        const matriculatedCount = g.enrollments.filter((e) => e.status === 'MATRICULADO').length;
        const totalEnrollmentsCount = g._count.enrollments;
        const deleteReasons: string[] = [];
        if (totalEnrollmentsCount > 0) {
          deleteReasons.push(`${totalEnrollmentsCount} estudiante(s) registrado(s)`);
        }
        if (g._count.attendanceRecords > 0) {
          deleteReasons.push(`${g._count.attendanceRecords} registro(s) de asistencia`);
        }
        if (g._count.teacherAssignments > 0) {
          deleteReasons.push(`${g._count.teacherAssignments} carga(s) docente(s) activa(s)`);
        }
        const canDelete = deleteReasons.length === 0;
        const deleteBlockReason =
          deleteReasons.length > 0 ? `Protegido: tiene ${deleteReasons.join(', ')}.` : null;
        const { enrollments: _ignoredEnrollments, ...rest } = g;
        return {
          ...rest,
          inscribedCount,
          matriculatedCount,
          totalEnrollmentsCount,
          canDelete,
          deleteBlockReason,
          availableSeats: Math.max(0, g.maxCapacity - g.enrolledCount),
          occupancyPct: g.maxCapacity > 0 ? Math.min(100, Math.round((g.enrolledCount / g.maxCapacity) * 100)) : 0,
        };
      });
  }

  async getOfferStats(
    filters: {
      academicYearId?: string;
      campusId?: string;
      shiftId?: string;
      gradeLevelId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const groups = await this.listGroups(filters, actor);

    const byGradeMap = new Map<
      string,
      {
        gradeLevelId: string;
        gradeCode: string;
        gradeName: string;
        simatGradeCode: string | null;
        sortOrder: number;
        educationLevel: string;
        groupsCount: number;
        maxCapacity: number;
        enrolledCount: number;
        inscribedCount: number;
        availableSeats: number;
        occupancyPct: number;
      }
    >();

    for (const g of groups) {
      const existing = byGradeMap.get(g.gradeLevelId);
      if (existing) {
        existing.groupsCount += 1;
        existing.maxCapacity += g.maxCapacity;
        existing.enrolledCount += g.enrolledCount;
        existing.inscribedCount += g.inscribedCount;
      } else {
        byGradeMap.set(g.gradeLevelId, {
          gradeLevelId: g.gradeLevelId,
          gradeCode: g.gradeLevel.code,
          gradeName: g.gradeLevel.name,
          simatGradeCode: g.gradeLevel.simatGradeCode ?? null,
          sortOrder: g.gradeLevel.sortOrder,
          educationLevel: g.gradeLevel.educationLevel,
          groupsCount: 1,
          maxCapacity: g.maxCapacity,
          enrolledCount: g.enrolledCount,
          inscribedCount: g.inscribedCount,
          availableSeats: 0,
          occupancyPct: 0,
        });
      }
    }

    const byGrade = Array.from(byGradeMap.values())
      .sort((a, b) =>
        compareSimatGrades(
          {
            simatGradeCode: a.simatGradeCode,
            sortOrder: a.sortOrder,
            code: a.gradeCode,
            name: a.gradeName,
          },
          {
            simatGradeCode: b.simatGradeCode,
            sortOrder: b.sortOrder,
            code: b.gradeCode,
            name: b.gradeName,
          },
        ),
      )
      .map((row) => ({
        ...row,
        availableSeats: Math.max(0, row.maxCapacity - row.enrolledCount),
        occupancyPct:
          row.maxCapacity > 0 ? Math.min(100, Math.round((row.enrolledCount / row.maxCapacity) * 100)) : 0,
      }));

    const totals = groups.reduce(
      (acc, g) => {
        acc.groupsCount += 1;
        acc.maxCapacity += g.maxCapacity;
        acc.enrolledCount += g.enrolledCount;
        acc.inscribedCount += g.inscribedCount;
        return acc;
      },
      { groupsCount: 0, maxCapacity: 0, enrolledCount: 0, inscribedCount: 0 },
    );

    return {
      totals: {
        ...totals,
        availableSeats: Math.max(0, totals.maxCapacity - totals.enrolledCount),
        occupancyPct:
          totals.maxCapacity > 0
            ? Math.min(100, Math.round((totals.enrolledCount / totals.maxCapacity) * 100))
            : 0,
      },
      byGrade,
      byGroup: groups.map((g) => ({
        id: g.id,
        code: g.code,
        name: g.name,
        academicYearId: g.academicYearId,
        campusId: g.campusId,
        campusName: g.campus.name,
        shiftId: g.shiftId,
        shiftName: g.shift.name,
        gradeLevelId: g.gradeLevelId,
        gradeCode: g.gradeLevel.code,
        gradeName: g.gradeLevel.name,
        homeroomTeacherId: g.homeroomTeacherId,
        homeroomTeacherName: g.homeroomTeacher
          ? `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`.trim()
          : null,
        maxCapacity: g.maxCapacity,
        enrolledCount: g.enrolledCount,
        inscribedCount: g.inscribedCount,
        totalEnrollmentsCount: g.totalEnrollmentsCount,
        availableSeats: g.availableSeats,
        occupancyPct: g.occupancyPct,
        canDelete: g.canDelete,
        isActive: g.isActive,
      })),
    };
  }

  async createGroup(
    dto: AcademicGroupCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await this.abacService.assertCampusAccess(actor.sub, dto.campusId);

    const [year, campus, shift, grade] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
      prisma.campus.findFirst({ where: { id: dto.campusId, deletedAt: null, isActive: true } }),
      prisma.shift.findFirst({ where: { id: dto.shiftId, isActive: true } }),
      prisma.gradeLevel.findFirst({ where: { id: dto.gradeLevelId, deletedAt: null, isActive: true } }),
    ]);

    if (!year) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El año lectivo no existe.', HttpStatus.BAD_REQUEST);
    }
    if (year.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${year.name} se encuentra cerrado y no admite nuevos grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!campus) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'La sede educativa no existe o está inactiva.', HttpStatus.BAD_REQUEST);
    }
    if (!shift) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'La jornada no existe o está inactiva.', HttpStatus.BAD_REQUEST);
    }
    if (!grade) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El grado/CLEI no existe o está inactivo.', HttpStatus.BAD_REQUEST);
    }

    if (dto.homeroomTeacherId) {
      const teacher = await prisma.teacherProfile.findFirst({
        where: { id: dto.homeroomTeacherId, deletedAt: null, isActive: true },
      });
      if (!teacher) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El docente director de grupo seleccionado no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const existingSameTuple = await prisma.academicGroup.findUnique({
      where: {
        academicYearId_campusId_shiftId_gradeLevelId_code: {
          academicYearId: dto.academicYearId,
          campusId: dto.campusId,
          shiftId: dto.shiftId,
          gradeLevelId: dto.gradeLevelId,
          code: dto.code,
        },
      },
    });
    if (existingSameTuple && !existingSameTuple.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe el grupo "${dto.code}" para ese año, sede, jornada y grado.`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El grupo "${dto.code}" ya existe en esa combinación.` }],
      );
    }

    const normalizedName = dto.name?.trim() || null;

    const created = existingSameTuple?.deletedAt
      ? await prisma.academicGroup.update({
          where: { id: existingSameTuple.id },
          data: {
            name: normalizedName,
            homeroomTeacherId: dto.homeroomTeacherId || null,
            maxCapacity: dto.maxCapacity,
            isActive: dto.isActive ?? true,
            deletedAt: null,
          },
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
            homeroomTeacher: {
              include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
            },
          },
        })
      : await prisma.academicGroup.create({
          data: {
            academicYearId: dto.academicYearId,
            campusId: dto.campusId,
            shiftId: dto.shiftId,
            gradeLevelId: dto.gradeLevelId,
            code: dto.code,
            name: normalizedName,
            homeroomTeacherId: dto.homeroomTeacherId || null,
            maxCapacity: dto.maxCapacity,
            enrolledCount: 0,
            isActive: dto.isActive ?? true,
          },
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
            homeroomTeacher: {
              include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
            },
          },
        });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_CREATED',
      entityType: 'ACADEMIC_GROUP',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return {
      ...created,
      availableSeats: created.maxCapacity,
      occupancyPct: 0,
    };
  }

  async updateGroup(
    id: string,
    dto: AcademicGroupUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicGroup.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, existing.campusId);
    if (dto.campusId && dto.campusId !== existing.campusId) {
      await this.abacService.assertCampusAccess(actor.sub, dto.campusId);
    }

    if (dto.homeroomTeacherId) {
      const teacher = await prisma.teacherProfile.findFirst({
        where: { id: dto.homeroomTeacherId, deletedAt: null, isActive: true },
      });
      if (!teacher) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El docente director de grupo no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const instSettings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );

    const updated = await prisma.$transaction(async (tx) => {
      // Bloqueo pesimista sobre la fila del grupo para validar cambios de cupo máximo de forma atómica
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; max_capacity: number; enrolled_count: number }>
      >`SELECT id, max_capacity, enrolled_count FROM aca_grupos WHERE id = ${id} FOR UPDATE`;

      const locked = lockedRows[0];
      if (!locked) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
      }

      if (
        instSettings.enforceGroupCapacity &&
        dto.maxCapacity !== undefined &&
        dto.maxCapacity < Number(locked.enrolled_count)
      ) {
        throw new DomainException(
          ErrorCode.GROUP_CAPACITY_EXCEEDED,
          `No puedes reducir el cupo máximo a ${dto.maxCapacity} porque actualmente hay ${locked.enrolled_count} estudiante(s) matriculados o inscritos.`,
          HttpStatus.CONFLICT,
          [
            {
              field: 'maxCapacity',
              message: `Debe ser mayor o igual a ${locked.enrolled_count} (cupos ocupados).`,
            },
          ],
        );
      }

      return tx.academicGroup.update({
        where: { id },
        data: {
          ...(dto.academicYearId !== undefined ? { academicYearId: dto.academicYearId } : {}),
          ...(dto.campusId !== undefined ? { campusId: dto.campusId } : {}),
          ...(dto.shiftId !== undefined ? { shiftId: dto.shiftId } : {}),
          ...(dto.gradeLevelId !== undefined ? { gradeLevelId: dto.gradeLevelId } : {}),
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.name !== undefined ? { name: dto.name?.trim() || null } : {}),
          ...(dto.homeroomTeacherId !== undefined ? { homeroomTeacherId: dto.homeroomTeacherId || null } : {}),
          ...(dto.maxCapacity !== undefined ? { maxCapacity: dto.maxCapacity } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true } },
          gradeLevel: { select: { id: true, code: true, name: true } },
          homeroomTeacher: {
            include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
          },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_UPDATED',
      entityType: 'ACADEMIC_GROUP',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: existing,
      after: updated,
    });

    return {
      ...updated,
      availableSeats: Math.max(0, updated.maxCapacity - updated.enrolledCount),
      occupancyPct:
        updated.maxCapacity > 0
          ? Math.min(100, Math.round((updated.enrolledCount / updated.maxCapacity) * 100))
          : 0,
    };
  }

  async recalculateGroupCapacity(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.academicGroup.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, existing.campusId);

    const synced = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${id} FOR UPDATE`;
      const activeCount = await tx.enrollment.count({
        where: {
          academicGroupId: id,
          deletedAt: null,
          status: 'MATRICULADO',
        },
      });
      return tx.academicGroup.update({
        where: { id },
        data: { enrolledCount: activeCount },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_CAPACITY_SYNCED',
      entityType: 'ACADEMIC_GROUP',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { enrolledCount: existing.enrolledCount },
      after: { enrolledCount: synced.enrolledCount, maxCapacity: synced.maxCapacity },
    });

    return {
      ...synced,
      availableSeats: Math.max(0, synced.maxCapacity - synced.enrolledCount),
    };
  }

  async deleteGroup(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicGroup.findUnique({
      where: { id },
      include: { gradeLevel: { select: { name: true } } },
    });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo académico no encontrado.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, target.campusId);

    const targetLabel = formatAcademicGroupLabel(target);

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${id} FOR UPDATE`;

      const [activeEnrollments, allEnrollments, attendanceCount, activeTeacherAssignments, allTeacherAssignments] =
        await Promise.all([
          tx.enrollment.count({ where: { academicGroupId: id, deletedAt: null } }),
          tx.enrollment.count({ where: { academicGroupId: id } }),
          tx.attendanceRecord.count({ where: { academicGroupId: id } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id, isActive: true } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id } }),
        ]);

      if (activeEnrollments > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El grupo ${targetLabel} tiene ${activeEnrollments} estudiante(s) registrado(s). No se puede eliminar mientras existan estudiantes en el grupo.`,
          HttpStatus.CONFLICT,
        );
      }
      if (attendanceCount > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El grupo ${targetLabel} tiene ${attendanceCount} registro(s) históricos de asistencia. Desactívalo en lugar de eliminarlo.`,
          HttpStatus.CONFLICT,
        );
      }
      if (activeTeacherAssignments > 0) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El grupo ${targetLabel} tiene ${activeTeacherAssignments} carga(s) docente(s) activa(s). Retira primero la asignación docente antes de eliminarlo.`,
          HttpStatus.CONFLICT,
        );
      }

      if (allEnrollments === 0 && allTeacherAssignments === 0) {
        await tx.academicGroup.delete({ where: { id } });
      } else {
        await tx.academicGroup.update({
          where: { id },
          data: { deletedAt: new Date(), isActive: false },
        });
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUP_DELETED',
      entityType: 'ACADEMIC_GROUP',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async bulkGenerateGroups(
    dto: AcademicGroupBulkGenerateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    for (const campusId of dto.campusIds) {
      await this.abacService.assertCampusAccess(actor.sub, campusId);
    }

    const [year, campuses, shifts, grades] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
      prisma.campus.findMany({ where: { id: { in: dto.campusIds }, deletedAt: null, isActive: true } }),
      prisma.shift.findMany({ where: { id: { in: dto.shiftIds }, isActive: true } }),
      prisma.gradeLevel.findMany({
        where: { id: { in: dto.gradeLevelIds }, deletedAt: null, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
    ]);

    if (!year) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Año lectivo no encontrado.', HttpStatus.BAD_REQUEST);
    }
    if (year.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año lectivo ${year.name} está cerrado y no permite generar nuevos grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (campuses.length === 0 || shifts.length === 0 || grades.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Verifica que las sedes, jornadas y grados seleccionados se encuentren activos.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const uniqueCodes = Array.from(new Set(dto.groupCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)));
    const totalRequested = campuses.length * shifts.length * grades.length * uniqueCodes.length;
    if (totalRequested > 300) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `La matriz solicitada genera ${totalRequested} grupos (límite máximo por lote: 300). Divide la operación por sede o jornada.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    let createdCount = 0;
    let reactivatedCount = 0;
    let skippedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const campus of campuses) {
        for (const shift of shifts) {
          for (const grade of grades) {
            for (const code of uniqueCodes) {
              const existing = await tx.academicGroup.findUnique({
                where: {
                  academicYearId_campusId_shiftId_gradeLevelId_code: {
                    academicYearId: year.id,
                    campusId: campus.id,
                    shiftId: shift.id,
                    gradeLevelId: grade.id,
                    code,
                  },
                },
              });

              if (existing && !existing.deletedAt) {
                skippedCount += 1;
                continue;
              }

              if (existing && existing.deletedAt) {
                await tx.academicGroup.update({
                  where: { id: existing.id },
                  data: {
                    name: null,
                    maxCapacity: dto.maxCapacity,
                    isActive: true,
                    deletedAt: null,
                  },
                });
                reactivatedCount += 1;
              } else {
                await tx.academicGroup.create({
                  data: {
                    academicYearId: year.id,
                    campusId: campus.id,
                    shiftId: shift.id,
                    gradeLevelId: grade.id,
                    code,
                    name: null,
                    maxCapacity: dto.maxCapacity,
                    enrolledCount: 0,
                    isActive: true,
                  },
                });
                createdCount += 1;
              }
            }
          }
        }
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUPS_BULK_GENERATED',
      entityType: 'ACADEMIC_GROUP',
      entityId: year.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        academicYearId: year.id,
        totalRequested,
        createdCount,
        reactivatedCount,
        skippedCount,
        maxCapacity: dto.maxCapacity,
      },
    });

    return {
      academicYearId: year.id,
      totalRequested,
      createdCount: createdCount + reactivatedCount,
      reactivatedCount,
      skippedCount,
    };
  }

  async cloneGroupsFromYear(
    dto: AcademicGroupCloneYearInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (dto.sourceAcademicYearId === dto.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El año lectivo origen y destino deben ser diferentes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [sourceYear, targetYear] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.sourceAcademicYearId, deletedAt: null } }),
      prisma.academicYear.findFirst({ where: { id: dto.targetAcademicYearId, deletedAt: null } }),
    ]);

    if (!sourceYear || !targetYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo origen o destino no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (targetYear.isClosed) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El año destino ${targetYear.name} está cerrado y no admite nuevos grupos.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    if (dto.campusIds && dto.campusIds.length > 0) {
      for (const cId of dto.campusIds) {
        await this.abacService.assertCampusAccess(actor.sub, cId);
      }
    }

    const sourceGroups = await prisma.academicGroup.findMany({
      where: {
        academicYearId: sourceYear.id,
        deletedAt: null,
        isActive: true,
        ...(dto.campusIds && dto.campusIds.length > 0
          ? { campusId: { in: dto.campusIds } }
          : allowedCampuses !== null
            ? { campusId: { in: allowedCampuses } }
            : {}),
      },
      include: {
        homeroomTeacher: { select: { id: true, isActive: true, deletedAt: true } },
      },
    });

    let createdCount = 0;
    let skippedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const src of sourceGroups) {
        const existing = await tx.academicGroup.findUnique({
          where: {
            academicYearId_campusId_shiftId_gradeLevelId_code: {
              academicYearId: targetYear.id,
              campusId: src.campusId,
              shiftId: src.shiftId,
              gradeLevelId: src.gradeLevelId,
              code: src.code,
            },
          },
        });

        if (existing && !existing.deletedAt) {
          skippedCount += 1;
          continue;
        }

        const homeroomTeacherId =
          dto.copyHomeroomTeachers && src.homeroomTeacher && src.homeroomTeacher.isActive && !src.homeroomTeacher.deletedAt
            ? src.homeroomTeacher.id
            : null;

        if (existing && existing.deletedAt) {
          await tx.academicGroup.update({
            where: { id: existing.id },
            data: {
              name: src.name,
              maxCapacity: src.maxCapacity,
              homeroomTeacherId,
              isActive: true,
              deletedAt: null,
            },
          });
        } else {
          await tx.academicGroup.create({
            data: {
              academicYearId: targetYear.id,
              campusId: src.campusId,
              shiftId: src.shiftId,
              gradeLevelId: src.gradeLevelId,
              code: src.code,
              name: src.name,
              maxCapacity: src.maxCapacity,
              homeroomTeacherId,
              enrolledCount: 0,
              isActive: true,
            },
          });
        }
        createdCount += 1;
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUPS_CLONED',
      entityType: 'ACADEMIC_GROUP',
      entityId: targetYear.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        sourceAcademicYearId: sourceYear.id,
        targetAcademicYearId: targetYear.id,
        createdCount,
        skippedCount,
        copyHomeroomTeachers: dto.copyHomeroomTeachers ?? false,
      },
    });

    return {
      sourceAcademicYearId: sourceYear.id,
      targetAcademicYearId: targetYear.id,
      createdCount,
      skippedCount,
      totalSource: sourceGroups.length,
    };
  }

  async bulkUpdateGroups(
    dto: AcademicGroupBulkUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const sortedItems = [...dto.items].sort((a, b) => a.id.localeCompare(b.id));

    // Validar docentes activos si se envían
    const teacherIds = Array.from(
      new Set(
        sortedItems
          .map((it) => it.homeroomTeacherId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    );
    if (teacherIds.length > 0) {
      const activeTeachers = await prisma.teacherProfile.findMany({
        where: { id: { in: teacherIds }, deletedAt: null, isActive: true },
        select: { id: true },
      });
      const activeSet = new Set(activeTeachers.map((t) => t.id));
      for (const tid of teacherIds) {
        if (!activeSet.has(tid)) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'Uno de los directores de grupo seleccionados no existe o está inactivo.',
            HttpStatus.BAD_REQUEST,
          );
        }
      }
    }

    const cfgBulk = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const instSettingsBulk = resolveInstitutionalSettings(
      cfgBulk?.normativeRulesJson,
      cfgBulk?.normativePresetCode,
    );

    const updatedCount = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const item of sortedItems) {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            campus_id: string;
            code: string;
            name: string | null;
            max_capacity: number;
            enrolled_count: number;
            deleted_at: Date | null;
          }>
        >`SELECT id, campus_id, code, name, max_capacity, enrolled_count, deleted_at FROM aca_grupos WHERE id = ${item.id} FOR UPDATE`;
        const locked = lockedRows[0];
        if (!locked || locked.deleted_at) {
          throw new DomainException(ErrorCode.NOT_FOUND, `Grupo ${item.id} no encontrado.`, HttpStatus.NOT_FOUND);
        }

        await this.abacService.assertCampusAccess(actor.sub, locked.campus_id);

        if (
          instSettingsBulk.enforceGroupCapacity &&
          item.maxCapacity !== undefined &&
          item.maxCapacity < Number(locked.enrolled_count)
        ) {
          throw new DomainException(
            ErrorCode.GROUP_CAPACITY_EXCEEDED,
            `No puedes reducir el cupo de ${formatAcademicGroupShortLabel(locked)} a ${item.maxCapacity} porque tiene ${locked.enrolled_count} estudiante(s) matriculado(s).`,
            HttpStatus.CONFLICT,
          );
        }

        await tx.academicGroup.update({
          where: { id: item.id },
          data: {
            ...(item.maxCapacity !== undefined ? { maxCapacity: item.maxCapacity } : {}),
            ...(item.homeroomTeacherId !== undefined ? { homeroomTeacherId: item.homeroomTeacherId } : {}),
            ...(item.isActive !== undefined ? { isActive: item.isActive } : {}),
          },
        });
        count += 1;
      }
      return count;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_GROUPS_BULK_UPDATED',
      entityType: 'ACADEMIC_GROUP',
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { updatedCount, items: sortedItems },
    });

    return { updatedCount };
  }

  async bulkDeleteGroups(
    dto: AcademicGroupBulkDeleteInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const deletedIds: string[] = [];
    const skipped: Array<{ id: string; name: string; reason: string }> = [];

    for (const id of Array.from(new Set(dto.ids))) {
      const target = await prisma.academicGroup.findUnique({
        where: { id },
        include: { gradeLevel: { select: { name: true } } },
      });
      if (!target || target.deletedAt) {
        skipped.push({ id, name: id, reason: 'Grupo no encontrado o ya eliminado.' });
        continue;
      }
      await this.abacService.assertCampusAccess(actor.sub, target.campusId);

      const targetLabel = formatAcademicGroupLabel(target);

      const blockReason = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM aca_grupos WHERE id = ${id} FOR UPDATE`;

        const [
          activeEnrollments,
          allEnrollments,
          attendanceCount,
          activeTeacherAssignments,
          allTeacherAssignments,
        ] = await Promise.all([
          tx.enrollment.count({ where: { academicGroupId: id, deletedAt: null } }),
          tx.enrollment.count({ where: { academicGroupId: id } }),
          tx.attendanceRecord.count({ where: { academicGroupId: id } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id, isActive: true } }),
          tx.teacherAssignment.count({ where: { academicGroupId: id } }),
        ]);

        if (activeEnrollments > 0) {
          return `Tiene ${activeEnrollments} estudiante(s) registrado(s).`;
        }
        if (attendanceCount > 0) {
          return `Tiene ${attendanceCount} registro(s) históricos de asistencia.`;
        }
        if (activeTeacherAssignments > 0) {
          return `Tiene ${activeTeacherAssignments} carga(s) docente(s) activa(s).`;
        }

        if (allEnrollments === 0 && allTeacherAssignments === 0) {
          await tx.academicGroup.delete({ where: { id } });
        } else {
          await tx.academicGroup.update({
            where: { id },
            data: { deletedAt: new Date(), isActive: false },
          });
        }
        return null;
      });

      if (blockReason) {
        skipped.push({ id, name: targetLabel, reason: blockReason });
        continue;
      }
      deletedIds.push(id);
    }

    if (deletedIds.length > 0) {
      await this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'ACADEMIC_GROUPS_BULK_DELETED',
        entityType: 'ACADEMIC_GROUP',
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: { deletedIds, skippedCount: skipped.length },
      });
    }

    return {
      deletedCount: deletedIds.length,
      blockedCount: skipped.length,
      deletedIds,
      skipped,
    };
  }

  // ===========================================================================
  // 5. ÁREAS Y ASIGNATURAS (aca_areas, aca_asignaturas)
  // ===========================================================================

  async listAreas() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.area.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { subjects: { where: { deletedAt: null } } },
        },
      },
    });
  }

  async createArea(dto: AreaCreateInput, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.area.findUnique({ where: { code: dto.code } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un área con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created =
      existing && existing.deletedAt
        ? await prisma.area.update({
            where: { id: existing.id },
            data: {
              name: dto.name,
              isMandatory: dto.isMandatory ?? true,
              sortOrder: dto.sortOrder,
              deletedAt: null,
            },
          })
        : await prisma.area.create({
            data: {
              code: dto.code,
              name: dto.name,
              isMandatory: dto.isMandatory ?? true,
              sortOrder: dto.sortOrder,
            },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'AREA_CREATED',
      entityType: 'AREA',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateArea(
    id: string,
    dto: AreaUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.area.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Área académica no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.area.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra área con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.area.update({
      where: { id },
      data: {
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.isMandatory !== undefined ? { isMandatory: dto.isMandatory } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'AREA_UPDATED',
      entityType: 'AREA',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteArea(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.area.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Área académica no encontrada.', HttpStatus.NOT_FOUND);
    }

    const activeSubjects = await prisma.subject.count({ where: { areaId: id, deletedAt: null } });
    if (activeSubjects > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El área tiene ${activeSubjects} asignatura(s) activas. Reasigna o archiva primero sus asignaturas.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.area.update({ where: { id }, data: { deletedAt: new Date() } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'AREA_DELETED',
      entityType: 'AREA',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async listSubjects(areaId?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.subject.findMany({
      where: {
        deletedAt: null,
        ...(areaId ? { areaId } : {}),
      },
      orderBy: [{ area: { sortOrder: 'asc' } }, { name: 'asc' }],
      include: {
        area: { select: { id: true, code: true, name: true, isMandatory: true } },
        _count: {
          select: {
            curriculumPlans: true,
            teacherAssignments: { where: { isActive: true } },
          },
        },
      },
    });
  }

  async createSubject(
    dto: SubjectCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const area = await prisma.area.findFirst({ where: { id: dto.areaId, deletedAt: null } });
    if (!area) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El área académica seleccionada no existe.', HttpStatus.BAD_REQUEST);
    }

    const existing = await prisma.subject.findUnique({ where: { code: dto.code } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe una asignatura con el código "${dto.code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${dto.code}" ya está registrado.` }],
      );
    }

    const created =
      existing && existing.deletedAt
        ? await prisma.subject.update({
            where: { id: existing.id },
            data: {
              areaId: dto.areaId,
              name: dto.name,
              description: dto.description || null,
              isActive: dto.isActive ?? true,
              deletedAt: null,
            },
            include: { area: { select: { id: true, code: true, name: true } } },
          })
        : await prisma.subject.create({
            data: {
              areaId: dto.areaId,
              code: dto.code,
              name: dto.name,
              description: dto.description || null,
              isActive: dto.isActive ?? true,
            },
            include: { area: { select: { id: true, code: true, name: true } } },
          });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SUBJECT_CREATED',
      entityType: 'SUBJECT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateSubject(
    id: string,
    dto: SubjectUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.subject.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignatura no encontrada.', HttpStatus.NOT_FOUND);
    }

    if (dto.code && dto.code !== current.code) {
      const dup = await prisma.subject.findFirst({ where: { code: dto.code, id: { not: id } } });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otra asignatura con el código "${dto.code}".`,
          HttpStatus.CONFLICT,
        );
      }
    }

    if (dto.areaId) {
      const area = await prisma.area.findFirst({ where: { id: dto.areaId, deletedAt: null } });
      if (!area) {
        throw new DomainException(ErrorCode.VALIDATION_ERROR, 'El área académica seleccionada no existe.', HttpStatus.BAD_REQUEST);
      }
    }

    const updated = await prisma.subject.update({
      where: { id },
      data: {
        ...(dto.areaId !== undefined ? { areaId: dto.areaId } : {}),
        ...(dto.code !== undefined ? { code: dto.code } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: { area: { select: { id: true, code: true, name: true } } },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SUBJECT_UPDATED',
      entityType: 'SUBJECT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteSubject(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.subject.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignatura no encontrada.', HttpStatus.NOT_FOUND);
    }

    const [plansCount, assignmentsCount] = await Promise.all([
      prisma.curriculumPlan.count({ where: { subjectId: id } }),
      prisma.teacherAssignment.count({ where: { subjectId: id, isActive: true } }),
    ]);

    if (plansCount > 0 || assignmentsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La asignatura está en ${plansCount} malla(s) y ${assignmentsCount} carga(s) docente activa(s). Desactívala en lugar de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.subject.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SUBJECT_DELETED',
      entityType: 'SUBJECT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 6. MALLA CURRICULAR (aca_mallas_curriculares)
  // ===========================================================================

  async listCurriculumPlans(filters: { academicYearId?: string; gradeLevelId?: string }) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const plans = await prisma.curriculumPlan.findMany({
      where: {
        ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
        ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
      },
      orderBy: [
        { academicYear: { yearCode: 'desc' } },
        { gradeLevel: { sortOrder: 'asc' } },
        { subject: { area: { sortOrder: 'asc' } } },
        { subject: { name: 'asc' } },
      ],
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
        subject: {
          include: {
            area: { select: { id: true, code: true, name: true, isMandatory: true, sortOrder: true } },
          },
        },
      },
    });

    return plans
      .sort((a, b) => {
        if (a.academicYear.yearCode !== b.academicYear.yearCode) {
          return b.academicYear.yearCode - a.academicYear.yearCode;
        }
        const gradeCmp = compareSimatGrades(a.gradeLevel, b.gradeLevel);
        if (gradeCmp !== 0) return gradeCmp;
        const areaCmp = (a.subject.area.sortOrder ?? 0) - (b.subject.area.sortOrder ?? 0);
        if (areaCmp !== 0) return areaCmp;
        return a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' });
      })
      .map((p) => ({
        ...p,
        areaWeightPct: Number(p.areaWeightPct),
      }));
  }

  async createCurriculumPlan(
    dto: CurriculumPlanCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [year, grade, subject] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.academicYearId, deletedAt: null } }),
      prisma.gradeLevel.findFirst({ where: { id: dto.gradeLevelId, deletedAt: null } }),
      prisma.subject.findFirst({ where: { id: dto.subjectId, deletedAt: null } }),
    ]);

    if (!year || !grade || !subject) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Verifica que el año lectivo, grado y asignatura existan y estén activos.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const dup = await prisma.curriculumPlan.findUnique({
      where: {
        academicYearId_gradeLevelId_subjectId: {
          academicYearId: dto.academicYearId,
          gradeLevelId: dto.gradeLevelId,
          subjectId: dto.subjectId,
        },
      },
    });

    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `La asignatura "${subject.name}" ya está asignada en la malla de ${grade.name} (${year.name}).`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.curriculumPlan.create({
      data: {
        academicYearId: dto.academicYearId,
        gradeLevelId: dto.gradeLevelId,
        subjectId: dto.subjectId,
        weeklyHours: dto.weeklyHours,
        areaWeightPct: dto.areaWeightPct,
        isRequired: dto.isRequired ?? true,
      },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_CREATED',
      entityType: 'CURRICULUM_PLAN',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return { ...created, areaWeightPct: Number(created.areaWeightPct) };
  }

  async updateCurriculumPlan(
    id: string,
    dto: CurriculumPlanUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.curriculumPlan.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Registro de malla curricular no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.curriculumPlan.update({
      where: { id },
      data: {
        ...(dto.weeklyHours !== undefined ? { weeklyHours: dto.weeklyHours } : {}),
        ...(dto.areaWeightPct !== undefined ? { areaWeightPct: dto.areaWeightPct } : {}),
        ...(dto.isRequired !== undefined ? { isRequired: dto.isRequired } : {}),
      },
      include: {
        academicYear: { select: { id: true, yearCode: true, name: true } },
        gradeLevel: { select: { id: true, code: true, name: true } },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_UPDATED',
      entityType: 'CURRICULUM_PLAN',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return { ...updated, areaWeightPct: Number(updated.areaWeightPct) };
  }

  async deleteCurriculumPlan(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.curriculumPlan.findUnique({ where: { id } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Registro de malla curricular no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.curriculumPlan.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_DELETED',
      entityType: 'CURRICULUM_PLAN',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async cloneCurriculumPlans(
    dto: CurriculumPlanCloneInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    if (dto.sourceAcademicYearId === dto.targetAcademicYearId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El año origen y el año destino deben ser diferentes.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const sourceRows = await prisma.curriculumPlan.findMany({
      where: {
        academicYearId: dto.sourceAcademicYearId,
        ...(dto.gradeLevelId ? { gradeLevelId: dto.gradeLevelId } : {}),
      },
    });

    if (sourceRows.length === 0) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No se encontraron asignaturas en la malla del año origen.',
        HttpStatus.NOT_FOUND,
      );
    }

    let createdCount = 0;
    let skippedCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const row of sourceRows) {
        const exists = await tx.curriculumPlan.findUnique({
          where: {
            academicYearId_gradeLevelId_subjectId: {
              academicYearId: dto.targetAcademicYearId,
              gradeLevelId: row.gradeLevelId,
              subjectId: row.subjectId,
            },
          },
        });
        if (exists) {
          skippedCount += 1;
          continue;
        }
        await tx.curriculumPlan.create({
          data: {
            academicYearId: dto.targetAcademicYearId,
            gradeLevelId: row.gradeLevelId,
            subjectId: row.subjectId,
            weeklyHours: row.weeklyHours,
            areaWeightPct: row.areaWeightPct,
            isRequired: row.isRequired,
          },
        });
        createdCount += 1;
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'CURRICULUM_PLAN_CLONED',
      entityType: 'CURRICULUM_PLAN',
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { ...dto, createdCount, skippedCount },
    });

    return { createdCount, skippedCount, totalSource: sourceRows.length };
  }

  // ===========================================================================
  // 7. DOCENTES (aca_docentes) Y CARGA DOCENTE (aca_carga_docente)
  // ===========================================================================

  async listTeachers() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const teachers = await prisma.teacherProfile.findMany({
      where: { deletedAt: null },
      orderBy: [{ isActive: 'desc' }, { user: { lastName: 'asc' } }],
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            status: true,
          },
        },
        teacherAssignments: {
          where: { isActive: true },
          select: { id: true, weeklyHours: true, academicGroupId: true },
        },
        homeroomGroups: {
          where: { deletedAt: null, isActive: true },
          select: {
            id: true,
            code: true,
            name: true,
            gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true } },
          },
        },
      },
    });

    return teachers.map((t) => ({
      ...t,
      totalWeeklyHours: t.teacherAssignments.reduce((acc, a) => acc + a.weeklyHours, 0),
      activeAssignmentsCount: t.teacherAssignments.length,
    }));
  }

  async listTeacherCandidateUsers() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existingProfiles = await prisma.teacherProfile.findMany({
      where: { deletedAt: null },
      select: { userId: true },
    });
    const linkedIds = new Set(existingProfiles.map((p) => p.userId));

    const users = await prisma.user.findMany({
      where: { deletedAt: null, status: 'ACTIVE' },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      include: {
        userRoles: { include: { role: { select: { code: true, name: true } } } },
      },
    });

    return users
      .filter((u) => !linkedIds.has(u.id))
      .map((u) => ({
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        roles: u.userRoles.map((ur) => ur.role),
      }));
  }

  async createTeacherProfile(
    dto: TeacherProfileCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const user = await prisma.user.findFirst({ where: { id: dto.userId, deletedAt: null } });
    if (!user) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El usuario seleccionado no existe en la institución.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const existing = await prisma.teacherProfile.findUnique({ where: { userId: dto.userId } });
    if (existing && !existing.deletedAt) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Este usuario ya tiene un perfil docente registrado.',
        HttpStatus.CONFLICT,
      );
    }

    if (dto.employeeCode) {
      const codeDup = await prisma.teacherProfile.findFirst({
        where: { employeeCode: dto.employeeCode, ...(existing ? { id: { not: existing.id } } : {}) },
      });
      if (codeDup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El código de empleado "${dto.employeeCode}" ya pertenece a otro docente.`,
          HttpStatus.CONFLICT,
          [{ field: 'employeeCode', message: 'Este código de empleado ya está en uso.' }],
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      // Garantizar que el usuario posea el rol TEACHER si aún no lo tiene
      const teacherRole = await tx.role.findUnique({ where: { code: 'TEACHER' } });
      if (teacherRole) {
        const hasTeacherRole = await tx.userRole.findFirst({
          where: { userId: dto.userId, roleId: teacherRole.id },
        });
        if (!hasTeacherRole) {
          await tx.userRole.create({
            data: { userId: dto.userId, roleId: teacherRole.id, campusId: null },
          });
        }
      }

      if (existing && existing.deletedAt) {
        return tx.teacherProfile.update({
          where: { id: existing.id },
          data: {
            employeeCode: dto.employeeCode || null,
            specialty: dto.specialty || null,
            scalingGrade: dto.scalingGrade || null,
            isActive: dto.isActive ?? true,
            deletedAt: null,
          },
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
          },
        });
      }

      return tx.teacherProfile.create({
        data: {
          userId: dto.userId,
          employeeCode: dto.employeeCode || null,
          specialty: dto.specialty || null,
          scalingGrade: dto.scalingGrade || null,
          isActive: dto.isActive ?? true,
        },
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_PROFILE_CREATED',
      entityType: 'TEACHER_PROFILE',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return created;
  }

  async updateTeacherProfile(
    id: string,
    dto: TeacherProfileUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.teacherProfile.findUnique({ where: { id } });
    if (!current || current.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Perfil docente no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.employeeCode && dto.employeeCode !== current.employeeCode) {
      const dup = await prisma.teacherProfile.findFirst({
        where: { employeeCode: dto.employeeCode, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `El código de empleado "${dto.employeeCode}" ya está en uso.`,
          HttpStatus.CONFLICT,
        );
      }
    }

    const updated = await prisma.teacherProfile.update({
      where: { id },
      data: {
        ...(dto.employeeCode !== undefined ? { employeeCode: dto.employeeCode || null } : {}),
        ...(dto.specialty !== undefined ? { specialty: dto.specialty || null } : {}),
        ...(dto.scalingGrade !== undefined ? { scalingGrade: dto.scalingGrade || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, status: true } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_PROFILE_UPDATED',
      entityType: 'TEACHER_PROFILE',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteTeacherProfile(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.teacherProfile.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Perfil docente no encontrado.', HttpStatus.NOT_FOUND);
    }

    const activeAssignments = await prisma.teacherAssignment.count({
      where: { teacherId: id, isActive: true },
    });
    if (activeAssignments > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El docente tiene ${activeAssignments} carga(s) académicas activas. Retira o reasigna su carga antes de archivarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.teacherProfile.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_PROFILE_DELETED',
      entityType: 'TEACHER_PROFILE',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  async listTeacherAssignments(
    filters: {
      academicYearId?: string;
      teacherId?: string;
      academicGroupId?: string;
      subjectId?: string;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const assignments = await prisma.teacherAssignment.findMany({
      where: {
        ...(filters.teacherId ? { teacherId: filters.teacherId } : {}),
        ...(filters.academicGroupId ? { academicGroupId: filters.academicGroupId } : {}),
        ...(filters.subjectId ? { subjectId: filters.subjectId } : {}),
        academicGroup: {
          deletedAt: null,
          ...(filters.academicYearId ? { academicYearId: filters.academicYearId } : {}),
          ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
        },
      },
      include: {
        teacher: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
        academicGroup: {
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true, simatCode: true } },
            gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
          },
        },
        subject: {
          include: {
            area: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    return assignments.sort((a, b) => {
      const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
      if (groupCmp !== 0) return groupCmp;
      return a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' });
    });
  }

  async createTeacherAssignment(
    dto: TeacherAssignmentCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [teacher, group, subject] = await Promise.all([
      prisma.teacherProfile.findFirst({
        where: { id: dto.teacherId, deletedAt: null, isActive: true },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
      prisma.academicGroup.findFirst({
        where: { id: dto.academicGroupId, deletedAt: null, isActive: true },
        include: { gradeLevel: true, academicYear: true },
      }),
      prisma.subject.findFirst({
        where: { id: dto.subjectId, deletedAt: null, isActive: true },
      }),
    ]);

    if (!teacher) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Docente no encontrado o inactivo.', HttpStatus.BAD_REQUEST);
    }
    if (!group) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Grupo académico no encontrado o inactivo.', HttpStatus.BAD_REQUEST);
    }
    await this.abacService.assertCampusAccess(actor.sub, group.campusId);

    if (!subject) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Asignatura no encontrada o inactiva.', HttpStatus.BAD_REQUEST);
    }

    const dup = await prisma.teacherAssignment.findUnique({
      where: {
        academicGroupId_subjectId_teacherId: {
          academicGroupId: dto.academicGroupId,
          subjectId: dto.subjectId,
          teacherId: dto.teacherId,
        },
      },
    });
    const groupLabel = formatAcademicGroupLabel(group);
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El docente ya tiene asignada "${subject.name}" en ${groupLabel}.`,
        HttpStatus.CONFLICT,
      );
    }

    const created = await prisma.teacherAssignment.create({
      data: {
        teacherId: dto.teacherId,
        academicGroupId: dto.academicGroupId,
        subjectId: dto.subjectId,
        weeklyHours: dto.weeklyHours,
        isActive: dto.isActive ?? true,
      },
      include: {
        teacher: {
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
        academicGroup: {
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
          },
        },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_ASSIGNMENT_CREATED',
      entityType: 'TEACHER_ASSIGNMENT',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    // Alerta SSE en vivo para el docente asignado
    await this.notificationsService
      .notifyUser(teacher.userId, {
        category: 'ACADEMIC_LOAD',
        severity: 'INFO',
        title: `Nueva carga académica asignada (${groupLabel})`,
        message: `Se te asignó ${subject.name} (${dto.weeklyHours} h/sem) en ${groupLabel} (${group.academicYear.name}).`,
        targetUrl: '/docente',
        entityType: 'TEACHER_ASSIGNMENT',
        entityId: created.id,
      })
      .catch(() => {});

    return created;
  }

  async updateTeacherAssignment(
    id: string,
    dto: TeacherAssignmentUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.teacherAssignment.findUnique({
      where: { id },
      include: { academicGroup: true },
    });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignación de carga docente no encontrada.', HttpStatus.NOT_FOUND);
    }

    await this.abacService.assertCampusAccess(actor.sub, current.academicGroup.campusId);

    const updated = await prisma.teacherAssignment.update({
      where: { id },
      data: {
        ...(dto.teacherId !== undefined ? { teacherId: dto.teacherId } : {}),
        ...(dto.weeklyHours !== undefined ? { weeklyHours: dto.weeklyHours } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        teacher: {
          include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
        },
        academicGroup: {
          include: {
            academicYear: { select: { id: true, yearCode: true, name: true } },
            campus: { select: { id: true, code: true, name: true } },
            shift: { select: { id: true, code: true, name: true } },
            gradeLevel: { select: { id: true, code: true, name: true } },
          },
        },
        subject: { include: { area: { select: { id: true, code: true, name: true } } } },
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_ASSIGNMENT_UPDATED',
      entityType: 'TEACHER_ASSIGNMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async deleteTeacherAssignment(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.teacherAssignment.findUnique({
      where: { id },
      include: { academicGroup: true },
    });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignación docente no encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, target.academicGroup.campusId);

    await prisma.teacherAssignment.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'TEACHER_ASSIGNMENT_DELETED',
      entityType: 'TEACHER_ASSIGNMENT',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: target,
    });

    return { id, deleted: true };
  }

  // ===========================================================================
  // 8. PORTAL DOCENTE — MI CARGA ACADÉMICA (ABAC-01)
  // ===========================================================================

  async getMyTeacherLoad(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const teacher = await this.abacService.findTeacherProfileByUserId(actor.sub);
    if (!teacher) {
      return {
        hasProfile: false,
        teacher: null,
        totalWeeklyHours: 0,
        assignments: [],
        homeroomGroups: [],
      };
    }

    const [assignments, homeroomGroups] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacher.id,
          isActive: true,
          academicGroup: { deletedAt: null, isActive: true },
        },
        orderBy: [
          { academicGroup: { academicYear: { yearCode: 'desc' } } },
          { academicGroup: { gradeLevel: { sortOrder: 'asc' } } },
          { academicGroup: { code: 'asc' } },
        ],
        include: {
          academicGroup: {
            include: {
              academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
              campus: { select: { id: true, code: true, name: true } },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
            },
          },
          subject: { include: { area: { select: { id: true, code: true, name: true } } } },
        },
      }),
      prisma.academicGroup.findMany({
        where: { homeroomTeacherId: teacher.id, deletedAt: null, isActive: true },
        include: {
          academicYear: { select: { id: true, yearCode: true, name: true, isCurrent: true } },
          campus: { select: { id: true, code: true, name: true } },
          shift: { select: { id: true, code: true, name: true, simatCode: true } },
          gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true } },
        },
      }),
    ]);

    assignments.sort((a, b) => {
      const groupCmp = compareSimatGroups(a.academicGroup, b.academicGroup);
      if (groupCmp !== 0) return groupCmp;
      return a.subject.name.localeCompare(b.subject.name, 'es', { numeric: true, sensitivity: 'base' });
    });
    homeroomGroups.sort(compareSimatGroups);

    return {
      hasProfile: true,
      teacher,
      totalWeeklyHours: assignments.reduce((acc, a) => acc + a.weeklyHours, 0),
      assignments,
      homeroomGroups,
    };
  }
}
