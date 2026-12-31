'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  IdCard,
  Loader2,
  Lock,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { CertificatePreviousYearsFilter } from '@cincod/shared-types';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import {
  SearchableSelect,
  type SearchableSelectOption,
} from '@/components/ui/searchable-select';
import { apiFetch } from '@/lib/api';

export interface LookedUpCertificateEnrollment {
  enrollmentId: string;
  enrollmentCode: string;
  status: string;
  statusLabel: string;
  academicYearId: string;
  academicYearCode: number;
  academicYearName: string;
  campusId: string;
  campusName: string;
  shiftName: string;
  gradeLevelId: string;
  gradeName: string;
  simatGradeCode: string | null;
  educationLevel: string | null;
  groupLabel: string;
  weeklyHoursTotal: number;
  enrolledAt: string | null;
  withdrawnAt: string | null;
  eligible: boolean;
  blockReason: string | null;
}

export interface StudentCertificateLookupResponse {
  found: boolean;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  } | null;
  summary: {
    totalEnrollments: number;
    eligibleCount: number;
    blockedCount: number;
    promotedOrGraduatedYearsCount: number;
    formalizedYearsCount: number;
  };
  enrollments: LookedUpCertificateEnrollment[];
}

export interface CapturedCertificateSelection {
  student: NonNullable<StudentCertificateLookupResponse['student']>;
  summary: StudentCertificateLookupResponse['summary'];
  enrollments: LookedUpCertificateEnrollment[];
  selectedEnrollment: LookedUpCertificateEnrollment;
}

interface CertificateStudentCaptureModalProps {
  open: boolean;
  token: string;
  certificateCode: string;
  certificateName: string;
  previousYearsFilter?: CertificatePreviousYearsFilter;
  initialDocumentNumber?: string;
  initialEnrollmentId?: string;
  onClose: () => void;
  onConfirm: (selection: CapturedCertificateSelection) => void;
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case 'GRADUADO':
    case 'PROMOVIDO':
      return 'bg-emerald-100 text-emerald-800';
    case 'MATRICULADO':
      return 'bg-blue-100 text-blue-800';
    case 'REPROBADO':
    case 'SANCIONADO':
      return 'bg-amber-100 text-amber-900';
    case 'RETIRADO':
    case 'CANCELADO':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-slate-200 text-slate-700';
  }
}

