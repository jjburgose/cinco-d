import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import * as jwt from 'jsonwebtoken';
import * as nodemailer from 'nodemailer';
import { ErrorCode, type ResolvedTenantContext } from '@cincod/shared-types';
import type {
  GoogleSmtpOauthStartInput,
  SmtpAuthMethod,
  SmtpConfigUpsertInput,
  SmtpEncryptionMode,
  SmtpProviderPreset,
  SmtpTestConnectionInput,
} from '@cincod/shared-validation';
import type { EnvConfig } from '../../config/env.config';
import { AuditService } from '../audit/audit.service';
import {
  EnvelopeCryptoService,
  type SmtpEncryptionKeyStatus,
} from '../crypto/envelope-crypto.service';
import { DomainException } from '../exceptions/domain.exception';
import { MasterPrismaService } from '../prisma/master-prisma.service';
import { TenantPrismaManager } from '../prisma/tenant-prisma.manager';
import { TenantContextStorage } from '../tenancy/tenant-context.storage';

export interface SendOtpEmailParams {
  to: string;
  code: string;
  purpose: 'LOGIN' | 'PASSWORD_SETUP' | 'PUBLIC_REGISTER';
  schoolName?: string;
  expiryMinutes: number;
}

export interface SendGenericEmailParams {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

export type SmtpEffectiveSource =
  | 'TENANT_CUSTOM'
  | 'PLATFORM_GLOBAL'
  | 'ENV_FALLBACK'
  | 'DISABLED';

export interface ResolvedSmtpRuntimeConfig {
  source: SmtpEffectiveSource;
  authMethod: SmtpAuthMethod;
  host: string;
  port: number;
  encryptionMode: SmtpEncryptionMode;
  requireAuth: boolean;
  username?: string;
  password?: string;
  oauthClientId?: string;
  oauthClientSecret?: string;
  oauthRefreshToken?: string;
  oauthConnectedEmail?: string;
  fromName: string;
  fromEmail: string;
  replyToEmail?: string | null;
  connectionTimeoutMs: number;
  allowSelfSignedTls: boolean;
}

export interface SmtpConfigViewDto {
  enabled: boolean;
  providerPreset: SmtpProviderPreset;
  authMethod: SmtpAuthMethod;
  host: string;
  port: number;
  encryptionMode: SmtpEncryptionMode;
  requireAuth: boolean;
  username: string;
  hasPassword: boolean;
  oauthClientId: string;
  hasOauthClientSecret: boolean;
  oauthConnected: boolean;
  oauthConnectedEmail: string | null;
  oauthConnectedAt: string | null;
  fromName: string;
  fromEmail: string;
  replyToEmail: string;
  connectionTimeoutMs: number;
  allowSelfSignedTls: boolean;
  lastTestedAt: string | null;
  lastTestStatus: 'SUCCESS' | 'FAILED' | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
}

export interface GoogleOAuthSetupInfoDto {
  envConfigured: boolean;
  envClientIdPreview: string | null;
  redirectUri: string;
  jsOrigin: string;
  scopes: readonly string[];
}

export interface PlatformSmtpResponseDto {
  config: SmtpConfigViewDto;
  effectiveSource: SmtpEffectiveSource;
  encryptionKeyStatus: SmtpEncryptionKeyStatus;
  googleOAuth: GoogleOAuthSetupInfoDto;
  envFallback: {
    enabled: boolean;
    host: string;
    port: number;
    fromAddress: string;
  };
}

export interface TenantSmtpResponseDto {
  config: SmtpConfigViewDto;
  effectiveSource: SmtpEffectiveSource;
  encryptionKeyStatus: SmtpEncryptionKeyStatus;
  googleOAuth: GoogleOAuthSetupInfoDto;
  platformFallback: {
    available: boolean;
    source: 'PLATFORM_GLOBAL' | 'ENV_FALLBACK' | 'DISABLED';
    fromName: string | null;
  };
}

export interface SmtpTestResultDto {
  ok: boolean;
  source: SmtpEffectiveSource;
  authMethod: SmtpAuthMethod;
  host: string;
  port: number;
  encryptionMode: SmtpEncryptionMode;
  sentTo: string;
  messageId: string | null;
  latencyMs: number;
  verifiedAt: string;
  message: string;
}

interface GoogleOAuthStatePayload {
  purpose: 'GOOGLE_SMTP_OAUTH';
  scope: 'PLATFORM' | 'TENANT';
  tenantId?: string;
  actorId: string;
  actorEmail: string;
  returnOrigin: string;
  returnPath: '/superadmin' | '/admin';
  returnSection: 'SMTP' | 'CONFIG_SMTP';
  redirectUri: string;
  nonce: string;
}

interface CachedEntry<T> {
  value: T;
  expiresAt: number;
}

interface CachedAccessToken {
  accessToken: string;
  expiresAt: number;
}

const SMTP_CACHE_TTL_MS = 30_000;
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_SMTP_OAUTH_SCOPES = ['https://mail.google.com/', 'openid', 'email'] as const;

function parseFromAddress(raw: string): { fromName: string; fromEmail: string } {
  const match = raw.match(/^\s*"?([^"<]+?)"?\s*<([^>]+)>\s*$/);
  if (match) {
    return {
      fromName: match[1].trim() || 'CINCO D',
      fromEmail: match[2].trim().toLowerCase(),
    };
  }
  const clean = raw.trim().toLowerCase();
  return {
    fromName: 'CINCO D',
    fromEmail: clean.includes('@') ? clean : 'no-reply@cincod.edu.co',
  };
}

