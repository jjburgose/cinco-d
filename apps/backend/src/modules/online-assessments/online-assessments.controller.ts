import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  manualGradeAttemptSchema,
  onlineAssessmentAttachBankSchema,
  onlineAssessmentEqualizePointsSchema,
  onlineAssessmentQuestionUpsertSchema,
  onlineAssessmentUpsertSchema,
  studentAttemptSubmitSchema,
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
import { OnlineAssessmentsService } from './online-assessments.service';

function extractMeta(req: AuthenticatedTenantRequest) {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Evaluaciones en Línea — Gestión Docente (Fase 5C-2)')
@ApiBearerAuth()
@Controller('assessments')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('grades_5d')
export class OnlineAssessmentsController {
  constructor(private readonly assessmentsService: OnlineAssessmentsService) {}

  @Get('by-activity/:activityId')
  @RequirePermissions('assessments:read')
  @ApiOperation({ summary: 'Consulta la evaluación en línea asociada a una actividad evaluativa' })
  getByActivity(
    @Param('activityId') activityId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.assessmentsService.getByActivity(activityId, actor);
  }

  @Put()
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Crea o actualiza las reglas de una evaluación en línea asociada a una actividad' })
  upsert(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(onlineAssessmentUpsertSchema, body);
    return this.assessmentsService.upsertAssessment(dto, actor, extractMeta(req));
  }

  @Post(':id/questions')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Agrega una pregunta nueva a la evaluación (y opcionalmente al banco)' })
  addQuestion(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(onlineAssessmentQuestionUpsertSchema, body);
    return this.assessmentsService.addOrUpdateQuestion(id, dto, actor, extractMeta(req));
  }

  @Patch(':id/questions/:questionId')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Edita una pregunta dentro de la evaluación' })
  updateQuestion(
    @Param('id') id: string,
    @Param('questionId') questionId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(onlineAssessmentQuestionUpsertSchema, body);
    return this.assessmentsService.addOrUpdateQuestion(id, dto, actor, extractMeta(req), questionId);
  }

  @Delete(':id/questions/:questionId')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Elimina una pregunta de la evaluación y recalcula puntaje total' })
  deleteQuestion(
    @Param('id') id: string,
    @Param('questionId') questionId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.assessmentsService.deleteQuestion(id, questionId, actor);
  }

  @Post(':id/questions/attach-bank')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Importa preguntas seleccionadas o aleatorias desde el Banco de Preguntas' })
  attachFromBank(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(onlineAssessmentAttachBankSchema, body);
    return this.assessmentsService.attachFromBank(id, dto, actor);
  }

  @Post(':id/questions/equalize-points')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Reparte el puntaje total equitativamente entre todas las preguntas' })
  equalizePoints(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(onlineAssessmentEqualizePointsSchema, body ?? {});
    return this.assessmentsService.equalizePoints(id, dto, actor);
  }

  @Post(':id/publish')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Publica la evaluación para que los estudiantes puedan presentarla' })
  publish(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.assessmentsService.changeStatus(id, 'PUBLISHED', actor, extractMeta(req));
  }

  @Post(':id/close')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Cierra la evaluación impidiendo nuevos intentos' })
  close(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.assessmentsService.changeStatus(id, 'CLOSED', actor, extractMeta(req));
  }

  @Post(':id/preview-simulate')
  @RequirePermissions('assessments:read')
  @ApiOperation({ summary: 'Simulador "Probar como Estudiante" sin guardar en base de datos' })
  simulatePreview(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(studentAttemptSubmitSchema, body ?? {});
    return this.assessmentsService.simulatePreview(id, dto.answers ?? [], actor);
  }

  @Get(':id/results')
  @RequirePermissions('assessments:read')
  @ApiOperation({ summary: 'Obtiene resultados del grupo, intentos pendientes y estadísticas por pregunta' })
  getResults(@Param('id') id: string, @CurrentUser() actor: TenantAccessJwtPayload) {
    return this.assessmentsService.getAssessmentResults(id, actor);
  }

  @Get('attempts/:attemptId/review')
  @RequirePermissions('assessments:read')
  @ApiOperation({ summary: 'Obtiene el detalle completo de un intento estudiantil para revisión docente' })
  getAttemptReview(
    @Param('attemptId') attemptId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.assessmentsService.getAttemptForReview(attemptId, actor);
  }

  @Patch('attempts/:attemptId/grade')
  @RequirePermissions('assessments:manage')
  @ApiOperation({
    summary: 'Califica preguntas abiertas de un intento y sincroniza automáticamente la nota hacia la planilla 5D',
  })
  manualGrade(
    @Param('attemptId') attemptId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(manualGradeAttemptSchema, body);
    return this.assessmentsService.manualGradeAttempt(attemptId, dto, actor, extractMeta(req));
  }

  @Post(':id/sync-gradebook')
  @RequirePermissions('assessments:manage')
  @ApiOperation({ summary: 'Sincroniza masivamente las calificaciones de la evaluación hacia la planilla 5D' })
  syncAll(@Param('id') id: string, @CurrentUser() actor: TenantAccessJwtPayload) {
    return this.assessmentsService.syncAllToGradebook(id, actor);
  }
}
