'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Copy,
  FileCheck2,
  Fingerprint,
  GraduationCap,
  Loader2,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  UserCheck,
} from 'lucide-react';
import { useBrand } from '@/components/branding/brand-provider';
import { PUBLIC_VERIFY_TOUR } from '@/components/help-tour/tours/public-tours';
import { PublicShell } from '@/components/landing/public-shell';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { PublicDocumentVerificationResponse } from './types';

interface PublicDocumentVerifierProps {
  initialCode?: string;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-CO', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PublicDocumentVerifier({ initialCode }: PublicDocumentVerifierProps) {
  const router = useRouter();
  const toast = useToast();
  const { bootstrap, isLoading: brandLoading } = useBrand();

  const [codeInput, setCodeInput] = useState((initialCode ?? '').trim().toUpperCase());
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PublicDocumentVerificationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runVerification = useCallback(async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) {
      setResult(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<PublicDocumentVerificationResponse>(
        `/api/public/verify-document/${encodeURIComponent(clean)}`,
      );
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'No fue posible consultar el servicio de verificación.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode && initialCode.trim().length > 0 && bootstrap) {
      void runVerification(initialCode);
    }
  }, [initialCode, bootstrap, runVerification]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = codeInput.trim().toUpperCase();
    if (clean.length < 6) {
      toast.warning(
        'Código incompleto',
        'Ingresa el código de verificación impreso junto al QR (ej. CD-2026-XXXXXXXXXX).',
      );
      return;
    }
    if (initialCode?.trim().toUpperCase() !== clean) {
      router.push(`/verificar/${encodeURIComponent(clean)}`);
    } else {
      await runVerification(clean);
    }
  }

  function handleCopy(text: string, label: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      toast.success('Copiado al portapapeles', label);
    }
  }

  if (brandLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-blue-700" />
      </div>
    );
  }

  return (
    <PublicShell
      helpTour={{
        scopeKey: `public:${bootstrap?.tenant.slug ?? 'default'}`,
        primaryTour: PUBLIC_VERIFY_TOUR,
        theme: 'brand',
      }}
    >
      {/* Cabecera White-Label */}
      <section
        className="py-12 text-white"
        style={{
          background:
            'linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-secondary) 100%)',
        }}
      >
        <div className="mx-auto max-w-4xl px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-white/80 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al inicio
          </Link>
          <h1 className="mt-3 flex items-center gap-2.5 text-2xl font-extrabold sm:text-3xl">
            <QrCode className="h-7 w-7" />
            Verificación de Autenticidad Documental (QR)
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-white/90">
            Valida en tiempo real la autenticidad, vigencia e integridad criptográfica (SHA-256) de
            boletines, certificados, constancias y fichas emitidas oficialmente por{' '}
            <strong>{bootstrap?.schoolConfig?.officialName ?? 'la institución'}</strong>.
          </p>
        </div>
      </section>

      {/* Buscador de código QR */}
      <section className="mx-auto max-w-4xl px-6 py-10">
        <form
          data-tour="verify-form"
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <label
            htmlFor="verify-code-input"
            className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700"
          >
            <Search className="h-3.5 w-3.5 text-blue-700" />
            Código de Verificación del Documento
          </label>
          <p className="mt-1 text-xs text-slate-500">
            Escanea el código QR impreso en el documento o digita el folio (ejemplo:{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
              CD-2026-A1B2C3D4E5
            </code>
            ).
          </p>

          <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
            <input
              id="verify-code-input"
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder="Ej. CD-2026-A1B2C3D4E5"
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              {loading ? 'Verificando...' : 'Verificar Autenticidad'}
            </button>
          </div>
        </form>

        {/* Estado de error de red */}
        {error && (
          <div className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="font-bold">Error al consultar el documento</p>
              <p className="mt-0.5 text-xs">{error}</p>
            </div>
          </div>
        )}

        {/* Resultado de verificación */}
        {result && !loading && (
          <div
            data-tour="verify-result"
            className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            {result.status === 'VALID' ? (
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-emerald-200 bg-emerald-50 px-6 py-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
                    <ShieldCheck className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                      Verificación Exitosa
                    </p>
                    <h2 className="text-lg font-extrabold text-emerald-950">
                      DOCUMENTO AUTÉNTICO Y VIGENTE
                    </h2>
                    <p className="text-xs text-emerald-800">
                      Emitido oficialmente por {result.institution.officialName}.
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white">
                  <CheckCircle2 className="h-4 w-4" />
                  {result.fileIntegrityVerified
                    ? 'Integridad SHA-256 Confirmada'
                    : 'Registro Válido'}
                </span>
              </div>
            ) : result.status === 'REVOKED' ? (
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-200 bg-amber-50 px-6 py-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-600 text-white shadow-sm">
                    <ShieldAlert className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-800">
                      Alerta de Vigencia
                    </p>
                    <h2 className="text-lg font-extrabold text-amber-950">
                      DOCUMENTO ANULADO / REVOCADO
                    </h2>
                    <p className="text-xs text-amber-900">
                      Este documento existió pero fue revocado el {formatDateTime(result.revokedAt)}
                      {result.revocationReason ? ` — Motivo: ${result.revocationReason}` : ''}.
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white">
                  SIN VALIDEZ VIGENTE
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-6 py-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600 text-white shadow-sm">
                    <ShieldX className="h-7 w-7" />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-red-700">
                      No Encontrado
                    </p>
                    <h2 className="text-lg font-extrabold text-red-950">
                      CÓDIGO DE VERIFICACIÓN NO REGISTRADO
                    </h2>
                    <p className="text-xs text-red-800">
                      El código <strong className="font-mono">{result.verificationCode}</strong> no
                      corresponde a ningún documento oficial emitido por esta institución.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {result.found && (
              <div className="space-y-6 p-6">
                {/* Datos principales del documento */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="flex items-center gap-1 text-[11px] font-bold uppercase text-slate-500">
                      <FileCheck2 className="h-3.5 w-3.5 text-blue-700" />
                      Tipo de Documento
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {result.documentKindLabel}
                      {result.consecutiveNumber != null && (
                        <span className="ml-2 inline-block rounded bg-blue-100 px-2 py-0.5 font-mono text-xs font-bold text-blue-900">
                          Nro. {result.consecutiveNumber}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="flex items-center gap-1 text-[11px] font-bold uppercase text-slate-500">
                      <QrCode className="h-3.5 w-3.5 text-blue-700" />
                      Código de Verificación
                    </span>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="font-mono text-sm font-extrabold text-slate-900">
                        {result.verificationCode}
                      </p>
                      <button
                        type="button"
                        onClick={() => handleCopy(result.verificationCode, 'Código QR copiado')}
                        className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                        title="Copiar código"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="flex items-center gap-1 text-[11px] font-bold uppercase text-slate-500">
                      <Calendar className="h-3.5 w-3.5 text-blue-700" />
                      Fecha y Hora de Emisión
                    </span>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {formatDateTime(result.issuedAt)}
                    </p>
                  </div>

                  {result.summary?.studentName && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:col-span-2">
                      <span className="flex items-center gap-1 text-[11px] font-bold uppercase text-slate-500">
                        <GraduationCap className="h-3.5 w-3.5 text-blue-700" />
                        Titular / Estudiante
                      </span>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {result.summary.studentName}
                      </p>
                      {result.summary.studentDocumentMasked && (
                        <p className="mt-0.5 font-mono text-xs text-slate-600">
                          Documento: {result.summary.studentDocumentMasked}
                          {result.summary.enrollmentCode
                            ? ` · Matrícula: ${result.summary.enrollmentCode}`
                            : ''}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <span className="flex items-center gap-1 text-[11px] font-bold uppercase text-slate-500">
                      <Building2 className="h-3.5 w-3.5 text-blue-700" />
                      Contexto Académico
                    </span>
                    <p className="mt-1 text-xs font-bold text-slate-900">
                      {result.summary?.groupLabel || result.summary?.gradeName || 'Institucional'}
                      {result.academicYearCode ? ` · Año ${result.academicYearCode}` : ''}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {[
                        result.summary?.campusName,
                        result.summary?.shiftName,
                        result.summary?.periodName,
                        result.summary?.subjectName,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>

                {/* Huella criptográfica SHA-256 */}
                {result.sha256Checksum && (
                  <div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-300">
                        <Fingerprint className="h-4 w-4" />
                        Huella Criptográfica SHA-256 del Archivo PDF
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(result.sha256Checksum!, 'Huella SHA-256 copiada')}
                        className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
                      >
                        <Copy className="h-3 w-3" />
                        Copiar SHA-256
                      </button>
                    </div>
                    <p className="mt-2 break-all font-mono text-xs text-slate-200">
                      {result.sha256Checksum}
                    </p>
                  </div>
                )}

                {/* Datos de la Institución Emisora */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center gap-3">
                    {result.institution.logoUrl && (
                      <img
                        src={result.institution.logoUrl}
                        alt={result.institution.officialName}
                        className="h-12 w-12 rounded-lg border border-slate-200 bg-white object-contain p-1"
                      />
                    )}
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        {result.institution.officialName}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {[
                          result.institution.daneCode ? `DANE: ${result.institution.daneCode}` : '',
                          result.institution.nit ? `NIT: ${result.institution.nit}` : '',
                          result.institution.cityName,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {result.institution.approvalResolution && (
                        <p className="text-[11px] text-slate-500">
                          {result.institution.approvalResolution}
                        </p>
                      )}
                    </div>
                  </div>
                  {(result.institution.rectorName || result.institution.secretaryName) && (
                    <div className="text-right text-[11px] text-slate-600">
                      <p className="inline-flex items-center gap-1 font-semibold text-slate-800">
                        <UserCheck className="h-3.5 w-3.5 text-blue-700" />
                        Directivos Registrados
                      </p>
                      {result.institution.rectorName && (
                        <p>Rectoría: {result.institution.rectorName}</p>
                      )}
                      {result.institution.secretaryName && (
                        <p>Secretaría: {result.institution.secretaryName}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </PublicShell>
  );
}
