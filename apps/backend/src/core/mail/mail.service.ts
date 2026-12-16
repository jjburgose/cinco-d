import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { EnvConfig } from '../../config/env.config';

export interface SendOtpEmailParams {
  to: string;
  code: string;
  purpose: 'LOGIN' | 'PASSWORD_SETUP' | 'PUBLIC_REGISTER';
  schoolName?: string;
  expiryMinutes: number;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly smtpEnabled: boolean;
  private readonly devLogOtp: boolean;
  private readonly fromAddress: string;
  private readonly transporter?: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    this.smtpEnabled = this.configService.get('SMTP_ENABLED', { infer: true }) === 'true';
    this.devLogOtp =
      this.configService.get('APP_ENV', { infer: true }) === 'development' &&
      this.configService.get('DEV_LOG_OTP', { infer: true }) === 'true';
    this.fromAddress = this.configService.get('SMTP_FROM', { infer: true });

    if (this.smtpEnabled) {
      const user = this.configService.get('SMTP_USER', { infer: true });
      const pass = this.configService.get('SMTP_PASS', { infer: true });
      const smtpPort = this.configService.get('SMTP_PORT', { infer: true });
      this.transporter = nodemailer.createTransport({
        host: this.configService.get('SMTP_HOST', { infer: true }),
        port: smtpPort,
        secure: smtpPort === 465,
        ...(user ? { auth: { user, pass } } : {}),
      });
    }
  }

  async sendOtpEmail(params: SendOtpEmailParams): Promise<{ devOtpPreview?: string }> {
    const contextTitle = params.schoolName ? `${params.schoolName} — CINCO D (5D)` : 'CINCO D (5D)';
    const purposeLabel =
      params.purpose === 'PASSWORD_SETUP'
        ? 'definir o restablecer tu contraseña'
        : params.purpose === 'PUBLIC_REGISTER'
          ? 'verificar tu registro'
          : 'iniciar sesión';

    const subject = `Tu código de verificación (${contextTitle})`;
    const text = `Hola,\n\nUsa este código de 6 dígitos para ${purposeLabel}: ${params.code}\n\nEl código vence en ${params.expiryMinutes} minutos y permite máximo 3 intentos.\n\nSi no solicitaste este código, ignora este mensaje.`;

    if (this.transporter) {
      try {
        await this.transporter.sendMail({
          from: this.fromAddress,
          to: params.to,
          subject,
          text,
        });
      } catch (err) {
        this.logger.warn(
          `No fue posible enviar correo SMTP a ${params.to}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (this.devLogOtp) {
      this.logger.log(
        `[DEV OTP] Para: ${params.to} | Propósito: ${params.purpose} | Código: ${params.code} (vence en ${params.expiryMinutes} min)`,
      );
      return { devOtpPreview: params.code };
    }

    return {};
  }
}
