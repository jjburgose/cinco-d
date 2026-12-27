import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCode } from '@cincod/shared-types';
import {
  studentActivitySubmissionUpsertSchema,
  studentAttemptAnswerSaveSchema,
  studentAttemptSubmitSchema,
} from '@cincod/shared-validation';
import { DomainException } from '../../core/exceptions/domain.exception';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  ModuleEnabledGuard,
  PermissionsGuard,
  RequireModule,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { StudentPortalService } from './student-portal.service';

@ApiTags('Portal Estudiante — Actividades y Evaluaciones en Línea (Fase 5C-2)')
@ApiBearerAuth()
@Controller('student-portal')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('grades_5d')
export class StudentPortalController {
  constructor(private readonly studentPortalService: StudentPortalService) {}

  @Get('activities')
  @RequirePermissions('assessments:read')
  @ApiOperation({
    summary:
      'Lista actividades normativas, entregas y evaluaciones en línea del estudiante matriculado (ABAC-10)',
  })
  getActivities(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('studentId') studentId?: string,
  ) {
    return this.studentPortalService.getActivitiesBoard(
      { academicPeriodId, subjectId, studentId },
      actor,
    );
  }

  @Post('activities/:activityId/submission-file')
  @RequirePermissions('assessments:take')
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Sube archivo evidencia (PDF/imagen) para una entrega digital estudiantil' })
  uploadSubmissionFile(
    @Param('activityId') activityId: string,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string } | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    if (!file) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe seleccionar un archivo PDF o imagen (PNG/JPEG/WEBP).',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.studentPortalService.uploadSubmissionFile(activityId, file, actor);
  }

  @Post('activities/:activityId/submission')
  @RequirePermissions('assessments:take')
  @ApiOperation({ summary: 'Guarda o envía la entrega digital del estudiante para una actividad' })
  submitWork(
    @Param('activityId') activityId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(studentActivitySubmissionUpsertSchema, body);
    return this.studentPortalService.submitActivityWork(activityId, dto, actor);
  }

  @Post('assessments/:assessmentId/attempts/start')
  @RequirePermissions('assessments:take')
  @ApiOperation({
    summary:
      'Inicia o retoma un intento de evaluación en línea (sin enviar claves de respuesta; aplica tiempo extra PIAR)',
  })
  startAttempt(
    @Param('assessmentId') assessmentId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.studentPortalService.startOrResumeAttempt(assessmentId, actor);
  }

  @Get('attempts/:attemptId')
  @RequirePermissions('assessments:read')
  @ApiOperation({ summary: 'Consulta el estado o resultados permitidos de un intento propio' })
  getAttempt(@Param('attemptId') attemptId: string, @CurrentUser() actor: TenantAccessJwtPayload) {
    return this.studentPortalService.getAttempt(attemptId, actor);
  }

  @Patch('attempts/:attemptId/answers')
  @RequirePermissions('assessments:take')
  @ApiOperation({ summary: 'Autoguarda en servidor la respuesta de una pregunta durante un intento activo' })
  saveAnswer(
    @Param('attemptId') attemptId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(studentAttemptAnswerSaveSchema, body);
    return this.studentPortalService.saveAnswerAutosave(attemptId, dto, actor);
  }

  @Post('attempts/:attemptId/submit')
  @RequirePermissions('assessments:take')
  @ApiOperation({
    summary:
      'Finaliza el intento, autocalifica en servidor y sincroniza automáticamente la nota hacia la planilla 5D',
  })
  submitAttempt(
    @Param('attemptId') attemptId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(studentAttemptSubmitSchema, body ?? {});
    return this.studentPortalService.submitAttempt(attemptId, dto, actor);
  }
}
