import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCode } from '@cincod/shared-types';
import {
  academicPeriodCreateSchema,
  academicPeriodGenerateSchema,
  academicPeriodStatusChangeSchema,
  academicPeriodUpdateSchema,
  achievementIndicatorCreateSchema,
  achievementIndicatorUpdateSchema,
  activityScoresBatchSchema,
  behaviorGradesBulkSchema,
  evaluationComponentCreateSchema,
  evaluationComponentUpdateSchema,
  finalExamScoresBulkSchema,
  finalExamScoreUpsertSchema,
  gradeActivityCreateSchema,
  gradeActivityUpdateSchema,
  gradingScaleCreateSchema,
  gradingScaleUpdateSchema,
  integralScoresBulkSchema,
  learningPerformanceCloneSchema,
  learningPerformanceCreateSchema,
  learningPerformanceUpdateSchema,
  partialAssessmentCreateSchema,
  partialAssessmentUpdateSchema,
  partialGradesBulkSchema,
  performanceGradesBulkSchema,
  performanceLevelCreateSchema,
  performanceLevelUpdateSchema,
  periodGradesBatchSchema,
  periodRecoveryUpsertSchema,
  sieeConfigPutSchema,
  sieeScalesPutSchema,
  studentPiarSubjectAdjustmentUpsertSchema,
  teacherGradeSubmissionSchema,
  teachingLoadComponentOverrideSchema,
  yearEndRecoveryUpsertSchema,
} from '@cincod/shared-validation';
import { DomainException } from '../../core/exceptions/domain.exception';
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
import { Integral5dService } from './integral-5d.service';
import { PerformanceOnlyService } from './performance-only.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';

