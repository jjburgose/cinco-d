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
import { guardianCreateSchema, guardianUpdateSchema } from '@cincod/shared-validation';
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

@ApiTags('Acudientes y Familias (SIMAT / SIMPADE — Fase 4)')
@ApiBearerAuth()
@Controller('guardians')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class GuardiansController {
  constructor(private readonly enrollmentsService: EnrollmentsService) {}

  @Get()
  @RequirePermissions('students:read')
  @ApiOperation({ summary: 'Lista acudientes registrados y sus estudiantes vinculados' })
  listGuardians(@Query('search') search: string | undefined) {
    return this.enrollmentsService.listGuardians(search);
  }

  @Post()
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Crea un acudiente (incluye escolaridad y ocupación para SIMPADE)' })
  createGuardian(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(guardianCreateSchema, body);
    return this.enrollmentsService.createGuardian(dto, actor, extractMeta(req));
  }

  @Patch(':id')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Actualiza los datos de un acudiente' })
  updateGuardian(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(guardianUpdateSchema, body);
    return this.enrollmentsService.updateGuardian(id, dto, actor, extractMeta(req));
  }

  @Delete(':id')
  @RequirePermissions('students:write')
  @ApiOperation({ summary: 'Archiva un acudiente sin estudiantes vinculados' })
  deleteGuardian(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.enrollmentsService.deleteGuardian(id, actor, extractMeta(req));
  }
}
