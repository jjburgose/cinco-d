'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  GraduationCap,
  Info,
  Loader2,
  Save,
  Square,
  X,
} from 'lucide-react';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { EnrollmentItem, EnrollmentRequirementsChecklistResponse } from './types';

interface EnrollmentRequirementsModalProps {
  token: string;
  enrollment: EnrollmentItem;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function EnrollmentRequirementsModal({
  token,
  enrollment,
  onClose,
  onSaved,
}: EnrollmentRequirementsModalProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<EnrollmentRequirementsChecklistResponse | null>(null);
  const [checksMap, setChecksMap] = useState<Record<string, boolean>>({});
  const [observations, setObservations] = useState(enrollment.observations ?? '');

  const fetchChecklist = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<EnrollmentRequirementsChecklistResponse>(
        `/api/enrollments/${enrollment.id}/requirements`,
        { token },
      );
      setData(res);
      const nextChecks: Record<string, boolean> = {};
      for (const item of res.items) {
        nextChecks[item.requirementId] = item.isSubmitted;
      }
      setChecksMap(nextChecks);
      setObservations(res.enrollment.observations ?? '');
    } catch (err) {
      toast.error(
        'Error cargando requisitos del estudiante',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, enrollment.id, toast]);

  useEffect(() => {
    void fetchChecklist();
  }, [fetchChecklist]);

  const items = data?.items ?? [];
  const totalCount = items.length;
  const submittedCount = items.filter((i) => checksMap[i.requirementId] !== false).length;
  const pendingCount = totalCount - submittedCount;
  const isReadOnly = Boolean(data?.enrollment.isReadOnly);

  function toggleAll(submitted: boolean) {
    if (isReadOnly) return;
    const next: Record<string, boolean> = {};
    for (const item of items) {
      next[item.requirementId] = submitted;
    }
    setChecksMap(next);
  }

