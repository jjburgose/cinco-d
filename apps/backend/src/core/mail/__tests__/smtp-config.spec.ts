import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigService } from '@nestjs/config';
import { smtpConfigUpsertSchema, smtpTestConnectionSchema } from '@cincod/shared-validation';
import type { EnvConfig } from '../../../config/env.config';
import type { AuditService } from '../../audit/audit.service';
import { EnvelopeCryptoService } from '../../crypto/envelope-crypto.service';
import { DomainException } from '../../exceptions/domain.exception';
import { MailService } from '../mail.service';
import type { MasterPrismaService } from '../../prisma/master-prisma.service';
import type { TenantPrismaManager } from '../../prisma/tenant-prisma.manager';
import type { TenantContextStorage } from '../../tenancy/tenant-context.storage';

const TEST_KEK = 'a'.repeat(64);
const TEST_SMTP_KEY = 'b'.repeat(64);

function makeConfig(overrides: Partial<Record<keyof EnvConfig, unknown>> = {}) {
  const values: Record<string, unknown> = {
    APP_KEK_V1: TEST_KEK,
    SMTP_ENCRYPTION_KEY: TEST_SMTP_KEY,
    SMTP_ENABLED: 'true',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: 1026,
    SMTP_USER: '',
    SMTP_PASS: '',
    SMTP_FROM: 'CINCO D <no-reply@cincod.edu.co>',
    APP_ENV: 'development',
    DEV_LOG_OTP: 'false',
    JWT_ACCESS_SECRET: 'test-jwt-secret-key-at-least-32-chars-long',
    FRONTEND_PORT: 3100,
    PLATFORM_BASE_DOMAIN: 'nexuscloud.com.co',
    PLATFORM_ADMIN_HOSTS: 'app.nexuscloud.com.co',
    PUBLIC_APP_BASE_URL: '',
    GOOGLE_OAUTH_CLIENT_ID: '1234567890-test.apps.googleusercontent.com',
    GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-test-secret',
    GOOGLE_OAUTH_REDIRECT_URI: 'http://localhost:3100/api/oauth/google/smtp/callback',
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService<EnvConfig, true>;
}

describe('Configuración SMTP — Cifrado AES-256-GCM (.env), Zod, Cascada y Google OAuth 2.0', () => {
  it('cifra y descifra credenciales SMTP con clave dedicada SMTP_ENCRYPTION_KEY (.env)', () => {
    const cryptoSvc = new EnvelopeCryptoService(makeConfig());
    const status = cryptoSvc.getSmtpEncryptionStatus();
    assert.equal(status.usesDedicatedKey, true);
    assert.equal(status.envVarName, 'SMTP_ENCRYPTION_KEY');

    const secret = 'AppPass#Smtp2026!SuperSecret';
    const { encrypted, keyVersion } = cryptoSvc.encryptSmtpSecret(secret);
    assert.equal(keyVersion, 1);
    assert.notEqual(encrypted, secret);
    assert.equal(encrypted.includes(secret), false);
    assert.equal(cryptoSvc.decryptSmtpSecret(encrypted), secret);
  });

  it('respalda con APP_KEK_V1 si SMTP_ENCRYPTION_KEY está vacía y sigue descifrando tras activar la clave dedicada', () => {
    const fallbackSvc = new EnvelopeCryptoService(makeConfig({ SMTP_ENCRYPTION_KEY: '' }));
    assert.equal(fallbackSvc.getSmtpEncryptionStatus().usesDedicatedKey, false);
    assert.equal(fallbackSvc.getSmtpEncryptionStatus().envVarName, 'APP_KEK_V1');

    const { encrypted } = fallbackSvc.encryptSmtpSecret('LegacySecret#123');
    const upgradedSvc = new EnvelopeCryptoService(makeConfig({ SMTP_ENCRYPTION_KEY: TEST_SMTP_KEY }));
    assert.equal(upgradedSvc.decryptSmtpSecret(encrypted), 'LegacySecret#123');
  });

  it('valida reglas de smtpConfigUpsertSchema y smtpTestConnectionSchema', () => {
    const missingHost = smtpConfigUpsertSchema.safeParse({
      enabled: true,
      providerPreset: 'CUSTOM',
      authMethod: 'PASSWORD',
      host: '',
      port: 587,
      encryptionMode: 'STARTTLS',
      requireAuth: true,
      username: 'user@colegio.edu.co',
      fromName: 'Colegio',
      fromEmail: 'no-reply@colegio.edu.co',
    });
    assert.equal(missingHost.success, false);
    assert.equal(missingHost.error.issues[0]?.path[0], 'host');

    const validOAuth = smtpConfigUpsertSchema.safeParse({
      enabled: true,
      providerPreset: 'GMAIL',
      authMethod: 'GOOGLE_OAUTH2',
      host: 'smtp.gmail.com',
      port: 465,
      encryptionMode: 'SSL_TLS',
      requireAuth: true,
      fromName: 'NexusCloud CINCO D',
      fromEmail: 'no.reply.nexuscloud@gmail.com',
    });
    assert.equal(validOAuth.success, true);

    const validTest = smtpTestConnectionSchema.safeParse({
      recipientEmail: 'ADMIN@COLEGIO.EDU.CO',
    });
    assert.equal(validTest.success, true);
    assert.equal(validTest.data.recipientEmail, 'admin@colegio.edu.co');
  });

  it('resuelve cascada SMTP (Colegio propio OAuth2 > Plataforma global > Respaldo .env)', async () => {
    const cfg = makeConfig();
    const cryptoSvc = new EnvelopeCryptoService(cfg);
    const platformPass = cryptoSvc.encryptSmtpSecret('platform-pass').encrypted;
    const tenantRefreshToken = cryptoSvc.encryptSmtpSecret('1//google-refresh-token-xyz').encrypted;

    let platformEnabled = true;
    let tenantCustomEnabled = true;

    const mockMaster = {
      platformSmtpConfig: {
        findUnique: async () =>
          platformEnabled
            ? {
                isEnabled: true,
                authMethod: 'PASSWORD',
                host: 'smtp.platform.edu.co',
                port: 587,
                encryptionMode: 'STARTTLS',
                requireAuth: true,
                username: 'global@cincod.edu.co',
                passwordEncrypted: platformPass,
                oauthClientId: null,
                oauthClientSecretEncrypted: null,
                oauthRefreshTokenEncrypted: null,
                oauthConnectedEmail: null,
                fromName: 'CINCO D Global',
                fromEmail: 'global@cincod.edu.co',
                replyToEmail: null,
                connectionTimeoutMs: 10000,
                allowSelfSignedTls: false,
              }
            : null,
      },
    } as unknown as MasterPrismaService;

    const mockTenantStorage = {
      getStore: () => ({
        tenant: { id: 'tenant-1', slug: 'demo' },
        prisma: {
          tenantSmtpConfig: {
            findUnique: async () =>
              tenantCustomEnabled
                ? {
                    useCustomSmtp: true,
                    authMethod: 'GOOGLE_OAUTH2',
                    host: 'smtp.gmail.com',
                    port: 465,
                    encryptionMode: 'SSL_TLS',
                    requireAuth: true,
                    username: 'no.reply.nexuscloud@gmail.com',
                    passwordEncrypted: null,
                    oauthClientId: null,
                    oauthClientSecretEncrypted: null,
                    oauthRefreshTokenEncrypted: tenantRefreshToken,
                    oauthConnectedEmail: 'no.reply.nexuscloud@gmail.com',
                    fromName: 'Colegio Demo',
                    fromEmail: 'no.reply.nexuscloud@gmail.com',
                    replyToEmail: null,
                    connectionTimeoutMs: 10000,
                    allowSelfSignedTls: false,
                  }
                : null,
          },
        },
      }),
    } as unknown as TenantContextStorage;

    const mailSvc = new MailService(
      cfg,
      mockMaster,
      {} as TenantPrismaManager,
      mockTenantStorage,
      cryptoSvc,
      {} as AuditService,
    );

    const r1 = await mailSvc.resolveEffectiveSmtp();
    assert.equal(r1?.source, 'TENANT_CUSTOM');
    assert.equal(r1?.authMethod, 'GOOGLE_OAUTH2');
    assert.equal(r1?.oauthRefreshToken, '1//google-refresh-token-xyz');
    assert.equal(r1?.oauthClientId, '1234567890-test.apps.googleusercontent.com');
    assert.equal(r1?.username, 'no.reply.nexuscloud@gmail.com');

    tenantCustomEnabled = false;
    mailSvc.invalidateTenantCache('tenant-1');
    const r2 = await mailSvc.resolveEffectiveSmtp();
    assert.equal(r2?.source, 'PLATFORM_GLOBAL');
    assert.equal(r2?.host, 'smtp.platform.edu.co');
    assert.equal(r2?.password, 'platform-pass');

    platformEnabled = false;
    mailSvc.invalidatePlatformCache();
    const r3 = await mailSvc.resolveEffectiveSmtp();
    assert.equal(r3?.source, 'ENV_FALLBACK');
    assert.equal(r3?.host, '127.0.0.1');
    assert.equal(r3?.port, 1026);
  });

  it('genera URL firmada Google OAuth 2.0 con scope mail.google.com y rechaza state adulterado', async () => {
    const cfg = makeConfig();
    const cryptoSvc = new EnvelopeCryptoService(cfg);
    const mockMaster = {
      platformSmtpConfig: {
        findUnique: async () => null,
      },
    } as unknown as MasterPrismaService;

    const mailSvc = new MailService(
      cfg,
      mockMaster,
      {} as TenantPrismaManager,
      { getStore: () => undefined } as unknown as TenantContextStorage,
      cryptoSvc,
      {} as AuditService,
    );

    const started = await mailSvc.startGoogleOAuthFlow({
      scope: 'PLATFORM',
      actorId: 'sa-1',
      actorEmail: 'jjburgose@gmail.com',
      dto: {
        loginHint: 'no.reply.nexuscloud@gmail.com',
        returnOrigin: 'https://evil.example.com', // debe ser rechazado por protección Open Redirect
      },
      requestOrigin: 'http://localhost:3100',
    });

    const parsed = new URL(started.authUrl);
    assert.equal(parsed.origin, 'https://accounts.google.com');
    assert.equal(parsed.searchParams.get('access_type'), 'offline');
    assert.equal(parsed.searchParams.get('prompt'), 'consent');
    assert.equal(parsed.searchParams.get('login_hint'), 'no.reply.nexuscloud@gmail.com');
    assert.ok(parsed.searchParams.get('scope')?.includes('https://mail.google.com/'));
    assert.equal(
      parsed.searchParams.get('redirect_uri'),
      'http://localhost:3100/api/oauth/google/smtp/callback',
    );

    // Cancelación del usuario debe redirigir al origen seguro (localhost:3100, NO evil.example.com)
    const cancelResult = await mailSvc.completeGoogleOAuthCallback({
      state: parsed.searchParams.get('state')!,
      error: 'access_denied',
    });
    assert.ok(cancelResult.redirectUrl.startsWith('http://localhost:3100/superadmin?section=SMTP'));
    assert.ok(cancelResult.redirectUrl.includes('oauth_status=error'));

    // State adulterado debe rechazarse con 401
    await assert.rejects(
      () => mailSvc.completeGoogleOAuthCallback({ state: 'tampered.jwt.token', code: 'abc' }),
      (err: unknown) => err instanceof DomainException && err.getStatus() === 401,
    );
  });
});
