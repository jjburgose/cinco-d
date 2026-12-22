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
import { z } from 'zod';
import {
  enrollmentBulkFormalizeSchema,
  enrollmentContinuityBatchSchema,
  enrollmentCreateSchema,
  enrollmentFormalizeSchema,
  enrollmentQuickGuardianSchema,
  enrollmentRequirementCreateSchema,
  enrollmentRequirementsCheckUpsertSchema,
  enrollmentRequirementUpdateSchema,
  enrollmentStatusCatalogUpdateSchema,
  enrollmentTransferSchema,
  enrollmentUpdateSchema,
  enrollmentWithdrawSchema,
  promotionExecuteBatchSchema,
  simpadeProfileUpsertSchema,
  withdrawalCauseCreateSchema,
  withdrawalCauseUpdateSchema,
  yearEndPromotionBatchSchema,
} from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { EnrollmentsService } from './enrollments.service';

const sensitiveReadSchema = z.object({
  justification: z
    .string()
    .trim()
    .min(10, 'Debes indicar una justificación de al menos 10 caracteres (auditoría ABAC-06)')
    .max(255),
});

function extractMeta(req: AuthenticatedTenantRequest) {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Matrículas y Prevención SIMPADE (Fase 4 — FOR UPDATE)')
@ApiBearerAuth()
@Controller('enrollments')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class EnrollmentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  // ---------------------------------------------------------------------------
  // CATÁLOGO DE ESTADOS DE MATRÍCULA (est_estados_matricula)
  // ---------------------------------------------------------------------------

  @Get('statuses')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista el catálogo oficial de estados de matrícula (id 1..8, descripción, texto de certificado y estado activo Y/N)',
  })
  listEnrollmentStatuses() {
    return this.enrollmentsService.listEnrollmentStatuses();
  }

  @Patch('statuses/:id')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary: 'Actualiza la configuración de un estado de matrícula (texto de certificado o estado activo Y/N)',
  })
  updateEnrollmentStatusCatalog(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentStatusCatalogUpdateSchema, body);
    return this.enrollmentsService.updateEnrollmentStatusCatalog(
      Number(id),
      dto,
      actor,
      extractMeta(req),
    );
  }

  // ---------------------------------------------------------------------------
  // CATÁLOGO DE REQUISITOS DE MATRÍCULA (est_requisitos_matricula)
  // ---------------------------------------------------------------------------

  @Get('requirements')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista los requisitos de matrícula configurados por nivel educativo (Preescolar, Básica Primaria, Secundaria, Media, CLEI, No Aplica/Extranjeros, Todos)',
  })
  listEnrollmentRequirements(
    @Query('educationLevel') educationLevel: string | undefined,
    @Query('onlyActive') onlyActive: string | undefined,
  ) {
    return this.enrollmentsService.listEnrollmentRequirements({
      educationLevel,
      onlyActive: onlyActive === 'true',
    });
  }

  @Post('requirements')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Crea un requisito de matrícula para un nivel educativo' })
  createEnrollmentRequirement(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentRequirementCreateSchema, body);
    return this.enrollmentsService.createEnrollmentRequirement(dto, actor, extractMeta(req));
  }

  @Post('requirements/seed-defaults')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Carga los requisitos base sugeridos (Preescolar, Básica Primaria y No Aplica/Extranjeros) sin duplicar existentes',
  })
  seedDefaultEnrollmentRequirements(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.seedDefaultEnrollmentRequirements(actor, extractMeta(req));
  }

  @Patch('requirements/:reqId')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Actualiza un requisito de matrícula existente' })
  updateEnrollmentRequirement(
    @Param('reqId') reqId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentRequirementUpdateSchema, body);
    return this.enrollmentsService.updateEnrollmentRequirement(reqId, dto, actor, extractMeta(req));
  }

  @Delete('requirements/:reqId')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Elimina lógicamente un requisito de matrícula del catálogo' })
  deleteEnrollmentRequirement(
    @Param('reqId') reqId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.deleteEnrollmentRequirement(reqId, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // CATÁLOGO DE CAUSAS DE RETIRO SIMPADE (est_causas_retiro_simpade)
  // (Rutas estáticas primero para evitar colisión con :id)
  // ---------------------------------------------------------------------------

  @Get('withdrawal-causes')
  @RequirePermissions('enrollments:read')
  @ApiOperation({ summary: 'Lista el catálogo oficial de causas de retiro SIMPADE' })
  listWithdrawalCauses() {
    return this.enrollmentsService.listWithdrawalCauses();
  }

  @Post('withdrawal-causes')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Crea una causa de retiro SIMPADE adicional' })
  createWithdrawalCause(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(withdrawalCauseCreateSchema, body);
    return this.enrollmentsService.createWithdrawalCause(dto, actor, extractMeta(req));
  }

  @Patch('withdrawal-causes/:id')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Actualiza una causa de retiro SIMPADE' })
  updateWithdrawalCause(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(withdrawalCauseUpdateSchema, body);
    return this.enrollmentsService.updateWithdrawalCause(id, dto, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // PROMOCIÓN Y REPROBACIÓN UNIFICADA (AÑO VIGENTE -> AÑO EN INSCRIPCIÓN)
  // ---------------------------------------------------------------------------

  @Get('promotion-workspace')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Consulta el espacio unificado de Promoción y Reprobación: valida precondición Año VIGENTE → Año INSCRIPCIÓN, aplica la regla institucional configurada y bloquea estudiantes sin notas',
  })
  getPromotionWorkspace(
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('filterMode') filterMode: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.enrollmentsService.getPromotionWorkspace(
      {
        campusId,
        shiftId,
        gradeLevelId,
        academicGroupId,
        filterMode,
        search,
      },
      actor,
    );
  }

  @Post('promotion-execute')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Ejecuta en lote el proceso unificado de Promoción y Reprobación: actualiza el año VIGENTE (PROMOVIDO/REPROBADO/GRADUADO bajo FOR UPDATE), bloquea estudiantes sin notas y crea/actualiza INSCRITO (Antiguo) en el año INSCRIPCIÓN',
  })
  executePromotionBatch(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(promotionExecuteBatchSchema, body);
    return this.enrollmentsService.executePromotionBatch(dto, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // CONTINUIDAD / PROMOCIÓN AÑO ANTERIOR Y FORMALIZACIÓN MASIVA
  // (Rutas estáticas antes de :id)
  // ---------------------------------------------------------------------------

  @Get('year-end-candidates')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista estudiantes de un año lectivo para cierre/promoción masiva con sugerencia automática basada en definitivas 5D y último grado del ciclo',
  })
  getYearEndPromotionCandidates(
    @Query('academicYearId') academicYearId: string,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('statusFilter') statusFilter: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.enrollmentsService.getYearEndPromotionCandidates(
      {
        academicYearId,
        campusId,
        shiftId,
        gradeLevelId,
        academicGroupId,
        statusFilter,
        search,
      },
      actor,
    );
  }

  @Post('year-end-promotion')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Aplica en lote el cierre académico (PROMOVIDO, REPROBADO o GRADUADO) actualizando cupos atómicamente bajo FOR UPDATE',
  })
  applyYearEndPromotionBatch(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(yearEndPromotionBatchSchema, body);
    return this.enrollmentsService.applyYearEndPromotionBatch(dto, actor, extractMeta(req));
  }

  @Get('continuity-candidates')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista candidatos del año origen en estado PROMOVIDO o REPROBADO (y opcionalmente MATRICULADO en modo pre-promoción) con grado y grupo destino sugeridos',
  })
  getContinuityCandidates(
    @Query('sourceAcademicYearId') sourceAcademicYearId: string,
    @Query('targetAcademicYearId') targetAcademicYearId: string,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('sourceStatus') sourceStatus: string | undefined,
    @Query('includeEnrolled') includeEnrolled: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.enrollmentsService.getContinuityCandidates(
      {
        sourceAcademicYearId,
        targetAcademicYearId,
        campusId,
        shiftId,
        gradeLevelId,
        academicGroupId,
        sourceStatus,
        includeEnrolled: includeEnrolled === 'true',
        search,
      },
      actor,
    );
  }

  @Post('continuity-batch')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Registra en lote estudiantes promovidos o repitentes del año anterior en estado INSCRITO (Antiguos) para el año destino sin descontar cupo definitivo',
  })
  createContinuityBatch(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentContinuityBatchSchema, body);
    return this.enrollmentsService.createContinuityInscriptionsBatch(dto, actor, extractMeta(req));
  }

  @Post('bulk-formalize')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Formaliza matrículas en lote (INSCRITO → MATRICULADO) bajo SELECT ... FOR UPDATE; si especifica grupo destino permite cambiar sede/jornada/grupo bloqueando estrictamente cambios de grado',
  })
  bulkFormalizeEnrollments(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentBulkFormalizeSchema, body);
    return this.enrollmentsService.bulkFormalizeEnrollments(dto, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // MATRÍCULAS (est_matriculas) Y PERFIL SIMPADE (est_perfiles_simpade)
  // ---------------------------------------------------------------------------

  @Get()
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista matrículas filtrables por año, sede, jornada, grado, grupo, estado, condición Nuevo/Antiguo, origen, riesgo SIMPADE o alerta sin acudiente',
  })
  listEnrollments(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('studentCondition') studentCondition: string | undefined,
    @Query('originType') originType: string | undefined,
    @Query('riskLevel') riskLevel: string | undefined,
    @Query('missingGuardian') missingGuardian: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.enrollmentsService.listEnrollments(
      {
        academicYearId,
        academicGroupId,
        campusId,
        shiftId,
        gradeLevelId,
        status,
        studentCondition,
        originType,
        riskLevel,
        missingGuardian: missingGuardian === 'true',
        search,
      },
      actor,
    );
  }

  @Post()
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Crea una matrícula (directa o con estudiante existente) controlando cupos atómicamente con SELECT ... FOR UPDATE sobre aca_grupos',
  })
  createEnrollment(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentCreateSchema, body);
    return this.enrollmentsService.createEnrollment(dto, actor, extractMeta(req));
  }

  @Post(':id/formalize')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Formaliza una inscripción (INSCRITO → MATRICULADO) validando cupo bajo FOR UPDATE, unificando prefijo MAT- y aplicando acudiente/SIMAT/SIMPADE',
  })
  formalizeEnrollment(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentFormalizeSchema, body ?? {});
    return this.enrollmentsService.formalizeEnrollment(id, dto, actor, extractMeta(req));
  }

  @Get(':id/requirements')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Obtiene la lista de chequeo de requisitos de matrícula y las observaciones del estudiante (por defecto todos marcados como presentados si no se han desmarcado)',
  })
  getEnrollmentRequirementsChecklist(
    @Param('id') id: string,
    @Query('category') category: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.enrollmentsService.getEnrollmentRequirementsChecklist(id, category, actor);
  }

  @Put(':id/requirements')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Guarda el estado de requisitos presentados/pendientes (checks) y las observaciones de la matrícula',
  })
  saveEnrollmentRequirementsChecklist(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentRequirementsCheckUpsertSchema, body);
    return this.enrollmentsService.saveEnrollmentRequirementsChecklist(
      id,
      dto,
      actor,
      extractMeta(req),
    );
  }

  @Post(':id/quick-guardian')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Asigna o vincula un acudiente directamente desde una fila de inscripción o matrícula sin abandonar la lista',
  })
  assignQuickGuardian(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentQuickGuardianSchema, body);
    return this.enrollmentsService.assignQuickGuardianToEnrollment(id, dto, actor, extractMeta(req));
  }

  @Patch(':id')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Actualiza datos y variables SIMAT/SIMPADE de una matrícula' })
  updateEnrollment(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentUpdateSchema, body);
    return this.enrollmentsService.updateEnrollment(id, dto, actor, extractMeta(req));
  }

  @Patch(':id/transfer')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary: 'Traslada atómicamente un estudiante de grupo bloqueando ambos grupos con SELECT ... FOR UPDATE',
  })
  transferEnrollment(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentTransferSchema, body);
    return this.enrollmentsService.transferEnrollmentGroup(id, dto, actor, extractMeta(req));
  }

  @Patch(':id/withdraw')
  @RequirePermissions('enrollments:withdraw')
  @ApiOperation({
    summary: 'Registra retiro oficial (RETIRADO) con causa SIMPADE y libera cupo bajo FOR UPDATE',
  })
  withdrawEnrollment(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(enrollmentWithdrawSchema, body);
    return this.enrollmentsService.withdrawEnrollment(id, dto, actor, extractMeta(req));
  }

  @Put(':id/simpade')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary: 'Crea o actualiza el perfil SIMPADE, recalcula riesgo y cifra factores sensibles con AES-256-GCM',
  })
  upsertSimpadeProfile(
    @Param('id') enrollmentId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(simpadeProfileUpsertSchema, body);
    return this.enrollmentsService.upsertSimpadeProfile(
      enrollmentId,
      dto,
      actor,
      extractMeta(req),
    );
  }

  @Post(':id/simpade/sensitive')
  @RequirePermissions('simpade:read')
  @ApiOperation({
    summary: 'Descifra factores sociofamiliares sensibles SIMPADE con registro obligatorio en aud_datos_sensibles (ABAC-06)',
  })
  readSensitiveSimpade(
    @Param('id') enrollmentId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(sensitiveReadSchema, body);
    return this.enrollmentsService.readSensitiveSimpadeNotes(
      enrollmentId,
      dto.justification,
      actor,
      extractMeta(req),
    );
  }
}