function formatFromHeader(fromName: string, fromEmail: string): string {
  const safeName = fromName.replace(/["\r\n]/g, '').trim();
  const safeEmail = fromEmail.replace(/[\r\n]/g, '').trim();
  return safeName ? `"${safeName}" <${safeEmail}>` : safeEmail;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskClientId(clientId: string): string | null {
  const clean = clientId.trim();
  if (!clean) return null;
  if (clean.length <= 18) return `${clean.slice(0, 6)}...`;
  return `${clean.slice(0, 12)}...${clean.slice(-16)}`;
}

function normalizeEncryptionMode(raw?: string | null): SmtpEncryptionMode {
  if (raw === 'SSL_TLS' || raw === 'NONE' || raw === 'STARTTLS') {
    return raw;
  }
  return 'STARTTLS';
}

function normalizeAuthMethod(raw?: string | null): SmtpAuthMethod {
  return raw === 'GOOGLE_OAUTH2' ? 'GOOGLE_OAUTH2' : 'PASSWORD';
}

function normalizeProviderPreset(raw?: string | null): SmtpProviderPreset {
  const valid: readonly string[] = [
    'CUSTOM',
    'GMAIL',
    'OUTLOOK',
    'BREVO',
    'RESEND',
    'MAILGUN',
    'SES',
    'MAILPIT',
  ];
  return raw && valid.includes(raw) ? (raw as SmtpProviderPreset) : 'CUSTOM';
}

function toSafeView(
  row: {
    providerPreset: string;
    authMethod: string;
    host: string;
    port: number;
    encryptionMode: string;
    requireAuth: boolean;
    username: string | null;
    passwordEncrypted: string | null;
    oauthClientId: string | null;
    oauthClientSecretEncrypted: string | null;
    oauthRefreshTokenEncrypted: string | null;
    oauthConnectedEmail: string | null;
    oauthConnectedAt: Date | null;
    fromName: string;
    fromEmail: string;
    replyToEmail: string | null;
    connectionTimeoutMs: number;
    allowSelfSignedTls: boolean;
    lastTestedAt: Date | null;
    lastTestStatus: string | null;
    lastTestMessage: string | null;
    updatedAt: Date;
  } | null,
  enabled: boolean,
  defaults: { fromName: string; fromEmail: string },
): SmtpConfigViewDto {
  if (!row) {
    return {
      enabled: false,
      providerPreset: 'CUSTOM',
      authMethod: 'PASSWORD',
      host: '',
      port: 587,
      encryptionMode: 'STARTTLS',
      requireAuth: true,
      username: '',
      hasPassword: false,
      oauthClientId: '',
      hasOauthClientSecret: false,
      oauthConnected: false,
      oauthConnectedEmail: null,
      oauthConnectedAt: null,
      fromName: defaults.fromName,
      fromEmail: defaults.fromEmail,
      replyToEmail: '',
      connectionTimeoutMs: 10000,
      allowSelfSignedTls: false,
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
    };
  }

  return {
    enabled,
    providerPreset: normalizeProviderPreset(row.providerPreset),
    authMethod: normalizeAuthMethod(row.authMethod),
    host: row.host,
    port: row.port,
    encryptionMode: normalizeEncryptionMode(row.encryptionMode),
    requireAuth: row.requireAuth,
    username: row.username ?? '',
    hasPassword: Boolean(row.passwordEncrypted),
    oauthClientId: row.oauthClientId ?? '',
    hasOauthClientSecret: Boolean(row.oauthClientSecretEncrypted),
    oauthConnected: Boolean(row.oauthRefreshTokenEncrypted && row.oauthConnectedEmail),
    oauthConnectedEmail: row.oauthConnectedEmail ?? null,
    oauthConnectedAt: row.oauthConnectedAt ? row.oauthConnectedAt.toISOString() : null,
    fromName: row.fromName,
    fromEmail: row.fromEmail,
    replyToEmail: row.replyToEmail ?? '',
    connectionTimeoutMs: row.connectionTimeoutMs,
    allowSelfSignedTls: row.allowSelfSignedTls,
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    lastTestStatus:
      row.lastTestStatus === 'SUCCESS' || row.lastTestStatus === 'FAILED'
        ? row.lastTestStatus
        : null,
    lastTestMessage: row.lastTestMessage ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly envSmtpEnabled: boolean;
  private readonly envSmtpHost: string;
  private readonly envSmtpPort: number;
  private readonly envSmtpUser?: string;
  private readonly envSmtpPass?: string;
  private readonly envFromRaw: string;
  private readonly devLogOtp: boolean;
  private readonly jwtSecret: string;
  private readonly frontendPort: number;
  private readonly platformBaseDomain: string;
  private readonly platformAdminHosts: Set<string>;
  private readonly publicAppBaseUrl: string;
  private readonly isDev: boolean;
  private readonly envGoogleClientId: string;
  private readonly envGoogleClientSecret: string;
  private readonly envGoogleRedirectUri: string;

  private platformCache: CachedEntry<ResolvedSmtpRuntimeConfig | null> | null = null;
  private readonly tenantCache = new Map<string, CachedEntry<ResolvedSmtpRuntimeConfig | null>>();
  private readonly oauthAccessTokenCache = new Map<string, CachedAccessToken>();

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantPrismaManager: TenantPrismaManager,
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly envelopeCrypto: EnvelopeCryptoService,
    private readonly auditService: AuditService,
  ) {
    this.envSmtpEnabled = this.configService.get('SMTP_ENABLED', { infer: true }) === 'true';
    this.envSmtpHost = this.configService.get('SMTP_HOST', { infer: true });
    this.envSmtpPort = this.configService.get('SMTP_PORT', { infer: true });
    this.envSmtpUser = this.configService.get('SMTP_USER', { infer: true });
    this.envSmtpPass = this.configService.get('SMTP_PASS', { infer: true });
    this.envFromRaw = this.configService.get('SMTP_FROM', { infer: true });
    this.isDev = this.configService.get('APP_ENV', { infer: true }) === 'development';
    this.devLogOtp =
      this.isDev && this.configService.get('DEV_LOG_OTP', { infer: true }) === 'true';
    this.jwtSecret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
    this.frontendPort = this.configService.get('FRONTEND_PORT', { infer: true }) ?? 3100;
    this.platformBaseDomain = (
      this.configService.get('PLATFORM_BASE_DOMAIN', { infer: true }) || 'cincod.local'
    ).toLowerCase();
    const rawAdminHosts = this.configService.get('PLATFORM_ADMIN_HOSTS', { infer: true }) || '';
    this.platformAdminHosts = new Set(
      rawAdminHosts
        .split(',')
        .map((h) => h.trim().toLowerCase())
        .filter(Boolean),
    );
    this.publicAppBaseUrl = (
      this.configService.get('PUBLIC_APP_BASE_URL', { infer: true }) || ''
    )
      .trim()
      .replace(/\/+$/, '');
    this.envGoogleClientId = (
      this.configService.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true }) || ''
    ).trim();
    this.envGoogleClientSecret = (
      this.configService.get('GOOGLE_OAUTH_CLIENT_SECRET', { infer: true }) || ''
    ).trim();
    this.envGoogleRedirectUri = (
      this.configService.get('GOOGLE_OAUTH_REDIRECT_URI', { infer: true }) || ''
    ).trim();
  }

  invalidatePlatformCache(): void {
    this.platformCache = null;
    this.oauthAccessTokenCache.clear();
  }

  invalidateTenantCache(tenantId: string): void {
    this.tenantCache.delete(tenantId);
    this.oauthAccessTokenCache.clear();
  }

  getGoogleOAuthSetupInfo(requestOrigin?: string): GoogleOAuthSetupInfoDto {
    const redirectUri = this.resolveGoogleRedirectUri(requestOrigin);
    let jsOrigin = `http://localhost:${this.frontendPort}`;
    try {
      jsOrigin = new URL(redirectUri).origin;
    } catch {
      // Mantener origen por defecto
    }

    return {
      envConfigured: Boolean(this.envGoogleClientId && this.envGoogleClientSecret),
      envClientIdPreview: maskClientId(this.envGoogleClientId),
      redirectUri,
      jsOrigin,
      scopes: GOOGLE_SMTP_OAUTH_SCOPES,
    };
  }

  resolveGoogleRedirectUri(requestOrigin?: string): string {
    if (this.envGoogleRedirectUri) {
      return this.envGoogleRedirectUri;
    }
    if (this.publicAppBaseUrl) {
      return `${this.publicAppBaseUrl}/api/oauth/google/smtp/callback`;
    }
    if (requestOrigin) {
      try {
        const parsed = new URL(requestOrigin);
        return `${parsed.origin}/api/oauth/google/smtp/callback`;
      } catch {
        // continuar con fallback local
      }
    }
    return `http://localhost:${this.frontendPort}/api/oauth/google/smtp/callback`;
  }

  private sanitizeReturnOrigin(
    candidateOrigin: string | undefined,
    fallbackOrigin: string,
    extraAllowedHosts: string[] = [],
  ): string {
    if (!candidateOrigin) return fallbackOrigin;
    try {
      const parsed = new URL(candidateOrigin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return fallbackOrigin;
      }
      const host = parsed.hostname.toLowerCase();
      const allowedHosts = new Set<string>([
        this.platformBaseDomain,
        `www.${this.platformBaseDomain}`,
        ...Array.from(this.platformAdminHosts),
        ...extraAllowedHosts.map((h) => h.toLowerCase()).filter(Boolean),
      ]);

      for (const configuredUrl of [this.publicAppBaseUrl, this.envGoogleRedirectUri]) {
        if (!configuredUrl) continue;
        try {
          allowedHosts.add(new URL(configuredUrl).hostname.toLowerCase());
        } catch {
          // ignorar URL malformada
        }
      }

      if (
        (this.isDev && (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost'))) ||
        allowedHosts.has(host) ||
        host.endsWith(`.${this.platformBaseDomain}`)
      ) {
        return parsed.origin;
      }
    } catch {
      // ignorar URL inválida
    }
    return fallbackOrigin;
  }

  private getEnvFallbackRuntime(): ResolvedSmtpRuntimeConfig | null {
    if (!this.envSmtpEnabled || !this.envSmtpHost) {
      return null;
    }
    const { fromName, fromEmail } = parseFromAddress(this.envFromRaw);
    const encryptionMode: SmtpEncryptionMode =
      this.envSmtpPort === 465
        ? 'SSL_TLS'
        : this.envSmtpPort === 1025 || this.envSmtpPort === 1026
          ? 'NONE'
          : 'STARTTLS';

    return {
      source: 'ENV_FALLBACK',
      authMethod: 'PASSWORD',
      host: this.envSmtpHost,
      port: this.envSmtpPort,
      encryptionMode,
      requireAuth: Boolean(this.envSmtpUser),
      username: this.envSmtpUser || undefined,
      password: this.envSmtpPass || undefined,
      fromName,
      fromEmail,
      replyToEmail: null,
      connectionTimeoutMs: 10000,
      allowSelfSignedTls: false,
    };
  }

  private decryptOptionalSecret(encrypted: string | null | undefined, label: string): string | undefined {
    if (!encrypted) return undefined;
    try {
      return this.envelopeCrypto.decryptSmtpSecret(encrypted);
    } catch (err) {
      this.logger.error(
        `No fue posible descifrar secreto SMTP (${label}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return undefined;
    }
  }

  private resolveOAuthClientPair(row?: {
    oauthClientId: string | null;
    oauthClientSecretEncrypted: string | null;
  } | null): { clientId: string; clientSecret: string } {
    const dbClientId = row?.oauthClientId?.trim() || '';
    const dbClientSecret =
      this.decryptOptionalSecret(row?.oauthClientSecretEncrypted, 'oauthClientSecret') || '';

    return {
      clientId: dbClientId || this.envGoogleClientId,
      clientSecret: dbClientSecret || this.envGoogleClientSecret,
    };
  }

  private buildRuntimeFromRecord(
    source: 'PLATFORM_GLOBAL' | 'TENANT_CUSTOM',
    row: {
      authMethod: string;
      host: string;
      port: number;
      encryptionMode: string;
      requireAuth: boolean;
      username: string | null;
      passwordEncrypted: string | null;
      oauthClientId: string | null;
      oauthClientSecretEncrypted: string | null;
      oauthRefreshTokenEncrypted: string | null;
      oauthConnectedEmail: string | null;
      fromName: string;
      fromEmail: string;
      replyToEmail: string | null;
      connectionTimeoutMs: number;
      allowSelfSignedTls: boolean;
    },
  ): ResolvedSmtpRuntimeConfig {
    const authMethod = normalizeAuthMethod(row.authMethod);
    const decryptedPassword = this.decryptOptionalSecret(row.passwordEncrypted, `${source}:password`);
    const { clientId, clientSecret } = this.resolveOAuthClientPair(row);
    const decryptedRefreshToken = this.decryptOptionalSecret(
      row.oauthRefreshTokenEncrypted,
      `${source}:oauthRefreshToken`,
    );

    const effectiveHost =
      row.host.trim() || (authMethod === 'GOOGLE_OAUTH2' ? 'smtp.gmail.com' : '');
    const effectiveUser =
      authMethod === 'GOOGLE_OAUTH2'
        ? row.oauthConnectedEmail?.trim() || row.username?.trim() || undefined
        : row.username?.trim() || undefined;

    return {
      source,
      authMethod,
      host: effectiveHost,
      port: row.port || (authMethod === 'GOOGLE_OAUTH2' ? 465 : 587),
      encryptionMode: normalizeEncryptionMode(row.encryptionMode),
      requireAuth: authMethod === 'GOOGLE_OAUTH2' ? true : row.requireAuth,
      username: effectiveUser,
      password: decryptedPassword,
      oauthClientId: clientId || undefined,
      oauthClientSecret: clientSecret || undefined,
      oauthRefreshToken: decryptedRefreshToken,
      oauthConnectedEmail: row.oauthConnectedEmail?.trim() || undefined,
      fromName: row.fromName.trim() || 'CINCO D',
      fromEmail: row.fromEmail.trim() || effectiveUser || 'no-reply@cincod.edu.co',
      replyToEmail: row.replyToEmail?.trim() || null,
      connectionTimeoutMs: row.connectionTimeoutMs || 10000,
      allowSelfSignedTls: row.allowSelfSignedTls,
    };
  }

  private isRuntimeReady(runtime: ResolvedSmtpRuntimeConfig): boolean {
    if (!runtime.host) return false;
    if (runtime.authMethod === 'GOOGLE_OAUTH2') {
      return Boolean(
        runtime.username &&
          runtime.oauthClientId &&
          runtime.oauthClientSecret &&
          runtime.oauthRefreshToken,
      );
    }
    return true;
  }

  private async getPlatformRuntime(): Promise<ResolvedSmtpRuntimeConfig | null> {
    const now = Date.now();
    if (this.platformCache && this.platformCache.expiresAt > now) {
      return this.platformCache.value;
    }

    try {
      const row = await this.masterPrisma.platformSmtpConfig.findUnique({
        where: { configKey: 'DEFAULT' },
      });
      const candidate =
        row && row.isEnabled ? this.buildRuntimeFromRecord('PLATFORM_GLOBAL', row) : null;
      const resolved = candidate && this.isRuntimeReady(candidate) ? candidate : null;
      this.platformCache = { value: resolved, expiresAt: now + SMTP_CACHE_TTL_MS };
      return resolved;
    } catch (err) {
      this.logger.warn(
        `Error consultando adm_smtp_config: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  private async getTenantRuntime(): Promise<ResolvedSmtpRuntimeConfig | null> {
    const store = this.tenantContextStorage.getStore();
    if (!store) return null;

    const now = Date.now();
    const cached = this.tenantCache.get(store.tenant.id);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    try {
      const row = await store.prisma.tenantSmtpConfig.findUnique({
        where: { configKey: 'DEFAULT' },
      });
      const candidate =
        row && row.useCustomSmtp ? this.buildRuntimeFromRecord('TENANT_CUSTOM', row) : null;
      const resolved = candidate && this.isRuntimeReady(candidate) ? candidate : null;
      this.tenantCache.set(store.tenant.id, { value: resolved, expiresAt: now + SMTP_CACHE_TTL_MS });
      return resolved;
    } catch (err) {
      this.logger.warn(
        `Error consultando cfg_smtp (${store.tenant.slug}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /**
   * Cascada de resolución dinámica:
   * 1) SMTP propio del colegio (cfg_smtp si useCustomSmtp=true)
   * 2) SMTP global de plataforma (db_cincod.adm_smtp_config si isEnabled=true)
   * 3) Respaldo .env (SMTP_ENABLED=true)
   */
  async resolveEffectiveSmtp(options?: {
    skipTenant?: boolean;
  }): Promise<ResolvedSmtpRuntimeConfig | null> {
    if (!options?.skipTenant) {
      const tenantRuntime = await this.getTenantRuntime();
      if (tenantRuntime) return tenantRuntime;
    }

    const platformRuntime = await this.getPlatformRuntime();
    if (platformRuntime) return platformRuntime;

    return this.getEnvFallbackRuntime();
  }

  private async fetchGoogleOAuthAccessToken(cfg: ResolvedSmtpRuntimeConfig): Promise<CachedAccessToken> {
    if (!cfg.oauthClientId || !cfg.oauthClientSecret || !cfg.oauthRefreshToken) {
      throw new Error(
        'Faltan credenciales de Google OAuth 2.0 (Client ID, Client Secret o Refresh Token). Conecta nuevamente la cuenta Google.',
      );
    }

    const cacheKey = `${cfg.oauthClientId}:${cfg.username ?? ''}`;
    const cached = this.oauthAccessTokenCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      return cached;
    }

    const body = new URLSearchParams({
      client_id: cfg.oauthClientId,
      client_secret: cfg.oauthClientSecret,
      refresh_token: cfg.oauthRefreshToken,
      grant_type: 'refresh_token',
    });

    const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!response.ok || !data.access_token) {
      if (data.error === 'invalid_grant') {
        throw new Error(
          'El token de autorización de Google expiró o fue revocado (invalid_grant). Pulsa "Conectar con Google" para renovarlo; si la app está en modo Prueba en Google Cloud, recuerda pasarla a Producción.',
        );
      }
      if (data.error === 'invalid_client') {
        throw new Error(
          'Client ID o Client Secret de Google OAuth 2.0 inválidos (invalid_client). Verifica tus credenciales.',
        );
      }
      throw new Error(
        `Google OAuth rechazó la renovación del token: ${data.error_description || data.error || `HTTP ${response.status}`}`,
      );
    }

    const ttlSec = typeof data.expires_in === 'number' && data.expires_in > 60 ? data.expires_in : 3500;
    const entry: CachedAccessToken = {
      accessToken: data.access_token,
      expiresAt: Date.now() + ttlSec * 1000,
    };
    this.oauthAccessTokenCache.set(cacheKey, entry);
    return entry;
  }

  private async createTransportAsync(cfg: ResolvedSmtpRuntimeConfig): Promise<nodemailer.Transporter> {
    const isSsl = cfg.encryptionMode === 'SSL_TLS';
    const isStartTls = cfg.encryptionMode === 'STARTTLS';
    const isNone = cfg.encryptionMode === 'NONE';

    if (cfg.authMethod === 'GOOGLE_OAUTH2') {
      const tokenEntry = await this.fetchGoogleOAuthAccessToken(cfg);
      return nodemailer.createTransport({
        host: cfg.host || 'smtp.gmail.com',
        port: cfg.port || 465,
        secure: isSsl,
        requireTLS: isStartTls,
        ignoreTLS: isNone,
        connectionTimeout: cfg.connectionTimeoutMs,
        greetingTimeout: cfg.connectionTimeoutMs,
        socketTimeout: Math.max(cfg.connectionTimeoutMs, 15000),
        ...(cfg.allowSelfSignedTls ? { tls: { rejectUnauthorized: false } } : {}),
        auth: {
          type: 'OAuth2',
          user: cfg.oauthConnectedEmail || cfg.username || cfg.fromEmail,
          clientId: cfg.oauthClientId,
          clientSecret: cfg.oauthClientSecret,
          refreshToken: cfg.oauthRefreshToken,
          accessToken: tokenEntry.accessToken,
          expires: tokenEntry.expiresAt,
        },
      });
    }

    return nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: isSsl,
      requireTLS: isStartTls,
      ignoreTLS: isNone,
      connectionTimeout: cfg.connectionTimeoutMs,
      greetingTimeout: cfg.connectionTimeoutMs,
      socketTimeout: Math.max(cfg.connectionTimeoutMs, 15000),
      ...(cfg.allowSelfSignedTls ? { tls: { rejectUnauthorized: false } } : {}),
      ...(cfg.requireAuth && cfg.username
        ? {
            auth: {
              user: cfg.username,
              pass: cfg.password ?? '',
            },
          }
        : {}),
    });
  }

  // ---------------------------------------------------------------------------
  // FLUJO GOOGLE OAUTH 2.0 (INICIO, CALLBACK Y DESCONEXIÓN)
  // ---------------------------------------------------------------------------

  async startGoogleOAuthFlow(params: {
    scope: 'PLATFORM' | 'TENANT';
    actorId: string;
    actorEmail: string;
    dto: GoogleSmtpOauthStartInput;
    requestOrigin?: string;
  }): Promise<{ authUrl: string; redirectUri: string }> {
    const isPlatform = params.scope === 'PLATFORM';
    let tenantId: string | undefined;
    let tenantExtraHosts: string[] = [];

    let existingRow: {
      oauthClientId: string | null;
      oauthClientSecretEncrypted: string | null;
      fromName: string;
      fromEmail: string;
      username: string | null;
      oauthConnectedEmail: string | null;
    } | null = null;

    if (isPlatform) {
      existingRow = await this.masterPrisma.platformSmtpConfig.findUnique({
        where: { configKey: 'DEFAULT' },
      });
    } else {
      const tenant = this.tenantContextStorage.getTenantOrThrow();
      const prisma = this.tenantContextStorage.getPrismaOrThrow();
      tenantId = tenant.id;
      const masterTenant = await this.masterPrisma.tenant.findUnique({
        where: { id: tenant.id },
        select: { customDomain: true },
      });
      if (masterTenant?.customDomain) {
        tenantExtraHosts = [masterTenant.customDomain];
      }
      existingRow = await prisma.tenantSmtpConfig.findUnique({
        where: { configKey: 'DEFAULT' },
      });
    }

    const dtoClientId = params.dto.oauthClientId?.trim() || '';
    const dtoClientSecret = params.dto.oauthClientSecret?.trim() || '';

    // Persistir credenciales OAuth proporcionadas en el formulario antes de salir a Google
    if (dtoClientId || dtoClientSecret) {
      const nextClientId = dtoClientId || existingRow?.oauthClientId || null;
      const nextSecretEncrypted = dtoClientSecret
        ? this.envelopeCrypto.encryptSmtpSecret(dtoClientSecret).encrypted
        : existingRow?.oauthClientSecretEncrypted ?? null;

      const defaultFrom = parseFromAddress(this.envFromRaw);
      const nextFromName =
        params.dto.fromName?.trim() || existingRow?.fromName || defaultFrom.fromName;
      const nextFromEmail =
        params.dto.fromEmail?.trim() ||
        params.dto.loginHint?.trim() ||
        existingRow?.fromEmail ||
        defaultFrom.fromEmail;

      if (isPlatform) {
        await this.masterPrisma.platformSmtpConfig.upsert({
          where: { configKey: 'DEFAULT' },
          create: {
            configKey: 'DEFAULT',
            isEnabled: false,
            providerPreset: 'GMAIL',
            authMethod: 'GOOGLE_OAUTH2',
            host: 'smtp.gmail.com',
            port: 465,
            encryptionMode: 'SSL_TLS',
            requireAuth: true,
            username: params.dto.loginHint ?? null,
            oauthClientId: nextClientId,
            oauthClientSecretEncrypted: nextSecretEncrypted,
            fromName: nextFromName,
            fromEmail: nextFromEmail,
            updatedById: params.actorId,
          },
          update: {
            authMethod: 'GOOGLE_OAUTH2',
            providerPreset: 'GMAIL',
            ...(nextClientId ? { oauthClientId: nextClientId } : {}),
            ...(dtoClientSecret ? { oauthClientSecretEncrypted: nextSecretEncrypted } : {}),
            updatedById: params.actorId,
          },
        });
        existingRow = await this.masterPrisma.platformSmtpConfig.findUnique({
          where: { configKey: 'DEFAULT' },
        });
      } else {
        const prisma = this.tenantContextStorage.getPrismaOrThrow();
        await prisma.tenantSmtpConfig.upsert({
          where: { configKey: 'DEFAULT' },
          create: {
            configKey: 'DEFAULT',
            useCustomSmtp: false,
            providerPreset: 'GMAIL',
            authMethod: 'GOOGLE_OAUTH2',
            host: 'smtp.gmail.com',
            port: 465,
            encryptionMode: 'SSL_TLS',
            requireAuth: true,
            username: params.dto.loginHint ?? null,
            oauthClientId: nextClientId,
            oauthClientSecretEncrypted: nextSecretEncrypted,
            fromName: nextFromName,
            fromEmail: nextFromEmail,
            updatedById: params.actorId,
          },
          update: {
            authMethod: 'GOOGLE_OAUTH2',
            providerPreset: 'GMAIL',
            ...(nextClientId ? { oauthClientId: nextClientId } : {}),
            ...(dtoClientSecret ? { oauthClientSecretEncrypted: nextSecretEncrypted } : {}),
            updatedById: params.actorId,
          },
        });
        existingRow = await prisma.tenantSmtpConfig.findUnique({
          where: { configKey: 'DEFAULT' },
        });
      }
    }

    const { clientId, clientSecret } = this.resolveOAuthClientPair(existingRow);
    if (!clientId || !clientSecret) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Configura GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en el .env (o ingrésalos en la sección Google OAuth 2.0 del formulario) antes de conectar con Google.',
        HttpStatus.BAD_REQUEST,
        [
          ...(!clientId
            ? [{ field: 'oauthClientId', message: 'Falta el Client ID de Google OAuth 2.0.' }]
            : []),
          ...(!clientSecret
            ? [{ field: 'oauthClientSecret', message: 'Falta el Client Secret de Google OAuth 2.0.' }]
            : []),
        ],
      );
    }

    const fallbackOrigin = this.publicAppBaseUrl || `http://localhost:${this.frontendPort}`;
    const returnOrigin = this.sanitizeReturnOrigin(
      params.dto.returnOrigin || params.requestOrigin,
      fallbackOrigin,
      tenantExtraHosts,
    );
    const redirectUri = this.resolveGoogleRedirectUri(returnOrigin);

    const statePayload: GoogleOAuthStatePayload = {
      purpose: 'GOOGLE_SMTP_OAUTH',
      scope: params.scope,
      ...(tenantId ? { tenantId } : {}),
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      returnOrigin,
      returnPath: isPlatform ? '/superadmin' : '/admin',
      returnSection: isPlatform ? 'SMTP' : 'CONFIG_SMTP',
      redirectUri,
      nonce: randomUUID(),
    };

    const signedState = jwt.sign(statePayload, this.jwtSecret, { expiresIn: '10m' });

    const loginHint =
      params.dto.loginHint?.trim() ||
      existingRow?.oauthConnectedEmail?.trim() ||
      existingRow?.username?.trim() ||
      undefined;

    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: GOOGLE_SMTP_OAUTH_SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state: signedState,
      ...(loginHint ? { login_hint: loginHint } : {}),
    });

    return {
      authUrl: `${GOOGLE_AUTH_ENDPOINT}?${query.toString()}`,
      redirectUri,
    };
  }

  async completeGoogleOAuthCallback(params: {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
    ipAddress?: string;
    requestId?: string;
  }): Promise<{ redirectUrl: string }> {
    if (!params.state) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Parámetro state de OAuth 2.0 faltante.',
        HttpStatus.BAD_REQUEST,
      );
    }

    let decoded: GoogleOAuthStatePayload;
    try {
      const payload = jwt.verify(params.state, this.jwtSecret) as Partial<GoogleOAuthStatePayload>;
      if (payload.purpose !== 'GOOGLE_SMTP_OAUTH' || !payload.returnOrigin || !payload.returnPath) {
        throw new Error('State inválido');
      }
      decoded = payload as GoogleOAuthStatePayload;
    } catch {
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'El enlace de autorización OAuth 2.0 expiró o no es válido. Inicia la conexión nuevamente desde CINCO D.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const buildReturnUrl = (qs: Record<string, string>) => {
      const url = new URL(`${decoded.returnOrigin}${decoded.returnPath}`);
      url.searchParams.set('section', decoded.returnSection);
      for (const [k, v] of Object.entries(qs)) {
        url.searchParams.set(k, v);
      }
      return url.toString();
    };

    if (params.error) {
      const reason =
        params.error === 'access_denied'
          ? 'Autorización cancelada por el usuario en Google.'
          : params.errorDescription || params.error;
      return {
        redirectUrl: buildReturnUrl({
          oauth_status: 'error',
          oauth_error: reason.slice(0, 220),
        }),
      };
    }

    if (!params.code) {
      return {
        redirectUrl: buildReturnUrl({
          oauth_status: 'error',
          oauth_error: 'Google no devolvió el código de autorización.',
        }),
      };
    }

    try {
      let tenantCtx: ResolvedTenantContext | null = null;
      let existingRow: {
        oauthClientId: string | null;
        oauthClientSecretEncrypted: string | null;
        oauthRefreshTokenEncrypted: string | null;
        fromName: string;
        fromEmail: string;
      } | null = null;

      if (decoded.scope === 'PLATFORM') {
        existingRow = await this.masterPrisma.platformSmtpConfig.findUnique({
          where: { configKey: 'DEFAULT' },
        });
      } else {
        if (!decoded.tenantId) {
          throw new Error('Falta identificador de colegio en el estado OAuth.');
        }
        const tenant = await this.masterPrisma.tenant.findUnique({
          where: { id: decoded.tenantId },
        });
        if (!tenant || tenant.deletedAt || tenant.status !== 'ACTIVE') {
          throw new Error('Institución no encontrada o inactiva.');
        }
        tenantCtx = {
          id: tenant.id,
          slug: tenant.slug,
          subdomain: tenant.subdomain,
          name: tenant.name,
          dbName: tenant.dbName,
          dbHost: tenant.dbHost,
          dbPort: tenant.dbPort,
          dbUser: tenant.dbUser,
          dbPasswordEncrypted: tenant.dbPasswordEncrypted,
          dbKeyVersion: tenant.dbKeyVersion,
          normativePreset: tenant.normativePreset,
          timezone: tenant.timezone,
          locale: tenant.locale,
          currencyCode: tenant.currencyCode,
          gradingProfile: tenant.gradingProfile,
          allowAttendance: tenant.allowAttendance,
          allowBehaviorModule: tenant.allowBehaviorModule,
          allowPiarAdjustments: tenant.allowPiarAdjustments,
          allowQualitativeLevels: tenant.allowQualitativeLevels,
          allowLessonPlans: tenant.allowLessonPlans,
          allowOnlineAssessments: tenant.allowOnlineAssessments,
        };
        const tenantPrisma = this.tenantPrismaManager.getClient(tenantCtx);
        existingRow = await tenantPrisma.tenantSmtpConfig.findUnique({
          where: { configKey: 'DEFAULT' },
        });
      }

      const { clientId, clientSecret } = this.resolveOAuthClientPair(existingRow);
      if (!clientId || !clientSecret) {
        throw new Error('No se encontraron Client ID / Client Secret de Google OAuth 2.0.');
      }

      // 1. Intercambiar código por access_token y refresh_token
      const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: params.code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: decoded.redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      });

      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(
          tokenJson.error_description ||
            tokenJson.error ||
            `Error intercambiando código OAuth (HTTP ${tokenRes.status}).`,
        );
      }

      // 2. Obtener el correo Google verificado
      const userInfoRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const userInfo = (await userInfoRes.json().catch(() => ({}))) as {
        email?: string;
        name?: string;
      };
      const connectedEmail = userInfo.email?.trim().toLowerCase();
      if (!connectedEmail) {
        throw new Error('No fue posible leer el correo electrónico autorizado desde Google.');
      }

      const nextRefreshEncrypted = tokenJson.refresh_token
        ? this.envelopeCrypto.encryptSmtpSecret(tokenJson.refresh_token).encrypted
        : existingRow?.oauthRefreshTokenEncrypted ?? null;

      if (!nextRefreshEncrypted) {
        throw new Error(
          'Google no entregó un refresh_token. Revoca el acceso previo de la app en tu cuenta Google e intenta conectar nuevamente.',
        );
      }

      const defaultFrom = parseFromAddress(this.envFromRaw);
      const shouldReplaceFromEmail =
        !existingRow?.fromEmail ||
        existingRow.fromEmail === 'no-reply@cincod.edu.co' ||
        existingRow.fromEmail === defaultFrom.fromEmail;
      const nextFromEmail = shouldReplaceFromEmail ? connectedEmail : existingRow!.fromEmail;
      const connectedAt = new Date();

      if (decoded.scope === 'PLATFORM') {
        await this.masterPrisma.platformSmtpConfig.upsert({
          where: { configKey: 'DEFAULT' },
          create: {
            configKey: 'DEFAULT',
            isEnabled: true,
            providerPreset: 'GMAIL',
            authMethod: 'GOOGLE_OAUTH2',
            host: 'smtp.gmail.com',
            port: 465,
            encryptionMode: 'SSL_TLS',
            requireAuth: true,
            username: connectedEmail,
            oauthRefreshTokenEncrypted: nextRefreshEncrypted,
            oauthConnectedEmail: connectedEmail,
            oauthConnectedAt: connectedAt,
            fromName: existingRow?.fromName || defaultFrom.fromName,
            fromEmail: nextFromEmail,
            updatedById: decoded.actorId,
          },
          update: {
            isEnabled: true,
            providerPreset: 'GMAIL',
            authMethod: 'GOOGLE_OAUTH2',
            host: 'smtp.gmail.com',
            port: 465,
            encryptionMode: 'SSL_TLS',
            requireAuth: true,
            username: connectedEmail,
            oauthRefreshTokenEncrypted: nextRefreshEncrypted,
            oauthConnectedEmail: connectedEmail,
            oauthConnectedAt: connectedAt,
            fromEmail: nextFromEmail,
            updatedById: decoded.actorId,
          },
        });
        this.invalidatePlatformCache();
        await this.auditService.logMaster({
          actorId: decoded.actorId,
          actorEmail: decoded.actorEmail,
          action: 'PLATFORM_SMTP_GOOGLE_OAUTH_CONNECTED',
          entityType: 'PLATFORM_SMTP_CONFIG',
          ipAddress: params.ipAddress,
          requestId: params.requestId,
          after: {
            authMethod: 'GOOGLE_OAUTH2',
            connectedEmail,
            fromEmail: nextFromEmail,
          },
        });
      } else if (tenantCtx) {
        const tenantPrisma = this.tenantPrismaManager.getClient(tenantCtx);
        const school = await tenantPrisma.schoolConfig.findFirst({
          select: { shortName: true, officialName: true },
        });
        await tenantPrisma.tenantSmtpConfig.upsert({
          where: { configKey: 'DEFAULT' },
          create: {
            configKey: 'DEFAULT',
            useCustomSmtp: true,
            providerPreset: 'GMAIL',
            authMethod: 'GOOGLE_OAUTH2',
            host: 'smtp.gmail.com',
            port: 465,
            encryptionMode: 'SSL_TLS',
            requireAuth: true,
            username: connectedEmail,
            oauthRefreshTokenEncrypted: nextRefreshEncrypted,
            oauthConnectedEmail: connectedEmail,
            oauthConnectedAt: connectedAt,
            fromName:
              existingRow?.fromName || school?.shortName || school?.officialName || 'CINCO D',
            fromEmail: nextFromEmail,
            updatedById: decoded.actorId,
          },
          update: {
            useCustomSmtp: true,
            providerPreset: 'GMAIL',
            authMethod: 'GOOGLE_OAUTH2',
            host: 'smtp.gmail.com',
            port: 465,
            encryptionMode: 'SSL_TLS',
            requireAuth: true,
            username: connectedEmail,
            oauthRefreshTokenEncrypted: nextRefreshEncrypted,
            oauthConnectedEmail: connectedEmail,
            oauthConnectedAt: connectedAt,
            fromEmail: nextFromEmail,
            updatedById: decoded.actorId,
          },
        });
        this.invalidateTenantCache(tenantCtx.id);
        await tenantPrisma.auditLog.create({
          data: {
            actorId: decoded.actorId,
            actorEmail: decoded.actorEmail,
            action: 'TENANT_SMTP_GOOGLE_OAUTH_CONNECTED',
            entityType: 'TENANT_SMTP_CONFIG',
            ipAddress: params.ipAddress ?? null,
            requestId: params.requestId ?? null,
            afterJson: {
              authMethod: 'GOOGLE_OAUTH2',
              connectedEmail,
              fromEmail: nextFromEmail,
            },
          },
        });
      }

      return {
        redirectUrl: buildReturnUrl({
          oauth_status: 'connected',
          oauth_email: connectedEmail,
        }),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Error en callback Google OAuth SMTP: ${msg}`);
      return {
        redirectUrl: buildReturnUrl({
          oauth_status: 'error',
          oauth_error: msg.slice(0, 220),
        }),
      };
    }
  }

  private async tryRevokeGoogleToken(encryptedRefreshToken: string | null | undefined): Promise<void> {
    const plainToken = this.decryptOptionalSecret(encryptedRefreshToken, 'revoke');
    if (!plainToken) return;
    try {
      await fetch(`${GOOGLE_REVOKE_ENDPOINT}?token=${encodeURIComponent(plainToken)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
    } catch {
      // Mejor esfuerzo: no bloquear la desconexión local si Google no responde
    }
  }

  async disconnectPlatformGoogleOAuth(actorId: string, requestOrigin?: string) {
    const existing = await this.masterPrisma.platformSmtpConfig.findUnique({
      where: { configKey: 'DEFAULT' },
    });
    if (existing) {
      await this.tryRevokeGoogleToken(existing.oauthRefreshTokenEncrypted);
      await this.masterPrisma.platformSmtpConfig.update({
        where: { id: existing.id },
        data: {
          oauthRefreshTokenEncrypted: null,
          oauthConnectedEmail: null,
          oauthConnectedAt: null,
          isEnabled: existing.authMethod === 'GOOGLE_OAUTH2' ? false : existing.isEnabled,
          updatedById: actorId,
        },
      });
      this.invalidatePlatformCache();
    }
    return this.getPlatformSmtpSummary(requestOrigin);
  }

  async disconnectTenantGoogleOAuth(actorId: string, requestOrigin?: string) {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.tenantSmtpConfig.findUnique({
      where: { configKey: 'DEFAULT' },
    });
    if (existing) {
      await this.tryRevokeGoogleToken(existing.oauthRefreshTokenEncrypted);
      await prisma.tenantSmtpConfig.update({
        where: { id: existing.id },
        data: {
          oauthRefreshTokenEncrypted: null,
          oauthConnectedEmail: null,
          oauthConnectedAt: null,
          useCustomSmtp: existing.authMethod === 'GOOGLE_OAUTH2' ? false : existing.useCustomSmtp,
          updatedById: actorId,
        },
      });
      this.invalidateTenantCache(tenant.id);
    }
    return this.getTenantSmtpSummary(requestOrigin);
  }

  // ---------------------------------------------------------------------------
  // GESTIÓN SMTP GLOBAL (SUPERADMIN -> db_cincod.adm_smtp_config)
  // ---------------------------------------------------------------------------

  async getPlatformSmtpSummary(requestOrigin?: string): Promise<PlatformSmtpResponseDto> {
    const row = await this.masterPrisma.platformSmtpConfig.findUnique({
      where: { configKey: 'DEFAULT' },
    });
    const envParsed = parseFromAddress(this.envFromRaw);
    const view = toSafeView(row, Boolean(row?.isEnabled), envParsed);
    const effective = await this.resolveEffectiveSmtp({ skipTenant: true });

    return {
      config: view,
      effectiveSource: effective?.source ?? 'DISABLED',
      encryptionKeyStatus: this.envelopeCrypto.getSmtpEncryptionStatus(),
      googleOAuth: this.getGoogleOAuthSetupInfo(requestOrigin),
      envFallback: {
        enabled: this.envSmtpEnabled,
        host: this.envSmtpHost,
        port: this.envSmtpPort,
        fromAddress: this.envFromRaw,
      },
    };
  }

  async savePlatformSmtpConfig(
    dto: SmtpConfigUpsertInput,
    actorId: string,
    requestOrigin?: string,
  ) {
    const existing = await this.masterPrisma.platformSmtpConfig.findUnique({
      where: { configKey: 'DEFAULT' },
    });

    const trimmedNewPassword = dto.smtpPassword?.trim() ? dto.smtpPassword : '';
    let nextPasswordEncrypted = existing?.passwordEncrypted ?? null;
    let nextKeyVersion = existing?.passwordKeyVersion ?? 1;

    if (dto.clearPassword) {
      nextPasswordEncrypted = null;
    } else if (trimmedNewPassword.length > 0) {
      const sealed = this.envelopeCrypto.encryptSmtpSecret(trimmedNewPassword);
      nextPasswordEncrypted = sealed.encrypted;
      nextKeyVersion = sealed.keyVersion;
    }

    const trimmedOauthSecret = dto.oauthClientSecret?.trim() ? dto.oauthClientSecret : '';
    let nextOauthSecretEncrypted = existing?.oauthClientSecretEncrypted ?? null;
    if (dto.clearOauthClientSecret) {
      nextOauthSecretEncrypted = null;
    } else if (trimmedOauthSecret.length > 0) {
      nextOauthSecretEncrypted = this.envelopeCrypto.encryptSmtpSecret(trimmedOauthSecret).encrypted;
    }

    const nextOauthClientId =
      dto.oauthClientId !== undefined
        ? dto.oauthClientId?.trim() || null
        : existing?.oauthClientId ?? null;

    if (dto.enabled && dto.authMethod === 'PASSWORD' && dto.requireAuth && !nextPasswordEncrypted) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes ingresar la contraseña o API key SMTP cuando la autenticación está habilitada.',
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'smtpPassword',
            message: 'Ingresa la contraseña o API key SMTP para activar el envío autenticado.',
          },
        ],
      );
    }

    if (
      dto.enabled &&
      dto.authMethod === 'GOOGLE_OAUTH2' &&
      !existing?.oauthRefreshTokenEncrypted
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Primero autoriza tu cuenta Google con el botón "Conectar con Google (OAuth 2.0)" antes de activar el envío.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const saved = await this.masterPrisma.platformSmtpConfig.upsert({
      where: { configKey: 'DEFAULT' },
      create: {
        configKey: 'DEFAULT',
        isEnabled: dto.enabled,
        providerPreset: dto.authMethod === 'GOOGLE_OAUTH2' ? 'GMAIL' : dto.providerPreset,
        authMethod: dto.authMethod,
        host: dto.host.trim() || (dto.authMethod === 'GOOGLE_OAUTH2' ? 'smtp.gmail.com' : ''),
        port: dto.port,
        encryptionMode: dto.encryptionMode,
        requireAuth: dto.authMethod === 'GOOGLE_OAUTH2' ? true : dto.requireAuth,
        username: dto.username?.trim() || null,
        passwordEncrypted: nextPasswordEncrypted,
        passwordKeyVersion: nextKeyVersion,
        oauthClientId: nextOauthClientId,
        oauthClientSecretEncrypted: nextOauthSecretEncrypted,
        fromName: dto.fromName.trim(),
        fromEmail: dto.fromEmail.trim().toLowerCase(),
        replyToEmail: dto.replyToEmail ?? null,
        connectionTimeoutMs: dto.connectionTimeoutMs,
        allowSelfSignedTls: dto.allowSelfSignedTls ?? false,
        updatedById: actorId,
      },
      update: {
        isEnabled: dto.enabled,
        providerPreset: dto.authMethod === 'GOOGLE_OAUTH2' ? 'GMAIL' : dto.providerPreset,
        authMethod: dto.authMethod,
        host: dto.host.trim() || (dto.authMethod === 'GOOGLE_OAUTH2' ? 'smtp.gmail.com' : ''),
        port: dto.port,
        encryptionMode: dto.encryptionMode,
        requireAuth: dto.authMethod === 'GOOGLE_OAUTH2' ? true : dto.requireAuth,
        username: dto.username?.trim() || null,
        passwordEncrypted: nextPasswordEncrypted,
        passwordKeyVersion: nextKeyVersion,
        oauthClientId: nextOauthClientId,
        oauthClientSecretEncrypted: nextOauthSecretEncrypted,
        fromName: dto.fromName.trim(),
        fromEmail: dto.fromEmail.trim().toLowerCase(),
        replyToEmail: dto.replyToEmail ?? null,
        connectionTimeoutMs: dto.connectionTimeoutMs,
        allowSelfSignedTls: dto.allowSelfSignedTls ?? false,
        updatedById: actorId,
      },
    });

    this.invalidatePlatformCache();
    const summary = await this.getPlatformSmtpSummary(requestOrigin);

    return {
      summary,
      auditBefore: existing
        ? {
            isEnabled: existing.isEnabled,
            authMethod: existing.authMethod,
            providerPreset: existing.providerPreset,
            host: existing.host,
            port: existing.port,
            encryptionMode: existing.encryptionMode,
            requireAuth: existing.requireAuth,
            username: existing.username,
            hasPassword: Boolean(existing.passwordEncrypted),
            oauthConnectedEmail: existing.oauthConnectedEmail,
            fromEmail: existing.fromEmail,
          }
        : null,
      auditAfter: {
        isEnabled: saved.isEnabled,
        authMethod: saved.authMethod,
        providerPreset: saved.providerPreset,
        host: saved.host,
        port: saved.port,
        encryptionMode: saved.encryptionMode,
        requireAuth: saved.requireAuth,
        username: saved.username,
        hasPassword: Boolean(saved.passwordEncrypted),
        passwordChanged: trimmedNewPassword.length > 0 || dto.clearPassword,
        oauthConnectedEmail: saved.oauthConnectedEmail,
        fromEmail: saved.fromEmail,
      },
    };
  }

  async testPlatformSmtpConfig(dto: SmtpTestConnectionInput): Promise<SmtpTestResultDto> {
    const existing = await this.masterPrisma.platformSmtpConfig.findUnique({
      where: { configKey: 'DEFAULT' },
    });

    let runtime: ResolvedSmtpRuntimeConfig | null = null;
    if (!dto.useSavedConfig && dto.overrideConfig) {
      let password = dto.overrideConfig.smtpPassword?.trim()
        ? dto.overrideConfig.smtpPassword
        : undefined;
      if (!password && existing?.passwordEncrypted) {
        password = this.envelopeCrypto.decryptSmtpSecret(existing.passwordEncrypted);
      }
      runtime = {
        source: 'PLATFORM_GLOBAL',
        authMethod: 'PASSWORD',
        host: dto.overrideConfig.host.trim(),
        port: dto.overrideConfig.port,
        encryptionMode: dto.overrideConfig.encryptionMode,
        requireAuth: dto.overrideConfig.requireAuth,
        username: dto.overrideConfig.username?.trim() || undefined,
        password,
        fromName: dto.overrideConfig.fromName.trim(),
        fromEmail: dto.overrideConfig.fromEmail.trim().toLowerCase(),
        replyToEmail: dto.overrideConfig.replyToEmail ?? null,
        connectionTimeoutMs: dto.overrideConfig.connectionTimeoutMs,
        allowSelfSignedTls: dto.overrideConfig.allowSelfSignedTls ?? false,
      };
    } else if (existing && (existing.host.trim().length > 0 || existing.authMethod === 'GOOGLE_OAUTH2')) {
      runtime = this.buildRuntimeFromRecord('PLATFORM_GLOBAL', existing);
    } else {
      runtime = this.getEnvFallbackRuntime();
    }

    if (!runtime) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No hay un servidor SMTP configurado todavía. Completa los datos del servidor y guarda o envía los campos de prueba.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const result = await this.executeSmtpTest(runtime, dto.recipientEmail, 'Plataforma Global CINCO D');

    if (existing) {
      await this.masterPrisma.platformSmtpConfig.update({
        where: { id: existing.id },
        data: {
          lastTestedAt: new Date(result.verifiedAt),
          lastTestStatus: result.ok ? 'SUCCESS' : 'FAILED',
          lastTestMessage: result.message.slice(0, 500),
        },
      });
    }

    return result;
  }

  // ---------------------------------------------------------------------------
  // GESTIÓN SMTP POR COLEGIO (SCHOOL_ADMIN -> db_cincod_{slug}.cfg_smtp)
  // ---------------------------------------------------------------------------

  async getTenantSmtpSummary(requestOrigin?: string): Promise<TenantSmtpResponseDto> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [row, school, platformRuntime] = await Promise.all([
      prisma.tenantSmtpConfig.findUnique({ where: { configKey: 'DEFAULT' } }),
      prisma.schoolConfig.findFirst({
        select: { officialName: true, shortName: true, publicEmail: true },
      }),
      this.getPlatformRuntime(),
    ]);

    const envRuntime = this.getEnvFallbackRuntime();
    const envParsed = parseFromAddress(this.envFromRaw);
    const defaults = {
      fromName: school?.shortName || school?.officialName || 'CINCO D',
      fromEmail: school?.publicEmail || envParsed.fromEmail,
    };

    const view = toSafeView(row, Boolean(row?.useCustomSmtp), defaults);
    const effective = await this.resolveEffectiveSmtp();

    const fallbackSource: 'PLATFORM_GLOBAL' | 'ENV_FALLBACK' | 'DISABLED' = platformRuntime
      ? 'PLATFORM_GLOBAL'
      : envRuntime
        ? 'ENV_FALLBACK'
        : 'DISABLED';

    return {
      config: view,
      effectiveSource: effective?.source ?? 'DISABLED',
      encryptionKeyStatus: this.envelopeCrypto.getSmtpEncryptionStatus(),
      googleOAuth: this.getGoogleOAuthSetupInfo(requestOrigin),
      platformFallback: {
        available: fallbackSource !== 'DISABLED',
        source: fallbackSource,
        fromName: platformRuntime?.fromName ?? envRuntime?.fromName ?? null,
      },
    };
  }

  async saveTenantSmtpConfig(
    dto: SmtpConfigUpsertInput,
    actorId: string,
    requestOrigin?: string,
  ) {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const existing = await prisma.tenantSmtpConfig.findUnique({
      where: { configKey: 'DEFAULT' },
    });

    const trimmedNewPassword = dto.smtpPassword?.trim() ? dto.smtpPassword : '';
    let nextPasswordEncrypted = existing?.passwordEncrypted ?? null;
    let nextKeyVersion = existing?.passwordKeyVersion ?? 1;

    if (dto.clearPassword) {
      nextPasswordEncrypted = null;
    } else if (trimmedNewPassword.length > 0) {
      const sealed = this.envelopeCrypto.encryptSmtpSecret(trimmedNewPassword);
      nextPasswordEncrypted = sealed.encrypted;
      nextKeyVersion = sealed.keyVersion;
    }

    const trimmedOauthSecret = dto.oauthClientSecret?.trim() ? dto.oauthClientSecret : '';
    let nextOauthSecretEncrypted = existing?.oauthClientSecretEncrypted ?? null;
    if (dto.clearOauthClientSecret) {
      nextOauthSecretEncrypted = null;
    } else if (trimmedOauthSecret.length > 0) {
      nextOauthSecretEncrypted = this.envelopeCrypto.encryptSmtpSecret(trimmedOauthSecret).encrypted;
    }

    const nextOauthClientId =
      dto.oauthClientId !== undefined
        ? dto.oauthClientId?.trim() || null
        : existing?.oauthClientId ?? null;

    if (dto.enabled && dto.authMethod === 'PASSWORD' && dto.requireAuth && !nextPasswordEncrypted) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes ingresar la contraseña o API key SMTP cuando la autenticación está habilitada.',
        HttpStatus.BAD_REQUEST,
        [
          {
            field: 'smtpPassword',
            message: 'Ingresa la contraseña o API key SMTP para activar el envío autenticado.',
          },
        ],
      );
    }

    if (
      dto.enabled &&
      dto.authMethod === 'GOOGLE_OAUTH2' &&
      !existing?.oauthRefreshTokenEncrypted
    ) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Primero autoriza tu cuenta Google con el botón "Conectar con Google (OAuth 2.0)" antes de activar el envío.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const saved = await prisma.tenantSmtpConfig.upsert({
      where: { configKey: 'DEFAULT' },
      create: {
        configKey: 'DEFAULT',
        useCustomSmtp: dto.enabled,
        providerPreset: dto.authMethod === 'GOOGLE_OAUTH2' ? 'GMAIL' : dto.providerPreset,
        authMethod: dto.authMethod,
        host: dto.host.trim() || (dto.authMethod === 'GOOGLE_OAUTH2' ? 'smtp.gmail.com' : ''),
        port: dto.port,
        encryptionMode: dto.encryptionMode,
        requireAuth: dto.authMethod === 'GOOGLE_OAUTH2' ? true : dto.requireAuth,
        username: dto.username?.trim() || null,
        passwordEncrypted: nextPasswordEncrypted,
        passwordKeyVersion: nextKeyVersion,
        oauthClientId: nextOauthClientId,
        oauthClientSecretEncrypted: nextOauthSecretEncrypted,
        fromName: dto.fromName.trim(),
        fromEmail: dto.fromEmail.trim().toLowerCase(),
        replyToEmail: dto.replyToEmail ?? null,
        connectionTimeoutMs: dto.connectionTimeoutMs,
        allowSelfSignedTls: dto.allowSelfSignedTls ?? false,
        updatedById: actorId,
      },
      update: {
        useCustomSmtp: dto.enabled,
        providerPreset: dto.authMethod === 'GOOGLE_OAUTH2' ? 'GMAIL' : dto.providerPreset,
        authMethod: dto.authMethod,
        host: dto.host.trim() || (dto.authMethod === 'GOOGLE_OAUTH2' ? 'smtp.gmail.com' : ''),
        port: dto.port,
        encryptionMode: dto.encryptionMode,
        requireAuth: dto.authMethod === 'GOOGLE_OAUTH2' ? true : dto.requireAuth,
        username: dto.username?.trim() || null,
        passwordEncrypted: nextPasswordEncrypted,
        passwordKeyVersion: nextKeyVersion,
        oauthClientId: nextOauthClientId,
        oauthClientSecretEncrypted: nextOauthSecretEncrypted,
        fromName: dto.fromName.trim(),
        fromEmail: dto.fromEmail.trim().toLowerCase(),
        replyToEmail: dto.replyToEmail ?? null,
        connectionTimeoutMs: dto.connectionTimeoutMs,
        allowSelfSignedTls: dto.allowSelfSignedTls ?? false,
        updatedById: actorId,
      },
    });

    this.invalidateTenantCache(tenant.id);
    const summary = await this.getTenantSmtpSummary(requestOrigin);

    return {
      summary,
      auditBefore: existing
        ? {
            useCustomSmtp: existing.useCustomSmtp,
            authMethod: existing.authMethod,
            providerPreset: existing.providerPreset,
            host: existing.host,
            port: existing.port,
            encryptionMode: existing.encryptionMode,
            requireAuth: existing.requireAuth,
            username: existing.username,
            hasPassword: Boolean(existing.passwordEncrypted),
            oauthConnectedEmail: existing.oauthConnectedEmail,
            fromEmail: existing.fromEmail,
          }
        : null,
      auditAfter: {
        useCustomSmtp: saved.useCustomSmtp,
        authMethod: saved.authMethod,
        providerPreset: saved.providerPreset,
        host: saved.host,
        port: saved.port,
        encryptionMode: saved.encryptionMode,
        requireAuth: saved.requireAuth,
        username: saved.username,
        hasPassword: Boolean(saved.passwordEncrypted),
        passwordChanged: trimmedNewPassword.length > 0 || dto.clearPassword,
        oauthConnectedEmail: saved.oauthConnectedEmail,
        fromEmail: saved.fromEmail,
      },
    };
  }

  async testTenantSmtpConfig(dto: SmtpTestConnectionInput): Promise<SmtpTestResultDto> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [existing, school] = await Promise.all([
      prisma.tenantSmtpConfig.findUnique({ where: { configKey: 'DEFAULT' } }),
      prisma.schoolConfig.findFirst({ select: { officialName: true } }),
    ]);

    let runtime: ResolvedSmtpRuntimeConfig | null = null;
    let recordCustomResult = false;

    if (!dto.useSavedConfig && dto.overrideConfig) {
      let password = dto.overrideConfig.smtpPassword?.trim()
        ? dto.overrideConfig.smtpPassword
        : undefined;
      if (!password && existing?.passwordEncrypted) {
        password = this.envelopeCrypto.decryptSmtpSecret(existing.passwordEncrypted);
      }
      runtime = {
        source: 'TENANT_CUSTOM',
        authMethod: 'PASSWORD',
        host: dto.overrideConfig.host.trim(),
        port: dto.overrideConfig.port,
        encryptionMode: dto.overrideConfig.encryptionMode,
        requireAuth: dto.overrideConfig.requireAuth,
        username: dto.overrideConfig.username?.trim() || undefined,
        password,
        fromName: dto.overrideConfig.fromName.trim(),
        fromEmail: dto.overrideConfig.fromEmail.trim().toLowerCase(),
        replyToEmail: dto.overrideConfig.replyToEmail ?? null,
        connectionTimeoutMs: dto.overrideConfig.connectionTimeoutMs,
        allowSelfSignedTls: dto.overrideConfig.allowSelfSignedTls ?? false,
      };
      recordCustomResult = Boolean(existing);
    } else if (
      existing &&
      existing.useCustomSmtp &&
      (existing.host.trim().length > 0 || existing.authMethod === 'GOOGLE_OAUTH2')
    ) {
      runtime = this.buildRuntimeFromRecord('TENANT_CUSTOM', existing);
      recordCustomResult = true;
    } else {
      runtime = await this.resolveEffectiveSmtp({ skipTenant: true });
    }

    if (!runtime) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'No hay un servidor SMTP propio ni global habilitado para realizar la prueba.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const label = school?.officialName ? `${school.officialName} — CINCO D` : 'Colegio CINCO D';
    const result = await this.executeSmtpTest(runtime, dto.recipientEmail, label);

    if (recordCustomResult && existing) {
      await prisma.tenantSmtpConfig.update({
        where: { id: existing.id },
        data: {
          lastTestedAt: new Date(result.verifiedAt),
          lastTestStatus: result.ok ? 'SUCCESS' : 'FAILED',
          lastTestMessage: result.message.slice(0, 500),
        },
      });
    }

    if (runtime.source !== 'TENANT_CUSTOM') {
      return {
        ...result,
        host: 'SMTP Global de Plataforma',
        port: 0,
      };
    }

    return result;
  }

  private async executeSmtpTest(
    runtime: ResolvedSmtpRuntimeConfig,
    recipientEmail: string,
    contextLabel: string,
  ): Promise<SmtpTestResultDto> {
    const started = Date.now();
    const verifiedAt = new Date().toISOString();
    let transporter: nodemailer.Transporter | null = null;

    try {
      transporter = await this.createTransportAsync(runtime);
      await transporter.verify();
      const info = await transporter.sendMail({
        from: formatFromHeader(runtime.fromName, runtime.fromEmail),
        ...(runtime.replyToEmail ? { replyTo: runtime.replyToEmail } : {}),
        to: recipientEmail,
        subject: `Prueba de conexión SMTP exitosa — ${contextLabel}`,
        text: `Hola,\n\nEste es un correo de verificación enviado desde ${contextLabel} para confirmar que la configuración SMTP (${runtime.authMethod}) funciona correctamente.\n\nOrigen: ${runtime.source}\nFecha UTC: ${verifiedAt}\n`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;color:#0f172a;">
            <h2 style="margin:0 0 8px;font-size:18px;color:#1e3a8a;">Prueba de conexión SMTP exitosa</h2>
            <p style="margin:0 0 16px;font-size:13px;color:#475569;">${escapeHtml(contextLabel)}</p>
            <p style="margin:0 0 14px;font-size:14px;line-height:1.6;">
              Tu configuración de correo saliente SMTP verificó la conexión y completó el envío de prueba correctamente.
            </p>
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;font-size:12px;color:#334155;">
              <div><strong>Remitente:</strong> ${escapeHtml(runtime.fromName)} &lt;${escapeHtml(runtime.fromEmail)}&gt;</div>
              <div><strong>Autenticación:</strong> ${escapeHtml(runtime.authMethod === 'GOOGLE_OAUTH2' ? 'Google OAuth 2.0 (XOAUTH2)' : 'Usuario y Contraseña')}</div>
              <div><strong>Seguridad:</strong> ${escapeHtml(runtime.encryptionMode)}</div>
              <div><strong>Verificado:</strong> ${escapeHtml(verifiedAt)}</div>
            </div>
          </div>
        `,
      });

      const latencyMs = Date.now() - started;
      return {
        ok: true,
        source: runtime.source,
        authMethod: runtime.authMethod,
        host: runtime.host,
        port: runtime.port,
        encryptionMode: runtime.encryptionMode,
        sentTo: recipientEmail,
        messageId: typeof info.messageId === 'string' ? info.messageId : null,
        latencyMs,
        verifiedAt,
        message: `Conexión verificada (${runtime.authMethod === 'GOOGLE_OAUTH2' ? 'Google OAuth 2.0' : 'SMTP'}) y correo de prueba enviado a ${recipientEmail} (${latencyMs} ms).`,
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const errMsg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Prueba SMTP fallida (${runtime.source} ${runtime.authMethod} ${runtime.host}:${runtime.port}): ${errMsg}`,
      );
      return {
        ok: false,
        source: runtime.source,
        authMethod: runtime.authMethod,
        host: runtime.host,
        port: runtime.port,
        encryptionMode: runtime.encryptionMode,
        sentTo: recipientEmail,
        messageId: null,
        latencyMs,
        verifiedAt,
        message: `Error de conexión o autenticación SMTP: ${errMsg}`,
      };
    } finally {
      transporter?.close();
    }
  }

  // ---------------------------------------------------------------------------
  // ENVÍO DE CORREOS OPERATIVOS (OTP Y GENÉRICO)
  // ---------------------------------------------------------------------------

  async sendEmail(
    params: SendGenericEmailParams,
  ): Promise<{ sent: boolean; source: SmtpEffectiveSource }> {
    const runtime = await this.resolveEffectiveSmtp();
    if (!runtime) {
      return { sent: false, source: 'DISABLED' };
    }

    let transporter: nodemailer.Transporter | null = null;
    try {
      transporter = await this.createTransportAsync(runtime);
      await transporter.sendMail({
        from: formatFromHeader(runtime.fromName, runtime.fromEmail),
        ...(params.replyTo || runtime.replyToEmail
          ? { replyTo: params.replyTo || runtime.replyToEmail || undefined }
          : {}),
        to: params.to,
        subject: params.subject,
        text: params.text,
        ...(params.html ? { html: params.html } : {}),
      });
      return { sent: true, source: runtime.source };
    } catch (err) {
      this.logger.warn(
        `No fue posible enviar correo SMTP (${runtime.source}/${runtime.authMethod}) a ${params.to}: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { sent: false, source: runtime.source };
    } finally {
      transporter?.close();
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
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:14px;background:#ffffff;color:#0f172a;">
        <p style="margin:0 0 6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;">${escapeHtml(contextTitle)}</p>
        <h2 style="margin:0 0 14px;font-size:19px;color:#0f172a;">Código de verificación</h2>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#334155;">
          Usa este código de 6 dígitos para ${escapeHtml(purposeLabel)}:
        </p>
        <div style="margin:0 0 18px;padding:16px;text-align:center;border-radius:10px;background:#f1f5f9;border:1px dashed #94a3b8;font-family:monospace;font-size:28px;font-weight:800;letter-spacing:0.35em;color:#1e3a8a;">
          ${escapeHtml(params.code)}
        </div>
        <p style="margin:0;font-size:12px;color:#64748b;line-height:1.5;">
          Este código vence en <strong>${params.expiryMinutes} minutos</strong> y permite máximo 3 intentos. Si no lo solicitaste, puedes ignorar este mensaje.
        </p>
      </div>
    `;

    await this.sendEmail({
      to: params.to,
      subject,
      text,
      html,
    });

    if (this.devLogOtp) {
      this.logger.log(
        `[DEV OTP] Para: ${params.to} | Propósito: ${params.purpose} | Código: ${params.code} (vence en ${params.expiryMinutes} min)`,
      );
      return { devOtpPreview: params.code };
    }

    return {};
  }
}
