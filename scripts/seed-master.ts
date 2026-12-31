import 'dotenv/config';
import { execSync } from 'child_process';
import mysql from 'mysql2/promise';
import * as path from 'path';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import {
  DEFAULT_GLOBAL_REPORTS,
  LEGACY_CERTIFICATE_DOCUMENT_KINDS,
} from '../packages/shared-types/src/index';
import { hashPasswordForRuntime } from './lib/password-helper';
import { PACKAGE_TEMPLATE_CSS_BY_CODE } from '../apps/backend/src/modules/documents-pdf/document-templates.themes';

const GLOBAL_MODULES_SEED = [
  { code: 'landing_page', name: 'Página Inicial Pública Modular', category: 'WEB', isCore: true, defaultOn: true, minPlan: 'STARTER' as const, sortOrder: 1 },
  { code: 'public_registration', name: 'Registro Público Configurable', category: 'ACCESS', isCore: false, defaultOn: false, minPlan: 'STARTER' as const, sortOrder: 2 },
  { code: 'grades_5d', name: 'Motor de Calificaciones 5D', category: 'ACADEMIC', isCore: true, defaultOn: true, minPlan: 'STARTER' as const, sortOrder: 3 },
  { code: 'attendance', name: 'Control de Asistencia', category: 'ACADEMIC', isCore: true, defaultOn: true, minPlan: 'STARTER' as const, sortOrder: 4 },
  { code: 'observer', name: 'Observador de Convivencia (Ley 1620)', category: 'WELFARE', isCore: false, defaultOn: true, minPlan: 'STANDARD' as const, sortOrder: 5 },
  { code: 'piar_inclusion', name: 'Orientación y PIAR (Decreto 1421)', category: 'WELFARE', isCore: false, defaultOn: true, minPlan: 'STANDARD' as const, sortOrder: 6 },
  { code: 'simat_sync', name: 'Interoperabilidad SIMAT', category: 'COMPLIANCE', isCore: false, defaultOn: true, minPlan: 'STANDARD' as const, sortOrder: 7 },
  { code: 'simpade_sync', name: 'Alertas y Reportes SIMPADE', category: 'COMPLIANCE', isCore: false, defaultOn: true, minPlan: 'STANDARD' as const, sortOrder: 8 },
  { code: 'family_portal', name: 'Portal Familias y Estudiantes', category: 'PORTAL', isCore: false, defaultOn: true, minPlan: 'STARTER' as const, sortOrder: 9 },
  { code: 'finance', name: 'Finanzas y Pensiones', category: 'ADMIN', isCore: false, defaultOn: false, minPlan: 'PREMIUM' as const, sortOrder: 10 },
  { code: 'schedules', name: 'Generador de Horarios', category: 'ACADEMIC', isCore: false, defaultOn: false, minPlan: 'PREMIUM' as const, sortOrder: 11 },
  { code: 'admissions', name: 'Inscripciones y Admisiones', category: 'ADMIN', isCore: false, defaultOn: true, minPlan: 'STARTER' as const, sortOrder: 12 },
];

const TEMPLATE_PACKAGES_SEED = [
  {
    code: 'classic_institutional',
    name: 'Clásico Institucional',
    description: 'Diseño formal con escudo centrado, tabla tradicional de desempeños 5D y firmas institucionales.',
    minPlan: 'STARTER' as const,
    isDefault: true,
  },
  {
    code: 'modern_minimal',
    name: 'Moderno Minimalista',
    description: 'Estética limpia con badges de color por desempeño 5D y tipografía contemporánea.',
    minPlan: 'STANDARD' as const,
    isDefault: false,
  },
  {
    code: 'executive',
    name: 'Ejecutivo',
    description: 'Presentación de alto contraste orientada a informes directivos y certificados con QR destacado.',
    minPlan: 'PREMIUM' as const,
    isDefault: false,
  },
];

async function ensureMasterDatabaseExists(): Promise<void> {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
  });

  try {
    await connection.query(
      'CREATE DATABASE IF NOT EXISTS `db_cincod` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;',
    );
    console.log('[seed-master] Base de datos maestra `db_cincod` verificada.');
  } finally {
    await connection.end();
  }
}

