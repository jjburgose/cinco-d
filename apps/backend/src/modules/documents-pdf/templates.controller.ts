import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { templateSelectionUpdateSchema } from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { DocumentsPdfService } from './documents-pdf.service';

@ApiTags('Paquetes de Plantillas Documentales (HTML/CSS → PDF)')
@ApiBearerAuth()
@Controller('templates')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class TemplatesController {
  constructor(private readonly documentsPdfService: DocumentsPdfService) {}

  @Get('selection')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Lista paquetes de plantillas PDF del catálogo maestro (ten_plantillas_habilitadas) y la selección activa del colegio (cfg_plantillas)',
  })
  getSelection() {
    return this.documentsPdfService.getTemplateSelection();
  }

  @Put('selection')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary:
      'Actualiza el paquete de plantillas PDF seleccionado y sus preferencias institucionales (respetando ten_plantillas_habilitadas)',
  })
  updateSelection(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(templateSelectionUpdateSchema, body);
    return this.documentsPdfService.updateTemplateSelection(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }
}
