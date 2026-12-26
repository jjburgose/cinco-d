import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import * as jwt from 'jsonwebtoken';
import {
  emailOtpVerifySchema,
  publicAccountRequestOtpSchema,
  publicAccountVerifyOtpSchema,
  publicCancelRequestSchema,
  publicRadicadoLookupSchema,
  publicRegisterSchema,
} from '@cincod/shared-validation';
import type { EnvConfig } from '../../config/env.config';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import { TENANT_REFRESH_COOKIE } from '../auth/tenant-auth.service';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import { CurrentUser, TenantJwtAuthGuard } from '../rbac/guards';
import { PublicRegistrationService } from './public-registration.service';

@ApiTags('Registro Público Configurable')
@Controller('public/register')
@UseGuards(TenantRequiredGuard)
export class PublicRegistrationController {
  private readonly jwtSecret: string;

  constructor(
    private readonly service: PublicRegistrationService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {
    this.jwtSecret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
  }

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

  /**
   * Decodifica un Bearer JWT de tenant si está presente y es válido para la institución actual.
   * Nunca lanza error si no viene token (permite flujo dual: autenticado y directo sin OTP).
   */
  private extractOptionalActor(req: AuthenticatedTenantRequest): TenantAccessJwtPayload | null {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) return null;
    const store = this.tenantContextStorage.getStore();
    if (!store) return null;
    try {
      const payload = jwt.verify(header.slice(7).trim(), this.jwtSecret) as TenantAccessJwtPayload;
      if (payload.scope !== 'TENANT' || payload.tenantId !== store.tenant.id) {
        return null;
      }
      return payload;
    } catch {
      return null;
    }
  }

  private streamPdf(res: Response, buffer: Buffer, filename: string, radicadoCode: string) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Document-Verification-Code', radicadoCode);
    res.end(buffer);
  }

  @Post('account/request-otp')
  @ApiOperation({
    summary: 'Envía código OTP de 6 dígitos para crear o iniciar sesión en la cuenta de acudiente',
  })
  async requestAccountOtp(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(publicAccountRequestOtpSchema, body);
    return this.service.requestAdmissionsAccountOtp(dto, this.extractMeta(req));
  }

  @Post('account/verify-otp')
  @ApiOperation({
    summary:
      'Verifica OTP inicial, crea/activa cuenta de acudiente (contraseña opcional) y emite sesión segura',
  })
  async verifyAccountOtp(
    @Body() body: unknown,
    @Req() req: AuthenticatedTenantRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const dto = parseWithZod(publicAccountVerifyOtpSchema, body);
    const { session, isNewAccount, guardianProfile } = await this.service.verifyAdmissionsAccountOtp(
      dto,
      this.extractMeta(req),
    );
    this.setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
    return {
      accessToken: session.accessToken,
      user: session.user,
      isNewAccount,
      guardianProfile,
    };
  }

  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Consulta rápida por código de radicado + últimos 4 dígitos del documento (sin PII — Ley 1581)',
  })
  async lookupByRadicado(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(publicRadicadoLookupSchema, body);
    return this.service.lookupByRadicado(dto, this.extractMeta(req));
  }

  @Get('my-requests')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Lista todas las inscripciones radicadas por la cuenta autenticada y perfil pre-cargado de acudiente',
  })
  async listMyRequests(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.service.listMyRequests(actor);
  }

  @Post('my-requests/:requestId/cancel')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Permite al acudiente retirar una solicitud propia mientras esté en estado Pendiente',
  })
  async cancelMyRequest(
    @Param('requestId') requestId: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(publicCancelRequestSchema, body ?? {});
    return this.service.cancelMyRequest(requestId, actor, dto.reason, this.extractMeta(req));
  }

  @Get('my-requests/:requestId/pdf')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Descarga el comprobante oficial en PDF de una solicitud propia desde sesión autenticada',
  })
  async downloadMyRequestPdf(
    @Param('requestId') requestId: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Res() res: Response,
  ) {
    const { buffer, filename, radicadoCode } = await this.service.generateAuthenticatedReceiptPdf(
      requestId,
      actor,
    );
    this.streamPdf(res, buffer, filename, radicadoCode);
  }

  @Post()
  @ApiOperation({ summary: 'Radica una inscripción o solicitud pública (autenticada o directa)' })
  async register(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(publicRegisterSchema, body);
    const actor = this.extractOptionalActor(req);
    return this.service.register(dto, this.extractMeta(req), actor);
  }

  @Post('verify-otp')
  @ApiOperation({ summary: 'Verifica OTP post-envío (compatibilidad flujo directo)' })
  async verifyOtp(@Body() body: unknown, @Req() req: AuthenticatedTenantRequest) {
    const dto = parseWithZod(emailOtpVerifySchema, body);
    return this.service.verifyRegistrationOtp(dto.email, dto.code, this.extractMeta(req));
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
    this.streamPdf(res, buffer, filename, radicadoCode);
  }
}
