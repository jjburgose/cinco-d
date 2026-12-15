'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  BookOpen,
  Building2,
  Calendar,
  FileText,
  GraduationCap,
  History,
  Home,
  LogIn,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Phone,
  Send,
  ShieldCheck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { HeroCarousel, type HeroCarouselConfig } from '@/components/landing/hero-carousel';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

const SECTION_NAV_MAP: Record<string, { href: string; label: string; icon: typeof Home }> = {
  ABOUT: { href: '#acerca', label: 'Acerca', icon: Building2 },
  NEWS_EVENTS: { href: '#noticias', label: 'Noticias', icon: Calendar },
  MEMORIES: { href: '#memorias', label: 'Memorias', icon: History },
  ACADEMIC_OFFER: { href: '#oferta', label: 'Oferta', icon: BookOpen },
  INSTITUTIONAL_DOCS: { href: '#documentos', label: 'Documentos', icon: FileText },
  ADMISSIONS_REGISTER: { href: '#admisiones', label: 'Admisiones', icon: UserPlus },
  CONTACT_PQRS: { href: '#contacto', label: 'Contacto', icon: MessageSquare },
};

export function PublicPortal() {
  const toast = useToast();
  const { bootstrap, isPlatformRoot, isLoading, error } = useBrand();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [memoryYearFilter, setMemoryYearFilter] = useState<string>('ALL');
  const [pqrsForm, setPqrsForm] = useState({
    pqrsType: 'CONTACT',
    senderName: '',
    senderEmail: '',
    senderPhone: '',
    subject: '',
    message: '',
  });
  const [pqrsErrors, setPqrsErrors] = useState<FieldErrors>({});
  const [submittingPqrs, setSubmittingPqrs] = useState(false);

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
                Aprovisiona colegios nuevos (`db_cincod_&#123;slug&#125;`), asigna presets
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
  const navItems = bootstrap.landingModules
    .filter((m) => m.moduleKey !== 'HERO' && SECTION_NAV_MAP[m.moduleKey])
    .map((m) => ({
      key: m.moduleKey,
      href: SECTION_NAV_MAP[m.moduleKey].href,
      label: SECTION_NAV_MAP[m.moduleKey].label,
      icon: SECTION_NAV_MAP[m.moduleKey].icon,
    }));
  const memoryYears = Array.from(new Set(bootstrap.memories.map((m) => String(m.year))));
  const filteredMemories =
    memoryYearFilter === 'ALL'
      ? bootstrap.memories
      : bootstrap.memories.filter((m) => String(m.year) === memoryYearFilter);

  async function handlePqrsSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (pqrsForm.senderName.trim().length < 2) errs.senderName = 'Ingresa tu nombre completo.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pqrsForm.senderEmail.trim())) {
      errs.senderEmail = 'Ingresa un correo electrónico válido.';
    }
    if (pqrsForm.subject.trim().length < 4) errs.subject = 'El asunto debe tener al menos 4 caracteres.';
    if (pqrsForm.message.trim().length < 10) errs.message = 'Describe tu solicitud con al menos 10 caracteres.';

    if (Object.keys(errs).length > 0) {
      setPqrsErrors(errs);
      toast.warning('Revisa los campos marcados', 'Corrige los errores del formulario PQRS.');
      return;
    }

    setPqrsErrors({});
    setSubmittingPqrs(true);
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
      setPqrsErrors(extractFieldErrors(err));
      toast.error('Error al radicar PQRS', err instanceof Error ? err.message : '');
    } finally {
      setSubmittingPqrs(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header White-Label con Menú Superior Dinámico */}
      <header
        className="sticky top-0 z-30 border-b border-white/10 shadow-sm"
        style={{
          backgroundColor: 'var(--brand-header-bg)',
          color: 'var(--brand-header-text)',
        }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <a href="#inicio" className="flex shrink-0 items-center gap-3">
            {school?.logoUrl ? (
              <img
                src={school.logoUrl}
                alt={school.officialName}
                className="h-10 w-10 rounded-lg bg-white object-contain p-1"
              />
            ) : (
              <div
                className="flex h-10 w-10 items-center justify-center rounded-lg font-bold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                5D
              </div>
            )}
            <div>
              <p className="text-sm font-bold leading-tight sm:text-base">
                {school?.officialName ?? bootstrap.tenant.name}
              </p>
              {school?.slogan && <p className="hidden text-xs opacity-80 sm:block">{school.slogan}</p>}
            </div>
          </a>

          {/* Menú de navegación superior (desktop) */}
          <nav aria-label="Menú principal" className="hidden items-center gap-1 lg:flex">
            <a
              href="#inicio"
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition hover:bg-white/15"
            >
              <Home className="h-3.5 w-3.5" />
              Inicio
            </a>
            {navItems.map((item) => {
              const NavIcon = item.icon;
              return (
                <a
                  key={item.key}
                  href={item.href}
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition hover:bg-white/15"
                >
                  <NavIcon className="h-3.5 w-3.5" />
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {allowRegister && (
              <Link
                href="/registro"
                className="hidden items-center gap-1.5 rounded-lg border border-white/30 px-3 py-1.5 text-xs font-medium transition hover:bg-white/10 sm:inline-flex"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Registro
              </Link>
            )}
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 sm:text-sm"
              style={{ backgroundColor: 'var(--brand-accent)' }}
            >
              <LogIn className="h-4 w-4" />
              Iniciar sesión
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Abrir menú"
              className="rounded-lg border border-white/25 p-2 lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Menú desplegable móvil */}
        {mobileMenuOpen && (
          <nav className="border-t border-white/10 px-6 py-3 lg:hidden">
            <div className="flex flex-col gap-1">
              <a
                href="#inicio"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
              >
                Inicio
              </a>
              {navItems.map((item) => (
                <a
                  key={item.key}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
                >
                  {item.label}
                </a>
              ))}
              {allowRegister && (
                <Link
                  href="/registro"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
                >
                  Registro en línea
                </Link>
              )}
            </div>
          </nav>
        )}
      </header>

      {/* Secciones Modulares ordenadas dinámicamente según web_landing_modulos */}
      <main>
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

          if (section.moduleKey === 'ABOUT') {
            return (
              <section key={section.id} id="acerca" className="mx-auto max-w-6xl px-6 py-16">
                <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                  {section.title}
                </h2>
                {section.subtitle && <p className="mt-1 text-slate-600">{section.subtitle}</p>}
                <div className="mt-6 grid gap-6 md:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h3 className="font-semibold text-slate-900">Misión</h3>
                    <p className="mt-2 text-sm text-slate-600">
                      {String(
                        cfg.mission ||
                          'Brindar una educación integral de alta calidad centrada en el desarrollo de competencias y valores ciudadanos.',
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h3 className="font-semibold text-slate-900">Visión</h3>
                    <p className="mt-2 text-sm text-slate-600">
                      {String(
                        cfg.vision ||
                          'Consolidarnos como una institución referente en innovación pedagógica y desempeño académico superior.',
                      )}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h3 className="font-semibold text-slate-900">Horizonte y Dirección</h3>
                    <p className="mt-2 text-sm text-slate-600">
                      {String(
                        cfg.history ||
                          'Comprometidos con la inclusión, el respeto y la transparencia institucional.',
                      )}
                    </p>
                    {(school?.rectorName || school?.daneCode) && (
                      <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
                        {school?.rectorName && <p>Rectoría: {school.rectorName}</p>}
                        {school?.daneCode && <p>Código DANE: {school.daneCode}</p>}
                        {school?.approvalResolution && <p>Resolución: {school.approvalResolution}</p>}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          }

          if (section.moduleKey === 'NEWS_EVENTS') {
            return (
              <section key={section.id} id="noticias" className="bg-white py-16">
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

          if (section.moduleKey === 'MEMORIES') {
            return (
              <section key={section.id} id="memorias" className="mx-auto max-w-6xl px-6 py-16">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <History className="h-5 w-5" style={{ color: 'var(--brand-accent)' }} />
                    <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                      {section.title}
                    </h2>
                  </div>
                  {memoryYears.length > 0 && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setMemoryYearFilter('ALL')}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          memoryYearFilter === 'ALL'
                            ? 'bg-slate-900 text-white'
                            : 'bg-white text-slate-700 border border-slate-200'
                        }`}
                      >
                        Todos
                      </button>
                      {memoryYears.map((yr) => (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setMemoryYearFilter(yr)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            memoryYearFilter === yr
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-700 border border-slate-200'
                          }`}
                        >
                          {yr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {filteredMemories.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">
                    Archivo histórico listo para registrar promociones, actos cívicos, culturales y deportivos.
                  </p>
                ) : (
                  <div className="mt-6 grid gap-5 md:grid-cols-3">
                    {filteredMemories.map((mem) => (
                      <div key={mem.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                          <span>{mem.category}</span>
                          <span>{mem.year}</span>
                        </div>
                        <h3 className="mt-2 font-bold text-slate-900">{mem.title}</h3>
                        {mem.promotionLabel && (
                          <p className="text-xs font-medium text-blue-700">{mem.promotionLabel}</p>
                        )}
                        {mem.description && (
                          <p className="mt-2 text-sm text-slate-600">{mem.description}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          }

          if (section.moduleKey === 'ACADEMIC_OFFER') {
            return (
              <section key={section.id} id="oferta" className="bg-white py-16">
                <div className="mx-auto max-w-6xl px-6">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-5 w-5" style={{ color: 'var(--brand-primary)' }} />
                    <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                      {section.title}
                    </h2>
                  </div>
                  <p className="mt-2 text-sm text-slate-600">
                    {String(
                      cfg.description ||
                        'Niveles educativos desde Preescolar, Básica Primaria, Secundaria, Media Académica/Técnica y programas flexibles según la configuración institucional.',
                    )}
                  </p>
                </div>
              </section>
            );
          }

          if (section.moduleKey === 'INSTITUTIONAL_DOCS') {
            return (
              <section key={section.id} id="documentos" className="mx-auto max-w-6xl px-6 py-16">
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
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-400"
                      >
                        <div>
                          <p className="text-xs font-semibold uppercase text-slate-500">{doc.category}</p>
                          <p className="font-semibold text-slate-900">{doc.title}</p>
                        </div>
                        <span
                          className="rounded-lg px-3 py-1 text-xs font-semibold text-white"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          Descargar
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            );
          }

          if (section.moduleKey === 'ADMISSIONS_REGISTER') {
            return (
              <section key={section.id} id="admisiones" className="bg-slate-900 py-14 text-white">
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
                      className="rounded-lg px-5 py-3 text-sm font-semibold text-white"
                      style={{ backgroundColor: 'var(--brand-accent)' }}
                    >
                      Ir al formulario de registro
                    </Link>
                  )}
                </div>
              </section>
            );
          }

          if (section.moduleKey === 'CONTACT_PQRS') {
            return (
              <section key={section.id} id="contacto" className="bg-white py-16">
                <div className="mx-auto grid max-w-6xl gap-10 px-6 md:grid-cols-2">
                  <div>
                    <h2 className="text-2xl font-bold" style={{ color: 'var(--brand-primary)' }}>
                      {section.title}
                    </h2>
                    <p className="mt-2 text-sm text-slate-600">
                      Comunícate con nuestra institución o radica una petición, queja, reclamo o sugerencia (PQRS).
                    </p>
                    <div className="mt-6 space-y-3 text-sm text-slate-700">
                      {school?.address && (
                        <p className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 text-slate-400" />
                          {school.address} {school.cityName ? `· ${school.cityName}` : ''}
                        </p>
                      )}
                      {school?.phone && (
                        <p className="flex items-center gap-2">
                          <Phone className="h-4 w-4 text-slate-400" />
                          {school.phone}
                        </p>
                      )}
                      {school?.publicEmail && (
                        <p className="flex items-center gap-2">
                          <Mail className="h-4 w-4 text-slate-400" />
                          {school.publicEmail}
                        </p>
                      )}
                    </div>
                  </div>

                  <form
                    noValidate
                    onSubmit={handlePqrsSubmit}
                    className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6"
                  >
                    <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                      <MessageSquare className="h-4 w-4 text-blue-700" />
                      Buzón de Contacto y PQRS
                    </h3>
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
                      <FormField label="Nombre completo" required icon={User} error={pqrsErrors.senderName}>
                        <input
                          value={pqrsForm.senderName}
                          onChange={(e) => {
                            setPqrsForm({ ...pqrsForm, senderName: e.target.value });
                            setPqrsErrors((p) => ({ ...p, senderName: '' }));
                          }}
                          className={fieldInputClass(Boolean(pqrsErrors.senderName))}
                        />
                      </FormField>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField label="Correo electrónico" required icon={Mail} error={pqrsErrors.senderEmail}>
                        <input
                          type="email"
                          value={pqrsForm.senderEmail}
                          onChange={(e) => {
                            setPqrsForm({ ...pqrsForm, senderEmail: e.target.value });
                            setPqrsErrors((p) => ({ ...p, senderEmail: '' }));
                          }}
                          className={fieldInputClass(Boolean(pqrsErrors.senderEmail))}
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
                    <FormField label="Asunto" required error={pqrsErrors.subject}>
                      <input
                        value={pqrsForm.subject}
                        onChange={(e) => {
                          setPqrsForm({ ...pqrsForm, subject: e.target.value });
                          setPqrsErrors((p) => ({ ...p, subject: '' }));
                        }}
                        className={fieldInputClass(Boolean(pqrsErrors.subject))}
                      />
                    </FormField>
                    <FormField label="Mensaje o solicitud" required error={pqrsErrors.message}>
                      <textarea
                        rows={3}
                        value={pqrsForm.message}
                        onChange={(e) => {
                          setPqrsForm({ ...pqrsForm, message: e.target.value });
                          setPqrsErrors((p) => ({ ...p, message: '' }));
                        }}
                        className={fieldInputClass(Boolean(pqrsErrors.message))}
                      />
                    </FormField>
                    <button
                      disabled={submittingPqrs}
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Send className="h-4 w-4" />
                      {submittingPqrs ? 'Radicando...' : 'Radicar PQRS'}
                    </button>
                  </form>
                </div>
              </section>
            );
          }

          return null;
        })}
      </main>

      <footer className="border-t border-slate-200 bg-slate-100 py-6 text-center text-xs text-slate-500">
        {school?.officialName ?? bootstrap.tenant.name} · Impulsado por CINCO D (5D)
      </footer>
    </div>
  );
}
