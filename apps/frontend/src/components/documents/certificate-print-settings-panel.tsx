'use client';

import {
  Loader2,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DEFAULT_CERTIFICATE_PRINT_LAYOUT,
  type CertificateMarginPreset,
  type CertificatePrintLayoutSettings,
  type CertificateSignatureAnchor,
  type PdfPageFormatCode,
} from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';

export interface CertificatePrintSettingsPanelProps {
  value: CertificatePrintLayoutSettings;
  onChange: (next: CertificatePrintLayoutSettings) => void;
  pageFormat?: 'INHERIT' | PdfPageFormatCode;
  onPageFormatChange?: (next: 'INHERIT' | PdfPageFormatCode) => void;
  onReset?: () => void;
  onApplyPreview?: () => void;
  applyingPreview?: boolean;
  onSaveToTemplate?: () => void;
  savingToTemplate?: boolean;
  saveLabel?: string;
  compact?: boolean;
  disabled?: boolean;
  showHeader?: boolean;
}

const COMPACT_PRESET: CertificatePrintLayoutSettings = {
  fitToOnePage: true,
  marginPreset: 'NARROW',
  scalePct: 100,
  fontSizePx: 10.5,
  lineHeight: 1.25,
  paragraphGapPx: 4,
  tableCellPaddingY: 2,
  signatureTopGapPx: 8,
  framePaddingPx: 8,
  signatureAnchor: 'FLOW',
};

const STANDARD_PRESET: CertificatePrintLayoutSettings = {
  ...DEFAULT_CERTIFICATE_PRINT_LAYOUT,
};

const SPACIOUS_PRESET: CertificatePrintLayoutSettings = {
  fitToOnePage: true,
  marginPreset: 'NORMAL',
  scalePct: 100,
  fontSizePx: 12,
  lineHeight: 1.55,
  paragraphGapPx: 10,
  tableCellPaddingY: 5,
  signatureTopGapPx: 18,
  framePaddingPx: 15,
  signatureAnchor: 'BOTTOM',
};

function isSameLayout(
  a: CertificatePrintLayoutSettings,
  b: CertificatePrintLayoutSettings,
): boolean {
  return (
    a.fitToOnePage === b.fitToOnePage &&
    a.marginPreset === b.marginPreset &&
    a.scalePct === b.scalePct &&
    Math.abs(a.fontSizePx - b.fontSizePx) < 0.01 &&
    Math.abs(a.lineHeight - b.lineHeight) < 0.01 &&
    a.paragraphGapPx === b.paragraphGapPx &&
    a.tableCellPaddingY === b.tableCellPaddingY &&
    a.signatureTopGapPx === b.signatureTopGapPx &&
    a.framePaddingPx === b.framePaddingPx &&
    a.signatureAnchor === b.signatureAnchor
  );
}

