'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  Printer,
  QrCode,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import { formatAcademicGroupShortLabel } from '@cincod/shared-validation';
import { triggerBlobDownload } from '@/components/documents/pdf-preview-modal';
import type { GeneratedDocumentResult } from '@/components/documents/types';
import { useToast } from '@/components/ui/toast-provider';
import { apiDownloadBlob, apiFetch } from '@/lib/api';
import type { EnrollmentItem } from './types';

interface EnrollmentSheetPreviewModalProps {
  enrollment: EnrollmentItem | null;
  token: string;
  schoolName?: string;
  onClose: () => void;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('es-CO', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function EnrollmentSheetPreviewModal({
  enrollment,
  token,
  schoolName,
  onClose,
}: EnrollmentSheetPreviewModalProps) {
  const toast = useToast();
  const [generating, setGenerating] = useState(false);
  const [generatedDoc, setGeneratedDoc] = useState<GeneratedDocumentResult | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [viewMode, setViewMode] = useState<'DESIGN' | 'PDF'>('DESIGN');

  useEffect(() => {
    setGeneratedDoc(null);
    setViewMode('DESIGN');
    setPdfBlob(null);
    setPdfBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [enrollment?.id]);

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
  }, [pdfBlobUrl]);

  if (!enrollment) return null;

  const primaryLink =
    enrollment.student.guardians?.find((g) => g.isPrimaryGuardian) ?? null;
  const primaryGuardian = enrollment.primaryGuardian ?? (primaryLink
    ? {
        id: primaryLink.guardian.id,
        documentType: primaryLink.guardian.documentType,
        documentNumber: primaryLink.guardian.documentNumber,
        firstName: primaryLink.guardian.firstName,
        lastName: primaryLink.guardian.lastName,
        fullName: `${primaryLink.guardian.firstName} ${primaryLink.guardian.lastName}`.trim(),
        phone: primaryLink.guardian.phone,
        email: primaryLink.guardian.email,
        address: primaryLink.guardian.address,
        relationship: primaryLink.relationship,
      }
    : null);

  async function handleGenerateOfficialPdf(autoDownload = false) {
    if (!enrollment) return;
    setGenerating(true);
    try {
      const result = await apiFetch<GeneratedDocumentResult>('/api/documents/generate', {
        method: 'POST',
        token,
        body: {
          documentKind: 'FICHA_MATRICULA',
          enrollmentId: enrollment.id,
        },
      });
      setGeneratedDoc(result);

      const { blob, filename } = await apiDownloadBlob(result.previewUrl, { token });
      setPdfBlob(blob);
      setPdfBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      setViewMode('PDF');

      if (autoDownload) {
        triggerBlobDownload(blob, filename || result.filename);
      }

      toast.success(
        'Ficha de Matrícula PDF oficial generada',
        `Código QR: ${result.verificationCode} · SHA-256 almacenado.`,
      );
    } catch (err) {
      toast.error(
        'Error generando Ficha de Matrícula PDF',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    } finally {
      setGenerating(false);
    }
  }

  function handleDownloadCurrentPdf() {
    if (pdfBlob && generatedDoc) {
      triggerBlobDownload(pdfBlob, generatedDoc.filename);
      return;
    }
    void handleGenerateOfficialPdf(true);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enrollment-sheet-modal-title"
    >
      <div
        className={`flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl ${
          viewMode === 'PDF' ? 'h-[94vh] max-w-6xl' : 'max-h-[92vh] max-w-5xl'
        }`}
      >
        {/* Barra superior del visor PDF */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
              <FileText className="h-4 w-4 text-blue-300" />
            </div>
            <div>
              <h2 id="enrollment-sheet-modal-title" className="text-sm font-bold">
                Ficha Oficial de Matrícula (PDF + QR)
              </h2>
              <p className="font-mono text-[11px] text-slate-300">
                {enrollment.enrollmentCode} · {enrollment.academicYear.name}
                {generatedDoc ? ` · QR ${generatedDoc.verificationCode}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {pdfBlobUrl && (
              <div className="inline-flex overflow-hidden rounded-lg border border-white/20 bg-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('PDF')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold transition ${
                    viewMode === 'PDF' ? 'bg-white text-slate-900' : 'text-white hover:bg-white/10'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  PDF Real
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('DESIGN')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold transition ${
                    viewMode === 'DESIGN'
                      ? 'bg-white text-slate-900'
                      : 'text-white hover:bg-white/10'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Resumen
                </button>
              </div>
            )}

            {generatedDoc && (
              <Link
                href={`/verificar/${encodeURIComponent(generatedDoc.verificationCode)}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                <QrCode className="h-3.5 w-3.5" />
                Verificar QR
                <ExternalLink className="h-3 w-3 opacity-80" />
              </Link>
            )}

            <button
              type="button"
              disabled={generating}
              onClick={() =>
                generatedDoc ? handleDownloadCurrentPdf() : void handleGenerateOfficialPdf(false)
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : generatedDoc ? (
                <Download className="h-3.5 w-3.5" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              {generating
                ? 'Generando PDF...'
                : generatedDoc
                  ? 'Descargar PDF Oficial'
                  : 'Generar PDF Oficial (con QR)'}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar visor"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 transition hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Franja de estado documental */}
        {generatedDoc ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-xs text-emerald-950">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                <strong>PDF oficial emitido y sellado:</strong> código QR{' '}
                <code className="font-mono font-bold">{generatedDoc.verificationCode}</code> ·
                SHA-256 <code className="font-mono">{generatedDoc.sha256Checksum.slice(0, 16)}…</code>{' '}
                · Plantilla <strong>{generatedDoc.templatePackageName}</strong>.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateOfficialPdf(false)}
              disabled={generating}
              className="text-[11px] font-bold text-emerald-800 underline hover:text-emerald-950"
            >
              Regenerar nuevo folio
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 border-b border-blue-200 bg-blue-50 px-5 py-2.5 text-xs text-blue-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <p>
              <strong>Motor PDF + QR activo:</strong> revisa los datos de la matrícula y presiona{' '}
              <strong>&ldquo;Generar PDF Oficial (con QR)&rdquo;</strong> para renderizar el
              documento institucional con escudo, colores del colegio, firma digital de Secretaría y
              sello QR verificable en <code>doc_emitidos</code>.
            </p>
          </div>
        )}

        {/* Contenido: PDF real embebido o lienzo resumen */}
        {viewMode === 'PDF' && pdfBlobUrl ? (
          <div className="min-h-0 flex-1 bg-slate-200">
            <iframe
              src={pdfBlobUrl}
              title={`Ficha de Matrícula ${enrollment.enrollmentCode}`}
              className="h-full w-full border-0 bg-white"
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 sm:p-8">
            <div className="mx-auto max-w-3xl rounded-xl border border-slate-300 bg-white p-6 shadow-md sm:p-10">
              {/* Encabezado institucional */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
                    Ficha Oficial de Matrícula Escolar
                  </p>
                  <h3 className="mt-0.5 text-lg font-extrabold text-slate-900">
                    {schoolName || 'Institución Educativa'}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Año Lectivo {enrollment.academicYear.yearCode} — {enrollment.academicYear.name}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-right">
                  <p className="text-[10px] font-semibold uppercase text-slate-500">
                    Código de Matrícula
                  </p>
                  <p className="font-mono text-sm font-extrabold text-slate-900">
                    {enrollment.enrollmentCode}
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    Fecha: {formatDate(enrollment.enrolledAt)}
                  </p>
                </div>
              </div>

              {/* Bloque 1: Ubicación Académica */}
              <div className="mt-5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <Building2 className="h-3.5 w-3.5 text-blue-700" />
                  1. Ubicación Académica
                </div>
                <div className="grid gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs sm:grid-cols-4">
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Sede Educativa
                    </span>
                    <strong className="text-slate-900">{enrollment.academicGroup.campus.name}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Jornada
                    </span>
                    <strong className="text-slate-900">{enrollment.academicGroup.shift.name}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Grado / CLEI
                    </span>
                    <strong className="text-slate-900">
                      {enrollment.academicGroup.gradeLevel.name}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Grupo Asignado
                    </span>
                    <strong className="text-slate-900">
                      {formatAcademicGroupShortLabel(enrollment.academicGroup)}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Bloque 2: Datos del Estudiante */}
              <div className="mt-5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <GraduationCap className="h-3.5 w-3.5 text-blue-700" />
                  2. Identificación del Estudiante
                </div>
                <div className="grid gap-3 rounded-lg border border-slate-200 p-3.5 text-xs sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Nombres y Apellidos Completos
                    </span>
                    <strong className="text-sm text-slate-900">{enrollment.student.fullName}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Documento de Identidad
                    </span>
                    <strong className="font-mono text-slate-900">
                      {enrollment.student.documentType} {enrollment.student.documentNumber}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Código Estudiantil
                    </span>
                    <span className="font-mono text-slate-800">{enrollment.student.studentCode}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Fecha de Nacimiento
                    </span>
                    <span className="text-slate-800">{formatDate(enrollment.student.birthDate)}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Estado de Matrícula
                    </span>
                    <span className="font-bold text-emerald-800">{enrollment.status}</span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      Dirección de Residencia
                    </span>
                    <span className="text-slate-800">
                      {enrollment.student.residenceAddress || 'Pendiente por registrar'}
                      {enrollment.student.residenceZone ? ` (${enrollment.student.residenceZone})` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold uppercase text-slate-500">
                      EPS / RH
                    </span>
                    <span className="text-slate-800">
                      {enrollment.student.epsName || '—'} · {enrollment.student.bloodType || '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloque 3: Acudiente Principal */}
              <div className="mt-5">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <Users className="h-3.5 w-3.5 text-blue-700" />
                  3. Acudiente Principal / Responsable Legal
                </div>

                {primaryGuardian ? (
                  <div className="grid gap-3 rounded-lg border border-slate-200 p-3.5 text-xs sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Nombre del Acudiente Principal
                      </span>
                      <strong className="text-sm text-slate-900">{primaryGuardian.fullName}</strong>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Documento / Parentesco
                      </span>
                      <strong className="text-slate-900">
                        {primaryGuardian.documentType || 'DOC'} {primaryGuardian.documentNumber || '—'}{' '}
                        ({primaryGuardian.relationship})
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Teléfono de Contacto
                      </span>
                      <span className="text-slate-800">{primaryGuardian.phone || '—'}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Correo Electrónico
                      </span>
                      <span className="text-slate-800">{primaryGuardian.email || '—'}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Dirección de Residencia
                      </span>
                      <span className="text-slate-800">{primaryGuardian.address || '—'}</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <p className="font-bold">Falta asignar un acudiente principal</p>
                      <p className="mt-0.5 text-amber-800">
                        Esta matrícula aún no cuenta con un acudiente principal vinculado. Regístralo
                        en la ficha del estudiante para completar los datos antes de la firma formal.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Compromiso y Declaración */}
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
                <div className="mb-1 flex items-center gap-1.5 font-bold text-slate-800">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                  Compromiso Institucional y Autorización de Datos (Ley 1581 de 2012)
                </div>
                Al firmar esta ficha de matrícula, el estudiante y su acudiente aceptan el Proyecto
                Educativo Institucional (PEI), el Manual de Convivencia, el Sistema Institucional de
                Evaluación (SIEE) y autorizan el tratamiento de datos académicos con fines educativos y
                de reporte oficial ante el Ministerio de Educación Nacional (SIMAT / SIMPADE).
              </div>

              {/* Zona de Firmas */}
              <div className="mt-10 grid gap-8 sm:grid-cols-3">
                <div className="text-center">
                  <div className="mx-auto h-12 border-b border-slate-900" />
                  <p className="mt-2 flex items-center justify-center gap-1 text-xs font-bold text-slate-900">
                    <User className="h-3 w-3 text-slate-500" />
                    Firma del Estudiante
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-600">{enrollment.student.fullName}</p>
                  <p className="font-mono text-[10px] text-slate-500">
                    {enrollment.student.documentType} {enrollment.student.documentNumber}
                  </p>
                </div>

                <div className="text-center">
                  <div className="mx-auto h-12 border-b border-slate-900" />
                  <p className="mt-2 flex items-center justify-center gap-1 text-xs font-bold text-slate-900">
                    <Users className="h-3 w-3 text-slate-500" />
                    Firma del Acudiente
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-600">
                    {primaryGuardian ? primaryGuardian.fullName : 'Pendiente por asignar'}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500">
                    {primaryGuardian
                      ? `${primaryGuardian.documentType || 'CC'} ${primaryGuardian.documentNumber || ''}`
                      : 'Documento: ________________'}
                  </p>
                </div>

                <div className="text-center">
                  <div className="mx-auto h-12 border-b border-slate-900" />
                  <p className="mt-2 flex items-center justify-center gap-1 text-xs font-bold text-slate-900">
                    <Calendar className="h-3 w-3 text-slate-500" />
                    Secretaría Académica
                  </p>
                  <p className="mt-0.5 text-[10px] text-slate-600">
                    {schoolName || 'Institución Educativa'}
                  </p>
                  <p className="text-[10px] text-slate-500">Vo. Bo. Matrícula Oficial</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Pie del modal */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerateOfficialPdf(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            Generar y Descargar .PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cerrar Visor
          </button>
        </div>
      </div>
    </div>
  );
}
