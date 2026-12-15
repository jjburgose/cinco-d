import { z } from 'zod';
import {
  NORMATIVE_PRESETS,
  SELF_REGISTER_ALLOWED_ROLES,
} from '@cincod/shared-types';

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Debe ingresar un correo electrónico válido')
  .max(255);

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/,
    'El slug debe tener entre 3 y 50 caracteres alfanuméricos en minúscula o guiones',
  );

export const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/, 'Color hexadecimal inválido (#RRGGBB)');

export const provisionTenantSchema = z.object({
  slug: tenantSlugSchema,
  name: z.string().trim().min(3).max(200),
  subdomain: tenantSlugSchema.optional(),
  normativePreset: z.enum(NORMATIVE_PRESETS).default('COLOMBIA_MEN'),
  calendarType: z.enum(['CALENDAR_A', 'CALENDAR_B', 'CUSTOM']).default('CALENDAR_A'),
  countryCode: z.string().trim().length(2).toUpperCase().default('CO'),
  currencyCode: z.string().trim().length(3).toUpperCase().default('COP'),
  timezone: z.string().trim().min(3).max(64).default('America/Bogota'),
  locale: z.string().trim().min(2).max(16).default('es-CO'),
  adminEmail: normalizedEmailSchema,
  adminFirstName: z.string().trim().min(2).max(100),
  adminLastName: z.string().trim().min(2).max(100),
  adminPassword: z.string().min(10).max(128).optional(),
});

export type ProvisionTenantInput = z.infer<typeof provisionTenantSchema>;

export const accessConfigUpdateSchema = z.object({
  allowPublicRegistration: z.boolean(),
  allowedSelfRegisterRoles: z.array(z.enum(SELF_REGISTER_ALLOWED_ROLES)).default([]),
  approvalMode: z.enum(['MANUAL_REVIEW', 'EMAIL_OTP_AUTO']),
  allowPasswordLogin: z.boolean().default(true),
  allowEmailOtpLogin: z.boolean().default(true),
  otpExpiryMinutes: z.number().int().min(3).max(30).default(10),
  otpMaxAttempts: z.number().int().min(1).max(5).default(3),
  requireHabeasDataConsent: z.boolean().default(true),
  habeasDataPolicyText: z.string().max(10000).optional(),
});

export type AccessConfigUpdateInput = z.infer<typeof accessConfigUpdateSchema>;