  async function handleSave() {
    if (!data || isReadOnly) return;
    setSaving(true);
    try {
      const res = await apiFetch<EnrollmentRequirementsChecklistResponse>(
        `/api/enrollments/${enrollment.id}/requirements`,
        {
          method: 'PUT',
          token,
          body: {
            observations: observations.trim() || null,
            checks: items.map((item) => ({
              requirementId: item.requirementId,
              isSubmitted: checksMap[item.requirementId] !== false,
            })),
          },
        },
      );
      toast.success(
        totalCount > 0 ? 'Requisitos y observaciones guardados' : 'Observaciones guardadas',
        totalCount === 0
          ? 'Las observaciones de la matrícula fueron actualizadas.'
          : res.summary.pendingCount > 0
            ? `${res.summary.submittedCount} presentado(s) · ${res.summary.pendingCount} pendiente(s) marcados para seguimiento.`
            : 'Todos los requisitos quedaron al día.',
      );
      await onSaved();
      onClose();
    } catch (err) {
      toast.error('No se pudieron guardar los cambios', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="enrollment-req-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h2
              id="enrollment-req-modal-title"
              className="flex items-center gap-2 text-base font-bold text-slate-900"
            >
              <ClipboardCheck className="h-5 w-5 text-blue-600" />
              Requisitos y Observaciones de Matrícula
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              <strong>{enrollment.student.fullName}</strong> · {enrollment.student.documentType}{' '}
              {enrollment.student.documentNumber} ·{' '}
              <span className="font-mono font-semibold text-indigo-800">
                {enrollment.enrollmentCode}
              </span>{' '}
              ({enrollment.academicGroup.gradeLevel.name})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Cerrar ventana"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Contenido scrollable */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {loading && !data ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            </div>
          ) : data ? (
            <>
              {/* Nivel del estudiante (solo lectura) + resumen de verificación */}
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-1.5 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-600">
                    <GraduationCap className="h-3.5 w-3.5 text-blue-600" />
                    Nivel educativo del estudiante
                  </span>
                  <p className="text-sm font-bold text-slate-900">
                    {data.enrollment.gradeEducationLevelLabel}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Grado: <strong>{data.enrollment.gradeName}</strong> · Aplican únicamente los
                    requisitos configurados para este nivel.
                  </p>
                </div>

                <div className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-600">Resumen de verificación</span>
                    {totalCount === 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                        <Info className="h-3 w-3" />
                        Sin requisitos
                      </span>
                    ) : pendingCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                        <AlertTriangle className="h-3 w-3" />
                        {pendingCount} pendiente(s)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        Requisitos completos
                      </span>
                    )}
                  </div>
                  {totalCount > 0 ? (
                    <p className="text-[11px] text-slate-500">
                      <strong>{submittedCount}</strong> de <strong>{totalCount}</strong> marcados como
                      presentados. Desmarca únicamente los que queden <strong>pendientes</strong>.
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      No hay requisitos configurados para{' '}
                      <strong>{data.enrollment.gradeEducationLevelLabel}</strong>.
                    </p>
                  )}
                  {!isReadOnly && items.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => toggleAll(true)}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <CheckSquare className="h-3 w-3" />
                        Marcar todos
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleAll(false)}
                        className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <Square className="h-3 w-3" />
                        Desmarcar todos
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Checklist o indicación de que no hay requisitos configurados */}
              {items.length === 0 ? (
                <div className="flex items-start gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-xs text-slate-600">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <div>
                    <p className="font-bold text-slate-800">
                      No se han configurado requisitos para el nivel{' '}
                      {data.enrollment.gradeEducationLevelLabel}.
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Para habilitar la lista de chequeo en este nivel, agrégala desde{' '}
                      <strong>Configuración → Requisitos de Matrícula</strong>. Mientras tanto,
                      puedes registrar observaciones de la matrícula abajo.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {items.map((item, idx) => {
                    const checked = checksMap[item.requirementId] !== false;
                    return (
                      <label
                        key={item.requirementId}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 text-xs transition ${
                          checked
                            ? 'border-slate-200 bg-white hover:bg-slate-50'
                            : 'border-amber-300 bg-amber-50/80 hover:bg-amber-50'
                        } ${isReadOnly ? 'cursor-default opacity-80' : ''}`}
                      >
                        <input
                          type="checkbox"
                          disabled={isReadOnly}
                          checked={checked}
                          onChange={(e) =>
                            setChecksMap((prev) => ({
                              ...prev,
                              [item.requirementId]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600"
                        />
                        <div className="flex-1">
                          <span className={checked ? 'text-slate-800' : 'font-semibold text-amber-950'}>
                            <span className="mr-1.5 font-mono text-[10px] text-slate-400">
                              {idx + 1}.
                            </span>
                            {item.description}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            checked
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {checked ? 'Presentado' : 'Pendiente'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* Observaciones de la Matrícula */}
              <div className="border-t border-slate-200 pt-3">
                <FormField
                  label="Observaciones de la Matrícula"
                  hint="Se guarda junto con la verificación de requisitos y también aparece en la Ficha Oficial de Matrícula PDF."
                >
                  <textarea
                    rows={3}
                    maxLength={4000}
                    disabled={isReadOnly}
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    placeholder="Ej. Compromiso de entrega de certificado de 5° antes del 15 de febrero; observación de acudiente..."
                    className={fieldInputClass(false)}
                  />
                </FormField>
              </div>
            </>
          ) : null}
        </div>

        {/* Pie del modal */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <p className="text-[11px] text-slate-500">
            {isReadOnly
              ? 'Año lectivo finalizado (solo lectura).'
              : totalCount === 0
                ? 'Sin requisitos configurados para este nivel (puedes guardar observaciones).'
                : pendingCount > 0
                  ? `Se registrarán ${pendingCount} requisito(s) pendiente(s) para seguimiento.`
                  : 'Todos los requisitos marcados como presentados.'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
              Cerrar
            </button>
            {!isReadOnly && (
              <button
                type="button"
                disabled={saving || loading}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {saving
                  ? 'Guardando...'
                  : totalCount > 0
                    ? 'Guardar Requisitos y Observaciones'
                    : 'Guardar Observaciones'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
