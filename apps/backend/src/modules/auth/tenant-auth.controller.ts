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
  changePasswordSchema,
  emailOtpRequestSchema,
  emailOtpVerifySchema,
  loginPasswordSchema,
  passwordSetupSchema,
  rolePreviewRequestSchema,
  userProfileUpdateSchema,
} from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import { CurrentUser, TenantJwtAuthGuard } from '../rbac/guards';
import { TENANT_REFRESH_COOKIE, TenantAuthService } from './tenant-auth.service';

@ApiTags('Auth Escolar (Correo + Contraseña / OTP)')
@Controller('auth')
@UseGuards(TenantRequiredGuard)
export class TenantAuthController {
  constructor(private readonly authService: TenantAuthService) {}

  private setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
    res.cookie(TENANT_REFRESH_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api',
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
  @ApiOperation({ summary: 'Inicio de sesión con correo electrónico y contraseña (Argon2id)' })
  async login(
    @Body() body: unknown,
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = parseWithZod(loginPasswordSchema, body);
    const session = await this.authService.loginWithPassword(
      dto.email,
      dto.password,
      this.extractMeta(req),
    );
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return { accessToken: session.accessToken, user: session.user };
  }

  @Post('email/request-code')
  @ApiOperation({ summary: 'Solicita código OTP de 6 dígitos (solo si el correo existe y está activo)' })
  async requestOtp(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(emailOtpRequestSchema, body);
    return this.authService.requestEmailOtp(dto.email, 'LOGIN', this.extractMeta(req));
  }

  @Post('email/verify-code')
  @ApiOperation({ summary: 'Verifica código OTP y emite Access JWT + cookie HttpOnly Refresh' })
  async verifyOtp(
    @Body() body: unknown,
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = parseWithZod(emailOtpVerifySchema, body);
    const session = await this.authService.verifyEmailOtpLogin(
      dto.email,
      dto.code,
      this.extractMeta(req),
    );
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return { accessToken: session.accessToken, user: session.user };
  }

  @Post('password/request-setup')
  @ApiOperation({ summary: 'Solicita código OTP para definir o restablecer contraseña' })
  async requestPasswordSetup(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(emailOtpRequestSchema, body);
    return this.authService.requestEmailOtp(dto.email, 'PASSWORD_SETUP', this.extractMeta(req));
  }

  @Post('password/setup')
  @ApiOperation({ summary: 'Define o restablece contraseña validando código OTP' })
  async setupPassword(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(passwordSetupSchema, body);
    return this.authService.setupPasswordWithOtp(
      dto.email,
      dto.code,
      dto.newPassword,
      this.extractMeta(req),
    );
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Rota el Refresh Token con detección de reuso por family_id' })
  async refresh(
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawCookie = req.cookies?.[TENANT_REFRESH_COOKIE] as string | undefined;
    const session = await this.authService.rotateRefreshToken(rawCookie, this.extractMeta(req));
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return { accessToken: session.accessToken, user: session.user };
  }

  @Post('logout')
  @ApiOperation({ summary: 'Revoca la familia de sesiones actual y limpia la cookie' })
  async logout(
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawCookie = req.cookies?.[TENANT_REFRESH_COOKIE] as string | undefined;
    const result = await this.authService.logout(rawCookie, this.extractMeta(req));
    res.clearCookie(TENANT_REFRESH_COOKIE, { path: '/api' });
    return result;
  }

  @Get('me')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Retorna perfil autenticado completo, avatar, roles y permisos efectivos RBAC' })
  async me(@CurrentUser() user: TenantAccessJwtPayload) {
    return this.authService.getCurrentProfile(user);
  }

  @Patch('me')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Actualiza datos editables de contacto/perfil del usuario autenticado (datos oficiales de identidad bloqueados para Secretaría)',
  })
  async updateMyProfile(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(userProfileUpdateSchema, body);
    return this.authService.updateMyProfile(user, dto, this.extractMeta(req));
  }

  @Post('me/password')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Cambia o define de forma segura la contraseña del usuario autenticado (Argon2id + revocación opcional de sesiones)',
  })
  async changeMyPassword(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = parseWithZod(changePasswordSchema, body);
    const result = await this.authService.changeMyPassword(user, dto, this.extractMeta(req));
    if (result.refreshToken && result.refreshExpiresAt) {
      this.setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    }
    return {
      message: result.message,
      hasPassword: result.hasPassword,
      revokedSessionsCount: result.revokedSessionsCount,
      ...(result.accessToken && result.user
        ? { accessToken: result.accessToken, user: result.user }
        : {}),
    };
  }

  @Post('me/avatar')
  @UseGuards(TenantJwtAuthGuard)
  @UseInterceptors(FileInterceptor('file'))
  @ApiBearerAuth()
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Sube o reemplaza la fotografía de perfil del usuario autenticado (PNG/JPG/WEBP, máx. 2 MB)' })
  async uploadMyAvatar(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.authService.uploadMyAvatar(user, file, this.extractMeta(req));
  }

  @Delete('me/avatar')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Elimina la fotografía de perfil del usuario autenticado' })
  async deleteMyAvatar(
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.authService.deleteMyAvatar(user, this.extractMeta(req));
  }

  @Get('avatars/:fileId')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Devuelve la imagen binaria de una fotografía de perfil institucional (requiere JWT)' })
  async streamAvatarFile(@Param('fileId') fileId: string, @Res() res: Response) {
    const { buffer, mime, filename } = await this.authService.getAvatarFileBuffer(fileId);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    res.send(buffer);
  }

  @Get('preview-options')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Lista roles y usuarios activos disponibles para vista previa de portales (solo SCHOOL_ADMIN)',
  })
  async getRolePreviewOptions(@CurrentUser() user: TenantAccessJwtPayload) {
    return this.authService.getRolePreviewOptions(user);
  }

  @Post('preview-role')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Emite un Access JWT temporal de vista previa de rol (auditado, solo SCHOOL_ADMIN, sin alterar cookie Refresh)',
  })
  async previewRole(
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(rolePreviewRequestSchema, body);
    return this.authService.issueRolePreviewSession(user, dto, this.extractMeta(req));
  }
}
