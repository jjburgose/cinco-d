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
  studentCreateSchema,
  studentGuardianLinkSchema,
  studentUpdateSchema,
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

function extractMeta(req: AuthenticatedTenantRequest) {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Estudiantes — Ficha Integral SIMAT / Decreto 1421 (Fase 4)')
@ApiBearerAuth()
@Controller('students')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class StudentsController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Get()
  @RequirePermissions('students:read')
  @ApiOperation({ summary: 'Lista estudiantes con acudientes, última matrícula y completitud SIMAT' })
  listStudents(@Query('search') search: string | undefined) {
    return this.enrollmentsService.listStudents(search);
  }

  @Get('lookup')
  @RequirePermissions('students:read')
  @ApiOperation({ summary: 'Busca un estudiante por tipo y número de documento para reutilizar ficha sin duplicados' })
  lookupStudent(
    @Query('documentType') documentType: string | undefined,
    @Query('documentNumber') documentNumber: string | undefined,
  ) {
    return this.enrollmentsService.lookupStudentByDocument(documentType ?? '', documentNumber ?? '');
  }

  @Get(':id')
  @RequirePermissions('students:read')
  @ApiOperation({ summary: 'Obtiene la ficha integral completa de un estudiante' })
  getStudent(@Param('id') id: string) {
    return this.enrollmentsService.getStudentById(id);
  }

  @Post()
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Crea un estudiante con ficha integral SIMAT/Decreto 1421' })
  createStudent(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(studentCreateSchema, body);
    return this.enrollmentsService.createStudent(dto, actor, extractMeta(req));
  }

  @Patch(':id')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Actualiza los datos de un estudiante' })
  updateStudent(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(studentUpdateSchema, body);
    return this.enrollmentsService.updateStudent(id, dto, actor, extractMeta(req));
  }

  @Delete(':id')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Archiva un estudiante sin matrícula activa' })
  deleteStudent(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.deleteStudent(id, actor, extractMeta(req));
  }

  @Post(':id/guardians')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Vincula un acudiente al estudiante (con actualización de contacto y gestión atómica de acudiente principal)' })
  linkGuardian(
    @Param('id') studentId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(studentGuardianLinkSchema, body);
    return this.enrollmentsService.linkGuardianToStudent(studentId, dto, actor, extractMeta(req));
  }

  @Patch(':id/guardians/:guardianId/primary')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Designa atómicamente a un acudiente vinculado como único acudiente principal del estudiante' })
  setPrimaryGuardian(
    @Param('id') studentId: string,
    @Param('guardianId') guardianId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.setPrimaryGuardian(studentId, guardianId, actor, extractMeta(req));
  }

  @Delete(':id/guardians/:guardianId')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Desvincula un acudiente del estudiante' })
  unlinkGuardian(
    @Param('id') studentId: string,
    @Param('guardianId') guardianId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.unlinkGuardianFromStudent(
      studentId,
      guardianId,
      actor,
      extractMeta(req),
    );
  }
}
