'use client';

import type { ReactNode } from 'react';
import { AlertCircle, type LucideIcon } from 'lucide-react';
import { ApiClientError } from '@/lib/api';

export type FieldErrors = Record<string, string>;

/**
 * Extrae errores por campo desde una respuesta ApiClientError del backend (Zod / NestJS).
 */
export function extractFieldErrors(err: unknown): FieldErrors {
  if (!(err instanceof ApiClientError) || !err.details) {
    return {};
  }
  const map: FieldErrors = {};
  for (const detail of err.details) {
    if (detail.field) {
      map[detail.field] = detail.message;
    }
  }
  return map;
}

export function fieldInputClass(hasError?: boolean, dark = false): string {
  if (dark) {
    return `w-full rounded-lg border px-3 py-2 text-sm text-white transition focus:outline-none focus:ring-2 ${
      hasError
        ? 'border-red-500 bg-red-950/30 focus:border-red-400 focus:ring-red-500/30'
        : 'border-slate-700 bg-slate-950 focus:border-blue-500 focus:ring-blue-500/30'
    }`;
  }
  return `w-full rounded-lg border px-3 py-2 text-sm text-slate-900 transition focus:outline-none focus:ring-2 ${
    hasError
      ? 'border-red-500 bg-red-50/40 focus:border-red-500 focus:ring-red-500/25'
      : 'border-slate-300 bg-white focus:border-blue-600 focus:ring-blue-600/20'
  }`;
}

interface FormFieldProps {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  icon?: LucideIcon;
  dark?: boolean;
  className?: string;
  children: ReactNode;
}

export function FormField({
  label,
  required,
  error,
  hint,
  icon: Icon,
  dark = false,
  className = '',
  children,
}: FormFieldProps) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label
        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
          error ? 'text-red-600' : dark ? 'text-slate-200' : 'text-slate-700'
        }`}
      >
        {Icon && <Icon className="h-3.5 w-3.5 opacity-80" />}
        <span>{label}</span>
        {required && <span className="text-red-500">*</span>}
      </label>

      {children}

      {error ? (
        <p role="alert" className="inline-flex items-center gap-1 text-xs font-medium text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className={`text-[11px] ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{hint}</p>
      ) : null}
    </div>
  );
}
