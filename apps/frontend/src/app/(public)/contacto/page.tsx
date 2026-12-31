'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ArrowLeft, Building2, Clock, Mail, MapPin, MessageSquare, Phone, Send, Star, User } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { PUBLIC_CONTACT_TOUR } from '@/components/help-tour/tours/public-tours';
import { PublicShell, extractFooterConfig } from '@/components/landing/public-shell';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { SearchableSelect } from '@/components/ui/searchable-select';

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
  const campuses = bootstrap?.campuses ?? [];
  const mainCampus = bootstrap?.mainCampus ?? campuses[0] ?? null;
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
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: PUBLIC_CONTACT_TOUR,
        theme: 'brand',
      }}
    >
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

      <section className="mx-auto max-w-6xl space-y-10 px-6 py-12">
        <div className="grid gap-10 md:grid-cols-2">
          <div data-tour="contact-info" className="space-y-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold" style={{ color: 'var(--brand-primary)' }}>
                  {mainCampus ? mainCampus.name : 'Información de Contacto'}
                </h2>
                {mainCampus?.isMain && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-amber-800">
                    <Star className="h-3 w-3 fill-amber-500 text-amber-600" />
                    Sede Principal
                  </span>
                )}
              </div>
              <div className="mt-4 space-y-3 text-sm text-slate-700">
                <p className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>
                    {mainCampus?.address || school?.address || 'Dirección institucional por configurar'}
                    {mainCampus?.cityName || school?.cityName
                      ? ` · ${mainCampus?.cityName || school?.cityName}`
                      : ''}
                    {mainCampus?.departmentName || school?.departmentName
                      ? `, ${mainCampus?.departmentName || school?.departmentName}`
                      : ''}
                  </span>
                </p>
                <p className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>{mainCampus?.phone || school?.phone || 'Teléfono por configurar'}</span>
                </p>
                <p className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>{mainCampus?.email || school?.publicEmail || 'Correo institucional por configurar'}</span>
                </p>
                {mainCampus?.scheduleInfo && (
                  <p className="flex items-center gap-2.5">
                    <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{mainCampus.scheduleInfo}</span>
                  </p>
                )}
                {mainCampus?.coordinatorName && (
                  <p className="flex items-center gap-2.5 text-xs text-slate-500">
                    <User className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>
                      Coordinación de Sede: <strong className="text-slate-700">{mainCampus.coordinatorName}</strong>
                    </span>
                  </p>
                )}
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
            data-tour="contact-pqrs-form"
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <MessageSquare className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
            Radicar Solicitud / PQRS
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Tipo de solicitud">
              <SearchableSelect
                value={pqrsForm.pqrsType}
                onChange={(e) => setPqrsForm({ ...pqrsForm, pqrsType: e.target.value })}
                className={fieldInputClass(false)}
              >
                <option value="CONTACT">Contacto General</option>
                <option value="PETITION">Petición</option>
                <option value="COMPLAINT">Queja</option>
                <option value="CLAIM">Reclamo</option>
                <option value="SUGGESTION">Sugerencia</option>
              </SearchableSelect>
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
        </div>

        {campuses.length > 0 && (
          <div id="sedes" className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Building2 className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
              Directorio de Sedes Educativas ({campuses.length})
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Ubicación, canales de contacto y horarios de cada sede institucional.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {campuses.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-xl border p-4 ${
                    c.isMain
                      ? 'border-amber-300 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900">{c.name}</h3>
                    {c.isMain && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                        <Star className="h-3 w-3 fill-amber-500 text-amber-600" />
                        Principal
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {c.code}
                    {c.zoneType ? ` · ${c.zoneType}` : ''}
                    {c.daneCampusCode ? ` · DANE ${c.daneCampusCode}` : ''}
                  </p>
                  <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                    {c.address && (
                      <p className="flex items-start gap-1.5">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>
                          {c.address}
                          {c.cityName ? `, ${c.cityName}` : ''}
                          {c.departmentName ? ` (${c.departmentName})` : ''}
                        </span>
                      </p>
                    )}
                    {c.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{c.phone}</span>
                      </p>
                    )}
                    {c.email && (
                      <p className="flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{c.email}</span>
                      </p>
                    )}
                    {c.scheduleInfo && (
                      <p className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>{c.scheduleInfo}</span>
                      </p>
                    )}
                    {c.coordinatorName && (
                      <p className="pt-1 text-[11px] text-slate-500">
                        Encargado(a): <strong className="text-slate-700">{c.coordinatorName}</strong>
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </PublicShell>
  );
}
