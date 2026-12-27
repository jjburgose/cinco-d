import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  lessonPlanCloneSchema,
  lessonPlanCreateSchema,
  lessonPlanPublishSchema,
  lessonPlanReviewSchema,
  lessonPlanUpdateSchema,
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
import { LessonPlansService, type LessonPlanAuditMeta } from './lesson-plans.service';

function extractMeta(req: AuthenticatedTenantRequest): LessonPlanAuditMeta {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Planeaciones Docentes Transversales (Fase 5C)')
@ApiBearerAuth()
@Controller('lesson-plans')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('grades_5d')
export class LessonPlansController {
  constructor(private readonly lessonPlansService: LessonPlansService) {}

  @Get('workspace')
  @RequirePermissions('lesson_plans:read')
  @ApiOperation({ summary: 'Contexto de trabajo de Planeaciones Docentes según rol y ABAC' })
  getWorkspace(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.lessonPlansService.getWorkspace(actor);
  }

  @Get()
  @RequirePermissions('lesson_plans:read')
  @ApiOperation({ summary: 'Lista planeaciones docentes filtradas por periodo, estado y alcance ABAC' })
  list(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicYearId') academicYearId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('status') status?: string,
    @Query('subjectId') subjectId?: string,
    @Query('gradeLevelId') gradeLevelId?: string,
    @Query('onlyPendingReview') onlyPendingReview?: string,
  ) {
    return this.lessonPlansService.listLessonPlans(
      {
        academicYearId,
        academicPeriodId,
        status,
        subjectId,
        gradeLevelId,
        onlyPendingReview: onlyPendingReview === 'true' || onlyPendingReview === '1',
      },
      actor,
    );
  }

  @Get(':id')
  @RequirePermissions('lesson_plans:read')
  @ApiOperation({ summary: 'Obtiene detalle completo de una planeación con desempeños, actividades e historial' })
  getById(@Param('id') id: string, @CurrentUser() actor: TenantAccessJwtPayload) {
    return this.lessonPlansService.getLessonPlan(id, actor);
  }

  @Post()
  @RequirePermissions('lesson_plans:write')
  @ApiOperation({ summary: 'Crea una planeación docente en borrador (ABAC-01)' })
  create(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(lessonPlanCreateSchema, body);
    return this.lessonPlansService.createLessonPlan(dto, actor, extractMeta(req));
  }

  @Patch(':id')
  @RequirePermissions('lesson_plans:write')
  @ApiOperation({ summary: 'Actualiza una planeación en borrador o devuelta con observaciones' })
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(lessonPlanUpdateSchema, body);
    return this.lessonPlansService.updateLessonPlan(id, dto, actor, extractMeta(req));
  }

  @Post(':id/submit')
  @RequirePermissions('lesson_plans:write')
  @ApiOperation({ summary: 'Envía la planeación a Coordinación Académica (notificación SSE)' })
  submit(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.lessonPlansService.submitLessonPlan(id, actor, extractMeta(req));
  }

  @Post(':id/review')
  @RequirePermissions('lesson_plans:review')
  @ApiOperation({
    summary: 'Revisa una planeación enviada: Devolver con observaciones, Aprobar o Aprobar y Publicar',
  })
  review(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(lessonPlanReviewSchema, body);
    return this.lessonPlansService.reviewLessonPlan(id, dto, actor, extractMeta(req));
  }

  @Post(':id/publish')
  @RequirePermissions('lesson_plans:publish')
  @ApiOperation({
    summary: 'Publica idempotentemente la planeación aprobada hacia la planilla según el perfil del colegio',
  })
  publish(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(lessonPlanPublishSchema, body ?? {});
    return this.lessonPlansService.publishLessonPlan(id, dto, actor, extractMeta(req));
  }

  @Post(':id/clone')
  @RequirePermissions('lesson_plans:write')
  @ApiOperation({ summary: 'Clona una planeación existente hacia otro periodo como nuevo borrador' })
  clone(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(lessonPlanCloneSchema, body);
    return this.lessonPlansService.cloneLessonPlan(id, dto, actor, extractMeta(req));
  }

  @Delete(':id')
  @RequirePermissions('lesson_plans:write')
  @ApiOperation({ summary: 'Elimina (soft-delete) una planeación no publicada' })
  remove(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.lessonPlansService.deleteLessonPlan(id, actor, extractMeta(req));
  }
}
