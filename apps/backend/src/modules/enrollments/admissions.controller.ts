import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ENROLLMENT_STATUSES, ErrorCode } from '@cincod/shared-types';
import {
  inscriptionCreateSchema,
  inscriptionUpdateGroupSchema,
  publicAdmissionsConfigUpdateSchema,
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
import { EnrollmentsService } from './enrollments.service';

function extractMeta(req: AuthenticatedTenantRequest) {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Inscripciones y Admisiones (Módulo admissions — ABAC-08)')
@ApiBearerAuth()
@Controller('admissions')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('admissions')
export class AdmissionsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Get('inscriptions')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Lista inscripciones/matrículas en admisiones filtrables por estado (predeterminado INSCRITO; admite ALL o cualquier código de est_estados_matricula), año, sede, jornada, grado, grupo, condición (Nuevo/Antiguo), origen y búsqueda',
  })
  listInscriptions(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('studentCondition') studentCondition: string | undefined,
    @Query('originType') originType: string | undefined,
    @Query('missingGuardian') missingGuardian: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    const normalizedStatus = status?.trim().toUpperCase();
    let effectiveStatus: string | undefined = 'INSCRITO';
    if (normalizedStatus === 'ALL') {
      effectiveStatus = undefined;
    } else if (normalizedStatus) {
      if (!(ENROLLMENT_STATUSES as readonly string[]).includes(normalizedStatus)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          `Estado de matrícula inválido: "${status}".`,
          HttpStatus.BAD_REQUEST,
        );
      }
      effectiveStatus = normalizedStatus;
    }

    return this.enrollmentsService.listEnrollments(
      {
        academicYearId,
        campusId,
        shiftId,
        gradeLevelId,
        academicGroupId,
        status: effectiveStatus,
        studentCondition,
        originType,
        missingGuardian: missingGuardian === 'true',
        search,
      },
      actor,
    );
  }

  @Post('inscriptions')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Registra una inscripción interna en 3 pasos (Oferta → Datos básicos estudiante → Acudiente opcional) con estado inicial INSCRITO (por defecto) o MATRICULADO (formalización inmediata con FOR UPDATE)',
  })
  createInscription(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(inscriptionCreateSchema, body);
    return this.enrollmentsService.createInscription(dto, actor, extractMeta(req));
  }

  @Patch('inscriptions/:id/group')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary: 'Asigna o corrige el grupo académico activo de una inscripción pendiente antes de formalizar',
  })
  updateInscriptionGroup(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(inscriptionUpdateGroupSchema, body);
    return this.enrollmentsService.updateInscriptionGroup(id, dto, actor, extractMeta(req));
  }

  @Get('public-config')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Consulta la configuración institucional de inscripciones públicas (calendario, verificación OTP, oferta permitida, política de cupos y campos del formulario)',
  })
  getPublicAdmissionsConfig() {
    return this.enrollmentsService.getPublicAdmissionsConfigWorkspace();
  }

  @Patch('public-config')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Actualiza la configuración institucional de inscripciones en línea (calendario, OTP opcional, oferta permitida, cupos y campos requeridos)',
  })
  updatePublicAdmissionsConfig(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(publicAdmissionsConfigUpdateSchema, body);
    return this.enrollmentsService.updatePublicAdmissionsConfig(dto, actor, extractMeta(req));
  }

  @Delete('inscriptions/:id')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Cancela una inscripción o matrícula sin notas/asistencias (INSCRITO / MATRICULADO → CANCELADO), liberando cupo bajo FOR UPDATE cuando aplica',
  })
  cancelInscription(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.cancelInscription(id, actor, extractMeta(req));
  }
}
