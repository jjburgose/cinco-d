import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  createSuperAdminSchema,
  globalModuleUpdateSchema,
  globalReportCreateSchema,
  globalReportUpdateSchema,
  googleSmtpOauthStartSchema,
  provisionTenantSchema,
  smtpConfigUpsertSchema,
  smtpTestConnectionSchema,
  superAdminTemplateDesignCreateSchema,
  superAdminTemplateDesignUpdateSchema,
  superAdminTenantEnrollmentConfigUpdateSchema,
  superAdminTenantTemplatePolicyUpdateSchema,
  tenantEntitlementsUpdateSchema,
  tenantGradingConfigUpdateSchema,
  tenantSubscriptionUpdateSchema,
  tenantTemplatesUpdateSchema,
  updateSuperAdminSchema,
} from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import type { AuthenticatedTenantRequest, SuperAdminAccessJwtPayload } from '../rbac/auth.types';
import { CurrentSuperAdmin, SuperAdminJwtAuthGuard } from '../rbac/guards';
import { SuperAdminService } from './superadmin.service';

const statusUpdateSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
});

const tenantModuleLiveToggleSchema = z.object({
  isEnabled: z.boolean(),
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
      role: admin.role,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    };
  }

  @Get('overview')
  @ApiOperation({ summary: 'Resumen ejecutivo SaaS: métricas de colegios, planes, vencimientos y pool LRU' })
  getOverview() {
    return this.service.getOverview();
  }

  @Get('tenants')
  @ApiOperation({ summary: 'Lista todos los colegios aprovisionados en db_cincod con sus módulos y plantillas' })
  listTenants() {
    return this.service.listTenants();
  }

  @Post('tenants')
  @ApiOperation({ summary: 'Crea y aprovisiona una nueva BD independiente db_cincod_{slug} con plan y módulos' })
  createTenant(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(provisionTenantSchema, body);
    return this.service.provisionTenant(dto, this.actor(admin, req));
  }

  @Patch('tenants/:id/subscription')
  @ApiOperation({ summary: 'Actualiza plan comercial, vigencias, límites, dominio y contacto de un colegio' })
  updateSubscription(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(tenantSubscriptionUpdateSchema, body);
    return this.service.updateTenantSubscription(id, dto, this.actor(admin, req));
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

  @Get('tenants/:id/modules-state')
  @ApiOperation({
    summary:
      'Consulta en vivo el estado real de cfg_modulos en la BD del colegio combinado con los permisos del plan (ten_modulos_habilitados)',
  })
  getTenantModulesState(@Param('id') id: string) {
    return this.service.getTenantModulesLiveState(id);
  }

  @Patch('tenants/:id/modules/:code/tenant-state')
  @ApiOperation({
    summary:
      'Enciende o apaga directamente un módulo permitido en cfg_modulos de la BD del colegio sin alterar su permiso de plan',
  })
  toggleTenantModuleState(
    @Param('id') id: string,
    @Param('code') code: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(tenantModuleLiveToggleSchema, body);
    return this.service.toggleTenantModuleLiveState(id, code, dto.isEnabled, this.actor(admin, req));
  }

  @Put('tenants/:id/entitlements')
  @ApiOperation({ summary: 'Actualiza los módulos permitidos por plan para un colegio y sincroniza cfg_modulos' })
  updateEntitlements(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(tenantEntitlementsUpdateSchema, body);
    return this.service.updateTenantEntitlements(id, dto.entitlements, this.actor(admin, req));
  }

  @Put('tenants/:id/templates')
  @ApiOperation({ summary: 'Actualiza los paquetes de plantillas PDF permitidos para un colegio' })
  updateTemplates(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(tenantTemplatesUpdateSchema, body);
    return this.service.updateTenantTemplates(id, dto.templates, this.actor(admin, req));
  }

  @Get('tenants/:id/template-policy')
  @ApiOperation({
    summary:
      'Consulta la política de formatos editables y plantillas PDF permitidas por familia para un colegio',
  })
  getTenantTemplatePolicy(@Param('id') id: string) {
    return this.service.getTenantTemplatePolicy(id);
  }

  @Patch('tenants/:id/template-policy')
  @ApiOperation({
    summary:
      'Define qué formatos (Boletines, Informe Final, Certificados, Ficha, Planillas) puede cambiar el colegio y qué plantillas tiene habilitadas',
  })
  updateTenantTemplatePolicy(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(superAdminTenantTemplatePolicyUpdateSchema, body);
    return this.service.updateTenantTemplatePolicy(id, dto, this.actor(admin, req));
  }

  @Get('tenants/:id/enrollment-config')
  @ApiOperation({
    summary:
      'Consulta el perfil de Inscripción y Matrícula interna (BASIC / COMPLETE) y bloques habilitados del colegio',
  })
  getTenantEnrollmentConfig(@Param('id') id: string) {
    return this.service.getTenantEnrollmentConfig(id);
  }

  @Patch('tenants/:id/enrollment-config')
  @ApiOperation({
    summary:
      'Configura el perfil de Matrícula interna (BASIC por defecto / COMPLETE para planes superiores) sin afectar el portal público ágil',
  })
  updateTenantEnrollmentConfig(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(superAdminTenantEnrollmentConfigUpdateSchema, body);
    return this.service.updateTenantEnrollmentConfig(id, dto, this.actor(admin, req));
  }

  @Get('tenants/:id/grading-config')
  @ApiOperation({
    summary:
      'Consulta perfil de evaluación Multi-Modelo (PARTIAL_SIMPLE / PERFORMANCE_ONLY / INTEGRAL_5D), capacidades y estado SIEE en vivo del colegio',
  })
  getTenantGradingConfig(@Param('id') id: string) {
    return this.service.getTenantGradingConfig(id);
  }

  @Patch('tenants/:id/grading-config')
  @ApiOperation({
    summary:
      'Actualiza perfil de evaluación y capacidades del colegio (con auditoría ante periodos cerrados y seeder COLOMBIA_MEN opcional)',
  })
  updateTenantGradingConfig(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(tenantGradingConfigUpdateSchema, body);
    return this.service.updateTenantGradingConfig(id, dto, this.actor(admin, req));
  }

  @Get('tenants/:id/health')
  @ApiOperation({ summary: 'Consulta salud técnica y métricas operativas agregadas de la BD del colegio' })
  getTenantHealth(@Param('id') id: string) {
    return this.service.getTenantTechnicalHealth(id);
  }

  @Post('tenants/:id/refresh-cache')
  @ApiOperation({ summary: 'Invalida caché del colegio y reinicia su conexión en el pool LRU' })
  refreshTenantCache(
    @Param('id') id: string,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.service.refreshTenantCache(id, this.actor(admin, req));
  }

  @Get('modules')
  @ApiOperation({ summary: 'Lista catálogo global de módulos (mod_catalogo_global)' })
  listModules() {
    return this.service.listGlobalModules();
  }

  @Patch('modules/:code')
  @ApiOperation({ summary: 'Actualiza plan mínimo, descripción y configuración por defecto de un módulo global' })
  updateModule(
    @Param('code') code: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(globalModuleUpdateSchema, body);
    return this.service.updateGlobalModule(code, dto, this.actor(admin, req));
  }

  @Get('reports')
  @ApiOperation({ summary: 'Lista catálogo global de informes vinculados a módulos (mod_catalogo_informes)' })
  listReports() {
    return this.service.listGlobalReports();
  }

  @Post('reports')
  @ApiOperation({ summary: 'Registra un nuevo informe en el catálogo global de plataforma' })
  createReport(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(globalReportCreateSchema, body);
    return this.service.createGlobalReport(dto, this.actor(admin, req));
  }

  @Patch('reports/:code')
  @ApiOperation({ summary: 'Actualiza nombre, módulo vinculante, descripción del sistema o estado global de un informe' })
  updateReport(
    @Param('code') code: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(globalReportUpdateSchema, body);
    return this.service.updateGlobalReport(code, dto, this.actor(admin, req));
  }

  @Get('templates')
  @ApiOperation({ summary: 'Lista el catálogo global de paquetes de plantillas PDF' })
  listTemplates() {
    return this.service.listTemplatePackages();
  }

  @Get('templates/designs')
  @ApiOperation({
    summary:
      'Lista paquetes, diseños del catálogo y plantillas HTML/Mustache exclusivas por colegio (Entrega 2)',
  })
  listTemplateDesigns() {
    return this.service.listTemplateDesignsCatalog();
  }

  @Post('templates/designs')
  @ApiOperation({
    summary:
      'Crea un diseño de plantilla PDF (global o exclusivo para un colegio específico con motor CUSTOM_MUSTACHE_SAFE)',
  })
  createTemplateDesign(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(superAdminTemplateDesignCreateSchema, body);
    return this.service.createTemplateDesign(dto, this.actor(admin, req));
  }

  @Patch('templates/designs/:id')
  @ApiOperation({ summary: 'Actualiza un diseño de plantilla personalizado o exclusivo de colegio' })
  updateTemplateDesign(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(superAdminTemplateDesignUpdateSchema, body);
    return this.service.updateTemplateDesign(id, dto, this.actor(admin, req));
  }

  @Delete('templates/designs/:id')
  @ApiOperation({ summary: 'Elimina un diseño de plantilla personalizado del catálogo maestro' })
  deleteTemplateDesign(
    @Param('id') id: string,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.service.deleteTemplateDesign(id, this.actor(admin, req));
  }

  private extractRequestOrigin(req: AuthenticatedTenantRequest): string | undefined {
    const rawProto = req.headers['x-forwarded-proto'];
    const proto =
      typeof rawProto === 'string' && rawProto.trim()
        ? rawProto.split(',')[0].trim()
        : req.protocol || 'http';
    const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
    const host = typeof rawHost === 'string' && rawHost.trim() ? rawHost.split(',')[0].trim() : '';
    return host ? `${proto}://${host}` : undefined;
  }

  @Get('smtp')
  @ApiOperation({
    summary:
      'Consulta la configuración SMTP global de plataforma (adm_smtp_config), estado de clave .env y Google OAuth 2.0',
  })
  getPlatformSmtp(@Req() req: AuthenticatedTenantRequest) {
    return this.service.getPlatformSmtp(this.extractRequestOrigin(req));
  }

  @Patch('smtp')
  @ApiOperation({
    summary:
      'Actualiza el servidor SMTP global de plataforma cifrando credenciales con SMTP_ENCRYPTION_KEY (.env)',
  })
  updatePlatformSmtp(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(smtpConfigUpsertSchema, body);
    return this.service.updatePlatformSmtp(
      dto,
      this.actor(admin, req),
      this.extractRequestOrigin(req),
    );
  }

  @Post('smtp/oauth/google/start')
  @ApiOperation({
    summary:
      'Genera la URL firmada de autorización Google OAuth 2.0 (XOAUTH2) para conectar Gmail / Workspace global',
  })
  startPlatformGoogleOAuth(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(googleSmtpOauthStartSchema, body ?? {});
    return this.service.startPlatformGoogleOAuth(
      dto,
      this.actor(admin, req),
      this.extractRequestOrigin(req),
    );
  }

  @Delete('smtp/oauth/google')
  @ApiOperation({
    summary: 'Revoca y desconecta la cuenta Google OAuth 2.0 del SMTP global de plataforma',
  })
  disconnectPlatformGoogleOAuth(
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.service.disconnectPlatformGoogleOAuth(
      this.actor(admin, req),
      this.extractRequestOrigin(req),
    );
  }

  @Post('smtp/test')
  @ApiOperation({
    summary: 'Prueba conexión SMTP global y envía correo de verificación al destinatario indicado',
  })
  testPlatformSmtp(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(smtpTestConnectionSchema, body);
    return this.service.testPlatformSmtp(dto, this.actor(admin, req));
  }

  @Get('migrations')
  @ApiOperation({ summary: 'Historial de ejecuciones de migraciones en bucle sobre tenants' })
  listMigrations() {
    return this.service.listMigrations();
  }

  @Post('migrations/run')
  @ApiOperation({ summary: 'Ejecuta migraciones Prisma en bucle sobre todos los colegios activos' })
  runMigrations(
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.service.runMigrationsAll(this.actor(admin, req));
  }

  @Get('audit')
  @ApiOperation({ summary: 'Consulta el registro inmutable de auditoría maestra (aud_master_eventos)' })
  listAudit() {
    return this.service.listMasterAudit();
  }

  @Get('admins')
  @ApiOperation({ summary: 'Lista el equipo de SuperAdministradores de plataforma (adm_super_admins)' })
  listAdmins() {
    return this.service.listSuperAdmins();
  }

  @Post('admins')
  @ApiOperation({ summary: 'Crea un operador o auditor SuperAdmin (exclusivo ROOT_SUPER_ADMIN)' })
  createAdmin(
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(createSuperAdminSchema, body);
    return this.service.createSuperAdmin(dto, this.actor(admin, req));
  }

  @Patch('admins/:id')
  @ApiOperation({ summary: 'Actualiza rol o estado de un SuperAdmin (exclusivo ROOT_SUPER_ADMIN)' })
  updateAdmin(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(updateSuperAdminSchema, body);
    return this.service.updateSuperAdmin(id, dto, this.actor(admin, req));
  }
}
