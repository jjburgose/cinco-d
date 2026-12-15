import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { z } from 'zod';
import { ErrorCode } from '@cincod/shared-types';
import {
  accessConfigUpdateSchema,
  normalizedEmailSchema,
  schoolConfigUpdateSchema,
  strongPasswordSchema,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import { StorageService } from '../../core/storage/storage.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { NotificationsService } from '../notifications/notifications.service';

const createUserSchema = z.object({
  email: normalizedEmailSchema,
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional(),
  password: strongPasswordSchema.optional(),
  roleCodes: z.array(z.string().min(2).max(64)).min(1),
});

const updateUserSchema = z.object({
  firstName: z.string().trim().min(2).max(100).optional(),
  lastName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  status: z.enum(['ACTIVE', 'PENDING_APPROVAL', 'SUSPENDED', 'INACTIVE']).optional(),
  roleCodes: z.array(z.string().min(2).max(64)).min(1).optional(),
});

const toggleModuleSchema = z.object({
  isEnabled: z.boolean(),
});

const rejectSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional(),
});

@ApiTags('Administración del Colegio (SCHOOL_ADMIN)')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class SchoolAdminController {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly masterPrisma: MasterPrismaService,
    private readonly passwordService: PasswordService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Get('school-config')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Obtiene configuración White-Label, CSS --brand-* y normativa del colegio' })
  async getSchoolConfig() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.schoolConfig.findFirst();
  }

  @Patch('school-config')
  @RequirePermissions('school_config:update')
  @ApiOperation({ summary: 'Actualiza identidad visual White-Label, colores CSS y reglas normativas' })
  async updateSchoolConfig(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const extraFileIds = z
      .object({
        logoFileId: z.string().uuid().nullable().optional(),
        bannerFileId: z.string().uuid().nullable().optional(),
        rectorSignatureId: z.string().uuid().nullable().optional(),
        secretarySignatureId: z.string().uuid().nullable().optional(),
        socialLinksJson: z.record(z.unknown()).nullable().optional(),
      })
      .merge(schoolConfigUpdateSchema);

    const dto = parseWithZod(extraFileIds, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.schoolConfig.findFirst();
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Configuración del colegio no inicializada.', HttpStatus.NOT_FOUND);
    }

    const { normativeRulesJson, socialLinksJson, ...scalarFields } = dto;
    const updated = await prisma.schoolConfig.update({
      where: { id: current.id },
      data: {
        ...scalarFields,
        ...(normativeRulesJson !== undefined
          ? { normativeRulesJson: normativeRulesJson as TenantPrisma.InputJsonValue }
          : {}),
        ...(socialLinksJson !== undefined
          ? {
              socialLinksJson:
                socialLinksJson === null
                  ? undefined
                  : (socialLinksJson as TenantPrisma.InputJsonValue),
            }
          : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'SCHOOL_CONFIG_UPDATED',
      entityType: 'SCHOOL_CONFIG',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: current,
      after: updated,
    });

    return updated;
  }

  @Get('access-config')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Obtiene política de acceso y registro público (cfg_acceso)' })
  async getAccessConfig() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.accessConfig.findFirst();
  }

  @Patch('access-config')
  @RequirePermissions('access_policy:update')
  @ApiOperation({ summary: 'Configura registro público (abierto/cerrado, roles permitidos, modo aprobación)' })
  async updateAccessConfig(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(accessConfigUpdateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const current = await prisma.accessConfig.findFirst();
    if (!current) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Política de acceso no inicializada.', HttpStatus.NOT_FOUND);
    }

    const updated = await prisma.accessConfig.update({
      where: { id: current.id },
      data: {
        allowPublicRegistration: dto.allowPublicRegistration,
        allowedSelfRegisterRoles: dto.allowedSelfRegisterRoles,
        approvalMode: dto.approvalMode,
        allowPasswordLogin: dto.allowPasswordLogin,
        allowEmailOtpLogin: dto.allowEmailOtpLogin,
        otpExpiryMinutes: dto.otpExpiryMinutes,
        otpMaxAttempts: dto.otpMaxAttempts,
        requireHabeasDataConsent: dto.requireHabeasDataConsent,
        habeasDataPolicyText: dto.habeasDataPolicyText ?? current.habeasDataPolicyText,
      },
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'ACCESS_CONFIG_UPDATED',
      entityType: 'ACCESS_CONFIG',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      before: current,
      after: updated,
    });

    return updated;
  }

  @Get('modules')
  @RequirePermissions('school_config:read')
  @ApiOperation({ summary: 'Lista feature flags del colegio (cfg_modulos) junto con habilitación del plan' })
  async listModules() {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const [tenantModules, entitlements] = await Promise.all([
      prisma.tenantModule.findMany({ orderBy: { moduleCode: 'asc' } }),
      this.masterPrisma.tenantModuleEntitlement.findMany({
        where: { tenantId: tenant.id },
        include: { module: { select: { code: true, category: true, isCore: true, sortOrder: true } } },
      }),
    ]);

    const entMap = new Map(entitlements.map((e) => [e.module.code, e]));
    return tenantModules
      .map((tm) => {
        const ent = entMap.get(tm.moduleCode);
        return {
          ...tm,
          allowedByPlan: ent ? ent.isAllowed : true,
          isCore: ent?.module.isCore ?? false,
          category: ent?.module.category ?? 'GENERAL',
          sortOrder: ent?.module.sortOrder ?? 99,
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  @Patch('modules/:moduleCode')
  @RequirePermissions('modules:toggle')
  @ApiOperation({ summary: 'Activa o desactiva un módulo del colegio respetando el plan de plataforma' })
  async toggleModule(
    @Param('moduleCode') moduleCode: string,
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(toggleModuleSchema, body);
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    if (dto.isEnabled) {
      const globalMod = await this.masterPrisma.globalModule.findUnique({ where: { code: moduleCode } });
      if (globalMod) {
        const ent = await this.masterPrisma.tenantModuleEntitlement.findUnique({
          where: { tenantId_moduleId: { tenantId: tenant.id, moduleId: globalMod.id } },
        });
        if (ent && !ent.isAllowed) {
          throw new DomainException(
            ErrorCode.FORBIDDEN,
            `El módulo "${moduleCode}" no está habilitado en el plan de suscripción del colegio.`,
            HttpStatus.FORBIDDEN,
          );
        }
      }
    }

    const updated = await prisma.tenantModule.update({
      where: { moduleCode },
      data: { isEnabled: dto.isEnabled },
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'TENANT_MODULE_TOGGLED',
      entityType: 'TENANT_MODULE',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { moduleCode, isEnabled: dto.isEnabled },
    });

    return updated;
  }

  @Post('files/upload')
  @RequirePermissions('school_config:update')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Sube un archivo institucional aislado con validación MIME y magic bytes' })
  async uploadFile(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('category') categoryQuery: string | undefined,
    @Query('visibility') visibilityQuery: string | undefined,
    @CurrentUser() user: TenantAccessJwtPayload,
  ) {
    if (!file) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Debe adjuntar un archivo en el campo "file".', HttpStatus.BAD_REQUEST);
    }

    const allowedCategories = ['branding', 'landing', 'documents', 'avatars'] as const;
    const category = allowedCategories.includes(categoryQuery as (typeof allowedCategories)[number])
      ? (categoryQuery as (typeof allowedCategories)[number])
      : 'branding';

    const allowedVisibilities = ['PUBLIC', 'SCHOOL_INTERNAL', 'RESTRICTED_SENSITIVE'] as const;
    const visibility = allowedVisibilities.includes(
      visibilityQuery as (typeof allowedVisibilities)[number],
    )
      ? (visibilityQuery as (typeof allowedVisibilities)[number])
      : 'PUBLIC';

    const saved = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname,
      declaredMime: file.mimetype,
      category,
      visibility,
      uploadedById: user.sub,
    });

    return {
      ...saved,
      publicUrl: saved.visibility === 'PUBLIC' ? `/api/public/assets/${saved.id}` : null,
    };
  }

  @Get('roles')
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'Lista roles y permisos RBAC del colegio' })
  async listRoles() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.role.findMany({
      include: {
        rolePermissions: { include: { permission: { select: { code: true, moduleCode: true } } } },
      },
      orderBy: { code: 'asc' },
    });
  }

  @Get('users')
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'Lista usuarios del colegio con sus roles asignados' })
  async listUsers() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        userRoles: { include: { role: { select: { code: true, name: true } } } },
      },
    });

    return users.map((u) => ({
      id: u.id,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      phone: u.phone,
      status: u.status,
      hasPassword: Boolean(u.passwordHash),
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      roles: u.userRoles.map((ur) => ur.role),
    }));
  }

  @Post('users')
  @RequirePermissions('users:create')
  @ApiOperation({ summary: 'Crea un usuario interno del colegio por correo electrónico y asigna roles' })
  async createUser(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(createUserSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const exists = await prisma.user.findUnique({ where: { email: dto.email } });
    if (exists) {
      throw new DomainException(ErrorCode.CONFLICT, 'Ya existe un usuario con ese correo electrónico.', HttpStatus.CONFLICT);
    }

    const roles = await prisma.role.findMany({ where: { code: { in: dto.roleCodes } } });
    if (roles.length === 0) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, 'Los roles especificados no existen.', HttpStatus.BAD_REQUEST);
    }

    const passwordHash = dto.password ? this.passwordService.hashPassword(dto.password) : null;
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: dto.email,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone ?? null,
          passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      });
      for (const role of roles) {
        await tx.userRole.create({ data: { userId: user.id, roleId: role.id, campusId: null } });
      }
      return user;
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ADMIN_USER_CREATED',
      entityType: 'USER',
      entityId: created.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { email: created.email, roles: dto.roleCodes },
    });

    return {
      id: created.id,
      email: created.email,
      firstName: created.firstName,
      lastName: created.lastName,
      status: created.status,
      roles: roles.map((r) => ({ code: r.code, name: r.name })),
    };
  }

  @Patch('users/:id')
  @RequirePermissions('users:update')
  @ApiOperation({ summary: 'Actualiza estado, datos o roles de un usuario del colegio' })
  async updateUser(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(updateUserSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || user.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          ...(dto.firstName !== undefined ? { firstName: dto.firstName } : {}),
          ...(dto.lastName !== undefined ? { lastName: dto.lastName } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });

      if (dto.roleCodes) {
        const roles = await tx.role.findMany({ where: { code: { in: dto.roleCodes } } });
        await tx.userRole.deleteMany({ where: { userId: id } });
        for (const role of roles) {
          await tx.userRole.create({ data: { userId: id, roleId: role.id, campusId: null } });
        }
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ADMIN_USER_UPDATED',
      entityType: 'USER',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: dto,
    });

    return { id, updated: true };
  }

  @Get('registrations')
  @RequirePermissions('users:approve_registration')
  @ApiOperation({ summary: 'Lista solicitudes de registro público (seg_solicitudes_registro)' })
  async listRegistrations() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.publicRegistrationRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Post('registrations/:id/approve')
  @RequirePermissions('users:approve_registration')
  @ApiOperation({ summary: 'Aprueba manualmente una solicitud de registro público y activa la cuenta' })
  async approveRegistration(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const request = await prisma.publicRegistrationRequest.findUnique({ where: { id } });
    if (!request || request.status !== 'PENDING' || !request.createdUserId) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Solicitud pendiente no encontrada.', HttpStatus.NOT_FOUND);
    }

    const role = await prisma.role.findUnique({ where: { code: request.requestedRoleCode } });
    if (!role) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Rol solicitado no existe.', HttpStatus.NOT_FOUND);
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: request.createdUserId! },
        data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
      });
      await tx.userRole.create({
        data: { userId: request.createdUserId!, roleId: role.id, campusId: null },
      });
      await tx.publicRegistrationRequest.update({
        where: { id },
        data: { status: 'APPROVED', reviewedById: actor.sub, reviewedAt: new Date() },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PUBLIC_REGISTRATION_APPROVED',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });

    await this.notificationsService.notifyUser(request.createdUserId, {
      category: 'PUBLIC_REGISTRATION',
      severity: 'SUCCESS',
      title: 'Tu cuenta fue aprobada',
      message: 'El colegio activó tu acceso a la plataforma CINCO D (5D).',
      targetUrl: '/familia',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: id,
    });

    return { id, status: 'APPROVED' };
  }

  @Post('registrations/:id/reject')
  @RequirePermissions('users:approve_registration')
  @ApiOperation({ summary: 'Rechaza una solicitud de registro público' })
  async rejectRegistration(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(rejectSchema, body ?? {});
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const request = await prisma.publicRegistrationRequest.findUnique({ where: { id } });
    if (!request || request.status !== 'PENDING') {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Solicitud pendiente no encontrada.', HttpStatus.NOT_FOUND);
    }

    await prisma.$transaction(async (tx) => {
      if (request.createdUserId) {
        await tx.user.update({
          where: { id: request.createdUserId },
          data: { status: 'INACTIVE' },
        });
      }
      await tx.publicRegistrationRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectionReason: dto.reason ?? null,
          reviewedById: actor.sub,
          reviewedAt: new Date(),
        },
      });
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PUBLIC_REGISTRATION_REJECTED',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { reason: dto.reason },
    });

    return { id, status: 'REJECTED' };
  }

  @Get('audit')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'Consulta eventos recientes de auditoría inmutable (aud_eventos)' })
  async listAudit() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
