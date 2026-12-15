import 'dotenv/config';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient as MasterPrismaClient } from '../apps/backend/node_modules/@prisma/client-master';
import { decryptCompactSecret } from './lib/crypto-helper';

async function main(): Promise<void> {
  const masterPrisma = new MasterPrismaClient();
  const backendDir = path.resolve(__dirname, '../apps/backend');
  const migrationsDir = path.resolve(backendDir, 'prisma/tenant/migrations');
  const hasSqlMigrations =
    fs.existsSync(migrationsDir) &&
    fs.readdirSync(migrationsDir).some((entry) =>
      fs.statSync(path.join(migrationsDir, entry)).isDirectory(),
    );

  const prismaCmd = hasSqlMigrations
    ? 'pnpm exec prisma migrate deploy --schema=prisma/tenant/schema.prisma'
    : 'pnpm exec prisma db push --schema=prisma/tenant/schema.prisma --skip-generate';

  const targetVersion =
    process.argv.find((a) => a.startsWith('--version='))?.split('=')[1] ||
    `schema-${new Date().toISOString().slice(0, 10)}`;

  try {
    const tenants = await masterPrisma.tenant.findMany({
      where: { status: 'ACTIVE', deletedAt: null },
      orderBy: { slug: 'asc' },
    });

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

        execSync(prismaCmd, {
          cwd: backendDir,
          stdio: 'pipe',
          env: { ...process.env, TENANT_DATABASE_URL: tenantUrl },
        });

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
        console.log(`  [OK] ${tenant.slug} (${tenant.dbName}) — ${durationMs} ms`);
      } catch (err) {
        const durationMs = Date.now() - started;
        failureCount += 1;
        const message = err instanceof Error ? err.message : String(err);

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
