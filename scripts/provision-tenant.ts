import 'dotenv/config';
import { execSync } from 'child_process';
import mysql from 'mysql2/promise';
import * as path from 'path';
import {
  LANDING_MODULE_KEYS,
  PERMISSION_CODES,
  SCHOOL_ROLE_CODES,
} from '@cincod/shared-types';
import { provisionTenantSchema } from '@cincod/shared-validation';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import { COLOMBIA_MEN_PRESET } from '../apps/backend/prisma/tenant/presets/colombia-men.preset';
import { GENERIC_LATAM_PRESET } from '../apps/backend/prisma/tenant/presets/generic-latam.preset';
import { encryptCompactSecret } from './lib/crypto-helper';

function parseCliArgs(argv: string[]): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx > 2) {
        const key = arg.slice(2, eqIdx);
        const value = arg.slice(eqIdx + 1);
        parsed[key] = value;
      }
    }
  }
  return parsed;
}

const ROLE_LABELS: Record<string, string> = {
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

const LANDING_TITLES: Record<string, string> = {
  HERO: 'Portada Institucional',
  ABOUT: 'Acerca del Colegio',
  NEWS_EVENTS: 'Noticias y Eventos',
  MEMORIES: 'Memorias Institucionales',
  ACADEMIC_OFFER: 'Oferta Académica',
  INSTITUTIONAL_DOCS: 'Documentos y Transparencia',
  ADMISSIONS_REGISTER: 'Admisiones y Registro',
  CONTACT_PQRS: 'Contacto y PQRS',
};

const PLAN_RANK: Record<string, number> = {
  STARTER: 1,
  STANDARD: 2,
  PREMIUM: 3,
  ENTERPRISE: 4,
};

async function main(): Promise<void> {
  const rawArgs = parseCliArgs(process.argv.slice(2));
  const allowedModuleCodes = rawArgs.modules
    ? rawArgs.modules
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const input = provisionTenantSchema.parse({
    slug: rawArgs.slug,
    name: rawArgs.name,
    subdomain: rawArgs.subdomain || rawArgs.slug,
    normativePreset: rawArgs.preset || 'COLOMBIA_MEN',
    calendarType: rawArgs.calendar || 'CALENDAR_A',
    countryCode: rawArgs.country || 'CO',
    currencyCode: rawArgs.currency || 'COP',
    timezone: rawArgs.timezone || 'America/Bogota',
    locale: rawArgs.locale || 'es-CO',
    subscriptionPlan: rawArgs.plan || 'STANDARD',
    maxStudents: rawArgs['max-students'] ? Number(rawArgs['max-students']) : 1500,
    storageQuotaMb: rawArgs['storage-mb'] ? Number(rawArgs['storage-mb']) : 10240,
    allowedModuleCodes,
    adminEmail: rawArgs['admin-email'],
    adminFirstName: rawArgs['admin-first'] || 'Administrador',
    adminLastName: rawArgs['admin-last'] || 'Institucional',
  });

  const dbHost = process.env.DB_HOST || 'localhost';
  const dbPort = Number(process.env.DB_PORT || 3306);
  const dbUser = process.env.DB_USER || 'root';
  const dbPassword = process.env.DB_PASSWORD || '';
  const dbName = `db_cincod_${input.slug.replace(/-/g, '_')}`;

  console.log(`[provision-tenant] Iniciando aprovisionamiento para "${input.name}" (BD: ${dbName}, preset: ${input.normativePreset})`);

  // 1. Crear BD aislada en MariaDB 11
  const connection = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
  });
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
    );
    console.log(`[provision-tenant] Base de datos \`${dbName}\` creada/verificada.`);
  } finally {
    await connection.end();
  }

  // 2. Registrar tenant en db_cincod (estado inicial PROVISIONING)
  const masterPrisma = new MasterPrismaClient();
  const dbPasswordEncrypted = encryptCompactSecret(dbPassword, 1);

  const tenant = await masterPrisma.tenant.upsert({
    where: { slug: input.slug },
    update: {
      name: input.name,
      subdomain: input.subdomain || input.slug,
      normativePreset: input.normativePreset,
      calendarType: input.calendarType,
      countryCode: input.countryCode,
      currencyCode: input.currencyCode,
      timezone: input.timezone,
      locale: input.locale,
      subscriptionPlan: input.subscriptionPlan,
      maxStudents: input.maxStudents,
      storageQuotaMb: input.storageQuotaMb,
      dbName,
      dbHost,
      dbPort,
      dbUser,
      dbPasswordEncrypted,
      dbKeyVersion: 1,
      status: 'PROVISIONING',
      contactEmail: input.adminEmail,
    },
    create: {
      slug: input.slug,
      name: input.name,
      subdomain: input.subdomain || input.slug,
      normativePreset: input.normativePreset,
      calendarType: input.calendarType,
      countryCode: input.countryCode,
      currencyCode: input.currencyCode,
      timezone: input.timezone,
      locale: input.locale,
      subscriptionPlan: input.subscriptionPlan,
      maxStudents: input.maxStudents,
      storageQuotaMb: input.storageQuotaMb,
      dbName,
      dbHost,
      dbPort,
      dbUser,
      dbPasswordEncrypted,
      dbKeyVersion: 1,
      status: 'PROVISIONING',
      contactEmail: input.adminEmail,
    },
  });

  // 3. Habilitar módulos y paquetes de plantillas según plan o selección inicial en db_cincod
  const globalModules = await masterPrisma.globalModule.findMany();
  const planRank = PLAN_RANK[input.subscriptionPlan] ?? 2;
  const selectedSet = input.allowedModuleCodes ? new Set(input.allowedModuleCodes) : null;
  const allowedByCode = new Map<string, boolean>();

  for (const mod of globalModules) {
    const isAllowed = mod.isCore
      ? true
      : selectedSet
        ? selectedSet.has(mod.code)
        : (PLAN_RANK[mod.minPlan] ?? 1) <= planRank;
    allowedByCode.set(mod.code, isAllowed);

    await masterPrisma.tenantModuleEntitlement.upsert({
      where: { tenantId_moduleId: { tenantId: tenant.id, moduleId: mod.id } },
      update: { isAllowed },
      create: { tenantId: tenant.id, moduleId: mod.id, isAllowed },
    });
  }

  const templatePackages = await masterPrisma.templatePackage.findMany({
    where: { isActive: true, deletedAt: null },
  });
  const defaultPkg = templatePackages.find((p) => p.isDefault) ?? templatePackages[0] ?? null;
  for (const pkg of templatePackages) {
    const isAllowed = pkg.isDefault || (PLAN_RANK[pkg.minPlan] ?? 1) <= planRank;
    await masterPrisma.tenantTemplateEntitlement.upsert({
      where: { tenantId_packageId: { tenantId: tenant.id, packageId: pkg.id } },
      update: { isAllowed },
      create: { tenantId: tenant.id, packageId: pkg.id, isAllowed },
    });
  }

  // 4. Sincronizar esquema Prisma en la BD aislada del colegio
  const tenantDbUrl = `mysql://${encodeURIComponent(dbUser)}:${encodeURIComponent(dbPassword)}@${dbHost}:${dbPort}/${dbName}`;
  const backendDir = path.resolve(__dirname, '../apps/backend');

  console.log(`[provision-tenant] Aplicando esquema tenant en ${dbName}...`);
  execSync('pnpm exec prisma db push --schema=prisma/tenant/schema.prisma --skip-generate', {
    cwd: backendDir,
    stdio: 'inherit',
    env: { ...process.env, TENANT_DATABASE_URL: tenantDbUrl },
  });

  // 5. Sembrar configuración base y preset normativo en la BD del colegio
  const preset = input.normativePreset === 'GENERIC_LATAM' ? GENERIC_LATAM_PRESET : COLOMBIA_MEN_PRESET;
  const tenantPrisma = new TenantPrismaClient({
    datasources: { db: { url: tenantDbUrl } },
  });

  try {
    // 5.1 Configuración White-Label y normativa
    const existingConfig = await tenantPrisma.schoolConfig.findFirst();
    if (!existingConfig) {
      await tenantPrisma.schoolConfig.create({
        data: {
          officialName: input.name,
          shortName: input.name.slice(0, 80),
          normativePresetCode: input.normativePreset,
          normativeRulesJson: preset.normativeRulesJson,
          calendarType: input.calendarType,
          currencyCode: input.currencyCode,
          timezone: input.timezone,
          locale: input.locale,
          countryCode: input.countryCode,
        },
      });
    }

    // 5.2 Política de acceso (por defecto modo cerrado; configurable por SCHOOL_ADMIN)
    const existingAccess = await tenantPrisma.accessConfig.findFirst();
    if (!existingAccess) {
      await tenantPrisma.accessConfig.create({
        data: {
          allowPublicRegistration: false,
          allowedSelfRegisterRoles: ['ASPIRANT', 'GUARDIAN'],
          approvalMode: 'MANUAL_REVIEW',
          allowPasswordLogin: true,
          allowEmailOtpLogin: true,
        },
      });
    }

    // 5.3 Feature flags de módulos (cfg_modulos) sincronizados con permisos del plan
    for (const mod of globalModules) {
      const allowed = allowedByCode.get(mod.code) ?? true;
      await tenantPrisma.tenantModule.upsert({
        where: { moduleCode: mod.code },
        update: { isEnabled: allowed ? mod.defaultOn : false },
        create: {
          moduleCode: mod.code,
          name: mod.name,
          isEnabled: allowed ? mod.defaultOn : false,
        },
      });
    }

    // 5.4 Secciones modulares de página inicial pública (web_landing_modulos)
    for (let i = 0; i < LANDING_MODULE_KEYS.length; i += 1) {
      const moduleKey = LANDING_MODULE_KEYS[i];
      await tenantPrisma.landingModule.upsert({
        where: { moduleKey },
        update: {},
        create: {
          moduleKey,
          title: LANDING_TITLES[moduleKey] || moduleKey,
          isEnabled: moduleKey !== 'ADMISSIONS_REGISTER',
          sortOrder: i + 1,
          configJson: {},
        },
      });
    }

    // 5.5 Roles y permisos RBAC base (seg_roles, seg_permisos, seg_rol_permisos)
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

    // Permisos RBAC predeterminados para roles escolares (Matriz RBAC oficial)
    const defaultRolePermissions: Record<string, string[]> = {
      RECTOR: [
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
      ],
      TEACHER: [
        'academic:read',
        'students:read',
        'enrollments:read',
        'grades:read',
        'grades:write',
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
    };

    for (const [roleCode, perms] of Object.entries(defaultRolePermissions)) {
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

    // 5.6 Usuario SCHOOL_ADMIN inicial (acceso por email; contraseña configurable por OTP setup)
    const adminUser = await tenantPrisma.user.upsert({
      where: { email: input.adminEmail },
      update: { status: 'ACTIVE' },
      create: {
        email: input.adminEmail,
        firstName: input.adminFirstName,
        lastName: input.adminLastName,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });

    const existingAdminRole = await tenantPrisma.userRole.findFirst({
      where: { userId: adminUser.id, roleId: adminRoleId, campusId: null },
    });
    if (!existingAdminRole) {
      await tenantPrisma.userRole.create({
        data: { userId: adminUser.id, roleId: adminRoleId, campusId: null },
      });
    }

    // 5.7 Selección de paquete de plantillas PDF por defecto (cfg_plantillas)
    if (defaultPkg) {
      const existingTpl = await tenantPrisma.tenantTemplateSelection.findFirst();
      if (!existingTpl) {
        await tenantPrisma.tenantTemplateSelection.create({
          data: {
            masterPackageId: defaultPkg.id,
            masterPackageCode: defaultPkg.code,
            reportCardTemplateKey: `${defaultPkg.code}_report_card`,
            certificateTemplateKey: `${defaultPkg.code}_certificate`,
            rosterTemplateKey: `${defaultPkg.code}_roster`,
            isActive: true,
          },
        });
      }
    }

    // 5.8 Precarga del preset normativo (Sede Principal, Año Lectivo vigente, Escala 5D, Jornadas, Grados/CLEI, Áreas y Causas SIMPADE)
    const existingYear = await tenantPrisma.academicYear.findFirst({ where: { deletedAt: null } });
    if (!existingYear) {
      const currentYearNum = new Date().getFullYear();
      await tenantPrisma.academicYear.create({
        data: {
          yearCode: currentYearNum,
          name: `Año Lectivo ${currentYearNum}`,
          startsAt: new Date(`${currentYearNum}-01-15T00:00:00.000Z`),
          endsAt: new Date(`${currentYearNum}-11-30T23:59:59.000Z`),
          isCurrent: true,
          isClosed: false,
        },
      });
    }

    const existingMainCampus = await tenantPrisma.campus.findFirst({ where: { deletedAt: null } });
    if (!existingMainCampus) {
      await tenantPrisma.campus.create({
        data: {
          code: 'SEDE-01',
          name: 'Sede Principal',
          zoneType: 'URBANA',
          isMain: true,
          isActive: true,
        },
      });
    }

    const existingScale = await tenantPrisma.gradingScaleConfig.findFirst();
    if (!existingScale) {
      const scale = await tenantPrisma.gradingScaleConfig.create({
        data: {
          name: preset.gradingScale.name,
          minScore: preset.gradingScale.minScore,
          maxScore: preset.gradingScale.maxScore,
          passingScore: preset.gradingScale.passingScore,
          decimalPlaces: preset.gradingScale.decimalPlaces,
          roundingMode: preset.gradingScale.roundingMode,
          evaluationModel: preset.gradingScale.evaluationModel,
          periodsCount: preset.gradingScale.periodsCount,
          maxFailedAreasToPromote: preset.gradingScale.maxFailedAreasToPromote,
        },
      });

      for (const lvl of preset.gradingScale.levels) {
        await tenantPrisma.performanceLevel.create({
          data: { scaleConfigId: scale.id, ...lvl },
        });
      }
      for (const comp of preset.gradingScale.components) {
        await tenantPrisma.evaluationComponent.create({
          data: { scaleConfigId: scale.id, ...comp },
        });
      }
    }

    for (const shift of preset.shifts) {
      await tenantPrisma.shift.upsert({
        where: { code: shift.code },
        update: {},
        create: shift,
      });
    }

    for (const grade of preset.grades) {
      await tenantPrisma.gradeLevel.upsert({
        where: { code: grade.code },
        update: {},
        create: grade,
      });
    }

    for (const area of preset.areas) {
      await tenantPrisma.area.upsert({
        where: { code: area.code },
        update: {},
        create: area,
      });
    }

    for (const cause of preset.withdrawalCauses) {
      await tenantPrisma.withdrawalCauseCatalog.upsert({
        where: { simpadeCode: cause.simpadeCode },
        update: {},
        create: cause,
      });
    }

    // 6. Marcar colegio como ACTIVE y auditar en db_cincod
    await masterPrisma.tenant.update({
      where: { id: tenant.id },
      data: { status: 'ACTIVE' },
    });

    await masterPrisma.masterAuditLog.create({
      data: {
        action: 'TENANT_PROVISIONED',
        entityType: 'TENANT',
        entityId: tenant.id,
        afterJson: {
          slug: tenant.slug,
          subdomain: tenant.subdomain,
          dbName,
          normativePreset: input.normativePreset,
          adminEmail: input.adminEmail,
        },
      },
    });

    console.log(`[provision-tenant] Colegio "${input.name}" aprovisionado y ACTIVO en BD ${dbName}.`);
  } finally {
    await tenantPrisma.$disconnect();
    await masterPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[provision-tenant] Error:', err);
  process.exit(1);
});
