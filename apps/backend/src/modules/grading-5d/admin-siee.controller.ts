import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  academicPeriodCreateSchema,
  academicPeriodGenerateSchema,
  academicPeriodStatusChangeSchema,
  academicPeriodUpdateSchema,
  componentSchemeUpsertSchema,
  sieeConfigPutSchema,
  sieeLevelConfigUpsertSchema,
  sieeScalesPutSchema,
} from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  ModuleEnabledGuard,
  PermissionsGuard,
  RequireModule,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { ComponentCascadeService } from './component-cascade.service';
import { Grading5dService, type RequestAuditMeta } from './grading-5d.service';
import { PerformanceOnlyService } from './performance-only.service';

function extractMeta(req: AuthenticatedTenantRequest): RequestAuditMeta {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

/**
 * Controlador SIEE Administrativo (`/api/admin/siee/*`) — Fase 5A Multi-Modelo.
 * Delega 100% en `Grading5dService` garantizando una sola fuente de verdad con `/api/grading/*`.
 */
@ApiTags('Configuración SIEE Institucional (Admin Colegio — Fase 5A)')
@ApiBearerAuth()
@Controller('admin/siee')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('grades_5d')
export class AdminSieeController {
  constructor(
    private readonly gradingService: Grading5dService,
    private readonly performanceOnlyService: PerformanceOnlyService,
    private readonly componentCascadeService: ComponentCascadeService,
  ) {}

  @Get('config')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Consulta la configuración SIEE del colegio y sus capacidades activas' })
  getConfig(@Query('academicYearId') academicYearId?: string) {
    return this.gradingService.getSieeConfig(academicYearId);
  }

  @Put('config')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Actualiza la configuración SIEE institucional' })
  putConfig(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(sieeConfigPutSchema, body);
    return this.gradingService.upsertSieeConfig(dto, actor, extractMeta(req));
  }

  @Put('scales')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Guarda los rangos de la Escala Nacional validando continuidad sin huecos ni solapamientos' })
  putScales(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(sieeScalesPutSchema, body);
    return this.gradingService.replaceSieePerformanceScales(dto, actor, extractMeta(req));
  }

  @Post('preset/colombia-men')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Inicializa o restaura el preset normativo COLOMBIA_MEN' })
  initPreset(
    @Body() body: { academicYearId?: string; resetExistingScale?: boolean },
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.initializeColombiaMenPreset(
      body?.academicYearId,
      Boolean(body?.resetExistingScale),
      actor,
      extractMeta(req),
    );
  }

  @Get('periods')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista periodos académicos y ventanas ABAC (regular y nivelaciones)' })
  listPeriods(@Query('academicYearId') academicYearId?: string) {
    return this.gradingService.listPeriods(academicYearId);
  }

  @Post('periods')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Crea un periodo académico con ventanas de digitación y nivelaciones' })
  createPeriod(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicPeriodCreateSchema, body);
    return this.gradingService.createPeriod(dto, actor, extractMeta(req));
  }

  @Post('periods/generate')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Genera automáticamente los periodos del año lectivo' })
  generatePeriods(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicPeriodGenerateSchema, body);
    return this.gradingService.generatePeriodsForYear(dto, actor, extractMeta(req));
  }

  @Patch('periods/:id')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Actualiza un periodo académico y sus ventanas de fechas' })
  updatePeriod(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicPeriodUpdateSchema, body);
    return this.gradingService.updatePeriod(id, dto, actor, extractMeta(req));
  }

  @Patch('periods/:id/status')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Abre o cierra un periodo académico' })
  changePeriodStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicPeriodStatusChangeSchema, body);
    return this.gradingService.changePeriodStatus(id, dto, actor, extractMeta(req));
  }

  @Delete('periods/:id')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Elimina un periodo académico sin registros asociados' })
  deletePeriod(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deletePeriod(id, actor, extractMeta(req));
  }

  // ===========================================================================
  // FASE 5B — CONFIGURACIONES CUALITATIVAS Y DIFERENCIALES POR NIVEL EDUCATIVO
  // ===========================================================================

  @Get('level-configs')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Lista configuraciones diferenciales SIEE por nivel educativo (Preescolar, Primaria, etc.)',
  })
  listLevelConfigs(@Query('scaleConfigId') scaleConfigId?: string) {
    return this.performanceOnlyService.listSieeLevelConfigs(scaleConfigId);
  }

  @Put('level-configs')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({
    summary: 'Crea o actualiza la configuración SIEE de un nivel educativo (numérico, cualitativo o mixto)',
  })
  upsertLevelConfig(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(sieeLevelConfigUpsertSchema, body);
    return this.performanceOnlyService.upsertSieeLevelConfig(dto, actor, extractMeta(req));
  }

  @Post('level-configs/seed-defaults')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({
    summary: 'Precarga niveles sugeridos (Preescolar cualitativo + Primaria/Secundaria/Media/CLEI numéricos)',
  })
  seedDefaultLevelConfigs(
    @Body() body: { scaleConfigId?: string },
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.performanceOnlyService.seedDefaultSieeLevelConfigs(
      body?.scaleConfigId,
      actor,
      extractMeta(req),
    );
  }

  @Delete('level-configs/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Elimina la configuración diferencial de un nivel educativo' })
  deleteLevelConfig(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.performanceOnlyService.deleteSieeLevelConfig(id, actor, extractMeta(req));
  }

  // ===========================================================================
  // FASE 5C — CASCADA DE COMPONENTES EVALUATIVOS (GLOBAL → LEVEL → AREA → SUBJECT → TEACHING_LOAD)
  // ===========================================================================

  @Get('component-schemes')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Lista todos los esquemas de componentes en cascada y catálogos disponibles',
  })
  listComponentSchemes(@Query('scaleConfigId') scaleConfigId?: string) {
    return this.componentCascadeService.listSchemes(scaleConfigId);
  }

  @Put('component-schemes')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({
    summary: 'Crea o actualiza un esquema de componentes en cascada validando suma exacta del 100%',
  })
  upsertComponentScheme(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(componentSchemeUpsertSchema, body);
    return this.componentCascadeService.upsertScheme(dto, actor, extractMeta(req));
  }

  @Delete('component-schemes/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({
    summary: 'Elimina una excepción de cascada (restaurando herencia del nivel padre; protege GLOBAL)',
  })
  deleteComponentScheme(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.componentCascadeService.deleteScheme(id, actor, extractMeta(req));
  }
}
