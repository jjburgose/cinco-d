import { Body, Controller, Get, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { emailOtpVerifySchema, publicRegisterSchema } from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest } from '../rbac/auth.types';
import { PublicRegistrationService } from './public-registration.service';

@ApiTags('Registro Público Configurable')
@Controller('public/register')
@UseGuards(TenantRequiredGuard)
export class PublicRegistrationController {
  constructor(private readonly service: PublicRegistrationService) {}

  @Post()
  @ApiOperation({ summary: 'Registra una cuenta pública si cfg_acceso.allow_public_registration está activo' })
  async register(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(publicRegisterSchema, body);
    return this.service.register(dto, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Post('verify-otp')
  @ApiOperation({ summary: 'Activa cuenta automáticamente en modo EMAIL_OTP_AUTO validando OTP' })
  async verifyOtp(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(emailOtpVerifySchema, body);
    return this.service.verifyRegistrationOtp(dto.email, dto.code, {
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
  }

  @Get('receipt/:requestId/pdf')
  @ApiOperation({
    summary:
      'Descarga el comprobante oficial en PDF de una inscripción pública validando el token criptográfico emitido al radicar',
  })
  async downloadReceiptPdf(
    @Param('requestId') requestId: string,
    @Query('token') token: string | undefined,
    @Res() res: Response,
  ) {
    const { buffer, filename, radicadoCode } = await this.service.generatePublicReceiptPdf(
      requestId,
      token,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Document-Verification-Code', radicadoCode);
    res.end(buffer);
  }
}
