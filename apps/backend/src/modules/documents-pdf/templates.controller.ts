import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  applyTemplatePackagePresetSchema,
  documentBaseConfigUpdateSchema,
  documentTemplateConfigUpsertSchema,
  documentTemplatePreviewSchema,
  formatsMatrixUpdateSchema,
  templateSelectionUpdateSchema,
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
import { DocumentsPdfService } from './documents-pdf.service';
import { TemplateStudioService } from './template-studio.service';

@ApiTags('Paquetes y Centro de Diseño de Plantillas Documentales (HTML/CSS → PDF)')
@ApiBearerAuth()
@Controller('templates')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class TemplatesController {
  constructor(
    private readonly documentsPdfService: DocumentsPdfService,
    private readonly templateStudioService: TemplateStudioService,
  ) {}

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
      'Actualiza el paquete de plantillas PDF seleccionado y sus preferencias institucionales (compatibilidad Fase 6)',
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

  // ---------------------------------------------------------------------------
  // BLOQUE 2: CENTRO DE DISEÑO DOCUMENTAL MODULAR (4 CAPAS)
  // ---------------------------------------------------------------------------

  @Get('studio')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Retorna el Centro de Diseño Documental completo: encabezado/pie compartidos, diseños disponibles (nativos y exclusivos), configuraciones por informe/nivel y banco de firmantes',
  })
  getStudio() {
    return this.templateStudioService.getTemplateStudio();
  }

  @Put('base-config')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary:
      'Actualiza la identidad documental compartida del colegio (encabezado/pie predeterminados, logos y metadatos)',
  })
  updateBaseConfig(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(documentBaseConfigUpdateSchema, body);
    return this.templateStudioService.updateBaseConfig(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Post('base-config/assets')
  @RequirePermissions('templates:select')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Sube el segundo escudo (SECONDARY_LOGO) o la imagen de membrete oficial (HEADER_BANNER)',
  })
  uploadBaseAsset(
    @Query('kind') kindQuery: string | undefined,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const assetKind = kindQuery === 'SECONDARY_LOGO' ? 'SECONDARY_LOGO' : 'HEADER_BANNER';
    return this.templateStudioService.uploadBaseAsset(assetKind, file, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Put('formats-matrix')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary:
      'Guarda de forma atómica la asignación rápida de Formatos (boletines por nivel, informe final, certificado unificado, ficha, planillas y opciones visuales)',
  })
  updateFormatsMatrix(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(formatsMatrixUpdateSchema, body);
    return this.templateStudioService.updateFormatsMatrix(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Put('documents')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary:
      'Crea o actualiza la configuración independiente de diseño, encabezado/pie, firmas y contenido de un informe (general ALL o por nivel educativo)',
  })
  upsertDocumentConfig(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(documentTemplateConfigUpsertSchema, body);
    return this.templateStudioService.upsertDocumentConfig(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Delete('documents/:id')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary: 'Elimina una variante específica por nivel educativo de un informe',
  })
  deleteDocumentConfig(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.templateStudioService.deleteDocumentConfig(id, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Post('apply-package')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary: 'Aplica un paquete habilitado como preset rápido sobre la identidad documental del colegio',
  })
  applyPackagePreset(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(applyTemplatePackagePresetSchema, body);
    return this.templateStudioService.applyPackagePreset(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Post('preview')
  @RequirePermissions('templates:select')
  @ApiOperation({
    summary:
      'Genera un PDF real de vista previa con datos de muestra (sin guardar en doc_emitidos ni doc_archivos)',
  })
  async previewTemplate(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Res() res: Response,
  ) {
    const dto = parseWithZod(documentTemplatePreviewSchema, body);
    const { buffer, filename } = await this.templateStudioService.renderSamplePreviewPdf(
      dto,
      actor,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  }
}
