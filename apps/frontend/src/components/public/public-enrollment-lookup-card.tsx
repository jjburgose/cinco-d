'use client';

import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  IdCard,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { ApiClientError, apiFetch } from '@/lib/api';

export interface PublicLookupAcademicYear {
  id: string;
  yearCode: number;
  name: string;
  status: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO';
  statusLabel: string;
}

export interface PublicEnrollmentLookupItem {
  enrollmentCode: string;
  academicYear: {
    yearCode: number;
    name: string;
    status: 'INSCRIPCION' | 'VIGENTE' | 'FINALIZADO';
    statusLabel: string;
  };
  campus: {
    code: string;
    name: string;
  };
  shift: {
    code: string;
    name: string;
  };
  grade: {
    code: string;
    name: string;
    educationLevel: string;
  };
  group: {
    code: string;
    name: string | null;
    shortLabel: string;
    label: string;
  };
  status: string;
  statusLabel: string;
  enrolledAt: string;
}

export interface PublicEnrollmentLookupResponse {
  student: {
    fullName: string;
    documentType: string;
    documentNumberMasked: string;
  };
  enrollments: PublicEnrollmentLookupItem[];
}

interface PublicEnrollmentLookupCardProps {
  activeYears: PublicLookupAcademicYear[];
}

function getStatusBadgeClasses(status: string): string {
  switch (status.toUpperCase()) {
    case 'MATRICULADO':
      return 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200';
    case 'INSCRITO':
      return 'bg-blue-100 text-blue-800 ring-1 ring-blue-200';
    case 'PROMOVIDO':
    case 'GRADUADO':
      return 'bg-indigo-100 text-indigo-800 ring-1 ring-indigo-200';
    case 'REPROBADO':
      return 'bg-amber-100 text-amber-900 ring-1 ring-amber-200';
    case 'RETIRADO':
    case 'SANCIONADO':
      return 'bg-rose-100 text-rose-800 ring-1 ring-rose-200';
    default:
      return 'bg-slate-200 text-slate-700 ring-1 ring-slate-300';
  }
}

function StatusBadgeIcon({ status }: { status: string }) {
  const code = status.toUpperCase();
  if (code === 'MATRICULADO' || code === 'PROMOVIDO' || code === 'GRADUADO') {
    return <CheckCircle2 className="h-3.5 w-3.5" />;
  }
  if (code === 'RETIRADO' || code === 'SANCIONADO' || code === 'CANCELADO') {
    return <XCircle className="h-3.5 w-3.5" />;
  }
  return <Clock className="h-3.5 w-3.5" />;
}

