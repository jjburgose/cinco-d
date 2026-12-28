import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigService } from '@nestjs/config';
import {
  changePasswordSchema,
  evaluatePasswordStrength,
  securePasswordSchema,
} from '@cincod/shared-validation';
import type { EnvConfig } from '../../../config/env.config';
import type { AuditService } from '../../../core/audit/audit.service';
import { PasswordService } from '../../../core/crypto/password.service';
import { DomainException } from '../../../core/exceptions/domain.exception';
import type { MailService } from '../../../core/mail/mail.service';
import type { StorageService } from '../../../core/storage/storage.service';
import type { TenantContextStorage } from '../../../core/tenancy/tenant-context.storage';
import type { TenantAccessJwtPayload } from '../../rbac/auth.types';
import { TenantAuthService } from '../tenant-auth.service';

function makeActor(overrides: Partial<TenantAccessJwtPayload> = {}): TenantAccessJwtPayload {
  return {
    sub: 'user-1',
    email: 'admin@demo.edu.co',
    scope: 'TENANT',
    tenantId: 'tenant-1',
    tenantSlug: 'demo',
    roles: ['SCHOOL_ADMIN'],
    permissions: ['users:manage'],
    ...overrides,
  };
}

function buildAuthServiceHarness(initialHash: string | null, status: string = 'ACTIVE') {
  const passwordService = new PasswordService();
  let storedHash = initialHash;
  let revokedCount = 0;
  let createdRefreshTokens = 0;
  const auditLogs: Array<Record<string, unknown>> = [];

  const mockPrisma = {
    user: {
      findUnique: async () => ({
        id: 'user-1',
        email: 'admin@demo.edu.co',
        firstName: 'Jhon',
        lastName: 'Burgos',
        phone: '3001234567',
        avatarFileId: null,
        status,
        deletedAt: null,
        passwordHash: storedHash,
        userRoles: [
          {
            role: {
              code: 'SCHOOL_ADMIN',
              name: 'Administrador',
              rolePermissions: [{ permission: { code: 'users:manage' } }],
            },
            campus: null,
          },
        ],
      }),
      update: async ({ data }: { data: { passwordHash?: string } }) => {
        if (data.passwordHash !== undefined) {
          storedHash = data.passwordHash;
        }
        return { id: 'user-1' };
      },
    },
    refreshToken: {
      updateMany: async () => {
        revokedCount += 2;
        return { count: 2 };
      },
      create: async () => {
        createdRefreshTokens += 1;
        return { id: `rt-${createdRefreshTokens}` };
      },
    },
  };

  const tenantContextStorage = {
    getPrismaOrThrow: () => mockPrisma,
    getTenantOrThrow: () => ({ id: 'tenant-1', slug: 'demo' }),
  } as unknown as TenantContextStorage;

  const configService = {
    get: (key: string) => {
      if (key === 'JWT_ACCESS_SECRET') return 'test-secret-key-at-least-32-characters-long';
      if (key === 'JWT_ACCESS_TTL') return '15m';
      if (key === 'JWT_REFRESH_TTL_DAYS') return 7;
      return undefined;
    },
  } as unknown as ConfigService<EnvConfig, true>;

  const auditService = {
    logTenant: async (entry: Record<string, unknown>) => {
      auditLogs.push(entry);
    },
  } as unknown as AuditService;

  const service = new TenantAuthService(
    configService,
    tenantContextStorage,
    passwordService,
    {} as MailService,
    auditService,
    {} as StorageService,
  );

  return {
    service,
    passwordService,
    getStoredHash: () => storedHash,
    getRevokedCount: () => revokedCount,
    getCreatedRefreshTokens: () => createdRefreshTokens,
    auditLogs,
  };
}

