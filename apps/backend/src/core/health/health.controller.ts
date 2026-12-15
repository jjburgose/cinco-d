import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ResolvedTenantContext } from '@cincod/shared-types';
import { MasterPrismaService } from '../prisma/master-prisma.service';
import { TenantPrismaManager } from '../prisma/tenant-prisma.manager';
import { TenantContextStorage } from '../tenancy/tenant-context.storage';
import { CurrentTenant, TenantRequiredGuard } from '../tenancy/tenant.decorators';

@ApiTags('Health & Multi-Tenancy')
@Controller()
export class HealthController {
  constructor(
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantPrismaManager: TenantPrismaManager,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Verifica estado del backend NestJS y conexión a BD maestra db_cincod' })
  async getPlatformHealth() {
    await this.masterPrisma.$queryRaw`SELECT 1`;
    const activeTenantsCount = await this.masterPrisma.tenant.count({
      where: { status: 'ACTIVE', deletedAt: null },
    });

    return {
      service: 'cincod-backend',
      status: 'ok',
      masterDatabase: 'db_cincod',
      activeTenantsCount,
      tenantPoolSize: this.tenantPrismaManager.getActivePoolSize(),
    };
  }

  @Get('tenant/health')
  @UseGuards(TenantRequiredGuard)
  @ApiHeader({
    name: 'x-tenant-slug',
    required: false,
    description: 'Solo en desarrollo local cuando se llama directo a localhost:4100 (en producción Apache preserva Host)',
  })
  @ApiOperation({ summary: 'Verifica enrutamiento multi-tenant y conexión a BD aislada db_cincod_{slug}' })
  async getTenantHealth(@CurrentTenant() tenant: ResolvedTenantContext) {
    const tenantPrisma = this.tenantContextStorage.getPrismaOrThrow();
    await tenantPrisma.$queryRaw`SELECT 1`;

    const schoolConfig = await tenantPrisma.schoolConfig.findFirst({
      select: {
        officialName: true,
        shortName: true,
        normativePresetCode: true,
        brandPrimaryHex: true,
        brandSecondaryHex: true,
        brandAccentHex: true,
      },
    });

    return {
      status: 'ok',
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        subdomain: tenant.subdomain,
        database: tenant.dbName,
        normativePreset: tenant.normativePreset,
      },
      schoolConfig,
    };
  }
}
