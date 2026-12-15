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

export const strongPasswordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres')
  .max(128)
  .regex(/[A-Z]/, 'Debe incluir al menos una letra mayúscula')
  .regex(/[a-z]/, 'Debe incluir al menos una letra minúscula')
  .regex(/[0-9]/, 'Debe incluir al menos un número');

export const loginPasswordSchema = z.object({
  email: normalizedEmailSchema,
  password: z.string().min(1, 'Ingrese su contraseña').max(128),
});

export const emailOtpRequestSchema = z.object({
  email: normalizedEmailSchema,
});

export const emailOtpVerifySchema = z.object({
  email: normalizedEmailSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'El código OTP debe tener 6 dígitos'),
});

export const passwordSetupSchema = z.object({
  email: normalizedEmailSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'El código OTP debe tener 6 dígitos'),
  newPassword: strongPasswordSchema,
});

export const publicRegisterSchema = z.object({
  email: normalizedEmailSchema,
  firstName: z.string().trim().min(2).max(100),
  lastName: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40).optional(),
  requestedRoleCode: z.enum(SELF_REGISTER_ALLOWED_ROLES),
  habeasDataAccepted: z.boolean(),
});

export const schoolConfigUpdateSchema = z.object({
  officialName: z.string().trim().min(3).max(200).optional(),
  shortName: z.string().trim().min(2).max(80).optional(),
  slogan: z.string().trim().max(255).nullable().optional(),
  daneCode: z.string().trim().max(32).nullable().optional(),
  nit: z.string().trim().max(32).nullable().optional(),
  approvalResolution: z.string().trim().max(255).nullable().optional(),
  icfesCode: z.string().trim().max(32).nullable().optional(),
  normativePresetCode: z.string().trim().max(64).optional(),
  normativeRulesJson: z.record(z.union([z.boolean(), z.string()])).optional(),
  calendarType: z.enum(['CALENDAR_A', 'CALENDAR_B', 'CUSTOM']).optional(),
  currencyCode: z.string().trim().length(3).toUpperCase().optional(),
  timezone: z.string().trim().max(64).optional(),
  locale: z.string().trim().max(16).optional(),
  brandPrimaryHex: hexColorSchema.optional(),
  brandSecondaryHex: hexColorSchema.optional(),
  brandAccentHex: hexColorSchema.optional(),
  brandHeaderBgHex: hexColorSchema.optional(),
  brandHeaderTextHex: hexColorSchema.optional(),
  rectorUserId: z.string().uuid().nullable().optional(),
  secretaryUserId: z.string().uuid().nullable().optional(),
  rectorName: z.string().trim().max(180).nullable().optional(),
  secretaryName: z.string().trim().max(180).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  cityName: z.string().trim().max(120).nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  publicEmail: normalizedEmailSchema.nullable().optional(),
  websiteUrl: z.string().trim().max(255).nullable().optional(),
});

export const campusCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'El código de sede debe tener al menos 2 caracteres')
    .max(32)
    .regex(/^[A-Z0-9_-]+$/, 'Usa solo letras mayúsculas, números, guion o guion bajo'),
  name: z.string().trim().min(3, 'El nombre de la sede debe tener al menos 3 caracteres').max(150),
  daneCampusCode: z.string().trim().max(32).nullable().optional(),
  simatConsecutive: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  cityName: z.string().trim().max(120).nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  divipolaMunicipality: z.string().trim().max(10).nullable().optional(),
  zoneType: z.enum(['URBANA', 'RURAL']).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  email: normalizedEmailSchema.nullable().optional(),
  scheduleInfo: z.string().trim().max(200).nullable().optional(),
  coordinatorUserId: z.string().uuid().nullable().optional(),
  isMain: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export type CampusCreateInput = z.infer<typeof campusCreateSchema>;

export const campusUpdateSchema = campusCreateSchema.partial();

export type CampusUpdateInput = z.infer<typeof campusUpdateSchema>;

export const pqrsCreateSchema = z.object({
  pqrsType: z.enum(['PETITION', 'COMPLAINT', 'CLAIM', 'SUGGESTION', 'CONTACT']),
  senderName: z.string().trim().min(2).max(180),
  senderEmail: normalizedEmailSchema,
  senderPhone: z.string().trim().max(40).optional(),
  subject: z.string().trim().min(4).max(220),
  message: z.string().trim().min(10).max(5000),
});

