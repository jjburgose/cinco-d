'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  Building2,
  Calendar,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  History,
  Home,
  Link2,
  LogIn,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Phone,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { useBrand, type PublicBootstrapData } from '@/components/branding/brand-provider';
import { HelpTourButton, type HelpTourMenuConfig } from '@/components/help-tour';

export interface FooterLinkItem {
  label: string;
  href: string;
}

export interface FooterConfigData {
  contactTitle?: string;
  linksTitle?: string;
  quickLinks?: FooterLinkItem[];
  scheduleTitle?: string;
  scheduleLines?: string[];
  facebookUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  whatsappNumber?: string;
  legalNote?: string;
}

const DEFAULT_FOOTER_LINKS: FooterLinkItem[] = [
  { label: 'Acerca del Colegio', href: '/acerca' },
  { label: 'Memorias Institucionales', href: '/memorias' },
  { label: 'Documentos y Transparencia', href: '/documentos' },
  { label: 'Verificar Documento QR', href: '/verificar' },
  { label: 'Contacto y PQRS', href: '/contacto' },
  { label: 'Iniciar Sesión 5D', href: '/login' },
];

const DEFAULT_SCHEDULE_LINES = [
  'Lunes a Viernes: 7:00 a.m. – 3:00 p.m.',
  'Atención Secretaría: 8:00 a.m. – 12:30 p.m.',
  'Atención a Familias: con cita previa o buzón PQRS.',
];

const SECTION_NAV_MAP: Record<
  string,
  { href: string; label: string; icon: typeof Home; order: number }
> = {
  ENROLLMENT_LOOKUP: {
    href: '/#consulta-matricula',
    label: 'Consulta Matrícula',
    icon: Search,
    order: 0.5,
  },
  NEWS_EVENTS: { href: '/#noticias', label: 'Noticias', icon: Calendar, order: 1 },
  ACADEMIC_OFFER: { href: '/#oferta', label: 'Oferta', icon: BookOpen, order: 2 },
  ENROLLMENT_REQUIREMENTS: {
    href: '/#requisitos-matricula',
    label: 'Requisitos',
    icon: ClipboardCheck,
    order: 3,
  },
  ADMISSIONS_REGISTER: { href: '/#admisiones', label: 'Inscripciones', icon: UserPlus, order: 4 },
  INSTITUTIONAL_DOCS: { href: '/documentos', label: 'Documentos', icon: FileText, order: 5 },
  MEMORIES: { href: '/memorias', label: 'Memorias', icon: History, order: 6 },
  CONTACT_PQRS: { href: '/contacto', label: 'Contacto y PQRS', icon: MessageSquare, order: 7 },
  ABOUT: { href: '/acerca', label: 'Acerca de', icon: Building2, order: 8 },
};

export function extractFooterConfig(
  school: PublicBootstrapData['schoolConfig'],
): Required<FooterConfigData> {
  const raw = (school?.socialLinksJson ?? {}) as Partial<FooterConfigData>;
  return {
    contactTitle: raw.contactTitle?.trim() || 'Dirección y Contacto',
    linksTitle: raw.linksTitle?.trim() || 'Enlaces de Interés',
    quickLinks:
      Array.isArray(raw.quickLinks) && raw.quickLinks.length > 0
        ? raw.quickLinks
        : DEFAULT_FOOTER_LINKS,
    scheduleTitle: raw.scheduleTitle?.trim() || 'Horarios y Atención',
    scheduleLines:
      Array.isArray(raw.scheduleLines) && raw.scheduleLines.length > 0
        ? raw.scheduleLines
        : DEFAULT_SCHEDULE_LINES,
    facebookUrl: raw.facebookUrl?.trim() || '',
    instagramUrl: raw.instagramUrl?.trim() || '',
    youtubeUrl: raw.youtubeUrl?.trim() || '',
    whatsappNumber: raw.whatsappNumber?.trim() || '',
    legalNote:
      raw.legalNote?.trim() ||
      'Tratamiento de datos personales conforme a la Ley 1581 de 2012 (Habeas Data).',
  };
}

