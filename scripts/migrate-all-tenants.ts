import 'dotenv/config';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { PrismaClient as TenantPrismaClient } from '../apps/backend/node_modules/@prisma/client-tenant';
import { decryptCompactSecret } from './lib/crypto-helper';
import { syncTenantAcademicYearStatuses } from './lib/sync-academic-year-statuses';
import { syncTenantDefaultDocumentTemplates } from './lib/default-document-templates';
import {
  preSyncCertificateTemplatesSchema,
  syncTenantDefaultCertificateTemplates,
} from './lib/default-certificate-templates';
import { syncTenantInitialSignatures } from './lib/sync-signatures';
import {
  backfillPublicRegistrationRadicados,
  preSyncPublicRegistrationIndexes,
} from './lib/sync-public-registration-schema';
import { syncTenantDefaultEnrollmentRequirements } from './lib/default-enrollment-requirements';
import { syncTenantDefaultEnrollmentStatuses } from './lib/default-enrollment-statuses';
import { syncTenantDefaultGroupCatalog } from './lib/default-group-catalog';
import { syncTenantDefaultRbac } from './lib/default-rbac';
import { syncTenantGradingPhase5A } from './lib/sync-grading-phase5a';
import { syncTenantGradingPhase5B } from './lib/sync-grading-phase5b';
import { preSyncGradingPhase5C, syncTenantGradingPhase5C } from './lib/sync-grading-phase5c';
import { syncTenantModulesFromCatalog } from './lib/sync-tenant-modules';

