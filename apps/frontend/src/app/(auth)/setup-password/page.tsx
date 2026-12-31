'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Mail, Save, Send, ShieldCheck } from 'lucide-react';
import { AuthBackgroundShell } from '@/components/auth/auth-background-shell';
import { useBrand } from '@/components/branding/brand-provider';
import { SETUP_PASSWORD_TOUR } from '@/components/help-tour/tours/auth-tours';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

export default function SetupPasswordPage() {
  const toast = useToast();
  const { bootstrap } = useBrand();
  const [step, setStep] = useState<'REQUEST' | 'SETUP' | 'DONE'>('REQUEST');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  async function requestCode(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors({ email: 'Ingresa un correo electrónico válido.' });
      toast.warning('Correo inválido');
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string; devOtpPreview?: string }>(
        '/api/auth/password/request-setup',
        { method: 'POST', body: { email } },
      );
      setDevOtp(res.devOtpPreview ?? null);
      setStep('SETUP');
      toast.success('Código OTP enviado', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Error solicitando código', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!/^\d{6}$/.test(code.trim())) errs.code = 'El código OTP debe tener 6 dígitos.';
    if (
      newPassword.length < 8 ||
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      errs.newPassword = 'Mínimo 8 caracteres incluyendo mayúscula, minúscula y número.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/password/setup', {
        method: 'POST',
        body: { email, code, newPassword },
      });
      setStep('DONE');
      toast.success('Contraseña actualizada', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('No se pudo configurar contraseña', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthBackgroundShell
      helpTour={{
        scopeKey: `auth:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: SETUP_PASSWORD_TOUR,
        theme: 'brand',
      }}
    >
      <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-8 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-3">
          {bootstrap?.schoolConfig?.logoUrl && (
            <img
              src={bootstrap.schoolConfig.logoUrl}
              alt={bootstrap.schoolConfig.officialName}
              className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1 shadow-sm"
            />
          )}
          <div className="min-w-0">
            {bootstrap?.schoolConfig?.officialName && (
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {bootstrap.schoolConfig.officialName}
              </p>
            )}
            <h1 className="text-xl font-bold text-slate-900">Definir o Restablecer Contraseña</h1>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Validaremos tu correo registrado mediante un código OTP de 6 dígitos.
        </p>

        {step === 'REQUEST' && (
          <form noValidate onSubmit={requestCode} className="mt-6 space-y-4">
            <FormField label="Correo registrado" required icon={Mail} error={errors.email}>
              <input
                type="email"
                placeholder="usuario@colegio.edu.co"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrors({});
                }}
                className={fieldInputClass(Boolean(errors.email))}
              />
            </FormField>
            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Send className="h-4 w-4" />
              {busy ? 'Enviando...' : 'Solicitar código OTP'}
            </button>
          </form>
        )}

        {step === 'SETUP' && (
          <form noValidate onSubmit={submitPassword} className="mt-6 space-y-4">
            {devOtp && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <FormField label="Código OTP (6 dígitos)" required icon={ShieldCheck} error={errors.code}>
              <input
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setErrors((p) => ({ ...p, code: '' }));
                }}
                className={`${fieldInputClass(Boolean(errors.code))} text-center font-mono text-lg tracking-widest`}
              />
            </FormField>
            <FormField
              label="Nueva contraseña"
              required
              icon={KeyRound}
              error={errors.newPassword}
              hint="Mínimo 8 caracteres, mayúscula, minúscula y número."
            >
              <input
                type="password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setErrors((p) => ({ ...p, newPassword: '' }));
                }}
                className={fieldInputClass(Boolean(errors.newPassword))}
              />
            </FormField>
            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Save className="h-4 w-4" />
              {busy ? 'Guardando...' : 'Guardar nueva contraseña'}
            </button>
          </form>
        )}

        {step === 'DONE' && (
          <div className="mt-6 space-y-4">
            <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">
              Contraseña configurada exitosamente. Ya puedes iniciar sesión.
            </p>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Ir a Iniciar Sesión
            </Link>
          </div>
        )}

        <div data-tour="setup-back-link" className="mt-6 text-center text-xs text-slate-500">
          <Link href="/login" className="inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al login
          </Link>
        </div>
      </div>
    </AuthBackgroundShell>
  );
}
