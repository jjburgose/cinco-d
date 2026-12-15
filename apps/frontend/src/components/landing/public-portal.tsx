'use client';

import Link from 'next/link';
import {
  BookOpen,
  Building2,
  Calendar,
  Download,
  FileText,
  GraduationCap,
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { HeroCarousel, type HeroCarouselConfig } from '@/components/landing/hero-carousel';
import { PublicShell } from '@/components/landing/public-shell';

export function PublicPortal() {
  const { bootstrap, isPlatformRoot, isLoading, error } = useBrand();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  if (isPlatformRoot) {
    return (
      <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-white">
        <div className="mx-auto flex max-w-5xl flex-col px-6 py-20">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-blue-400/30 bg-blue-500/10 px-4 py-1.5 text-xs font-semibold tracking-wide text-blue-200">
            <ShieldCheck className="h-4 w-4" />
            PLATAFORMA SAAS MULTI-TENANT · CINCO D (5D)
          </div>
          <h1 className="mt-6 text-4xl font-bold tracking-tight sm:text-5xl">
            Excelencia Académica y Gestión Escolar con BDs Aisladas por Colegio
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-slate-300">
            El <strong>5</strong> representa la excelencia académica y la <strong>D</strong> la
            valoración por <strong>Desempeño</strong> (Superior, Alto, Básico, Bajo) totalmente
            parametrizable por institución.
          </p>

          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
              <Building2 className="h-8 w-8 text-blue-400" />
              <h2 className="mt-4 text-xl font-semibold">Consola SuperAdmin SaaS</h2>
              <p className="mt-2 text-sm text-slate-300">
                Aprovisiona colegios nuevos (<code>db_cincod_&#123;slug&#125;</code>), asigna presets
                normativos, controla suscripciones y gestiona el catálogo global.
              </p>
              <Link
                href="/superadmin-login"
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500"
              >
                <ShieldCheck className="h-4 w-4" />
                Ingresar como SuperAdmin
              </Link>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
              <GraduationCap className="h-8 w-8 text-emerald-400" />
              <h2 className="mt-4 text-xl font-semibold">Portal Colegio Demo (5D)</h2>
              <p className="mt-2 text-sm text-slate-300">
                Explora el portal White-Label modular, el inicio de sesión dual (contraseña / OTP) y
                el panel del Administrador del Colegio.
              </p>
              <a
                href="http://demo.localhost:3100/"
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
              >
                <LogIn className="h-4 w-4" />
                Abrir demo.localhost:3100
              </a>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (error || !bootstrap) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div className="max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-bold text-slate-900">Institución no disponible</h1>
          <p className="mt-2 text-sm text-slate-600">{error ?? 'No se pudo resolver este colegio.'}</p>
        </div>
      </main>
    );
  }

  const school = bootstrap.schoolConfig;
  const allowRegister = Boolean(bootstrap.accessConfig?.allowPublicRegistration);

  // Nota: ABOUT (/acerca), MEMORIES (/memorias) y CONTACT_PQRS (/contacto) son páginas independientes enlazadas desde el menú superior y el pie de página.
  return (
    <PublicShell>
      {bootstrap.landingModules.map((section) => {
        const cfg = section.configJson ?? {};

        if (section.moduleKey === 'HERO') {
          return (
            <HeroCarousel
              key={section.id}
              sectionTitle={section.title}
              sectionSubtitle={section.subtitle}
              schoolName={school?.officialName ?? bootstrap.tenant.name}
              schoolSlogan={school?.slogan}
              tenantSlug={bootstrap.tenant.slug}
              allowRegister={allowRegister}
              config={cfg as HeroCarouselConfig}
            />
          );
        }

        if (section.moduleKey === 'NEWS_EVENTS') {
          return (
            <section key={section.id} id="noticias" className="scroll-mt-16 bg-white py-14">
              <div className="mx-auto max-w-6xl px-6">
                <div className="flex items-center gap-2">
                  <Calendar className="h-5 w-5" style={{ color: 'var(--brand-secondary)' }} />
                  <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                    {section.title}
                  </h2>
                </div>
                {bootstrap.recentPosts.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">
                    Aún no hay noticias o eventos publicados. El administrador puede crearlos desde el panel.
                  </p>
                ) : (
                  <div className="mt-6 grid gap-6 md:grid-cols-3">
                    {bootstrap.recentPosts.map((post) => (
                      <article
                        key={post.id}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-5 shadow-sm"
                      >
                        <span
                          className="inline-block rounded px-2 py-0.5 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--brand-secondary)' }}
                        >
                          {post.postType}
                        </span>
                        <h3 className="mt-3 font-bold text-slate-900">{post.title}</h3>
                        <p className="mt-2 text-sm text-slate-600">
                          {post.summary || post.bodyHtml.replace(/<[^>]+>/g, '').slice(0, 140)}
                        </p>
                        {post.eventLocation && (
                          <p className="mt-3 text-xs font-medium text-slate-500">
                            Lugar: {post.eventLocation}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>
          );
        }

        if (section.moduleKey === 'ACADEMIC_OFFER') {
          return (
            <section key={section.id} id="oferta" className="scroll-mt-16 mx-auto max-w-6xl px-6 py-14">
              <div className="flex items-center gap-2">
                <BookOpen className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
                <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                  {section.title}
                </h2>
              </div>
              <p className="mt-2 max-w-3xl text-sm text-slate-600">
                {String(
                  cfg.description ||
                    'Niveles educativos desde Preescolar, Básica Primaria, Secundaria, Media Académica/Técnica y programas flexibles según la configuración institucional.',
                )}
              </p>
            </section>
          );
        }

        if (section.moduleKey === 'INSTITUTIONAL_DOCS') {
          return (
            <section key={section.id} id="documentos" className="scroll-mt-16 bg-white py-14">
              <div className="mx-auto max-w-6xl px-6">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5" style={{ color: 'var(--brand-secondary)' }} />
                  <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                    {section.title}
                  </h2>
                </div>
                {bootstrap.documents.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    PEI, Manual de Convivencia y SIEE (Decreto 1290) aparecerán aquí al ser publicados por administración.
                  </p>
                ) : (
                  <div className="mt-6 grid gap-4 md:grid-cols-2">
                    {bootstrap.documents.map((doc) => (
                      <a
                        key={doc.id}
                        href={doc.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4 transition hover:border-blue-400"
                      >
                        <div>
                          <p className="text-xs font-semibold uppercase text-slate-500">{doc.category}</p>
                          <p className="font-semibold text-slate-900">{doc.title}</p>
                        </div>
                        <span
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Descargar
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </section>
          );
        }

        if (section.moduleKey === 'ADMISSIONS_REGISTER') {
          return (
            <section key={section.id} id="admisiones" className="scroll-mt-16 bg-slate-900 py-12 text-white">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-6">
                <div>
                  <h2 className="text-2xl font-bold">{section.title}</h2>
                  <p className="mt-2 max-w-xl text-sm text-slate-300">
                    {section.subtitle ||
                      (allowRegister
                        ? 'El proceso de registro en línea está habilitado para nuevos aspirantes y familias.'
                        : 'Actualmente el acceso se realiza por asignación institucional de secretaría.')}
                  </p>
                </div>
                {allowRegister && (
                  <Link
                    href="/registro"
                    className="inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold text-white"
                    style={{ backgroundColor: 'var(--brand-accent)' }}
                  >
                    <UserPlus className="h-4 w-4" />
                    Ir al formulario de registro
                  </Link>
                )}
              </div>
            </section>
          );
        }

        return null;
      })}
    </PublicShell>
  );
}
