import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  certificateEmitSchema,
  generateDocumentSchema,
  revokeDocumentSchema,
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
import { CertificateTemplatesService } from './certificate-templates.service';
import { DocumentsPdfService } from './documents-pdf.service';

@ApiTags('Documentos PDF + Verificación QR (Fase 6)')
@ApiBearerAuth()
@Controller('documents')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class DocumentsPdfController {
  constructor(
    private readonly documentsPdfService: DocumentsPdfService,
    private readonly certificateTemplatesService: CertificateTemplatesService,
  ) {}

  @Get('workspace')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Contexto de trabajo documental (años, periodos, grupos SIMAT, asignaturas, paquete activo y estado de firmas)',
  })
  getWorkspace(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.documentsPdfService.getWorkspace(actor);
  }

  @Get('students')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Lista matrículas filtrables por año, grupo o texto para emisión de boletines individuales, certificados y fichas',
  })
  listStudentsForPicker(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('academicPeriodId') academicPeriodId: string | undefined,
    @Query('search') search: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.documentsPdfService.listEnrollmentsForDocumentPicker(
      { academicYearId, academicGroupId, academicPeriodId, search },
      actor,
    );
  }

  @Post('generate')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Genera un PDF real (Ficha Matrícula, Boletín 5D, Certificado QR o Planilla), almacena SHA-256 en doc_archivos y registra en doc_emitidos',
  })
  generateDocument(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(generateDocumentSchema, body);
    const forwardedHost =
      (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
      (typeof req.headers.host === 'string' && req.headers.host) ||
      undefined;
    const forwardedProto =
      (typeof req.headers['x-forwarded-proto'] === 'string' && req.headers['x-forwarded-proto']) ||
      req.protocol ||
      undefined;

    return this.documentsPdfService.generateDocument(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      forwardedHost,
      forwardedProto,
    });
  }

  @Get('certificates/student-search')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Búsqueda en vivo de hasta 10 estudiantes por nombres, apellidos o identificación en todos los años lectivos',
  })
  searchStudentsForCertificates(
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
  ) {
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 10;
    return this.certificateTemplatesService.searchStudentsForCertificates(q, parsedLimit);
  }

  @Get('certificates/student-lookup')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Consulta un estudiante (por studentId o número de identificación) y evalúa la elegibilidad de cada matrícula para el certificado seleccionado',
  })
  lookupStudentForCertificates(
    @Query('studentId') studentId: string | undefined,
    @Query('documentNumber') documentNumber: string | undefined,
    @Query('certificateCode') certificateCode: string | undefined,
    @Query('previousYearsFilter') previousYearsFilter: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.certificateTemplatesService.lookupStudentForCertificates(
      { studentId, documentNumber, certificateCode, previousYearsFilter },
      actor,
    );
  }

  @Post('certificates/emit')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary:
      'Emite certificados oficiales (individual o por lote) usando plantillas editables de cfg_certificados_plantillas con consecutivo anual, QR y SHA-256',
  })
  emitCertificates(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(certificateEmitSchema, body);
    const forwardedHost =
      (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
      (typeof req.headers.host === 'string' && req.headers.host) ||
      undefined;
    const forwardedProto =
      (typeof req.headers['x-forwarded-proto'] === 'string' && req.headers['x-forwarded-proto']) ||
      req.protocol ||
      undefined;

    return this.certificateTemplatesService.emitCertificates(dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      forwardedHost,
      forwardedProto,
    });
  }

  @Get('issued')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary: 'Consulta historial de documentos emitidos (doc_emitidos) respetando ABAC-01 y ABAC-04',
  })
  listIssued(
    @Query('documentKind') documentKind: string | undefined,
    @Query('academicYearCode') academicYearCode: string | undefined,
    @Query('status') status: string | undefined,
    @Query('studentId') studentId: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.documentsPdfService.listIssuedDocuments(
      { documentKind, academicYearCode, status, studentId },
      actor,
    );
  }

  @Get(':id/download')
  @ApiOperation({
    summary:
      'Descarga o previsualiza (?inline=1) el binario PDF oficial verificando su checksum SHA-256',
  })
  async downloadDocument(
    @Param('id') id: string,
    @Query('inline') inlineQuery: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Res() res: Response,
  ) {
    const { buffer, filename, verificationCode, sha256Checksum } =
      await this.documentsPdfService.getIssuedDocumentBinary(id, actor);

    const disposition = inlineQuery === '1' || inlineQuery === 'true' ? 'inline' : 'attachment';
    const safeFilename = filename.replace(/["\r\n]/g, '');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Document-Verification-Code', verificationCode);
    res.setHeader('X-Document-Sha256', sha256Checksum);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }

  @Patch(':id/revoke')
  @RequirePermissions('documents:generate')
  @ApiOperation({
    summary: 'Anula/revoca un documento oficial emitido para que el QR informe estado REVOKED',
  })
  revokeDocument(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(revokeDocumentSchema, body);
    return this.documentsPdfService.revokeIssuedDocument(id, dto, actor, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }
}
