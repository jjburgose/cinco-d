import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AttendanceStatus } from '@prisma/client-tenant';
import { ErrorCode } from '@cincod/shared-types';
import {
  attendanceBatchUpsertSchema,
  attendanceExcuseUpdateSchema,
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
import { AttendanceService, type RequestAuditMeta } from './attendance.service';

function extractMeta(req: AuthenticatedTenantRequest): RequestAuditMeta {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Control de Asistencia (Fase 5)')
@ApiBearerAuth()
@Controller('attendance')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get('workspace')
  @RequirePermissions('attendance:read')
  @ApiOperation({
    summary: 'Contexto de grupos, periodos y asignaturas disponibles para asistencia (ABAC-01/04)',
  })
  getWorkspace(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.attendanceService.getWorkspace(actor);
  }

  @Get('sheet')
  @RequirePermissions('attendance:read')
  @ApiOperation({ summary: 'Planilla de toma de asistencia por grupo, periodo, fecha y asignatura opcional' })
  getSheet(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('attendanceDate') attendanceDate?: string,
    @Query('subjectId') subjectId?: string,
  ) {
    if (!academicGroupId || !academicPeriodId || !attendanceDate) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Los parámetros academicGroupId, academicPeriodId y attendanceDate son obligatorios.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.attendanceService.getAttendanceSheet(
      { academicGroupId, academicPeriodId, attendanceDate, subjectId: subjectId || null },
      actor,
    );
  }

  @Put('sheet')
  @RequirePermissions('attendance:write')
  @ApiOperation({
    summary: 'Registra en lote la asistencia del grupo sincronizando faltas en planillas 5D y alertas SIMPADE',
  })
  saveSheet(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(attendanceBatchUpsertSchema, body);
    return this.attendanceService.saveAttendanceBatch(dto, actor, extractMeta(req));
  }

  @Put('bulk')
  @RequirePermissions('attendance:write')
  @ApiOperation({
    summary: 'Alias REST Fase 5A para guardar asistencia en lote sincronizando faltas y alertas en planilla',
  })
  saveBulk(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(attendanceBatchUpsertSchema, body);
    return this.attendanceService.saveAttendanceBatch(dto, actor, extractMeta(req));
  }

  @Get('records')
  @RequirePermissions('attendance:read')
  @ApiOperation({ summary: 'Lista el historial de registros de asistencia con filtros (ABAC-01/04)' })
  listRecords(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('status') status?: AttendanceStatus,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.attendanceService.listRecords(
      { academicGroupId, academicPeriodId, subjectId, status, dateFrom, dateTo },
      actor,
    );
  }

  @Patch('records/:id')
  @RequirePermissions('attendance:write')
  @ApiOperation({ summary: 'Actualiza estado o nota de excusa de un registro de asistencia' })
  updateRecordExcuse(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(attendanceExcuseUpdateSchema, body);
    return this.attendanceService.updateRecordExcuse(id, dto, actor, extractMeta(req));
  }

  @Get('summary')
  @RequirePermissions('attendance:read')
  @ApiOperation({ summary: 'Resumen de tasas de asistencia y alertas de ausentismo por grupo' })
  getSummary(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('academicGroupId') academicGroupId?: string,
    @Query('academicPeriodId') academicPeriodId?: string,
    @Query('subjectId') subjectId?: string,
  ) {
    if (!academicGroupId) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'El parámetro academicGroupId es obligatorio.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.attendanceService.getAttendanceSummary(
      { academicGroupId, academicPeriodId, subjectId },
      actor,
    );
  }
}