export function PublicEnrollmentLookupCard({ activeYears }: PublicEnrollmentLookupCardProps) {
  const toast = useToast();
  const [documentNumber, setDocumentNumber] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [notFoundMessage, setNotFoundMessage] = useState<string | null>(null);
  const [result, setResult] = useState<PublicEnrollmentLookupResponse | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  function handleReset() {
    setDocumentNumber('');
    setBirthDate('');
    setErrors({});
    setNotFoundMessage(null);
    setResult(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanedDoc = documentNumber.trim().replace(/[\s.-]+/g, '').toUpperCase();
    const nextErrors: FieldErrors = {};

    if (cleanedDoc.length < 4) {
      nextErrors.documentNumber = 'Ingresa el número de documento del estudiante (mínimo 4 caracteres).';
    } else if (!/^[A-Z0-9]{4,30}$/.test(cleanedDoc)) {
      nextErrors.documentNumber = 'Ingresa solo letras o números en el número de documento.';
    }

    if (!birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
      nextErrors.birthDate = 'Selecciona la fecha de nacimiento del estudiante.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    setNotFoundMessage(null);
    setResult(null);
    setBusy(true);

    try {
      const data = await apiFetch<PublicEnrollmentLookupResponse>('/api/public/enrollment-lookup', {
        method: 'POST',
        body: {
          documentNumber: cleanedDoc,
          birthDate,
          websiteHoneypot: honeypot || undefined,
        },
      });
      setResult(data);
    } catch (err) {
      const fieldErrs = extractFieldErrors(err);
      if (Object.keys(fieldErrs).length > 0) {
        setErrors(fieldErrs);
      }
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo realizar la consulta. Intenta nuevamente en unos momentos.';
      if (err instanceof ApiClientError && err.status === 404) {
        setNotFoundMessage(message);
      } else {
        setNotFoundMessage(message);
        toast.error('No se pudo completar la consulta', message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <Search className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold tracking-tight" style={{ color: 'var(--brand-primary)' }}>
              Consulta de Matrícula
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Consulta fácilmente la sede, jornada, grado, grupo y estado de matrícula del
              estudiante en el año lectivo vigente o en inscripción.
            </p>
          </div>
        </div>

        {activeYears.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {activeYears.map((yr) => (
              <span
                key={yr.id}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  yr.status === 'INSCRIPCION'
                    ? 'bg-blue-50 text-blue-800 ring-1 ring-blue-200'
                    : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                {yr.yearCode} · {yr.statusLabel}
              </span>
            ))}
          </div>
        )}
      </div>

      {activeYears.length === 0 ? (
        <div className="mt-5 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm text-slate-600">
          <AlertCircle className="h-4 w-4 shrink-0 text-slate-400" />
          <span>
            Actualmente no hay un año lectivo vigente ni en proceso de inscripción disponible para
            consulta en línea.
          </span>
        </div>
      ) : (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          noValidate
          className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-start"
        >
          {/* Campo trampa anti-bots */}
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            className="hidden"
            aria-hidden="true"
          />

          <FormField
            label="Número de documento del estudiante"
            icon={IdCard}
            required
            error={errors.documentNumber}
            hint="Sin puntos ni comas (TI, RC, CC, PPT, etc.)"
          >
            <input
              type="text"
              inputMode="text"
              autoComplete="off"
              value={documentNumber}
              onChange={(e) => {
                setDocumentNumber(e.target.value);
                if (errors.documentNumber) {
                  setErrors((prev) => ({ ...prev, documentNumber: '' }));
                }
              }}
              placeholder="Ej. 1089456321"
              className={fieldInputClass(Boolean(errors.documentNumber))}
            />
          </FormField>

          <FormField
            label="Fecha de nacimiento"
            icon={Calendar}
            required
            error={errors.birthDate}
            hint="Fecha registrada del estudiante"
          >
            <input
              type="date"
              max={todayIso}
              value={birthDate}
              onChange={(e) => {
                setBirthDate(e.target.value);
                if (errors.birthDate) {
                  setErrors((prev) => ({ ...prev, birthDate: '' }));
                }
              }}
              className={fieldInputClass(Boolean(errors.birthDate))}
            />
          </FormField>

          <div className="flex items-center gap-2 md:pt-6">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60 md:w-auto"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Consultar
            </button>
            {(result || notFoundMessage) && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                title="Limpiar consulta"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
            )}
          </div>
        </form>
      )}

      {notFoundMessage && !result && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 text-sm text-amber-950">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">No se encontró matrícula activa con esos datos</p>
            <p className="mt-0.5 text-xs text-amber-900">{notFoundMessage}</p>
          </div>
        </div>
      )}

      {result && (
        <div className="mt-6 space-y-4 border-t border-slate-100 pt-5">
          {/* Identificación mínima del estudiante (Ley 1581) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex items-center gap-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                style={{ backgroundColor: 'var(--brand-secondary)' }}
              >
                <GraduationCap className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Estudiante consultado
                </p>
                <p className="text-sm font-bold text-slate-900 sm:text-base">
                  {result.student.fullName}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 font-mono font-semibold text-slate-700 ring-1 ring-slate-200">
                <IdCard className="h-3.5 w-3.5 text-slate-400" />
                {result.student.documentType} {result.student.documentNumberMasked}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                Consulta protegida (Ley 1581)
              </span>
            </div>
          </div>

          {/* Tarjetas por año lectivo (Inscripción / Vigente) */}
          <div className="space-y-3">
            {result.enrollments.map((item) => (
              <div
                key={`${item.enrollmentCode}-${item.academicYear.yearCode}`}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {item.academicYear.name}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        item.academicYear.status === 'INSCRIPCION'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      Año {item.academicYear.statusLabel}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      · {item.enrollmentCode}
                    </span>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${getStatusBadgeClasses(
                      item.status,
                    )}`}
                  >
                    <StatusBadgeIcon status={item.status} />
                    {item.statusLabel}
                  </span>
                </div>

                <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <Building2 className="h-3.5 w-3.5" style={{ color: 'var(--brand-primary)' }} />
                      Sede
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">{item.campus.name}</p>
                  </div>

                  <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <Clock className="h-3.5 w-3.5" style={{ color: 'var(--brand-primary)' }} />
                      Jornada
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">{item.shift.name}</p>
                  </div>

                  <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <GraduationCap
                        className="h-3.5 w-3.5"
                        style={{ color: 'var(--brand-primary)' }}
                      />
                      Grado
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">{item.grade.name}</p>
                  </div>

                  <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <Users className="h-3.5 w-3.5" style={{ color: 'var(--brand-primary)' }} />
                      Grupo
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">{item.group.shortLabel}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
