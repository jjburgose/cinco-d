'use client';

import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileSearch,
  Loader2,
  LogIn,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

export interface RadicadoLookupResult {
  radicadoCode: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  statusLabel: string;
  waitlisted: boolean;
  emailVerified: boolean;
  submittedAt: string;
  reviewedAt: string | null;
  academicYearName: string | null;
  maskedEmail: string;
  nextSteps: string;
}

interface RadicadoLookupCardProps {
  onRequestLogin?: (hintEmail?: string) => void;
}

function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function RadicadoLookupCard({ onRequestLogin }: RadicadoLookupCardProps) {
  const toast = useToast();
  const [radicadoCode, setRadicadoCode] = useState('');
  const [documentLast4, setDocumentLast4] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RadicadoLookupResult | null>(null);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    const errs: FieldErrors = {};
    if (radicadoCode.trim().length < 6) {
      errs.radicadoCode = 'Ingresa el código de radicado completo (ej. RAD-2027-123456).';
    }
    if (!/^[A-Za-z0-9]{4}$/.test(documentLast4.trim())) {
      errs.documentLast4 = 'Ingresa exactamente los últimos 4 caracteres del documento.';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      return;
    }

    setErrors({});
    setBusy(true);
    setResult(null);
    try {
      const data = await apiFetch<RadicadoLookupResult>('/api/public/register/lookup', {
        method: 'POST',
        body: {
          radicadoCode: radicadoCode.trim().toUpperCase(),
          documentLast4: documentLast4.trim().toUpperCase(),
        },
      });
      setResult(data);
    } catch (err) {
      setErrors(extractFieldErrors(err));
      toast.error(
        'Consulta sin resultados',
        err instanceof Error ? err.message : 'Verifica el radicado y los últimos 4 dígitos.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        >
          <FileSearch className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Consulta rápida de estado por Radicado
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            Por protección de datos (Ley 1581), esta consulta muestra únicamente el estado general
            sin exponer datos personales. Para ver el detalle completo o descargar tu PDF, inicia
            sesión con tu correo registrado.
          </p>
        </div>
      </div>

      <form onSubmit={(e) => void handleLookup(e)} className="grid gap-4 sm:grid-cols-3" noValidate>
        <div className="sm:col-span-2">
          <FormField
            label="Código de Radicado"
            required
            error={errors.radicadoCode}
            hint="Ej. RAD-2027-482910"
          >
            <input
              type="text"
              value={radicadoCode}
              onChange={(e) => setRadicadoCode(e.target.value.toUpperCase())}
              placeholder="RAD-2027-000000"
              className={`${fieldInputClass(Boolean(errors.radicadoCode))} font-mono uppercase`}
            />
          </FormField>
        </div>
        <FormField
          label="Últimos 4 dígitos doc."
          required
          error={errors.documentLast4}
          hint="Del estudiante o acudiente"
        >
          <input
            type="text"
            maxLength={4}
            value={documentLast4}
            onChange={(e) =>
              setDocumentLast4(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4))
            }
            placeholder="Ej. 4521"
            className={`${fieldInputClass(Boolean(errors.documentLast4))} font-mono text-center tracking-widest uppercase`}
          />
        </FormField>
        <div className="sm:col-span-3 flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />}
            Consultar estado
          </button>
        </div>
      </form>

      {result && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Radicado consultado
              </p>
              <p className="font-mono text-lg font-extrabold text-slate-900">
                {result.radicadoCode}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                result.status === 'APPROVED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : result.status === 'REJECTED'
                    ? 'bg-rose-100 text-rose-800'
                    : result.status === 'CANCELLED'
                      ? 'bg-slate-200 text-slate-700'
                      : result.waitlisted
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-blue-100 text-blue-900'
              }`}
            >
              {result.status === 'APPROVED' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : result.status === 'REJECTED' || result.status === 'CANCELLED' ? (
                <XCircle className="h-3.5 w-3.5" />
              ) : result.waitlisted ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              {result.statusLabel}
            </span>
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Fecha de radicación
              </span>
              <span className="mt-0.5 flex items-center gap-1 font-semibold text-slate-800">
                <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                {formatDate(result.submittedAt) ?? '—'}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Año lectivo
              </span>
              <span className="mt-0.5 block font-semibold text-slate-800">
                {result.academicYearName || 'Proceso vigente'}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
              <span className="block text-[10px] font-bold uppercase text-slate-500">
                Correo titular vinculado
              </span>
              <span className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-slate-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                {result.maskedEmail}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950 whitespace-pre-line">
            {result.nextSteps}
          </div>

          {onRequestLogin && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <p className="text-xs text-slate-600">
                ¿Necesitas volver a descargar tu comprobante PDF o ver el detalle completo?
              </p>
              <button
                type="button"
                onClick={() => onRequestLogin()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
              >
                <LogIn className="h-3.5 w-3.5" />
                Iniciar sesión con OTP
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
