'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, Clock, Mail, MapPin, MessageSquare, Phone, Send, User } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { PublicShell, extractFooterConfig } from '@/components/landing/public-shell';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

export default function ContactPqrsPage() {
  const toast = useToast();
  const { bootstrap, isLoading } = useBrand();

  const [pqrsForm, setPqrsForm] = useState({
    pqrsType: 'CONTACT',
    senderName: '',
    senderEmail: '',
    senderPhone: '',
    subject: '',
    message: '',
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  const school = bootstrap?.schoolConfig;
  const footer = extractFooterConfig(school ?? null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (pqrsForm.senderName.trim().length < 2) errs.senderName = 'Ingresa tu nombre completo.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pqrsForm.senderEmail.trim())) {
      errs.senderEmail = 'Ingresa un correo electrónico válido.';
    }
    if (pqrsForm.subject.trim().length < 4) errs.subject = 'El asunto debe tener al menos 4 caracteres.';
    if (pqrsForm.message.trim().length < 10) errs.message = 'Describe tu solicitud con al menos 10 caracteres.';

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige los errores del formulario PQRS.');
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const res = await apiFetch<{ radicado: string; message: string }>('/api/public/pqrs', {
        method: 'POST',
        body: pqrsForm,
      });
      toast.success('PQRS radicada exitosamente', `Número de radicado: ${res.radicado}`);
      setPqrsForm({
        pqrsType: 'CONTACT',
        senderName: '',
        senderEmail: '',
        senderPhone: '',
        subject: '',
        message: '',
      });
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error('Error al radicar PQRS', err instanceof Error ? err.message : '');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PublicShell>
      <section
        className="py-12 text-white"
        style={{
          background: `linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-secondary) 100%)`,
        }}
      >
        <div className="mx-auto max-w-6xl px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-white/80 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al inicio
          </Link>
          <h1 className="mt-3 flex items-center gap-2.5 text-3xl font-extrabold">
            <MessageSquare className="h-7 w-7" />
            Contacto y Buzón PQRS
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/90">
            Comunícate con nuestra institución o radica peticiones, quejas, reclamos y sugerencias con número de radicado.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-10 px-6 py-12 md:grid-cols-2">
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold" style={{ color: 'var(--brand-primary)' }}>
              Información de Contacto
            </h2>
            <div className="mt-4 space-y-3 text-sm text-slate-700">
              <p className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  {school?.address || 'Dirección institucional por configurar'}
                  {school?.cityName ? ` · ${school.cityName}` : ''}
                </span>
              </p>
              <p className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                <span>{school?.phone || 'Teléfono por configurar'}</span>
              </p>
              <p className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                <span>{school?.publicEmail || 'Correo institucional por configurar'}</span>
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold" style={{ color: 'var(--brand-primary)' }}>
              <Clock className="h-5 w-5" />
              {footer.scheduleTitle}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              {footer.scheduleLines.map((line, idx) => (
                <li key={idx}>• {line}</li>
              ))}
            </ul>
          </div>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <MessageSquare className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
            Radicar Solicitud / PQRS
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Tipo de solicitud">
              <select
                value={pqrsForm.pqrsType}
                onChange={(e) => setPqrsForm({ ...pqrsForm, pqrsType: e.target.value })}
                className={fieldInputClass(false)}
              >
                <option value="CONTACT">Contacto General</option>
                <option value="PETITION">Petición</option>
                <option value="COMPLAINT">Queja</option>
                <option value="CLAIM">Reclamo</option>
                <option value="SUGGESTION">Sugerencia</option>
              </select>
            </FormField>
            <FormField label="Nombre completo" required icon={User} error={errors.senderName}>
              <input
                value={pqrsForm.senderName}
                onChange={(e) => {
                  setPqrsForm({ ...pqrsForm, senderName: e.target.value });
                  setErrors((p) => ({ ...p, senderName: '' }));
                }}
                className={fieldInputClass(Boolean(errors.senderName))}
              />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Correo electrónico" required icon={Mail} error={errors.senderEmail}>
              <input
                type="email"
                value={pqrsForm.senderEmail}
                onChange={(e) => {
                  setPqrsForm({ ...pqrsForm, senderEmail: e.target.value });
                  setErrors((p) => ({ ...p, senderEmail: '' }));
                }}
                className={fieldInputClass(Boolean(errors.senderEmail))}
              />
            </FormField>
            <FormField label="Teléfono (opcional)" icon={Phone}>
              <input
                value={pqrsForm.senderPhone}
                onChange={(e) => setPqrsForm({ ...pqrsForm, senderPhone: e.target.value })}
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>

          <FormField label="Asunto" required error={errors.subject}>
            <input
              value={pqrsForm.subject}
              onChange={(e) => {
                setPqrsForm({ ...pqrsForm, subject: e.target.value });
                setErrors((p) => ({ ...p, subject: '' }));
              }}
              className={fieldInputClass(Boolean(errors.subject))}
            />
          </FormField>

          <FormField label="Mensaje o solicitud" required error={errors.message}>
            <textarea
              rows={4}
              value={pqrsForm.message}
              onChange={(e) => {
                setPqrsForm({ ...pqrsForm, message: e.target.value });
                setErrors((p) => ({ ...p, message: '' }));
              }}
              className={fieldInputClass(Boolean(errors.message))}
            />
          </FormField>

          <button
            disabled={submitting}
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Radicando...' : 'Radicar PQRS'}
          </button>
        </form>
      </section>
    </PublicShell>
  );
}
