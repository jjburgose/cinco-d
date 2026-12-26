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
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';

export const TENANT_REFRESH_COOKIE = 'cincod_rt';

interface SessionMetadata {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

@Injectable()
export class TenantAuthService {
  private readonly jwtSecret: string;
  private readonly jwtTtl: string;
  private readonly refreshTtlDays: number;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly passwordService: PasswordService,
    private readonly mailService: MailService,
    private readonly auditService: AuditService,
  ) {
    this.jwtSecret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
    this.jwtTtl = this.configService.get('JWT_ACCESS_TTL', { infer: true });
    this.refreshTtlDays = this.configService.get('JWT_REFRESH_TTL_DAYS', { infer: true });
  }

  private async getAccessPolicy() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const policy = await prisma.accessConfig.findFirst();
    return (
      policy ?? {
        allowPasswordLogin: true,
        allowEmailOtpLogin: true,
        otpExpiryMinutes: 10,
        otpMaxAttempts: 3,
        maxFailedLoginAttempts: 5,
        lockoutDurationMinutes: 15,
      }
    );
  }

  private async loadUserRbac(userId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
            campus: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    if (!user || user.deletedAt) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Usuario no encontrado.', HttpStatus.UNAUTHORIZED);
    }

    const roles = Array.from(new Set(user.userRoles.map((ur) => ur.role.code)));
    const permissions = Array.from(
      new Set(
        user.userRoles.flatMap((ur) =>
          ur.role.rolePermissions.map((rp) => rp.permission.code),
        ),
      ),
    );
    const campuses = user.userRoles
      .filter((ur) => ur.campus)
      .map((ur) => ur.campus!);

    return { user, roles, permissions, campuses };
  }

  private async issueSession(userId: string, meta: SessionMetadata, existingFamilyId?: string) {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const { user, roles, permissions, campuses } = await this.loadUserRbac(userId);

    const payload: TenantAccessJwtPayload = {
      sub: user.id,
      email: user.email,
      scope: 'TENANT',
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      roles,
      permissions,
    };

    const accessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.jwtTtl as jwt.SignOptions['expiresIn'],
    });

    const rawRefreshToken = this.passwordService.generateOpaqueToken();
    const tokenHash = this.passwordService.sha256Hex(rawRefreshToken);
    const familyId = existingFamilyId ?? randomUUID();
    const expiresAt = new Date(Date.now() + this.refreshTtlDays * 24 * 60 * 60 * 1000);

    const refreshRecord = await prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash,
        expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 45) ?? null,
        userAgent: meta.userAgent?.slice(0, 512) ?? null,
      },
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      refreshTokenRecordId: refreshRecord.id,
      refreshExpiresAt: expiresAt,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        status: user.status,
        hasPassword: Boolean(user.passwordHash),
        roles,
        permissions,
        campuses,
      },
    };
  }

  /**
   * Emite una sesión tenant estándar (Access JWT + Refresh Token opaco) para un usuario ya verificado
   * (usado por el flujo de cuenta verificada por OTP en Inscripciones Públicas).
   */
  async issueSessionForUser(userId: string, meta: SessionMetadata) {
    return this.issueSession(userId, meta);
  }

  async loginWithPassword(emailInput: string, password: string, meta: SessionMetadata) {
    const email = emailInput.trim().toLowerCase();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const policy = await this.getAccessPolicy();

    if (!policy.allowPasswordLogin) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'El inicio de sesión con contraseña está deshabilitado en este colegio. Usa código OTP al correo.',
        HttpStatus.FORBIDDEN,
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Credenciales inválidas.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (user.status !== 'ACTIVE') {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        user.status === 'PENDING_APPROVAL'
          ? 'Tu cuenta está pendiente de aprobación por el colegio.'
          : 'Tu cuenta no se encuentra activa.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new DomainException(
        'ACCOUNT_LOCKED',
        'Cuenta bloqueada temporalmente por múltiples intentos fallidos. Intenta más tarde.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!user.passwordHash) {
      throw new DomainException(
        'PASSWORD_NOT_SET',
        'Esta cuenta aún no tiene contraseña definida. Inicia sesión con código OTP al correo o configura tu contraseña.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const valid = this.passwordService.verifyPassword(password, user.passwordHash);
    if (!valid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= policy.maxFailedLoginAttempts;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + policy.lockoutDurationMinutes * 60 * 1000)
            : null,
        },
      });
      await this.auditService.logTenant({
        actorId: user.id,
        actorEmail: user.email,
        action: shouldLock ? 'AUTH_LOGIN_LOCKED' : 'AUTH_LOGIN_FAILED',
        entityType: 'USER',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
      });
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Credenciales inválidas.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const session = await this.issueSession(user.id, meta);
    await this.auditService.logTenant({
      actorId: user.id,
      actorEmail: user.email,
      action: 'AUTH_LOGIN_PASSWORD',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });
    return session;
  }

  async requestEmailOtp(
    emailInput: string,
    purpose: 'LOGIN' | 'PASSWORD_SETUP',
    meta: SessionMetadata,
  ) {
    const email = emailInput.trim().toLowerCase();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const policy = await this.getAccessPolicy();

    if (purpose === 'LOGIN' && !policy.allowEmailOtpLogin) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'El inicio de sesión con código OTP está deshabilitado en este colegio.',
        HttpStatus.FORBIDDEN,
      );
    }

    // Regla estricta: verificar que el correo exista y esté ACTIVE en el colegio antes de enviar correo
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      throw new DomainException(
        'EMAIL_NOT_REGISTERED',
        'El correo electrónico no se encuentra registrado en esta institución.',
        HttpStatus.NOT_FOUND,
      );
    }

    if (user.status !== 'ACTIVE') {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        user.status === 'PENDING_APPROVAL'
          ? 'Tu cuenta está pendiente de aprobación institucional.'
          : 'Tu cuenta no se encuentra activa.',
        HttpStatus.FORBIDDEN,
      );
    }

    // Invalidar códigos anteriores sin consumir para el mismo propósito
    await prisma.emailLoginCode.updateMany({
      where: { userId: user.id, purpose, consumedAt: null },
      data: { consumedAt: new Date() },
    });

    const otp = this.passwordService.generateSixDigitOtp();
    const codeHash = this.passwordService.sha256Hex(otp);
    const expiresAt = new Date(Date.now() + policy.otpExpiryMinutes * 60 * 1000);

    await prisma.emailLoginCode.create({
      data: {
        userId: user.id,
        email: user.email,
        purpose,
        codeHash,
        maxAttempts: policy.otpMaxAttempts,
        expiresAt,
        requestedIp: meta.ipAddress?.slice(0, 45) ?? null,
      },
    });

    const school = await prisma.schoolConfig.findFirst({ select: { officialName: true } });
    const mailResult = await this.mailService.sendOtpEmail({
      to: user.email,
      code: otp,
      purpose,
      schoolName: school?.officialName,
      expiryMinutes: policy.otpExpiryMinutes,
    });

    await this.auditService.logTenant({
      actorId: user.id,
      actorEmail: user.email,
      action: `AUTH_OTP_REQUESTED_${purpose}`,
      entityType: 'USER',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return {
      message: 'Código de verificación enviado a tu correo registrado.',
      expiresInMinutes: policy.otpExpiryMinutes,
      ...(mailResult.devOtpPreview ? { devOtpPreview: mailResult.devOtpPreview } : {}),
    };
  }

  private async verifyAndConsumeOtp(
    emailInput: string,
    code: string,
    purpose: 'LOGIN' | 'PASSWORD_SETUP' | 'PUBLIC_REGISTER',
  ) {
    const email = emailInput.trim().toLowerCase();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const latest = await prisma.emailLoginCode.findFirst({
      where: {
        email,
        purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latest) {
      throw new DomainException(
        'OTP_INVALID_OR_EXPIRED',
        'El código OTP no existe, ya fue usado o expiró. Solicita uno nuevo.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (latest.attempts >= latest.maxAttempts) {
      throw new DomainException(
        'OTP_MAX_ATTEMPTS',
        'Has superado el máximo de intentos permitidos para este código OTP. Solicita uno nuevo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const candidateHash = this.passwordService.sha256Hex(code);
    if (candidateHash !== latest.codeHash) {
      await prisma.emailLoginCode.update({
        where: { id: latest.id },
        data: { attempts: { increment: 1 } },
      });
      throw new DomainException(
        'OTP_INVALID',
        'El código OTP ingresado es incorrecto.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    await prisma.emailLoginCode.update({
      where: { id: latest.id },
      data: { consumedAt: new Date() },
    });

    return latest;
  }

  async verifyEmailOtpLogin(emailInput: string, code: string, meta: SessionMetadata) {
    const otpRecord = await this.verifyAndConsumeOtp(emailInput, code, 'LOGIN');
    if (!otpRecord.userId) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Usuario no válido.', HttpStatus.UNAUTHORIZED);
    }

    const session = await this.issueSession(otpRecord.userId, meta);
    await this.auditService.logTenant({
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: 'AUTH_LOGIN_OTP',
      entityType: 'USER',
      entityId: session.user.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });
    return session;
  }

  async setupPasswordWithOtp(
    emailInput: string,
    code: string,
    newPassword: string,
    meta: SessionMetadata,
  ) {
    const otpRecord = await this.verifyAndConsumeOtp(emailInput, code, 'PASSWORD_SETUP');
    if (!otpRecord.userId) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Usuario no válido.', HttpStatus.UNAUTHORIZED);
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const passwordHash = this.passwordService.hashPassword(newPassword);

    await prisma.user.update({
      where: { id: otpRecord.userId },
      data: {
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
        emailVerifiedAt: new Date(),
      },
    });

    // Revocar sesiones anteriores al cambiar contraseña
    await prisma.refreshToken.updateMany({
      where: { userId: otpRecord.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.auditService.logTenant({
      actorId: otpRecord.userId,
      actorEmail: otpRecord.email,
      action: 'AUTH_PASSWORD_SETUP',
      entityType: 'USER',
      entityId: otpRecord.userId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
    });

    return { message: 'Contraseña configurada exitosamente. Ya puedes iniciar sesión.' };
  }

  async rotateRefreshToken(rawToken: string | undefined, meta: SessionMetadata) {
    if (!rawToken) {
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Cookie de sesión no encontrada.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tokenHash = this.passwordService.sha256Hex(rawToken);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });

    if (!existing) {
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Sesión inválida.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // DETECCIÓN DE REUSO: si el token ya fue reemplazado o revocado, compromete toda la familia
    if (existing.revokedAt || existing.replacedById) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.auditService.logTenant({
        actorId: existing.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'REFRESH_TOKEN_FAMILY',
        entityId: existing.familyId,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
      });
      throw new DomainException(
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Se detectó reutilización de sesión. Todas las sesiones de esta familia fueron revocadas por seguridad.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (existing.expiresAt <= new Date()) {
      await prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'La sesión expiró. Inicia sesión nuevamente.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const nextSession = await this.issueSession(existing.userId, meta, existing.familyId);
    await prisma.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedById: nextSession.refreshTokenRecordId,
      },
    });

    return nextSession;
  }

  async logout(rawToken: string | undefined, meta: SessionMetadata) {
    if (!rawToken) return { loggedOut: true };
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tokenHash = this.passwordService.sha256Hex(rawToken);
    const existing = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (existing) {
      await prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.auditService.logTenant({
        actorId: existing.userId,
        action: 'AUTH_LOGOUT',
        entityType: 'USER',
        entityId: existing.userId,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
      });
    }
    return { loggedOut: true };
  }

  async getCurrentProfile(userId: string) {
    const { user, roles, permissions, campuses } = await this.loadUserRbac(userId);
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      status: user.status,
      hasPassword: Boolean(user.passwordHash),
      roles,
      permissions,
      campuses,
    };
  }
}