export function PublicShell({
  children,
  helpTour,
}: {
  children: ReactNode;
  helpTour?: HelpTourMenuConfig;
}) {
  const pathname = usePathname();
  const { bootstrap } = useBrand();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!bootstrap) {
    return <>{children}</>;
  }

  const school = bootstrap.schoolConfig;
  const mainCampus = bootstrap.mainCampus ?? bootstrap.campuses?.[0] ?? null;
  const campusCount = bootstrap.campuses?.length ?? 0;
  const allowRegister = Boolean(bootstrap.accessConfig?.allowPublicRegistration);
  const footer = extractFooterConfig(school);

  const hasPublicRequirements = (bootstrap.enrollmentRequirements?.length ?? 0) > 0;
  const hasPublicEnrollmentLookup = Boolean(bootstrap.publicEnrollmentLookupEnabled);
  const navItems = [
    ...bootstrap.landingModules
      .filter((m) => m.moduleKey !== 'HERO' && SECTION_NAV_MAP[m.moduleKey])
      .map((m) => ({
        key: m.moduleKey,
        ...SECTION_NAV_MAP[m.moduleKey],
      })),
    ...(hasPublicEnrollmentLookup
      ? [{ key: 'ENROLLMENT_LOOKUP', ...SECTION_NAV_MAP.ENROLLMENT_LOOKUP }]
      : []),
    ...(hasPublicRequirements
      ? [{ key: 'ENROLLMENT_REQUIREMENTS', ...SECTION_NAV_MAP.ENROLLMENT_REQUIREMENTS }]
      : []),
  ].sort((a, b) => a.order - b.order);

  const hasSocials = Boolean(
    footer.facebookUrl || footer.instagramUrl || footer.youtubeUrl || footer.whatsappNumber,
  );

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Menú Superior White-Label en 2 franjas: Identidad/Acceso + Navegación */}
      <header
        className="sticky top-0 z-30 border-b border-white/10 shadow-sm"
        style={{
          backgroundColor: 'var(--brand-header-bg)',
          color: 'var(--brand-header-text)',
        }}
      >
        {/* Franja 1: Logo, nombre institucional y botones de acceso */}
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
          <Link href="/" data-tour="public-brand" className="flex min-w-0 items-center gap-3">
            {school?.logoUrl ? (
              <img
                src={school.logoUrl}
                alt={school.officialName}
                className="h-11 w-11 shrink-0 rounded-lg bg-white object-contain p-1"
              />
            ) : (
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg font-bold text-white"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                5D
              </div>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight sm:text-base lg:text-lg">
                {school?.officialName ?? bootstrap.tenant.name}
              </p>
              {school?.slogan && (
                <p className="hidden truncate text-xs opacity-80 sm:block">{school.slogan}</p>
              )}
            </div>
          </Link>

          <div className="flex shrink-0 items-center gap-2" data-tour="public-auth-actions">
            {helpTour && <HelpTourButton config={helpTour} variant="public-header" />}
            {allowRegister &&
              (bootstrap.admissionsEnabled ? (
                <Link
                  href="/inscripciones"
                  className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg bg-white/15 px-3.5 py-2 text-xs font-semibold transition hover:bg-white/25 sm:inline-flex"
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  Inscripciones
                </Link>
              ) : (
                <Link
                  href="/registro"
                  className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/30 px-3.5 py-2 text-xs font-medium transition hover:bg-white/10 sm:inline-flex"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Registro
                </Link>
              ))}
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 sm:text-sm"
              style={{ backgroundColor: 'var(--brand-accent)' }}
            >
              <LogIn className="h-4 w-4 shrink-0" />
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

        {/* Franja 2: Barra de navegación horizontal dedicada (escritorio) */}
        <div className="hidden border-t border-white/10 bg-black/15 lg:block">
          <nav
            aria-label="Menú principal"
            data-tour="public-nav"
            className="mx-auto flex max-w-6xl flex-wrap items-center gap-1 px-6 py-2"
          >
            <Link
              href="/"
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition hover:bg-white/15 ${
                pathname === '/' ? 'bg-white/15 font-semibold' : ''
              }`}
            >
              <Home className="h-3.5 w-3.5" />
              Inicio
            </Link>
            {navItems.map((item) => {
              const NavIcon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition hover:bg-white/15 ${
                    isActive ? 'bg-white/15 font-semibold' : ''
                  }`}
                >
                  <NavIcon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {mobileMenuOpen && (
          <nav className="border-t border-white/10 px-6 py-3 lg:hidden">
            <div className="flex flex-col gap-1">
              <Link
                href="/"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
              >
                <Home className="h-4 w-4" />
                Inicio
              </Link>
              {navItems.map((item) => {
                const NavIcon = item.icon;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
                  >
                    <NavIcon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
              {allowRegister &&
                (bootstrap.admissionsEnabled ? (
                  <Link
                    href="/inscripciones"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold hover:bg-white/10"
                  >
                    <ClipboardCheck className="h-4 w-4" />
                    Inscripciones en línea
                  </Link>
                ) : (
                  <Link
                    href="/registro"
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
                  >
                    <UserPlus className="h-4 w-4" />
                    Registro en línea
                  </Link>
                ))}
            </div>
          </nav>
        )}
      </header>

      {/* Contenido de la página */}
      <main data-tour="public-main" className="flex-1">{children}</main>

      {/* Pie de Página Institucional de 3 Secciones Configurables desde /admin */}
      <footer
        data-tour="public-footer"
        className="border-t border-white/10"
        style={{
          backgroundColor: 'var(--brand-header-bg)',
          color: 'var(--brand-header-text)',
        }}
      >
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 md:grid-cols-3">
          {/* Sección 1: Dirección y Contacto (heredada de Sede Principal) */}
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
              <MapPin className="h-4 w-4 opacity-80" />
              {footer.contactTitle}
            </h3>
            <p className="mt-3 text-sm font-semibold">
              {school?.officialName ?? bootstrap.tenant.name}
            </p>
            {mainCampus && (
              <p className="mt-1 text-xs font-medium opacity-80">
                {mainCampus.name} ({mainCampus.code})
              </p>
            )}
            <div className="mt-3 space-y-2 text-xs opacity-85">
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
                <span>
                  {mainCampus?.address || school?.address || 'Dirección configurable en Sedes Educativas'}
                  {mainCampus?.cityName || school?.cityName
                    ? ` · ${mainCampus?.cityName || school?.cityName}`
                    : ''}
                  {mainCampus?.departmentName || school?.departmentName
                    ? `, ${mainCampus?.departmentName || school?.departmentName}`
                    : ''}
                </span>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span>{mainCampus?.phone || school?.phone || 'Teléfono por configurar'}</span>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 shrink-0 opacity-75" />
                <span>{mainCampus?.email || school?.publicEmail || 'Correo institucional por configurar'}</span>
              </p>
              {school?.daneCode && (
                <p className="pt-1 text-[11px] opacity-75">
                  DANE: {school.daneCode} {school.nit ? `· NIT: ${school.nit}` : ''}
                </p>
              )}
              {campusCount > 1 && (
                <Link
                  href="/contacto#sedes"
                  className="inline-flex items-center gap-1 pt-1 text-[11px] font-semibold underline underline-offset-2 opacity-90 hover:opacity-100"
                >
                  Ver todas las sedes ({campusCount})
                </Link>
              )}
            </div>
          </div>

          {/* Sección 2: Enlaces de Interés */}
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
              <Link2 className="h-4 w-4 opacity-80" />
              {footer.linksTitle}
            </h3>
            <ul className="mt-3 space-y-2 text-xs">
              {footer.quickLinks.map((lnk, idx) => {
                const isExternal = lnk.href.startsWith('http');
                return (
                  <li key={`${lnk.href}-${idx}`}>
                    {isExternal ? (
                      <a
                        href={lnk.href}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 opacity-85 transition hover:opacity-100 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3 opacity-75" />
                        {lnk.label}
                      </a>
                    ) : (
                      <Link
                        href={lnk.href}
                        className="inline-flex items-center gap-1.5 opacity-85 transition hover:opacity-100 hover:underline"
                      >
                        <span className="opacity-60">›</span>
                        {lnk.label}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Sección 3: Horarios de Atención, Redes y Transparencia */}
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
              <Clock className="h-4 w-4 opacity-80" />
              {footer.scheduleTitle}
            </h3>
            <ul className="mt-3 space-y-1.5 text-xs opacity-85">
              {footer.scheduleLines.map((line, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>

            {hasSocials && (
              <div className="mt-4 flex flex-wrap gap-2">
                {footer.facebookUrl && (
                  <a
                    href={footer.facebookUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium hover:bg-white/20"
                  >
                    <Globe className="h-3 w-3" /> Facebook
                  </a>
                )}
                {footer.instagramUrl && (
                  <a
                    href={footer.instagramUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium hover:bg-white/20"
                  >
                    <Globe className="h-3 w-3" /> Instagram
                  </a>
                )}
                {footer.youtubeUrl && (
                  <a
                    href={footer.youtubeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-medium hover:bg-white/20"
                  >
                    <Globe className="h-3 w-3" /> YouTube
                  </a>
                )}
                {footer.whatsappNumber && (
                  <a
                    href={`https://wa.me/${footer.whatsappNumber.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600/80 px-2.5 py-1 text-[11px] font-medium hover:bg-emerald-600"
                  >
                    <MessageSquare className="h-3 w-3" /> WhatsApp
                  </a>
                )}
              </div>
            )}

            <p className="mt-4 text-[11px] opacity-70">{footer.legalNote}</p>
          </div>
        </div>

        <div className="border-t border-white/10 px-6 py-4 text-center text-xs opacity-75">
          © {new Date().getFullYear()} {school?.officialName ?? bootstrap.tenant.name} · Plataforma
          Académica <strong>CINCO D (5D)</strong>
        </div>
      </footer>
    </div>
  );
}
