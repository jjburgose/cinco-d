import { HttpStatus, Injectable } from '@nestjs/common';
import {
  COORDINATOR_TYPE_LABELS,
  ErrorCode,
  STAFF_SIGNATURE_ROLES,
  resolveAcademicYearStatus,
} from '@cincod/shared-types';
import {
  formatAcademicGroupShortLabel,
  resolveInstitutionalSettings,
  type DocumentSignatoryCreateInput,
  type DocumentSignatoryUpdateInput,
  type UserSignatureMetadataInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { AbacService } from '../rbac/abac.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';

export interface SignatureAuditMeta {
  ipAddress?: string;
  requestId?: string;
}

const SIGNATURE_ALLOWED_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB
const STAFF_ROLE_SET = new Set<string>(STAFF_SIGNATURE_ROLES);

function defaultTitleForRoles(roleCodes: string[]): string {
  if (roleCodes.includes('RECTOR')) return 'Rector(a)';
  if (roleCodes.includes('SECRETARY')) return 'Secretario(a) Académico(a)';
  if (roleCodes.includes('ACADEMIC_COORDINATOR')) return 'Coordinador(a) Académico(a)';
  if (roleCodes.includes('DISCIPLINE_COORDINATOR')) return 'Coordinador(a) de Convivencia';
  if (roleCodes.includes('COUNSELOR')) return 'Orientador(a) Escolar';
  if (roleCodes.includes('FINANCE_MANAGER')) return 'Tesorería / Gestión Financiera';
  if (roleCodes.includes('TEACHER')) return 'Docente';
  if (roleCodes.includes('SCHOOL_ADMIN')) return 'Dirección Administrativa';
  return 'Funcionario(a)';
}

function buildSignatoryCode(fullName: string, roleTitle: string): string {
  const base = `${roleTitle}_${fullName}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${base || 'FIRMANTE'}_${suffix}`.slice(0, 48);
}

@Injectable()
export class SignaturesService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly abacService: AbacService,
  ) {}

  private assertCanSelfManageRole(actor: TenantAccessJwtPayload): void {
    const isStaff = actor.roles.some((r) => STAFF_ROLE_SET.has(r));
    if (!isStaff) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Solo el personal institucional (directivos, coordinadores, docentes, orientación o finanzas) puede registrar firma digital.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async getSelfManagementFlag(): Promise<boolean> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      select: { normativePresetCode: true, normativeRulesJson: true },
    });
    const settings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );
    return settings.allowStaffSelfSignatureManagement;
  }

  private async mirrorUserSignatureToSchoolConfig(
    userId: string,
    signatureFileId: string | null,
  ): Promise<void> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const cfg = await prisma.schoolConfig.findFirst({
      select: { id: true, rectorUserId: true, secretaryUserId: true },
    });
    if (!cfg) return;

    const patch: { rectorSignatureId?: string | null; secretarySignatureId?: string | null } = {};
    if (cfg.rectorUserId === userId) {
      patch.rectorSignatureId = signatureFileId;
    }
    if (cfg.secretaryUserId === userId) {
      patch.secretarySignatureId = signatureFileId;
    }
    if (Object.keys(patch).length > 0) {
      await prisma.schoolConfig.update({
        where: { id: cfg.id },
        data: patch,
      });
    }
  }

  // ===========================================================================
  // 1. CONSOLA CENTRALIZADA DE FIRMAS (/admin -> Configuración -> Firmas y Autoridades)
  // ===========================================================================

  async getWorkspace(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const allowedCampuses = await this.abacService.getUserAllowedCampusIds(actor.sub);

    const [cfg, years, campuses, staffUsers, signatories] = await Promise.all([
      prisma.schoolConfig.findFirst({
        select: {
          id: true,
          normativePresetCode: true,
          normativeRulesJson: true,
          rectorUserId: true,
          rectorName: true,
          rectorSignatureId: true,
          secretaryUserId: true,
          secretaryName: true,
          secretarySignatureId: true,
        },
      }),
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
        select: { id: true, yearCode: true, name: true, status: true, isCurrent: true, isClosed: true },
      }),
      prisma.campus.findMany({
        where: {
          deletedAt: null,
          isActive: true,
          ...(allowedCampuses !== null ? { id: { in: allowedCampuses } } : {}),
        },
        orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true, isMain: true },
      }),
      prisma.user.findMany({
        where: {
          deletedAt: null,
          status: 'ACTIVE',
          userRoles: {
            some: {
              role: { code: { in: [...STAFF_SIGNATURE_ROLES] } },
              ...(allowedCampuses !== null
                ? { OR: [{ campusId: null }, { campusId: { in: allowedCampuses } }] }
                : {}),
            },
          },
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          documentType: true,
          documentNumber: true,
          signatureFileId: true,
          signatureTitle: true,
          signatureSubtitle: true,
          signatureUpdatedAt: true,
          userRoles: {
            select: {
              campusId: true,
              campus: { select: { id: true, name: true } },
              role: { select: { code: true, name: true } },
            },
          },
          teacherProfile: {
            select: {
              id: true,
              specialty: true,
              isActive: true,
            },
          },
        },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
      prisma.documentSignatory.findMany({
        orderBy: [{ sortOrder: 'asc' }, { fullName: 'asc' }],
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
    ]);

    const normalizedYears = years.map((y) => ({ ...y, status: resolveAcademicYearStatus(y) }));
    const activeYear =
      normalizedYears.find((y) => y.status === 'VIGENTE') ??
      normalizedYears.find((y) => y.status === 'INSCRIPCION') ??
      normalizedYears[0] ??
      null;

    const [homeroomGroups, coordinatorAssignments, teacherAssignments] = activeYear
      ? await Promise.all([
          prisma.academicGroup.findMany({
            where: {
              academicYearId: activeYear.id,
              deletedAt: null,
              isActive: true,
              homeroomTeacherId: { not: null },
              ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
            },
            select: {
              id: true,
              code: true,
              name: true,
              campusId: true,
              homeroomTeacherId: true,
              gradeLevel: { select: { name: true } },
            },
          }),
          prisma.groupCoordinatorAssignment.findMany({
            where: {
              academicYearId: activeYear.id,
              isActive: true,
              academicGroup: {
                deletedAt: null,
                ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
              },
            },
            select: {
              userId: true,
              coordinatorType: true,
              academicGroupId: true,
            },
          }),
          prisma.teacherAssignment.findMany({
            where: {
              isActive: true,
              academicGroup: {
                academicYearId: activeYear.id,
                deletedAt: null,
                ...(allowedCampuses !== null ? { campusId: { in: allowedCampuses } } : {}),
              },
            },
            select: {
              teacherId: true,
              academicGroupId: true,
            },
          }),
        ])
      : [[], [], []];

    const homeroomsByTeacherId = new Map<string, string[]>();
    for (const g of homeroomGroups) {
      if (!g.homeroomTeacherId) continue;
      const list = homeroomsByTeacherId.get(g.homeroomTeacherId) ?? [];
      list.push(`${g.gradeLevel.name} ${formatAcademicGroupShortLabel(g)}`);
      homeroomsByTeacherId.set(g.homeroomTeacherId, list);
    }

    const coordByUserId = new Map<string, { types: Set<string>; groupIds: Set<string> }>();
    for (const ca of coordinatorAssignments) {
      let item = coordByUserId.get(ca.userId);
      if (!item) {
        item = { types: new Set<string>(), groupIds: new Set<string>() };
        coordByUserId.set(ca.userId, item);
      }
      item.types.add(ca.coordinatorType);
      item.groupIds.add(ca.academicGroupId);
    }

    const teachGroupCountByTeacherId = new Map<string, Set<string>>();
    for (const ta of teacherAssignments) {
      let set = teachGroupCountByTeacherId.get(ta.teacherId);
      if (!set) {
        set = new Set<string>();
        teachGroupCountByTeacherId.set(ta.teacherId, set);
      }
      set.add(ta.academicGroupId);
    }

    const settings = resolveInstitutionalSettings(
      cfg?.normativeRulesJson,
      cfg?.normativePresetCode,
    );

    const staff = staffUsers.map((u) => {
      const roleCodes = Array.from(new Set(u.userRoles.map((ur) => ur.role.code)));
      const roles = u.userRoles.map((ur) => ({
        code: ur.role.code,
        name: ur.role.name,
        campusId: ur.campusId,
        campusName: ur.campus?.name ?? 'Todas las sedes',
      }));
      const campusIds = Array.from(
        new Set(u.userRoles.map((ur) => ur.campusId).filter((id): id is string => Boolean(id))),
      );

      const isRectorConfig = Boolean(cfg?.rectorUserId && cfg.rectorUserId === u.id);
      const isSecretaryConfig = Boolean(cfg?.secretaryUserId && cfg.secretaryUserId === u.id);
      const homeroomLabels = u.teacherProfile
        ? homeroomsByTeacherId.get(u.teacherProfile.id) ?? []
        : [];
      const coordInfo = coordByUserId.get(u.id);
      const teachingGroupsCount = u.teacherProfile
        ? teachGroupCountByTeacherId.get(u.teacherProfile.id)?.size ?? 0
        : 0;

      const categories = new Set<string>();
      if (isRectorConfig || isSecretaryConfig || roleCodes.includes('RECTOR') || roleCodes.includes('SECRETARY')) {
        categories.add('DIRECTIVE');
      }
      if (
        roleCodes.includes('ACADEMIC_COORDINATOR') ||
        roleCodes.includes('DISCIPLINE_COORDINATOR') ||
        Boolean(coordInfo && coordInfo.groupIds.size > 0)
      ) {
        categories.add('COORDINATOR');
      }
      if (homeroomLabels.length > 0) {
        categories.add('HOMEROOM_TEACHER');
      }
      if (roleCodes.includes('TEACHER') || Boolean(u.teacherProfile)) {
        categories.add('TEACHER');
      }
      if (roleCodes.includes('COUNSELOR')) {
        categories.add('WELFARE');
      }
      if (roleCodes.includes('FINANCE_MANAGER')) {
        categories.add('FINANCE');
      }
      if (roleCodes.includes('SCHOOL_ADMIN')) {
        categories.add('ADMIN');
      }

      const contextBadges: string[] = [];
      if (isRectorConfig) contextBadges.push('Rectoría titular');
      if (isSecretaryConfig) contextBadges.push('Secretaría titular');
      if (coordInfo && coordInfo.groupIds.size > 0) {
        const typeStr = Array.from(coordInfo.types)
          .map((t) =>
            t === 'ACADEMIC'
              ? 'Académico'
              : t === 'DISCIPLINE'
                ? 'Convivencia'
                : 'General',
          )
          .join('/');
        contextBadges.push(`Coord. ${typeStr}: ${coordInfo.groupIds.size} grupo(s)`);
      }
      if (homeroomLabels.length > 0) {
        contextBadges.push(`Dir. Grupo: ${homeroomLabels.join(', ')}`);
      }
      if (teachingGroupsCount > 0 && homeroomLabels.length === 0) {
        contextBadges.push(`Carga docente: ${teachingGroupsCount} grupo(s)`);
      }

      // Fallback transparente si el usuario es rector/secretaría titular y aún solo existía en cfg_colegio
      const effectiveFileId =
        u.signatureFileId ??
        (isRectorConfig ? cfg?.rectorSignatureId ?? null : null) ??
        (isSecretaryConfig ? cfg?.secretarySignatureId ?? null : null);

      return {
        id: u.id,
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        phone: u.phone,
        documentType: u.documentType,
        documentNumber: u.documentNumber,
        roles,
        roleCodes,
        campusIds,
        categories: Array.from(categories),
        contextBadges,
        isRectorConfig,
        isSecretaryConfig,
        isHomeroomTeacher: homeroomLabels.length > 0,
        isAssignedCoordinator: Boolean(coordInfo && coordInfo.groupIds.size > 0),
        coordinatedGroupsCount: coordInfo?.groupIds.size ?? 0,
        homeroomLabels,
        hasSignature: Boolean(effectiveFileId),
        signatureFileId: effectiveFileId,
        signatureTitle: u.signatureTitle || defaultTitleForRoles(roleCodes),
        signatureSubtitle:
          u.signatureSubtitle ??
          (u.documentNumber ? `${u.documentType ?? 'CC'} ${u.documentNumber}` : null),
        signatureUpdatedAt: u.signatureUpdatedAt?.toISOString() ?? null,
      };
    });

    const countCov = (list: typeof staff) => ({
      total: list.length,
      signed: list.filter((x) => x.hasSignature).length,
    });

    const coverage = {
      directives: countCov(staff.filter((s) => s.categories.includes('DIRECTIVE'))),
      coordinators: countCov(staff.filter((s) => s.categories.includes('COORDINATOR'))),
      homeroomTeachers: countCov(staff.filter((s) => s.isHomeroomTeacher)),
      teachers: countCov(staff.filter((s) => s.categories.includes('TEACHER'))),
      welfareAndFinance: countCov(
        staff.filter((s) => s.categories.includes('WELFARE') || s.categories.includes('FINANCE')),
      ),
      customSignatories: {
        total: signatories.filter((s) => s.isActive).length,
        signed: signatories.filter((s) => s.isActive && Boolean(s.signatureFileId)).length,
      },
      overall: countCov(staff),
    };

    return {
      activeYear,
      allowStaffSelfSignatureManagement: settings.allowStaffSelfSignatureManagement,
      campuses,
      schoolDirectives: cfg
        ? {
            rectorUserId: cfg.rectorUserId,
            rectorName: cfg.rectorName,
            hasRectorSignature: Boolean(cfg.rectorSignatureId),
            secretaryUserId: cfg.secretaryUserId,
            secretaryName: cfg.secretaryName,
            hasSecretarySignature: Boolean(cfg.secretarySignatureId),
          }
        : null,
      staff,
      signatories: signatories.map((s) => ({
        id: s.id,
        code: s.code,
        category: s.category,
        fullName: s.fullName,
        roleTitle: s.roleTitle,
        subtitle: s.subtitle,
        documentNumber: s.documentNumber,
        userId: s.userId,
        linkedUserName: s.user ? `${s.user.firstName} ${s.user.lastName}`.trim() : null,
        hasSignature: Boolean(s.signatureFileId),
        signatureFileId: s.signatureFileId,
        isActive: s.isActive,
        sortOrder: s.sortOrder,
        updatedAt: s.updatedAt.toISOString(),
      })),
      coverage,
    };
  }

  // ===========================================================================
  // 2. AUTOGESTIÓN DE FIRMA DEL USUARIO AUTENTICADO (/api/signatures/me)
  // ===========================================================================

  async getMySignature(actor: TenantAccessJwtPayload) {
    this.assertCanSelfManageRole(actor);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const [allowSelfManagement, user, cfg, years] = await Promise.all([
      this.getSelfManagementFlag(),
      prisma.user.findFirst({
        where: { id: actor.sub, deletedAt: null },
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
          signatureUpdatedAt: true,
          userRoles: { select: { role: { select: { code: true, name: true } } } },
          teacherProfile: { select: { id: true } },
        },
      }),
      prisma.schoolConfig.findFirst({
        select: {
          rectorUserId: true,
          rectorSignatureId: true,
          secretaryUserId: true,
          secretarySignatureId: true,
        },
      }),
      prisma.academicYear.findMany({
        where: { deletedAt: null },
        orderBy: [{ yearCode: 'desc' }],
        select: { id: true, name: true, status: true, isCurrent: true, isClosed: true },
      }),
    ]);

    if (!user) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    const normalizedYears = years.map((y) => ({ ...y, status: resolveAcademicYearStatus(y) }));
    const activeYear =
      normalizedYears.find((y) => y.status === 'VIGENTE') ??
      normalizedYears.find((y) => y.status === 'INSCRIPCION') ??
      normalizedYears[0] ??
      null;

    const [homerooms, coordRows] = activeYear
      ? await Promise.all([
          user.teacherProfile
            ? prisma.academicGroup.findMany({
                where: {
                  academicYearId: activeYear.id,
                  homeroomTeacherId: user.teacherProfile.id,
                  deletedAt: null,
                  isActive: true,
                },
                select: {
                  id: true,
                  code: true,
                  name: true,
                  gradeLevel: { select: { name: true } },
                },
              })
            : Promise.resolve([]),
          prisma.groupCoordinatorAssignment.findMany({
            where: {
              academicYearId: activeYear.id,
              userId: user.id,
              isActive: true,
              academicGroup: { deletedAt: null },
            },
            select: {
              coordinatorType: true,
              academicGroup: {
                select: { code: true, name: true, gradeLevel: { select: { name: true } } },
              },
            },
          }),
        ])
      : [[], []];

    const roleCodes = Array.from(new Set(user.userRoles.map((r) => r.role.code)));
    const effectiveFileId =
      user.signatureFileId ??
      (cfg?.rectorUserId === user.id ? cfg.rectorSignatureId : null) ??
      (cfg?.secretaryUserId === user.id ? cfg.secretarySignatureId : null);

    return {
      userId: user.id,
      fullName: `${user.firstName} ${user.lastName}`.trim(),
      email: user.email,
      roles: user.userRoles.map((r) => r.role),
      allowSelfManagement,
      hasSignature: Boolean(effectiveFileId),
      signatureFileId: effectiveFileId,
      signatureTitle: user.signatureTitle || defaultTitleForRoles(roleCodes),
      signatureSubtitle:
        user.signatureSubtitle ??
        (user.documentNumber ? `${user.documentType ?? 'CC'} ${user.documentNumber}` : null),
      signatureUpdatedAt: user.signatureUpdatedAt?.toISOString() ?? null,
      activeYearName: activeYear?.name ?? null,
      homeroomGroups: homerooms.map((g) => `${g.gradeLevel.name} ${formatAcademicGroupShortLabel(g)}`),
      coordinatedGroups: coordRows.map((c) => ({
        type: c.coordinatorType,
        typeLabel: COORDINATOR_TYPE_LABELS[c.coordinatorType],
        groupLabel: `${c.academicGroup.gradeLevel.name} ${formatAcademicGroupShortLabel(c.academicGroup)}`,
      })),
    };
  }

  // ===========================================================================
  // 3. SUBIR / ACTUALIZAR METADATOS / ELIMINAR FIRMA DE USUARIO
  // ===========================================================================

  async uploadUserSignature(
    targetUserId: string,
    file: Express.Multer.File | undefined,
    metaInput: UserSignatureMetadataInput,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
    isSelf: boolean,
  ) {
    if (!file) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe adjuntar una imagen de firma (PNG, WEBP o JPEG) en el campo "file".',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (isSelf) {
      this.assertCanSelfManageRole(actor);
      const allowed = await this.getSelfManagementFlag();
      if (!allowed && !actor.permissions.includes('signatures:manage')) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'La autogestión de firmas está desactivada en Configuración Global. Solicita la carga a Secretaría o Administración.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const targetUser = await prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        signatureFileId: true,
        signatureTitle: true,
        signatureSubtitle: true,
        userRoles: { select: { role: { select: { code: true } } } },
      },
    });

    if (!targetUser) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Usuario no encontrado en la institución.',
        HttpStatus.NOT_FOUND,
      );
    }

    const savedFile = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname || 'firma.png',
      declaredMime: file.mimetype || 'image/png',
      category: 'signatures',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
      allowedMimes: SIGNATURE_ALLOWED_MIMES,
      maxBytes: SIGNATURE_MAX_BYTES,
    });

    const roleCodes = targetUser.userRoles.map((ur) => ur.role.code);
    const nextTitle =
      metaInput.signatureTitle !== undefined
        ? metaInput.signatureTitle
        : targetUser.signatureTitle || defaultTitleForRoles(roleCodes);
    const nextSubtitle =
      metaInput.signatureSubtitle !== undefined
        ? metaInput.signatureSubtitle
        : targetUser.signatureSubtitle;

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        signatureFileId: savedFile.id,
        signatureTitle: nextTitle,
        signatureSubtitle: nextSubtitle,
        signatureUpdatedAt: new Date(),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        signatureFileId: true,
        signatureTitle: true,
        signatureSubtitle: true,
        signatureUpdatedAt: true,
      },
    });

    await this.mirrorUserSignatureToSchoolConfig(targetUser.id, savedFile.id);

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: isSelf ? 'SELF_SIGNATURE_UPDATED' : 'USER_SIGNATURE_UPDATED',
      entityType: 'USER_SIGNATURE',
      entityId: targetUser.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: {
        signatureFileId: targetUser.signatureFileId,
        signatureTitle: targetUser.signatureTitle,
        signatureSubtitle: targetUser.signatureSubtitle,
      },
      after: {
        signatureFileId: updated.signatureFileId,
        signatureTitle: updated.signatureTitle,
        signatureSubtitle: updated.signatureSubtitle,
        sha256Checksum: savedFile.sha256Checksum,
      },
    });

    return {
      userId: updated.id,
      fullName: `${updated.firstName} ${updated.lastName}`.trim(),
      hasSignature: Boolean(updated.signatureFileId),
      signatureFileId: updated.signatureFileId,
      signatureTitle: updated.signatureTitle,
      signatureSubtitle: updated.signatureSubtitle,
      signatureUpdatedAt: updated.signatureUpdatedAt?.toISOString() ?? null,
    };
  }

  async updateUserSignatureMetadata(
    targetUserId: string,
    dto: UserSignatureMetadataInput,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
    isSelf: boolean,
  ) {
    if (isSelf) {
      this.assertCanSelfManageRole(actor);
      const allowed = await this.getSelfManagementFlag();
      if (!allowed && !actor.permissions.includes('signatures:manage')) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'La autogestión de firmas está desactivada en Configuración Global.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const targetUser = await prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true, firstName: true, lastName: true, signatureTitle: true, signatureSubtitle: true },
    });
    if (!targetUser) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        ...(dto.signatureTitle !== undefined ? { signatureTitle: dto.signatureTitle } : {}),
        ...(dto.signatureSubtitle !== undefined ? { signatureSubtitle: dto.signatureSubtitle } : {}),
        signatureUpdatedAt: new Date(),
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        signatureFileId: true,
        signatureTitle: true,
        signatureSubtitle: true,
        signatureUpdatedAt: true,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: isSelf ? 'SELF_SIGNATURE_METADATA_UPDATED' : 'USER_SIGNATURE_METADATA_UPDATED',
      entityType: 'USER_SIGNATURE',
      entityId: targetUser.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: {
        signatureTitle: targetUser.signatureTitle,
        signatureSubtitle: targetUser.signatureSubtitle,
      },
      after: {
        signatureTitle: updated.signatureTitle,
        signatureSubtitle: updated.signatureSubtitle,
      },
    });

    return {
      userId: updated.id,
      fullName: `${updated.firstName} ${updated.lastName}`.trim(),
      hasSignature: Boolean(updated.signatureFileId),
      signatureFileId: updated.signatureFileId,
      signatureTitle: updated.signatureTitle,
      signatureSubtitle: updated.signatureSubtitle,
      signatureUpdatedAt: updated.signatureUpdatedAt?.toISOString() ?? null,
    };
  }

  async deleteUserSignature(
    targetUserId: string,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
    isSelf: boolean,
  ) {
    if (isSelf) {
      this.assertCanSelfManageRole(actor);
      const allowed = await this.getSelfManagementFlag();
      if (!allowed && !actor.permissions.includes('signatures:manage')) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'La autogestión de firmas está desactivada en Configuración Global.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const targetUser = await prisma.user.findFirst({
      where: { id: targetUserId, deletedAt: null },
      select: { id: true, signatureFileId: true },
    });
    if (!targetUser) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        signatureFileId: null,
        signatureUpdatedAt: new Date(),
      },
    });

    await this.mirrorUserSignatureToSchoolConfig(targetUser.id, null);

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: isSelf ? 'SELF_SIGNATURE_DELETED' : 'USER_SIGNATURE_DELETED',
      entityType: 'USER_SIGNATURE',
      entityId: targetUser.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: { signatureFileId: targetUser.signatureFileId },
      after: { signatureFileId: null },
    });

    return { deleted: true, userId: targetUser.id };
  }

  // ===========================================================================
  // 4. FIRMANTES ADICIONALES / INSTITUCIONALES (cfg_firmantes_documentos)
  // ===========================================================================

  async createSignatory(
    dto: DocumentSignatoryCreateInput,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const code = dto.code?.trim().toUpperCase() || buildSignatoryCode(dto.fullName, dto.roleTitle);

    const existing = await prisma.documentSignatory.findUnique({ where: { code } });
    if (existing) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        `Ya existe un firmante institucional con el código "${code}".`,
        HttpStatus.CONFLICT,
      );
    }

    if (dto.userId) {
      const user = await prisma.user.findFirst({
        where: { id: dto.userId, deletedAt: null },
        select: { id: true },
      });
      if (!user) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El usuario vinculado seleccionado no existe.',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const created = await prisma.documentSignatory.create({
      data: {
        code,
        category: dto.category,
        fullName: dto.fullName,
        roleTitle: dto.roleTitle,
        subtitle: dto.subtitle ?? null,
        documentNumber: dto.documentNumber ?? null,
        userId: dto.userId ?? null,
        isActive: dto.isActive ?? true,
        sortOrder: dto.sortOrder ?? 0,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIGNATORY_CREATED',
      entityType: 'DOCUMENT_SIGNATORY',
      entityId: created.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      after: created,
    });

    return created;
  }

  async updateSignatory(
    id: string,
    dto: DocumentSignatoryUpdateInput,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.documentSignatory.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Firmante no encontrado.', HttpStatus.NOT_FOUND);
    }

    if (dto.userId) {
      const user = await prisma.user.findFirst({
        where: { id: dto.userId, deletedAt: null },
        select: { id: true },
      });
      if (!user) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'El usuario vinculado seleccionado no existe.',
          HttpStatus.NOT_FOUND,
        );
      }
    }

    const updated = await prisma.documentSignatory.update({
      where: { id },
      data: {
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
        ...(dto.roleTitle !== undefined ? { roleTitle: dto.roleTitle } : {}),
        ...(dto.subtitle !== undefined ? { subtitle: dto.subtitle } : {}),
        ...(dto.documentNumber !== undefined ? { documentNumber: dto.documentNumber } : {}),
        ...(dto.userId !== undefined ? { userId: dto.userId } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIGNATORY_UPDATED',
      entityType: 'DOCUMENT_SIGNATORY',
      entityId: updated.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: current,
      after: updated,
    });

    return updated;
  }

  async uploadSignatorySignature(
    id: string,
    file: Express.Multer.File | undefined,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
  ) {
    if (!file) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe adjuntar una imagen de firma en el campo "file".',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.documentSignatory.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Firmante no encontrado.', HttpStatus.NOT_FOUND);
    }

    const savedFile = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname || 'firma.png',
      declaredMime: file.mimetype || 'image/png',
      category: 'signatures',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
      allowedMimes: SIGNATURE_ALLOWED_MIMES,
      maxBytes: SIGNATURE_MAX_BYTES,
    });

    const updated = await prisma.documentSignatory.update({
      where: { id },
      data: { signatureFileId: savedFile.id },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIGNATORY_SIGNATURE_UPDATED',
      entityType: 'DOCUMENT_SIGNATORY',
      entityId: updated.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: { signatureFileId: current.signatureFileId },
      after: { signatureFileId: updated.signatureFileId, sha256Checksum: savedFile.sha256Checksum },
    });

    return updated;
  }

  async deleteSignatorySignature(
    id: string,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.documentSignatory.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Firmante no encontrado.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.documentSignatory.update({
      where: { id },
      data: { signatureFileId: null },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIGNATORY_SIGNATURE_DELETED',
      entityType: 'DOCUMENT_SIGNATORY',
      entityId: updated.id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: { signatureFileId: current.signatureFileId },
      after: { signatureFileId: null },
    });

    return updated;
  }

  async deleteSignatory(
    id: string,
    actor: TenantAccessJwtPayload,
    auditMeta: SignatureAuditMeta,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.documentSignatory.findUnique({ where: { id } });
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Firmante no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.documentSignatory.delete({ where: { id } });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'SIGNATORY_DELETED',
      entityType: 'DOCUMENT_SIGNATORY',
      entityId: id,
      ipAddress: auditMeta.ipAddress,
      requestId: auditMeta.requestId,
      before: current,
    });

    return { deleted: true, id };
  }

  // ===========================================================================
  // 5. STREAM BINARIO AUTENTICADO DE IMAGEN DE FIRMA (SCHOOL_INTERNAL)
  // ===========================================================================

  async getSignatureFileBuffer(fileId: string, actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const file = await prisma.storedFile.findFirst({
      where: { id: fileId, deletedAt: null },
      select: { id: true, storageKey: true, detectedMime: true, originalFilename: true },
    });

    if (!file || !file.detectedMime.startsWith('image/')) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Imagen de firma no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const canManageAll =
      actor.permissions.includes('signatures:manage') ||
      actor.permissions.includes('school_config:update') ||
      actor.permissions.includes('templates:select');

    if (!canManageAll) {
      const [ownUser, cfg, ownSignatory] = await Promise.all([
        prisma.user.findFirst({
          where: { id: actor.sub, signatureFileId: file.id, deletedAt: null },
          select: { id: true },
        }),
        prisma.schoolConfig.findFirst({
          where: {
            OR: [
              { rectorUserId: actor.sub, rectorSignatureId: file.id },
              { secretaryUserId: actor.sub, secretarySignatureId: file.id },
            ],
          },
          select: { id: true },
        }),
        prisma.documentSignatory.findFirst({
          where: { userId: actor.sub, signatureFileId: file.id },
          select: { id: true },
        }),
      ]);

      if (!ownUser && !cfg && !ownSignatory) {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'No tienes autorización para visualizar esta imagen de firma digital.',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const buffer = await this.storageService.readTenantFile(file.storageKey);
    return {
      buffer,
      mime: file.detectedMime,
      filename: file.originalFilename,
    };
  }
}
