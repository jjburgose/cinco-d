'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';

export default function SetupPasswordPage() {
  const [step, setStep] = useState<'REQUEST' | 'SETUP' | 'DONE'>('REQUEST');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function requestCode(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: string; devOtpPreview?: string }>(
        '/api/auth/password/request-setup',
        { method: 'POST', body: { email } },
      );
      setMessage(res.message);
      setDevOtp(res.devOtpPreview ?? null);
      setStep('SETUP');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible enviar el código.');
    } finally {
      setBusy(false);
    }
  }

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/password/setup', {
        method: 'POST',
        body: { email, code, newPassword },
      });
      setMessage(res.message);
      setStep('DONE');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al configurar contraseña.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-bold text-slate-900">Definir o Restablecer Contraseña</h1>
        <p className="mt-1 text-xs text-slate-500">
          Validaremos tu correo registrado mediante un código OTP de 6 dígitos.
        </p>

        {step === 'REQUEST' && (
          <form onSubmit={requestCode} className="mt-6 space-y-4">
            <input
              required
              type="email"
              placeholder="Correo registrado en el colegio"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {error && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Enviando...' : 'Solicitar código OTP'}
            </button>
          </form>
        )}

        {step === 'SETUP' && (
          <form onSubmit={submitPassword} className="mt-6 space-y-4">
            {message && <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800">{message}</p>}
            {devOtp && (
              <p className="rounded-lg bg-amber-50 p-3 font-mono text-xs text-amber-900">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <input
              required
              maxLength={6}
              placeholder="Código OTP (6 dígitos)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest"
            />
            <input
              required
              type="password"
              placeholder="Nueva contraseña (mín. 8, mayúscula, minúscula, número)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {error && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Guardando...' : 'Guardar nueva contraseña'}
            </button>
          </form>
        )}

        {step === 'DONE' && (
          <div className="mt-6 space-y-4">
            <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{message}</p>
            <Link
              href="/login"
              className="block w-full rounded-lg px-4 py-2.5 text-center text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Ir a Iniciar Sesión
            </Link>
          </div>
        )}

        <div className="mt-6 text-center text-xs text-slate-500">
          <Link href="/login" className="hover:underline">
            ← Volver al login
          </Link>
        </div>
      </div>
    </main>
  );
}
