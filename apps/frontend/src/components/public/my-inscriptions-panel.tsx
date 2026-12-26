'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  GraduationCap,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import { apiDownloadBlob, apiFetch } from '@/lib/api';

export interface MyInscriptionItem {
  id: string;
  radicadoCode: string;
  requestedRoleCode: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  statusLabel: string;
  waitlisted: boolean;
  emailVerified: boolean;
  createdAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  cancelledAt: string | null;
  studentSummary: {
    documentType: string | null;
    documentNumber: string | null;
    fullName: string;
    birthDate: string | null;
    relationship: string | null;
  };
  guardianSummary: {
    fullName: string;
    documentType: string | null;
    documentNumber: string | null;
    phone: string | null;
    email: string | null;
    relationship: string | null;
  } | null;
  desiredOffer: {
    academicYearId: string | null;
    academicYearName: string | null;
    campusId: string | null;
    campusName: string | null;
    shiftId: string | null;
    shiftName: string | null;
    gradeLevelId: string | null;
    gradeLevelName: string | null;
  };
  canCancel: boolean;
  canDownloadPdf: boolean;
}

export interface GuardianProfilePrefill {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  documentType: string;
  documentNumber: string;
  address: string;
  residenceZone: 'URBANA' | 'RURAL';
  hasPassword: boolean;
}

interface MyInscriptionsPanelProps {
  token: string;
  items: MyInscriptionItem[];
  loading: boolean;
  canStartNew: boolean;
  hasPlatformPortalAccess: boolean;
  onRefresh: () => Promise<void> | void;
  onStartNewInscription: () => void;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MyInscriptionsPanel({
  token,
  items,
  loading,
  canStartNew,
  hasPlatformPortalAccess,
  onRefresh,
  onStartNewInscription,
}: MyInscriptionsPanelProps) {
  const toast = useToast();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  async function handleDownloadPdf(item: MyInscriptionItem) {
    setDownloadingId(item.id);
    try {
      const { blob, filename } = await apiDownloadBlob(
        `/api/public/register/my-requests/${encodeURIComponent(item.id)}/pdf`,
        { token },
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        filename || `Comprobante_Inscripcion_${item.radicadoCode.replace(/[^A-Za-z0-9_-]/g, '')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success('Comprobante PDF descargado', item.radicadoCode);
    } catch (err) {
      toast.error(
        'No se pudo descargar el PDF',
        err instanceof Error ? err.message : 'Intenta nuevamente.',
      );
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleCancelRequest(item: MyInscriptionItem) {
    setCancellingId(item.id);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/public/register/my-requests/${encodeURIComponent(item.id)}/cancel`,
        {
          method: 'POST',
          token,
          body: { reason: 'Retirada por el acudiente desde Mis Inscripciones' },
        },
      );
      setConfirmCancelId(null);
      toast.success('Solicitud retirada', res.message);
      await onRefresh();
    } catch (err) {
      toast.error(
        'No se pudo retirar la solicitud',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900">Mis Inscripciones</h3>
          <p className="text-xs text-slate-500">
            Consulta el estado de tus solicitudes radicadas, descarga tus comprobantes PDF o
            inscribe a otro estudiante con esta misma cuenta de acudiente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasPlatformPortalAccess && (
            <Link
              href="/familia"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Ir al Portal Familias
            </Link>
          )}
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          {canStartNew && (
            <button
              type="button"
              onClick={onStartNewInscription}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-95"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Plus className="h-4 w-4" />
              Nueva inscripción
            </button>
          )}
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center space-y-3">
          <GraduationCap className="mx-auto h-10 w-10 text-slate-400" />
          <p className="text-sm font-bold text-slate-800">
            Aún no tienes inscripciones radicadas con esta cuenta
          </p>
          <p className="mx-auto max-w-md text-xs text-slate-500">
            Tu cuenta de acudiente ya está verificada. Haz clic en el botón para iniciar la
            inscripción de tu estudiante en pocos pasos.
          </p>
          {canStartNew && (
            <button
              type="button"
              onClick={onStartNewInscription}
              className="mt-2 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Plus className="h-4 w-4" />
              Inscribir un estudiante ahora
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isConfirming = confirmCancelId === item.id;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                        {item.radicadoCode}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          item.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : item.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-800'
                              : item.status === 'CANCELLED'
                                ? 'bg-slate-200 text-slate-700'
                                : item.waitlisted
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-blue-100 text-blue-900'
                        }`}
                      >
                        {item.status === 'APPROVED' ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : item.status === 'REJECTED' ? (
                          <XCircle className="h-3 w-3" />
                        ) : item.status === 'CANCELLED' ? (
                          <Ban className="h-3 w-3" />
                        ) : item.waitlisted ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {item.statusLabel}
                      </span>
                      {item.emailVerified && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          Verificado
                        </span>
                      )}
                    </div>

                    <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <User className="h-4 w-4 text-slate-400" />
                      {item.studentSummary.fullName}
                      {item.studentSummary.documentNumber && (
                        <span className="font-mono text-xs font-normal text-slate-500">
                          ({item.studentSummary.documentType || 'DOC'}{' '}
                          {item.studentSummary.documentNumber})
                        </span>
                      )}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      {item.desiredOffer.gradeLevelName && (
                        <span>
                          <strong>Grado:</strong> {item.desiredOffer.gradeLevelName}
                        </span>
                      )}
                      {item.desiredOffer.campusName && (
                        <span>
                          <strong>Sede:</strong> {item.desiredOffer.campusName}
                        </span>
                      )}
                      {item.desiredOffer.shiftName && (
                        <span>
                          <strong>Jornada:</strong> {item.desiredOffer.shiftName}
                        </span>
                      )}
                      {item.desiredOffer.academicYearName && (
                        <span>
                          <strong>Año:</strong> {item.desiredOffer.academicYearName}
                        </span>
                      )}
                    </div>

                    <p className="flex items-center gap-1 text-[11px] text-slate-500">
                      <CalendarClock className="h-3 w-3" />
                      Radicada el {formatDate(item.createdAt)}
                      {item.reviewedAt ? ` · Revisada el ${formatDate(item.reviewedAt)}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.canDownloadPdf && (
                      <button
                        type="button"
                        disabled={downloadingId === item.id}
                        onClick={() => void handleDownloadPdf(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                        style={{ backgroundColor: 'var(--brand-primary)' }}
                      >
                        {downloadingId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        Comprobante PDF
                      </button>
                    )}

                    {item.canCancel && !isConfirming && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Retirar
                      </button>
                    )}
                  </div>
                </div>

                {item.status === 'REJECTED' && item.rejectionReason && (
                  <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
                    <strong>Observación de Secretaría:</strong> {item.rejectionReason}
                    {canStartNew && (
                      <span className="ml-1 text-rose-700">
                        Puedes radicar una nueva solicitud corregida si cumples con los requisitos.
                      </span>
                    )}
                  </div>
                )}

                {isConfirming && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                    <span>
                      <strong>¿Confirmas retirar la solicitud {item.radicadoCode}?</strong> Quedará
                      cancelada y podrás radicar una nueva con sede, jornada o grado corregidos.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        disabled={cancellingId === item.id}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Conservar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancelRequest(item)}
                        disabled={cancellingId === item.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        {cancellingId === item.id && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        Sí, retirar solicitud
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
