'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { KeyRound, MailCheck } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

export default function TenantLoginPage() {
  const router = useRouter();
  const { bootstrap } = useBrand();
  const setTenantSession = useAuthStore((s) => s.setTenantSession);

  const [tab, setTab] = useState<'PASSWORD' | 'OTP'>('OTP');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function redirectAfterLogin(user: TenantSessionUser) {
    if (
      user.roles.includes('SCHOOL_ADMIN') ||
      user.roles.includes('ACADEMIC_COORDINATOR') ||
      user.roles.includes('SECRETARY')
    ) {
      router.push('/admin');
      return;
    }
    if (user.roles.includes('TEACHER')) {
      router.push('/docente');
      return;
    }
    router.push('/familia');
  }

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
        '/api/auth/login',
        { method: 'POST', body: { email, password } },
      );
      setTenantSession(res.accessToken, res.user);
      redirectAfterLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    setDevOtp(null);
    try {
      const res = await apiFetch<{ message: string; devOtpPreview?: string }>(
        '/api/auth/email/request-code',
        { method: 'POST', body: { email } },
      );
      setOtpRequested(true);
      setInfo(res.message);
      if (res.devOtpPreview) setDevOtp(res.devOtpPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible enviar el código.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
        '/api/auth/email/verify-code',
        { method: 'POST', body: { email, code: otpCode } },
      );
      setTenantSession(res.accessToken, res.user);
      redirectAfterLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código OTP inválido.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {bootstrap?.schoolConfig?.officialName ?? 'CINCO D (5D)'}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Iniciar Sesión</h1>
        <p className="mt-1 text-xs text-slate-500">
          Ingresa con tu correo electrónico institucional o registrado.
        </p>

        {/* Selector de modalidad dual */}
        <div className="mt-6 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('OTP');
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'OTP' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <MailCheck className="h-4 w-4" />
            Correo + OTP
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('PASSWORD');
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'PASSWORD' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <KeyRound className="h-4 w-4" />
            Contraseña
          </button>
        </div>

        {tab === 'PASSWORD' ? (
          <form onSubmit={handlePasswordLogin} className="mt-6 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Correo electrónico</label>
              <input
                required
                type="email"
                placeholder="usuario@colegio.edu.co"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Contraseña</label>
              <input
                required
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {error && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Ingresando...' : 'Entrar con contraseña'}
            </button>
          </form>
        ) : !otpRequested ? (
          <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Correo registrado</label>
              <input
                required
                type="email"
                placeholder="admin@demo.cincod.edu.co"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            {error && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Enviando código...' : 'Enviar código de 6 dígitos'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
            {info && <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800">{info}</p>}
            {devOtp && (
              <p className="rounded-lg bg-amber-50 p-3 font-mono text-xs text-amber-900">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Código OTP enviado a {email}
              </label>
              <input
                required
                maxLength={6}
                placeholder="000000"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest"
              />
            </div>
            {error && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Verificando...' : 'Verificar e Ingresar'}
            </button>
            <button
              type="button"
              onClick={() => {
                setOtpRequested(false);
                setOtpCode('');
                setDevOtp(null);
              }}
              className="w-full text-xs text-slate-500 hover:underline"
            >
              Cambiar correo o reenviar código
            </button>
          </form>
        )}

        <div className="mt-6 flex flex-col gap-2 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          <Link href="/setup-password" className="font-medium text-blue-700 hover:underline">
            ¿Primera vez o olvidaste tu contraseña? Definir contraseña con OTP
          </Link>
          {bootstrap?.accessConfig?.allowPublicRegistration && (
            <Link href="/registro" className="font-medium text-emerald-700 hover:underline">
              ¿No tienes cuenta? Ir al registro público
            </Link>
          )}
          <Link href="/" className="hover:underline">
            ← Volver al portal institucional
          </Link>
        </div>
      </div>
    </main>
  );
}
