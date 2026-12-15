'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useBrand } from '@/components/branding/brand-provider';
import { apiFetch } from '@/lib/api';

const ROLE_NAMES: Record<string, string> = {
  ASPIRANT: 'Aspirante',
  STUDENT: 'Estudiante',
  GUARDIAN: 'Acudiente / Padre de Familia',
};

export default function PublicRegisterPage() {
  const { bootstrap, isLoading } = useBrand();
  const [form, setForm] = useState({
    email: '',
    firstName: '',
    lastName: '',
    phone: '',
    requestedRoleCode: 'ASPIRANT',
    habeasDataAccepted: false,
  });
  const [step, setStep] = useState<'FORM' | 'OTP' | 'DONE'>('FORM');
  const [otpCode, setOtpCode] = useState('');
  const [feedback, setFeedback] = useState<{ msg?: string; err?: string; devOtp?: string }>({});
  const [busy, setBusy] = useState(false);

  if (isLoading) {
    return <div className="p-10 text-center text-sm text-slate-500">Cargando...</div>;
  }

  const access = bootstrap?.accessConfig;
  const allowedRoles = access?.allowedSelfRegisterRoles ?? [];

  if (!access?.allowPublicRegistration) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Registro Público Cerrado</h1>
          <p className="mt-3 text-sm text-slate-600">
            {bootstrap?.schoolConfig?.officialName ?? 'Esta institución'} opera actualmente en modo
            cerrado. Tu cuenta debe ser creada previamente por administración o secretaría académica.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/login"
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Ir a Iniciar Sesión
            </Link>
            <Link
              href="/"
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Volver al Portal
            </Link>
          </div>
        </div>
      </main>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback({});
    try {
      const res = await apiFetch<{
        approvalMode: string;
        status: string;
        message: string;
        devOtpPreview?: string;
      }>('/api/public/register', {
        method: 'POST',
        body: {
          ...form,
          requestedRoleCode: allowedRoles.includes(form.requestedRoleCode)
            ? form.requestedRoleCode
            : allowedRoles[0] || 'ASPIRANT',
        },
      });

      if (res.approvalMode === 'EMAIL_OTP_AUTO') {
        setStep('OTP');
        setFeedback({ msg: res.message, devOtp: res.devOtpPreview });
      } else {
        setStep('DONE');
        setFeedback({ msg: res.message });
      }
    } catch (err) {
      setFeedback({ err: err instanceof Error ? err.message : 'Error al registrar.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback((prev) => ({ ...prev, err: undefined }));
    try {
      const res = await apiFetch<{ message: string }>('/api/public/register/verify-otp', {
        method: 'POST',
        body: { email: form.email, code: otpCode },
      });
      setStep('DONE');
      setFeedback({ msg: res.message });
    } catch (err) {
      setFeedback((prev) => ({
        ...prev,
        err: err instanceof Error ? err.message : 'Código OTP inválido.',
      }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 py-12">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {bootstrap?.schoolConfig?.officialName}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Registro Público</h1>

        {step === 'FORM' && (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                required
                placeholder="Nombres"
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Apellidos"
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              type="email"
              placeholder="Correo electrónico (será tu usuario único)"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Teléfono (opcional)"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Perfil solicitado</label>
              <select
                value={allowedRoles.includes(form.requestedRoleCode) ? form.requestedRoleCode : allowedRoles[0]}
                onChange={(e) => setForm({ ...form, requestedRoleCode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {allowedRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_NAMES[r] ?? r}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={form.habeasDataAccepted}
                onChange={(e) => setForm({ ...form, habeasDataAccepted: e.target.checked })}
                className="mt-0.5"
              />
              <span>
                Acepto la política de tratamiento de datos personales (Ley 1581 de 2012).
              </span>
            </label>

            {feedback.err && (
              <p className="rounded-lg bg-red-50 p-3 text-xs font-medium text-red-700">{feedback.err}</p>
            )}

            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Enviando...' : 'Completar Registro'}
            </button>
          </form>
        )}

        {step === 'OTP' && (
          <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
            <p className="text-sm text-slate-600">{feedback.msg}</p>
            {feedback.devOtp && (
              <p className="rounded-lg bg-amber-50 p-3 text-xs font-mono text-amber-900">
                [DEV OTP]: {feedback.devOtp}
              </p>
            )}
            <input
              required
              maxLength={6}
              placeholder="Código OTP de 6 dígitos"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest"
            />
            {feedback.err && (
              <p className="rounded-lg bg-red-50 p-3 text-xs font-medium text-red-700">{feedback.err}</p>
            )}
            <button
              disabled={busy}
              type="submit"
              className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? 'Verificando...' : 'Activar Cuenta'}
            </button>
          </form>
        )}

        {step === 'DONE' && (
          <div className="mt-6 space-y-4">
            <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{feedback.msg}</p>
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
          <Link href="/" className="hover:underline">
            ← Volver al portal institucional
          </Link>
        </div>
      </div>
    </main>
  );
}
