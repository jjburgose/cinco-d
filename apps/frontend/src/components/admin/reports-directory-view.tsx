'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Blocks,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  GraduationCap,
  HelpCircle,
  Info,
  LayoutGrid,
  Search,
  Settings,
  ShieldAlert,
  Star,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import {
  filterReportsByQuery,
  groupReportsByCategory,
  readFavoriteReports,
  saveFavoriteReports,
  toggleFavoriteReportCode,
} from './reports-directory.utils';
import type { TenantReportItem } from './tenant-reports-config-manager';

interface ReportsDirectoryViewProps {
  reports: TenantReportItem[];
  favoriteScopeKey: string;
  /** Estado controlado opcional sincronizado con el panel /admin */
  favoriteCodes?: string[];
  onToggleFavorite?: (report: TenantReportItem) => void;
  openReportCodes?: string[];
  onOpenReport: (reportCode: string) => void;
  onNavigateToReportsConfig?: () => void;
}

const CATEGORY_META: Record<
  string,
  { icon: LucideIcon; badgeClass: string; iconBgClass: string }
> = {
  BOLETINES: {
    icon: Award,
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    iconBgClass: 'bg-blue-50 text-blue-700',
  },
  CERTIFICADOS: {
    icon: FileCheck2,
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    iconBgClass: 'bg-emerald-50 text-emerald-700',
  },
  PLANILLAS: {
    icon: ClipboardList,
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    iconBgClass: 'bg-indigo-50 text-indigo-700',
  },
  MATRICULAS: {
    icon: Users,
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
    iconBgClass: 'bg-violet-50 text-violet-700',
  },
  ACADEMICO: {
    icon: GraduationCap,
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    iconBgClass: 'bg-cyan-50 text-cyan-700',
  },
  ASISTENCIA: {
    icon: CalendarCheck,
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    iconBgClass: 'bg-teal-50 text-teal-700',
  },
  BIENESTAR: {
    icon: ShieldAlert,
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    iconBgClass: 'bg-amber-50 text-amber-700',
  },
  FINANZAS: {
    icon: Wallet,
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    iconBgClass: 'bg-rose-50 text-rose-700',
  },
};

function getCategoryMeta(category: string) {
  return (
    CATEGORY_META[category] ?? {
      icon: FileSpreadsheet,
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      iconBgClass: 'bg-slate-100 text-slate-700',
    }
  );
}

