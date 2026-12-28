import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().min(1024).max(65535).default(4100),
  FRONTEND_PORT: z.coerce.number().int().min(1024).max(65535).default(3100),
  DB_HOST: z.string().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_USER: z.string().min(1).default('root'),
  DB_PASSWORD: z.string().default(''),
  MASTER_DATABASE_URL: z.string().min(1),
  TENANT_DATABASE_URL: z.string().optional(),
  PLATFORM_BASE_DOMAIN: z.string().min(1).default('cincod.local'),
  PLATFORM_ADMIN_HOSTS: z.string().optional().default(''),
  APP_KEK_V1: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'APP_KEK_V1 debe ser una clave hexadecimal de 64 caracteres (32 bytes)'),
  SMTP_ENCRYPTION_KEY: z
    .union([
      z.literal(''),
      z
        .string()
        .regex(
          /^[0-9a-fA-F]{64}$/,
          'SMTP_ENCRYPTION_KEY debe ser una clave hexadecimal de 64 caracteres (32 bytes)',
        ),
    ])
    .optional(),
  TENANT_POOL_MAX_SIZE: z.coerce.number().int().min(5).max(500).default(50),
  TENANT_CACHE_TTL_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  STORAGE_ROOT: z.string().default('./storage/tenants'),
  JWT_ACCESS_SECRET: z.string().min(24, 'JWT_ACCESS_SECRET debe tener al menos 24 caracteres'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  SMTP_ENABLED: z.string().optional().default('false'),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().default(1026),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('CINCO D <no-reply@cincod.edu.co>'),
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_OAUTH_REDIRECT_URI: z.string().optional().default(''),
  DEV_LOG_OTP: z.string().optional().default('false'),
  PDF_CHROME_PATH: z.string().optional(),
  PUBLIC_APP_BASE_URL: z.string().optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Configuración de entorno inválida: ${formatted}`);
  }
  return parsed.data;
}