export function CertificatePrintSettingsPanel({
  value,
  onChange,
  pageFormat,
  onPageFormatChange,
  onReset,
  onApplyPreview,
  applyingPreview = false,
  onSaveToTemplate,
  savingToTemplate = false,
  saveLabel = 'Guardar en plantilla',
  compact = false,
  disabled = false,
  showHeader = true,
}: CertificatePrintSettingsPanelProps) {
  const patch = (partial: Partial<CertificatePrintLayoutSettings>) => {
    onChange({ ...value, ...partial });
  };

  const handleReset = () => {
    if (onReset) {
      onReset();
    } else {
      onChange({ ...DEFAULT_CERTIFICATE_PRINT_LAYOUT });
      if (onPageFormatChange) onPageFormatChange('LETTER');
    }
  };

  const isCompactPreset = isSameLayout(value, COMPACT_PRESET);
  const isStandardPreset = isSameLayout(value, STANDARD_PRESET);
  const isSpaciousPreset = isSameLayout(value, SPACIOUS_PRESET);

  return (
    <div
      className={
        compact
          ? 'space-y-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3.5'
          : 'space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm'
      }
    >
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
              <Printer className="h-4 w-4 text-blue-700" />
              Ajustes de Impresión, Escala y Espacios del Certificado
            </h4>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Controla el auto-ajuste a 1 hoja, márgenes, posición de la firma y espacios internos
              para evitar saltos de página o cortes del marco doble.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
              Atajo:
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...COMPACT_PRESET })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                isCompactPreset
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title="Reduce letra, interlineado, filas y márgenes para condensar contenido extenso"
            >
              <Minimize2 className="h-3 w-3" />
              Compacto
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...STANDARD_PRESET })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                isStandardPreset
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title="Valores equilibrados predeterminados del sistema"
            >
              <SlidersHorizontal className="h-3 w-3" />
              Estándar
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...SPACIOUS_PRESET })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                isSpaciousPreset
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title="Más aire entre párrafos y tipografía más amplia para constancias breves"
            >
              <Maximize2 className="h-3 w-3" />
              Amplio
            </button>
          </div>
        </div>
      )}

      {/* Fila 1: Página, ajuste automático, márgenes y anclaje de firmas */}
      <div
        className={`grid gap-3 ${
          onPageFormatChange ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
        }`}
      >
        <FormField label="Ajuste a Página">
          <SearchableSelect
            searchable={false}
            disabled={disabled}
            value={value.fitToOnePage ? 'ONE_PAGE' : 'MULTIPAGE'}
            onChange={(e) => patch({ fitToOnePage: e.target.value === 'ONE_PAGE' })}
            className={fieldInputClass(false)}
          >
            <option value="ONE_PAGE">Auto-ajustar a 1 página (recomendado)</option>
            <option value="MULTIPAGE">Flujo libre (permitir varias páginas)</option>
          </SearchableSelect>
        </FormField>

        {onPageFormatChange && (
          <FormField label="Tamaño de Hoja">
            <SearchableSelect
              searchable={false}
              disabled={disabled}
              value={pageFormat ?? 'LETTER'}
              onChange={(e) =>
                onPageFormatChange(e.target.value as 'INHERIT' | PdfPageFormatCode)
              }
              className={fieldInputClass(false)}
            >
              <option value="LETTER">Carta (Letter)</option>
              <option value="LEGAL">Oficio (Legal)</option>
              <option value="A4">A4</option>
              <option value="INHERIT">Heredar del colegio</option>
            </SearchableSelect>
          </FormField>
        )}

        <FormField label="Márgenes de Impresión">
          <SearchableSelect
            searchable={false}
            disabled={disabled}
            value={value.marginPreset}
            onChange={(e) =>
              patch({ marginPreset: e.target.value as CertificateMarginPreset })
            }
            className={fieldInputClass(false)}
          >
            <option value="NARROW">Estrecho (6 mm)</option>
            <option value="NORMAL">Normal (10 mm)</option>
            <option value="WIDE">Amplio (14 mm)</option>
          </SearchableSelect>
        </FormField>

        <FormField
          label="Posición de Firma y QR"
          hint={
            !value.fitToOnePage
              ? 'En flujo multipágina la firma siempre va pegada al contenido.'
              : undefined
          }
        >
          <SearchableSelect
            searchable={false}
            disabled={disabled || !value.fitToOnePage}
            value={value.fitToOnePage ? value.signatureAnchor : 'FLOW'}
            onChange={(e) =>
              patch({ signatureAnchor: e.target.value as CertificateSignatureAnchor })
            }
            className={fieldInputClass(false)}
          >
            <option value="BOTTOM">Al pie de la hoja (marco completo)</option>
            <option value="FLOW">Pegada al contenido (reduce espacios)</option>
          </SearchableSelect>
        </FormField>
      </div>

      {/* Fila 2: Sliders finos de escala y reducción manual de espacios */}
      <div className="grid gap-3 rounded-xl border border-slate-200/80 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Escala manual</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.scalePct}%
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={70}
            max={100}
            step={1}
            value={value.scalePct}
            onChange={(e) => patch({ scalePct: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>70%</span>
            <span>100%</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Tamaño de letra</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.fontSizePx.toFixed(1)} px
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={9}
            max={14}
            step={0.5}
            value={value.fontSizePx}
            onChange={(e) => patch({ fontSizePx: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>9 px</span>
            <span>14 px</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Interlineado</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.lineHeight.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={1.1}
            max={1.8}
            step={0.05}
            value={value.lineHeight}
            onChange={(e) => patch({ lineHeight: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>1.10</span>
            <span>1.80</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Espacio párrafos</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.paragraphGapPx} px
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={2}
            max={18}
            step={1}
            value={value.paragraphGapPx}
            onChange={(e) => patch({ paragraphGapPx: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>2 px</span>
            <span>18 px</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Alto filas (tablas)</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.tableCellPaddingY} px
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={2}
            max={10}
            step={1}
            value={value.tableCellPaddingY}
            onChange={(e) => patch({ tableCellPaddingY: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>2 px</span>
            <span>10 px</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Espacio antes firma</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.signatureTopGapPx} px
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={4}
            max={48}
            step={2}
            value={value.signatureTopGapPx}
            onChange={(e) => patch({ signatureTopGapPx: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>4 px</span>
            <span>48 px</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-700">Relleno del marco</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-slate-800">
              {value.framePaddingPx} px
            </span>
          </div>
          <input
            type="range"
            disabled={disabled}
            min={6}
            max={24}
            step={1}
            value={value.framePaddingPx}
            onChange={(e) => patch({ framePaddingPx: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-blue-700"
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>6 px</span>
            <span>24 px</span>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-end gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restablecer
          </button>

          {onApplyPreview && (
            <button
              type="button"
              disabled={disabled || applyingPreview}
              onClick={onApplyPreview}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${applyingPreview ? 'animate-spin' : ''}`}
              />
              Aplicar al PDF
            </button>
          )}

          {onSaveToTemplate && (
            <button
              type="button"
              disabled={disabled || savingToTemplate}
              onClick={onSaveToTemplate}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {savingToTemplate ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {saveLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
