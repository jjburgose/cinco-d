import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { ErrorCode } from '@cincod/shared-types';
import {
  PREVIEWABLE_TENANT_ROLES,
  type ChangePasswordInput,
  type PreviewableTenantRoleCode,
  type RolePreviewRequestInput,
  type UserProfileUpdateInput,
} from '@cincod/shared-validation';
import type { EnvConfig } from '../../config/env.config';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MailService } from '../../core/mail/mail.service';
import { StorageService } from '../../core/storage/storage.service';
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
    private readonly storageService: StorageService,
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
        phone: user.phone,
        avatarFileId: user.avatarFileId ?? null,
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

  async getCurrentProfile(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const user = await prisma.user.findUnique({
      where: { id: actor.sub },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
            campus: { select: { id: true, code: true, name: true } },
          },
        },
        teacherProfile: {
          select: {
            id: true,
            employeeCode: true,
            specialty: true,
            scalingGrade: true,
            isActive: true,
          },
        },
        guardianProfile: {
          select: {
            id: true,
            address: true,
            occupation: true,
            phone: true,
          },
        },
        studentProfile: {
          select: {
            id: true,
            studentCode: true,
            residenceAddress: true,
          },
        },
      },
    });

    if (!user || user.deletedAt) {
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Usuario no encontrado.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const dbRoles = Array.from(new Set(user.userRoles.map((ur) => ur.role.code)));
    const dbRoleDetails = Array.from(
      new Map(user.userRoles.map((ur) => [ur.role.code, { code: ur.role.code, name: ur.role.name }])).values(),
    );
    const dbPermissions = Array.from(
      new Set(
        user.userRoles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permission.code)),
      ),
    );
    const campuses = user.userRoles.filter((ur) => ur.campus).map((ur) => ur.campus!);

    const effectiveRoles = actor.previewMode ? actor.roles : dbRoles;
    const effectivePermissions = actor.previewMode ? actor.permissions : dbPermissions;

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      documentType: user.documentType ?? null,
      documentNumber: user.documentNumber ?? null,
      phone: user.phone ?? null,
      avatarFileId: user.avatarFileId ?? null,
      status: user.status,
      hasPassword: Boolean(user.passwordHash),
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      roles: effectiveRoles,
      roleDetails: actor.previewMode
        ? effectiveRoles.map((code) => ({ code, name: code }))
        : dbRoleDetails,
      permissions: effectivePermissions,
      campuses,
      teacherProfile: user.teacherProfile
        ? {
            employeeCode: user.teacherProfile.employeeCode,
            specialty: user.teacherProfile.specialty,
            scalingGrade: user.teacherProfile.scalingGrade,
          }
        : null,
      guardianProfile: user.guardianProfile
        ? {
            address: user.guardianProfile.address,
            occupation: user.guardianProfile.occupation,
          }
        : null,
      studentProfile: user.studentProfile
        ? {
            studentCode: user.studentProfile.studentCode,
            residenceAddress: user.studentProfile.residenceAddress,
          }
        : null,
      isPreviewMode: Boolean(actor.previewMode),
      lockedFieldsReason:
        'Los datos oficiales de identidad (nombres, apellidos, documento y correo de acceso) están protegidos. Para modificarlos, acércate a la Secretaría Académica de la institución presentando los soportes oficiales correspondientes.',
    };
  }

  private assertNotPreviewMutation(actor: TenantAccessJwtPayload): void {
    if (actor.previewMode) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'En modo Vista Previa de Rol el perfil es de solo lectura. Regresa a tu sesión de Administrador para editar tu propio perfil.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async updateMyProfile(
    actor: TenantAccessJwtPayload,
    dto: UserProfileUpdateInput,
    meta: SessionMetadata,
  ) {
    this.assertNotPreviewMutation(actor);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const existing = await prisma.user.findUnique({
      where: { id: actor.sub },
      include: {
        teacherProfile: { select: { id: true, specialty: true } },
        guardianProfile: { select: { id: true, address: true, occupation: true, phone: true } },
      },
    });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextPhone = dto.phone !== undefined ? (dto.phone?.trim() || null) : existing.phone;

    await prisma.$transaction(async (tx) => {
      if (dto.phone !== undefined) {
        await tx.user.update({
          where: { id: existing.id },
          data: { phone: nextPhone },
        });
      }

      if (existing.teacherProfile && dto.specialty !== undefined) {
        await tx.teacherProfile.update({
          where: { id: existing.teacherProfile.id },
          data: { specialty: dto.specialty?.trim() || null },
        });
      }

      if (
        existing.guardianProfile &&
        (dto.address !== undefined || dto.occupation !== undefined || dto.phone !== undefined)
      ) {
        await tx.guardian.update({
          where: { id: existing.guardianProfile.id },
          data: {
            ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
            ...(dto.occupation !== undefined ? { occupation: dto.occupation?.trim() || null } : {}),
            ...(dto.phone !== undefined ? { phone: nextPhone } : {}),
          },
        });
      }
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'USER_PROFILE_UPDATED',
      entityType: 'USER',
      entityId: actor.sub,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: {
        phone: existing.phone,
        specialty: existing.teacherProfile?.specialty ?? null,
        address: existing.guardianProfile?.address ?? null,
        occupation: existing.guardianProfile?.occupation ?? null,
      },
      after: {
        phone: nextPhone,
        specialty: dto.specialty !== undefined ? (dto.specialty?.trim() || null) : existing.teacherProfile?.specialty ?? null,
        address: dto.address !== undefined ? (dto.address?.trim() || null) : existing.guardianProfile?.address ?? null,
        occupation: dto.occupation !== undefined ? (dto.occupation?.trim() || null) : existing.guardianProfile?.occupation ?? null,
      },
    });

    return this.getCurrentProfile(actor);
  }

  async changeMyPassword(
    actor: TenantAccessJwtPayload,
    dto: ChangePasswordInput,
    meta: SessionMetadata,
  ) {
    this.assertNotPreviewMutation(actor);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const user = await prisma.user.findUnique({
      where: { id: actor.sub },
      select: {
        id: true,
        email: true,
        status: true,
        deletedAt: true,
        passwordHash: true,
      },
    });

    if (!user || user.deletedAt) {
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Usuario no encontrado.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (user.status !== 'ACTIVE') {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Tu cuenta no se encuentra activa para actualizar la contraseña.',
        HttpStatus.FORBIDDEN,
      );
    }

    const hadPreviousPassword = Boolean(user.passwordHash);

    if (user.passwordHash) {
      const current = dto.currentPassword ?? '';
      if (!current) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debes ingresar tu contraseña actual para autorizar el cambio.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'currentPassword', message: 'Ingresa tu contraseña actual' }],
        );
      }

      const validCurrent = this.passwordService.verifyPassword(current, user.passwordHash);
      if (!validCurrent) {
        await this.auditService.logTenant({
          actorId: user.id,
          actorEmail: user.email,
          action: 'AUTH_PASSWORD_CHANGE_FAILED',
          entityType: 'USER',
          entityId: user.id,
          ipAddress: meta.ipAddress,
          requestId: meta.requestId,
        });
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La contraseña actual ingresada es incorrecta.',
          HttpStatus.BAD_REQUEST,
          [{ field: 'currentPassword', message: 'La contraseña actual ingresada es incorrecta' }],
        );
      }

      const sameAsCurrent = this.passwordService.verifyPassword(dto.newPassword, user.passwordHash);
      if (sameAsCurrent) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La nueva contraseña debe ser diferente a la contraseña actual.',
          HttpStatus.BAD_REQUEST,
          [
            {
              field: 'newPassword',
              message: 'La nueva contraseña debe ser diferente a la contraseña actual',
            },
          ],
        );
      }
    }

    const newHash = this.passwordService.hashPassword(dto.newPassword);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    const revokeOtherSessions = dto.revokeOtherSessions !== false;
    let revokedSessionsCount = 0;
    let refreshedSession: Awaited<ReturnType<TenantAuthService['issueSession']>> | null = null;

    if (revokeOtherSessions) {
      const revoked = await prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      revokedSessionsCount = revoked.count;
      refreshedSession = await this.issueSession(user.id, meta);
    }

    await this.auditService.logTenant({
      actorId: user.id,
      actorEmail: user.email,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        hadPreviousPassword,
        revokeOtherSessions,
        revokedSessionsCount,
      },
    });

    return {
      message: hadPreviousPassword
        ? 'Contraseña actualizada de forma segura.'
        : 'Contraseña configurada de forma segura.',
      hasPassword: true,
      revokedSessionsCount,
      ...(refreshedSession
        ? {
            accessToken: refreshedSession.accessToken,
            user: refreshedSession.user,
            refreshToken: refreshedSession.refreshToken,
            refreshExpiresAt: refreshedSession.refreshExpiresAt,
          }
        : {}),
    };
  }

  async uploadMyAvatar(
    actor: TenantAccessJwtPayload,
    file: Express.Multer.File | undefined,
    meta: SessionMetadata,
  ) {
    this.assertNotPreviewMutation(actor);
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes adjuntar una imagen de perfil en formato PNG, JPEG o WEBP.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.user.findUnique({
      where: { id: actor.sub },
      select: { id: true, avatarFileId: true, deletedAt: true },
    });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    const savedFile = await this.storageService.saveTenantFile({
      buffer: file.buffer,
      originalFilename: file.originalname || 'avatar.webp',
      declaredMime: file.mimetype || 'image/webp',
      category: 'avatars',
      visibility: 'SCHOOL_INTERNAL',
      uploadedById: actor.sub,
      allowedMimes: ['image/png', 'image/jpeg', 'image/webp'],
      maxBytes: 2 * 1024 * 1024, // 2 MiB
    });

    await prisma.user.update({
      where: { id: actor.sub },
      data: { avatarFileId: savedFile.id },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'USER_AVATAR_UPDATED',
      entityType: 'USER',
      entityId: actor.sub,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { avatarFileId: existing.avatarFileId },
      after: { avatarFileId: savedFile.id, mime: savedFile.detectedMime, sizeBytes: savedFile.sizeBytes },
    });

    const profile = await this.getCurrentProfile(actor);
    return { avatarFileId: savedFile.id, profile };
  }

  async deleteMyAvatar(actor: TenantAccessJwtPayload, meta: SessionMetadata) {
    this.assertNotPreviewMutation(actor);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.user.findUnique({
      where: { id: actor.sub },
      select: { id: true, avatarFileId: true, deletedAt: true },
    });
    if (!existing || existing.deletedAt) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Usuario no encontrado.', HttpStatus.NOT_FOUND);
    }

    await prisma.user.update({
      where: { id: actor.sub },
      data: { avatarFileId: null },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'USER_AVATAR_REMOVED',
      entityType: 'USER',
      entityId: actor.sub,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      before: { avatarFileId: existing.avatarFileId },
      after: { avatarFileId: null },
    });

    const profile = await this.getCurrentProfile(actor);
    return { avatarFileId: null, profile };
  }

  async getAvatarFileBuffer(fileId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const tenant = this.tenantContextStorage.getTenantOrThrow();

    const file = await prisma.storedFile.findUnique({ where: { id: fileId } });
    if (!file || !file.storageKey.startsWith(`${tenant.slug}/avatars/`)) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Fotografía de perfil no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const ownerExists = await prisma.user.findFirst({
      where: { avatarFileId: fileId, deletedAt: null },
      select: { id: true },
    });
    if (!ownerExists) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Fotografía de perfil no disponible.',
        HttpStatus.NOT_FOUND,
      );
    }

    const buffer = await this.storageService.readTenantFile(file.storageKey);
    return {
      buffer,
      mime: file.detectedMime || 'image/webp',
      filename: file.originalFilename || 'avatar.webp',
    };
  }

  private assertSchoolAdminPreviewAccess(actor: TenantAccessJwtPayload): void {
    if (!actor.roles.includes('SCHOOL_ADMIN') || actor.previewMode) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Solo un Administrador del Colegio con sesión activa puede usar la vista previa de roles.',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private resolvePortalForRole(roleCode: PreviewableTenantRoleCode): '/admin' | '/docente' | '/familia' {
    if (roleCode === 'TEACHER') return '/docente';
    if (roleCode === 'STUDENT' || roleCode === 'GUARDIAN') return '/familia';
    return '/admin';
  }

  async getRolePreviewOptions(actor: TenantAccessJwtPayload) {
    this.assertSchoolAdminPreviewAccess(actor);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const activeYear = await prisma.academicYear.findFirst({
      where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
      orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
      select: { id: true },
    });
    const activeYearFilter = activeYear ? { academicYearId: activeYear.id } : {};

    const [roles, activeTeachers, activeStudents] = await Promise.all([
      prisma.role.findMany({
        where: { code: { in: [...PREVIEWABLE_TENANT_ROLES] } },
        include: {
          userRoles: {
            where: { user: { status: 'ACTIVE', deletedAt: null } },
            select: {
              userId: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
            take: 15,
          },
          _count: {
            select: {
              userRoles: {
                where: { user: { status: 'ACTIVE', deletedAt: null } },
              },
            },
          },
        },
      }),
      prisma.teacherProfile.findMany({
        where: {
          isActive: true,
          deletedAt: null,
          user: {
            status: 'ACTIVE',
            deletedAt: null,
            userRoles: { some: { role: { code: 'TEACHER' } } },
          },
        },
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
          _count: {
            select: {
              teacherAssignments: {
                where: {
                  isActive: true,
                  academicGroup: { isActive: true, deletedAt: null, ...activeYearFilter },
                },
              },
              homeroomGroups: {
                where: { isActive: true, deletedAt: null, ...activeYearFilter },
              },
            },
          },
        },
        take: 60,
      }),
      prisma.student.findMany({
        where: {
          deletedAt: null,
          userId: { not: null },
          user: { status: 'ACTIVE', deletedAt: null },
          enrollments: {
            some: {
              deletedAt: null,
              status: 'MATRICULADO',
              ...activeYearFilter,
            },
          },
        },
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
          enrollments: {
            where: { deletedAt: null, status: 'MATRICULADO', ...activeYearFilter },
            include: {
              academicGroup: {
                select: {
                  code: true,
                  gradeLevel: { select: { name: true, sortOrder: true } },
                },
              },
            },
            take: 1,
          },
        },
        take: 40,
      }),
    ]);

    const roleMap = new Map(roles.map((r) => [r.code, r]));
    const teachersSorted = activeTeachers
      .map((t) => ({
        userId: t.user.id,
        fullName: `${t.user.firstName} ${t.user.lastName}`.trim(),
        email: t.user.email,
        assignmentsCount: t._count.teacherAssignments,
        homeroomCount: t._count.homeroomGroups,
      }))
      .sort(
        (a, b) =>
          b.assignmentsCount - a.assignmentsCount ||
          b.homeroomCount - a.homeroomCount ||
          a.fullName.localeCompare(b.fullName, 'es'),
      );

    const studentsSorted = activeStudents
      .filter((s) => Boolean(s.user))
      .map((s) => {
        const enr = s.enrollments[0];
        return {
          userId: s.user!.id,
          fullName: `${s.firstName} ${s.lastName}`.trim(),
          email: s.user!.email,
          meta: enr
            ? `${enr.academicGroup.gradeLevel.name} · ${enr.academicGroup.code}${s.hasPiar ? ' · PIAR' : ''}`
            : null,
          sortOrder: enr?.academicGroup.gradeLevel.sortOrder ?? 999,
        };
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.fullName.localeCompare(b.fullName, 'es'));

    return {
      roles: PREVIEWABLE_TENANT_ROLES.map((code) => {
        const dbRole = roleMap.get(code);
        const sampleUsers =
          code === 'TEACHER'
            ? teachersSorted.slice(0, 40).map((t) => ({
                userId: t.userId,
                fullName: t.fullName,
                email: t.email,
                meta: `${t.assignmentsCount} asig.${t.homeroomCount > 0 ? ` · ${t.homeroomCount} dir.` : ''}`,
              }))
            : code === 'STUDENT' && studentsSorted.length > 0
              ? studentsSorted.slice(0, 40).map((s) => ({
                  userId: s.userId,
                  fullName: s.fullName,
                  email: s.email,
                  meta: s.meta,
                }))
              : (dbRole?.userRoles ?? []).map((ur) => ({
                  userId: ur.user.id,
                  fullName: `${ur.user.firstName} ${ur.user.lastName}`.trim(),
                  email: ur.user.email,
                  meta: null as string | null,
                }));
        return {
          code,
          name: dbRole?.name ?? code,
          targetPortal: this.resolvePortalForRole(code),
          activeUsersCount: dbRole?._count.userRoles ?? 0,
          sampleUsers,
        };
      }),
    };
  }

  async issueRolePreviewSession(
    actor: TenantAccessJwtPayload,
    dto: RolePreviewRequestInput,
    meta: SessionMetadata,
  ) {
    this.assertSchoolAdminPreviewAccess(actor);
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    if (dto.roleCode === 'SCHOOL_ADMIN') {
      const { user, roles, permissions, campuses } = await this.loadUserRbac(actor.sub);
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
      return {
        accessToken,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone,
          avatarFileId: user.avatarFileId ?? null,
          status: user.status,
          hasPassword: Boolean(user.passwordHash),
          roles,
          permissions,
          campuses,
        },
        preview: null,
        targetPortal: '/admin' as const,
      };
    }

    const targetRole = await prisma.role.findUnique({
      where: { code: dto.roleCode },
      include: {
        rolePermissions: { include: { permission: true } },
      },
    });

    if (!targetRole) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        `El rol ${dto.roleCode} no existe en la configuración RBAC de esta institución.`,
        HttpStatus.NOT_FOUND,
      );
    }

    const rolePermissions = Array.from(
      new Set(targetRole.rolePermissions.map((rp) => rp.permission.code)),
    );

    let resolvedUser: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      phone: string | null;
      avatarFileId: string | null;
      status: string;
      passwordHash: string | null;
    } | null = null;

    if (dto.targetUserId) {
      const explicitUser = await prisma.user.findFirst({
        where: {
          id: dto.targetUserId,
          status: 'ACTIVE',
          deletedAt: null,
          userRoles: { some: { role: { code: dto.roleCode } } },
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          avatarFileId: true,
          status: true,
          passwordHash: true,
        },
      });
      if (!explicitUser) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El usuario seleccionado no está activo o no posee el rol elegido.',
          HttpStatus.BAD_REQUEST,
        );
      }
      resolvedUser = explicitUser;
    } else if (dto.roleCode === 'TEACHER') {
      const activeYear = await prisma.academicYear.findFirst({
        where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true },
      });
      const activeYearFilter = activeYear ? { academicYearId: activeYear.id } : {};
      const teachers = await prisma.teacherProfile.findMany({
        where: {
          isActive: true,
          deletedAt: null,
          user: {
            status: 'ACTIVE',
            deletedAt: null,
            userRoles: { some: { role: { code: 'TEACHER' } } },
          },
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              phone: true,
              avatarFileId: true,
              status: true,
              passwordHash: true,
            },
          },
          _count: {
            select: {
              teacherAssignments: {
                where: {
                  isActive: true,
                  academicGroup: { isActive: true, deletedAt: null, ...activeYearFilter },
                },
              },
            },
          },
        },
        take: 40,
      });
      teachers.sort((a, b) => b._count.teacherAssignments - a._count.teacherAssignments);
      resolvedUser = teachers[0]?.user ?? null;
    } else if (dto.roleCode === 'STUDENT') {
      const activeYear = await prisma.academicYear.findFirst({
        where: { deletedAt: null, OR: [{ status: 'VIGENTE' }, { isCurrent: true }] },
        orderBy: [{ isCurrent: 'desc' }, { yearCode: 'desc' }],
        select: { id: true },
      });
      const activeYearFilter = activeYear ? { academicYearId: activeYear.id } : {};
      const student = await prisma.student.findFirst({
        where: {
          deletedAt: null,
          userId: { not: null },
          user: { status: 'ACTIVE', deletedAt: null },
          enrollments: {
            some: { deletedAt: null, status: 'MATRICULADO', ...activeYearFilter },
          },
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              phone: true,
              avatarFileId: true,
              status: true,
              passwordHash: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      });
      resolvedUser = student?.user ?? null;
    } else {
      const firstUserWithRole = await prisma.user.findFirst({
        where: {
          status: 'ACTIVE',
          deletedAt: null,
          userRoles: { some: { role: { code: dto.roleCode } } },
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          avatarFileId: true,
          status: true,
          passwordHash: true,
        },
        orderBy: { createdAt: 'asc' },
      });
      resolvedUser = firstUserWithRole ?? null;
    }

    const isSynthetic = !resolvedUser;
    const adminUser = resolvedUser
      ? null
      : await prisma.user.findUnique({
          where: { id: actor.sub },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            avatarFileId: true,
            status: true,
            passwordHash: true,
          },
        });

    const effectiveUser = resolvedUser ?? adminUser;
    if (!effectiveUser) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Sesión inválida.', HttpStatus.UNAUTHORIZED);
    }

    const payload: TenantAccessJwtPayload = {
      sub: effectiveUser.id,
      email: effectiveUser.email,
      scope: 'TENANT',
      tenantId: tenant.id,
      tenantSlug: tenant.slug,
      roles: [dto.roleCode],
      permissions: rolePermissions,
      previewMode: true,
      impersonatedByUserId: actor.sub,
      impersonatedByEmail: actor.email,
    };

    const accessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: '30m',
    });

    const targetPortal = this.resolvePortalForRole(dto.roleCode);
    const targetUserName = `${effectiveUser.firstName} ${effectiveUser.lastName}`.trim();

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'ROLE_PREVIEW_STARTED',
      entityType: 'Role',
      entityId: targetRole.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: {
        roleCode: dto.roleCode,
        roleName: targetRole.name,
        targetUserId: resolvedUser?.id ?? null,
        targetUserEmail: resolvedUser?.email ?? null,
        isSynthetic,
        targetPortal,
      },
    });

    return {
      accessToken,
      user: {
        id: effectiveUser.id,
        email: effectiveUser.email,
        firstName: effectiveUser.firstName,
        lastName: effectiveUser.lastName,
        phone: effectiveUser.phone,
        avatarFileId: effectiveUser.avatarFileId ?? null,
        status: effectiveUser.status,
        hasPassword: Boolean(effectiveUser.passwordHash),
        roles: [dto.roleCode],
        permissions: rolePermissions,
        campuses: [],
      },
      preview: {
        roleCode: dto.roleCode,
        roleName: targetRole.name,
        targetPortal,
        targetUserId: resolvedUser?.id ?? null,
        targetUserName: isSynthetic ? null : targetUserName,
        targetUserEmail: isSynthetic ? null : effectiveUser.email,
        isSynthetic,
      },
      targetPortal,
    };
  }
}
