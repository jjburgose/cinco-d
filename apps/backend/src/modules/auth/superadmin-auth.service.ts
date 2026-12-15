import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { ErrorCode } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MailService } from '../../core/mail/mail.service';
import { MasterPrismaService } from '../../core/prisma/master-prisma.service';
import type { SuperAdminAccessJwtPayload } from '../rbac/auth.types';

export const SUPERADMIN_REFRESH_COOKIE = 'cincod_sa_rt';

interface Meta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

@Injectable()
export class SuperAdminAuthService {
  private readonly jwtSecret: string;
  private readonly jwtTtl: string;
  private readonly refreshTtlDays: number;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly masterPrisma: MasterPrismaService,
    private readonly passwordService: PasswordService,
    private readonly mailService: MailService,
    private readonly auditService: AuditService,
  ) {
    this.jwtSecret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
    this.jwtTtl = this.configService.get('JWT_ACCESS_TTL', { infer: true });
    this.refreshTtlDays = this.configService.get('JWT_REFRESH_TTL_DAYS', { infer: true });
  }

  private async issueSession(superAdminId: string, meta: Meta, existingFamilyId?: string) {
    const admin = await this.masterPrisma.superAdmin.findUnique({ where: { id: superAdminId } });
    if (!admin || admin.deletedAt || !admin.isActive) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Cuenta SuperAdmin inactiva.', HttpStatus.UNAUTHORIZED);
    }

    const payload: SuperAdminAccessJwtPayload = {
      sub: admin.id,
      email: admin.email,
      scope: 'SUPER_ADMIN',
      role: admin.role,
    };

    const accessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.jwtTtl as jwt.SignOptions['expiresIn'],
    });

    const rawRefreshToken = this.passwordService.generateOpaqueToken();
    const tokenHash = this.passwordService.sha256Hex(rawRefreshToken);
    const familyId = existingFamilyId ?? randomUUID();
    const expiresAt = new Date(Date.now() + this.refreshTtlDays * 24 * 60 * 60 * 1000);

    const tokenRecord = await this.masterPrisma.superAdminRefreshToken.create({
      data: {
        superAdminId: admin.id,
        familyId,
        tokenHash,
        expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 45) ?? null,
        userAgent: meta.userAgent?.slice(0, 512) ?? null,
      },
    });

    await this.masterPrisma.superAdmin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      refreshTokenRecordId: tokenRecord.id,
      refreshExpiresAt: expiresAt,
      superAdmin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.role,
        hasPassword: Boolean(admin.passwordHash),
      },
    };
  }

  async loginWithPassword(emailInput: string, password: string, meta: Meta) {
    const email = emailInput.trim().toLowerCase();
    const admin = await this.masterPrisma.superAdmin.findUnique({ where: { email } });
    if (!admin || admin.deletedAt || !admin.isActive) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Credenciales inválidas.', HttpStatus.UNAUTHORIZED);
    }

    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      throw new DomainException('ACCOUNT_LOCKED', 'Cuenta bloqueada temporalmente.', HttpStatus.TOO_MANY_REQUESTS);
    }

    if (!admin.passwordHash) {
      throw new DomainException(
        'PASSWORD_NOT_SET',
        'Esta cuenta SuperAdmin aún no tiene contraseña. Inicia con OTP al correo o configura contraseña.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!this.passwordService.verifyPassword(password, admin.passwordHash)) {
      const nextAttempts = admin.failedLoginAttempts + 1;
      await this.masterPrisma.superAdmin.update({
        where: { id: admin.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil: nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Credenciales inválidas.', HttpStatus.UNAUTHORIZED);
    }

    const session = await this.issueSession(admin.id, meta);
    await this.auditService.logMaster({
      actorId: admin.id,
      actorEmail: admin.email,
      action: 'SUPERADMIN_LOGIN_PASSWORD',
      entityType: 'SUPER_ADMIN',
      entityId: admin.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });
    return session;
  }

  async requestOtp(emailInput: string, purpose: 'LOGIN' | 'PASSWORD_SETUP', meta: Meta) {
    const email = emailInput.trim().toLowerCase();
    const admin = await this.masterPrisma.superAdmin.findUnique({ where: { email } });
    if (!admin || admin.deletedAt || !admin.isActive) {
      throw new DomainException(
        'EMAIL_NOT_REGISTERED',
        'Correo no registrado como SuperAdministrador activo.',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.masterPrisma.superAdminEmailLoginCode.updateMany({
      where: { superAdminId: admin.id, purpose, consumedAt: null },
      data: { consumedAt: new Date() },
    });

    const otp = this.passwordService.generateSixDigitOtp();
    await this.masterPrisma.superAdminEmailLoginCode.create({
      data: {
        superAdminId: admin.id,
        purpose,
        codeHash: this.passwordService.sha256Hex(otp),
        maxAttempts: 3,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        requestedIp: meta.ipAddress?.slice(0, 45) ?? null,
      },
    });

    const mailRes = await this.mailService.sendOtpEmail({
      to: admin.email,
      code: otp,
      purpose,
      schoolName: 'Plataforma CINCO D SaaS',
      expiryMinutes: 10,
    });

    return {
      message: 'Código OTP enviado al correo del SuperAdministrador.',
      expiresInMinutes: 10,
      ...(mailRes.devOtpPreview ? { devOtpPreview: mailRes.devOtpPreview } : {}),
    };
  }

  private async verifyOtpRecord(emailInput: string, code: string, purpose: 'LOGIN' | 'PASSWORD_SETUP') {
    const email = emailInput.trim().toLowerCase();
    const admin = await this.masterPrisma.superAdmin.findUnique({ where: { email } });
    if (!admin || admin.deletedAt || !admin.isActive) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Cuenta no válida.', HttpStatus.UNAUTHORIZED);
    }

    const latest = await this.masterPrisma.superAdminEmailLoginCode.findFirst({
      where: {
        superAdminId: admin.id,
        purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latest) {
      throw new DomainException('OTP_INVALID_OR_EXPIRED', 'Código OTP expirado o inválido.', HttpStatus.UNAUTHORIZED);
    }
    if (latest.attempts >= latest.maxAttempts) {
      throw new DomainException('OTP_MAX_ATTEMPTS', 'Máximo de intentos OTP excedido.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.passwordService.sha256Hex(code) !== latest.codeHash) {
      await this.masterPrisma.superAdminEmailLoginCode.update({
        where: { id: latest.id },
        data: { attempts: { increment: 1 } },
      });
      throw new DomainException('OTP_INVALID', 'Código OTP incorrecto.', HttpStatus.UNAUTHORIZED);
    }

    await this.masterPrisma.superAdminEmailLoginCode.update({
      where: { id: latest.id },
      data: { consumedAt: new Date() },
    });

    return admin;
  }

  async verifyOtpLogin(emailInput: string, code: string, meta: Meta) {
    const admin = await this.verifyOtpRecord(emailInput, code, 'LOGIN');
    const session = await this.issueSession(admin.id, meta);
    await this.auditService.logMaster({
      actorId: admin.id,
      actorEmail: admin.email,
      action: 'SUPERADMIN_LOGIN_OTP',
      entityType: 'SUPER_ADMIN',
      entityId: admin.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });
    return session;
  }

  async setupPassword(emailInput: string, code: string, newPassword: string, meta: Meta) {
    const admin = await this.verifyOtpRecord(emailInput, code, 'PASSWORD_SETUP');
    const passwordHash = this.passwordService.hashPassword(newPassword);

    await this.masterPrisma.superAdmin.update({
      where: { id: admin.id },
      data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
    });

    await this.masterPrisma.superAdminRefreshToken.updateMany({
      where: { superAdminId: admin.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.auditService.logMaster({
      actorId: admin.id,
      actorEmail: admin.email,
      action: 'SUPERADMIN_PASSWORD_SETUP',
      entityType: 'SUPER_ADMIN',
      entityId: admin.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return { message: 'Contraseña de SuperAdministrador actualizada correctamente.' };
  }

  async rotateRefreshToken(rawToken: string | undefined, meta: Meta) {
    if (!rawToken) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Sesión SuperAdmin no encontrada.', HttpStatus.UNAUTHORIZED);
    }
    const tokenHash = this.passwordService.sha256Hex(rawToken);
    const existing = await this.masterPrisma.superAdminRefreshToken.findUnique({ where: { tokenHash } });
    if (!existing) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Sesión inválida.', HttpStatus.UNAUTHORIZED);
    }

    if (existing.revokedAt || existing.replacedById) {
      await this.masterPrisma.superAdminRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new DomainException(
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Reutilización de token detectada. Familia de sesiones revocada.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (existing.expiresAt <= new Date()) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Sesión expirada.', HttpStatus.UNAUTHORIZED);
    }

    const next = await this.issueSession(existing.superAdminId, meta, existing.familyId);
    await this.masterPrisma.superAdminRefreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedById: next.refreshTokenRecordId },
    });
    return next;
  }

  async logout(rawToken: string | undefined) {
    if (!rawToken) return { loggedOut: true };
    const existing = await this.masterPrisma.superAdminRefreshToken.findUnique({
      where: { tokenHash: this.passwordService.sha256Hex(rawToken) },
    });
    if (existing) {
      await this.masterPrisma.superAdminRefreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { loggedOut: true };
  }

  async getMe(superAdminId: string) {
    const admin = await this.masterPrisma.superAdmin.findUnique({ where: { id: superAdminId } });
    if (!admin) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'SuperAdmin no encontrado.', HttpStatus.UNAUTHORIZED);
    }
    return {
      id: admin.id,
      email: admin.email,
      fullName: admin.fullName,
      role: admin.role,
      hasPassword: Boolean(admin.passwordHash),
    };
  }
}