function extractMeta(req: AuthenticatedTenantRequest): RequestAuditMeta {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Motor Parametrizable de Calificaciones 5D (Fase 5)')
@ApiBearerAuth()
@Controller('grading')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('grades_5d')
export class Grading5dController {
  constructor(
    private readonly gradingService: Grading5dService,
    private readonly performanceOnlyService: PerformanceOnlyService,
    private readonly componentCascadeService: ComponentCascadeService,
    private readonly integral5dService: Integral5dService,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {}

  // ===========================================================================
  // CONTEXTO DE TRABAJO (/admin y /docente)
  // ===========================================================================

  @Get('workspace')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Contexto de trabajo 5D (escala activa, periodos, grupos y carga según ABAC-01/04)',
  })
  getWorkspace(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.gradingService.getWorkspaceContext(actor);
  }

  // ===========================================================================
  // ESCALAS 5D (eva_escalas_5d), DESEMPEÑOS Y COMPONENTES
  // ===========================================================================

  @Get('scales')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista todas las escalas 5D configuradas con desempeños y componentes' })
  listScales() {
    return this.gradingService.listScales();
  }

  @Get('scales/active')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Obtiene la escala 5D activa institucional' })
  getActiveScale() {
    return this.gradingService.getActiveScale();
  }

  @Post('scales')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Crea una nueva escala de evaluación 5D' })
  createScale(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(gradingScaleCreateSchema, body);
    return this.gradingService.createScale(dto, actor, extractMeta(req));
  }

  @Patch('scales/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Actualiza los parámetros de una escala 5D' })
  updateScale(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(gradingScaleUpdateSchema, body);
    return this.gradingService.updateScale(id, dto, actor, extractMeta(req));
  }

  @Post('scales/:id/activate')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Activa atómicamente una escala 5D como vigente' })
  activateScale(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.activateScale(id, actor, extractMeta(req));
  }

  @Post('performance-levels')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Agrega un nivel de desempeño (eva_desempenos_5d) sin solapamientos' })
  createPerformanceLevel(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(performanceLevelCreateSchema, body);
    return this.gradingService.createPerformanceLevel(dto, actor, extractMeta(req));
  }

  @Patch('performance-levels/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Actualiza un nivel de desempeño 5D' })
  updatePerformanceLevel(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(performanceLevelUpdateSchema, body);
    return this.gradingService.updatePerformanceLevel(id, dto, actor, extractMeta(req));
  }

  @Delete('performance-levels/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Elimina un nivel de desempeño 5D' })
  deletePerformanceLevel(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deletePerformanceLevel(id, actor, extractMeta(req));
  }

  @Post('components')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Agrega un componente de evaluación 5D (eva_componentes_5d)' })
  createComponent(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(evaluationComponentCreateSchema, body);
    return this.gradingService.createEvaluationComponent(dto, actor, extractMeta(req));
  }

  @Patch('components/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Actualiza un componente de evaluación 5D' })
  updateComponent(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(evaluationComponentUpdateSchema, body);
    return this.gradingService.updateEvaluationComponent(id, dto, actor, extractMeta(req));
  }

  @Delete('components/:id')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Elimina un componente de evaluación 5D' })
  deleteComponent(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deleteEvaluationComponent(id, actor, extractMeta(req));
  }

  // ===========================================================================
  // PERIODOS ACADÉMICOS Y VENTANAS ABAC-02 / ABAC-03 (eva_periodos)
  // ===========================================================================

  @Get('periods')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista periodos académicos y el estado en vivo de su ventana ABAC-02' })
  listPeriods(@Query('academicYearId') academicYearId?: string) {
    return this.gradingService.listPeriods(academicYearId);
  }

  @Post('periods')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Crea un periodo académico con ventana temporal ABAC-02' })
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
  @ApiOperation({ summary: 'Genera automáticamente los periodos de un año lectivo según la escala 5D' })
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
  @ApiOperation({ summary: 'Actualiza fechas, peso o ventana de digitación de un periodo' })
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
  @ApiOperation({ summary: 'Abre, cierra (bloqueo ABAC-03 + recálculo) o reprograma un periodo' })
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
  @ApiOperation({ summary: 'Elimina un periodo académico sin notas ni asistencias registradas' })
  deletePeriod(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deletePeriod(id, actor, extractMeta(req));
  }

  // ===========================================================================
  // LOGROS E INDICADORES (eva_logros)
  // ===========================================================================

  @Get('indicators')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista logros por periodo y asignatura (filtrado ABAC-01 para docentes)' })
  listIndicators(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicYearId') academicYearId?: string,
  ) {
    return this.gradingService.listIndicators(
      { academicPeriodId, subjectId, academicYearId },
      actor,
    );
  }

  @Post('indicators')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Registra un logro/indicador de desempeño (ABAC-01)' })
  createIndicator(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(achievementIndicatorCreateSchema, body);
    return this.gradingService.createIndicator(dto, actor, extractMeta(req));
  }

  @Patch('indicators/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Actualiza un logro/indicador de desempeño (ABAC-01)' })
  updateIndicator(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(achievementIndicatorUpdateSchema, body);
    return this.gradingService.updateIndicator(id, dto, actor, extractMeta(req));
  }

  @Delete('indicators/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Elimina un logro/indicador de desempeño (ABAC-01)' })
  deleteIndicator(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deleteIndicator(id, actor, extractMeta(req));
  }

  // ===========================================================================
  // ACTIVIDADES EVALUATIVAS (eva_actividades)
  // ===========================================================================

  @Get('activities')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista actividades evaluativas (ABAC-01 / ABAC-04)' })
  listActivities(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('teacherAssignmentId') teacherAssignmentId?: string,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
  ) {
    return this.gradingService.listActivities(
      { teacherAssignmentId, academicGroupId, subjectId, academicPeriodId },
      actor,
    );
  }

  @Post('activities')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Crea una actividad evaluativa validando ABAC-01, ABAC-02 y ABAC-03' })
  createActivity(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(gradeActivityCreateSchema, body);
    return this.gradingService.createActivity(dto, actor, extractMeta(req));
  }

  @Patch('activities/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Actualiza una actividad evaluativa validando ABAC-01, ABAC-02 y ABAC-03' })
  updateActivity(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(gradeActivityUpdateSchema, body);
    return this.gradingService.updateActivity(id, dto, actor, extractMeta(req));
  }

  @Delete('activities/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Elimina (soft-delete) una actividad evaluativa validando ABAC-01/02/03' })
  deleteActivity(
    @Param('id') id: string,
    @Query('closedModifyReason') closedModifyReason: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deleteActivity(id, closedModifyReason, actor, extractMeta(req));
  }

  // ===========================================================================
  // PLANILLA 5D, NOTAS DE ACTIVIDADES, NIVELACIONES Y CONSOLIDADO ANUAL
  // ===========================================================================

  @Get('sheet')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Carga planilla completa 5D por grupo, asignatura y periodo (ABAC-01 / ABAC-04)',
  })
  getSheet(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('ensureDefaultPartial') ensureDefaultPartial?: string,
  ) {
    if (!academicGroupId || !subjectId || !academicPeriodId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Los parámetros academicGroupId, subjectId y academicPeriodId son obligatorios.',
        HttpStatus.BAD_REQUEST,
      );
    }
    const ensureDefault =
      ensureDefaultPartial === undefined
        ? true
        : ensureDefaultPartial !== 'false' && ensureDefaultPartial !== '0';
    return this.gradingService.getGradebookSheet(
      { academicGroupId, subjectId, academicPeriodId, ensureDefaultPartial: ensureDefault },
      actor,
      extractMeta(req),
    );
  }

  @Put('activity-scores')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary: 'Guarda notas en lote para una actividad y recalcula definitivas (ABAC-01/02/03)',
  })
  saveActivityScores(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(activityScoresBatchSchema, body);
    return this.gradingService.saveActivityScoresBatch(dto, actor, extractMeta(req));
  }

  @Put('sheet')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary: 'Guarda planilla 5D completa (actividades, notas, nivelaciones) cumpliendo ABAC-01/02/03',
  })
  saveSheet(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(periodGradesBatchSchema, body);
    return this.gradingService.savePeriodGradesBatch(dto, actor, extractMeta(req));
  }

  @Get('consolidated')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Consolidado anual definitivo por grupo (con áreas y estado de promoción)',
  })
  getConsolidated(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('subjectId') subjectId?: string,
  ) {
    if (!academicGroupId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El parámetro academicGroupId es obligatorio.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.gradingService.getConsolidatedGrades({ academicGroupId, subjectId }, actor);
  }

  @Post('consolidated/:academicGroupId/recalculate')
  @RequirePermissions('periods:manage')
  @ApiOperation({ summary: 'Recalcula masivamente las definitivas anuales de un grupo' })
  recalculateGroup(
    @Param('academicGroupId') academicGroupId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.recalculateGroupFinals(academicGroupId, actor, extractMeta(req));
  }

  @Put('final-grades/recovery')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Registra o actualiza nivelación de fin de año (eva_calificaciones_finales)' })
  saveYearEndRecovery(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(yearEndRecoveryUpsertSchema, body);
    return this.gradingService.saveYearEndRecovery(dto, actor, extractMeta(req));
  }

  // ===========================================================================
  // FASE 5A — SIEE, PARCIALES ÁGILES (PARTIAL_SIMPLE), NIVELACIONES Y CONVIVENCIA
  // ===========================================================================

  @Get('siee/config')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Obtiene configuración SIEE adaptativa al perfil y capacidades del colegio' })
  getSieeConfig(@Query('academicYearId') academicYearId?: string) {
    return this.gradingService.getSieeConfig(academicYearId);
  }

  @Put('siee/config')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Guarda configuración SIEE (escala, redondeo, nivelaciones, asistencia y convivencia)' })
  saveSieeConfig(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(sieeConfigPutSchema, body);
    return this.gradingService.upsertSieeConfig(dto, actor, extractMeta(req));
  }

  @Put('siee/scales')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Guarda la Escala Nacional completa validando rangos sin solapamientos ni huecos' })
  replaceSieeScales(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(sieeScalesPutSchema, body);
    return this.gradingService.replaceSieePerformanceScales(dto, actor, extractMeta(req));
  }

  @Post('siee/preset/colombia-men')
  @RequirePermissions('grading_config:manage')
  @ApiOperation({ summary: 'Inicializa o sincroniza el preset oficial COLOMBIA_MEN (Decreto 1290)' })
  seedColombiaMen(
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

  @Get('gradebook')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Planilla unificada multi-modelo por teachingLoadId + periodId (o academicGroupId + subjectId + academicPeriodId)',
  })
  getGradebook(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
    @Query('teachingLoadId') teachingLoadId?: string,
    @Query('periodId') periodId?: string,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('ensureDefaultPartial') ensureDefaultPartial?: string,
  ) {
    const ensureDefault =
      ensureDefaultPartial === undefined
        ? true
        : ensureDefaultPartial !== 'false' && ensureDefaultPartial !== '0';
    return this.gradingService.getGradebookByTeachingLoad(
      {
        teachingLoadId,
        periodId,
        academicGroupId,
        subjectId,
        academicPeriodId,
        ensureDefaultPartial: ensureDefault,
      },
      actor,
      extractMeta(req),
    );
  }

  @Get('partial-assessments')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista columnas parciales de una carga docente y periodo (PARTIAL_SIMPLE)' })
  listPartialAssessments(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('teacherAssignmentId') teacherAssignmentId?: string,
    @Query('teachingLoadId') teachingLoadId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('periodId') periodId?: string,
  ) {
    return this.gradingService.listPartialAssessments(
      {
        teacherAssignmentId: teacherAssignmentId || teachingLoadId,
        academicPeriodId: academicPeriodId || periodId,
      },
      actor,
    );
  }

  @Post('partial-assessments')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Crea una columna parcial en planilla PARTIAL_SIMPLE (ABAC-01/02/03)' })
  createPartialAssessment(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(partialAssessmentCreateSchema, body);
    return this.gradingService.createPartialAssessment(dto, actor, extractMeta(req));
  }

  @Patch('partial-assessments/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Actualiza título, peso o fecha de una columna parcial (ABAC-01/02/03)' })
  updatePartialAssessment(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(partialAssessmentUpdateSchema, body);
    return this.gradingService.updatePartialAssessment(id, dto, actor, extractMeta(req));
  }

  @Delete('partial-assessments/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Elimina una columna parcial y recalcula definitivas (ABAC-01/02/03)' })
  deletePartialAssessment(
    @Param('id') id: string,
    @Query('closedModifyReason') closedModifyReason: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.gradingService.deletePartialAssessment(id, closedModifyReason, actor, extractMeta(req));
  }

  @Put('partial-grades/bulk')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary: 'Guarda notas parciales en lote y recalcula definitivas de periodo y año vía Strategy',
  })
  savePartialGradesBulk(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(partialGradesBulkSchema, body);
    return this.gradingService.savePartialGradesBulk(dto, actor, extractMeta(req));
  }

  @Put('period-recovery')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary:
      'Registra o actualiza nivelación/recuperación de periodo (capa transversal con regla SIEE y ventana ABAC)',
  })
  upsertPeriodRecovery(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(periodRecoveryUpsertSchema, body);
    return this.gradingService.upsertPeriodRecovery(dto, actor, extractMeta(req));
  }

  @Get('behavior')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Consulta planilla de convivencia/comportamiento del grupo por periodo' })
  getBehaviorSheet(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
  ) {
    if (!academicGroupId || !academicPeriodId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Los parámetros academicGroupId y academicPeriodId son obligatorios.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.gradingService.getBehaviorGradesSheet({ academicGroupId, academicPeriodId }, actor);
  }

  @Put('behavior/bulk')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Guarda en lote la valoración de convivencia/comportamiento del periodo' })
  saveBehaviorBulk(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(behaviorGradesBulkSchema, body);
    return this.gradingService.saveBehaviorGradesBulk(dto, actor, extractMeta(req));
  }

  // ===========================================================================
  // FASE 5B — MÓDULO 2: PERFORMANCE_ONLY (BANCO DE DESEMPEÑOS, NOTAS Y PIAR)
  // ===========================================================================

  @Get('performances')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Lista el banco de desempeños de aprendizaje por asignatura, grado, carga y periodo',
  })
  listLearningPerformances(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('periodId') periodId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('gradeLevelId') gradeLevelId?: string,
    @Query('teacherAssignmentId') teacherAssignmentId?: string,
    @Query('teachingLoadId') teachingLoadId?: string,
    @Query('includePiar') includePiar?: string,
    @Query('onlyActive') onlyActive?: string,
  ) {
    return this.performanceOnlyService.listLearningPerformances(
      {
        academicPeriodId: academicPeriodId || periodId,
        subjectId,
        gradeLevelId,
        teacherAssignmentId: teacherAssignmentId || teachingLoadId,
        includePiar: includePiar === undefined ? true : includePiar !== 'false' && includePiar !== '0',
        onlyActive: onlyActive === 'true' || onlyActive === '1',
      },
      actor,
    );
  }

  @Post('performances')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary: 'Crea un desempeño de aprendizaje en el banco (por grado o por carga docente)',
  })
  createLearningPerformance(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(learningPerformanceCreateSchema, body);
    return this.performanceOnlyService.createLearningPerformance(dto, actor, extractMeta(req));
  }

  @Patch('performances/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Actualiza un desempeño de aprendizaje y recalcula si cambia el peso' })
  updateLearningPerformance(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(learningPerformanceUpdateSchema, body);
    return this.performanceOnlyService.updateLearningPerformance(id, dto, actor, extractMeta(req));
  }

  @Delete('performances/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Elimina (soft-delete) un desempeño de aprendizaje y recalcula definitivas' })
  deleteLearningPerformance(
    @Param('id') id: string,
    @Query('closedModifyReason') closedModifyReason: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.performanceOnlyService.deleteLearningPerformance(
      id,
      closedModifyReason,
      actor,
      extractMeta(req),
    );
  }

  @Post('performances/clone')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Clona desempeños de aprendizaje desde otro periodo académico' })
  cloneLearningPerformances(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(learningPerformanceCloneSchema, body);
    return this.performanceOnlyService.cloneLearningPerformances(dto, actor, extractMeta(req));
  }

  @Put('performance-grades/bulk')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary:
      'Guarda valoraciones por desempeño en lote (numérico, cualitativo o mixto + PIAR) y recalcula definitivas',
  })
  savePerformanceGradesBulk(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(performanceGradesBulkSchema, body);
    return this.performanceOnlyService.savePerformanceGradesBulk(dto, actor, extractMeta(req));
  }

  @Get('piar-adjustments')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista ajustes razonables PIAR de un grupo, asignatura y periodo' })
  listPiarAdjustments(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
  ) {
    if (!academicGroupId || !subjectId || !academicPeriodId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Los parámetros academicGroupId, subjectId y academicPeriodId son obligatorios.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.performanceOnlyService.listPiarAdjustments(
      { academicGroupId, subjectId, academicPeriodId },
      actor,
    );
  }

  @Put('piar-adjustments')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary: 'Registra o actualiza un ajuste razonable PIAR (Decreto 1421) por estudiante y asignatura',
  })
  upsertPiarAdjustment(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(studentPiarSubjectAdjustmentUpsertSchema, body);
    return this.performanceOnlyService.upsertPiarAdjustment(dto, actor, extractMeta(req));
  }

  @Delete('piar-adjustments/:id')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Elimina un ajuste razonable PIAR de periodo y recalcula la asignatura' })
  deletePiarAdjustment(
    @Param('id') id: string,
    @Query('closedModifyReason') closedModifyReason: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.performanceOnlyService.deletePiarAdjustment(
      id,
      closedModifyReason,
      actor,
      extractMeta(req),
    );
  }

  // ===========================================================================
  // FASE 5C — INTEGRAL_5D (CASCADA, NOTAS EN LOTE, EVAL. FINAL, ENTREGAS Y ADJUNTOS)
  // ===========================================================================

  @Get('effective-components')
  @RequirePermissions('grades:read')
  @ApiOperation({
    summary: 'Resuelve el esquema efectivo de componentes en cascada para una carga o asignatura',
  })
  getEffectiveComponents(
    @Query('teacherAssignmentId') teacherAssignmentId?: string,
    @Query('teachingLoadId') teachingLoadId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('educationLevel') educationLevel?: string,
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return this.componentCascadeService.resolveEffectiveComponents(prisma, {
      teacherAssignmentId: teacherAssignmentId || teachingLoadId,
      subjectId,
      educationLevel,
    });
  }

  @Put('teaching-load-components')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary:
      'Personaliza los componentes de una carga docente (requiere allowTeacherComponentOverride = true en SIEE)',
  })
  upsertTeachingLoadComponents(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teachingLoadComponentOverrideSchema, body);
    return this.componentCascadeService.upsertTeachingLoadOverride(dto, actor, extractMeta(req));
  }

  @Delete('teaching-load-components/:teacherAssignmentId')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Restaura la herencia superior eliminando la personalización docente' })
  deleteTeachingLoadComponents(
    @Param('teacherAssignmentId') teacherAssignmentId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.componentCascadeService.deleteTeachingLoadOverride(
      teacherAssignmentId,
      actor,
      extractMeta(req),
    );
  }

  @Put('integral/scores/bulk')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary:
      'Guarda notas de actividades en lote (INTEGRAL_5D), sincroniza desempeños vinculados y recalcula definitivas',
  })
  saveIntegralScoresBulk(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(integralScoresBulkSchema, body);
    return this.integral5dService.saveIntegralScoresBulk(dto, actor, extractMeta(req));
  }

  @Put('final-grades/exam')
  @RequirePermissions('grades:write')
  @ApiOperation({
    summary: 'Registra calificación de Evaluación Final de Año (WEIGHTED_ANNUAL / RECOVERY_ONLY)',
  })
  saveFinalExamScore(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(finalExamScoreUpsertSchema, body);
    return this.integral5dService.saveFinalExamScore(dto, actor, extractMeta(req));
  }

  @Put('final-grades/exam/bulk')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Registra en lote calificaciones de Evaluación Final de Año del grupo' })
  saveFinalExamScoresBulk(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(finalExamScoresBulkSchema, body);
    return this.integral5dService.saveFinalExamScoresBulk(dto, actor, extractMeta(req));
  }

  @Post('activities/:id/attachment')
  @RequirePermissions('grades:write')
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Adjunta material o guía pedagógica (PDF/imagen) a una actividad' })
  uploadActivityAttachment(
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string } | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    if (!file) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe adjuntar un archivo válido (PDF, PNG, JPEG o WEBP).',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.integral5dService.uploadActivityAttachment(id, file, actor, extractMeta(req));
  }

  @Get('files/:fileId')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Descarga privada autenticada de archivos de actividades y entregas' })
  async downloadActivityFile(
    @Param('fileId') fileId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Res() res: Response,
  ) {
    const file = await this.integral5dService.readActivityRelatedFile(fileId, actor);
    res.setHeader('Content-Type', file.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(file.originalFilename)}"`,
    );
    res.send(file.buffer);
  }

  @Get('activities/:id/submissions')
  @RequirePermissions('grades:read')
  @ApiOperation({ summary: 'Lista entregas digitales de estudiantes para una actividad' })
  listActivitySubmissions(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.integral5dService.listActivitySubmissions(id, actor);
  }

  @Patch('submissions/:id/grade')
  @RequirePermissions('grades:write')
  @ApiOperation({ summary: 'Califica y retroalimenta una entrega digital estudiantil hacia planilla 5D' })
  gradeSubmission(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teacherGradeSubmissionSchema, body);
    return this.integral5dService.gradeStudentSubmission(id, dto, actor, extractMeta(req));
  }
}
