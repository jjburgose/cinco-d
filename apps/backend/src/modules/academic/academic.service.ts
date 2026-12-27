import { HttpStatus, Injectable } from '@nestjs/common';
import {
  COORDINATOR_TYPE_LABELS,
  ErrorCode,
  resolveAcademicYearStatus,
  type CoordinatorTypeCode,
} from '@cincod/shared-types';
import {
  compareGroupCatalogItems,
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
  type CoordinatorAssignmentBatchSaveInput,
  type CoordinatorCloneYearInput,
  type CurriculumPlanCloneInput,
  type CurriculumPlanCreateInput,
  type CurriculumPlanUpdateInput,
  type GradeLevelCreateInput,
  type GradeLevelUpdateInput,
  type GroupCatalogCreateInput,
  type GroupCatalogUpdateInput,
  type ShiftCreateInput,
  type ShiftUpdateInput,
  type SubjectCreateInput,
  type SubjectUpdateInput,
  type TeacherAssignmentBatchSaveInput,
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

  private async getInactiveCatalogCodes(): Promise<string[]> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const inactive = await prisma.groupCatalog.findMany({
      where: { isActive: false },
      select: { code: true },
    });
    return inactive.map((c) => c.code);
  }

  async getSummary(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);
    const campusFilter = allowedCampuses !== null ? { in: allowedCampuses } : undefined;
    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();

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
          campus: { isActive: true, deletedAt: null },
          shift: { isActive: true },
          gradeLevel: { isActive: true, deletedAt: null },
          ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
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
  // 1. AÑOS LECTIVOS (aca_anios_lectivos: INSCRIPCION / VIGENTE / FINALIZADO)
  // ===========================================================================

  async listAcademicYears(scope?: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const normalizedScope = (scope ?? 'ALL').trim().toUpperCase();

    const allYears = await prisma.academicYear.findMany({
      where: { deletedAt: null },
      orderBy: [{ yearCode: 'desc' }],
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

    if (normalizedScope === 'INSCRIPTION') {
      const inscriptionYear = allYears.find((y) => y.status === 'INSCRIPCION');
      if (inscriptionYear) return [inscriptionYear];
      const currentYear = allYears.find((y) => y.status === 'VIGENTE' || y.isCurrent);
      return currentYear ? [currentYear] : [];
    }

    if (normalizedScope === 'ACTIVE' || normalizedScope === 'ENROLLMENT') {
      return allYears.filter((y) => y.status !== 'FINALIZADO' && !y.isClosed);
    }

    if (normalizedScope === 'DIRECTORY') {
      return allYears.filter((y) => y.status !== 'INSCRIPCION');
    }

    if (normalizedScope === 'OPERATION') {
      const currentYear = allYears.find((y) => y.status === 'VIGENTE' || y.isCurrent);
      return currentYear ? [currentYear] : [];
    }

    return allYears;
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
      const activeYears = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const currentYear = activeYears.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? null;
      const existingInscription = activeYears.find((y) => y.status === 'INSCRIPCION') ?? null;
      const maxExistingYear = activeYears[0] ?? null; // ordenado desc por yearCode

      let targetStatus: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO';
      if (activeYears.length === 0) {
        targetStatus = 'VIGENTE';
      } else if (dto.status) {
        targetStatus = dto.status;
      } else if (dto.isCurrent === true) {
        targetStatus = 'VIGENTE';
      } else if (dto.isClosed === true) {
        targetStatus = 'FINALIZADO';
      } else if (currentYear && dto.yearCode > currentYear.yearCode) {
        targetStatus = 'INSCRIPCION';
      } else if (currentYear && dto.yearCode < currentYear.yearCode) {
        targetStatus = 'FINALIZADO';
      } else {
        targetStatus = 'INSCRIPCION';
      }

      if (targetStatus === 'INSCRIPCION') {
        if (maxExistingYear && dto.yearCode < maxExistingYear.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El estado EN INSCRIPCIÓN solo está permitido para el mayor año lectivo (actualmente existe ${maxExistingYear.yearCode}).`,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: 'yearCode',
                message: `Debe ser mayor o igual al mayor año registrado (${maxExistingYear.yearCode}).`,
              },
            ],
          );
        }
        if (currentYear && dto.yearCode <= currentYear.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Un año lectivo en estado EN INSCRIPCIÓN debe ser posterior al año vigente actual (${currentYear.yearCode}).`,
            HttpStatus.BAD_REQUEST,
            [
              {
                field: 'yearCode',
                message: `Debe ser mayor al año vigente (${currentYear.yearCode}).`,
              },
            ],
          );
        }
        if (existingInscription) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            `Ya existe el año ${existingInscription.yearCode} en estado EN INSCRIPCIÓN. Pásalo a Vigente o finalízalo antes de aperturar otro.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      if (targetStatus === 'VIGENTE') {
        await tx.academicYear.updateMany({
          where: {
            deletedAt: null,
            OR: [{ status: 'VIGENTE' }, { isCurrent: true }, { yearCode: { lt: dto.yearCode } }],
          },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
        await tx.academicYear.updateMany({
          where: {
            deletedAt: null,
            status: 'INSCRIPCION',
            yearCode: { lte: dto.yearCode },
          },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
      }

      const isCurrent = targetStatus === 'VIGENTE';
      const isClosed = targetStatus === 'FINALIZADO';

      if (existing && existing.deletedAt) {
        return tx.academicYear.update({
          where: { id: existing.id },
          data: {
            name: dto.name,
            startsAt: new Date(dto.startsAt),
            endsAt: new Date(dto.endsAt),
            status: targetStatus,
            isCurrent,
            isClosed,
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
          status: targetStatus,
          isCurrent,
          isClosed,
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

    let clonedGroupsCount = 0;
    let clonedPeriodsCount = 0;

    if (
      created.status !== 'FINALIZADO' &&
      !created.isClosed &&
      dto.cloneGroupsFromYearId &&
      dto.cloneGroupsFromYearId !== created.id
    ) {
      const cloned = await this.cloneGroupsFromYear(
        {
          sourceAcademicYearId: dto.cloneGroupsFromYearId,
          targetAcademicYearId: created.id,
          copyHomeroomTeachers: Boolean(dto.copyHomeroomTeachers),
          copyCoordinators: dto.copyCoordinators ?? true,
        },
        actor,
        meta,
      );
      clonedGroupsCount = cloned.createdCount;
    }

    if (
      created.status !== 'FINALIZADO' &&
      !created.isClosed &&
      dto.clonePeriodsFromYearId &&
      dto.clonePeriodsFromYearId !== created.id
    ) {
      const sourceYear = await prisma.academicYear.findFirst({
        where: { id: dto.clonePeriodsFromYearId, deletedAt: null },
        select: { id: true, yearCode: true },
      });
      if (sourceYear) {
        const yearShift = created.yearCode - sourceYear.yearCode;
        const shiftDateYears = (dt: Date) => {
          const next = new Date(dt.getTime());
          next.setUTCFullYear(next.getUTCFullYear() + yearShift);
          return next;
        };
        const sourcePeriods = await prisma.academicPeriod.findMany({
          where: { academicYearId: sourceYear.id },
          orderBy: { periodNumber: 'asc' },
        });
        for (const p of sourcePeriods) {
          const dupPeriod = await prisma.academicPeriod.findUnique({
            where: {
              academicYearId_periodNumber: {
                academicYearId: created.id,
                periodNumber: p.periodNumber,
              },
            },
            select: { id: true },
          });
          if (dupPeriod) continue;
          await prisma.academicPeriod.create({
            data: {
              academicYearId: created.id,
              periodNumber: p.periodNumber,
              name: p.name,
              weightPct: p.weightPct,
              startsAt: shiftDateYears(p.startsAt),
              endsAt: shiftDateYears(p.endsAt),
              gradeEntryOpensAt: shiftDateYears(p.gradeEntryOpensAt),
              gradeEntryClosesAt: shiftDateYears(p.gradeEntryClosesAt),
              status: 'UPCOMING',
              closedAt: null,
            },
          });
          clonedPeriodsCount += 1;
        }
      }
    }

    return {
      ...created,
      clonedGroupsCount,
      clonedPeriodsCount,
    };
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

    const nextYearCode = dto.yearCode ?? current.yearCode;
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

    let nextStatus: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO' = current.status;
    if (dto.status) {
      nextStatus = dto.status;
    } else if (dto.isCurrent === true) {
      nextStatus = 'VIGENTE';
    } else if (dto.isClosed === true) {
      nextStatus = 'FINALIZADO';
    } else if (dto.isClosed === false && current.status === 'FINALIZADO') {
      nextStatus = 'INSCRIPCION';
    }

    if (current.status === 'INSCRIPCION' && nextStatus === 'FINALIZADO') {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Un año en estado EN INSCRIPCIÓN aún no ha cursado vigencia y no puede pasar directamente a FINALIZADO. Si no lo necesitas, elimínalo (si no tiene datos) o pásalo a VIGENTE.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const allActive = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const maxYearCode = Math.max(
        nextYearCode,
        ...allActive.filter((y) => y.id !== id).map((y) => y.yearCode),
      );
      const otherCurrent =
        allActive.find((y) => y.id !== id && (y.status === 'VIGENTE' || y.isCurrent)) ?? null;

      if ((current.status === 'VIGENTE' || current.isCurrent) && nextStatus === 'FINALIZADO') {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Para finalizar el año lectivo VIGENTE utiliza la acción "Finalizar" en el directorio (requiere tener aperturado el siguiente año en estado EN INSCRIPCIÓN).',
          HttpStatus.BAD_REQUEST,
        );
      }

      if (nextStatus === 'INSCRIPCION') {
        if (nextYearCode < maxYearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `El estado EN INSCRIPCIÓN solo está permitido para el mayor año lectivo (${maxYearCode}).`,
            HttpStatus.BAD_REQUEST,
          );
        }
        if (otherCurrent && nextYearCode <= otherCurrent.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Solo un año posterior al vigente actual (${otherCurrent.yearCode}) puede estar en estado EN INSCRIPCIÓN.`,
            HttpStatus.BAD_REQUEST,
          );
        }
        if ((current.status === 'VIGENTE' || current.isCurrent) && !otherCurrent) {
          const prevYear = allActive.find((y) => y.id !== id && y.yearCode < nextYearCode) ?? null;
          if (!prevYear) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              'No puedes pasar el único año lectivo a EN INSCRIPCIÓN sin otro año anterior que asuma como VIGENTE.',
              HttpStatus.BAD_REQUEST,
            );
          }
          await tx.academicYear.update({
            where: { id: prevYear.id },
            data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
          });
        }
        const otherIns = allActive.find((y) => y.id !== id && y.status === 'INSCRIPCION');
        if (otherIns) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            `Ya existe el año ${otherIns.yearCode} en estado EN INSCRIPCIÓN. Pásalo a Vigente o reactiva otro año primero.`,
            HttpStatus.CONFLICT,
          );
        }
      }

      if (nextStatus === 'VIGENTE' && current.status !== 'VIGENTE') {
        const prevVigente = otherCurrent;
        // Cualquier año anterior al nuevo vigente queda FINALIZADO
        await tx.academicYear.updateMany({
          where: {
            deletedAt: null,
            id: { not: id },
            OR: [{ yearCode: { lt: nextYearCode } }, { status: 'VIGENTE' }, { isCurrent: true }],
          },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
        // Si se reactiva un año anterior y el año mayor era el vigente anterior, el mayor pasa automáticamente a INSCRIPCION
        if (
          prevVigente &&
          prevVigente.yearCode > nextYearCode &&
          prevVigente.yearCode === maxYearCode
        ) {
          await tx.academicYear.updateMany({
            where: { deletedAt: null, status: 'INSCRIPCION', id: { not: prevVigente.id } },
            data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
          });
          await tx.academicYear.update({
            where: { id: prevVigente.id },
            data: { status: 'INSCRIPCION', isCurrent: false, isClosed: false },
          });
        }
      }

      return tx.academicYear.update({
        where: { id },
        data: {
          ...(dto.yearCode !== undefined ? { yearCode: nextYearCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
          ...(dto.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
          status: nextStatus,
          isCurrent: nextStatus === 'VIGENTE',
          isClosed: nextStatus === 'FINALIZADO',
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

  async setAcademicYearInscription(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const result = await prisma.$transaction(async (tx) => {
      const allActive = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const maxYear = allActive[0] ?? null;
      if (!maxYear || target.yearCode < maxYear.yearCode) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El estado EN INSCRIPCIÓN solo está permitido para el mayor año lectivo (${maxYear?.yearCode ?? target.yearCode}).`,
          HttpStatus.BAD_REQUEST,
        );
      }

      let restoredVigente: { id: string; yearCode: number; name: string } | null = null;
      if (target.status === 'VIGENTE' || target.isCurrent) {
        const prevYear = allActive.find((y) => y.id !== id && y.yearCode < target.yearCode) ?? null;
        if (!prevYear) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'No puedes pasar el único año lectivo a EN INSCRIPCIÓN porque la institución quedaría sin un año VIGENTE.',
            HttpStatus.BAD_REQUEST,
          );
        }
        await tx.academicYear.update({
          where: { id: prevYear.id },
          data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
        });
        restoredVigente = { id: prevYear.id, yearCode: prevYear.yearCode, name: prevYear.name };
      } else {
        const currentYear =
          allActive.find((y) => y.id !== id && (y.status === 'VIGENTE' || y.isCurrent)) ?? null;
        if (currentYear && target.yearCode <= currentYear.yearCode) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            `Solo un año posterior al año vigente actual (${currentYear.yearCode}) puede habilitarse en estado EN INSCRIPCIÓN.`,
            HttpStatus.BAD_REQUEST,
          );
        }
      }

      await tx.academicYear.updateMany({
        where: { deletedAt: null, id: { not: id }, status: 'INSCRIPCION' },
        data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
      });

      const updated = await tx.academicYear.update({
        where: { id },
        data: { status: 'INSCRIPCION', isCurrent: false, isClosed: false },
      });

      return { updated, restoredVigente };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_SET_INSCRIPTION',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { status: target.status },
      after: {
        id: result.updated.id,
        yearCode: result.updated.yearCode,
        status: result.updated.status,
        restoredVigente: result.restoredVigente,
      },
    });

    return {
      ...result.updated,
      restoredVigente: result.restoredVigente,
    };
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

    const result = await prisma.$transaction(async (tx) => {
      const allActive = await tx.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
      });
      const maxYear = allActive[0] ?? null;
      const prevVigente =
        allActive.find((y) => y.id !== id && (y.status === 'VIGENTE' || y.isCurrent)) ?? null;

      // Cualquier vigente anterior y años anteriores al nuevo vigente pasan a FINALIZADO
      await tx.academicYear.updateMany({
        where: {
          deletedAt: null,
          id: { not: id },
          OR: [{ status: 'VIGENTE' }, { isCurrent: true }, { yearCode: { lt: target.yearCode } }],
        },
        data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
      });

      // Si se reactiva un año anterior (ej. 2026) y el mayor año (ej. 2027) estaba VIGENTE, el mayor vuelve automáticamente a INSCRIPCION
      let movedToInscription: { id: string; yearCode: number; name: string } | null = null;
      if (
        prevVigente &&
        maxYear &&
        prevVigente.id === maxYear.id &&
        prevVigente.yearCode > target.yearCode
      ) {
        await tx.academicYear.updateMany({
          where: { deletedAt: null, status: 'INSCRIPCION', id: { not: prevVigente.id } },
          data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
        });
        await tx.academicYear.update({
          where: { id: prevVigente.id },
          data: { status: 'INSCRIPCION', isCurrent: false, isClosed: false },
        });
        movedToInscription = {
          id: prevVigente.id,
          yearCode: prevVigente.yearCode,
          name: prevVigente.name,
        };
      }

      const updated = await tx.academicYear.update({
        where: { id },
        data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
      });

      return { updated, movedToInscription };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_SET_CURRENT',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        id: result.updated.id,
        yearCode: result.updated.yearCode,
        name: result.updated.name,
        status: result.updated.status,
        movedToInscription: result.movedToInscription,
      },
    });

    return {
      ...result.updated,
      movedToInscription: result.movedToInscription,
    };
  }

  async finalizeAcademicYear(
    id: string,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.academicYear.findUnique({ where: { id } });
    if (!target || target.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (target.status !== 'VIGENTE' && !target.isCurrent) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'La opción Finalizar aplica únicamente al año lectivo VIGENTE actual (un año en Inscripción aún no ha iniciado y un año Finalizado ya se encuentra cerrado).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const nextInscription = await tx.academicYear.findFirst({
        where: {
          deletedAt: null,
          id: { not: id },
          status: 'INSCRIPCION',
          yearCode: { gt: target.yearCode },
        },
        orderBy: { yearCode: 'asc' },
      });

      if (!nextInscription) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `Antes de finalizar el año vigente (${target.yearCode}), apertura primero el siguiente año lectivo (${target.yearCode + 1}) en estado EN INSCRIPCIÓN para que asuma como nuevo año vigente sin dejar la institución sin vigencia activa.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      // Finalizar el vigente actual (y cualquier año previo abierto) y promover automáticamente el año EN INSCRIPCIÓN a VIGENTE
      await tx.academicYear.updateMany({
        where: {
          deletedAt: null,
          id: { not: nextInscription.id },
          OR: [{ id }, { status: 'VIGENTE' }, { isCurrent: true }, { yearCode: { lt: nextInscription.yearCode } }],
        },
        data: { status: 'FINALIZADO', isCurrent: false, isClosed: true },
      });

      const finalized = await tx.academicYear.findUniqueOrThrow({ where: { id } });
      const promoted = await tx.academicYear.update({
        where: { id: nextInscription.id },
        data: { status: 'VIGENTE', isCurrent: true, isClosed: false },
      });

      return { finalized, promoted };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ACADEMIC_YEAR_FINALIZED',
      entityType: 'ACADEMIC_YEAR',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { status: target.status },
      after: {
        finalizedYear: {
          id: result.finalized.id,
          yearCode: result.finalized.yearCode,
          status: result.finalized.status,
        },
        promotedToCurrentYear: {
          id: result.promoted.id,
          yearCode: result.promoted.yearCode,
          name: result.promoted.name,
          status: result.promoted.status,
        },
      },
    });

    return {
      ...result.finalized,
      promotedYear: {
        id: result.promoted.id,
        yearCode: result.promoted.yearCode,
        name: result.promoted.name,
        status: result.promoted.status,
      },
    };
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
      data: { deletedAt: new Date(), status: 'FINALIZADO', isCurrent: false, isClosed: true },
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

  async listShifts(onlyActive = false) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const shifts = await prisma.shift.findMany({
      where: onlyActive ? { isActive: true } : undefined,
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

  async listGrades(onlyActive = false) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const grades = await prisma.gradeLevel.findMany({
      where: {
        deletedAt: null,
        ...(onlyActive ? { isActive: true } : {}),
      },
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
  // 3.5 CATÁLOGO MAESTRO DE GRUPOS (aca_catalogo_grupos)
  // ===========================================================================

  async listGroupCatalog(onlyActive = false) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [items, groupCounts] = await Promise.all([
      prisma.groupCatalog.findMany({
        where: onlyActive ? { isActive: true } : undefined,
      }),
      prisma.academicGroup.groupBy({
        by: ['code'],
        where: { deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    const countByCode = new Map<string, number>();
    for (const row of groupCounts) {
      countByCode.set(row.code.trim().toUpperCase(), row._count._all);
    }

    return items
      .sort(compareGroupCatalogItems)
      .map((item) => ({
        ...item,
        _count: {
          groups: countByCode.get(item.code.trim().toUpperCase()) ?? 0,
        },
      }));
  }

  async createGroupCatalog(
    dto: GroupCatalogCreateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const code = dto.code.trim().toUpperCase();
    const dup = await prisma.groupCatalog.findUnique({ where: { code } });
    if (dup) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un grupo en el catálogo con el código "${code}".`,
        HttpStatus.CONFLICT,
        [{ field: 'code', message: `El código "${code}" ya está registrado.` }],
      );
    }

    const created = await prisma.groupCatalog.create({
      data: {
        code,
        name: dto.name?.trim() || null,
        sortOrder: dto.sortOrder ?? 0,
        isActive: dto.isActive ?? true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_CATALOG_CREATED',
      entityType: 'GROUP_CATALOG',
      entityId: created.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: created,
    });

    return { ...created, _count: { groups: 0 } };
  }

  async updateGroupCatalog(
    id: string,
    dto: GroupCatalogUpdateInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.groupCatalog.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo del catálogo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextCode = dto.code !== undefined ? dto.code.trim().toUpperCase() : current.code;
    const nextName = dto.name !== undefined ? dto.name?.trim() || null : current.name;
    const codeChanged = nextCode !== current.code;

    if (codeChanged) {
      const dup = await prisma.groupCatalog.findFirst({
        where: { code: nextCode, id: { not: id } },
      });
      if (dup) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          `Ya existe otro grupo en el catálogo con el código SIMAT "${nextCode}".`,
          HttpStatus.CONFLICT,
          [{ field: 'code', message: `El código "${nextCode}" ya está registrado.` }],
        );
      }
    }

    const { updated, propagatedGroupsCount } = await prisma.$transaction(async (tx) => {
      let updatedGroups = 0;

      if (codeChanged) {
        const linkedGroups = await tx.academicGroup.findMany({
          where: { code: current.code },
          select: {
            id: true,
            academicYearId: true,
            campusId: true,
            shiftId: true,
            gradeLevelId: true,
            deletedAt: true,
          },
        });

        if (linkedGroups.length > 0) {
          const existingTargetGroups = await tx.academicGroup.findMany({
            where: { code: nextCode },
            select: {
              id: true,
              academicYearId: true,
              campusId: true,
              shiftId: true,
              gradeLevelId: true,
              deletedAt: true,
              _count: {
                select: {
                  enrollments: true,
                  attendanceRecords: true,
                  teacherAssignments: true,
                },
              },
            },
          });

          const targetByTuple = new Map(
            existingTargetGroups.map((g) => [
              `${g.academicYearId}|${g.campusId}|${g.shiftId}|${g.gradeLevelId}`,
              g,
            ]),
          );

          for (const grp of linkedGroups) {
            const tupleKey = `${grp.academicYearId}|${grp.campusId}|${grp.shiftId}|${grp.gradeLevelId}`;
            const collision = targetByTuple.get(tupleKey);
            if (!collision) continue;

            if (!collision.deletedAt) {
              throw new DomainException(
                ErrorCode.CONFLICT,
                `No se puede cambiar el código "${current.code}" a "${nextCode}" porque ya existe un grupo ofertado con el código "${nextCode}" en el mismo año, sede, jornada y grado.`,
                HttpStatus.CONFLICT,
                [{ field: 'code', message: `El código "${nextCode}" colisiona con un grupo ofertado existente.` }],
              );
            }

            // Si la colisión es con un registro eliminado sin dependencias, limpiarlo para permitir el renombrado
            const hasDeps =
              collision._count.enrollments > 0 ||
              collision._count.attendanceRecords > 0 ||
              collision._count.teacherAssignments > 0;
            if (hasDeps) {
              throw new DomainException(
                ErrorCode.CONFLICT,
                `No se puede cambiar el código "${current.code}" a "${nextCode}" porque existe un registro histórico con el código "${nextCode}" en la misma combinación académica.`,
                HttpStatus.CONFLICT,
                [{ field: 'code', message: `Existe un registro histórico con código "${nextCode}".` }],
              );
            }
            await tx.academicGroup.delete({ where: { id: collision.id } });
          }

          const renameRes = await tx.academicGroup.updateMany({
            where: { code: current.code },
            data: {
              code: nextCode,
              ...(dto.syncGroupNames && dto.name !== undefined ? { name: nextName } : {}),
            },
          });
          updatedGroups = renameRes.count;
        }
      } else if (dto.syncGroupNames && dto.name !== undefined) {
        const nameRes = await tx.academicGroup.updateMany({
          where: { code: current.code, deletedAt: null },
          data: { name: nextName },
        });
        updatedGroups = nameRes.count;
      }

      const saved = await tx.groupCatalog.update({
        where: { id },
        data: {
          ...(dto.code !== undefined ? { code: nextCode } : {}),
          ...(dto.name !== undefined ? { name: nextName } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      return { updated: saved, propagatedGroupsCount: updatedGroups };
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_CATALOG_UPDATED',
      entityType: 'GROUP_CATALOG',
      entityId: id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: current,
      after: { ...updated, propagatedGroupsCount },
    });

    const groupsCount = await prisma.academicGroup.count({
      where: { code: updated.code, deletedAt: null },
    });

    return { ...updated, propagatedGroupsCount, _count: { groups: groupsCount } };
  }

  async deleteGroupCatalog(id: string, actor: TenantAccessJwtPayload, meta: RequestAuditMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const target = await prisma.groupCatalog.findUnique({ where: { id } });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Grupo del catálogo no encontrado.', HttpStatus.NOT_FOUND);
    }

    const groupsCount = await prisma.academicGroup.count({
      where: { code: target.code, deletedAt: null },
    });
    if (groupsCount > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El grupo "${target.code}" está asociado a ${groupsCount} grupo(s) ofertado(s). Desactívalo en lugar de eliminarlo.`,
        HttpStatus.CONFLICT,
      );
    }

    await prisma.groupCatalog.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_CATALOG_DELETED',
      entityType: 'GROUP_CATALOG',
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
      onlyActive?: boolean;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [allowedCampuses, coordinatorGroupIds] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, filters.academicYearId, 'ANY'),
    ]);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar grupos de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (coordinatorGroupIds !== null && coordinatorGroupIds.length === 0) {
      return [];
    }

    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();
    const inactiveCodeSet = new Set(inactiveCatalogCodes.map((c) => c.trim().toUpperCase()));

    const groups = await prisma.academicGroup.findMany({
      where: {
        deletedAt: null,
        ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
        ...(filters.onlyActive
          ? {
              isActive: true,
              campus: { isActive: true, deletedAt: null },
              shift: { isActive: true },
              gradeLevel: { isActive: true, deletedAt: null },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
            }
          : {}),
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
        academicYear: {
          select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
        },
        campus: { select: { id: true, code: true, name: true, isMain: true, isActive: true } },
        shift: { select: { id: true, code: true, name: true, simatCode: true, isActive: true } },
        gradeLevel: {
          select: {
            id: true,
            code: true,
            name: true,
            simatGradeCode: true,
            sortOrder: true,
            educationLevel: true,
            educationMode: true,
            isActive: true,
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
        const catalogActive = !inactiveCodeSet.has(g.code.trim().toUpperCase());
        const isEffectivelyActive =
          g.isActive && g.campus.isActive && g.shift.isActive && g.gradeLevel.isActive && catalogActive;
        const { enrollments: _ignoredEnrollments, ...rest } = g;
        return {
          ...rest,
          catalogActive,
          isEffectivelyActive,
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
      onlyActive?: boolean;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const groups = await this.listGroups({ ...filters, onlyActive: filters.onlyActive ?? true }, actor);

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

    const normalizedCode = dto.code.trim().toUpperCase();
    const catalogEntry = await prisma.groupCatalog.findUnique({ where: { code: normalizedCode } });
    if (catalogEntry && !catalogEntry.isActive) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El grupo "${normalizedCode}" se encuentra inactivo en el Catálogo de Grupos. Actívalo primero en Configuración → Catálogo de Grupos.`,
        HttpStatus.BAD_REQUEST,
        [{ field: 'code', message: `El grupo "${normalizedCode}" está inactivo en el catálogo.` }],
      );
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

    const normalizedName =
      dto.name !== undefined ? dto.name?.trim() || null : catalogEntry?.name?.trim() || null;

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
      const nextCampus = await prisma.campus.findFirst({
        where: { id: dto.campusId, deletedAt: null, isActive: true },
      });
      if (!nextCampus) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La sede seleccionada no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'campusId', message: 'Selecciona una sede activa.' }],
        );
      }
    }
    if (dto.shiftId && dto.shiftId !== existing.shiftId) {
      const nextShift = await prisma.shift.findFirst({
        where: { id: dto.shiftId, isActive: true },
      });
      if (!nextShift) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La jornada seleccionada no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'shiftId', message: 'Selecciona una jornada activa.' }],
        );
      }
    }
    if (dto.gradeLevelId && dto.gradeLevelId !== existing.gradeLevelId) {
      const nextGrade = await prisma.gradeLevel.findFirst({
        where: { id: dto.gradeLevelId, deletedAt: null, isActive: true },
      });
      if (!nextGrade) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grado/CLEI seleccionado no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'gradeLevelId', message: 'Selecciona un grado activo.' }],
        );
      }
    }
    if (dto.code && dto.code.trim().toUpperCase() !== existing.code.trim().toUpperCase()) {
      const catEntry = await prisma.groupCatalog.findUnique({
        where: { code: dto.code.trim().toUpperCase() },
      });
      if (catEntry && !catEntry.isActive) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El grupo "${dto.code}" está inactivo en el Catálogo de Grupos.`,
          HttpStatus.BAD_REQUEST,
          [{ field: 'code', message: 'Selecciona un grupo activo del catálogo.' }],
        );
      }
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
    const catalogEntries = await prisma.groupCatalog.findMany({
      where: { code: { in: uniqueCodes } },
      select: { code: true, name: true, isActive: true },
    });
    const inactiveCodesInRequest = catalogEntries.filter((c) => !c.isActive);
    if (inactiveCodesInRequest.length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `Los siguientes códigos están inactivos en el Catálogo de Grupos: ${inactiveCodesInRequest.map((c) => c.code).join(', ')}.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    const catalogNameByCode = new Map(
      catalogEntries.map((c) => [c.code.trim().toUpperCase(), c.name?.trim() || null]),
    );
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
              const defaultCatalogName = catalogNameByCode.get(code) ?? null;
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
                    name: defaultCatalogName,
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
                    name: defaultCatalogName,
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

    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();
    const sourceGroups = await prisma.academicGroup.findMany({
      where: {
        academicYearId: sourceYear.id,
        deletedAt: null,
        isActive: true,
        campus: { isActive: true, deletedAt: null },
        shift: { isActive: true },
        gradeLevel: { isActive: true, deletedAt: null },
        ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
        ...(dto.campusIds && dto.campusIds.length > 0
          ? { campusId: { in: dto.campusIds } }
          : allowedCampuses !== null
            ? { campusId: { in: allowedCampuses } }
            : {}),
      },
      include: {
        homeroomTeacher: { select: { id: true, isActive: true, deletedAt: true } },
        coordinatorAssignments: {
          where: { isActive: true },
          include: {
            user: { select: { id: true, status: true, deletedAt: true } },
          },
        },
      },
    });

    let createdCount = 0;
    let skippedCount = 0;
    let copiedCoordinatorsCount = 0;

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

        let targetGroupId: string;
        if (existing && existing.deletedAt) {
          const restored = await tx.academicGroup.update({
            where: { id: existing.id },
            data: {
              name: src.name,
              maxCapacity: src.maxCapacity,
              homeroomTeacherId,
              isActive: true,
              deletedAt: null,
            },
          });
          targetGroupId = restored.id;
        } else {
          const created = await tx.academicGroup.create({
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
          targetGroupId = created.id;
        }
        createdCount += 1;

        if (dto.copyCoordinators !== false && src.coordinatorAssignments.length > 0) {
          for (const ca of src.coordinatorAssignments) {
            if (!ca.user || ca.user.deletedAt || ca.user.status !== 'ACTIVE') continue;
            await tx.groupCoordinatorAssignment.upsert({
              where: {
                academicGroupId_coordinatorType: {
                  academicGroupId: targetGroupId,
                  coordinatorType: ca.coordinatorType,
                },
              },
              update: {
                academicYearId: targetYear.id,
                userId: ca.userId,
                isActive: true,
                notes: ca.notes,
              },
              create: {
                academicYearId: targetYear.id,
                academicGroupId: targetGroupId,
                userId: ca.userId,
                coordinatorType: ca.coordinatorType,
                isActive: true,
                notes: ca.notes,
              },
            });
            copiedCoordinatorsCount += 1;
          }
        }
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
        copyCoordinators: dto.copyCoordinators ?? true,
        copiedCoordinatorsCount,
      },
    });

    return {
      sourceAcademicYearId: sourceYear.id,
      targetAcademicYearId: targetYear.id,
      createdCount,
      skippedCount,
      copiedCoordinatorsCount,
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
      prisma.gradeLevel.findFirst({ where: { id: dto.gradeLevelId, deletedAt: null, isActive: true } }),
      prisma.subject.findFirst({ where: { id: dto.subjectId, deletedAt: null, isActive: true } }),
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
    const inactiveCatalogCodes = await this.getInactiveCatalogCodes();
    const [teacher, group, subject] = await Promise.all([
      prisma.teacherProfile.findFirst({
        where: { id: dto.teacherId, deletedAt: null, isActive: true },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
      prisma.academicGroup.findFirst({
        where: {
          id: dto.academicGroupId,
          deletedAt: null,
          isActive: true,
          campus: { isActive: true, deletedAt: null },
          shift: { isActive: true },
          gradeLevel: { isActive: true, deletedAt: null },
          ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
        },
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

    if (dto.teacherId && dto.teacherId !== current.teacherId) {
      const targetTeacher = await prisma.teacherProfile.findFirst({
        where: { id: dto.teacherId, deletedAt: null, isActive: true },
        select: { id: true },
      });
      if (!targetTeacher) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El docente seleccionado no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const duplicate = await prisma.teacherAssignment.findUnique({
        where: {
          academicGroupId_subjectId_teacherId: {
            academicGroupId: current.academicGroupId,
            subjectId: current.subjectId,
            teacherId: dto.teacherId,
          },
        },
        include: { _count: { select: { activities: true, periodGrades: true } } },
      });

      if (duplicate && duplicate.id !== current.id) {
        if (duplicate.isActive) {
          throw new DomainException(
            ErrorCode.CONFLICT,
            'El docente destino ya tiene esta asignatura activa en el mismo grupo.',
            HttpStatus.CONFLICT,
          );
        }
        // Si existe una asignación histórica inactiva del docente destino, migramos sus registros antes de reasignar
        await prisma.$transaction(async (tx) => {
          if (duplicate._count.activities > 0) {
            await tx.gradeActivity.updateMany({
              where: { teacherAssignmentId: duplicate.id },
              data: { teacherAssignmentId: current.id },
            });
          }
          if (duplicate._count.periodGrades > 0) {
            await tx.periodSubjectGrade.updateMany({
              where: { teacherAssignmentId: duplicate.id },
              data: { teacherAssignmentId: current.id },
            });
          }
          await tx.teacherAssignment.delete({ where: { id: duplicate.id } });
        });
      }
    }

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
      include: {
        academicGroup: true,
        _count: { select: { activities: true, periodGrades: true } },
      },
    });
    if (!target) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Asignación docente no encontrada.', HttpStatus.NOT_FOUND);
    }
    await this.abacService.assertCampusAccess(actor.sub, target.academicGroup.campusId);

    if (target._count.activities > 0 || target._count.periodGrades > 0) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Esta asignación ya tiene ${target._count.activities} actividad(es) y ${target._count.periodGrades} calificación(es) registrada(s). Para no perder las notas, cambia de docente en el tablero o desactiva la asignación en lugar de eliminarla.`,
        HttpStatus.CONFLICT,
      );
    }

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

  async batchSaveTeacherAssignments(
    dto: TeacherAssignmentBatchSaveInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    // Deduplicar operaciones por clave canónica (prevalece el último valor enviado)
    const assignmentOpsMap = new Map<
      string,
      { academicGroupId: string; subjectId: string; teacherId: string | null; weeklyHours?: number }
    >();
    for (const item of dto.assignments) {
      assignmentOpsMap.set(`${item.academicGroupId}:${item.subjectId}`, item);
    }
    const assignmentOps = Array.from(assignmentOpsMap.values());

    const homeroomOpsMap = new Map<string, { academicGroupId: string; homeroomTeacherId: string | null }>();
    for (const item of dto.homeroomChanges) {
      homeroomOpsMap.set(item.academicGroupId, item);
    }
    const homeroomOps = Array.from(homeroomOpsMap.values());

    const assignmentGroupIds = Array.from(new Set(assignmentOps.map((a) => a.academicGroupId)));
    const uniqueGroupIds = Array.from(
      new Set([...assignmentGroupIds, ...homeroomOps.map((h) => h.academicGroupId)]),
    );
    const uniqueSubjectIds = Array.from(new Set(assignmentOps.map((a) => a.subjectId)));
    const uniqueTeacherIds = Array.from(
      new Set([
        ...assignmentOps
          .map((a) => a.teacherId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
        ...homeroomOps
          .map((h) => h.homeroomTeacherId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ]),
    );

    // Una sola ronda en paralelo para validar año, permisos ABAC-04, grupos, asignaturas, docentes y malla
    const [academicYear, allowedCampuses, groups, subjects, teachers, curriculumPlans] =
      await Promise.all([
        prisma.academicYear.findFirst({
          where: { id: dto.academicYearId, deletedAt: null },
          select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
        }),
        this.abacService.getUserAllowedCampusIds(actor.sub),
        prisma.academicGroup.findMany({
          where: { id: { in: uniqueGroupIds }, deletedAt: null },
          include: {
            gradeLevel: { select: { id: true, code: true, name: true, simatGradeCode: true } },
            academicYear: { select: { id: true, yearCode: true, name: true } },
          },
        }),
        uniqueSubjectIds.length > 0
          ? prisma.subject.findMany({
              where: { id: { in: uniqueSubjectIds }, deletedAt: null, isActive: true },
              select: { id: true, name: true, code: true },
            })
          : Promise.resolve([]),
        uniqueTeacherIds.length > 0
          ? prisma.teacherProfile.findMany({
              where: { id: { in: uniqueTeacherIds }, deletedAt: null, isActive: true },
              include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
            })
          : Promise.resolve([]),
        uniqueSubjectIds.length > 0
          ? prisma.curriculumPlan.findMany({
              where: {
                academicYearId: dto.academicYearId,
                subjectId: { in: uniqueSubjectIds },
              },
              select: { gradeLevelId: true, subjectId: true, weeklyHours: true },
            })
          : Promise.resolve([]),
      ]);

    if (!academicYear) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    if (resolveAcademicYearStatus(academicYear) === 'FINALIZADO' || academicYear.isClosed) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'No es posible modificar la carga académica de un año lectivo finalizado.',
        HttpStatus.CONFLICT,
      );
    }

    const groupMap = new Map(groups.map((g) => [g.id, g]));
    for (const gid of uniqueGroupIds) {
      const grp = groupMap.get(gid);
      if (!grp || !grp.isActive) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Uno de los grupos seleccionados no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (grp.academicYearId !== academicYear.id) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El grupo ${formatAcademicGroupLabel(grp)} no pertenece al año lectivo ${academicYear.yearCode}.`,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (allowedCampuses !== null && !allowedCampuses.includes(grp.campusId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
          'No tienes permisos para administrar la carga académica de una de las sedes seleccionadas.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    for (const sid of uniqueSubjectIds) {
      if (!subjectMap.has(sid)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Una de las asignaturas seleccionadas no existe o está inactiva.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const teacherMap = new Map(teachers.map((t) => [t.id, t]));
    for (const tid of uniqueTeacherIds) {
      if (!teacherMap.has(tid)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Uno de los docentes seleccionados no existe o está inactivo.',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const planHoursMap = new Map(
      curriculumPlans.map((p) => [`${p.gradeLevelId}:${p.subjectId}`, p.weeklyHours]),
    );

    const notificationAccumulator = new Map<
      string,
      { userId: string; assigned: string[]; reassigned: string[]; homerooms: string[] }
    >();
    const touchNotification = (teacherId: string) => {
      let bucket = notificationAccumulator.get(teacherId);
      if (!bucket) {
        const t = teacherMap.get(teacherId)!;
        bucket = { userId: t.userId, assigned: [], reassigned: [], homerooms: [] };
        notificationAccumulator.set(teacherId, bucket);
      }
      return bucket;
    };

    const effectiveHomeroomUpdates: Array<{
      academicGroupId: string;
      homeroomTeacherId: string | null;
      homeroomTeacher: {
        id: string;
        user: { id: string; email: string; firstName: string; lastName: string };
      } | null;
    }> = [];

    const summary = await prisma.$transaction(async (tx) => {
      let assignedCount = 0;
      let reassignedCount = 0;
      let unassignedCount = 0;
      let deactivatedWithGradesCount = 0;
      let homeroomUpdatedCount = 0;

      // 1 sola consulta para cargar TODAS las asignaciones existentes del lote
      const allExistingRows =
        assignmentOps.length > 0
          ? await tx.teacherAssignment.findMany({
              where: {
                academicGroupId: { in: assignmentGroupIds },
                subjectId: { in: uniqueSubjectIds },
              },
              include: {
                _count: { select: { activities: true, periodGrades: true } },
              },
            })
          : [];

      const existingBySlot = new Map<string, typeof allExistingRows>();
      for (const row of allExistingRows) {
        const k = `${row.academicGroupId}:${row.subjectId}`;
        const list = existingBySlot.get(k);
        if (list) list.push(row);
        else existingBySlot.set(k, [row]);
      }

      const toCreate: Array<{
        teacherId: string;
        academicGroupId: string;
        subjectId: string;
        weeklyHours: number;
        isActive: boolean;
      }> = [];
      const toDeleteIds: string[] = [];
      const toDeactivateIds: string[] = [];
      const bulkSingleUpdates = new Map<
        string,
        { teacherId: string; weeklyHours: number; ids: string[] }
      >();
      const multiRowMergeOps: Array<{
        canonicalId: string;
        secondaryRows: typeof allExistingRows;
        teacherId: string;
        weeklyHours: number;
      }> = [];

      for (const op of assignmentOps) {
        const group = groupMap.get(op.academicGroupId)!;
        const subject = subjectMap.get(op.subjectId)!;
        const groupLabel = formatAcademicGroupLabel(group);
        const existingRows = existingBySlot.get(`${op.academicGroupId}:${op.subjectId}`) ?? [];

        if (op.teacherId === null) {
          for (const row of existingRows) {
            const hasGradesData = row._count.activities > 0 || row._count.periodGrades > 0;
            if (!hasGradesData) {
              toDeleteIds.push(row.id);
              if (row.isActive) unassignedCount += 1;
            } else if (row.isActive) {
              toDeactivateIds.push(row.id);
              unassignedCount += 1;
              deactivatedWithGradesCount += 1;
            }
          }
          continue;
        }

        const activeRows = existingRows.filter((r) => r.isActive);
        const resolvedHours =
          op.weeklyHours ??
          planHoursMap.get(`${group.gradeLevelId}:${op.subjectId}`) ??
          activeRows[0]?.weeklyHours ??
          existingRows[0]?.weeklyHours ??
          1;

        if (
          existingRows.length === 1 &&
          existingRows[0].isActive &&
          existingRows[0].teacherId === op.teacherId
        ) {
          if (existingRows[0].weeklyHours !== resolvedHours) {
            const key = `${op.teacherId}|${resolvedHours}`;
            const bucket = bulkSingleUpdates.get(key) ?? {
              teacherId: op.teacherId,
              weeklyHours: resolvedHours,
              ids: [],
            };
            bucket.ids.push(existingRows[0].id);
            bulkSingleUpdates.set(key, bucket);
          }
          continue;
        }

        if (existingRows.length === 0) {
          toCreate.push({
            teacherId: op.teacherId,
            academicGroupId: op.academicGroupId,
            subjectId: op.subjectId,
            weeklyHours: resolvedHours,
            isActive: true,
          });
          assignedCount += 1;
          touchNotification(op.teacherId).assigned.push(`${subject.name} (${groupLabel})`);
          continue;
        }

        const wasReassign = activeRows.some((r) => r.teacherId !== op.teacherId);
        const wasFreshAssign = activeRows.length === 0;

        if (existingRows.length === 1) {
          const key = `${op.teacherId}|${resolvedHours}`;
          const bucket = bulkSingleUpdates.get(key) ?? {
            teacherId: op.teacherId,
            weeklyHours: resolvedHours,
            ids: [],
          };
          bucket.ids.push(existingRows[0].id);
          bulkSingleUpdates.set(key, bucket);
        } else {
          const sortedCandidates = [...existingRows].sort((a, b) => {
            const dataA = a._count.activities + a._count.periodGrades;
            const dataB = b._count.activities + b._count.periodGrades;
            if (dataB !== dataA) return dataB - dataA;
            if (Number(b.isActive) !== Number(a.isActive)) {
              return Number(b.isActive) - Number(a.isActive);
            }
            const matchA = Number(a.teacherId === op.teacherId);
            const matchB = Number(b.teacherId === op.teacherId);
            return matchB - matchA;
          });
          multiRowMergeOps.push({
            canonicalId: sortedCandidates[0].id,
            secondaryRows: sortedCandidates.slice(1),
            teacherId: op.teacherId,
            weeklyHours: resolvedHours,
          });
        }

        if (wasReassign) {
          reassignedCount += 1;
          touchNotification(op.teacherId).reassigned.push(`${subject.name} (${groupLabel})`);
        } else if (wasFreshAssign) {
          assignedCount += 1;
          touchNotification(op.teacherId).assigned.push(`${subject.name} (${groupLabel})`);
        }
      }

      // Ejecutar escrituras por lote (mínimas consultas SQL dentro de la transacción)
      if (toDeleteIds.length > 0) {
        await tx.teacherAssignment.deleteMany({ where: { id: { in: toDeleteIds } } });
      }
      if (toDeactivateIds.length > 0) {
        await tx.teacherAssignment.updateMany({
          where: { id: { in: toDeactivateIds } },
          data: { isActive: false },
        });
      }
      if (toCreate.length > 0) {
        await tx.teacherAssignment.createMany({ data: toCreate });
      }
      for (const bucket of bulkSingleUpdates.values()) {
        await tx.teacherAssignment.updateMany({
          where: { id: { in: bucket.ids } },
          data: {
            teacherId: bucket.teacherId,
            weeklyHours: bucket.weeklyHours,
            isActive: true,
          },
        });
      }
      for (const mergeOp of multiRowMergeOps) {
        const secActivityIds = mergeOp.secondaryRows
          .filter((s) => s._count.activities > 0)
          .map((s) => s.id);
        const secGradeIds = mergeOp.secondaryRows
          .filter((s) => s._count.periodGrades > 0)
          .map((s) => s.id);
        const secIds = mergeOp.secondaryRows.map((s) => s.id);

        if (secActivityIds.length > 0) {
          await tx.gradeActivity.updateMany({
            where: { teacherAssignmentId: { in: secActivityIds } },
            data: { teacherAssignmentId: mergeOp.canonicalId },
          });
        }
        if (secGradeIds.length > 0) {
          await tx.periodSubjectGrade.updateMany({
            where: { teacherAssignmentId: { in: secGradeIds } },
            data: { teacherAssignmentId: mergeOp.canonicalId },
          });
        }
        await tx.teacherAssignment.deleteMany({ where: { id: { in: secIds } } });
        await tx.teacherAssignment.update({
          where: { id: mergeOp.canonicalId },
          data: {
            teacherId: mergeOp.teacherId,
            weeklyHours: mergeOp.weeklyHours,
            isActive: true,
          },
        });
      }

      // Agrupar cambios de dirección de grupo por docente destino (1 updateMany por docente)
      const homeroomsByTeacher = new Map<string | null, string[]>();
      for (const hOp of homeroomOps) {
        const group = groupMap.get(hOp.academicGroupId)!;
        if (group.homeroomTeacherId === hOp.homeroomTeacherId) continue;

        const list = homeroomsByTeacher.get(hOp.homeroomTeacherId) ?? [];
        list.push(hOp.academicGroupId);
        homeroomsByTeacher.set(hOp.homeroomTeacherId, list);
        homeroomUpdatedCount += 1;

        const targetTeacher = hOp.homeroomTeacherId
          ? teacherMap.get(hOp.homeroomTeacherId) ?? null
          : null;
        effectiveHomeroomUpdates.push({
          academicGroupId: hOp.academicGroupId,
          homeroomTeacherId: hOp.homeroomTeacherId,
          homeroomTeacher: targetTeacher
            ? { id: targetTeacher.id, user: targetTeacher.user }
            : null,
        });

        if (hOp.homeroomTeacherId) {
          touchNotification(hOp.homeroomTeacherId).homerooms.push(formatAcademicGroupLabel(group));
        }
      }

      for (const [targetHomeroomTeacherId, groupIds] of homeroomsByTeacher) {
        await tx.academicGroup.updateMany({
          where: { id: { in: groupIds } },
          data: { homeroomTeacherId: targetHomeroomTeacherId },
        });
      }

      return {
        assignedCount,
        reassignedCount,
        unassignedCount,
        deactivatedWithGradesCount,
        homeroomUpdatedCount,
      };
    });

    // En paralelo: consultar asignaciones actualizadas de los grupos tocados, auditar y emitir alertas SSE
    const notificationPromises: Array<Promise<unknown>> = [];
    for (const [, bucket] of notificationAccumulator) {
      const parts: string[] = [];
      if (bucket.assigned.length > 0) {
        parts.push(`${bucket.assigned.length} asignatura(s) nueva(s)`);
      }
      if (bucket.reassigned.length > 0) {
        parts.push(`${bucket.reassigned.length} asignatura(s) reasignada(s)`);
      }
      if (bucket.homerooms.length > 0) {
        parts.push(`dirección de grupo en ${bucket.homerooms.join(', ')}`);
      }
      if (parts.length === 0) continue;

      notificationPromises.push(
        this.notificationsService
          .notifyUser(bucket.userId, {
            category: 'ACADEMIC_LOAD',
            severity: 'INFO',
            title: `Actualización de carga académica (${academicYear.yearCode})`,
            message: `Se actualizó tu carga en ${academicYear.name}: ${parts.join(' · ')}.`,
            targetUrl: '/docente',
            entityType: 'TEACHER_ASSIGNMENT',
          })
          .catch(() => {}),
      );
    }

    const [updatedAssignments] = await Promise.all([
      assignmentGroupIds.length > 0
        ? prisma.teacherAssignment.findMany({
            where: { academicGroupId: { in: assignmentGroupIds } },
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
                  gradeLevel: {
                    select: { id: true, code: true, name: true, simatGradeCode: true, sortOrder: true },
                  },
                },
              },
              subject: {
                include: {
                  area: { select: { id: true, code: true, name: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
      this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'TEACHER_ASSIGNMENTS_BATCH_SAVED',
        entityType: 'TEACHER_ASSIGNMENT',
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: {
          academicYearId: academicYear.id,
          academicYearCode: academicYear.yearCode,
          ...summary,
          assignmentsProcessed: assignmentOps.length,
          homeroomsProcessed: homeroomOps.length,
        },
      }),
      ...notificationPromises,
    ]);

    return {
      ...summary,
      affectedGroupIds: assignmentGroupIds,
      updatedAssignments,
      homeroomUpdates: effectiveHomeroomUpdates,
    };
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
        activeYear: null,
        totalWeeklyHours: 0,
        assignments: [],
        homeroomGroups: [],
      };
    }

    const activeYear =
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true },
      })) ??
      (await prisma.academicYear.findFirst({
        where: { deletedAt: null },
        orderBy: { yearCode: 'desc' },
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true },
      }));

    const yearFilter = activeYear ? { academicYearId: activeYear.id } : {};

    const [assignments, homeroomGroups] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: {
          teacherId: teacher.id,
          isActive: true,
          academicGroup: { deletedAt: null, isActive: true, ...yearFilter },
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
        where: { homeroomTeacherId: teacher.id, deletedAt: null, isActive: true, ...yearFilter },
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
      activeYear,
      totalWeeklyHours: assignments.reduce((acc, a) => acc + a.weeklyHours, 0),
      assignments,
      homeroomGroups,
    };
  }

  // ===========================================================================
  // 9. ASIGNACIÓN ANUAL DE COORDINADORES POR GRUPO (aca_asignacion_coordinadores)
  // ===========================================================================

  async getCoordinatorsBoard(
    filters: {
      academicYearId?: string;
      campusId?: string;
      shiftId?: string;
      educationLevel?: string;
      gradeLevelId?: string;
      coordinatorType?: CoordinatorTypeCode;
    },
    actor: TenantAccessJwtPayload,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    if (filters.campusId && allowedCampuses !== null && !allowedCampuses.includes(filters.campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar coordinadores de esta sede.',
        HttpStatus.FORBIDDEN,
      );
    }

    const [years, campuses, shifts, grades, inactiveCatalogRows, staffUsers] = await Promise.all([
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
        select: {
          id: true,
          yearCode: true,
          name: true,
          status: true,
          isCurrent: true,
          isClosed: true,
        },
      }),
      prisma.campus.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
        },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: {
          id: true,
          code: true,
          name: true,
          isMain: true,
          coordinatorUserId: true,
          coordinatorUser: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              signatureFileId: true,
            },
          },
        },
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
          simatGradeCode: true,
          educationLevel: true,
          sortOrder: true,
        },
      }),
      prisma.groupCatalog.findMany({
        where: { isActive: false },
        select: { code: true },
      }),
      prisma.user.findMany({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          userRoles: {
            some: {
              role: {
                code: {
                  in: [
                    'ACADEMIC_COORDINATOR',
                    'DISCIPLINE_COORDINATOR',
                    'RECTOR',
                    'SCHOOL_ADMIN',
                    'TEACHER',
                  ],
                },
              },
            },
          },
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          signatureFileId: true,
          signatureTitle: true,
          userRoles: {
            select: {
              campusId: true,
              role: { select: { code: true, name: true } },
            },
          },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
    ]);

    shifts.sort(compareSimatShifts);
    grades.sort(compareSimatGrades);

    const normalizedYears = years.map((y) => ({
      ...y,
      status: resolveAcademicYearStatus(y),
    }));

    const selectedYear =
      (filters.academicYearId
        ? normalizedYears.find((y) => y.id === filters.academicYearId)
        : null) ??
      normalizedYears.find((y) => y.status === 'VIGENTE') ??
      normalizedYears.find((y) => y.status === 'INSCRIPCION') ??
      normalizedYears[0] ??
      null;

    const inactiveCatalogCodes = inactiveCatalogRows.map((r) => r.code);
    const coordinatorGroupIds = selectedYear
      ? await this.abacService.getCoordinatorScopedGroupIds(actor, selectedYear.id, 'ANY')
      : null;

    const groupsRaw = selectedYear
      ? coordinatorGroupIds !== null && coordinatorGroupIds.length === 0
        ? []
        : await prisma.academicGroup.findMany({
            where: {
              academicYearId: selectedYear.id,
              deletedAt: null,
              isActive: true,
              campus: { deletedAt: null, isActive: true },
              shift: { isActive: true },
              gradeLevel: {
                deletedAt: null,
                isActive: true,
                ...(filters.educationLevel ? { educationLevel: filters.educationLevel } : {}),
              },
              ...(inactiveCatalogCodes.length > 0 ? { code: { notIn: inactiveCatalogCodes } } : {}),
              ...(filters.campusId
                ? { campusId: filters.campusId }
                : allowedCampuses !== null
                  ? { campusId: { in: allowedCampuses } }
                  : {}),
              ...(filters.shiftId ? { shiftId: filters.shiftId } : {}),
              ...(filters.gradeLevelId ? { gradeLevelId: filters.gradeLevelId } : {}),
              ...(coordinatorGroupIds !== null ? { id: { in: coordinatorGroupIds } } : {}),
            },
            include: {
              academicYear: {
                select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
              },
              campus: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  isMain: true,
                  coordinatorUserId: true,
                  coordinatorUser: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      email: true,
                      signatureFileId: true,
                    },
                  },
                },
              },
              shift: { select: { id: true, code: true, name: true, simatCode: true } },
              gradeLevel: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  simatGradeCode: true,
                  educationLevel: true,
                  sortOrder: true,
                },
              },
              homeroomTeacher: {
                include: {
                  user: {
                    select: {
                      id: true,
                      firstName: true,
                      lastName: true,
                      email: true,
                      signatureFileId: true,
                    },
                  },
                },
              },
              coordinatorAssignments: {
                where: {
                  isActive: true,
                  ...(filters.coordinatorType ? { coordinatorType: filters.coordinatorType } : {}),
                },
                include: {
                  user: {
                    select: {
                      id: true,
                      email: true,
                      firstName: true,
                      lastName: true,
                      signatureFileId: true,
                      signatureTitle: true,
                    },
                  },
                },
              },
            },
          })
      : [];

    groupsRaw.sort(compareSimatGroups);

    const eligibleUsers = staffUsers.map((u) => {
      const roleCodes = Array.from(new Set(u.userRoles.map((ur) => ur.role.code)));
      const hasCoordinatorOrDirectiveRole = roleCodes.some(
        (c) =>
          c === 'ACADEMIC_COORDINATOR' ||
          c === 'DISCIPLINE_COORDINATOR' ||
          c === 'RECTOR' ||
          c === 'SCHOOL_ADMIN',
      );
      return {
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        phone: u.phone,
        roles: roleCodes,
        roleLabels: Array.from(new Set(u.userRoles.map((ur) => ur.role.name))),
        isTeacherOnly: !hasCoordinatorOrDirectiveRole && roleCodes.includes('TEACHER'),
        hasSignature: Boolean(u.signatureFileId),
        signatureTitle: u.signatureTitle,
      };
    });

    const groups = groupsRaw.map((g) => {
      const byType: Record<
        CoordinatorTypeCode,
        {
          id: string;
          userId: string;
          fullName: string;
          email: string;
          hasSignature: boolean;
          signatureTitle: string | null;
          notes: string | null;
        } | null
      > = {
        ACADEMIC: null,
        DISCIPLINE: null,
        GENERAL: null,
      };

      for (const ca of g.coordinatorAssignments) {
        byType[ca.coordinatorType] = {
          id: ca.id,
          userId: ca.userId,
          fullName: `${ca.user.firstName} ${ca.user.lastName}`.trim(),
          email: ca.user.email,
          hasSignature: Boolean(ca.user.signatureFileId),
          signatureTitle: ca.user.signatureTitle,
          notes: ca.notes,
        };
      }

      return {
        id: g.id,
        academicYearId: g.academicYearId,
        code: g.code,
        name: g.name,
        shortLabel: formatAcademicGroupShortLabel(g),
        enrolledCount: g.enrolledCount,
        maxCapacity: g.maxCapacity,
        campus: {
          id: g.campus.id,
          code: g.campus.code,
          name: g.campus.name,
          isMain: g.campus.isMain,
          fallbackCoordinator: g.campus.coordinatorUser
            ? {
                id: g.campus.coordinatorUser.id,
                fullName: `${g.campus.coordinatorUser.firstName} ${g.campus.coordinatorUser.lastName}`.trim(),
                hasSignature: Boolean(g.campus.coordinatorUser.signatureFileId),
              }
            : null,
        },
        shift: g.shift,
        gradeLevel: g.gradeLevel,
        homeroomTeacher: g.homeroomTeacher
          ? {
              teacherId: g.homeroomTeacher.id,
              userId: g.homeroomTeacher.user.id,
              fullName: `${g.homeroomTeacher.user.firstName} ${g.homeroomTeacher.user.lastName}`.trim(),
              hasSignature: Boolean(g.homeroomTeacher.user.signatureFileId),
            }
          : null,
        coordinators: byType,
        hasAnyCoordinator: Boolean(byType.ACADEMIC || byType.DISCIPLINE || byType.GENERAL),
      };
    });

    // Resumen consolidado por coordinador asignado en el año seleccionado
    const summaryMap = new Map<
      string,
      {
        userId: string;
        fullName: string;
        email: string;
        hasSignature: boolean;
        signatureTitle: string | null;
        roles: string[];
        coordinatorTypes: Set<CoordinatorTypeCode>;
        groupIds: Set<string>;
        groupLabels: string[];
        totalStudents: number;
        campuses: Set<string>;
        educationLevels: Set<string>;
      }
    >();

    const userRolesLookup = new Map(eligibleUsers.map((u) => [u.id, u.roleLabels]));

    for (const g of groups) {
      const types: CoordinatorTypeCode[] = ['ACADEMIC', 'DISCIPLINE', 'GENERAL'];
      for (const t of types) {
        const assigned = g.coordinators[t];
        if (!assigned) continue;
        let entry = summaryMap.get(assigned.userId);
        if (!entry) {
          entry = {
            userId: assigned.userId,
            fullName: assigned.fullName,
            email: assigned.email,
            hasSignature: assigned.hasSignature,
            signatureTitle: assigned.signatureTitle,
            roles: userRolesLookup.get(assigned.userId) ?? [],
            coordinatorTypes: new Set<CoordinatorTypeCode>(),
            groupIds: new Set<string>(),
            groupLabels: [],
            totalStudents: 0,
            campuses: new Set<string>(),
            educationLevels: new Set<string>(),
          };
          summaryMap.set(assigned.userId, entry);
        }
        entry.coordinatorTypes.add(t);
        if (!entry.groupIds.has(g.id)) {
          entry.groupIds.add(g.id);
          entry.groupLabels.push(`${g.gradeLevel.name} ${g.shortLabel}`);
          entry.totalStudents += g.enrolledCount;
        }
        entry.campuses.add(g.campus.name);
        entry.educationLevels.add(g.gradeLevel.educationLevel);
      }
    }

    const summary = Array.from(summaryMap.values())
      .map((s) => ({
        userId: s.userId,
        fullName: s.fullName,
        email: s.email,
        hasSignature: s.hasSignature,
        signatureTitle: s.signatureTitle,
        roles: s.roles,
        coordinatorTypes: Array.from(s.coordinatorTypes),
        coordinatorTypeLabels: Array.from(s.coordinatorTypes).map(
          (t) => COORDINATOR_TYPE_LABELS[t],
        ),
        groupsCount: s.groupIds.size,
        groupLabels: s.groupLabels,
        totalStudents: s.totalStudents,
        campuses: Array.from(s.campuses),
        educationLevels: Array.from(s.educationLevels),
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es', { sensitivity: 'base' }));

    const stats = {
      totalGroups: groups.length,
      groupsWithAcademic: groups.filter((g) => Boolean(g.coordinators.ACADEMIC || g.coordinators.GENERAL)).length,
      groupsWithDiscipline: groups.filter((g) => Boolean(g.coordinators.DISCIPLINE || g.coordinators.GENERAL)).length,
      groupsUnassigned: groups.filter((g) => !g.hasAnyCoordinator).length,
      activeCoordinatorsCount: summary.length,
      coordinatorsWithSignature: summary.filter((s) => s.hasSignature).length,
    };

    return {
      selectedYear,
      isReadOnly: selectedYear ? selectedYear.status === 'FINALIZADO' || selectedYear.isClosed : true,
      years: normalizedYears,
      campuses,
      shifts,
      grades,
      eligibleUsers,
      groups,
      summary,
      stats,
    };
  }

  async batchSaveGroupCoordinators(
    dto: CoordinatorAssignmentBatchSaveInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const year = await prisma.academicYear.findFirst({
      where: { id: dto.academicYearId, deletedAt: null },
    });
    if (!year) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Año lectivo no encontrado.', HttpStatus.NOT_FOUND);
    }
    const yearStatus = resolveAcademicYearStatus(year);
    if (yearStatus === 'FINALIZADO' || year.isClosed) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año lectivo ${year.name} se encuentra finalizado (solo lectura) y no permite modificar coordinadores.`,
        HttpStatus.CONFLICT,
      );
    }

    // Deduplicar por (academicGroupId, coordinatorType) conservando el último cambio enviado
    const dedupMap = new Map<string, (typeof dto.assignments)[number]>();
    for (const item of dto.assignments) {
      dedupMap.set(`${item.academicGroupId}::${item.coordinatorType}`, item);
    }
    const ops = Array.from(dedupMap.values());
    const groupIds = Array.from(new Set(ops.map((o) => o.academicGroupId)));
    const userIds = Array.from(
      new Set(ops.map((o) => o.userId).filter((id): id is string => Boolean(id))),
    );

    const [allowedCampuses, coordScopedGroups, targetGroups, targetUsers] = await Promise.all([
      this.abacService.getUserAllowedCampusIds(actor.sub),
      this.abacService.getCoordinatorScopedGroupIds(actor, year.id, 'ANY'),
      prisma.academicGroup.findMany({
        where: { id: { in: groupIds }, deletedAt: null },
        select: {
          id: true,
          academicYearId: true,
          campusId: true,
          code: true,
          name: true,
          gradeLevel: { select: { name: true } },
        },
      }),
      userIds.length > 0
        ? prisma.user.findMany({
            where: { id: { in: userIds }, deletedAt: null, status: 'ACTIVE' },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              signatureFileId: true,
              signatureTitle: true,
              userRoles: { select: { role: { select: { code: true } } } },
            },
          })
        : Promise.resolve([]),
    ]);

    const groupById = new Map(targetGroups.map((g) => [g.id, g]));
    for (const gId of groupIds) {
      const grp = groupById.get(gId);
      if (!grp || grp.academicYearId !== year.id) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Uno o más grupos seleccionados no existen o no pertenecen al año lectivo indicado.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (allowedCampuses !== null && !allowedCampuses.includes(grp.campusId)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
          'No tienes permisos para modificar coordinadores en grupos de esa sede (ABAC-04).',
          HttpStatus.FORBIDDEN,
        );
      }
      if (coordScopedGroups !== null && !coordScopedGroups.includes(grp.id)) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
          'No tienes permisos sobre uno de los grupos seleccionados (ABAC-09).',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const userById = new Map(targetUsers.map((u) => [u.id, u]));
    const allowedRoles = new Set([
      'ACADEMIC_COORDINATOR',
      'DISCIPLINE_COORDINATOR',
      'RECTOR',
      'SCHOOL_ADMIN',
      ...(dto.allowTeachersAsCoordinators !== false ? ['TEACHER'] : []),
    ]);

    for (const uId of userIds) {
      const usr = userById.get(uId);
      if (!usr) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'Uno o más usuarios seleccionados como coordinadores no existen o no están activos.',
          HttpStatus.NOT_FOUND,
        );
      }
      const hasValidRole = usr.userRoles.some((ur) => allowedRoles.has(ur.role.code));
      if (!hasValidRole) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `El usuario ${usr.firstName} ${usr.lastName} no posee un rol habilitado para asignación de coordinación.`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const existingRows = await prisma.groupCoordinatorAssignment.findMany({
      where: { academicGroupId: { in: groupIds } },
    });
    const existingByKey = new Map(
      existingRows.map((r) => [`${r.academicGroupId}::${r.coordinatorType}`, r]),
    );

    let createdCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    const assignedCountByUser = new Map<string, number>();

    await prisma.$transaction(async (tx) => {
      for (const op of ops) {
        const key = `${op.academicGroupId}::${op.coordinatorType}`;
        const existing = existingByKey.get(key);

        if (op.userId === null) {
          if (existing) {
            await tx.groupCoordinatorAssignment.delete({ where: { id: existing.id } });
            removedCount += 1;
          }
          continue;
        }

        if (existing) {
          const changed =
            existing.userId !== op.userId ||
            !existing.isActive ||
            (op.notes !== undefined && existing.notes !== op.notes);
          if (changed) {
            await tx.groupCoordinatorAssignment.update({
              where: { id: existing.id },
              data: {
                academicYearId: year.id,
                userId: op.userId,
                isActive: true,
                ...(op.notes !== undefined ? { notes: op.notes } : {}),
              },
            });
            updatedCount += 1;
            if (existing.userId !== op.userId) {
              assignedCountByUser.set(op.userId, (assignedCountByUser.get(op.userId) ?? 0) + 1);
            }
          }
        } else {
          await tx.groupCoordinatorAssignment.create({
            data: {
              academicYearId: year.id,
              academicGroupId: op.academicGroupId,
              userId: op.userId,
              coordinatorType: op.coordinatorType,
              isActive: true,
              notes: op.notes ?? null,
            },
          });
          createdCount += 1;
          assignedCountByUser.set(op.userId, (assignedCountByUser.get(op.userId) ?? 0) + 1);
        }
      }
    });

    const refreshedRows = await prisma.groupCoordinatorAssignment.findMany({
      where: { academicGroupId: { in: groupIds }, isActive: true },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            signatureFileId: true,
            signatureTitle: true,
          },
        },
      },
    });

    const notificationPromises = Array.from(assignedCountByUser.entries())
      .filter(([uId]) => uId !== actor.sub)
      .map(([uId, count]) =>
        this.notificationsService
          .notifyUser(uId, {
            category: 'ACADEMIC_COORDINATORS',
            severity: 'INFO',
            title: `Coordinación anual asignada (${year.name})`,
            message: `Se te asignaron ${count} grupo(s) en la coordinación del año lectivo ${year.name}.`,
            targetUrl: '/admin?section=ACADEMIC_COORDINATORS',
            entityType: 'ACADEMIC_YEAR',
            entityId: year.id,
          })
          .catch(() => {}),
      );

    await Promise.all([
      this.auditService.logTenant({
        actorId: actor.sub,
        actorEmail: actor.email,
        action: 'GROUP_COORDINATORS_BATCH_SAVED',
        entityType: 'GROUP_COORDINATOR_ASSIGNMENT',
        entityId: year.id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: {
          academicYearId: year.id,
          academicYearName: year.name,
          createdCount,
          updatedCount,
          removedCount,
          affectedGroupsCount: groupIds.length,
        },
      }),
      ...notificationPromises,
    ]);

    return {
      academicYearId: year.id,
      createdCount,
      updatedCount,
      removedCount,
      affectedGroupIds: groupIds,
      updatedAssignments: refreshedRows.map((r) => ({
        id: r.id,
        academicGroupId: r.academicGroupId,
        coordinatorType: r.coordinatorType,
        userId: r.userId,
        fullName: `${r.user.firstName} ${r.user.lastName}`.trim(),
        email: r.user.email,
        hasSignature: Boolean(r.user.signatureFileId),
        signatureTitle: r.user.signatureTitle,
        notes: r.notes,
      })),
    };
  }

  async cloneCoordinatorsFromYear(
    dto: CoordinatorCloneYearInput,
    actor: TenantAccessJwtPayload,
    meta: RequestAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [sourceYear, targetYear] = await Promise.all([
      prisma.academicYear.findFirst({ where: { id: dto.sourceAcademicYearId, deletedAt: null } }),
      prisma.academicYear.findFirst({ where: { id: dto.targetAcademicYearId, deletedAt: null } }),
    ]);

    if (!sourceYear || !targetYear) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Año lectivo origen o destino no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    const targetStatus = resolveAcademicYearStatus(targetYear);
    if (targetStatus === 'FINALIZADO' || targetYear.isClosed) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `El año destino ${targetYear.name} está finalizado y no admite clonación de coordinadores.`,
        HttpStatus.CONFLICT,
      );
    }

    const [sourceAssignments, targetGroups, existingTargetAssignments] = await Promise.all([
      prisma.groupCoordinatorAssignment.findMany({
        where: {
          academicYearId: sourceYear.id,
          isActive: true,
          ...(dto.coordinatorTypes?.length
            ? { coordinatorType: { in: dto.coordinatorTypes } }
            : {}),
          academicGroup: {
            deletedAt: null,
            ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
          },
          user: { deletedAt: null, status: 'ACTIVE' },
        },
        include: {
          academicGroup: {
            select: { campusId: true, shiftId: true, gradeLevelId: true, code: true },
          },
        },
      }),
      prisma.academicGroup.findMany({
        where: {
          academicYearId: targetYear.id,
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
        },
        select: { id: true, campusId: true, shiftId: true, gradeLevelId: true, code: true },
      }),
      prisma.groupCoordinatorAssignment.findMany({
        where: { academicYearId: targetYear.id },
        select: { id: true, academicGroupId: true, coordinatorType: true },
      }),
    ]);

    const targetGroupBySig = new Map(
      targetGroups.map((g) => [`${g.campusId}::${g.shiftId}::${g.gradeLevelId}::${g.code}`, g]),
    );
    const existingTargetKeys = new Set(
      existingTargetAssignments.map((a) => `${a.academicGroupId}::${a.coordinatorType}`),
    );

    let copiedCount = 0;
    let skippedExistingCount = 0;
    let unmatchedGroupCount = 0;

    await prisma.$transaction(async (tx) => {
      for (const src of sourceAssignments) {
        const sig = `${src.academicGroup.campusId}::${src.academicGroup.shiftId}::${src.academicGroup.gradeLevelId}::${src.academicGroup.code}`;
        const targetGroup = targetGroupBySig.get(sig);
        if (!targetGroup) {
          unmatchedGroupCount += 1;
          continue;
        }
        const key = `${targetGroup.id}::${src.coordinatorType}`;
        if (existingTargetKeys.has(key) && !dto.overwriteExisting) {
          skippedExistingCount += 1;
          continue;
        }

        await tx.groupCoordinatorAssignment.upsert({
          where: {
            academicGroupId_coordinatorType: {
              academicGroupId: targetGroup.id,
              coordinatorType: src.coordinatorType,
            },
          },
          update: {
            academicYearId: targetYear.id,
            userId: src.userId,
            isActive: true,
            notes: src.notes,
          },
          create: {
            academicYearId: targetYear.id,
            academicGroupId: targetGroup.id,
            userId: src.userId,
            coordinatorType: src.coordinatorType,
            isActive: true,
            notes: src.notes,
          },
        });
        copiedCount += 1;
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'GROUP_COORDINATORS_CLONED',
      entityType: 'GROUP_COORDINATOR_ASSIGNMENT',
      entityId: targetYear.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        sourceAcademicYearId: sourceYear.id,
        targetAcademicYearId: targetYear.id,
        copiedCount,
        skippedExistingCount,
        unmatchedGroupCount,
        overwriteExisting: Boolean(dto.overwriteExisting),
      },
    });

    return {
      sourceAcademicYearId: sourceYear.id,
      targetAcademicYearId: targetYear.id,
      copiedCount,
      skippedExistingCount,
      unmatchedGroupCount,
    };
  }
}
