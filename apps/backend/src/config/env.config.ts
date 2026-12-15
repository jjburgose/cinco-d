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
  APP_KEK_V1: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'APP_KEK_V1 debe ser una clave hexadecimal de 64 caracteres (32 bytes)'),
  TENANT_POOL_MAX_SIZE: z.coerce.number().int().min(5).max(500).default(50),
  TENANT_CACHE_TTL_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
  STORAGE_ROOT: z.string().default('./storage/tenants'),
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
