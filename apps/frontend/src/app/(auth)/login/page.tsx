'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, LogIn, Mail, MailCheck, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { AuthBackgroundShell } from '@/components/auth/auth-background-shell';
import { useBrand } from '@/components/branding/brand-provider';
import { TENANT_LOGIN_TOUR } from '@/components/help-tour/tours/auth-tours';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

export default function TenantLoginPage() {
  const router = useRouter();
  const toast = useToast();
  const { bootstrap } = useBrand();
  const setTenantSession = useAuthStore((s) => s.setTenantSession);

  const [tab, setTab] = useState<'PASSWORD' | 'OTP'>('PASSWORD');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  function redirectAfterLogin(user: TenantSessionUser) {
    if (
      user.roles.includes('SCHOOL_ADMIN') ||
      user.roles.includes('RECTOR') ||
      user.roles.includes('ACADEMIC_COORDINATOR') ||
      user.roles.includes('DISCIPLINE_COORDINATOR') ||
      user.roles.includes('SECRETARY') ||
      user.roles.includes('COUNSELOR')
    ) {
      router.push('/admin');
      return;
    }
    if (user.roles.includes('TEACHER')) {
      router.push('/docente');
      return;
    }
    if (
      user.roles.includes('ASPIRANT') &&
      !user.roles.includes('GUARDIAN') &&
      !user.roles.includes('STUDENT')
    ) {
      router.push('/inscripciones');
      return;
    }
    router.push('/familia');
  }

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Ingresa un correo electrónico válido.';
    }
    if (!password) errs.password = 'Ingresa tu contraseña.';
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
        '/api/auth/login',
        { method: 'POST', body: { email, password } },
      );
      setTenantSession(res.accessToken, res.user);
      toast.success('Bienvenido a CINCO D', `${res.user.firstName} ${res.user.lastName}`);
      redirectAfterLogin(res.user);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Acceso denegado', err instanceof Error ? err.message : 'Credenciales inválidas.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrors({ email: 'Ingresa un correo electrónico válido.' });
      toast.warning('Correo inválido');
      return;
    }

    setErrors({});
    setBusy(true);
    setDevOtp(null);
    try {
      const res = await apiFetch<{ message: string; devOtpPreview?: string }>(
        '/api/auth/email/request-code',
        { method: 'POST', body: { email } },
      );
      setOtpRequested(true);
      if (res.devOtpPreview) setDevOtp(res.devOtpPreview);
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
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setErrors({ code: 'El código OTP debe tener exactamente 6 dígitos.' });
      toast.warning('Código OTP incompleto');
      return;
    }

    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
        '/api/auth/email/verify-code',
        { method: 'POST', body: { email, code: otpCode } },
      );
      setTenantSession(res.accessToken, res.user);
      toast.success('Sesión iniciada', `Hola, ${res.user.firstName}`);
      redirectAfterLogin(res.user);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Código incorrecto', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthBackgroundShell
      helpTour={{
        scopeKey: `auth:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: TENANT_LOGIN_TOUR,
        theme: 'brand',
      }}
    >
      <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-8 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-3">
          {bootstrap?.schoolConfig?.logoUrl && (
            <img
              src={bootstrap.schoolConfig.logoUrl}
              alt={bootstrap.schoolConfig.officialName}
              className="h-12 w-12 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1 shadow-sm"
            />
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {bootstrap?.schoolConfig?.officialName ?? 'CINCO D (5D)'}
            </p>
            <h1 className="mt-0.5 text-2xl font-bold text-slate-900">Iniciar Sesión</h1>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Acceso único por correo electrónico institucional o registrado.
        </p>

        <div className="mt-5">
          <FormTabs
            activeTab={tab}
            onChange={(id) => {
              setTab(id as 'PASSWORD' | 'OTP');
              setErrors({});
            }}
            tabs={[
              { id: 'PASSWORD', label: 'Contraseña', icon: KeyRound },
              { id: 'OTP', label: 'Correo + OTP', icon: MailCheck },
            ]}
          />
        </div>

        {tab === 'PASSWORD' ? (
          <form noValidate onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
            <FormField label="Correo electrónico" required icon={Mail} error={errors.email}>
              <input
                type="email"
                placeholder="jjburgose@gmail.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrors((p) => ({ ...p, email: '' }));
                }}
                className={fieldInputClass(Boolean(errors.email))}
              />
            </FormField>

            <FormField label="Contraseña" required icon={KeyRound} error={errors.password}>
              <input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrors((p) => ({ ...p, password: '' }));
                }}
                className={fieldInputClass(Boolean(errors.password))}
              />
            </FormField>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <LogIn className="h-4 w-4" />
              {busy ? 'Ingresando...' : 'Entrar con contraseña'}
            </button>
          </form>
        ) : !otpRequested ? (
          <form noValidate onSubmit={handleRequestOtp} className="mt-5 space-y-4">
            <FormField label="Correo registrado" required icon={Mail} error={errors.email}>
              <input
                type="email"
                placeholder="jjburgose@gmail.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrors((p) => ({ ...p, email: '' }));
                }}
                className={fieldInputClass(Boolean(errors.email))}
              />
            </FormField>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Send className="h-4 w-4" />
              {busy ? 'Enviando código...' : 'Enviar código de 6 dígitos'}
            </button>
          </form>
        ) : (
          <form noValidate onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
            {devOtp && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <FormField
              label={`Código OTP enviado a ${email}`}
              required
              icon={ShieldCheck}
              error={errors.code}
            >
              <input
                maxLength={6}
                placeholder="000000"
                value={otpCode}
                onChange={(e) => {
                  setOtpCode(e.target.value);
                  setErrors((p) => ({ ...p, code: '' }));
                }}
                className={`${fieldInputClass(Boolean(errors.code))} text-center font-mono text-lg tracking-widest`}
              />
            </FormField>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <LogIn className="h-4 w-4" />
              {busy ? 'Verificando...' : 'Verificar e Ingresar'}
            </button>

            <button
              type="button"
              onClick={() => {
                setOtpRequested(false);
                setOtpCode('');
                setDevOtp(null);
              }}
              className="inline-flex w-full items-center justify-center gap-1.5 text-xs text-slate-500 hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Cambiar correo o reenviar código
            </button>
          </form>
        )}

        <div
          data-tour="auth-footer-links"
          className="mt-6 flex flex-col gap-2 border-t border-slate-100 pt-4 text-center text-xs text-slate-500"
        >
          <Link href="/setup-password" className="font-medium text-blue-700 hover:underline">
            ¿Primera vez o olvidaste tu contraseña? Definir contraseña con OTP
          </Link>
          {bootstrap?.accessConfig?.allowPublicRegistration && (
            <Link href="/registro" className="font-medium text-emerald-700 hover:underline">
              ¿No tienes cuenta? Ir al registro público
            </Link>
          )}
          <Link href="/" className="inline-flex items-center justify-center gap-1 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al portal institucional
          </Link>
        </div>
      </div>
    </AuthBackgroundShell>
  );
}
