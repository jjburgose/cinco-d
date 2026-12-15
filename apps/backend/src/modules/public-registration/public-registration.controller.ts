import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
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
}