async function main(): Promise<void> {
  await ensureMasterDatabaseExists();

  const backendDir = path.resolve(__dirname, '../apps/backend');
  console.log('[seed-master] Sincronizando esquema Prisma en db_cincod...');
  execSync('pnpm exec prisma db push --schema=prisma/master/schema.prisma --skip-generate', {
    cwd: backendDir,
    stdio: 'inherit',
    env: process.env,
  });

  const prisma = new MasterPrismaClient();
  try {
    const rootEmail = (process.env.SUPERADMIN_EMAIL || 'jjburgose@gmail.com').toLowerCase();
    const initialPassword = (process.env.SUPERADMIN_INITIAL_PASSWORD || '').trim();
    const existingRoot = await prisma.superAdmin.findUnique({ where: { email: rootEmail } });
    const hashedInitial = initialPassword.length >= 8 ? hashPasswordForRuntime(initialPassword) : null;

    await prisma.superAdmin.upsert({
      where: { email: rootEmail },
      update: {
        isActive: true,
        ...(hashedInitial && !existingRoot?.passwordHash ? { passwordHash: hashedInitial } : {}),
      },
      create: {
        email: rootEmail,
        fullName: 'SuperAdministrador CINCO D',
        role: 'ROOT_SUPER_ADMIN',
        isActive: true,
        ...(hashedInitial ? { passwordHash: hashedInitial } : {}),
      },
    });
    console.log(`[seed-master] SuperAdmin raíz asegurado: ${rootEmail}`);

    for (const mod of GLOBAL_MODULES_SEED) {
      await prisma.globalModule.upsert({
        where: { code: mod.code },
        update: {
          name: mod.name,
          category: mod.category,
          isCore: mod.isCore,
          defaultOn: mod.defaultOn,
          minPlan: mod.minPlan,
          sortOrder: mod.sortOrder,
        },
        create: mod,
      });
    }
    console.log(`[seed-master] ${GLOBAL_MODULES_SEED.length} módulos globales asegurados en mod_catalogo_global.`);

    // Desactivar los 3 informes legados de certificados reemplazados por los 5 configurables
    await prisma.globalReport.updateMany({
      where: { code: { in: [...LEGACY_CERTIFICATE_DOCUMENT_KINDS] } },
      data: { isActive: false },
    });

    for (const rep of DEFAULT_GLOBAL_REPORTS) {
      await prisma.globalReport.upsert({
        where: { code: rep.code },
        update: {
          name: rep.name,
          category: rep.category,
          moduleCode: rep.moduleCode,
          systemDescription: rep.systemDescription,
          documentKind: rep.documentKind,
          targetTab: rep.targetTab,
          isImplemented: rep.isImplemented,
          isActive: true,
          sortOrder: rep.sortOrder,
        },
        create: {
          code: rep.code,
          name: rep.name,
          category: rep.category,
          moduleCode: rep.moduleCode,
          systemDescription: rep.systemDescription,
          documentKind: rep.documentKind,
          targetTab: rep.targetTab,
          isImplemented: rep.isImplemented,
          isActive: true,
          defaultVisible: rep.defaultVisible,
          sortOrder: rep.sortOrder,
        },
      });
    }
    console.log(
      `[seed-master] ${DEFAULT_GLOBAL_REPORTS.length} informes globales asegurados en mod_catalogo_informes.`,
    );

    for (const pkg of TEMPLATE_PACKAGES_SEED) {
      const savedPkg = await prisma.templatePackage.upsert({
        where: { code: pkg.code },
        update: {
          name: pkg.name,
          description: pkg.description,
          minPlan: pkg.minPlan,
          isDefault: pkg.isDefault,
          isActive: true,
        },
        create: pkg,
      });

      const baseItems = [
        {
          category: 'REPORT_CARD' as const,
          templateKey: `${pkg.code}_report_card`,
          name: `Boletín 5D — ${pkg.name}`,
          description: `Estilo visual ${pkg.name} aplicado a boletines 5D e informes finales.`,
          documentKind: 'BOLETIN_PERIODO',
          layoutCode: 'boletin_clasico_areas',
          orientation: 'PORTRAIT',
          sortOrder: 1,
        },
        {
          category: 'CERTIFICATE' as const,
          templateKey: `${pkg.code}_certificate`,
          name: `Certificado QR — ${pkg.name}`,
          description: `Estilo visual ${pkg.name} aplicado a certificados y constancias verificables por QR.`,
          documentKind: 'CERTIFICADO_ESTUDIO',
          layoutCode: 'certificado_formal_sello',
          orientation: 'PORTRAIT',
          sortOrder: 2,
        },
        {
          category: 'ROSTER_SHEET' as const,
          templateKey: `${pkg.code}_roster`,
          name: `Planilla — ${pkg.name}`,
          description: `Estilo visual ${pkg.name} aplicado a planillas de calificaciones, asistencia y listas.`,
          documentKind: 'PLANILLA_NOTAS',
          layoutCode: 'planilla_horizontal_5d',
          orientation: 'LANDSCAPE',
          sortOrder: 3,
        },
      ];

      const pkgCss =
        PACKAGE_TEMPLATE_CSS_BY_CODE[pkg.code] ??
        PACKAGE_TEMPLATE_CSS_BY_CODE.classic_institutional;

      for (const item of baseItems) {
        const htmlDescriptor = `<!-- Plantilla oficial Fase 6 (${item.templateKey}) — Motor HTML/CSS -> PDF + QR -->`;
        await prisma.templatePackageItem.upsert({
          where: {
            packageId_category_templateKey: {
              packageId: savedPkg.id,
              category: item.category,
              templateKey: item.templateKey,
            },
          },
          update: {
            name: item.name,
            description: item.description,
            slotType: 'BODY',
            documentKind: item.documentKind,
            layoutCode: item.layoutCode,
            renderEngine: 'BUILTIN_TS',
            orientation: item.orientation,
            htmlTemplate: htmlDescriptor,
            cssTemplate: pkgCss,
            isActive: true,
            sortOrder: item.sortOrder,
          },
          create: {
            packageId: savedPkg.id,
            category: item.category,
            templateKey: item.templateKey,
            name: item.name,
            description: item.description,
            slotType: 'BODY',
            documentKind: item.documentKind,
            layoutCode: item.layoutCode,
            renderEngine: 'BUILTIN_TS',
            orientation: item.orientation,
            htmlTemplate: htmlDescriptor,
            cssTemplate: pkgCss,
            isActive: true,
            sortOrder: item.sortOrder,
          },
        });
      }
    }
    console.log(`[seed-master] ${TEMPLATE_PACKAGES_SEED.length} paquetes de plantillas PDF asegurados en tpl_paquetes.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed-master] Error:', err);
  process.exit(1);
});
