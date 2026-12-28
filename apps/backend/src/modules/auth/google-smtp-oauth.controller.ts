import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { MailService } from '../../core/mail/mail.service';
import type { AuthenticatedTenantRequest } from '../rbac/auth.types';

@ApiTags('OAuth 2.0 (Google SMTP XOAUTH2)')
@Controller('oauth/google/smtp')
export class GoogleSmtpOAuthController {
  constructor(private readonly mailService: MailService) {}

  @Get('callback')
  @ApiOperation({
    summary:
      'Callback único de Google OAuth 2.0 para conectar Gmail / Google Workspace al motor SMTP (SuperAdmin o Colegio vía state firmado)',
  })
  async handleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Query('error_description') errorDescription: string | undefined,
    @Req() req: AuthenticatedTenantRequest,
    @Res() res: Response,
  ) {
    const result = await this.mailService.completeGoogleOAuthCallback({
      code,
      state,
      error,
      errorDescription,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
    });
    res.redirect(302, result.redirectUrl);
  }
}
