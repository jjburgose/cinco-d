import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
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
  documentSignatoryCreateSchema,
  documentSignatoryUpdateSchema,
  userSignatureMetadataSchema,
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
import { SignaturesService, type SignatureAuditMeta } from './signatures.service';

function extractAuditMeta(req: AuthenticatedTenantRequest): SignatureAuditMeta {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Gestión Centralizada de Firmas Digitales y Autoridades')
@ApiBearerAuth()
@Controller('signatures')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class SignaturesController {
  constructor(private readonly signaturesService: SignaturesService) {}

  @Get('workspace')
  @RequirePermissions('signatures:manage')
  @ApiOperation({
    summary:
      'Retorna el tablero centralizado de firmas del personal institucional, cobertura del año vigente y firmantes adicionales',
  })
  getWorkspace(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.signaturesService.getWorkspace(actor);
  }

  // ---------------------------------------------------------------------------
  // AUTOGESTIÓN DE FIRMA (DOCENTES, COORDINADORES, DIRECTIVOS Y PERSONAL)
  // ---------------------------------------------------------------------------

  @Get('me')
  @ApiOperation({ summary: 'Consulta el estado de la firma digital del funcionario autenticado' })
  getMySignature(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.signaturesService.getMySignature(actor);
  }

  @Post('me')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Sube o reemplaza la firma digital PNG/WebP/JPEG del funcionario autenticado',
  })
  uploadMySignature(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: Record<string, unknown>,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const meta = parseWithZod(userSignatureMetadataSchema, {
      signatureTitle: body?.signatureTitle ?? undefined,
      signatureSubtitle: body?.signatureSubtitle ?? undefined,
    });
    return this.signaturesService.uploadUserSignature(
      actor.sub,
      file,
      meta,
      actor,
      extractAuditMeta(req),
      true,
    );
  }

  @Patch('me/metadata')
  @ApiOperation({ summary: 'Actualiza cargo/título y subtítulo de firma del funcionario autenticado' })
  updateMySignatureMetadata(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(userSignatureMetadataSchema, body);
    return this.signaturesService.updateUserSignatureMetadata(
      actor.sub,
      dto,
      actor,
      extractAuditMeta(req),
      true,
    );
  }

  @Delete('me')
  @ApiOperation({ summary: 'Elimina la firma digital del funcionario autenticado' })
  deleteMySignature(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.signaturesService.deleteUserSignature(actor.sub, actor, extractAuditMeta(req), true);
  }

  // ---------------------------------------------------------------------------
  // ADMINISTRACIÓN DE FIRMAS DEL PERSONAL (signatures:manage)
  // ---------------------------------------------------------------------------

  @Post('users/:userId')
  @RequirePermissions('signatures:manage')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Carga o reemplaza la firma digital de cualquier funcionario del colegio' })
  uploadUserSignature(
    @Param('userId') userId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: Record<string, unknown>,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const meta = parseWithZod(userSignatureMetadataSchema, {
      signatureTitle: body?.signatureTitle ?? undefined,
      signatureSubtitle: body?.signatureSubtitle ?? undefined,
    });
    return this.signaturesService.uploadUserSignature(
      userId,
      file,
      meta,
      actor,
      extractAuditMeta(req),
      false,
    );
  }

  @Patch('users/:userId/metadata')
  @RequirePermissions('signatures:manage')
  @ApiOperation({ summary: 'Actualiza el cargo y subtítulo de firma de un funcionario' })
  updateUserSignatureMetadata(
    @Param('userId') userId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(userSignatureMetadataSchema, body);
    return this.signaturesService.updateUserSignatureMetadata(
      userId,
      dto,
      actor,
      extractAuditMeta(req),
      false,
    );
  }

  @Delete('users/:userId')
  @RequirePermissions('signatures:manage')
  @ApiOperation({ summary: 'Elimina la firma digital cargada de un funcionario' })
  deleteUserSignature(
    @Param('userId') userId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.signaturesService.deleteUserSignature(
      userId,
      actor,
      extractAuditMeta(req),
      false,
    );
  }

  // ---------------------------------------------------------------------------
  // FIRMANTES ADICIONALES / INSTITUCIONALES (cfg_firmantes_documentos)
  // ---------------------------------------------------------------------------

  @Post('signatories')
  @RequirePermissions('signatures:manage')
  @ApiOperation({ summary: 'Registra un firmante institucional adicional (sin usuario obligatorio)' })
  createSignatory(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(documentSignatoryCreateSchema, body);
    return this.signaturesService.createSignatory(dto, actor, extractAuditMeta(req));
  }

  @Patch('signatories/:id')
  @RequirePermissions('signatures:manage')
  @ApiOperation({ summary: 'Actualiza un firmante institucional adicional' })
  updateSignatory(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(documentSignatoryUpdateSchema, body);
    return this.signaturesService.updateSignatory(id, dto, actor, extractAuditMeta(req));
  }

  @Post('signatories/:id/image')
  @RequirePermissions('signatures:manage')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Carga la imagen de firma para un firmante institucional adicional' })
  uploadSignatoryImage(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.signaturesService.uploadSignatorySignature(id, file, actor, extractAuditMeta(req));
  }

  @Delete('signatories/:id/image')
  @RequirePermissions('signatures:manage')
  @ApiOperation({ summary: 'Elimina la imagen de firma de un firmante institucional adicional' })
  deleteSignatoryImage(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.signaturesService.deleteSignatorySignature(id, actor, extractAuditMeta(req));
  }

  @Delete('signatories/:id')
  @RequirePermissions('signatures:manage')
  @ApiOperation({ summary: 'Elimina un firmante institucional adicional' })
  deleteSignatory(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.signaturesService.deleteSignatory(id, actor, extractAuditMeta(req));
  }

  // ---------------------------------------------------------------------------
  // STREAM BINARIO AUTENTICADO DE FIRMAS (NUNCA PÚBLICO)
  // ---------------------------------------------------------------------------

  @Get('files/:fileId')
  @ApiOperation({ summary: 'Devuelve la imagen binaria de una firma digital (requiere JWT)' })
  async streamSignatureFile(
    @Param('fileId') fileId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Res() res: Response,
  ) {
    const { buffer, mime, filename } = await this.signaturesService.getSignatureFileBuffer(
      fileId,
      actor,
    );
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    res.send(buffer);
  }
}
