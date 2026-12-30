import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@cincod/shared-types';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import type { TenantAccessJwtPayload } from './auth.types';

export interface GradeWindowCheckResult {
  isClosedOverride: boolean;
  closedModifyReason: string | null;
}

@Injectable()
export class AbacService {
  constructor(private readonly tenantContextStorage: TenantContextStorage) {}

  // ===========================================================================
  // HELPERS DE ROLES ESCOLARES
  // ===========================================================================

  isSchoolAdmin(actor: TenantAccessJwtPayload): boolean {
    return actor.roles.includes('SCHOOL_ADMIN');
  }

  isAcademicManager(actor: TenantAccessJwtPayload): boolean {
    return (
      actor.roles.includes('SCHOOL_ADMIN') || actor.roles.includes('ACADEMIC_COORDINATOR')
    );
  }

  hasGlobalGradesReadRole(actor: TenantAccessJwtPayload): boolean {
    return (
      this.isAcademicManager(actor) ||
      actor.roles.includes('RECTOR') ||
      actor.roles.includes('SECRETARY')
    );
  }

  hasGlobalAttendanceWriteRole(actor: TenantAccessJwtPayload): boolean {
    return (
      this.isAcademicManager(actor) || actor.roles.includes('DISCIPLINE_COORDINATOR')
    );
  }

  hasGlobalAttendanceReadRole(actor: TenantAccessJwtPayload): boolean {
    return (
      this.hasGlobalAttendanceWriteRole(actor) ||
      actor.roles.includes('RECTOR') ||
      actor.roles.includes('SECRETARY') ||
      actor.roles.includes('COUNSELOR')
    );
  }

  // ===========================================================================
  // ABAC-04: ALCANCE ESTRICTO POR SEDE (campus_id)
  // ===========================================================================

  /**
   * ABAC-04: Retorna `null` si el usuario tiene alcance global (algún rol con campus_id = NULL)
   * o el arreglo de campus_id permitidos cuando todos sus roles están acotados por sede.
   */
  async getUserAllowedCampusIds(userId: string): Promise<string[] | null> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const userRoles = await prisma.userRole.findMany({
      where: { userId },
      select: { campusId: true },
    });

    if (userRoles.length === 0) {
      return [];
    }

    if (userRoles.some((ur) => ur.campusId === null)) {
      return null;
    }

