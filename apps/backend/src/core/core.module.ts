import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit/audit.service';
import { EnvelopeCryptoService } from './crypto/envelope-crypto.service';
import { PasswordService } from './crypto/password.service';
import { HealthController } from './health/health.controller';
import { MailService } from './mail/mail.service';
import { MasterPrismaService } from './prisma/master-prisma.service';
import { TenantPrismaManager } from './prisma/tenant-prisma.manager';
import { StorageService } from './storage/storage.service';
import { TenantCacheService } from './tenancy/tenant-cache.service';
import { TenantContextStorage } from './tenancy/tenant-context.storage';
import { TenantRequiredGuard } from './tenancy/tenant.decorators';
import {
  ModuleEnabledGuard,
  PermissionsGuard,
  SuperAdminJwtAuthGuard,
  TenantJwtAuthGuard,
} from '../modules/rbac/guards';

@Global()
@Module({
  controllers: [HealthController],
  providers: [
    EnvelopeCryptoService,
    PasswordService,
    MailService,
    AuditService,
    StorageService,
    MasterPrismaService,
    TenantPrismaManager,
    TenantCacheService,
    TenantContextStorage,
    TenantRequiredGuard,
    TenantJwtAuthGuard,
    SuperAdminJwtAuthGuard,
    PermissionsGuard,
    ModuleEnabledGuard,
  ],
  exports: [
    EnvelopeCryptoService,
    PasswordService,
    MailService,
    AuditService,
    StorageService,
    MasterPrismaService,
    TenantPrismaManager,
    TenantCacheService,
    TenantContextStorage,
    TenantRequiredGuard,
    TenantJwtAuthGuard,
    SuperAdminJwtAuthGuard,
    PermissionsGuard,
    ModuleEnabledGuard,
  ],
})
export class CoreModule {}
