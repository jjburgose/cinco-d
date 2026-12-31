'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  HelpCircle,
  Map,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import { useHelpTour } from './help-tour-provider';
import type { HelpTourDefinition, HelpTourMenuConfig } from './types';

export type HelpTourButtonVariant =
  | 'shell-light'
  | 'shell-dark'
  | 'public-header'
  | 'floating-auth';

interface HelpTourButtonProps {
  config: HelpTourMenuConfig;
  variant?: HelpTourButtonVariant;
  /** En modo floating-auth, adaptar contraste cuando el fondo es claro u oscuro */
  authOnDarkBackdrop?: boolean;
}

export function HelpTourButton({
  config,
  variant = 'shell-light',
  authOnDarkBackdrop = false,
}: HelpTourButtonProps) {
  const toast = useToast();
  const { startTour, isTourSeen, getSeenTours, resetScopeProgress, seenVersion } = useHelpTour();
  const [menuOpen, setMenuOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const theme = config.theme ?? (variant === 'shell-dark' ? 'dark' : 'brand');
  const isDarkMenu = theme === 'dark';
  const secondaryTours = config.secondaryTours ?? [];
  const hasMenu = secondaryTours.length > 0;

  const seenIds = useMemo(() => {
    if (!hydrated) return [];
    void seenVersion;
    return getSeenTours(config.scopeKey);
  }, [hydrated, seenVersion, getSeenTours, config.scopeKey]);

  const isPrimarySeen = hydrated ? isTourSeen(config.scopeKey, config.primaryTour.id) : true;
  const showUnreadDot = hydrated && !isPrimarySeen;

  const progressStats = useMemo(() => {
    const catalog = config.catalogTourIds ?? [];
    if (catalog.length === 0) return null;
    const uniqueCatalog = Array.from(new Set(catalog));
    const completed = uniqueCatalog.filter((id) => seenIds.includes(id)).length;
    return {
      completed,
      total: uniqueCatalog.length,
      pct: Math.round((completed / uniqueCatalog.length) * 100),
    };
  }, [config.catalogTourIds, seenIds]);

  function launch(tour: HelpTourDefinition) {
    setMenuOpen(false);
    startTour(tour, { scopeKey: config.scopeKey, theme });
  }

  function handlePrimaryButtonClick() {
    if (!hasMenu) {
      launch(config.primaryTour);
      return;
    }
    setMenuOpen((prev) => !prev);
  }

  function handleResetProgress() {
    resetScopeProgress(config.scopeKey);
    setMenuOpen(false);
    toast.info('Guías reiniciadas', 'Los indicadores de ayuda interactiva se mostrarán nuevamente.');
  }

  const buttonClass =
    variant === 'shell-dark'
      ? 'relative inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-blue-500/60 hover:bg-slate-700 hover:text-white'
      : variant === 'public-header'
        ? 'relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold transition hover:bg-white/20'
        : variant === 'floating-auth'
          ? authOnDarkBackdrop
            ? 'relative inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-slate-900/70 px-3.5 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-slate-900/90'
            : 'relative inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-md backdrop-blur-md transition hover:bg-slate-50 hover:text-slate-900'
          : 'relative inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100';

  const buttonTitle = showUnreadDot
    ? `Guía interactiva disponible: ${config.primaryTour.title}`
    : `Ayuda interactiva: ${config.primaryTour.title}`;

  return (
    <div ref={containerRef} className="relative" data-tour="topbar-help-button">
      <button
        type="button"
        onClick={handlePrimaryButtonClick}
        aria-label={buttonTitle}
        aria-expanded={hasMenu ? menuOpen : undefined}
        aria-haspopup={hasMenu ? 'menu' : undefined}
        title={buttonTitle}
        className={buttonClass}
      >
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        <span className={variant === 'floating-auth' ? 'inline' : 'hidden xl:inline'}>
          {variant === 'public-header' || variant === 'floating-auth' ? 'Guía' : 'Ayuda'}
        </span>

        {showUnreadDot && (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-2.5 w-2.5"
          >
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" />
          </span>
        )}
      </button>

      {hasMenu && menuOpen && (
        <div
          role="menu"
          className={`absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border shadow-2xl ${
            isDarkMenu
              ? 'border-slate-700 bg-slate-900 text-slate-100 shadow-slate-950/80'
              : 'border-slate-200 bg-white text-slate-900 shadow-slate-900/15'
          }`}
        >
          {/* Cabecera */}
          <div
            className={`border-b px-4 py-3 ${
              isDarkMenu ? 'border-slate-800 bg-slate-950/60' : 'border-slate-100 bg-slate-50/80'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass
                  className={`h-4 w-4 shrink-0 ${isDarkMenu ? 'text-blue-400' : ''}`}
                  style={!isDarkMenu ? { color: 'var(--brand-primary)' } : undefined}
                />
                <span className="text-xs font-extrabold tracking-tight">
                  Guías Interactivas 5D
                </span>
              </div>
              {progressStats && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    isDarkMenu
                      ? 'bg-slate-800 text-slate-300'
                      : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {progressStats.completed}/{progressStats.total} vistas
                </span>
              )}
            </div>

            {progressStats && (
              <div className="mt-2">
                <div
                  className={`h-1.5 w-full overflow-hidden rounded-full ${
                    isDarkMenu ? 'bg-slate-800' : 'bg-slate-200'
                  }`}
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isDarkMenu ? 'bg-blue-500' : ''
                    }`}
                    style={{
                      width: `${progressStats.pct}%`,
                      ...(!isDarkMenu ? { backgroundColor: 'var(--brand-primary)' } : {}),
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 p-3">
            {/* Tour contextual de la vista actual */}
            <button
              type="button"
              role="menuitem"
              onClick={() => launch(config.primaryTour)}
              className={`group flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                isDarkMenu
                  ? 'border-blue-500/40 bg-blue-950/35 hover:border-blue-400 hover:bg-blue-950/60'
                  : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-slate-100/70'
              }`}
            >
              <div
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-xs ${
                  isDarkMenu ? 'bg-blue-600' : ''
                }`}
                style={!isDarkMenu ? { backgroundColor: 'var(--brand-primary)' } : undefined}
              >
                <Play className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-bold">
                    {config.primaryTour.title}
                  </span>
                  {isPrimarySeen ? (
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                        isDarkMenu
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      Visto
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                      <Sparkles className="h-2.5 w-2.5" />
                      Nuevo
                    </span>
                  )}
                </div>
                {config.primaryTour.subtitle && (
                  <p
                    className={`mt-0.5 line-clamp-2 text-[11px] leading-snug ${
                      isDarkMenu ? 'text-slate-400' : 'text-slate-500'
                    }`}
                  >
                    {config.primaryTour.subtitle}
                  </p>
                )}
                <p
                  className={`mt-1 text-[10px] font-semibold ${
                    isDarkMenu ? 'text-blue-300' : 'text-slate-500'
                  }`}
                >
                  Recorrido de esta vista · {config.primaryTour.steps.length} paso(s)
                </p>
              </div>
            </button>

            {/* Recorridos adicionales (ej. Tour General del Panel) */}
            {secondaryTours.length > 0 && (
              <div className="space-y-1 pt-1">
                <p
                  className={`px-1 text-[10px] font-bold uppercase tracking-wider ${
                    isDarkMenu ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  Recorridos Generales
                </p>
                {secondaryTours.map((tour) => {
                  const seen = hydrated && seenIds.includes(tour.id);
                  return (
                    <button
                      key={tour.id}
                      type="button"
                      role="menuitem"
                      onClick={() => launch(tour)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                        isDarkMenu
                          ? 'hover:bg-slate-800'
                          : 'hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Map
                          className={`h-4 w-4 shrink-0 ${
                            isDarkMenu ? 'text-slate-400' : 'text-slate-500'
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold">
                            {tour.title}
                          </span>
                          {tour.subtitle && (
                            <span
                              className={`block truncate text-[10px] ${
                                isDarkMenu ? 'text-slate-400' : 'text-slate-500'
                              }`}
                            >
                              {tour.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      {seen && (
                        <CheckCircle2
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isDarkMenu ? 'text-emerald-400' : 'text-emerald-600'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pie de menú */}
          <div
            className={`flex items-center justify-between gap-2 border-t px-3.5 py-2 text-[10px] ${
              isDarkMenu
                ? 'border-slate-800 bg-slate-950/40 text-slate-400'
                : 'border-slate-100 bg-slate-50/70 text-slate-500'
            }`}
          >
            <span>Teclas: ← → y Esc</span>
            {seenIds.length > 0 && (
              <button
                type="button"
                onClick={handleResetProgress}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold transition ${
                  isDarkMenu
                    ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                Reiniciar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
