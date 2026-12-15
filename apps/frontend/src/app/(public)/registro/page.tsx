'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Mail, Phone, ShieldCheck, User, UserPlus } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

const ROLE_NAMES: Record<string, string> = {
  ASPIRANT: 'Aspirante',
  STUDENT: 'Estudiante',
  GUARDIAN: 'Acudiente / Padre de Familia',
};

export default function PublicRegisterPage() {
  const toast = useToast();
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
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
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
    const errs: FieldErrors = {};
    if (form.firstName.trim().length < 2) errs.firstName = 'Mínimo 2 caracteres.';
    if (form.lastName.trim().length < 2) errs.lastName = 'Mínimo 2 caracteres.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      errs.email = 'Ingresa un correo electrónico válido.';
    }
    if (access?.requireHabeasDataConsent && !form.habeasDataAccepted) {
      errs.habeasDataAccepted = 'Debes aceptar la política de datos personales (Ley 1581).';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados');
      return;
    }

    setErrors({});
    setBusy(true);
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
        setDevOtp(res.devOtpPreview ?? null);
        toast.success('Código OTP enviado', res.message);
      } else {
        setStep('DONE');
        setDoneMsg(res.message);
        toast.success('Solicitud registrada', res.message);
      }
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Error al registrar', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setErrors({ code: 'El código OTP debe tener 6 dígitos.' });
      toast.warning('Código OTP inválido');
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/public/register/verify-otp', {
        method: 'POST',
        body: { email: form.email, code: otpCode },
      });
      setStep('DONE');
      setDoneMsg(res.message);
      toast.success('Cuenta activada', res.message);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('OTP inválido', err instanceof Error ? err.message : '');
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
          <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Nombres" required icon={User} error={errors.firstName}>
                <input
                  value={form.firstName}
                  onChange={(e) => {
                    setForm({ ...form, firstName: e.target.value });
                    setErrors((p) => ({ ...p, firstName: '' }));
                  }}
                  className={fieldInputClass(Boolean(errors.firstName))}
                />
              </FormField>
              <FormField label="Apellidos" required icon={User} error={errors.lastName}>
                <input
                  value={form.lastName}
                  onChange={(e) => {
                    setForm({ ...form, lastName: e.target.value });
                    setErrors((p) => ({ ...p, lastName: '' }));
                  }}
                  className={fieldInputClass(Boolean(errors.lastName))}
                />
              </FormField>
            </div>

            <FormField label="Correo electrónico (usuario único)" required icon={Mail} error={errors.email}>
              <input
                type="email"
                value={form.email}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  setErrors((p) => ({ ...p, email: '' }));
                }}
                className={fieldInputClass(Boolean(errors.email))}
              />
            </FormField>

            <FormField label="Teléfono (opcional)" icon={Phone}>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Perfil solicitado" required icon={ShieldCheck}>
              <select
                value={allowedRoles.includes(form.requestedRoleCode) ? form.requestedRoleCode : allowedRoles[0]}
                onChange={(e) => setForm({ ...form, requestedRoleCode: e.target.value })}
                className={fieldInputClass(false)}
              >
                {allowedRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_NAMES[r] ?? r}
                  </option>
                ))}
              </select>
            </FormField>

            <div>
              <label className="flex items-start gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={form.habeasDataAccepted}
                  onChange={(e) => {
                    setForm({ ...form, habeasDataAccepted: e.target.checked });
                    setErrors((p) => ({ ...p, habeasDataAccepted: '' }));
                  }}
                  className="mt-0.5"
                />
                <span>Acepto la política de tratamiento de datos personales (Ley 1581 de 2012).</span>
              </label>
              {errors.habeasDataAccepted && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.habeasDataAccepted}</p>
              )}
            </div>

            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <UserPlus className="h-4 w-4" />
              {busy ? 'Enviando...' : 'Completar Registro'}
            </button>
          </form>
        )}

        {step === 'OTP' && (
          <form noValidate onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
            {devOtp && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 font-mono text-xs text-amber-900">
                [DEV OTP]: <strong>{devOtp}</strong>
              </p>
            )}
            <FormField label="Código OTP de 6 dígitos" required icon={ShieldCheck} error={errors.code}>
              <input
                maxLength={6}
                value={otpCode}
                onChange={(e) => {
                  setOtpCode(e.target.value);
                  setErrors({});
                }}
                className={`${fieldInputClass(Boolean(errors.code))} text-center font-mono text-lg tracking-widest`}
              />
            </FormField>
            <button
              disabled={busy}
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <CheckCircle2 className="h-4 w-4" />
              {busy ? 'Verificando...' : 'Activar Cuenta'}
            </button>
          </form>
        )}

        {step === 'DONE' && (
          <div className="mt-6 space-y-4">
            <p className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{doneMsg}</p>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Ir a Iniciar Sesión
            </Link>
          </div>
        )}

        <div className="mt-6 text-center text-xs text-slate-500">
          <Link href="/" className="inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al portal institucional
          </Link>
        </div>
      </div>
    </main>
  );
}
