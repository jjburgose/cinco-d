'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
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

interface LiveStudentSearchItem {
  id: string;
  studentCode: string;
  documentType: string;
  documentNumber: string;
  fullName: string;
  enrollmentsCount: number;
}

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
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchSeqRef = useRef(0);

  const [query, setQuery] = useState(initialDocumentNumber);
  const [searchingLive, setSearchingLive] = useState(false);
  const [liveResults, setLiveResults] = useState<LiveStudentSearchItem[]>([]);
  const [showResultsList, setShowResultsList] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const [loadingEnrollments, setLoadingEnrollments] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResult, setLookupResult] = useState<StudentCertificateLookupResponse | null>(null);
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');

  const loadStudentEnrollments = useCallback(
    async (
      params: { studentId?: string; documentNumber?: string },
      preferredEnrollmentId?: string,
    ) => {
      setLoadingEnrollments(true);
      setLookupError('');
      try {
        const qs = new URLSearchParams({ certificateCode });
        if (params.studentId) qs.set('studentId', params.studentId);
        else if (params.documentNumber) qs.set('documentNumber', params.documentNumber);
        if (previousYearsFilter) qs.set('previousYearsFilter', previousYearsFilter);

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
        setLookupError(
          err instanceof Error ? err.message : 'No fue posible consultar las matrículas.',
        );
      } finally {
        setLoadingEnrollments(false);
      }
    },
    [certificateCode, previousYearsFilter, token],
  );

  // Inicializar al abrir el modal
  useEffect(() => {
    if (!open) return;
    setLookupError('');
    setLiveResults([]);
    setHighlightedIdx(0);
    setQuery(initialDocumentNumber);
    if (initialDocumentNumber.trim().length >= 3) {
      setShowResultsList(false);
      void loadStudentEnrollments({ documentNumber: initialDocumentNumber }, initialEnrollmentId);
    } else {
      setShowResultsList(false);
      setLookupResult(null);
      setSelectedEnrollmentId('');
    }
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, certificateCode, previousYearsFilter]);

  // Búsqueda en vivo debounced (nombres, apellidos o identificación, máx. 10 resultados)
  useEffect(() => {
    if (!open || !showResultsList) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLiveResults([]);
      setSearchingLive(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearchingLive(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const qs = new URLSearchParams({ q: trimmed, limit: '10' });
          const items = await apiFetch<LiveStudentSearchItem[]>(
            `/api/documents/certificates/student-search?${qs.toString()}`,
            { token },
          );
          if (searchSeqRef.current !== seq) return;
          setLiveResults(items);
          setHighlightedIdx(0);
        } catch {
          if (searchSeqRef.current === seq) {
            setLiveResults([]);
          }
        } finally {
          if (searchSeqRef.current === seq) {
            setSearchingLive(false);
          }
        }
      })();
    }, 220);

    return () => clearTimeout(timer);
  }, [open, query, showResultsList, token]);

  // Cerrar con Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSelectLiveStudent = (item: LiveStudentSearchItem) => {
    setQuery(`${item.documentNumber} — ${item.fullName}`);
    setShowResultsList(false);
    setLiveResults([]);
    void loadStudentEnrollments({ studentId: item.id });
  };

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (showResultsList && liveResults.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % liveResults.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev - 1 + liveResults.length) % liveResults.length);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const picked = liveResults[highlightedIdx] ?? liveResults[0];
        if (picked) handleSelectLiveStudent(picked);
        return;
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (query.trim().length >= 3) {
        setShowResultsList(false);
        void loadStudentEnrollments({ documentNumber: query.trim() });
      }
    }
  };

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
          {/* Paso 1: Buscador en vivo único por nombres o identificación (máx. 10 resultados) */}
          <div className="space-y-2">
            <FormField
              label="Buscar Estudiante (Nombres, Apellidos o Identificación)"
              required
              error={lookupError}
              hint="Escribe al menos 2 caracteres para buscar en vivo en todos los años lectivos (máximo 10 resultados)."
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setQuery(nextVal);
                    setShowResultsList(true);
                    if (lookupError) setLookupError('');
                    if (!nextVal.trim()) {
                      setLookupResult(null);
                      setSelectedEnrollmentId('');
                      setLiveResults([]);
                    }
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Ej. 1089456321 o María Fernanda Gómez..."
                  className={`${fieldInputClass(Boolean(lookupError))} pl-9 pr-9`}
                />
                {searchingLive ? (
                  <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-blue-600" />
                ) : (
                  query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery('');
                        setLiveResults([]);
                        setShowResultsList(false);
                        setLookupResult(null);
                        setSelectedEnrollmentId('');
                        setLookupError('');
                        searchInputRef.current?.focus();
                      }}
                      title="Limpiar búsqueda"
                      className="absolute right-2.5 top-2.5 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )
                )}
              </div>
            </FormField>

            {/* Lista de resultados en vivo (máx. 10 estudiantes) */}
            {showResultsList && query.trim().length >= 2 && (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10.5px] font-semibold text-slate-500">
                  <span>
                    {searchingLive
                      ? 'Buscando estudiantes...'
                      : liveResults.length > 0
                        ? `Coincidencias encontradas (${liveResults.length} · máx. 10)`
                        : 'Sin estudiantes coincidentes'}
                  </span>
                  {liveResults.length > 0 && (
                    <span className="text-slate-400">↑↓ navegar · Enter seleccionar</span>
                  )}
                </div>

                {!searchingLive && liveResults.length === 0 ? (
                  <div className="px-3.5 py-4 text-center text-xs text-slate-500">
                    No se encontraron estudiantes para «<strong>{query.trim()}</strong>».
                  </div>
                ) : (
                  <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
                    {liveResults.map((item, idx) => {
                      const active = idx === highlightedIdx;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseEnter={() => setHighlightedIdx(idx)}
                            onClick={() => handleSelectLiveStudent(item)}
                            className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition ${
                              active ? 'bg-blue-50 text-blue-950' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-900">
                                {item.fullName}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                                {item.documentType} {item.documentNumber} · Cód. {item.studentCode}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {item.enrollmentsCount} mat.
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Cargando matrículas del estudiante seleccionado */}
          {loadingEnrollments && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-6 text-xs font-semibold text-slate-600">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              Consultando historial de matrículas y evaluando elegibilidad...
            </div>
          )}

          {/* Sin resultados tras Enter directo */}
          {!loadingEnrollments && lookupResult && !lookupResult.found && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-bold">Estudiante no encontrado</p>
                <p className="mt-0.5 text-amber-900">
                  No se encontró un estudiante exacto para <strong>{query.trim()}</strong>.
                  Selecciona una coincidencia de la lista o ajusta la búsqueda.
                </p>
              </div>
            </div>
          )}

          {/* Estudiante encontrado + Select sin buscador de Matrículas */}
          {!loadingEnrollments && lookupResult?.found && lookupResult.student && (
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
