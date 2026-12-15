'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type SuperAdminSessionUser } from '@/stores/auth.store';

export default function SuperAdminLoginPage() {
  const router = useRouter();
  const setSuperAdminSession = useAuthStore((s) => s.setSuperAdminSession);

  const [mode, setMode] = useState<'OTP' | 'PASSWORD'>('OTP');
  const [email, setEmail] = useState('superadmin@cincod.edu.co');
  const [password, setPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handlePassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ accessToken: string; superAdmin: SuperAdminSessionUser }>(
        '/api/superadmin/auth/login',
        { method: 'POST', body: { email, password } },
      );
      setSuperAdminSession(res.accessToken, res.superAdmin);
      router.push('/superadmin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: string; devOtpPreview?: string }>(
        '/api/superadmin/auth/email/request-code',
        { method: 'POST', body: { email } },
      );
      setOtpSent(true);
      setDevOtp(res.devOtpPreview ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible solicitar el OTP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ accessToken: string; superAdmin: SuperAdminSessionUser }>(
        '/api/superadmin/auth/email/verify-code',
        { method: 'POST', body: { email, code } },
      );
      setSuperAdminSession(res.accessToken, res.superAdmin);
      router.push('/superadmin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP inválido.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-8 shadow-xl">
        <div className="flex items-center gap-2 text-blue-400">
          <ShieldCheck className="h-6 w-6" />
          <span className="text-xs font-bold uppercase tracking-wider">CINCO D · Nivel Plataforma</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold">Acceso SuperAdmin SaaS</h1>
        <p className="mt-1 text-xs text-slate-400">Autenticación aislada sobre BD maestra db_cincod.</p>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-lg bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('OTP');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-semibold ${
              mode === 'OTP' ? 'bg-blue-600 text-white' : 'text-slate-300'
            }`}
          >
            Correo + OTP
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('PASSWORD');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-semibold ${
              mode === 'PASSWORD' ? 'bg-blue-600 text-white' : 'text-slate-300'
            }`}
          >
            Contraseña
          </button>
        </div>

        {mode === 'PASSWORD' ? (
          <form onSubmit={handlePassword} className="mt-5 space-y-4">
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <input
              required
              type="password"
              placeholder="Contraseña"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            {error && <p className="rounded-lg bg-red-950 p-3 text-xs text-red-300">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold hover:bg-blue-500"
            >
              {busy ? 'Validando...' : 'Ingresar'}
            </button>
          </form>
        ) : !otpSent ? (
          <form onSubmit={handleRequestOtp} className="mt-5 space-y-4">
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            {error && <p className="rounded-lg bg-red-950 p-3 text-xs text-red-300">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold hover:bg-blue-500"
            >
              {busy ? 'Enviando...' : 'Solicitar código OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
            {devOtp && (
              <p className="rounded-lg bg-amber-950/80 p-3 font-mono text-xs text-amber-200">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <input
              required
              maxLength={6}
              placeholder="Código OTP (6 dígitos)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-center font-mono text-lg tracking-widest text-white"
            />
            {error && <p className="rounded-lg bg-red-950 p-3 text-xs text-red-300">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg bg-blue-600 py-2.5 text-sm font-semibold hover:bg-blue-500"
            >
              {busy ? 'Verificando...' : 'Verificar e Ingresar'}
            </button>
          </form>
        )}

        <div className="mt-6 text-center text-xs text-slate-400">
          <Link href="/" className="hover:underline">
            ← Volver a la plataforma
          </Link>
        </div>
      </div>
    </main>
  );
}
