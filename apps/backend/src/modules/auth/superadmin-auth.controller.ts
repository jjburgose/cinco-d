import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  emailOtpRequestSchema,
  emailOtpVerifySchema,
  loginPasswordSchema,
  passwordSetupSchema,
} from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import type { AuthenticatedTenantRequest, SuperAdminAccessJwtPayload } from '../rbac/auth.types';
import { CurrentSuperAdmin, SuperAdminJwtAuthGuard } from '../rbac/guards';
import { SUPERADMIN_REFRESH_COOKIE, SuperAdminAuthService } from './superadmin-auth.service';

@ApiTags('SuperAdmin Auth (db_cincod)')
@Controller('superadmin/auth')
export class SuperAdminAuthController {
  constructor(private readonly service: SuperAdminAuthService) {}

  private setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(SUPERADMIN_REFRESH_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/superadmin',
      expires: expiresAt,
    });
  }

  private extractMeta(req: AuthenticatedTenantRequest) {
    return {
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
      requestId: typeof req.id === 'string' ? req.id : undefined,
    };
  }

  @Post('login')
  @ApiOperation({ summary: 'Login SuperAdmin con correo y contraseña (Argon2id)' })
  async login(
    @Body() body: unknown,
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = parseWithZod(loginPasswordSchema, body);
    const session = await this.service.loginWithPassword(dto.email, dto.password, this.extractMeta(req));
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return { accessToken: session.accessToken, superAdmin: session.superAdmin };
  }

  @Post('email/request-code')
  @ApiOperation({ summary: 'Solicita código OTP para SuperAdmin registrado' })
  async requestOtp(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(emailOtpRequestSchema, body);
    return this.service.requestOtp(dto.email, 'LOGIN', this.extractMeta(req));
  }

  @Post('email/verify-code')
  @ApiOperation({ summary: 'Verifica OTP SuperAdmin y emite JWT + Refresh Cookie' })
  async verifyOtp(
    @Body() body: unknown,
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = parseWithZod(emailOtpVerifySchema, body);
    const session = await this.service.verifyOtpLogin(dto.email, dto.code, this.extractMeta(req));
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return { accessToken: session.accessToken, superAdmin: session.superAdmin };
  }

  @Post('password/request-setup')
  @ApiOperation({ summary: 'Solicita OTP para definir o restablecer contraseña SuperAdmin' })
  async requestSetup(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(emailOtpRequestSchema, body);
    return this.service.requestOtp(dto.email, 'PASSWORD_SETUP', this.extractMeta(req));
  }

  @Post('password/setup')
  @ApiOperation({ summary: 'Define contraseña SuperAdmin con OTP' })
  async setup(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(passwordSetupSchema, body);
    return this.service.setupPassword(dto.email, dto.code, dto.newPassword, this.extractMeta(req));
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Rota cookie Refresh SuperAdmin' })
  async refresh(
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[SUPERADMIN_REFRESH_COOKIE] as string | undefined;
    const session = await this.service.rotateRefreshToken(raw, this.extractMeta(req));
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return { accessToken: session.accessToken, superAdmin: session.superAdmin };
  }

  @Post('logout')
  @ApiOperation({ summary: 'Cierra sesión SuperAdmin' })
  async logout(
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[SUPERADMIN_REFRESH_COOKIE] as string | undefined;
    const result = await this.service.logout(raw);
    res.clearCookie(SUPERADMIN_REFRESH_COOKIE, { path: '/api/superadmin' });
    return result;
  }

  @Get('me')
  @UseGuards(SuperAdminJwtAuthGuard)
  @ApiBearerAuth()
  async me(@CurrentSuperAdmin() admin: SuperAdminAccessJwtPayload) {
    return this.service.getMe(admin.sub);
  }
}
