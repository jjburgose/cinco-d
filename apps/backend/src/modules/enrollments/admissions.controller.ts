import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { inscriptionCreateSchema } from '@cincod/shared-validation';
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
    summary: 'Lista inscripciones (estado INSCRITO) filtrables por año, sede, jornada, grado, grupo y búsqueda',
  })
  listInscriptions(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('missingGuardian') missingGuardian: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.enrollmentsService.listEnrollments(
      {
        academicYearId,
        campusId,
        shiftId,
        gradeLevelId,
        academicGroupId,
        status: 'INSCRITO',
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
      'Registra una inscripción interna en 3 pasos (Oferta → Datos básicos estudiante → Acudiente opcional) sin descontar cupo final',
  })
  createInscription(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(inscriptionCreateSchema, body);
    return this.enrollmentsService.createInscription(dto, actor, extractMeta(req));
  }

  @Delete('inscriptions/:id')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({ summary: 'Anula una inscripción pendiente (INSCRITO)' })
  cancelInscription(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.cancelInscription(id, actor, extractMeta(req));
  }
}
