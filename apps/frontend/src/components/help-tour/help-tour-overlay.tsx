'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Lightbulb,
  X,
} from 'lucide-react';
import { resolveTourTarget } from './dom-utils';
import type { HelpTourDefinition, HelpTourPlacement, HelpTourStep, HelpTourTheme } from './types';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface PopoverPosition {
  top: number;
  left: number;
  width: number;
  placement: Exclude<HelpTourPlacement, 'auto'>;
  arrowLeft?: number;
  arrowTop?: number;
}

interface HelpTourOverlayProps {
  tour: HelpTourDefinition;
  steps: HelpTourStep[];
  currentIndex: number;
  theme: HelpTourTheme;
  onNext: () => void;
  onPrev: () => void;
  onGoTo: (index: number) => void;
  onClose: (markSeen?: boolean) => void;
}

const VIEWPORT_MARGIN = 12;
const POPOVER_GAP = 14;
const HEADER_SAFE_TOP = 92;

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(val, min), max);
}

function computePopoverPosition(
  targetRect: RectBox | null,
  preferred: HelpTourPlacement,
  popoverWidth: number,
  popoverHeight: number,
  vw: number,
  vh: number,
): PopoverPosition {
  const safeWidth = Math.min(popoverWidth, vw - VIEWPORT_MARGIN * 2);
  const centeredLeft = Math.round((vw - safeWidth) / 2);
  const centeredTop = Math.round(clamp((vh - popoverHeight) / 2, VIEWPORT_MARGIN, vh - popoverHeight - VIEWPORT_MARGIN));

  if (!targetRect || preferred === 'center') {
    return {
      top: centeredTop,
      left: centeredLeft,
      width: safeWidth,
      placement: 'center',
    };
  }

  // Si el elemento resaltado ocupa casi toda la pantalla, anclar el popover en la parte inferior centrada
  const coversMostHeight = targetRect.height > vh * 0.72;
  const coversMostWidth = targetRect.width > vw * 0.78;
  if (coversMostHeight && coversMostWidth) {
    return {
      top: Math.round(clamp(vh - popoverHeight - 24, VIEWPORT_MARGIN, vh - popoverHeight - VIEWPORT_MARGIN)),
      left: centeredLeft,
      width: safeWidth,
      placement: 'center',
    };
  }

  const spaceBelow = vh - (targetRect.top + targetRect.height) - VIEWPORT_MARGIN;
  const spaceAbove = targetRect.top - VIEWPORT_MARGIN;
  const spaceRight = vw - (targetRect.left + targetRect.width) - VIEWPORT_MARGIN;
  const spaceLeft = targetRect.left - VIEWPORT_MARGIN;

  const fits: Record<'bottom' | 'top' | 'right' | 'left', boolean> = {
    bottom: spaceBelow >= popoverHeight + POPOVER_GAP,
    top: spaceAbove >= popoverHeight + POPOVER_GAP,
    right: spaceRight >= safeWidth + POPOVER_GAP && vw >= 768,
    left: spaceLeft >= safeWidth + POPOVER_GAP && vw >= 768,
  };

  let chosen: 'bottom' | 'top' | 'right' | 'left' | 'center' = 'center';

  if (preferred !== 'auto' && fits[preferred]) {
    chosen = preferred;
  } else {
    const order: Array<'bottom' | 'top' | 'right' | 'left'> =
      preferred === 'top'
        ? ['top', 'bottom', 'right', 'left']
        : preferred === 'right'
          ? ['right', 'left', 'bottom', 'top']
          : preferred === 'left'
            ? ['left', 'right', 'bottom', 'top']
            : ['bottom', 'top', 'right', 'left'];

    for (const candidate of order) {
      if (fits[candidate]) {
        chosen = candidate;
        break;
      }
    }

    // Si ninguno cabe perfecto, elegir el lado con más espacio (o centrado si todo es muy estrecho)
    if (chosen === 'center') {
      const bestVertical = spaceBelow >= spaceAbove ? 'bottom' : 'top';
      const maxVertical = Math.max(spaceBelow, spaceAbove);
      if (maxVertical >= 140) {
        chosen = bestVertical;
      }
    }
  }

  if (chosen === 'center') {
    return {
      top: Math.round(clamp(vh - popoverHeight - 20, VIEWPORT_MARGIN, vh - popoverHeight - VIEWPORT_MARGIN)),
      left: centeredLeft,
      width: safeWidth,
      placement: 'center',
    };
  }

  const targetCenterX = targetRect.left + targetRect.width / 2;
  const targetCenterY = targetRect.top + targetRect.height / 2;

  if (chosen === 'bottom') {
    const top = clamp(
      targetRect.top + targetRect.height + POPOVER_GAP,
      VIEWPORT_MARGIN,
      vh - popoverHeight - VIEWPORT_MARGIN,
    );
    const left = clamp(
      targetCenterX - safeWidth / 2,
      VIEWPORT_MARGIN,
      vw - safeWidth - VIEWPORT_MARGIN,
    );
    const arrowLeft = clamp(targetCenterX - left, 22, safeWidth - 22);
    return { top: Math.round(top), left: Math.round(left), width: safeWidth, placement: 'bottom', arrowLeft };
  }

  if (chosen === 'top') {
    const top = clamp(
      targetRect.top - popoverHeight - POPOVER_GAP,
      VIEWPORT_MARGIN,
      vh - popoverHeight - VIEWPORT_MARGIN,
    );
    const left = clamp(
      targetCenterX - safeWidth / 2,
      VIEWPORT_MARGIN,
      vw - safeWidth - VIEWPORT_MARGIN,
    );
    const arrowLeft = clamp(targetCenterX - left, 22, safeWidth - 22);
    return { top: Math.round(top), left: Math.round(left), width: safeWidth, placement: 'top', arrowLeft };
  }

  if (chosen === 'right') {
    const left = clamp(
      targetRect.left + targetRect.width + POPOVER_GAP,
      VIEWPORT_MARGIN,
      vw - safeWidth - VIEWPORT_MARGIN,
    );
    const top = clamp(
      targetCenterY - popoverHeight / 2,
      VIEWPORT_MARGIN,
      vh - popoverHeight - VIEWPORT_MARGIN,
    );
    const arrowTop = clamp(targetCenterY - top, 24, popoverHeight - 24);
    return { top: Math.round(top), left: Math.round(left), width: safeWidth, placement: 'right', arrowTop };
  }

  // left
  const left = clamp(
    targetRect.left - safeWidth - POPOVER_GAP,
    VIEWPORT_MARGIN,
    vw - safeWidth - VIEWPORT_MARGIN,
  );
  const top = clamp(
    targetCenterY - popoverHeight / 2,
    VIEWPORT_MARGIN,
    vh - popoverHeight - VIEWPORT_MARGIN,
  );
  const arrowTop = clamp(targetCenterY - top, 24, popoverHeight - 24);
  return { top: Math.round(top), left: Math.round(left), width: safeWidth, placement: 'left', arrowTop };
}