    return Array.from(
      new Set(userRoles.map((ur) => ur.campusId).filter((id): id is string => Boolean(id))),
    );
  }

  /**
   * ABAC-04: Valida que el usuario pueda operar sobre una sede específica.
   */
  async assertCampusAccess(userId: string, campusId: string): Promise<void> {
    const allowed = await this.getUserAllowedCampusIds(userId);
    if (allowed !== null && !allowed.includes(campusId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_CAMPUS_SCOPE,
        'No tienes permisos para consultar o modificar recursos de esta sede educativa.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  // ===========================================================================
  // ABAC-09: ALCANCE ANUAL POR GRUPOS COORDINADOS (aca_asignacion_coordinadores)
  // ===========================================================================

  isCoordinatorScopedRole(actor: TenantAccessJwtPayload): boolean {
    if (
      actor.roles.includes('SCHOOL_ADMIN') ||
      actor.roles.includes('RECTOR') ||
      actor.roles.includes('SECRETARY')
    ) {
      return false;
    }
    return (
      actor.roles.includes('ACADEMIC_COORDINATOR') ||
      actor.roles.includes('DISCIPLINE_COORDINATOR')
    );
  }

  /**
   * ABAC-09: Retorna `null` si el usuario no está acotado por coordinación anual
   * (ej. SCHOOL_ADMIN/RECTOR/SECRETARY o un coordinador sin asignaciones activas en el año),
   * o el arreglo exacto de `academicGroupId` que tiene asignados en `aca_asignacion_coordinadores`.
   */
  async getCoordinatorScopedGroupIds(
    actor: TenantAccessJwtPayload,
    academicYearId?: string | null,
    context: 'ACADEMIC' | 'DISCIPLINE' | 'ANY' = 'ANY',
  ): Promise<string[] | null> {
    if (!this.isCoordinatorScopedRole(actor)) {
      return null;
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const rows = await prisma.groupCoordinatorAssignment.findMany({
      where: {
        userId: actor.sub,
        isActive: true,
        ...(academicYearId ? { academicYearId } : {}),
        academicGroup: { deletedAt: null },
      },
      select: {
        academicGroupId: true,
        coordinatorType: true,
      },
    });

    if (rows.length === 0) {
      return null;
    }

    const filtered = rows.filter((r) => {
      if (context === 'ANY') return true;
      if (r.coordinatorType === 'GENERAL') return true;
      return r.coordinatorType === context;
    });

    return Array.from(new Set(filtered.map((r) => r.academicGroupId)));
  }

  /**
   * ABAC-09: Valida que un coordinador con asignación anual activa solo opere sobre sus grupos.
   */
  async assertCoordinatorGroupAccess(
    actor: TenantAccessJwtPayload,
    academicGroupId: string,
    academicYearId?: string | null,
    context: 'ACADEMIC' | 'DISCIPLINE' | 'ANY' = 'ANY',
  ): Promise<void> {
    if (!this.isCoordinatorScopedRole(actor)) {
      return;
    }

    let resolvedYearId = academicYearId ?? null;
    if (!resolvedYearId) {
      const prisma = this.tenantContextStorage.getPrismaOrThrow();
      const group = await prisma.academicGroup.findUnique({
        where: { id: academicGroupId },
        select: { academicYearId: true },
      });
      resolvedYearId = group?.academicYearId ?? null;
    }

    const allowedGroups = await this.getCoordinatorScopedGroupIds(actor, resolvedYearId, context);
    if (allowedGroups !== null && !allowedGroups.includes(academicGroupId)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
        'No tienes asignado este grupo dentro de tu coordinación anual activa (ABAC-09).',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * Resuelve el coordinador efectivo de un grupo según orden de precedencia:
   * 1. Asignación específica (ACADEMIC o DISCIPLINE) en `aca_asignacion_coordinadores`
   * 2. Asignación GENERAL en `aca_asignacion_coordinadores`
   * 3. Fallback `aca_sedes.coordinator_user_id`
   */
  async resolveGroupCoordinatorUser(
    academicGroupId: string,
    preference: 'ACADEMIC' | 'DISCIPLINE' = 'ACADEMIC',
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [assignments, group] = await Promise.all([
      prisma.groupCoordinatorAssignment.findMany({
        where: { academicGroupId, isActive: true },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              documentType: true,
              documentNumber: true,
              signatureFileId: true,
              signatureTitle: true,
              signatureSubtitle: true,
              signatureFile: { select: { id: true, storageKey: true, detectedMime: true } },
            },
          },
        },
      }),
      prisma.academicGroup.findUnique({
        where: { id: academicGroupId },
        select: {
          campus: {
            select: {
              coordinatorUser: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  documentType: true,
                  documentNumber: true,
                  signatureFileId: true,
                  signatureTitle: true,
                  signatureSubtitle: true,
                  signatureFile: { select: { id: true, storageKey: true, detectedMime: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    const exact = assignments.find((a) => a.coordinatorType === preference);
    if (exact?.user) return { user: exact.user, source: exact.coordinatorType };
    const general = assignments.find((a) => a.coordinatorType === 'GENERAL');
    if (general?.user) return { user: general.user, source: 'GENERAL' as const };
    if (group?.campus?.coordinatorUser) {
      return { user: group.campus.coordinatorUser, source: 'CAMPUS_FALLBACK' as const };
    }
    return null;
  }

  // ===========================================================================
  // ABAC-01: CARGA ACADÉMICA DOCENTE Y DIRECCIÓN DE GRUPO
  // ===========================================================================

  /**
   * ABAC-01: Obtiene el perfil docente activo vinculado al usuario autenticado.
   */
  async findTeacherProfileByUserId(userId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.teacherProfile.findFirst({
      where: { userId, deletedAt: null },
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
      },
    });
  }

  /**
   * ABAC-01 + ABAC-04: Valida que el actor pueda leer o escribir calificaciones/actividades
   * para el par (academicGroupId, subjectId).
   */
  async assertTeacherLoadAccess(
    actor: TenantAccessJwtPayload,
    academicGroupId: string,
    subjectId: string,
    mode: 'read' | 'write',
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: academicGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: true,
        shift: true,
        gradeLevel: true,
      },
    });

    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.assertCampusAccess(actor.sub, group.campusId);

    const isPrivileged =
      mode === 'read' ? this.hasGlobalGradesReadRole(actor) : this.isAcademicManager(actor);

    let allowedAsPrivileged = isPrivileged;
    if (isPrivileged && this.isCoordinatorScopedRole(actor)) {
      const coordGroups = await this.getCoordinatorScopedGroupIds(
        actor,
        group.academicYearId,
        'ACADEMIC',
      );
      if (coordGroups !== null && !coordGroups.includes(group.id)) {
        // Si además es docente, permite caer a validación ABAC-01 para sus propias asignaturas
        if (actor.roles.includes('TEACHER')) {
          allowedAsPrivileged = false;
        } else {
          throw new DomainException(
            ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
            'No tienes asignado este grupo en tu coordinación académica anual (ABAC-09).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    if (allowedAsPrivileged) {
      const assignment = await prisma.teacherAssignment.findFirst({
        where: { academicGroupId, subjectId, isActive: true },
        include: {
          teacher: {
            include: {
              user: { select: { id: true, email: true, firstName: true, lastName: true } },
            },
          },
          subject: { include: { area: true } },
        },
        orderBy: { createdAt: 'asc' },
      });

      return {
        isTeacherScoped: false,
        group,
        teacherProfile: null,
        teacherAssignment: assignment,
      };
    }

    const teacherProfile = await this.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'Tu cuenta no posee un perfil docente activo para acceder a esta planilla (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    const assignment = await prisma.teacherAssignment.findFirst({
      where: {
        teacherId: teacherProfile.id,
        academicGroupId,
        subjectId,
        isActive: true,
      },
      include: {
        teacher: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
        subject: { include: { area: true } },
      },
    });

    if (!assignment) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'No tienes asignada esta asignatura en el grupo seleccionado dentro de tu carga docente activa (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    return {
      isTeacherScoped: true,
      group,
      teacherProfile,
      teacherAssignment: assignment,
    };
  }

  /**
   * ABAC-01 + ABAC-04: Valida acceso a una asignación docente específica (`aca_carga_docente`).
   */
  async assertTeacherAssignmentAccess(
    actor: TenantAccessJwtPayload,
    teacherAssignmentId: string,
    mode: 'read' | 'write',
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const assignment = await prisma.teacherAssignment.findFirst({
      where: { id: teacherAssignmentId },
      include: {
        teacher: {
          include: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
        academicGroup: {
          include: {
            academicYear: true,
            campus: true,
            shift: true,
            gradeLevel: true,
          },
        },
        subject: { include: { area: true } },
      },
    });

    if (!assignment || assignment.academicGroup.deletedAt) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Asignación de carga docente no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.assertCampusAccess(actor.sub, assignment.academicGroup.campusId);

    const isPrivileged =
      mode === 'read' ? this.hasGlobalGradesReadRole(actor) : this.isAcademicManager(actor);

    let allowedAsPrivileged = isPrivileged;
    if (isPrivileged && this.isCoordinatorScopedRole(actor)) {
      const coordGroups = await this.getCoordinatorScopedGroupIds(
        actor,
        assignment.academicGroup.academicYearId,
        'ACADEMIC',
      );
      if (coordGroups !== null && !coordGroups.includes(assignment.academicGroupId)) {
        if (actor.roles.includes('TEACHER')) {
          allowedAsPrivileged = false;
        } else {
          throw new DomainException(
            ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
            'No tienes asignado este grupo en tu coordinación académica anual (ABAC-09).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    if (!allowedAsPrivileged) {
      const teacherProfile = await this.findTeacherProfileByUserId(actor.sub);
      if (
        !teacherProfile ||
        !teacherProfile.isActive ||
        !assignment.isActive ||
        assignment.teacherId !== teacherProfile.id
      ) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'Solo puedes gestionar actividades y notas de tu propia carga docente activa (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    return assignment;
  }

  /**
   * ABAC-01: Valida que un docente tenga al menos una carga activa en una asignatura
   * (usado para gestionar logros `eva_logros` por asignatura y periodo).
   */
  async assertTeacherSubjectAccess(
    actor: TenantAccessJwtPayload,
    subjectId: string,
    academicYearId: string | undefined,
    mode: 'read' | 'write',
  ): Promise<void> {
    const isPrivileged =
      mode === 'read' ? this.hasGlobalGradesReadRole(actor) : this.isAcademicManager(actor);
    if (isPrivileged) return;

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const teacherProfile = await this.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'No tienes un perfil docente activo para operar sobre logros de esta asignatura (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    const matchingLoad = await prisma.teacherAssignment.findFirst({
      where: {
        teacherId: teacherProfile.id,
        subjectId,
        isActive: true,
        academicGroup: {
          deletedAt: null,
          ...(academicYearId ? { academicYearId } : {}),
        },
      },
      select: { id: true },
    });

    if (!matchingLoad) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'Solo puedes consultar o gestionar logros de las asignaturas presentes en tu carga docente activa (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  /**
   * ABAC-01 + ABAC-04: Valida acceso a toma o consulta de asistencia (`asi_asistencias`).
   * - Asistencia por asignatura (`subjectId != null`): requiere asignación activa en `aca_carga_docente`.
   * - Asistencia diaria general (`subjectId == null`): requiere ser Director de Grupo (`homeroomTeacherId`)
   *   (en lectura también se permite a docentes con carga activa en ese grupo).
   */
  async assertAttendanceAccess(
    actor: TenantAccessJwtPayload,
    academicGroupId: string,
    subjectId: string | null | undefined,
    mode: 'read' | 'write',
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: academicGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: true,
        shift: true,
        gradeLevel: true,
      },
    });

    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.assertCampusAccess(actor.sub, group.campusId);

    const isPrivileged =
      mode === 'read'
        ? this.hasGlobalAttendanceReadRole(actor)
        : this.hasGlobalAttendanceWriteRole(actor);

    let allowedAsPrivileged = isPrivileged;
    if (isPrivileged && this.isCoordinatorScopedRole(actor)) {
      const coordGroups = await this.getCoordinatorScopedGroupIds(
        actor,
        group.academicYearId,
        'ANY',
      );
      if (coordGroups !== null && !coordGroups.includes(group.id)) {
        if (actor.roles.includes('TEACHER')) {
          allowedAsPrivileged = false;
        } else {
          throw new DomainException(
            ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
            'No tienes asignado este grupo en tu coordinación anual para gestionar asistencia (ABAC-09).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    if (allowedAsPrivileged) {
      return { isTeacherScoped: false, group, teacherProfile: null };
    }

    const teacherProfile = await this.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'Tu cuenta no posee un perfil docente activo para operar asistencia (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    if (subjectId) {
      const assignment = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: teacherProfile.id,
          academicGroupId,
          subjectId,
          isActive: true,
        },
        select: { id: true },
      });

      if (!assignment) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'No tienes carga docente activa para registrar asistencia en esta asignatura y grupo (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
    } else {
      const isHomeroom = group.homeroomTeacherId === teacherProfile.id;
      if (!isHomeroom) {
        if (mode === 'read') {
          const teachesInGroup = await prisma.teacherAssignment.findFirst({
            where: {
              teacherId: teacherProfile.id,
              academicGroupId,
              isActive: true,
            },
            select: { id: true },
          });
          if (!teachesInGroup) {
            throw new DomainException(
              ErrorCode.FORBIDDEN_TEACHER_LOAD,
              'Solo puedes consultar asistencia de grupos asignados a tu carga o dirección de grupo (ABAC-01).',
              HttpStatus.FORBIDDEN,
            );
          }
        } else {
          throw new DomainException(
            ErrorCode.FORBIDDEN_TEACHER_LOAD,
            'La asistencia diaria general solo puede registrarla el Director de Grupo o un Coordinador (ABAC-01). Selecciona una asignatura de tu carga docente.',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    return { isTeacherScoped: true, group, teacherProfile };
  }

  // ===========================================================================
  // ABAC-02 (VENTANA TEMPORAL) Y ABAC-03 (INMUTABILIDAD PERIODO CERRADO)
  // ===========================================================================

  assertGradeWriteWindowAndLock(
    actor: TenantAccessJwtPayload,
    period: {
      id: string;
      name: string;
      status: 'UPCOMING' | 'OPEN' | 'CLOSED';
      gradeEntryOpensAt: Date;
      gradeEntryClosesAt: Date;
    },
    options?: {
      hasLockedGrade?: boolean;
      closedModifyReason?: string | null;
      minReasonLength?: number;
      allowClosedPeriodEdit?: boolean;
      now?: Date;
    },
  ): GradeWindowCheckResult {
    const isClosedOrLocked = period.status === 'CLOSED' || Boolean(options?.hasLockedGrade);

    // ABAC-03: Inmutabilidad de periodos cerrados o notas bloqueadas
    if (isClosedOrLocked) {
      if (options?.allowClosedPeriodEdit && this.isSchoolAdmin(actor)) {
        return {
          isClosedOverride: false,
          closedModifyReason: (options?.closedModifyReason ?? '').trim() || null,
        };
      }
      const canModifyClosed = actor.permissions.includes('grades:modify_closed');
      if (!canModifyClosed) {
        throw new DomainException(
          ErrorCode.GRADE_PERIOD_CLOSED,
          `El periodo "${period.name}" está cerrado o las calificaciones están bloqueadas. Se requiere el permiso grades:modify_closed para realizar modificaciones (ABAC-03).`,
          HttpStatus.LOCKED,
        );
      }

      const minLen = options?.minReasonLength ?? 15;
      const reason = (options?.closedModifyReason ?? '').trim();
      if (reason.length < minLen) {
        throw new DomainException(
          ErrorCode.GRADE_PERIOD_CLOSED,
          `Para modificar calificaciones en un periodo cerrado o bloqueado debes ingresar una justificación de al menos ${minLen} caracteres (ABAC-03).`,
          HttpStatus.LOCKED,
          [
            {
              field: 'closedModifyReason',
              message: `La justificación obligatoria debe tener al menos ${minLen} caracteres.`,
            },
          ],
        );
      }

      return {
        isClosedOverride: true,
        closedModifyReason: reason,
      };
    }

    // ABAC-02: Ventana temporal abierta obligatoria para docentes
    if (!this.isAcademicManager(actor)) {
      const now = options?.now ?? new Date();
      if (period.status !== 'OPEN') {
        throw new DomainException(
          ErrorCode.PERIOD_ENTRY_WINDOW_CLOSED,
          `El periodo "${period.name}" no se encuentra habilitado (estado actual: ${period.status}). No es posible digitar calificaciones (ABAC-02).`,
          HttpStatus.LOCKED,
        );
      }

      if (now < period.gradeEntryOpensAt || now > period.gradeEntryClosesAt) {
        throw new DomainException(
          ErrorCode.PERIOD_ENTRY_WINDOW_CLOSED,
          `La ventana de digitación de notas para "${period.name}" está cerrada. Horario habilitado: ${period.gradeEntryOpensAt.toISOString()} a ${period.gradeEntryClosesAt.toISOString()} (ABAC-02).`,
          HttpStatus.LOCKED,
        );
      }
    }

    return {
      isClosedOverride: false,
      closedModifyReason: null,
    };
  }

  /**
   * ABAC-02R / ABAC-03: Valida ventana de digitación de NIVELACIONES / RECUPERACIONES de periodo.
   * - Si el periodo está CLOSED o la calificación bloqueada, exige `grades:modify_closed` + motivo (ABAC-03).
   * - Para docentes, exige periodo `OPEN` y `NOW()` dentro de `[recoveryOpensAt, recoveryClosesAt]`
   *   (fallback a `[gradeEntryOpensAt, gradeEntryClosesAt]` si las fechas de nivelación no se definieron).
   */
  assertRecoveryWriteWindowAndLock(
    actor: TenantAccessJwtPayload,
    period: {
      id: string;
      name: string;
      status: 'UPCOMING' | 'OPEN' | 'CLOSED';
      gradeEntryOpensAt: Date;
      gradeEntryClosesAt: Date;
      recoveryOpensAt?: Date | null;
      recoveryClosesAt?: Date | null;
    },
    options?: {
      hasLockedGrade?: boolean;
      closedModifyReason?: string | null;
      minReasonLength?: number;
      allowClosedPeriodEdit?: boolean;
      now?: Date;
    },
  ): GradeWindowCheckResult {
    const isClosedOrLocked = period.status === 'CLOSED' || Boolean(options?.hasLockedGrade);

    if (isClosedOrLocked) {
      if (options?.allowClosedPeriodEdit && this.isSchoolAdmin(actor)) {
        return {
          isClosedOverride: false,
          closedModifyReason: (options?.closedModifyReason ?? '').trim() || null,
        };
      }
      const canModifyClosed = actor.permissions.includes('grades:modify_closed');
      if (!canModifyClosed) {
        throw new DomainException(
          ErrorCode.GRADE_PERIOD_CLOSED,
          `El periodo "${period.name}" está cerrado o la nota bloqueada. Se requiere el permiso grades:modify_closed para modificar nivelaciones (ABAC-03).`,
          HttpStatus.LOCKED,
        );
      }

      const minLen = options?.minReasonLength ?? 15;
      const reason = (options?.closedModifyReason ?? '').trim();
      if (reason.length < minLen) {
        throw new DomainException(
          ErrorCode.GRADE_PERIOD_CLOSED,
          `Para registrar o modificar nivelaciones en un periodo cerrado debes ingresar una justificación de al menos ${minLen} caracteres (ABAC-03).`,
          HttpStatus.LOCKED,
          [
            {
              field: 'closedModifyReason',
              message: `La justificación obligatoria debe tener al menos ${minLen} caracteres.`,
            },
          ],
        );
      }

      return {
        isClosedOverride: true,
        closedModifyReason: reason,
      };
    }

    if (!this.isAcademicManager(actor)) {
      const now = options?.now ?? new Date();
      if (period.status !== 'OPEN') {
        throw new DomainException(
          ErrorCode.RECOVERY_WINDOW_CLOSED,
          `El periodo "${period.name}" no está abierto para registrar nivelaciones (estado actual: ${period.status}).`,
          HttpStatus.LOCKED,
        );
      }

      const opensAt = period.recoveryOpensAt ?? period.gradeEntryOpensAt;
      const closesAt = period.recoveryClosesAt ?? period.gradeEntryClosesAt;

      if (now < opensAt || now > closesAt) {
        throw new DomainException(
          ErrorCode.RECOVERY_WINDOW_CLOSED,
          `La ventana de nivelaciones para "${period.name}" está cerrada. Horario habilitado: ${opensAt.toISOString()} a ${closesAt.toISOString()}.`,
          HttpStatus.LOCKED,
        );
      }
    }

    return {
      isClosedOverride: false,
      closedModifyReason: null,
    };
  }

  /**
   * ABAC-01 + ABAC-04 + ABAC-09: Valida acceso a valoración de Convivencia/Comportamiento del grupo.
   * Permitido para Admin/Coordinador (con alcance sede/grupo) y docentes directores o con carga activa en el grupo.
   */
  async assertBehaviorGroupAccess(
    actor: TenantAccessJwtPayload,
    academicGroupId: string,
    mode: 'read' | 'write',
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const group = await prisma.academicGroup.findFirst({
      where: { id: academicGroupId, deletedAt: null },
      include: {
        academicYear: true,
        campus: true,
        shift: true,
        gradeLevel: true,
      },
    });

    if (!group) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Grupo académico no encontrado.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.assertCampusAccess(actor.sub, group.campusId);

    const isPrivileged =
      mode === 'read'
        ? this.hasGlobalAttendanceReadRole(actor) || this.hasGlobalGradesReadRole(actor)
        : this.hasGlobalAttendanceWriteRole(actor);

    let allowedAsPrivileged = isPrivileged;
    if (isPrivileged && this.isCoordinatorScopedRole(actor)) {
      const coordGroups = await this.getCoordinatorScopedGroupIds(
        actor,
        group.academicYearId,
        'ANY',
      );
      if (coordGroups !== null && !coordGroups.includes(group.id)) {
        if (actor.roles.includes('TEACHER')) {
          allowedAsPrivileged = false;
        } else {
          throw new DomainException(
            ErrorCode.FORBIDDEN_COORDINATOR_SCOPE,
            'No tienes asignado este grupo en tu coordinación anual para convivencia (ABAC-09).',
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    if (allowedAsPrivileged) {
      return { isTeacherScoped: false, group, teacherProfile: null };
    }

    const teacherProfile = await this.findTeacherProfileByUserId(actor.sub);
    if (!teacherProfile || !teacherProfile.isActive) {
      throw new DomainException(
        ErrorCode.FORBIDDEN_TEACHER_LOAD,
        'Tu cuenta no posee un perfil docente activo para gestionar convivencia en este grupo (ABAC-01).',
        HttpStatus.FORBIDDEN,
      );
    }

    const isHomeroom = group.homeroomTeacherId === teacherProfile.id;
    if (!isHomeroom) {
      const teachesInGroup = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: teacherProfile.id,
          academicGroupId,
          isActive: true,
        },
        select: { id: true },
      });
      if (!teachesInGroup) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_TEACHER_LOAD,
          'Solo el director de grupo o docentes con carga activa en este grupo pueden gestionar la valoración de convivencia (ABAC-01).',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    return { isTeacherScoped: true, group, teacherProfile };
  }

  // ===========================================================================
  // ABAC-10: ALCANCE ESTRICTO DE ESTUDIANTE Y FAMILIA EN PORTAL ACADÉMICO
  // ===========================================================================

  /**
   * ABAC-10: Resuelve el estudiante y su matrícula activa en el año VIGENTE para un usuario `STUDENT`.
   * Si es `GUARDIAN`, resuelve los estudiantes vinculados por `est_estudiante_acudientes`.
   */
  async resolveActiveStudentEnrollment(
    actor: TenantAccessJwtPayload,
    requestedStudentId?: string,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activeYear = await prisma.academicYear.findFirst({
      where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
      orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
    });

    const yearFilter = activeYear ? { academicYearId: activeYear.id } : {};

    if (actor.roles.includes('STUDENT')) {
      const student = await prisma.student.findFirst({
        where: { userId: actor.sub, deletedAt: null },
        include: {
          enrollments: {
            where: {
              deletedAt: null,
              status: 'MATRICULADO',
              ...yearFilter,
            },
            include: {
              academicYear: true,
              academicGroup: {
                include: {
                  campus: true,
                  shift: true,
                  gradeLevel: true,
                },
              },
            },
            orderBy: { enrolledAt: 'desc' },
            take: 1,
          },
        },
      });

      if (!student) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_STUDENT_SCOPE,
          'Tu cuenta no se encuentra vinculada a un perfil estudiantil activo (ABAC-10).',
          HttpStatus.FORBIDDEN,
        );
      }
      const enrollment = student.enrollments[0] ?? null;
      if (!enrollment) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_STUDENT_SCOPE,
          'No tienes una matrícula activa (MATRICULADO) en el año lectivo vigente (ABAC-10).',
          HttpStatus.FORBIDDEN,
        );
      }

      return {
        isGuardianView: false,
        canSubmitWork: !actor.previewMode,
        activeYear: enrollment.academicYear,
        student,
        enrollment,
        linkedStudents: [
          {
            studentId: student.id,
            fullName: `${student.firstName} ${student.lastName}`.trim(),
            enrollmentId: enrollment.id,
            groupLabel: `${enrollment.academicGroup.gradeLevel.name} · ${enrollment.academicGroup.code}`,
            hasPiar: student.hasPiar,
          },
        ],
      };
    }

    if (actor.roles.includes('GUARDIAN')) {
      const guardian = await prisma.guardian.findFirst({
        where: { userId: actor.sub, deletedAt: null },
        include: {
          students: {
            include: {
              student: {
                include: {
                  enrollments: {
                    where: { deletedAt: null, status: 'MATRICULADO', ...yearFilter },
                    include: {
                      academicYear: true,
                      academicGroup: {
                        include: { campus: true, shift: true, gradeLevel: true },
                      },
                    },
                    orderBy: { enrolledAt: 'desc' },
                    take: 1,
                  },
                },
              },
            },
          },
        },
      });

      const activeChildren = (guardian?.students ?? [])
        .map((sg) => sg.student)
        .filter((s) => !s.deletedAt && s.enrollments.length > 0);

      if (activeChildren.length === 0) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_FAMILY_SCOPE,
          'No se encontraron estudiantes matriculados vinculados a tu cuenta de acudiente.',
          HttpStatus.FORBIDDEN,
        );
      }

      const selectedStudent = requestedStudentId
        ? activeChildren.find((s) => s.id === requestedStudentId)
        : activeChildren[0];

      if (!selectedStudent) {
        throw new DomainException(
          ErrorCode.FORBIDDEN_FAMILY_SCOPE,
          'El estudiante solicitado no pertenece a tu grupo familiar autorizado (ABAC-10).',
          HttpStatus.FORBIDDEN,
        );
      }

      const enrollment = selectedStudent.enrollments[0];
      return {
        isGuardianView: true,
        canSubmitWork: false,
        activeYear: enrollment.academicYear,
        student: selectedStudent,
        enrollment,
        linkedStudents: activeChildren.map((s) => ({
          studentId: s.id,
          fullName: `${s.firstName} ${s.lastName}`.trim(),
          enrollmentId: s.enrollments[0].id,
          groupLabel: `${s.enrollments[0].academicGroup.gradeLevel.name} · ${s.enrollments[0].academicGroup.code}`,
          hasPiar: s.hasPiar,
        })),
      };
    }

    throw new DomainException(
      ErrorCode.FORBIDDEN_STUDENT_SCOPE,
      'Solo estudiantes matriculados o acudientes autorizados pueden acceder al portal estudiantil (ABAC-10).',
      HttpStatus.FORBIDDEN,
    );
  }
}
