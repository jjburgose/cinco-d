'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface HeroSlide {
  id: string;
  imageUrl?: string | null;
  fileId?: string | null;
  badge?: string;
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
  overlayOpacity?: number;
}

export interface HeroCarouselConfig {
  autoPlayIntervalSec?: number;
  bannerHeight?: 'compact' | 'medium' | 'tall';
  showArrows?: boolean;
  showDots?: boolean;
  slides?: HeroSlide[];
}

const HEIGHT_CLASSES: Record<'compact' | 'medium' | 'tall', string> = {
  compact: 'h-[280px] sm:h-[320px]',
  medium: 'h-[320px] sm:h-[380px]',
  tall: 'h-[380px] sm:h-[440px]',
};

interface HeroCarouselProps {
  sectionTitle: string;
  sectionSubtitle?: string | null;
  schoolName: string;
  schoolSlogan?: string | null;
  tenantSlug: string;
  allowRegister: boolean;
  config: HeroCarouselConfig;
}

export function HeroCarousel({
  sectionTitle,
  sectionSubtitle,
  schoolName,
  schoolSlogan,
  tenantSlug,
  allowRegister,
  config,
}: HeroCarouselProps) {
  const configuredSlides = Array.isArray(config.slides) ? config.slides : [];
  const slides: HeroSlide[] =
    configuredSlides.length > 0
      ? configuredSlides
      : [
          {
            id: 'default-hero',
            badge: `Portal Institucional · ${tenantSlug}`,
            title: sectionTitle || schoolName,
            subtitle:
              sectionSubtitle ||
              schoolSlogan ||
              'Formación integral orientada a la excelencia académica y valoración por desempeño.',
            ctaLabel: 'Acceder a la Plataforma 5D',
            ctaHref: '/login',
            overlayOpacity: 0.35,
          },
        ];

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const intervalMs = Math.max(2, Math.min(30, Number(config.autoPlayIntervalSec) || 5)) * 1000;
  const heightClass = HEIGHT_CLASSES[config.bannerHeight ?? 'compact'] ?? HEIGHT_CLASSES.compact;
  const showArrows = config.showArrows !== false && slides.length > 1;
  const showDots = config.showDots !== false && slides.length > 1;

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, slides.length]);

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [slides.length, paused, intervalMs]);

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  }

  return (
    <section
      id="inicio"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`relative w-full overflow-hidden text-white ${heightClass}`}
      style={{
        background: `linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-secondary) 100%)`,
      }}
    >
      {slides.map((slide, idx) => {
        const isActive = idx === activeIndex;
        const opacity = Math.max(0.15, Math.min(0.85, Number(slide.overlayOpacity ?? 0.45)));

        return (
          <div
            key={slide.id || idx}
            aria-hidden={!isActive}
            className={`absolute inset-0 transition-opacity duration-700 ease-in-out ${
              isActive ? 'z-10 opacity-100' : 'pointer-events-none z-0 opacity-0'
            }`}
          >
            {slide.imageUrl ? (
              <img
                src={slide.imageUrl}
                alt={slide.title || schoolName}
                className="absolute inset-0 h-full w-full object-cover object-center"
              />
            ) : (
              <div
                className="absolute inset-0 h-full w-full"
                style={{
                  background: `linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-secondary) 100%)`,
                }}
              />
            )}

            {/* Capa de contraste para garantizar legibilidad del texto sobre cualquier fotografía */}
            <div
              className="absolute inset-0"
              style={{
                background: `linear-gradient(90deg, rgba(15, 23, 42, ${Math.min(0.85, opacity + 0.15)}) 0%, rgba(15, 23, 42, ${opacity}) 55%, rgba(15, 23, 42, ${Math.max(0.15, opacity - 0.15)}) 100%)`,
              }}
            />

            <div className="relative z-10 mx-auto flex h-full max-w-6xl flex-col justify-center px-6 sm:px-10">
              {slide.badge && (
                <span className="inline-flex w-fit rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider backdrop-blur-sm">
                  {slide.badge}
                </span>
              )}
              {slide.title && (
                <h1 className="mt-2.5 max-w-2xl text-2xl font-extrabold leading-tight tracking-tight drop-shadow sm:text-4xl">
                  {slide.title}
                </h1>
              )}
              {slide.subtitle && (
                <p className="mt-2.5 max-w-xl text-sm text-white/90 drop-shadow sm:text-base">
                  {slide.subtitle}
                </p>
              )}

              <div className="mt-5 flex flex-wrap gap-3">
                {slide.ctaLabel && slide.ctaHref ? (
                  slide.ctaHref.startsWith('#') || slide.ctaHref.startsWith('http') ? (
                    <a
                      href={slide.ctaHref}
                      className="rounded-lg bg-white px-4 py-2 text-xs font-bold shadow transition hover:bg-slate-100 sm:text-sm"
                      style={{ color: 'var(--brand-primary)' }}
                    >
                      {slide.ctaLabel}
                    </a>
                  ) : (
                    <Link
                      href={slide.ctaHref}
                      className="rounded-lg bg-white px-4 py-2 text-xs font-bold shadow transition hover:bg-slate-100 sm:text-sm"
                      style={{ color: 'var(--brand-primary)' }}
                    >
                      {slide.ctaLabel}
                    </Link>
                  )
                ) : null}

                {configuredSlides.length === 0 && allowRegister && (
                  <Link
                    href="/inscripciones"
                    className="rounded-lg border border-white/40 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20 sm:text-sm"
                  >
                    Inscripciones y Registro en línea
                  </Link>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {/* Flechas de navegación */}
      {showArrows && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Imagen anterior"
            className="absolute left-3 top-1/2 z-20 -translate-y-1/2 rounded-full bg-slate-950/45 p-2 text-white backdrop-blur-sm transition hover:bg-slate-950/70"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Siguiente imagen"
            className="absolute right-3 top-1/2 z-20 -translate-y-1/2 rounded-full bg-slate-950/45 p-2 text-white backdrop-blur-sm transition hover:bg-slate-950/70"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Indicadores inferiores */}
      {showDots && (
        <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2">
          {slides.map((s, idx) => (
            <button
              key={s.id || idx}
              type="button"
              aria-label={`Ir a imagen ${idx + 1}`}
              onClick={() => setActiveIndex(idx)}
              className={`h-2 rounded-full transition-all ${
                idx === activeIndex ? 'w-7 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