async function main(): Promise<void> {
  const masterPrisma = new MasterPrismaClient();
  const backendDir = path.resolve(__dirname, '../apps/backend');
  const migrationsDir = path.resolve(backendDir, 'prisma/tenant/migrations');
  const hasSqlMigrations =
    fs.existsSync(migrationsDir) &&
    fs.readdirSync(migrationsDir).some((entry) =>
      fs.statSync(path.join(migrationsDir, entry)).isDirectory(),
    );

  const acceptDataLoss = process.argv.includes('--accept-data-loss');
  const prismaCmd = hasSqlMigrations
    ? 'pnpm exec prisma migrate deploy --schema=prisma/tenant/schema.prisma'
    : `pnpm exec prisma db push --schema=prisma/tenant/schema.prisma --skip-generate${acceptDataLoss ? ' --accept-data-loss' : ''}`;

  const targetVersion =
    process.argv.find((a) => a.startsWith('--version='))?.split('=')[1] ||
    `schema-${new Date().toISOString().slice(0, 10)}`;

  try {
    const [tenants, globalModules] = await Promise.all([
      masterPrisma.tenant.findMany({
        where: { status: 'ACTIVE', deletedAt: null },
        orderBy: { slug: 'asc' },
      }),
      masterPrisma.globalModule.findMany({
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          minPlan: true,
          isCore: true,
          defaultOn: true,
        },
      }),
    ]);

    const run = await masterPrisma.migrationRun.create({
      data: {
        targetVersion,
        status: 'RUNNING',
        totalTenants: tenants.length,
      },
    });

    console.log(
      `[migrate-all-tenants] Ejecutando (${hasSqlMigrations ? 'migrate deploy' : 'db push'}) sobre ${tenants.length} colegio(s) activo(s)...`,
    );

    let successCount = 0;
    let failureCount = 0;

    for (const tenant of tenants) {
      const started = Date.now();
      try {
        const plainPass = decryptCompactSecret(tenant.dbPasswordEncrypted);
        const tenantUrl = `mysql://${encodeURIComponent(tenant.dbUser)}:${encodeURIComponent(plainPass)}@${tenant.dbHost}:${tenant.dbPort}/${tenant.dbName}`;

        const prePrisma = new TenantPrismaClient({
          datasources: { db: { url: tenantUrl } },
        });
        try {
          await preSyncPublicRegistrationIndexes(prePrisma);
          await preSyncGradingPhase5C(prePrisma);
          await preSyncCertificateTemplatesSchema(prePrisma);
        } finally {
          await prePrisma.$disconnect();
        }

        execSync(prismaCmd, {
          cwd: backendDir,
          stdio: 'pipe',
          env: { ...process.env, TENANT_DATABASE_URL: tenantUrl },
        });

        // Sincronizar permisos RBAC, catálogos y módulos globales nuevos (idempotente) en colegios existentes
        let syncedModulesInfo = '';
        const tenantPrisma = new TenantPrismaClient({
          datasources: { db: { url: tenantUrl } },
        });
        try {
          await syncTenantDefaultRbac(tenantPrisma);
          const modulesSync = await syncTenantModulesFromCatalog(
            masterPrisma,
            tenantPrisma,
            tenant,
            globalModules,
          );
          if (modulesSync.createdTenantModules > 0 || modulesSync.createdEntitlements > 0) {
            syncedModulesInfo = ` · +${modulesSync.createdTenantModules} módulo(s) cfg_modulos${
              modulesSync.createdModuleCodes.length > 0
                ? ` [${modulesSync.createdModuleCodes.join(', ')}]`
                : ''
            }`;
          }
          await syncTenantDefaultEnrollmentStatuses(tenantPrisma);
          await syncTenantDefaultEnrollmentRequirements(tenantPrisma);
          await syncTenantDefaultGroupCatalog(tenantPrisma);
          await syncTenantAcademicYearStatuses(tenantPrisma);
          await syncTenantInitialSignatures(tenantPrisma);
          await syncTenantDefaultDocumentTemplates(tenantPrisma);
          await syncTenantDefaultCertificateTemplates(tenantPrisma);
          await syncTenantGradingPhase5A(tenantPrisma);
          await syncTenantGradingPhase5B(tenantPrisma);
          await syncTenantGradingPhase5C(tenantPrisma);
          await backfillPublicRegistrationRadicados(tenantPrisma);
        } finally {
          await tenantPrisma.$disconnect();
        }

        const durationMs = Date.now() - started;
        successCount += 1;

        await masterPrisma.migrationRunTenantResult.create({
          data: {
            runId: run.id,
            tenantId: tenant.id,
            status: 'SUCCESS',
            durationMs,
          },
        });
        console.log(`  [OK] ${tenant.slug} (${tenant.dbName}) — ${durationMs} ms${syncedModulesInfo}`);
      } catch (err) {
        const durationMs = Date.now() - started;
        failureCount += 1;
        const execErr = err as { stdout?: Buffer | string; stderr?: Buffer | string; message?: string };
        const extraOut = [execErr.stdout?.toString?.() ?? '', execErr.stderr?.toString?.() ?? '']
          .map((s) => s.trim())
          .filter(Boolean)
          .join('\n');
        const message = [err instanceof Error ? err.message : String(err), extraOut]
          .filter(Boolean)
          .join('\n');

        await masterPrisma.migrationRunTenantResult.create({
          data: {
            runId: run.id,
            tenantId: tenant.id,
            status: 'FAILED',
            durationMs,
            errorMessage: message.slice(0, 4000),
          },
        });
        console.error(`  [FAIL] ${tenant.slug} (${tenant.dbName}): ${message}`);
      }
    }

    const finalStatus =
      failureCount === 0
        ? 'SUCCESS'
        : successCount > 0
          ? 'PARTIAL_FAILURE'
          : 'FAILED';

    await masterPrisma.migrationRun.update({
      where: { id: run.id },
      data: {
        status: finalStatus,
        successCount,
        failureCount,
        finishedAt: new Date(),
        summaryLog: `Completado: ${successCount}/${tenants.length} exitosos, ${failureCount} fallidos.`,
      },
    });

    console.log(
      `[migrate-all-tenants] Finalizado con estado ${finalStatus} (${successCount}/${tenants.length}).`,
    );

    if (failureCount > 0) {
      process.exitCode = 1;
    }
  } finally {
    await masterPrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[migrate-all-tenants] Error fatal:', err);
  process.exit(1);
});
