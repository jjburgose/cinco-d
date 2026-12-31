'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { IdCard, Loader2, Search, X } from 'lucide-react';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { apiFetch } from '@/lib/api';

export interface LiveStudentSearchItem {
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

interface CertificateStudentCaptureModalProps {
  open: boolean;
  token: string;
  initialQuery?: string;
  onClose: () => void;
  onSelectStudent: (student: LiveStudentSearchItem) => void;
}

export function CertificateStudentCaptureModal({
  open,
  token,
  initialQuery = '',
  onClose,
  onSelectStudent,
}: CertificateStudentCaptureModalProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchSeqRef = useRef(0);

  const [query, setQuery] = useState(initialQuery);
  const [searchingLive, setSearchingLive] = useState(false);
  const [results, setResults] = useState<LiveStudentSearchItem[]>([]);
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setResults([]);
    setHighlightedIdx(0);
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }, 60);
    return () => clearTimeout(timer);
  }, [open, initialQuery]);

  // Búsqueda en vivo debounced (nombres, apellidos o identificación, máx. 10 estudiantes)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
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
          setResults(items);
          setHighlightedIdx(0);
        } catch {
          if (searchSeqRef.current === seq) {
            setResults([]);
          }
        } finally {
          if (searchSeqRef.current === seq) {
            setSearchingLive(false);
          }
        }
      })();
    }, 220);

    return () => clearTimeout(timer);
  }, [open, query, token]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = results[highlightedIdx] ?? results[0];
      if (picked) onSelectStudent(picked);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Buscar estudiante"
    >
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <IdCard className="h-4 w-4 text-blue-700" />
            Buscar Estudiante
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <X className="h-3.5 w-3.5" />
            Cerrar
          </button>
        </div>

        {/* Buscador en vivo + hasta 10 resultados */}
        <div className="space-y-3 p-5">
          <FormField
            label="Identificación, Nombres o Apellidos"
            hint="Escribe al menos 2 caracteres para buscar en vivo en todos los años lectivos (máx. 10 resultados)."
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ej. 1089456321 o María Fernanda Gómez..."
                className={`${fieldInputClass(false)} pl-9 pr-9`}
              />
              {searchingLive ? (
                <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-blue-600" />
              ) : (
                query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setResults([]);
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

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3.5 py-1.5 text-[10.5px] font-semibold text-slate-500">
              <span>
                {query.trim().length < 2
                  ? 'Ingresa nombres, apellidos o identificación...'
                  : searchingLive
                    ? 'Buscando estudiantes...'
                    : results.length > 0
                      ? `Coincidencias (${results.length} · máx. 10)`
                      : 'Sin resultados'}
              </span>
              {results.length > 0 && (
                <span className="text-slate-400">↑↓ navegar · Enter o clic para seleccionar</span>
              )}
            </div>

            {query.trim().length < 2 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-400">
                Al seleccionar un estudiante se cargarán automáticamente todas sus matrículas en la
                pantalla principal.
              </div>
            ) : !searchingLive && results.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No se encontraron estudiantes para «<strong>{query.trim()}</strong>».
              </div>
            ) : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {results.map((item, idx) => {
                  const active = idx === highlightedIdx;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        onClick={() => onSelectStudent(item)}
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
                        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {item.enrollmentsCount} mat.
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
