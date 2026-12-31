'use client';

import Link from 'next/link';
import { ArrowLeft, Award, Building2, Compass, Mail, MapPin, Phone, ShieldCheck, Star, Users } from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { PUBLIC_ABOUT_TOUR } from '@/components/help-tour/tours/public-tours';
import { PublicShell } from '@/components/landing/public-shell';

export default function AboutSchoolPage() {
  const { bootstrap, isLoading } = useBrand();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  const school = bootstrap?.schoolConfig;
  const campuses = bootstrap?.campuses ?? [];
  const aboutModule = bootstrap?.landingModules.find((m) => m.moduleKey === 'ABOUT');
  const cfg = (aboutModule?.configJson ?? {}) as Record<string, unknown>;

  return (
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: PUBLIC_ABOUT_TOUR,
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
            <Building2 className="h-7 w-7" />
            {aboutModule?.title || 'Acerca del Colegio'}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/90">
            {aboutModule?.subtitle ||
              school?.slogan ||
              'Conoce nuestra historia, horizonte institucional, valores y equipo directivo.'}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl space-y-8 px-6 py-12">
        <div data-tour="about-horizon" className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <Compass className="h-6 w-6" style={{ color: 'var(--brand-primary)' }} />
            <h2 className="mt-3 text-lg font-bold text-slate-900">Misión</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {String(
                cfg.mission ||
                  'Brindar una educación integral de alta calidad centrada en el desarrollo de competencias ciudadanas, científicas y humanas.',
              )}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <Award className="h-6 w-6" style={{ color: 'var(--brand-secondary)' }} />
            <h2 className="mt-3 text-lg font-bold text-slate-900">Visión</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {String(
                cfg.vision ||
                  'Consolidarnos como una institución referente por su innovación pedagógica, inclusión y excelencia en el desempeño académico.',
              )}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <ShieldCheck className="h-6 w-6" style={{ color: 'var(--brand-accent)' }} />
            <h2 className="mt-3 text-lg font-bold text-slate-900">Historia y Filosofía</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {String(
                cfg.history ||
                  'Comprometidos con la formación integral, la convivencia pacífica y la valoración justa por desempeño (5D).',
              )}
            </p>
          </div>
        </div>

        <div
          data-tour="about-leadership"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Users className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
            Equipo Directivo e Identificación Institucional
          </h2>
          <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Rectoría</p>
              <p className="mt-1 font-semibold text-slate-900">
                {school?.rectorName || 'Por configurar en administración'}
              </p>
              {school?.rectorEmail && (
                <p className="mt-0.5 text-xs text-slate-500">{school.rectorEmail}</p>
              )}
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Secretaría Académica</p>
              <p className="mt-1 font-semibold text-slate-900">
                {school?.secretaryName || 'Por configurar en administración'}
              </p>
              {school?.secretaryEmail && (
                <p className="mt-0.5 text-xs text-slate-500">{school.secretaryEmail}</p>
              )}
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Código DANE / NIT</p>
              <p className="mt-1 font-semibold text-slate-900">
                {school?.daneCode || 'No registrado'} {school?.nit ? `· ${school.nit}` : ''}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase text-slate-500">Resolución</p>
              <p className="mt-1 font-semibold text-slate-900">
                {school?.approvalResolution || 'Por configurar'}
              </p>
            </div>
          </div>
        </div>

        {campuses.length > 0 && (
          <div
            data-tour="about-campuses"
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <MapPin className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
              Nuestras Sedes Educativas ({campuses.length})
            </h2>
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
                        Sede Principal
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    {c.code}
                    {c.zoneType ? ` · Zona ${c.zoneType}` : ''}
                    {c.daneCampusCode ? ` · DANE ${c.daneCampusCode}` : ''}
                  </p>
                  <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                    {c.address && (
                      <p className="flex items-start gap-1.5">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span>
                          {c.address}
                          {c.cityName ? `, ${c.cityName}` : ''}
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