describe('Cambio de contraseña segura — Validaciones y Servicio Auth', () => {
  it('rechaza contraseñas débiles (sin símbolo, corta, con espacios o sin mayúscula)', () => {
    assert.equal(securePasswordSchema.safeParse('Abc1234').success, false);
    assert.equal(securePasswordSchema.safeParse('Password123').success, false);
    assert.equal(securePasswordSchema.safeParse('password123!').success, false);
    assert.equal(securePasswordSchema.safeParse('PASSWORD123!').success, false);
    assert.equal(securePasswordSchema.safeParse('Pass word1!').success, false);
    assert.equal(securePasswordSchema.safeParse('Segura#2026').success, true);
  });

  it('valida coincidencia y diferencia frente a contraseña actual en changePasswordSchema', () => {
    const mismatch = changePasswordSchema.safeParse({
      currentPassword: 'Actual#2025',
      newPassword: 'Nueva#2026!',
      confirmPassword: 'Otra#2026!',
    });
    assert.equal(mismatch.success, false);
    assert.equal(mismatch.error.issues[0]?.path[0], 'confirmPassword');

    const same = changePasswordSchema.safeParse({
      currentPassword: 'Misma#2026!',
      newPassword: 'Misma#2026!',
      confirmPassword: 'Misma#2026!',
    });
    assert.equal(same.success, false);
    assert.equal(same.error.issues[0]?.path[0], 'newPassword');

    const ok = changePasswordSchema.safeParse({
      currentPassword: 'Actual#2025',
      newPassword: 'Nueva#2026!Secure',
      confirmPassword: 'Nueva#2026!Secure',
    });
    assert.equal(ok.success, true);
    assert.equal(ok.data.revokeOtherSessions, true);
  });

  it('evalúa correctamente los niveles de fortaleza de contraseña', () => {
    const weak = evaluatePasswordStrength('abc');
    assert.equal(weak.isValid, false);
    assert.ok(weak.score <= 1);

    const strong = evaluatePasswordStrength('Clave#2026');
    assert.equal(strong.isValid, true);
    assert.equal(strong.score, 3);

    const veryStrong = evaluatePasswordStrength('ClaveSegura#2026!');
    assert.equal(veryStrong.isValid, true);
    assert.equal(veryStrong.score, 4);
    assert.equal(veryStrong.label, 'Muy segura');
  });

  it('bloquea el cambio de contraseña en modo Vista Previa de Rol (403)', async () => {
    const pw = new PasswordService();
    const { service } = buildAuthServiceHarness(pw.hashPassword('Actual#2025!'));

    await assert.rejects(
      () =>
        service.changeMyPassword(
          makeActor({ previewMode: true }),
          {
            currentPassword: 'Actual#2025!',
            newPassword: 'Nueva#2026!Secure',
            confirmPassword: 'Nueva#2026!Secure',
            revokeOtherSessions: true,
          },
          {},
        ),
      (err: unknown) => err instanceof DomainException && err.getStatus() === 403,
    );
  });

  it('rechaza contraseña actual incorrecta con error de campo y registra auditoría', async () => {
    const pw = new PasswordService();
    const { service, auditLogs } = buildAuthServiceHarness(pw.hashPassword('Actual#2025!'));

    await assert.rejects(
      () =>
        service.changeMyPassword(
          makeActor(),
          {
            currentPassword: 'Incorrecta#2025!',
            newPassword: 'Nueva#2026!Secure',
            confirmPassword: 'Nueva#2026!Secure',
            revokeOtherSessions: true,
          },
          { ipAddress: '127.0.0.1' },
        ),
      (err: unknown) =>
        err instanceof DomainException &&
        err.getStatus() === 400 &&
        err.details?.[0]?.field === 'currentPassword',
    );
    assert.equal(auditLogs.at(-1)?.action, 'AUTH_PASSWORD_CHANGE_FAILED');
  });

  it('actualiza la contraseña con Argon2id, revoca sesiones previas y emite nueva sesión', async () => {
    const pw = new PasswordService();
    const harness = buildAuthServiceHarness(pw.hashPassword('Actual#2025!'));

    const res = await harness.service.changeMyPassword(
      makeActor(),
      {
        currentPassword: 'Actual#2025!',
        newPassword: 'Nueva#2026!Secure',
        confirmPassword: 'Nueva#2026!Secure',
        revokeOtherSessions: true,
      },
      { ipAddress: '127.0.0.1' },
    );

    assert.equal(res.hasPassword, true);
    assert.equal(res.revokedSessionsCount, 2);
    assert.ok(res.accessToken);
    assert.ok(res.refreshToken);
    assert.equal(harness.getCreatedRefreshTokens(), 1);
    assert.equal(pw.verifyPassword('Nueva#2026!Secure', harness.getStoredHash()!), true);
    assert.equal(pw.verifyPassword('Actual#2025!', harness.getStoredHash()!), false);
    assert.equal(harness.auditLogs.at(-1)?.action, 'AUTH_PASSWORD_CHANGED');
  });

  it('permite configurar contraseña inicial sin currentPassword si la cuenta usaba solo OTP', async () => {
    const pw = new PasswordService();
    const harness = buildAuthServiceHarness(null);

    const res = await harness.service.changeMyPassword(
      makeActor(),
      {
        newPassword: 'Primera#2026!Clave',
        confirmPassword: 'Primera#2026!Clave',
        revokeOtherSessions: false,
      },
      {},
    );

    assert.equal(res.hasPassword, true);
    assert.equal(res.revokedSessionsCount, 0);
    assert.equal(res.accessToken, undefined);
    assert.equal(pw.verifyPassword('Primera#2026!Clave', harness.getStoredHash()!), true);
    assert.equal(harness.auditLogs.at(-1)?.action, 'AUTH_PASSWORD_CHANGED');
  });
});
