import { PERMISSION_CODES, SCHOOL_ROLE_CODES } from '@cincod/shared-types';
import type { PrismaClient as TenantPrismaClient } from '../../apps/backend/node_modules/@prisma/client-tenant';

export const ROLE_LABELS: Record<string, string> = {
  SCHOOL_ADMIN: 'Administrador del Colegio',
  RECTOR: 'Rector(a)',
  ACADEMIC_COORDINATOR: 'Coordinador Académico',
  DISCIPLINE_COORDINATOR: 'Coordinador de Convivencia',
  TEACHER: 'Docente',
  SECRETARY: 'Secretaría Académica',
  COUNSELOR: 'Orientación y Psicología (PIAR)',
  FINANCE_MANAGER: 'Gestión Financiera',
  STUDENT: 'Estudiante',
  GUARDIAN: 'Acudiente / Padre de Familia',
  ASPIRANT: 'Aspirante',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  RECTOR: [
    'signatures:manage',
  'school_config:read',
    'landing:manage',
    'landing:publish',
    'pqrs:read',
    'pqrs:respond',
    'users:read',
    'academic:read',
    'students:read',
    'enrollments:read',
    'grades:read',
    'lesson_plans:read',
    'assessments:read',
    'attendance:read',
    'simpade:read',
    'audit:read',
  ],
  ACADEMIC_COORDINATOR: [
    'landing:manage',
    'landing:publish',
    'pqrs:read',
    'pqrs:respond',
    'academic:read',
    'academic:manage',
    'teacher_load:manage',
    'students:read',
    'students:write',
    'enrollments:read',
    'enrollments:manage',
    'enrollments:withdraw',
    'grading_config:manage',
    'periods:manage',
    'grades:read',
    'grades:write',
    'grades:modify_closed',
    'grades:publish',
    'lesson_plans:read',
    'lesson_plans:write',
    'lesson_plans:review',
    'lesson_plans:publish',
    'assessments:read',
    'assessments:manage',
    'question_bank:manage',
    'attendance:read',
    'attendance:write',
    'observer:read',
    'observer:write',
    'piar:read',
    'simat:import',
    'simat:export',
    'simpade:read',
    'simpade:export',
    'documents:generate',
    'signatures:manage',
  ],
  DISCIPLINE_COORDINATOR: [
    'pqrs:read',
    'pqrs:respond',
    'academic:read',
    'students:read',
    'enrollments:read',
    'attendance:read',
    'attendance:write',
    'observer:read',
    'observer:write',
    'observer:read_confidential',
    'simpade:read',
    'simpade:export',
  ],
  SECRETARY: [
    'landing:manage',
    'landing:publish',
    'pqrs:read',
    'pqrs:respond',
    'users:approve_registration',
    'academic:read',
    'students:read',
    'students:write',
    'enrollments:read',
    'enrollments:manage',
    'enrollments:withdraw',
    'grades:read',
    'attendance:read',
    'simat:import',
    'simat:export',
    'simpade:read',
    'simpade:export',
    'documents:generate',
    'signatures:manage',
  ],
  TEACHER: [
    'academic:read',
    'students:read',
    'enrollments:read',
    'grades:read',
    'grades:write',
    'lesson_plans:read',
    'lesson_plans:write',
    'lesson_plans:publish',
    'assessments:read',
    'assessments:manage',
    'question_bank:manage',
    'attendance:read',
    'attendance:write',
    'observer:read',
    'observer:write',
    'piar:read',
    'documents:generate',
  ],
  COUNSELOR: [
    'academic:read',
    'students:read',
    'enrollments:read',
    'attendance:read',
    'observer:read',
    'observer:write',
    'observer:read_confidential',
    'piar:read',
    'piar:write',
    'counseling:read',
    'counseling:write',
    'simpade:read',
    'simpade:export',
  ],
  FINANCE_MANAGER: ['students:read', 'enrollments:read', 'finance:read', 'finance:manage', 'finance:record_payment'],
  STUDENT: [
    'academic:read',
    'students:read',
    'enrollments:read',
    'grades:read',
    'assessments:read',
    'assessments:take',
    'attendance:read',
    'observer:read',
    'documents:read_own',
    'finance:read',
  ],
  GUARDIAN: [
    'academic:read',
    'students:read',
    'enrollments:read',
    'grades:read',
    'assessments:read',
    'attendance:read',
    'observer:read',
    'documents:read_own',
    'finance:read',
  ],
  ASPIRANT: ['admissions:apply_own'],
};

/**
 * Sincroniza idempotentemente roles base, catálogo de permisos y matriz RBAC por defecto
 * en la BD de un colegio sin borrar permisos personalizados existentes.
 */
export async function syncTenantDefaultRbac(
  tenantPrisma: TenantPrismaClient,
): Promise<Map<string, string>> {
  const roleMap = new Map<string, string>();
  for (const code of SCHOOL_ROLE_CODES) {
    const role = await tenantPrisma.role.upsert({
      where: { code },
      update: { name: ROLE_LABELS[code] || code },
      create: { code, name: ROLE_LABELS[code] || code, isSystem: true },
    });
    roleMap.set(code, role.id);
  }

  const adminRoleId = roleMap.get('SCHOOL_ADMIN')!;
  const permIdByCode = new Map<string, string>();
  for (const permCode of PERMISSION_CODES) {
    const [moduleCode, action] = permCode.split(':');
    const perm = await tenantPrisma.permission.upsert({
      where: { code: permCode },
      update: {},
      create: { code: permCode, moduleCode, action },
    });
    permIdByCode.set(permCode, perm.id);
    await tenantPrisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminRoleId, permissionId: perm.id } },
      update: {},
      create: { roleId: adminRoleId, permissionId: perm.id },
    });
  }

  for (const [roleCode, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    const rId = roleMap.get(roleCode);
    if (!rId) continue;
    for (const pCode of perms) {
      const pId = permIdByCode.get(pCode);
      if (!pId) continue;
      await tenantPrisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: rId, permissionId: pId } },
        update: {},
        create: { roleId: rId, permissionId: pId },
      });
    }
  }

  return roleMap;
}
