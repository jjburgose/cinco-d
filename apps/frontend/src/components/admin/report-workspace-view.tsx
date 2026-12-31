'use client';

import {
  Blocks,
  Building2,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Info,
  Settings,
  Star,
} from 'lucide-react';
import type { DocumentKindCode } from '@cincod/shared-types';
import { DocumentsPdfManager } from '@/components/documents/documents-pdf-manager';
import type { TenantReportItem } from './tenant-reports-config-manager';

interface ReportWorkspaceViewProps {
  token: string;
  schoolName?: string;
  report: TenantReportItem;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onNavigateToInstitution?: () => void;
  onNavigateToReportsConfig?: () => void;
  onOpenCertificateEditor?: (code?: string) => void;
}

export function ReportWorkspaceView({
  token,
  schoolName,
  report,
  isFavorite = false,
  onToggleFavorite,
  onNavigateToInstitution,
  onNavigateToReportsConfig,
  onOpenCertificateEditor,
}: ReportWorkspaceViewProps) {
  return (
    <div className="space-y-5">
      {/* Cabecera unificada del informe: SIEMPRE muestra descripción del sistema + descripción propia del colegio */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700">
                {report.categoryLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold text-blue-800">
                <Blocks className="h-3 w-3" />
                {report.moduleName}
              </span>
              {report.isImplemented ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" />
                  Generador PDF activo
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                  <Clock className="h-3 w-3" />
                  En hoja de ruta (Ejemplo)
                </span>
              )}
            </div>

            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <FileSpreadsheet className="h-5 w-5 text-blue-700" />
              {report.name}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onToggleFavorite && (
              <button
                type="button"
                onClick={onToggleFavorite}
                aria-pressed={isFavorite}
                title={
                  isFavorite
                    ? 'Quitar este informe de favoritos'
                    : 'Marcar este informe como favorito'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  isFavorite
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50/70 hover:text-amber-900'
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    isFavorite ? 'fill-amber-400 text-amber-500' : 'text-slate-400'
                  }`}
                />
                {isFavorite ? 'En favoritos' : 'Marcar favorito'}
              </button>
            )}

            {onNavigateToReportsConfig && (
              <button
                type="button"
                onClick={onNavigateToReportsConfig}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Settings className="h-3.5 w-3.5" />
                Configurar informe
              </button>
            )}
          </div>
        </div>

        {/* Ambas descripciones visibles */}
        <div
          className={`mt-4 grid gap-3 ${
            report.customDescription ? 'md:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700">
            <p className="flex items-center gap-1.5 font-bold text-slate-800">
              <Info className="h-3.5 w-3.5 text-blue-600" />
              Descripción del sistema
            </p>
            <p className="mt-1 leading-relaxed">{report.systemDescription}</p>
          </div>

          {report.customDescription && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950">
              <p className="flex items-center gap-1.5 font-bold text-indigo-900">
                <Building2 className="h-3.5 w-3.5 text-indigo-700" />
                Descripción de la institución
              </p>
              <p className="mt-1 leading-relaxed">{report.customDescription}</p>
            </div>
          )}
        </div>
      </div>

      {/* Generador real o tarjeta de informe en hoja de ruta */}
      {report.isImplemented && report.targetTab && report.documentKind ? (
        <DocumentsPdfManager
          token={token}
          schoolName={schoolName}
          roleMode="ADMIN"
          singleView
          hideHeader
          initialTab={report.targetTab}
          initialDocumentKind={report.documentKind as DocumentKindCode}
          initialCertificateCode={report.certificateTemplateCode ?? null}
          onNavigateToInstitution={onNavigateToInstitution}
          onOpenCertificateEditor={onOpenCertificateEditor}
        />
      ) : (
        <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/50 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <Clock className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-bold text-slate-900">
            Informe disponible para programación futura
          </h2>
          <p className="mx-auto mt-1.5 max-w-xl text-xs leading-relaxed text-slate-600">
            Este informe (<code>{report.code}</code>) ya forma parte del catálogo global vinculado
            al módulo <strong>{report.moduleName}</strong>, respeta su habilitación por plan desde
            SuperAdmin, su activación local y la descripción personalizada del colegio. Su motor de
            generación se implementará en la siguiente fase.
          </p>
        </div>
      )}
    </div>
  );
}