export function ReportsDirectoryView({
  reports,
  favoriteScopeKey,
  favoriteCodes: controlledFavoriteCodes,
  onToggleFavorite: controlledOnToggleFavorite,
  openReportCodes = [],
  onOpenReport,
  onNavigateToReportsConfig,
}: ReportsDirectoryViewProps) {
  const toast = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<'ALL' | 'ACTIVE' | 'ROADMAP'>('ALL');
  const [localFavoriteCodes, setLocalFavoriteCodes] = useState<string[]>([]);
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [helpReport, setHelpReport] = useState<TenantReportItem | null>(null);

  const isControlledFavorites = Array.isArray(controlledFavoriteCodes);
  const favoriteCodes = isControlledFavorites ? controlledFavoriteCodes : localFavoriteCodes;

  // Cargar favoritos guardados para el usuario/colegio cuando opera en modo no controlado
  useEffect(() => {
    if (isControlledFavorites) return;
    setLocalFavoriteCodes(readFavoriteReports(favoriteScopeKey));
  }, [favoriteScopeKey, isControlledFavorites]);

  // Cerrar popup de ayuda con Escape
  useEffect(() => {
    if (!helpReport) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setHelpReport(null);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [helpReport]);

  const openCodeSet = useMemo(() => new Set(openReportCodes), [openReportCodes]);
  const favoriteSet = useMemo(() => new Set(favoriteCodes), [favoriteCodes]);

  // Categorías base sobre todo el catálogo visible (para las pills de navegación)
  const allCategoryGroups = useMemo(() => groupReportsByCategory(reports), [reports]);

  // Informes después de búsqueda general + filtro de disponibilidad
  const searchAndStatusFiltered = useMemo(() => {
    const byQuery = filterReportsByQuery(reports, searchQuery);
    if (availabilityFilter === 'ACTIVE') return byQuery.filter((r) => r.isImplemented);
    if (availabilityFilter === 'ROADMAP') return byQuery.filter((r) => !r.isImplemented);
    return byQuery;
  }, [reports, searchQuery, availabilityFilter]);

  // Favoritos vigentes dentro del catálogo visible
  const totalFavoritesVisible = useMemo(
    () => reports.filter((r) => favoriteSet.has(r.code)).length,
    [reports, favoriteSet],
  );

  // Favoritos que coinciden con los filtros activos
  const matchingFavorites = useMemo(
    () => searchAndStatusFiltered.filter((r) => favoriteSet.has(r.code)),
    [searchAndStatusFiltered, favoriteSet],
  );

  // Informes finales según categoría o filtro de favoritos
  const finalFilteredReports = useMemo(() => {
    if (selectedCategory === 'FAVORITES') {
      return matchingFavorites;
    }
    if (selectedCategory !== 'ALL') {
      return searchAndStatusFiltered.filter((r) => r.category === selectedCategory);
    }
    return searchAndStatusFiltered;
  }, [selectedCategory, matchingFavorites, searchAndStatusFiltered]);

  const groupedResults = useMemo(
    () => groupReportsByCategory(finalFilteredReports),
    [finalFilteredReports],
  );

  const implementedCount = useMemo(
    () => reports.filter((r) => r.isImplemented).length,
    [reports],
  );

  function handleToggleFavorite(report: TenantReportItem) {
    if (controlledOnToggleFavorite) {
      controlledOnToggleFavorite(report);
      return;
    }
    const wasFav = favoriteSet.has(report.code);
    const next = toggleFavoriteReportCode(favoriteCodes, report.code);
    setLocalFavoriteCodes(next);
    saveFavoriteReports(favoriteScopeKey, next);
    if (wasFav) {
      toast.info('Quitado de favoritos', report.name);
    } else {
      toast.success('Agregado a favoritos', report.name);
    }
  }

  function toggleCategoryCollapse(category: string) {
    setCollapsedCategories((prev) => ({ ...prev, [category]: !prev[category] }));
  }

  function clearAllFilters() {
    setSearchQuery('');
    setSelectedCategory('ALL');
    setAvailabilityFilter('ALL');
  }

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || selectedCategory !== 'ALL' || availabilityFilter !== 'ALL';

  function renderReportCard(report: TenantReportItem, highlightFav = false) {
    const isFav = favoriteSet.has(report.code);
    const isOpenInTab = openCodeSet.has(report.code);
    const meta = getCategoryMeta(report.category);
    const previewDesc = report.customDescription?.trim() || report.systemDescription;

    return (
      <div
        key={`${highlightFav ? 'fav-' : ''}${report.code}`}
        onClick={() => onOpenReport(report.code)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenReport(report.code);
          }
        }}
        role="button"
        tabIndex={0}
        className={`group relative flex flex-col justify-between rounded-2xl border p-4 text-left transition hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
          highlightFav
            ? 'border-amber-200/90 bg-gradient-to-br from-amber-50/50 via-white to-white hover:border-amber-300'
            : 'border-slate-200 bg-white hover:border-slate-300'
        }`}
      >
        <div>
          {/* Fila superior: estado + botones Ayuda y Favorito */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {report.isImplemented ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" />
                  PDF activo
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  <Clock className="h-3 w-3" />
                  Hoja de ruta
                </span>
              )}
              {isOpenInTab && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                  Abierto
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setHelpReport(report);
                }}
                title="Ver descripción y ayuda del informe"
                aria-label={`Ver descripción de ${report.name}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50/80 text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
              >
                <HelpCircle className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleFavorite(report);
                }}
                aria-pressed={isFav}
                title={isFav ? 'Quitar de favoritos' : 'Marcar como favorito'}
                aria-label={
                  isFav
                    ? `Quitar ${report.name} de favoritos`
                    : `Marcar ${report.name} como favorito`
                }
                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                  isFav
                    ? 'border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100'
                    : 'border-slate-200 bg-slate-50/80 text-slate-400 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-600'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400 text-amber-500' : ''}`} />
              </button>
            </div>
          </div>

          {/* Título y categoría (útil en la sección Favoritos) */}
          <div className="mt-3 flex items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.iconBgClass}`}
            >
              {report.isImplemented ? (
                <FileText className="h-4 w-4" />
              ) : (
                <Clock className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold leading-snug text-slate-900 group-hover:text-blue-700">
                {report.name}
              </h3>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span className="truncate font-medium">{report.categoryLabel}</span>
                <span>·</span>
                <span className="truncate">{report.moduleName}</span>
              </p>
            </div>
          </div>

          {/* Extracto breve */}
          <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
            {previewDesc}
          </p>
        </div>

        {/* Pie de tarjeta: botón abrir en pestaña + indicador de descripción personalizada */}
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-mono text-[10px] text-slate-400" title={report.code}>
              {report.code}
            </span>
            {report.customDescription && (
              <span
                title="Tiene descripción personalizada del colegio"
                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700"
              >
                <Building2 className="h-2.5 w-2.5" />
                Nota
              </span>
            )}
          </div>

          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition group-hover:opacity-90"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            Abrir
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* CABECERA + BUSCADOR GENERAL + FILTROS POR CATEGORÍA */}
      <section
        data-tour="reports-dir-search"
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div
          className="h-1.5 w-full"
          style={{
            background:
              'linear-gradient(90deg, var(--brand-primary), var(--brand-secondary), var(--brand-accent))',
          }}
        />
        <div className="space-y-4 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Centro de Informes
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  {reports.length} informe(s) · {allCategoryGroups.length} categoría(s)
                </span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                  {implementedCount} PDF activos
                </span>
              </div>
              <h1 className="mt-2 text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                Todos los Informes por Categorías
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Consulta, busca y organiza todos los informes disponibles en la institución. Marca
                tus favoritos, consulta la ayuda detallada en cada informe y ábrelos directamente en
                la barra de pestañas superior.
              </p>
            </div>

            {onNavigateToReportsConfig && (
              <button
                type="button"
                onClick={onNavigateToReportsConfig}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                <Settings className="h-3.5 w-3.5" />
                Configurar informes
              </button>
            )}
          </div>

          {/* Buscador general + selector de disponibilidad */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar informe por nombre, categoría, código, módulo o descripción..."
                aria-label="Buscar informes en general"
                className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-10 text-xs font-medium text-slate-900 placeholder:text-slate-400 shadow-2xs transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda de informes"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filtrar por disponibilidad"
              className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs"
            >
              {(
                [
                  { id: 'ALL', label: 'Todos' },
                  { id: 'ACTIVE', label: 'PDF activos' },
                  { id: 'ROADMAP', label: 'Hoja de ruta' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAvailabilityFilter(opt.id)}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                    availabilityFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pills de categorías + Favoritos */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                selectedCategory === 'ALL'
                  ? 'border-transparent text-white shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
              style={
                selectedCategory === 'ALL'
                  ? { backgroundColor: 'var(--brand-primary)' }
                  : undefined
              }
            >
              <FolderKanban className="h-3.5 w-3.5" />
              Todas las categorías
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  selectedCategory === 'ALL'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {searchAndStatusFiltered.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedCategory('FAVORITES')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                selectedCategory === 'FAVORITES'
                  ? 'border-amber-400 bg-amber-500 text-white shadow-xs'
                  : 'border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100/80'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${
                  selectedCategory === 'FAVORITES'
                    ? 'fill-white text-white'
                    : 'fill-amber-400 text-amber-500'
                }`}
              />
              Favoritos
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  selectedCategory === 'FAVORITES'
                    ? 'bg-white/25 text-white'
                    : 'bg-amber-200/80 text-amber-950'
                }`}
              >
                {matchingFavorites.length}
              </span>
            </button>

            {allCategoryGroups.map((group) => {
              const meta = getCategoryMeta(group.category);
              const CatIcon = meta.icon;
              const isSelected = selectedCategory === group.category;
              const countMatching = searchAndStatusFiltered.filter(
                (r) => r.category === group.category,
              ).length;

              return (
                <button
                  key={group.category}
                  type="button"
                  onClick={() => setSelectedCategory(group.category)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    isSelected
                      ? 'border-transparent text-white shadow-xs'
                      : countMatching === 0
                        ? 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                  style={isSelected ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                >
                  <CatIcon className="h-3.5 w-3.5" />
                  <span>{group.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {countMatching}
                  </span>
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                Mostrando <strong>{finalFilteredReports.length}</strong> de{' '}
                <strong>{reports.length}</strong> informe(s)
                {searchQuery.trim() ? (
                  <>
                    {' '}
                    para <strong className="text-slate-900">“{searchQuery.trim()}”</strong>
                  </>
                ) : null}
              </span>
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                <X className="h-3.5 w-3.5" />
                Limpiar filtros
              </button>
            </div>
          )}
        </div>
      </section>

      {/* BLOQUE DESTACADO: MIS INFORMES FAVORITOS (visible cuando estamos en "Todas" y existen favoritos coincidentes) */}
      {selectedCategory === 'ALL' && matchingFavorites.length > 0 && (
        <section
          data-tour="reports-dir-favorites"
          className="space-y-3 rounded-2xl border border-amber-200/90 bg-amber-50/35 p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Star className="h-4 w-4 fill-amber-400 text-amber-600" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-extrabold text-slate-900">Mis Informes Favoritos</h2>
                  <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                    {matchingFavorites.length}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">
                  Acceso rápido a los informes que marcaste con estrella. Se abren directamente en
                  las pestañas superiores.
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {matchingFavorites.map((rep) => renderReportCard(rep, true))}
          </div>
        </section>
      )}

      {/* LISTADO PRINCIPAL ORGANIZADO POR CATEGORÍAS */}
      <section data-tour="reports-dir-categories" className="space-y-5">
        {groupedResults.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center shadow-sm">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              {selectedCategory === 'FAVORITES' ? (
                <Star className="h-6 w-6" />
              ) : (
                <Search className="h-6 w-6" />
              )}
            </div>
            <h2 className="mt-3 text-sm font-bold text-slate-900">
              {selectedCategory === 'FAVORITES' && totalFavoritesVisible === 0
                ? 'Aún no tienes informes marcados como favoritos'
                : 'No se encontraron informes con los criterios seleccionados'}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              {selectedCategory === 'FAVORITES' && totalFavoritesVisible === 0
                ? 'Pulsa el ícono de estrella en cualquier informe para fijarlo en tu lista rápida de favoritos.'
                : 'Prueba con otros términos de búsqueda o limpia los filtros activos para ver todo el catálogo.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <X className="h-3.5 w-3.5" />
                Ver todos los informes
              </button>
            )}
          </div>
        ) : (
          groupedResults.map((group) => {
            const meta = getCategoryMeta(group.category);
            const CatIcon = meta.icon;
            const isCollapsed = Boolean(collapsedCategories[group.category]);

            return (
              <div
                key={group.category}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => toggleCategoryCollapse(group.category)}
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 text-left transition hover:bg-slate-100/70"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${meta.iconBgClass}`}
                    >
                      <CatIcon className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-sm font-extrabold text-slate-900">
                          {group.label}
                        </h2>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                        >
                          {group.items.length}{' '}
                          {group.items.length === 1 ? 'informe' : 'informes'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <span className="shrink-0 rounded-lg p-1 text-slate-400">
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="grid gap-3.5 p-5 sm:grid-cols-2 xl:grid-cols-3">
                    {group.items.map((rep) => renderReportCard(rep))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* POPUP DE AYUDA / DESCRIPCIÓN DEL INFORME */}
      {helpReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-help-modal-title"
          onClick={() => setHelpReport(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            {/* Cabecera del popup */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700">
                    {helpReport.categoryLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold text-blue-800">
                    <Blocks className="h-3 w-3" />
                    {helpReport.moduleName}
                  </span>
                  {helpReport.isImplemented ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3 w-3" />
                      Generador PDF activo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                      <Clock className="h-3 w-3" />
                      En hoja de ruta
                    </span>
                  )}
                </div>

                <h2
                  id="report-help-modal-title"
                  className="flex items-center gap-2 text-base font-extrabold text-slate-900"
                >
                  <HelpCircle
                    className="h-5 w-5 shrink-0"
                    style={{ color: 'var(--brand-primary)' }}
                  />
                  <span className="truncate">{helpReport.name}</span>
                </h2>
                <p className="font-mono text-[11px] text-slate-500">Código: {helpReport.code}</p>
              </div>

              <button
                type="button"
                onClick={() => setHelpReport(null)}
                aria-label="Cerrar descripción del informe"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Cuerpo del popup con ambas descripciones */}
            <div className="space-y-3.5 p-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs text-slate-700">
                <p className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Info className="h-4 w-4 text-blue-600" />
                  ¿Qué contiene este informe? (Descripción del sistema)
                </p>
                <p className="mt-1.5 leading-relaxed">{helpReport.systemDescription}</p>
              </div>

              {helpReport.customDescription ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950">
                  <p className="flex items-center gap-1.5 font-bold text-indigo-900">
                    <Building2 className="h-4 w-4 text-indigo-700" />
                    Nota institucional del colegio
                  </p>
                  <p className="mt-1.5 leading-relaxed">{helpReport.customDescription}</p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Puedes agregar una descripción institucional propia para este informe desde{' '}
                  <strong>Configuración → Informes</strong>.
                </p>
              )}
            </div>

            {/* Acciones del popup */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">
              <button
                type="button"
                onClick={() => handleToggleFavorite(helpReport)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  favoriteSet.has(helpReport.code)
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    favoriteSet.has(helpReport.code)
                      ? 'fill-amber-400 text-amber-500'
                      : 'text-slate-400'
                  }`}
                />
                {favoriteSet.has(helpReport.code) ? 'Quitar de favoritos' : 'Marcar favorito'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHelpReport(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const code = helpReport.code;
                    setHelpReport(null);
                    onOpenReport(code);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  Abrir en pestaña
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