export function HelpTourOverlay({
  tour,
  steps,
  currentIndex,
  theme,
  onNext,
  onPrev,
  onGoTo,
  onClose,
}: HelpTourOverlayProps) {
  const maskId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [popoverSize, setPopoverSize] = useState({ width: 388, height: 260 });

  const step = steps[currentIndex];
  const isDark = theme === 'dark';
  const isFirst = currentIndex === 0;
  const isLast = currentIndex >= steps.length - 1;
  const progressPct = steps.length > 0 ? Math.round(((currentIndex + 1) / steps.length) * 100) : 100;

  useEffect(() => {
    setMounted(true);
  }, []);

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined' || !step) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport({ width: vw, height: vh });

    const el = resolveTourTarget(step);
    if (!el) {
      setTargetRect(null);
      return;
    }

    const rect = el.getBoundingClientRect();
    const pad = step.spotlightPadding ?? 8;

    const top = clamp(rect.top - pad, 4, vh - 4);
    const left = clamp(rect.left - pad, 4, vw - 4);
    const right = clamp(rect.right + pad, 4, vw - 4);
    const bottom = clamp(rect.bottom + pad, 4, vh - 4);

    setTargetRect({
      top: Math.round(top),
      left: Math.round(left),
      width: Math.max(0, Math.round(right - left)),
      height: Math.max(0, Math.round(bottom - top)),
    });
  }, [step]);

  // Auto-scroll suave al elemento objetivo al cambiar de paso
  useEffect(() => {
    if (!mounted || !step) return;
    const el = resolveTourTarget(step);

    if (el) {
      const rect = el.getBoundingClientRect();
      const outOfComfortableView =
        rect.top < HEADER_SAFE_TOP ||
        rect.bottom > window.innerHeight - 36 ||
        rect.left < 8 ||
        rect.right > window.innerWidth - 8;

      if (outOfComfortableView) {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          el.scrollIntoView();
        }
      }
    }

    measureTarget();
    const t1 = window.setTimeout(measureTarget, 120);
    const t2 = window.setTimeout(measureTarget, 340);

    let rafId = 0;
    const scheduleMeasure = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measureTarget);
    };

    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);

    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleMeasure);
      ro.observe(el);
    }

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      ro?.disconnect();
    };
  }, [mounted, step, currentIndex, measureTarget]);

  // Medir altura real del popover tras renderizar el paso
  useLayoutEffect(() => {
    if (!mounted || !popoverRef.current) return;
    const rect = popoverRef.current.getBoundingClientRect();
    if (rect.height > 0 && rect.width > 0) {
      setPopoverSize((prev) =>
        Math.abs(prev.height - rect.height) > 2 || Math.abs(prev.width - rect.width) > 2
          ? { width: Math.round(rect.width), height: Math.round(rect.height) }
          : prev,
      );
    }
  }, [mounted, currentIndex, step?.title, step?.description, step?.tip, viewport.width]);

  // Atajos de teclado (←, →, Esc)
  useEffect(() => {
    if (!mounted) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose(true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isLast) onClose(true);
        else onNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isFirst) onPrev();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mounted, isFirst, isLast, onNext, onPrev, onClose]);

  if (!mounted || !step) return null;

  const preferredWidth = Math.min(392, viewport.width - VIEWPORT_MARGIN * 2);
  const pos = computePopoverPosition(
    targetRect,
    step.placement ?? 'auto',
    preferredWidth,
    popoverSize.height,
    viewport.width,
    viewport.height,
  );

  const accentBgStyle = !isDark ? { backgroundColor: 'var(--brand-primary)' } : undefined;
  const ringBorderStyle = !isDark ? { borderColor: 'var(--brand-primary)' } : undefined;

  return createPortal(
    <div
      className="fixed inset-0 z-[90]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cincod-help-tour-title"
      aria-describedby="cincod-help-tour-desc"
    >
      {/* Fondo oscurecido con recorte Spotlight SVG */}
      <svg
        aria-hidden="true"
        className="pointer-events-auto fixed inset-0 h-full w-full"
        onClick={() => onClose(true)}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {targetRect && (
              <rect
                x={targetRect.left}
                y={targetRect.top}
                width={targetRect.width}
                height={targetRect.height}
                rx={14}
                ry={14}
                fill="black"
                className="transition-all duration-300 ease-out"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill={isDark ? 'rgba(2, 6, 23, 0.76)' : 'rgba(15, 23, 42, 0.62)'}
          mask={`url(#${maskId})`}
        />
      </svg>

      {/* Marco luminoso alrededor del elemento enfocado */}
      {targetRect && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed rounded-[14px] border-2 transition-all duration-300 ease-out ${
            isDark
              ? 'border-blue-400 shadow-[0_0_0_4px_rgba(59,130,246,0.28)]'
              : 'shadow-[0_0_0_4px_rgba(255,255,255,0.85)]'
          }`}
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            ...ringBorderStyle,
          }}
        />
      )}

      {/* Tarjeta Popover de guía interactiva */}
      <div
        ref={popoverRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          top: pos.top,
          left: pos.left,
          width: pos.width,
        }}
        className={`fixed z-[92] overflow-visible rounded-2xl border shadow-2xl transition-all duration-300 ease-out ${
          isDark
            ? 'border-slate-700 bg-slate-900 text-slate-100 shadow-slate-950/80'
            : 'border-slate-200 bg-white text-slate-900 shadow-slate-900/25'
        }`}
      >
        {/* Flecha direccional apuntando al objetivo */}
        {pos.placement === 'bottom' && typeof pos.arrowLeft === 'number' && (
          <div
            aria-hidden="true"
            style={{ left: pos.arrowLeft - 7 }}
            className={`absolute -top-[7px] h-3.5 w-3.5 rotate-45 border-l border-t ${
              isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
            }`}
          />
        )}
        {pos.placement === 'top' && typeof pos.arrowLeft === 'number' && (
          <div
            aria-hidden="true"
            style={{ left: pos.arrowLeft - 7 }}
            className={`absolute -bottom-[7px] h-3.5 w-3.5 rotate-45 border-b border-r ${
              isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
            }`}
          />
        )}
        {pos.placement === 'right' && typeof pos.arrowTop === 'number' && (
          <div
            aria-hidden="true"
            style={{ top: pos.arrowTop - 7 }}
            className={`absolute -left-[7px] h-3.5 w-3.5 rotate-45 border-b border-l ${
              isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
            }`}
          />
        )}
        {pos.placement === 'left' && typeof pos.arrowTop === 'number' && (
          <div
            aria-hidden="true"
            style={{ top: pos.arrowTop - 7 }}
            className={`absolute -right-[7px] h-3.5 w-3.5 rotate-45 border-r border-t ${
              isDark ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-white'
            }`}
          />
        )}

        {/* Contenedor interior con recorte redondeado para barra de progreso */}
        <div className="overflow-hidden rounded-2xl">
          {/* Barra superior de progreso */}
          <div className={`h-1.5 w-full ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
            <div
              className={`h-full transition-all duration-300 ${isDark ? 'bg-blue-500' : ''}`}
              style={{
                width: `${progressPct}%`,
                ...accentBgStyle,
              }}
            />
          </div>

          <div className="p-4 sm:p-5">
            {/* Encabezado: tour + contador + cerrar */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    isDark ? 'bg-blue-600/20 text-blue-300' : 'text-white'
                  }`}
                  style={accentBgStyle}
                >
                  <Compass className="h-3 w-3 shrink-0" />
                  {step.badge || tour.category || 'Guía Interactiva'}
                </span>
                <span
                  className={`text-[11px] font-semibold ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}
                >
                  Paso {currentIndex + 1} de {steps.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onClose(true)}
                aria-label="Cerrar guía interactiva"
                title="Cerrar guía (Esc)"
                className={`rounded-lg p-1 transition ${
                  isDark
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Título y descripción */}
            <h2
              id="cincod-help-tour-title"
              className={`mt-2.5 text-sm font-extrabold leading-snug sm:text-[15px] ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {step.title}
            </h2>
            <p
              id="cincod-help-tour-desc"
              className={`mt-1.5 text-xs leading-relaxed ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              {step.description}
            </p>

            {/* Consejo práctico opcional */}
            {step.tip && (
              <div
                className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                  isDark
                    ? 'border-blue-500/30 bg-blue-950/50 text-blue-200'
                    : 'border-amber-200/90 bg-amber-50/90 text-amber-950'
                }`}
              >
                <Lightbulb
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                    isDark ? 'text-blue-400' : 'text-amber-600'
                  }`}
                />
                <span>{step.tip}</span>
              </div>
            )}

            {/* Puntos de navegación rápida por paso */}
            {steps.length > 1 && (
              <div className="mt-4 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Pasos de la guía">
                  {steps.map((s, idx) => {
                    const active = idx === currentIndex;
                    const passed = idx < currentIndex;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onGoTo(idx)}
                        aria-label={`Ir al paso ${idx + 1}: ${s.title}`}
                        title={`Paso ${idx + 1}: ${s.title}`}
                        className={`h-2 rounded-full transition-all ${
                          active
                            ? isDark
                              ? 'w-5 bg-blue-500'
                              : 'w-5'
                            : passed
                              ? isDark
                                ? 'w-2 bg-blue-500/50 hover:bg-blue-400'
                                : 'w-2 bg-slate-400 hover:bg-slate-600'
                              : isDark
                                ? 'w-2 bg-slate-700 hover:bg-slate-500'
                                : 'w-2 bg-slate-200 hover:bg-slate-400'
                        }`}
                        style={active && !isDark ? accentBgStyle : undefined}
                      />
                    );
                  })}
                </div>
                <span
                  className={`hidden text-[10px] font-medium sm:inline ${
                    isDark ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  ← → · Esc
                </span>
              </div>
            )}

            {/* Barra de acciones */}
            <div
              className={`mt-4 flex items-center justify-between gap-2 border-t pt-3 ${
                isDark ? 'border-slate-800' : 'border-slate-100'
              }`}
            >
              <div className="flex items-center gap-1.5">
                {!isFirst ? (
                  <button
                    type="button"
                    onClick={onPrev}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      isDark
                        ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Anterior
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onClose(true)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                      isDark
                        ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <X className="h-3.5 w-3.5" />
                    Omitir
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => (isLast ? onClose(true) : onNext())}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:opacity-90 ${
                  isDark ? 'bg-blue-600 hover:bg-blue-500' : ''
                }`}
                style={accentBgStyle}
              >
                {isLast ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Finalizar
                  </>
                ) : (
                  <>
                    Siguiente
                    <ChevronRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
