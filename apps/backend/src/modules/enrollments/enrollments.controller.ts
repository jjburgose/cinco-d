import {
  Body,
  Controller,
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
  enrollmentCreateSchema,
  enrollmentFormalizeSchema,
  enrollmentTransferSchema,
  enrollmentUpdateSchema,
  enrollmentWithdrawSchema,
  simpadeProfileUpsertSchema,
  withdrawalCauseCreateSchema,
  withdrawalCauseUpdateSchema,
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
  // MATRÍCULAS (est_matriculas) Y PERFIL SIMPADE (est_perfiles_simpade)
  // ---------------------------------------------------------------------------

  @Get()
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista matrículas filtrables por año, sede, jornada, grado, grupo, estado, riesgo SIMPADE o alerta sin acudiente',
  })
  listEnrollments(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('status') status: string | undefined,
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
      'Formaliza una inscripción (INSCRITO → MATRICULADO) validando cupo bajo FOR UPDATE y aplicando acudiente/SIMAT/SIMPADE',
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
