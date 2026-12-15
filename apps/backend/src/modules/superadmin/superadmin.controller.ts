import { Body, Controller, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { provisionTenantSchema } from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import type { AuthenticatedTenantRequest, SuperAdminAccessJwtPayload } from '../rbac/auth.types';
import { CurrentSuperAdmin, SuperAdminJwtAuthGuard } from '../rbac/guards';
import { SuperAdminService } from './superadmin.service';

const statusUpdateSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
});

const entitlementsUpdateSchema = z.object({
  entitlements: z.array(
    z.object({
      moduleCode: z.string().min(2).max(64),
      isAllowed: z.boolean(),
    }),
  ),
});

@ApiTags('SuperAdmin SaaS (db_cincod)')
@ApiBearerAuth()
@Controller('superadmin')
@UseGuards(SuperAdminJwtAuthGuard)
export class SuperAdminController {
  constructor(private readonly service: SuperAdminService) {}

  private actor(admin: SuperAdminAccessJwtPayload, req: AuthenticatedTenantRequest) {
    return {
      id: admin.sub,
      email: admin.email,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    };
  }

  @Get('tenants')
  @ApiOperation({ summary: 'Lista todos los colegios aprovisionados en db_cincod' })
  listTenants() {
    return this.service.listTenants();
  }

  @Post('tenants')
  @ApiOperation({ summary: 'Crea y aprovisiona una nueva BD independiente db_cincod_{slug} con preset normativo' })
  createTenant(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(provisionTenantSchema, body);
    return this.service.provisionTenant(dto, this.actor(admin, req));
  }

  @Patch('tenants/:id/status')
  @ApiOperation({ summary: 'Activa, suspende o archiva un colegio e invalida su caché/pool' })
  updateStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(statusUpdateSchema, body);
    return this.service.updateTenantStatus(id, dto.status, this.actor(admin, req));
  }

  @Get('modules')
  @ApiOperation({ summary: 'Lista catálogo global de módulos (mod_catalogo_global)' })
  listModules() {
    return this.service.listGlobalModules();
  }

  @Put('tenants/:id/entitlements')
  @ApiOperation({ summary: 'Actualiza los módulos permitidos por plan para un colegio' })
  updateEntitlements(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(entitlementsUpdateSchema, body);
    return this.service.updateTenantEntitlements(id, dto.entitlements, this.actor(admin, req));
  }

  @Get('templates')
  @ApiOperation({ summary: 'Lista el catálogo global de paquetes de plantillas PDF' })
  listTemplates() {
    return this.service.listTemplatePackages();
  }

  @Get('migrations')
  @ApiOperation({ summary: 'Historial de ejecuciones de migraciones en bucle sobre tenants' })
  listMigrations() {
    return this.service.listMigrations();
  }
}
