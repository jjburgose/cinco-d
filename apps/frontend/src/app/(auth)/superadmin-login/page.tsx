'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, LogIn, Mail, MailCheck, Send, ShieldCheck } from 'lucide-react';
import { AuthBackgroundShell } from '@/components/auth/auth-background-shell';
import { SUPERADMIN_LOGIN_TOUR } from '@/components/help-tour/tours/auth-tours';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type SuperAdminSessionUser } from '@/stores/auth.store';

export default function SuperAdminLoginPage() {
  const router = useRouter();
  const toast = useToast();
  const setSuperAdminSession = useAuthStore((s) => s.setSuperAdminSession);

  const [mode, setMode] = useState<'PASSWORD' | 'OTP'>('PASSWORD');
  const [email, setEmail] = useState('jjburgose@gmail.com');
  const [password, setPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  async function handlePassword(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = 'Correo inválido.';
    if (!password) errs.password = 'Ingresa tu contraseña.';
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ accessToken: string; superAdmin: SuperAdminSessionUser }>(
        '/api/superadmin/auth/login',
        { method: 'POST', body: { email, password } },
      );
      setSuperAdminSession(res.accessToken, res.superAdmin);
      toast.success('Sesión SuperAdmin iniciada', res.superAdmin.email);
      router.push('/superadmin');
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Acceso denegado', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors({ email: 'Correo electrónico inválido.' });
      toast.warning('Correo inválido');
      return;
    }

    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string; devOtpPreview?: string }>(
        '/api/superadmin/auth/email/request-code',
        { method: 'POST', body: { email } },
      );
      setOtpSent(true);
      setDevOtp(res.devOtpPreview ?? null);
      toast.success('Código OTP enviado', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('No se pudo enviar OTP', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setErrors({ code: 'El código debe tener 6 dígitos.' });
      toast.warning('Código OTP inválido');
      return;
    }

    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ accessToken: string; superAdmin: SuperAdminSessionUser }>(
        '/api/superadmin/auth/email/verify-code',
        { method: 'POST', body: { email, code } },
      );
      setSuperAdminSession(res.accessToken, res.superAdmin);
      toast.success('Bienvenido SuperAdmin', res.superAdmin.fullName);
      router.push('/superadmin');
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('OTP inválido', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthBackgroundShell
      variant="dark"
      helpTour={{
        scopeKey: 'auth:superadmin',
        primaryTour: SUPERADMIN_LOGIN_TOUR,
        theme: 'dark',
      }}
    >
      <div className="w-full rounded-2xl border border-white/15 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-2 text-blue-400">
          <ShieldCheck className="h-6 w-6" />
          <span className="text-xs font-bold uppercase tracking-wider">CINCO D · Nivel Plataforma</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold">Acceso SuperAdmin SaaS</h1>
        <p className="mt-1 text-xs text-slate-400">Autenticación aislada sobre BD maestra db_cincod.</p>

        <div className="mt-5">
          <FormTabs
            dark
            activeTab={mode}
            onChange={(id) => {
              setMode(id as 'PASSWORD' | 'OTP');
              setErrors({});
            }}
            tabs={[
              { id: 'PASSWORD', label: 'Contraseña', icon: KeyRound },
              { id: 'OTP', label: 'Correo + OTP', icon: MailCheck },
            ]}
          />
        </div>

        {mode === 'PASSWORD' ? (
          <form noValidate onSubmit={handlePassword} className="mt-5 space-y-4">
            <FormField dark label="Correo electrónico" required icon={Mail} error={errors.email}>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrors((p) => ({ ...p, email: '' }));
                }}
                className={fieldInputClass(Boolean(errors.email), true)}
              />
            </FormField>

            <FormField dark label="Contraseña" required icon={KeyRound} error={errors.password}>
              <input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrors((p) => ({ ...p, password: '' }));
                }}
                className={fieldInputClass(Boolean(errors.password), true)}
              />
            </FormField>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold hover:bg-blue-500 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {busy ? 'Validando...' : 'Ingresar'}
            </button>
          </form>
        ) : !otpSent ? (
          <form noValidate onSubmit={handleRequestOtp} className="mt-5 space-y-4">
            <FormField dark label="Correo SuperAdmin" required icon={Mail} error={errors.email}>
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrors((p) => ({ ...p, email: '' }));
                }}
                className={fieldInputClass(Boolean(errors.email), true)}
              />
            </FormField>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold hover:bg-blue-500 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {busy ? 'Enviando...' : 'Solicitar código OTP'}
            </button>
          </form>
        ) : (
          <form noValidate onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
            {devOtp && (
              <p className="rounded-lg bg-amber-950/80 p-3 font-mono text-xs text-amber-200">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <FormField dark label="Código OTP (6 dígitos)" required icon={ShieldCheck} error={errors.code}>
              <input
                maxLength={6}
                placeholder="000000"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setErrors((p) => ({ ...p, code: '' }));
                }}
                className={`${fieldInputClass(Boolean(errors.code), true)} text-center font-mono text-lg tracking-widest`}
              />
            </FormField>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 py-2.5 text-sm font-semibold hover:bg-blue-500 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {busy ? 'Verificando...' : 'Verificar e Ingresar'}
            </button>
          </form>
        )}

        <div className="mt-6 text-center text-xs text-slate-400">
          <Link href="/" className="inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver a la plataforma
          </Link>
        </div>
      </div>
    </AuthBackgroundShell>
  );
}
