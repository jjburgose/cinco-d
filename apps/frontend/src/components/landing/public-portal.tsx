'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { HelpTourButton } from '@/components/help-tour';
import {
  PLATFORM_ROOT_TOUR,
  PUBLIC_HOME_TOUR,
} from '@/components/help-tour/tours/public-tours';
import { HeroCarousel, type HeroCarouselConfig } from '@/components/landing/hero-carousel';
import { PublicShell } from '@/components/landing/public-shell';
import { PublicEnrollmentLookupCard } from '@/components/public/public-enrollment-lookup-card';
import { PublicPagination } from '@/components/ui/public-pagination';
import { apiFetch } from '@/lib/api';
import { buildTenantPortalUrl } from '@/lib/tenant-url';

interface PaginatedPost {
  id: string;
  postType: string;
  slug: string;
  title: string;
  summary?: string | null;
  bodyHtml: string;
  eventLocation?: string | null;
  publishedAt?: string | null;
}

interface PaginatedPostsResponse {
  items: PaginatedPost[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function PublicPortal() {
  const { bootstrap, isPlatformRoot, isLoading, error } = useBrand();
  const [newsPage, setNewsPage] = useState(1);
  const [postsState, setPostsState] = useState<PaginatedPostsResponse | null>(null);
  const [selectedReqLevel, setSelectedReqLevel] = useState('');

  const newsSection = bootstrap?.landingModules.find((m) => m.moduleKey === 'NEWS_EVENTS');
  const newsPageSize = Math.max(
    1,
    Math.min(50, Number((newsSection?.configJson as { pageSize?: number } | undefined)?.pageSize) || 6),
  );

  useEffect(() => {
    if (!bootstrap || !newsSection) return;
    let active = true;
    apiFetch<PaginatedPostsResponse>(
      `/api/public/posts?page=${newsPage}&limit=${newsPageSize}`,
    )
      .then((res) => {
        if (active) setPostsState(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bootstrap, newsSection, newsPage, newsPageSize]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  if (isPlatformRoot) {
    return (
      <main className="relative min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-white">
        <div className="fixed right-4 top-4 z-20 sm:right-6 sm:top-6">
          <HelpTourButton
            variant="floating-auth"
            authOnDarkBackdrop
            config={{
              scopeKey: 'platform:root',
              primaryTour: PLATFORM_ROOT_TOUR,
              theme: 'dark',
            }}
          />
        </div>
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
            <div
              data-tour="root-superadmin-card"
              className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur"
            >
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

            <div
              data-tour="root-portals-card"
              className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur"
            >
              <GraduationCap className="h-8 w-8 text-emerald-400" />
              <h2 className="mt-4 text-xl font-semibold">Portales Institucionales (5D)</h2>
              <p className="mt-2 text-sm text-slate-300">
                Cada colegio accede desde su propio subdominio con portal White-Label modular,
                inicio de sesión dual (contraseña / OTP) y base de datos aislada.
              </p>
              {typeof window !== 'undefined' &&
              (window.location.hostname === 'localhost' ||
                window.location.hostname.endsWith('.localhost')) ? (
                <a
                  href={buildTenantPortalUrl('demo').href}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
                >
                  <LogIn className="h-4 w-4" />
                  Abrir {buildTenantPortalUrl('demo').label}
                </a>
              ) : (
                <Link
                  href="/superadmin-login"
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500"
                >
                  <LogIn className="h-4 w-4" />
                  Gestionar Colegios Activos
                </Link>
              )}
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
  const visiblePosts = postsState ? postsState.items : bootstrap.recentPosts.slice(0, newsPageSize);
  const totalPosts = postsState ? postsState.total : bootstrap.recentPosts.length;
  const totalNewsPages = postsState
    ? postsState.totalPages
    : Math.max(1, Math.ceil(totalPosts / newsPageSize));

  const requirementGroups = bootstrap.enrollmentRequirements ?? [];
  const activeReqGroup =
    requirementGroups.find((g) => g.educationLevel === selectedReqLevel) ??
    requirementGroups[0] ??
    null;

  const hasHeroModule = bootstrap.landingModules.some((m) => m.moduleKey === 'HERO');
  const hasAdmissionsModule = bootstrap.landingModules.some(
    (m) => m.moduleKey === 'ADMISSIONS_REGISTER',
  );
  const hasAcademicOfferModule = bootstrap.landingModules.some(
    (m) => m.moduleKey === 'ACADEMIC_OFFER',
  );

  const enrollmentLookupSection = bootstrap.publicEnrollmentLookupEnabled ? (
    <section
      key="public-enrollment-lookup-section"
      id="consulta-matricula"
      className="scroll-mt-28 border-b border-slate-200 bg-slate-50 py-10"
    >
      <div className="mx-auto max-w-6xl px-6">
        <PublicEnrollmentLookupCard activeYears={bootstrap.publicEnrollmentLookupYears ?? []} />
      </div>
    </section>
  ) : null;

  const requirementsSection =
    requirementGroups.length > 0 && activeReqGroup ? (
      <section
        key="enrollment-requirements-section"
        id="requisitos-matricula"
        className="scroll-mt-28 border-y border-slate-200 bg-slate-50 py-14"
      >
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <ClipboardCheck
                  className="h-5 w-5"
                  style={{ color: 'var(--brand-secondary)' }}
                />
                <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                  Requisitos de Matrícula
                </h2>
              </div>
              <p className="mt-2 max-w-3xl text-sm text-slate-600">
                Consulta los documentos y requisitos vigentes para formalizar la matrícula según el
                nivel educativo o condición del estudiante.
              </p>
            </div>
            {allowRegister && (
              <Link
                href="/inscripciones"
                className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <UserPlus className="h-4 w-4" />
                Iniciar inscripción en línea
              </Link>
            )}
          </div>

          {/* Selector de nivel / categoría */}
          <div className="mt-6 flex flex-wrap gap-2">
            {requirementGroups.map((group) => {
              const isSelected = group.educationLevel === activeReqGroup.educationLevel;
              return (
                <button
                  key={group.educationLevel}
                  type="button"
                  onClick={() => setSelectedReqLevel(group.educationLevel)}
                  className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                    isSelected
                      ? 'border-transparent text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                  }`}
                  style={isSelected ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                >
                  <span>{group.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {group.items.length}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Listado de requisitos del nivel seleccionado */}
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">{activeReqGroup.label}</h3>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                {activeReqGroup.items.length} requisito(s)
              </span>
            </div>

            <ul className="grid gap-3 sm:grid-cols-2">
              {activeReqGroup.items.map((item, idx) => (
                <li
                  key={item.id}
                  className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 text-sm text-slate-800"
                >
                  <span
                    className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--brand-secondary)' }}
                  >
                    {idx + 1}
                  </span>
                  <div className="flex flex-1 items-start justify-between gap-2">
                    <span className="leading-relaxed">{item.description}</span>
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 opacity-75"
                      style={{ color: 'var(--brand-secondary)' }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    ) : null;

  return (
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap.tenant.slug}`,
        primaryTour: PUBLIC_HOME_TOUR,
        theme: 'brand',
      }}
    >
      {!hasHeroModule && enrollmentLookupSection}
      {bootstrap.landingModules.map((section) => {
        const cfg = section.configJson ?? {};

        if (section.moduleKey === 'HERO') {
          return (
            <div key={section.id} data-tour="public-hero">
              <HeroCarousel
                sectionTitle={section.title}
                sectionSubtitle={section.subtitle}
                schoolName={school?.officialName ?? bootstrap.tenant.name}
                schoolSlogan={school?.slogan}
                tenantSlug={bootstrap.tenant.slug}
                allowRegister={allowRegister}
                config={cfg as HeroCarouselConfig}
              />
              {enrollmentLookupSection}
            </div>
          );
        }

        if (section.moduleKey === 'NEWS_EVENTS') {
          return (
            <section key={section.id} id="noticias" className="scroll-mt-28 bg-white py-14">
              <div className="mx-auto max-w-6xl px-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-5 w-5" style={{ color: 'var(--brand-secondary)' }} />
                    <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                      {section.title}
                    </h2>
                  </div>
                  {totalPosts > 0 && (
                    <span className="text-xs font-medium text-slate-500">
                      {totalPosts} publicación(es) · {newsPageSize} por página
                    </span>
                  )}
                </div>

                {visiblePosts.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">
                    Aún no hay noticias o eventos publicados. El administrador puede crearlos desde el panel.
                  </p>
                ) : (
                  <>
                    <div className="mt-6 grid gap-6 md:grid-cols-3">
                      {visiblePosts.map((post) => (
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

                    <PublicPagination
                      page={newsPage}
                      totalPages={totalNewsPages}
                      totalItems={totalPosts}
                      pageSize={newsPageSize}
                      onPageChange={setNewsPage}
                    />
                  </>
                )}
              </div>
            </section>
          );
        }

        if (section.moduleKey === 'ACADEMIC_OFFER') {
          return (
            <div key={section.id}>
              <section id="oferta" className="scroll-mt-28 mx-auto max-w-6xl px-6 py-14">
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
              {!hasAdmissionsModule && requirementsSection}
            </div>
          );
        }

        if (section.moduleKey === 'ADMISSIONS_REGISTER') {
          const admCfg = bootstrap.admissionsConfig;
          const isAdmOpen = !admCfg || admCfg.isOpen;
          const fmtDate = (iso: string | null | undefined) => {
            if (!iso) return null;
            const d = new Date(iso);
            return Number.isNaN(d.getTime())
              ? null
              : d.toLocaleDateString('es-CO', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                });
          };
          const openStr = fmtDate(admCfg?.opensAt);
          const closeStr = fmtDate(admCfg?.closesAt);

          return (
            <div key={section.id}>
              {requirementsSection}
              <section id="admisiones" className="scroll-mt-28 bg-slate-900 py-12 text-white">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-6">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-2xl font-bold">
                        {admCfg?.welcomeTitle || section.title}
                      </h2>
                      {allowRegister && admCfg && (
                        <span
                          className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                            admCfg.windowStatus === 'OPEN'
                              ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40'
                              : admCfg.windowStatus === 'NOT_OPEN_YET'
                                ? 'bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/40'
                                : 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40'
                          }`}
                        >
                          {admCfg.windowStatus === 'OPEN'
                            ? closeStr
                              ? `Abiertas hasta ${closeStr}`
                              : 'Inscripciones abiertas'
                            : admCfg.windowStatus === 'NOT_OPEN_YET'
                              ? openStr
                                ? `Apertura: ${openStr}`
                                : 'Próxima apertura'
                              : 'Inscripciones cerradas'}
                        </span>
                      )}
                    </div>
                    <p className="max-w-xl text-sm text-slate-300">
                      {!isAdmOpen && admCfg?.closedMessage
                        ? admCfg.closedMessage
                        : admCfg?.welcomeMessage ||
                          section.subtitle ||
                          (allowRegister
                            ? 'El proceso de inscripciones y registro en línea está habilitado para nuevos aspirantes y familias.'
                            : 'Actualmente el acceso se realiza por asignación institucional de secretaría.')}
                    </p>
                  </div>
                  {allowRegister && isAdmOpen && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Link
                        href="/inscripciones"
                        className="inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
                        style={{ backgroundColor: 'var(--brand-accent)' }}
                      >
                        <ClipboardCheck className="h-4 w-4" />
                        Iniciar inscripción en línea
                      </Link>
                      <Link
                        href="/registro"
                        className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-4 py-3 text-sm font-medium text-white transition hover:bg-white/20"
                      >
                        <UserPlus className="h-4 w-4" />
                        Registro público
                      </Link>
                    </div>
                  )}
                </div>
              </section>
            </div>
          );
        }

        return null;
      })}
      {!hasAdmissionsModule && !hasAcademicOfferModule && requirementsSection}
    </PublicShell>
  );
}
