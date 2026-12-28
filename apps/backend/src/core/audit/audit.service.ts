import { Injectable } from '@nestjs/common';
import type { Prisma as MasterPrisma } from '@prisma/client-master';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { MasterPrismaService } from '../prisma/master-prisma.service';
import { TenantContextStorage } from '../tenancy/tenant-context.storage';

const REDACTED_KEYS = new Set([
  'password',
  'smtpPassword',
  'passwordEncrypted',
  'oauthClientSecret',
  'oauthClientSecretEncrypted',
  'oauthRefreshTokenEncrypted',
  'newPassword',
  'passwordHash',
  'password_hash',
  'dbPassword',
  'dbPasswordEncrypted',
  'db_password_encrypted',
  'token',
  'accessToken',
  'refreshToken',
  'tokenHash',
  'code',
  'codeHash',
  'encryptedDek',
  'encrypted_dek',
  'secret',
  'authorization',
  'cookie',
]);

function redactSensitive(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item));
  if (typeof value === 'object') {
    const maybeToJson = value as { toJSON?: () => unknown };
    if (typeof maybeToJson.toJSON === 'function') {
      return maybeToJson.toJSON();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'function' || typeof v === 'symbol') continue;
      if (REDACTED_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitive(v);
      }
    }
    return out;
  }
  return value;
}

export interface AuditEntryInput {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  before?: unknown;
  after?: unknown;
}

@Injectable()
export class AuditService {
  constructor(
    private readonly masterPrisma: MasterPrismaService,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {}

  async logMaster(entry: AuditEntryInput): Promise<void> {
    await this.masterPrisma.masterAuditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        requestId: entry.requestId ?? null,
        ipAddress: entry.ipAddress ?? null,
        beforeJson:
          entry.before !== undefined
            ? (redactSensitive(entry.before) as MasterPrisma.InputJsonValue)
            : undefined,
        afterJson:
          entry.after !== undefined
            ? (redactSensitive(entry.after) as MasterPrisma.InputJsonValue)
            : undefined,
      },
    });
  }

  async logTenant(entry: AuditEntryInput): Promise<void> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorEmail: entry.actorEmail ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        requestId: entry.requestId ?? null,
        ipAddress: entry.ipAddress ?? null,
        beforeJson:
          entry.before !== undefined
            ? (redactSensitive(entry.before) as TenantPrisma.InputJsonValue)
            : undefined,
        afterJson:
          entry.after !== undefined
            ? (redactSensitive(entry.after) as TenantPrisma.InputJsonValue)
            : undefined,
      },
    });
  }
}
