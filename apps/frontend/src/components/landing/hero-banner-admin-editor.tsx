'use client';

import { useEffect, useState, type ChangeEvent } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Plus, Save, Trash2, Upload } from 'lucide-react';
import type { HeroCarouselConfig, HeroSlide } from '@/components/landing/hero-carousel';
import { apiFetch } from '@/lib/api';

interface HeroBannerAdminEditorProps {
  token: string;
  initialConfig: HeroCarouselConfig;
  onSaved: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}

export function HeroBannerAdminEditor({
  token,
  initialConfig,
  onSaved,
  onError,
}: HeroBannerAdminEditorProps) {
  const [autoPlayIntervalSec, setAutoPlayIntervalSec] = useState<number>(
    Number(initialConfig.autoPlayIntervalSec) || 5,
  );
  const [bannerHeight, setBannerHeight] = useState<'compact' | 'medium' | 'tall'>(
    initialConfig.bannerHeight ?? 'compact',
  );
  const [showArrows, setShowArrows] = useState<boolean>(initialConfig.showArrows !== false);
  const [showDots, setShowDots] = useState<boolean>(initialConfig.showDots !== false);
  const [slides, setSlides] = useState<HeroSlide[]>(
    Array.isArray(initialConfig.slides) ? initialConfig.slides : [],
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAutoPlayIntervalSec(Number(initialConfig.autoPlayIntervalSec) || 5);
    setBannerHeight(initialConfig.bannerHeight ?? 'compact');
    setShowArrows(initialConfig.showArrows !== false);
    setShowDots(initialConfig.showDots !== false);
    setSlides(Array.isArray(initialConfig.slides) ? initialConfig.slides : []);
  }, [initialConfig]);

  async function uploadSingleImage(file: File): Promise<{ id: string; publicUrl: string }> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiFetch<{ id: string; publicUrl: string | null }>(
      '/api/admin/files/upload?category=landing&visibility=PUBLIC',
      {
        method: 'POST',
        token,
        body: formData,
        isFormData: true,
      },
    );
    return {
      id: res.id,
      publicUrl: res.publicUrl || `/api/public/assets/${res.id}`,
    };
  }

  async function handleMultipleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const createdSlides: HeroSlide[] = [];
      for (const file of Array.from(files)) {
        const uploaded = await uploadSingleImage(file);
        createdSlides.push({
          id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          fileId: uploaded.id,
          imageUrl: uploaded.publicUrl,
          badge: 'Bienvenidos',
          title: 'Excelencia Académica 5D',
          subtitle: 'Texto configurable sobre esta imagen desde el panel de administración.',
          ctaLabel: 'Conocer más',
          ctaHref: '#acerca',
          overlayOpacity: 0.45,
        });
      }
      setSlides((prev) => [...prev, ...createdSlides]);
      e.target.value = '';
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error subiendo imágenes del banner.');
    } finally {
      setUploading(false);
    }
  }

  async function handleReplaceSlideImage(slideId: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await uploadSingleImage(file);
      setSlides((prev) =>
        prev.map((s) =>
          s.id === slideId ? { ...s, fileId: uploaded.id, imageUrl: uploaded.publicUrl } : s,
        ),
      );
      e.target.value = '';
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error reemplazando la imagen.');
    } finally {
      setUploading(false);
    }
  }

  function addBlankSlide() {
    setSlides((prev) => [
      ...prev,
      {
        id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        imageUrl: '',
        badge: 'Institucional',
        title: 'Título sobre el banner',
        subtitle: 'Subtítulo o mensaje destacado para la comunidad educativa.',
        ctaLabel: 'Iniciar sesión',
        ctaHref: '/login',
        overlayOpacity: 0.45,
      },
    ]);
  }

  function updateSlide(id: string, patch: Partial<HeroSlide>) {
    setSlides((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  function moveSlide(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= slides.length) return;
    setSlides((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function removeSlide(id: string) {
    setSlides((prev) => prev.filter((s) => s.id !== id));
  }

  async function handleSave() {
    setSaving(true);
    try {
      const configJson: HeroCarouselConfig = {
        autoPlayIntervalSec: Math.max(2, Math.min(30, Number(autoPlayIntervalSec) || 5)),
        bannerHeight,
        showArrows,
        showDots,
        slides,
      };
      await apiFetch('/api/admin/landing/modules/HERO', {
        method: 'PATCH',
        token,
        body: { configJson },
      });
      await onSaved('Banner principal y carrusel de imágenes actualizados en vivo.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error guardando configuración del banner.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Banner Principal y Carrusel Multi-Imagen (HERO)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Sube una o varias imágenes (PNG, JPEG, WEBP), define el tiempo de cambio automático y
            personaliza el texto que aparece sobre cada imagen.
          </p>
        </div>

        <button
          type="button"
          disabled={saving || uploading}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        >
          <Save className="h-4 w-4" />
          {saving ? 'Guardando...' : 'Guardar Banner'}
        </button>
      </div>

      {/* Controles globales del carrusel */}
      <div className="mt-5 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4">
        <label className="text-xs font-semibold text-slate-700">
          Tiempo de cambio (segundos)
          <input
            type="number"
            min={2}
            max={30}
            value={autoPlayIntervalSec}
            onChange={(e) => setAutoPlayIntervalSec(Number(e.target.value))}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal"
          />
        </label>

        <label className="text-xs font-semibold text-slate-700">
          Altura del banner
          <select
            value={bannerHeight}
            onChange={(e) => setBannerHeight(e.target.value as 'compact' | 'medium' | 'tall')}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-normal"
          >
            <option value="compact">Compacto (280–320 px)</option>
            <option value="medium">Mediano (320–380 px)</option>
            <option value="tall">Amplio (380–440 px)</option>
          </select>
        </label>

        <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={showArrows}
            onChange={(e) => setShowArrows(e.target.checked)}
          />
          Mostrar flechas laterales
        </label>

        <label className="flex items-center gap-2 self-end pb-1.5 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={showDots}
            onChange={(e) => setShowDots(e.target.checked)}
          />
          Mostrar indicadores inferiores
        </label>
      </div>

      {/* Botones para agregar imágenes */}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-400 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100">
          <ImagePlus className="h-4 w-4 text-blue-600" />
          {uploading ? 'Subiendo imágenes...' : 'Subir una o varias imágenes'}
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            disabled={uploading}
            onChange={handleMultipleImageUpload}
            className="hidden"
          />
        </label>

        <button
          type="button"
          onClick={addBlankSlide}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-4 w-4" />
          Agregar diapositiva de texto/color
        </button>

        <span className="text-xs text-slate-500">
          {slides.length === 0
            ? 'Sin imágenes personalizadas (se usa el degradado institucional por defecto).'
            : `${slides.length} diapositiva(s) configurada(s). Recuerda hacer clic en "Guardar Banner".`}
        </span>
      </div>

      {/* Lista editable de diapositivas */}
      {slides.length > 0 && (
        <div className="mt-5 space-y-4">
          {slides.map((slide, idx) => (
            <div
              key={slide.id}
              className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[220px_1fr]"
            >
              {/* Vista previa compacta con texto superpuesto */}
              <div className="space-y-2">
                <div
                  className="relative h-32 w-full overflow-hidden rounded-lg text-white"
                  style={{
                    background: `linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-secondary) 100%)`,
                  }}
                >
                  {slide.imageUrl && (
                    <img
                      src={slide.imageUrl}
                      alt={slide.title}
                      className="h-full w-full object-cover"
                    />
                  )}
                  <div
                    className="absolute inset-0 flex flex-col justify-end p-2.5"
                    style={{
                      backgroundColor: `rgba(15, 23, 42, ${slide.overlayOpacity ?? 0.45})`,
                    }}
                  >
                    <p className="truncate text-[10px] font-semibold uppercase opacity-90">
                      {slide.badge || `Diapositiva ${idx + 1}`}
                    </p>
                    <p className="truncate text-xs font-bold">{slide.title || '(Sin título)'}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                    <Upload className="h-3 w-3" />
                    Cambiar foto
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleReplaceSlideImage(slide.id, e)}
                      className="hidden"
                    />
                  </label>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSlide(idx, -1)}
                      className="rounded border border-slate-300 bg-white p-1 text-slate-600 disabled:opacity-30"
                      title="Subir"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === slides.length - 1}
                      onClick={() => moveSlide(idx, 1)}
                      className="rounded border border-slate-300 bg-white p-1 text-slate-600 disabled:opacity-30"
                      title="Bajar"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSlide(slide.id)}
                      className="rounded border border-red-200 bg-red-50 p-1 text-red-600 hover:bg-red-100"
                      title="Eliminar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Campos de texto sobre la imagen */}
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  placeholder="Etiqueta superior (ej. Admisiones 2026)"
                  value={slide.badge ?? ''}
                  onChange={(e) => updateSlide(slide.id, { badge: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  placeholder="Título principal sobre el banner"
                  value={slide.title}
                  onChange={(e) => updateSlide(slide.id, { title: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                />
                <textarea
                  rows={2}
                  placeholder="Subtítulo o texto descriptivo sobre la imagen..."
                  value={slide.subtitle ?? ''}
                  onChange={(e) => updateSlide(slide.id, { subtitle: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:col-span-2"
                />
                <input
                  placeholder="Texto del botón (opcional, ej. Conocer más)"
                  value={slide.ctaLabel ?? ''}
                  onChange={(e) => updateSlide(slide.id, { ctaLabel: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <input
                  placeholder="Enlace del botón (ej. /login, #acerca, /registro)"
                  value={slide.ctaHref ?? ''}
                  onChange={(e) => updateSlide(slide.id, { ctaHref: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <label className="flex items-center gap-3 text-xs text-slate-600 sm:col-span-2">
                  <span className="shrink-0 font-medium">
                    Oscurecimiento sobre imagen ({Math.round((slide.overlayOpacity ?? 0.45) * 100)}%):
                  </span>
                  <input
                    type="range"
                    min={0.15}
                    max={0.8}
                    step={0.05}
                    value={slide.overlayOpacity ?? 0.45}
                    onChange={(e) =>
                      updateSlide(slide.id, { overlayOpacity: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
