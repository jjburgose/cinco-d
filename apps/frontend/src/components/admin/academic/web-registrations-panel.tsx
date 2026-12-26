'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  MailCheck,
  RefreshCw,
  SlidersHorizontal,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { formatAcademicGroupShortLabel } from '@cincod/shared-validation';
import { DataTable } from '@/components/ui/data-table';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { RegistrationReconciliationData } from './types';

export interface WebRegistrationRequestItem {
  id: string;
  email: string;
  requestedRoleCode: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  documentType?: string | null;
  documentNumber?: string | null;
  status: string;
  createdAt: string;
  reconciliation?: RegistrationReconciliationData;
}

interface WebRegistrationsPanelProps {
  token: string;
  schoolName?: string;
  defaultUpdateGuardianContact?: boolean;
  onPendingCountChange?: (count: number) => void;
  onApprovedInscription?: () => Promise<void> | void;
  onGoToPublicAdmissionsConfig?: () => void;
}

export function WebRegistrationsPanel({
  token,
  schoolName,
  defaultUpdateGuardianContact = true,
  onPendingCountChange,
  onApprovedInscription,
  onGoToPublicAdmissionsConfig,
}: WebRegistrationsPanelProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<WebRegistrationRequestItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    'PENDING' | 'ALL' | 'APPROVED' | 'REJECTED' | 'CANCELLED'
  >('PENDING');
  const [reviewing, setReviewing] = useState<WebRegistrationRequestItem | null>(null);
  const [approvalOpts, setApprovalOpts] = useState({
    updateExistingGuardianContact: defaultUpdateGuardianContact,
    createInscription: true,
    academicGroupId: '',
  });
  const [busy, setBusy] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiFetch<WebRegistrationRequestItem[]>('/api/admin/registrations', {
        token,
      });
      setItems(list);
      onPendingCountChange?.(list.filter((r) => r.status === 'PENDING').length);
    } catch (err) {
      toast.error(
        'No se pudieron cargar las solicitudes web',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast, onPendingCountChange]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return items;
    return items.filter((i) => i.status === statusFilter);
  }, [items, statusFilter]);

  function openReview(item: WebRegistrationRequestItem) {
    setReviewing(item);
    setApprovalOpts({
      updateExistingGuardianContact: defaultUpdateGuardianContact,
      createInscription: Boolean(item.reconciliation?.admissionsEnabled),
      academicGroupId: item.reconciliation?.matchingGroups?.[0]?.id ?? '',
    });
  }

  async function handleAction(
    id: string,
    action: 'approve' | 'reject',
    custom?: typeof approvalOpts,
  ) {
    setBusy(true);
    try {
      const res = await apiFetch<{
        status: string;
        reconciliation?: {
          enrollmentCode?: string | null;
          guardianContactUpdated?: boolean;
        };
      }>(`/api/admin/registrations/${id}/${action}`, {
        method: 'POST',
        token,
        body:
          action === 'reject'
            ? { reason: 'Rechazada desde bandeja de Solicitudes Web' }
            : {
                updateExistingGuardianContact: custom?.updateExistingGuardianContact ?? true,
                createInscription: custom?.createInscription ?? true,
                ...(custom?.academicGroupId ? { academicGroupId: custom.academicGroupId } : {}),
              },
      });
      setReviewing(null);
      if (action === 'approve') {
        const notes = ['Solicitud aprobada'];
        if (res.reconciliation?.enrollmentCode) {
          notes.push(`Inscripción ${res.reconciliation.enrollmentCode} creada`);
        }
        toast.success('Inscripción web aprobada', notes.join(' · '));
        await onApprovedInscription?.();
      } else {
        toast.info('Solicitud rechazada', 'La solicitud fue marcada como rechazada.');
      }
      await loadRequests();
    } catch (err) {
      toast.error('Error procesando solicitud', err instanceof Error ? err.message : '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 text-xs text-blue-950">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-blue-700" />
          <span>
            Solicitudes enviadas desde el portal público (<code>/inscripciones</code>). Al aprobar, el
            sistema reconcilia sin duplicados al estudiante y acudiente y crea automáticamente la
            inscripción <strong>INSCRITO</strong> en la Bandeja de Inscritos.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <SearchableSelect
              value={statusFilter}
              onValueChange={(v) =>
                setStatusFilter(v as 'PENDING' | 'ALL' | 'APPROVED' | 'REJECTED' | 'CANCELLED')
              }
              options={[
                {
                  value: 'PENDING',
                  label: `Pendientes (${items.filter((i) => i.status === 'PENDING').length})`,
                },
                { value: 'ALL', label: `Todas (${items.length})` },
                {
                  value: 'APPROVED',
                  label: `Aprobadas (${items.filter((i) => i.status === 'APPROVED').length})`,
                },
                {
                  value: 'REJECTED',
                  label: `Rechazadas (${items.filter((i) => i.status === 'REJECTED').length})`,
                },
                {
                  value: 'CANCELLED',
                  label: `Retiradas (${items.filter((i) => i.status === 'CANCELLED').length})`,
                },
              ]}
            />
          </div>
          {onGoToPublicAdmissionsConfig && (
            <button
              type="button"
              onClick={onGoToPublicAdmissionsConfig}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Configuración Web
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadRequests()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Recargar
          </button>
        </div>
      </div>

      {loading && items.length === 0 ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
        </div>
      ) : (
        <DataTable
          title="Solicitudes Web de Inscripción y Registro"
          exportFilename="solicitudes_web_inscripcion"
          schoolName={schoolName}
          data={filtered}
          getRowKey={(r) => r.id}
          defaultPageSize={10}
          searchPlaceholder="Buscar por radicado, nombre, documento, correo o grado..."
          emptyMessage="No hay solicitudes web en este estado."
          columns={[
            {
              key: 'applicant',
              header: 'Aspirante / Radicado',
              render: (r) => {
                const extra = r.reconciliation?.extraInfo;
                const stCand = r.reconciliation?.studentCandidate;
                const isGuardianOwned = r.requestedRoleCode === 'GUARDIAN' && Boolean(stCand);
                const primaryDisplayName = isGuardianOwned && stCand
                  ? [stCand.firstName, stCand.middleName, stCand.lastName, stCand.secondLastName]
                      .filter(Boolean)
                      .join(' ')
                  : `${r.firstName} ${r.lastName}`.trim();
                const primaryDoc = isGuardianOwned && stCand
                  ? `${stCand.documentType} ${stCand.documentNumber}`
                  : r.documentNumber
                    ? `${r.documentType || 'DOC'} ${r.documentNumber}`
                    : '';
                return (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-bold text-slate-900">{primaryDisplayName}</p>
                      {extra?.radicadoCode && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                          {extra.radicadoCode}
                        </span>
                      )}
                      {extra?.waitlisted && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          Lista de espera
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-slate-500">
                      {primaryDoc ? `${primaryDoc} · ` : ''}
                      {r.email}
                    </p>
                    {isGuardianOwned && (
                      <p className="text-[11px] text-slate-600">
                        Acudiente: <strong>{r.firstName} {r.lastName}</strong>
                        {r.phone ? ` · ${r.phone}` : ''}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {extra?.emailVerified ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <MailCheck className="h-3 w-3" />
                          Correo verificado
                        </span>
                      ) : extra?.otpBypassed ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          Envío directo (sin OTP)
                        </span>
                      ) : null}
                      {extra?.previousSchoolName && (
                        <span className="text-[10px] text-slate-500">
                          Procedencia: <strong>{extra.previousSchoolName}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                );
              },
              exportValue: (r) =>
                `${r.reconciliation?.extraInfo?.radicadoCode ?? ''} ${r.firstName} ${r.lastName} (${r.email})`,
            },
            {
              key: 'offer',
              header: 'Oferta Solicitada',
              render: (r) => {
                const off = r.reconciliation?.desiredOffer;
                if (!off?.gradeLevelName && !off?.campusName) {
                  return <span className="text-[11px] text-slate-400">Solo cuenta ({r.requestedRoleCode})</span>;
                }
                return (
                  <div className="text-xs">
                    <p className="font-semibold text-slate-800">
                      {off.gradeLevelName || 'Grado por definir'} · {off.shiftName || '—'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {off.academicYearName || ''} {off.campusName ? `· ${off.campusName}` : ''}
                    </p>
                  </div>
                );
              },
              exportValue: (r) => {
                const off = r.reconciliation?.desiredOffer;
                return `${off?.academicYearName ?? ''} ${off?.campusName ?? ''} ${off?.shiftName ?? ''} ${off?.gradeLevelName ?? ''}`.trim();
              },
            },
            {
              key: 'status',
              header: 'Estado',
              render: (r) =>
                r.status === 'PENDING' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                    <Clock className="h-3 w-3" />
                    Pendiente
                  </span>
                ) : r.status === 'APPROVED' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" />
                    Aprobada
                  </span>
                ) : r.status === 'CANCELLED' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                    <X className="h-3 w-3" />
                    Retirada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold text-rose-800">
                    <XCircle className="h-3 w-3" />
                    Rechazada
                  </span>
                ),
              exportValue: (r) => r.status,
            },
            {
              key: 'actions',
              header: 'Acciones',
              excludeFromExport: true,
              render: (r) =>
                r.status === 'PENDING' ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openReview(r)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Revisar y Aprobar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`¿Rechazar la solicitud de ${r.firstName} ${r.lastName}?`)) {
                          void handleAction(r.id, 'reject');
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Rechazar
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-400">Procesada</span>
                ),
            },
          ]}
        />
      )}

      {/* Modal de revisión y reconciliación */}
      {reviewing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Revisar Inscripción Web — {reviewing.firstName} {reviewing.lastName}
                </h3>
                <p className="text-xs text-slate-500">
                  {reviewing.email}
                  {reviewing.reconciliation?.extraInfo?.radicadoCode
                    ? ` · Radicado ${reviewing.reconciliation.extraInfo.radicadoCode}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewing(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {reviewing.reconciliation?.extraInfo?.waitlisted && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 font-semibold text-amber-950">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Esta solicitud ingresó desde Lista de Espera porque el grado no tenía cupos libres al momento del envío.
                </div>
              )}

              {reviewing.reconciliation?.studentCandidate && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-slate-900">Datos del Estudiante</p>
                    {reviewing.reconciliation.existingStudent ? (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                        Ya existe ({reviewing.reconciliation.existingStudent.studentCode}) — se reutilizará
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        Se creará ficha básica nueva
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-700">
                    <strong>
                      {reviewing.reconciliation.studentCandidate.firstName}{' '}
                      {reviewing.reconciliation.studentCandidate.lastName}
                    </strong>{' '}
                    · {reviewing.reconciliation.studentCandidate.documentType}{' '}
                    {reviewing.reconciliation.studentCandidate.documentNumber}
                    {reviewing.reconciliation.studentCandidate.birthDate
                      ? ` · Nac: ${reviewing.reconciliation.studentCandidate.birthDate}`
                      : ''}
                  </p>
                </div>
              )}

              {/* Procedencia y datos complementarios */}
              {(reviewing.reconciliation?.extraInfo?.previousSchoolName ||
                reviewing.reconciliation?.extraInfo?.epsName ||
                reviewing.reconciliation?.extraInfo?.needsEducationalSupport) && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                  <p className="font-bold text-slate-900">Información Adicional Reportada</p>
                  {reviewing.reconciliation.extraInfo.previousSchoolName && (
                    <p className="text-slate-700">
                      Colegio de procedencia:{' '}
                      <strong>{reviewing.reconciliation.extraInfo.previousSchoolName}</strong>
                      {reviewing.reconciliation.extraInfo.previousGradeLabel
                        ? ` (Último grado: ${reviewing.reconciliation.extraInfo.previousGradeLabel})`
                        : ''}
                    </p>
                  )}
                  {(reviewing.reconciliation.extraInfo.epsName ||
                    reviewing.reconciliation.extraInfo.bloodType) && (
                    <p className="text-slate-700">
                      EPS: <strong>{reviewing.reconciliation.extraInfo.epsName || '—'}</strong> ·
                      Grupo sanguíneo:{' '}
                      <strong>{reviewing.reconciliation.extraInfo.bloodType || '—'}</strong>
                    </p>
                  )}
                  {reviewing.reconciliation.extraInfo.needsEducationalSupport && (
                    <p className="text-indigo-900">
                      <strong>Requiere apoyo educativo / PIAR:</strong>{' '}
                      {reviewing.reconciliation.extraInfo.educationalSupportNote || 'Sí (sin detalle adicional)'}
                    </p>
                  )}
                </div>
              )}

              {reviewing.reconciliation?.guardianCandidate && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="font-bold text-slate-900">Acudiente Principal</p>
                    {reviewing.reconciliation.existingGuardian ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        Ya existe — sin duplicados
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        Nuevo acudiente
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-700">
                    <strong>
                      {reviewing.reconciliation.guardianCandidate.firstName}{' '}
                      {reviewing.reconciliation.guardianCandidate.lastName}
                    </strong>{' '}
                    · {reviewing.reconciliation.guardianCandidate.documentType}{' '}
                    {reviewing.reconciliation.guardianCandidate.documentNumber} (
                    {reviewing.reconciliation.guardianCandidate.relationship})
                    {reviewing.reconciliation.guardianCandidate.phone
                      ? ` · Tel: ${reviewing.reconciliation.guardianCandidate.phone}`
                      : ''}
                  </p>
                  {reviewing.reconciliation.existingGuardian && (
                    <label className="mt-2 inline-flex items-center gap-2 font-semibold text-amber-950">
                      <input
                        type="checkbox"
                        checked={approvalOpts.updateExistingGuardianContact}
                        onChange={(e) =>
                          setApprovalOpts((p) => ({
                            ...p,
                            updateExistingGuardianContact: e.target.checked,
                          }))
                        }
                      />
                      Actualizar dirección, teléfono y correo del acudiente existente
                    </label>
                  )}
                </div>
              )}

              {reviewing.reconciliation?.admissionsEnabled &&
                reviewing.reconciliation?.studentCandidate && (
                  <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5">
                    <label className="inline-flex items-center gap-2 font-bold text-indigo-950">
                      <input
                        type="checkbox"
                        checked={approvalOpts.createInscription}
                        onChange={(e) =>
                          setApprovalOpts((p) => ({ ...p, createInscription: e.target.checked }))
                        }
                      />
                      Crear inscripción (estado INSCRITO) al aprobar
                    </label>
                    {reviewing.reconciliation.desiredOffer.gradeLevelName && (
                      <p className="text-indigo-900">
                        Oferta solicitada:{' '}
                        <strong>
                          {reviewing.reconciliation.desiredOffer.academicYearName} ·{' '}
                          {reviewing.reconciliation.desiredOffer.campusName} ·{' '}
                          {reviewing.reconciliation.desiredOffer.shiftName} ·{' '}
                          {reviewing.reconciliation.desiredOffer.gradeLevelName}
                        </strong>
                      </p>
                    )}
                    {approvalOpts.createInscription &&
                      reviewing.reconciliation.matchingGroups.length > 0 && (
                        <FormField label="Grupo inicial para la inscripción">
                          <SearchableSelect
                            value={approvalOpts.academicGroupId}
                            onValueChange={(val) =>
                              setApprovalOpts((p) => ({ ...p, academicGroupId: val }))
                            }
                            options={reviewing.reconciliation.matchingGroups.map((g) => ({
                              value: g.id,
                              label: `${formatAcademicGroupShortLabel(g)} — ${g.enrolledCount}/${g.maxCapacity} mat.`,
                            }))}
                          />
                        </FormField>
                      )}
                  </div>
                )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setReviewing(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAction(reviewing.id, 'approve', approvalOpts)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {busy ? 'Aprobando...' : 'Aprobar y Reconciliar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