export function CertificateStudentCaptureModal({
  open,
  token,
  certificateCode,
  certificateName,
  previousYearsFilter,
  initialDocumentNumber = '',
  initialEnrollmentId = '',
  onClose,
  onConfirm,
}: CertificateStudentCaptureModalProps) {
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const [docInput, setDocInput] = useState(initialDocumentNumber);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [lookupResult, setLookupResult] = useState<StudentCertificateLookupResponse | null>(null);
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');

  const runLookup = useCallback(
    async (rawDoc: string, preferredEnrollmentId?: string) => {
      const clean = rawDoc.trim();
      if (clean.length < 3) {
        setSearchError('Ingresa al menos 3 dígitos o caracteres de la identificación.');
        return;
      }
      setSearching(true);
      setSearchError('');
      try {
        const qs = new URLSearchParams({
          documentNumber: clean,
          certificateCode,
        });
        if (previousYearsFilter) {
          qs.set('previousYearsFilter', previousYearsFilter);
        }
        const res = await apiFetch<StudentCertificateLookupResponse>(
          `/api/documents/certificates/student-lookup?${qs.toString()}`,
          { token },
        );
        setLookupResult(res);
        if (!res.found) {
          setSelectedEnrollmentId('');
          return;
        }
        const preferred = preferredEnrollmentId
          ? res.enrollments.find((e) => e.enrollmentId === preferredEnrollmentId && e.eligible)
          : undefined;
        const firstEligible = res.enrollments.find((e) => e.eligible);
        setSelectedEnrollmentId(preferred?.enrollmentId ?? firstEligible?.enrollmentId ?? '');
      } catch (err) {
        setLookupResult(null);
        setSelectedEnrollmentId('');
        setSearchError(
          err instanceof Error ? err.message : 'No fue posible consultar el estudiante.',
        );
      } finally {
        setSearching(false);
      }
    },
    [certificateCode, previousYearsFilter, token],
  );

  // Inicializar al abrir el modal
  useEffect(() => {
    if (!open) return;
    setSearchError('');
    setDocInput(initialDocumentNumber);
    if (initialDocumentNumber.trim().length >= 3) {
      void runLookup(initialDocumentNumber, initialEnrollmentId);
    } else {
      setLookupResult(null);
      setSelectedEnrollmentId('');
    }
    const timer = setTimeout(() => {
      docInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, certificateCode, previousYearsFilter]);

  // Cerrar con Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const enrollmentOptions = useMemo<SearchableSelectOption[]>(() => {
    if (!lookupResult?.found) return [];
    return lookupResult.enrollments.map((e) => ({
      value: e.enrollmentId,
      label: `${e.academicYearCode} · ${e.gradeName} (${e.groupLabel}) · ${e.statusLabel}`,
      disabled: !e.eligible,
      badge: e.eligible ? 'Habilitada' : 'Bloqueada',
      description: e.eligible
        ? `${e.campusName} · Jornada ${e.shiftName} · Matrícula ${e.enrollmentCode}`
        : `Bloqueada: ${e.blockReason ?? 'No cumple los requisitos de este certificado.'}`,
    }));
  }, [lookupResult]);

  const selectedEnrollment = useMemo(
    () =>
      lookupResult?.enrollments.find(
        (e) => e.enrollmentId === selectedEnrollmentId && e.eligible,
      ) ?? null,
    [lookupResult, selectedEnrollmentId],
  );

  const blockedEnrollments = useMemo(
    () => (lookupResult?.enrollments ?? []).filter((e) => !e.eligible),
    [lookupResult],
  );

  if (!open) return null;

  const handleSubmitLookup = (e: FormEvent) => {
    e.preventDefault();
    void runLookup(docInput);
  };

  const handleConfirm = () => {
    if (!lookupResult?.found || !lookupResult.student || !selectedEnrollment) return;
    onConfirm({
      student: lookupResult.student,
      summary: lookupResult.summary,
      enrollments: lookupResult.enrollments,
      selectedEnrollment,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Capturar estudiante y matrícula para certificado"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <IdCard className="h-4 w-4 text-blue-700" />
              Capturar Estudiante y Matrícula
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Evaluando elegibilidad para:{' '}
              <strong className="text-blue-900">{certificateName}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <X className="h-3.5 w-3.5" />
            Cerrar
          </button>
        </div>

        {/* Contenido scrollable */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Paso 1: Campo único para Identificación del Estudiante */}
          <form onSubmit={handleSubmitLookup} className="space-y-2">
            <FormField
              label="Identificación del Estudiante"
              required
              error={searchError}
              hint="Digita el número de documento (TI, CC, RC, PPT...) y pulsa Enter o Buscar. Busca en todos los años lectivos."
            >
              <div className="flex items-center gap-2">
                <input
                  ref={docInputRef}
                  type="text"
                  value={docInput}
                  onChange={(e) => {
                    setDocInput(e.target.value);
                    if (searchError) setSearchError('');
                  }}
                  placeholder="Ej. 1089456321"
                  className={fieldInputClass(Boolean(searchError))}
                />
                <button
                  type="submit"
                  disabled={searching || docInput.trim().length < 3}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  {searching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  {searching ? 'Buscando...' : 'Buscar'}
                </button>
              </div>
            </FormField>
          </form>

          {/* Sin resultados */}
          {lookupResult && !lookupResult.found && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold">Estudiante no encontrado</p>
                <p className="mt-0.5 text-amber-900">
                  No existe ningún estudiante activo registrado con la identificación{' '}
                  <strong>{docInput.trim()}</strong>. Verifica el número sin espacios ni letras
                  adicionales.
                </p>
              </div>
            </div>
          )}

          {/* Estudiante encontrado + Select sin buscador de Matrículas */}
          {lookupResult?.found && lookupResult.student && (
            <div className="space-y-4">
              {/* Tarjeta de datos del estudiante */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                      <UserCheck className="h-4 w-4 text-blue-700" />
                      {lookupResult.student.fullName}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-blue-900">
                      {lookupResult.student.documentType} {lookupResult.student.documentNumber} ·
                      Código: {lookupResult.student.studentCode}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold">
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-slate-700 shadow-2xs">
                      {lookupResult.summary.totalEnrollments} matrícula(s)
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                      {lookupResult.summary.eligibleCount} habilitada(s)
                    </span>
                    {lookupResult.summary.blockedCount > 0 && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-900">
                        {lookupResult.summary.blockedCount} bloqueada(s)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Paso 2: Select SIN buscador para capturar matrícula y su estado */}
              {lookupResult.enrollments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                  Este estudiante no registra matrículas en la institución.
                </div>
              ) : (
                <div className="space-y-3">
                  <FormField
                    label="Matrícula y Estado"
                    required
                    hint="Las matrículas que no cumplen las condiciones del certificado aparecen bloqueadas y no pueden seleccionarse."
                  >
                    <SearchableSelect
                      searchable={false}
                      value={selectedEnrollmentId}
                      onValueChange={setSelectedEnrollmentId}
                      options={enrollmentOptions}
                      placeholder={
                        lookupResult.summary.eligibleCount > 0
                          ? 'Selecciona una matrícula habilitada...'
                          : 'No hay matrículas habilitadas para este certificado'
                      }
                      className={fieldInputClass(lookupResult.summary.eligibleCount === 0)}
                    />
                  </FormField>

                  {/* Detalle de la matrícula seleccionada */}
                  {selectedEnrollment && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
                      <div className="flex items-center gap-2 text-emerald-950">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                        <span>
                          <strong>{selectedEnrollment.academicYearCode}</strong> ·{' '}
                          {selectedEnrollment.gradeName} ({selectedEnrollment.groupLabel}) ·{' '}
                          {selectedEnrollment.campusName} · Jornada {selectedEnrollment.shiftName}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${getStatusBadgeClass(
                          selectedEnrollment.status,
                        )}`}
                      >
                        {selectedEnrollment.statusLabel}
                      </span>
                    </div>
                  )}

                  {/* Banner si NINGUNA matrícula es elegible */}
                  {lookupResult.summary.eligibleCount === 0 && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                      <div>
                        <p className="font-bold">
                          No es posible expedir «{certificateName}» para este estudiante
                        </p>
                        <p className="mt-0.5">
                          Ninguna de sus matrículas cumple los requisitos de este certificado.
                          Revisa los motivos detallados a continuación.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Lista visible de motivos de bloqueo por matrícula */}
                  {blockedEnrollments.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                        <Lock className="h-3.5 w-3.5 text-amber-700" />
                        Matrículas bloqueadas para «{certificateName}» ({blockedEnrollments.length})
                      </p>
                      <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
                        {blockedEnrollments.map((b) => (
                          <li
                            key={b.enrollmentId}
                            className="rounded-lg border border-amber-200/80 bg-white/90 px-2.5 py-1.5 text-slate-700"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-slate-900">
                                {b.academicYearCode} · {b.gradeName} ({b.groupLabel})
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${getStatusBadgeClass(
                                  b.status,
                                )}`}
                              >
                                {b.statusLabel}
                              </span>
                            </div>
                            <p className="mt-0.5 text-amber-900">
                              <strong>Motivo:</strong> {b.blockReason}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pie de acciones */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!selectedEnrollment}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Confirmar estudiante y matrícula
          </button>
        </div>
      </div>
    </div>
  );
}
