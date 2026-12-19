'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type { HeroCarouselConfig, HeroSlide } from '@/components/landing/hero-carousel';
import { FormField, fieldInputClass, type FieldErrors } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { SearchableSelect } from '@/components/ui/searchable-select';

interface HeroBannerAdminEditorProps {
  token: string;
  initialConfig: HeroCarouselConfig;
  onSaved: () => Promise<void> | void;
}

export function HeroBannerAdminEditor({
  token,
  initialConfig,
  onSaved,
}: HeroBannerAdminEditorProps) {
  const toast = useToast();
  const [innerTab, setInnerTab] = useState<'SLIDES' | 'SETTINGS'>('SLIDES');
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
  const [errors, setErrors] = useState<FieldErrors>({});
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const lastSyncedJsonRef = useRef<string>(JSON.stringify(initialConfig ?? {}));

  useEffect(() => {
    const incomingJson = JSON.stringify(initialConfig ?? {});
    if (incomingJson === lastSyncedJsonRef.current) {
      return;
    }
    lastSyncedJsonRef.current = incomingJson;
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
      const nextSlides = [...slides, ...createdSlides];
      setSlides(nextSlides);

      // Persistir inmediatamente en HERO.configJson para que las imágenes cargadas nunca se pierdan
      const nextConfig: HeroCarouselConfig = {
        autoPlayIntervalSec: Math.max(2, Math.min(30, Number(autoPlayIntervalSec) || 5)),
        bannerHeight,
        showArrows,
        showDots,
        slides: nextSlides,
      };
      lastSyncedJsonRef.current = JSON.stringify(nextConfig);
      await apiFetch('/api/admin/landing/modules/HERO', {
        method: 'PATCH',
        token,
        body: { configJson: nextConfig },
      });
      await onSaved();

      toast.success(
        `${createdSlides.length} imagen(es) cargada(s) y guardada(s)`,
        'Ahora puedes personalizar los textos sobre cada imagen y pulsar "Guardar Banner".',
      );
      e.target.value = '';
    } catch (err) {
      toast.error(
        'Error al subir imágenes',
        err instanceof Error ? err.message : 'Verifica que los archivos sean PNG, JPEG o WEBP.',
      );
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
      toast.info('Imagen reemplazada', 'Recuerda pulsar "Guardar Banner" para aplicar el cambio.');
      e.target.value = '';
    } catch (err) {
      toast.error(
        'Error al reemplazar imagen',
        err instanceof Error ? err.message : 'Archivo no válido.',
      );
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
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy[`slide_${id}_title`];
      return copy;
    });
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
    const nextErrors: FieldErrors = {};
    if (autoPlayIntervalSec < 2 || autoPlayIntervalSec > 30) {
      nextErrors.autoPlayIntervalSec = 'El tiempo de cambio debe estar entre 2 y 30 segundos.';
    }
    for (const s of slides) {
      if (!s.title || s.title.trim().length < 2) {
        nextErrors[`slide_${s.id}_title`] = 'Ingresa un título de al menos 2 caracteres.';
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (nextErrors.autoPlayIntervalSec) setInnerTab('SETTINGS');
      else setInnerTab('SLIDES');
      toast.warning('Revisa los campos marcados', 'Hay errores de validación en el banner.');
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const configJson: HeroCarouselConfig = {
        autoPlayIntervalSec: Number(autoPlayIntervalSec),
        bannerHeight,
        showArrows,
        showDots,
        slides,
      };
      lastSyncedJsonRef.current = JSON.stringify(configJson);
      await apiFetch('/api/admin/landing/modules/HERO', {
        method: 'PATCH',
        token,
        body: { configJson },
      });
      await onSaved();
      toast.success('Banner guardado', 'El carrusel multi-imagen ya está visible en el portal público.');
    } catch (err) {
      toast.error(
        'No se pudo guardar el banner',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    } finally {
      setSaving(false);
    }
  }

  const hasSettingsError = Boolean(errors.autoPlayIntervalSec);
  const hasSlidesError = Object.keys(errors).some((k) => k.startsWith('slide_'));

  return (
    <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Banner Principal y Carrusel Multi-Imagen (HERO)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Administra imágenes rotativas, textos superpuestos y temporizador de cambio automático.
          </p>
        </div>

        <button
          type="button"
          disabled={saving || uploading}
          onClick={handleSave}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        >
          <Save className="h-4 w-4" />
          {saving ? 'Guardando...' : 'Guardar Banner'}
        </button>
      </div>

      <FormTabs
        activeTab={innerTab}
        onChange={(id) => setInnerTab(id as 'SLIDES' | 'SETTINGS')}
        tabs={[
          {
            id: 'SLIDES',
            label: 'Diapositivas e Imágenes',
            icon: ImageIcon,
            badgeCount: slides.length,
            hasError: hasSlidesError,
          },
          {
            id: 'SETTINGS',
            label: 'Tiempo, Altura y Controles',
            icon: SlidersHorizontal,
            hasError: hasSettingsError,
          },
        ]}
      />

      {innerTab === 'SETTINGS' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="Tiempo de cambio automático (segundos)"
            required
            error={errors.autoPlayIntervalSec}
            hint="Rango permitido: 2 a 30 segundos."
          >
            <input
              type="number"
              min={2}
              max={30}
              value={autoPlayIntervalSec}
              onChange={(e) => {
                setAutoPlayIntervalSec(Number(e.target.value));
                setErrors((p) => ({ ...p, autoPlayIntervalSec: '' }));
              }}
              className={fieldInputClass(Boolean(errors.autoPlayIntervalSec))}
            />
          </FormField>

          <FormField label="Altura del banner">
            <SearchableSelect
              value={bannerHeight}
              onChange={(e) => setBannerHeight(e.target.value as 'compact' | 'medium' | 'tall')}
              className={fieldInputClass(false)}
            >
              <option value="compact">Compacto (280–320 px)</option>
              <option value="medium">Mediano (320–380 px)</option>
              <option value="tall">Amplio (380–440 px)</option>
            </SearchableSelect>
          </FormField>

          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={showArrows}
              onChange={(e) => setShowArrows(e.target.checked)}
            />
            Mostrar flechas laterales de navegación
          </label>

          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={showDots}
              onChange={(e) => setShowDots(e.target.checked)}
            />
            Mostrar puntos indicadores inferiores
          </label>
        </div>
      )}

      {innerTab === 'SLIDES' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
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
          </div>

          {slides.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              Aún no has agregado diapositivas. Sube una o varias imágenes para activar el carrusel.
            </div>
          ) : (
            <div className="space-y-4">
              {slides.map((slide, idx) => (
                <div
                  key={slide.id}
                  className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[220px_1fr]"
                >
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

                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Etiqueta superior" icon={Type}>
                      <input
                        placeholder="Ej. Admisiones 2026"
                        value={slide.badge ?? ''}
                        onChange={(e) => updateSlide(slide.id, { badge: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField
                      label="Título sobre el banner"
                      required
                      icon={Type}
                      error={errors[`slide_${slide.id}_title`]}
                    >
                      <input
                        placeholder="Título principal"
                        value={slide.title}
                        onChange={(e) => updateSlide(slide.id, { title: e.target.value })}
                        className={fieldInputClass(Boolean(errors[`slide_${slide.id}_title`]))}
                      />
                    </FormField>

                    <FormField label="Subtítulo o mensaje descriptivo" className="sm:col-span-2">
                      <textarea
                        rows={2}
                        placeholder="Texto descriptivo sobre la imagen..."
                        value={slide.subtitle ?? ''}
                        onChange={(e) => updateSlide(slide.id, { subtitle: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField label="Texto del botón (opcional)">
                      <input
                        placeholder="Ej. Conocer más"
                        value={slide.ctaLabel ?? ''}
                        onChange={(e) => updateSlide(slide.id, { ctaLabel: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <FormField label="Enlace del botón" icon={Link2}>
                      <input
                        placeholder="/login, #acerca, /registro"
                        value={slide.ctaHref ?? ''}
                        onChange={(e) => updateSlide(slide.id, { ctaHref: e.target.value })}
                        className={fieldInputClass(false)}
                      />
                    </FormField>

                    <label className="flex items-center gap-3 text-xs text-slate-600 sm:col-span-2">
                      <span className="shrink-0 font-medium">
                        Oscurecimiento ({Math.round((slide.overlayOpacity ?? 0.45) * 100)}%):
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
      )}
    </div>
  );
}
