import { Body, Controller, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { transferGradesSaveSchema } from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { TransferGradesService } from './transfer-grades.service';

function extractMeta(req: AuthenticatedTenantRequest) {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Traslados, Vigencia por Periodo y Homologación de Notas')
@ApiBearerAuth()
@Controller('enrollments/transfers')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class TransferGradesController {
  constructor(private readonly transferGradesService: TransferGradesService) {}

  @Get('workspace')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary: 'Catálogos de años, periodos, sedes, grados, grupos y escala para Traslados y Notas por Periodo',
  })
  getWorkspace(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.transferGradesService.getWorkspace(actor);
  }

  @Get()
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary: 'Lista la bandeja de estudiantes trasladados o con periodos desmarcados en el año lectivo',
  })
  listInbox(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('transferGradesStatus') transferGradesStatus: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.transferGradesService.listTransferInbox(
      { academicYearId, campusId, gradeLevelId, academicGroupId, transferGradesStatus, search },
      actor,
    );
  }

  @Get('search')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Busca cualquier matrícula del colegio por documento o nombre (incluso si se olvidó marcarla como traslado)',
  })
  searchEnrollments(
    @Query('search') search: string | undefined,
    @Query('academicYearId') academicYearId: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.transferGradesService.searchEnrollments({ search, academicYearId }, actor);
  }

  @Get(':enrollmentId/matrix')
  @RequirePermissions('enrollments:read')
  @ApiOperation({
    summary:
      'Obtiene la matriz de periodos chequeados/desmarcados y asignaturas con notas homologadas y definitivas',
  })
  getMatrix(
    @Param('enrollmentId') enrollmentId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.transferGradesService.getEnrollmentTransferMatrix(enrollmentId, actor);
  }

  @Put(':enrollmentId/matrix')
  @RequirePermissions('enrollments:manage')
  @ApiOperation({
    summary:
      'Actualiza vigencia por periodo (P1..Pn), observaciones y guarda notas homologadas recalculando definitivas',
  })
  saveMatrix(
    @Param('enrollmentId') enrollmentId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(transferGradesSaveSchema, body);
    return this.transferGradesService.saveEnrollmentTransferMatrix(
      enrollmentId,
      dto,
      actor,
      extractMeta(req),
    );
  }
}
