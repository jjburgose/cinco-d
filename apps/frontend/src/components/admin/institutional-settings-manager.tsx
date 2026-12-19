'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  CalendarCheck,
  Hash,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Users,
} from 'lucide-react';
import {
  DEFAULT_INSTITUTIONAL_SETTINGS,
  type InstitutionalSettings,
} from '@cincod/shared-validation';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

interface InstitutionalSettingsManagerProps {
  token: string;
  initialSettings?: InstitutionalSettings | null;
  onUpdated?: (next: InstitutionalSettings) => void;
}

export function InstitutionalSettingsManager({
  token,
  initialSettings,
  onUpdated,
}: InstitutionalSettingsManagerProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'ADMISSIONS' | 'ATTENDANCE_SIMPADE' | 'EVALUATION_CODES'>(
    'ADMISSIONS',
  );
  const [loading, setLoading] = useState(!initialSettings);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<InstitutionalSettings>(
    initialSettings ?? DEFAULT_INSTITUTIONAL_SETTINGS,
  );

  useEffect(() => {
    let cancelled = false;
    apiFetch<InstitutionalSettings>('/api/admin/institutional-settings', { token })
      .then((data) => {
        if (!cancelled) {
          setSettings(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoading(false);
          toast.error(
            'Error cargando configuración global',
            err instanceof Error ? err.message : '',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, toast]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await apiFetch<InstitutionalSettings>('/api/admin/institutional-settings', {
        method: 'PATCH',
        token,
        body: settings,
      });
      setSettings(updated);
      onUpdated?.(updated);
      toast.success(
        'Configuración global guardada',
        'Las reglas operativas ya están vigentes en toda la institución.',
      );
    } catch (err) {
      toast.error(
        'No se pudo guardar la configuración',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSaving(false);
    }
  }

  function handleRestoreDefaults() {
    setSettings({ ...DEFAULT_INSTITUTIONAL_SETTINGS });
    toast.info(
      'Valores sugeridos cargados',
      'Presiona "Guardar Configuración Global" para aplicarlos.',
    );
  }

  if (loading) {
    return (
      <div className="flex justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Sliders className="h-5 w-5 text-blue-600" />
            Configuración Global de la Institución
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Administra el comportamiento operativo de cupos, inscripciones, matrículas, acudientes,
            alertas de asistencia/SIMPADE, auditoría de periodos cerrados y prefijos institucionales.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar sugeridos
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <Save className="h-4 w-4" />
            {saving ? 'Guardando...' : 'Guardar Configuración Global'}
          </button>
        </div>
      </div>

      <FormTabs
        activeTab={tab}
        onChange={(id) => setTab(id as typeof tab)}
        tabs={[
          { id: 'ADMISSIONS', label: 'Inscripciones, Matrículas y Cupos', icon: Users },
          { id: 'ATTENDANCE_SIMPADE', label: 'Asistencia, SIMAT y SIMPADE', icon: CalendarCheck },
          { id: 'EVALUATION_CODES', label: 'Evaluación 5D, Auditoría y Códigos', icon: Hash },
        ]}
      />

      {tab === 'ADMISSIONS' && (
        <div className="space-y-4">
          <div className="grid gap-3.5 md:grid-cols-2">
            <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.enforceGroupCapacity}
                onChange={(e) =>
                  setSettings({ ...settings, enforceGroupCapacity: e.target.checked })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Bloquear matrícula al alcanzar cupo máximo del grupo
                </strong>
                <span className="mt-1 block text-slate-600">
                  <strong>Desactivado (por defecto):</strong> cuando un grupo está lleno se muestra
                  una advertencia visible de sobrecupo, pero el proceso no se bloquea.{' '}
                  <strong>Activado:</strong> impide superar el cupo máximo mediante bloqueo{' '}
                  <code>FOR UPDATE</code>.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.requirePrimaryGuardianOnEnrollment}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    requirePrimaryGuardianOnEnrollment: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Exigir acudiente principal obligatorio al matricular
                </strong>
                <span className="mt-1 block text-slate-600">
                  Si está desactivado, se permite matricular sin acudiente mostrando la etiqueta
                  &ldquo;Falta acudiente&rdquo;. Si se activa, el sistema exige vincular un
                  acudiente principal antes de confirmar la matrícula.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.allowDirectEnrollmentWithoutInscription}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allowDirectEnrollmentWithoutInscription: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Permitir matrícula directa sin inscripción previa
                </strong>
                <span className="mt-1 block text-slate-600">
                  Habilita matricular estudiantes directamente aunque el módulo de Inscripciones esté
                  activo. Si se desactiva, secretaría deberá inscribir primero al aspirante.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.requireGroupOnInscription}
                onChange={(e) =>
                  setSettings({ ...settings, requireGroupOnInscription: e.target.checked })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Exigir selección explícita de grupo al inscribir
                </strong>
                <span className="mt-1 block text-slate-600">
                  Desactivado: el grupo es opcional durante la inscripción (se selecciona o confirma
                  al matricular). Activado: obliga a indicar el grupo desde el paso de inscripción.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.allowGuardianContactAutoUpdateOnApproval}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allowGuardianContactAutoUpdateOnApproval: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Actualizar contacto de acudientes existentes por defecto al aprobar registro público
                </strong>
                <span className="mt-1 block text-slate-600">
                  Pre-marca la opción de actualizar dirección, teléfono y correo cuando una
                  solicitud pública coincide con un acudiente ya registrado.
                </span>
              </span>
            </label>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <FormField
                label="Cupo máximo sugerido al crear nuevos grupos"
                hint="Valor inicial sugerido en creación individual y generador de matriz masiva (1–200)."
              >
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={settings.defaultGroupCapacity}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultGroupCapacity: Number(e.target.value) || 35,
                    })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>
            </div>
          </div>
        </div>
      )}

      {tab === 'ATTENDANCE_SIMPADE' && (
        <div className="space-y-4">
          <div className="grid gap-3.5 md:grid-cols-2">
            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.simatInteroperability}
                onChange={(e) =>
                  setSettings({ ...settings, simatInteroperability: e.target.checked })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Indicadores de completitud SIMAT
                </strong>
                <span className="mt-1 block text-slate-600">
                  Evalúa completitud de campos normativos (EPS, estrato, zona, documento, acudiente)
                  en fichas estudiantiles y el panel ejecutivo.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <input
                type="checkbox"
                checked={settings.simpadeInteroperability}
                onChange={(e) =>
                  setSettings({ ...settings, simpadeInteroperability: e.target.checked })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Prevención de deserción y alertas tempranas SIMPADE
                </strong>
                <span className="mt-1 block text-slate-600">
                  Emite notificaciones SSE automáticas a orientación y coordinación ante riesgo
                  alto/crítico o acumulación de inasistencias.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs md:col-span-2">
              <input
                type="checkbox"
                checked={settings.autoSyncAttendanceToGradebook}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    autoSyncAttendanceToGradebook: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Sincronizar automáticamente inasistencias hacia planillas de calificación 5D
                </strong>
                <span className="mt-1 block text-slate-600">
                  Al guardar la toma de lista diaria o por asignatura, actualiza el contador de
                  faltas del periodo en las planillas académicas.
                </span>
              </span>
            </label>
          </div>

          <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
            <FormField
              label="Faltas para Alerta Temprana SSE"
              icon={ShieldAlert}
              hint="Inasistencias en el periodo que disparan alerta preventiva (1–30)."
            >
              <input
                type="number"
                min={1}
                max={30}
                value={settings.attendanceAlertThreshold}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    attendanceAlertThreshold: Number(e.target.value) || 3,
                  })
                }
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField
              label="Faltas para Riesgo Crítico"
              hint="Inasistencias que marcan nivel CRÍTICO en reportes de asistencia (2–50)."
            >
              <input
                type="number"
                min={2}
                max={50}
                value={settings.attendanceHighRiskAbsences}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    attendanceHighRiskAbsences: Number(e.target.value) || 5,
                  })
                }
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField
              label="Asistencia Mínima Esperada (%)"
              hint="Porcentaje mínimo aceptable antes de clasificar en seguimiento (50–100%)."
            >
              <input
                type="number"
                min={50}
                max={100}
                value={settings.attendanceMinRatePct}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    attendanceMinRatePct: Number(e.target.value) || 85,
                  })
                }
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>
        </div>
      )}

      {tab === 'EVALUATION_CODES' && (
        <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
          <FormField
            label="Mínimo caracteres justificación periodo cerrado (ABAC-03)"
            hint="Longitud mínima obligatoria al modificar notas en periodos cerrados (5–100)."
          >
            <input
              type="number"
              min={5}
              max={100}
              value={settings.closedPeriodJustificationMinLength}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  closedPeriodJustificationMinLength: Number(e.target.value) || 15,
                })
              }
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField
            label="Prefijo Códigos de Matrícula"
            hint="Ej. MAT, SJ-MAT (se genera PREFIJO-AÑO-XXXXXX)."
          >
            <input
              maxLength={10}
              value={settings.enrollmentCodePrefix}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  enrollmentCodePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                })
              }
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField
            label="Prefijo Códigos de Inscripción"
            hint="Ej. INS, ADM (se genera PREFIJO-AÑO-XXXXXX)."
          >
            <input
              maxLength={10}
              value={settings.inscriptionCodePrefix}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  inscriptionCodePrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                })
              }
              className={fieldInputClass(false)}
            />
          </FormField>
        </div>
      )}
    </form>
  );
}
