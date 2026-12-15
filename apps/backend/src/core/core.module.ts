import { Global, Module } from '@nestjs/common';
import { EnvelopeCryptoService } from './crypto/envelope-crypto.service';
import { HealthController } from './health/health.controller';
import { MasterPrismaService } from './prisma/master-prisma.service';
import { TenantPrismaManager } from './prisma/tenant-prisma.manager';
import { TenantContextStorage } from './tenancy/tenant-context.storage';
import { TenantRequiredGuard } from './tenancy/tenant.decorators';

@Global()
@Module({
  controllers: [HealthController],
  providers: [
    EnvelopeCryptoService,
    MasterPrismaService,
    TenantPrismaManager,
    TenantContextStorage,
    TenantRequiredGuard,
  ],
  exports: [
    EnvelopeCryptoService,
    MasterPrismaService,
    TenantPrismaManager,
    TenantContextStorage,
    TenantRequiredGuard,
  ],
})
export class CoreModule {}
