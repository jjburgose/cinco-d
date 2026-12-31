'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  CalendarCheck,
  GraduationCap,
  Hash,
  HelpCircle,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Users,
} from 'lucide-react';
import {
  ANNUAL_EXAM_MODES,
  ANNUAL_EXAM_MODE_LABELS,
  LESSON_PLAN_APPROVAL_MODES,
  LESSON_PLAN_APPROVAL_MODE_LABELS,
  PERIOD_RECOVERY_RULES,
  PERIOD_RECOVERY_RULE_LABELS,
  PROMOTION_RULE_CATALOG,
  formatPromotionRuleSummary,
  getPromotionRuleMeta,
  type AnnualExamModeCode,
  type LessonPlanApprovalModeCode,
  type PromotionRuleTypeCode,
} from '@cincod/shared-types';
import {
  DEFAULT_INSTITUTIONAL_SETTINGS,
  type InstitutionalSettings,
} from '@cincod/shared-validation';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

export type InstitutionalSettingsTab =
  | 'ADMISSIONS'
  | 'PROMOTION'
  | 'ATTENDANCE_SIMPADE'
  | 'EVALUATION_5D'
  | 'REPORTS_CODES';

interface InstitutionalSettingsManagerProps {
  token: string;
  initialSettings?: InstitutionalSettings | null;
  initialTab?: InstitutionalSettingsTab;
  onUpdated?: (next: InstitutionalSettings) => void;
}

export function InstitutionalSettingsManager({
  token,
  initialSettings,
  initialTab = 'ADMISSIONS',
  onUpdated,
}: InstitutionalSettingsManagerProps) {
  const toast = useToast();
  const [tab, setTab] = useState<InstitutionalSettingsTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [loading, setLoading] = useState(!initialSettings);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<InstitutionalSettings>(
    initialSettings ?? DEFAULT_INSTITUTIONAL_SETTINGS,
  );
  const [capabilities, setCapabilities] = useState<{
    gradingProfile?: string;
    allowAttendance?: boolean;
    allowBehaviorModule?: boolean;
    allowLessonPlans?: boolean;
  }>({ allowAttendance: true, allowBehaviorModule: true, allowLessonPlans: false });

  useEffect(() => {
    let cancelled = false;
    apiFetch<
      InstitutionalSettings & {
        capabilities?: {
          gradingProfile?: string;
          allowAttendance?: boolean;
          allowBehaviorModule?: boolean;
          allowLessonPlans?: boolean;
        };
      }
    >('/api/admin/institutional-settings', { token })
      .then((data) => {
        if (!cancelled) {
          const { capabilities: caps, ...rest } = data;
          setSettings(rest);
          if (caps) setCapabilities(caps);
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
        onChange={(id) => setTab(id as InstitutionalSettingsTab)}
        tabs={[
          { id: 'ADMISSIONS', label: 'Inscripciones, Matrículas y Cupos', icon: Users },
          { id: 'PROMOTION', label: 'Promoción y Reprobación', icon: GraduationCap },
          { id: 'ATTENDANCE_SIMPADE', label: 'Asistencia, SIMAT y SIMPADE', icon: CalendarCheck },
          { id: 'EVALUATION_5D', label: 'Evaluación 5D y Periodos', icon: Award },
          { id: 'REPORTS_CODES', label: 'Informes, Firmas y Códigos', icon: Hash },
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

            <label className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4 text-xs md:col-span-2">
              <input
                type="checkbox"
                checked={settings.showPublicEnrollmentLookup ?? true}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    showPublicEnrollmentLookup: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <strong className="block text-slate-900">
                  Mostrar consulta pública de matrícula en la página inicial
                </strong>
                <span className="mt-1 block text-slate-600">
                  Muestra un buscador rápido en la página principal del colegio (y en su menú
                  superior) para que familias y estudiantes consulten sede, jornada, grado, grupo y
                  estado de matrícula ingresando únicamente el número de documento y la fecha de
                  nacimiento del estudiante (solo años lectivos en estado <strong>Vigente</strong> o{' '}
                  <strong>En Inscripción</strong>).
                </span>
              </span>
            </label>

            <div className="rounded-xl border border-slate-200 bg-white p-4 md:col-span-2">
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

      {tab === 'PROMOTION' && (() => {
        const selectedRuleMeta = getPromotionRuleMeta(settings.promotionRuleType);
        const usesSubjectsThreshold =
          selectedRuleMeta.usesThreshold && selectedRuleMeta.unit === 'ASIGNATURA';
        const usesAreasThreshold =
          selectedRuleMeta.usesThreshold && selectedRuleMeta.unit === 'AREA';
        const previewSummary = formatPromotionRuleSummary({
          ruleType: settings.promotionRuleType,
          failSubjectsThreshold: settings.promotionFailSubjectsThreshold,
          failAreasThreshold: settings.promotionFailAreasThreshold,
          passingScore: 3.0,
          requireGeneralAverage: settings.promotionRequireGeneralAverage,
        });

        return (
          <div className="space-y-4">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
              <div className="grid gap-4 md:grid-cols-3">
                <FormField
                  label="Criterio de Promoción y Reprobación"
                  className="md:col-span-3"
                  hint="Define cómo calcula el sistema si un estudiante aprueba (PROMOVIDO) o pierde (REPROBADO) el año lectivo vigente."
                >
                  <SearchableSelect
                    value={settings.promotionRuleType}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        promotionRuleType: e.target.value as PromotionRuleTypeCode,
                      })
                    }
                    className={fieldInputClass(false)}
                  >
                    {PROMOTION_RULE_CATALOG.map((rule) => (
                      <option key={rule.code} value={rule.code}>
                        {rule.label}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField
                  label="Asignaturas reprobadas para perder el año"
                  hint={
                    usesSubjectsThreshold
                      ? 'A partir de esta cantidad de asignaturas perdidas el estudiante reprueba el año (1–20).'
                      : 'Solo aplica cuando el criterio seleccionado incluye "+ Asignaturas".'
                  }
                >
                  <input
                    type="number"
                    min={1}
                    max={20}
                    disabled={!usesSubjectsThreshold}
                    value={settings.promotionFailSubjectsThreshold}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        promotionFailSubjectsThreshold: Math.max(1, Math.min(20, Number(e.target.value) || 3)),
                      })
                    }
                    className={`${fieldInputClass(false)} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400`}
                  />
                </FormField>

                <FormField
                  label="Áreas reprobadas para perder el año (Decreto 1290)"
                  hint={
                    usesAreasThreshold
                      ? 'A partir de esta cantidad de áreas fundamentales perdidas el estudiante reprueba (1–20).'
                      : 'Solo aplica cuando el criterio seleccionado incluye "+ Áreas".'
                  }
                >
                  <input
                    type="number"
                    min={1}
                    max={20}
                    disabled={!usesAreasThreshold}
                    value={settings.promotionFailAreasThreshold}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        promotionFailAreasThreshold: Math.max(1, Math.min(20, Number(e.target.value) || 3)),
                      })
                    }
                    className={`${fieldInputClass(false)} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400`}
                  />
                </FormField>

                <div className="flex items-center rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-950">
                  <div>
                    <p className="font-bold">Regla activa (referencia nota mín. Escala 5D)</p>
                    <p className="mt-1 text-[11px] text-indigo-900">{previewSummary}</p>
                  </div>
                </div>
              </div>

              {selectedRuleMeta.usesThreshold && (
                <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                  <input
                    type="checkbox"
                    checked={settings.promotionRequireGeneralAverage}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        promotionRequireGeneralAverage: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    <strong className="block text-slate-900">
                      Exigir también que el promedio general sea mayor o igual a la nota mínima aprobatoria
                    </strong>
                    <span className="mt-0.5 block text-slate-600">
                      Si se activa, además del límite de{' '}
                      {selectedRuleMeta.unit === 'AREA' ? 'áreas' : 'asignaturas'} perdidas, un estudiante cuyo promedio general quede por debajo de la nota mínima de la Escala 5D también será marcado como <strong>REPROBADO</strong>.
                    </span>
                  </span>
                </label>
              )}
            </div>

            {/* Cuadro de ayuda descriptivo de cada opción de Promoción y Reprobación */}
            <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-xs text-slate-800">
              <div className="flex items-start gap-2.5">
                <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
                <div>
                  <p className="font-bold text-blue-950">
                    Guía de ayuda: ¿Cómo funciona cada opción de Promoción y Reprobación?
                  </p>
                  <p className="mt-0.5 text-[11px] text-blue-900">
                    La nota mínima aprobatoria se toma automáticamente de la <strong>Escala 5D activa</strong>.
                    Todo estudiante <strong>sin notas registradas</strong> para la fuente elegida queda bloqueado hasta cargar o consolidar calificaciones, y al promocionar/reprobar pasa al año en inscripción siempre en estado <strong>INSCRITO (Antiguo)</strong>.
                  </p>
                </div>
              </div>

              <div className="grid gap-2.5 md:grid-cols-2">
                {PROMOTION_RULE_CATALOG.map((rule) => {
                  const isCurrent = rule.code === settings.promotionRuleType;
                  return (
                    <div
                      key={rule.code}
                      className={`rounded-lg border p-3 transition ${
                        isCurrent
                          ? 'border-blue-500 bg-white shadow-sm ring-1 ring-blue-200'
                          : 'border-blue-200/70 bg-white/80'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <p className="font-bold text-slate-900">{rule.label}</p>
                        {isCurrent && (
                          <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Criterio activo
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {rule.description}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                          Fuente: {rule.source === 'INFORME_FINAL' ? 'Informe Final (con nivelaciones)' : 'Promedio de Periodos'}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                          Unidad: {rule.unit === 'AREA' ? 'Áreas (Decreto 1290)' : 'Asignaturas'}
                        </span>
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">
                          {rule.usesThreshold
                            ? rule.unit === 'AREA'
                              ? `Pierde desde ${settings.promotionFailAreasThreshold} área(s)`
                              : `Pierde desde ${settings.promotionFailSubjectsThreshold} asignatura(s)`
                            : 'Pierde desde 1 asignatura'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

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

          <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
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

            <FormField
              label="Máximo de Inasistencias en Planilla (%)"
              hint="Si un estudiante supera este % de fallas en el periodo, se activa la alerta en planillas y boletines (Decreto 1290 habitual: 25%)."
            >
              <input
                type="number"
                step="0.5"
                min={0}
                max={100}
                disabled={capabilities.allowAttendance === false}
                value={settings.maxAbsencePercent ?? 25}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    maxAbsencePercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                  })
                }
                className={`${fieldInputClass(false)} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400`}
              />
            </FormField>
          </div>
        </div>
      )}

      {tab === 'EVALUATION_5D' && (
        <div className="space-y-5">
          {/* Bloque 1: Periodos, Ventanas y Auditoría */}
          <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
            <h2 className="text-sm font-bold text-slate-900">
              1. Periodos Académicos, Alertas de Cierre y Auditoría
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <FormField
                label="Cantidad de periodos por año lectivo"
                hint="Límite exacto de periodos del colegio (1–6). Al completarse se bloquea la creación de periodos adicionales."
              >
                <SearchableSelect
                  value={String(settings.academicPeriodsPerYear ?? 4)}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      academicPeriodsPerYear: Math.max(1, Math.min(6, Number(e.target.value) || 4)),
                    })
                  }
                  className={fieldInputClass(false)}
                >
                  <option value="1">1 Periodo anual (100%)</option>
                  <option value="2">2 Periodos / Semestres (50%)</option>
                  <option value="3">3 Periodos / Trimestres (33.3%)</option>
                  <option value="4">4 Periodos (25% — Decreto 1290)</option>
                  <option value="5">5 Periodos académicos (20%)</option>
                  <option value="6">6 Periodos / Bimestres (16.6%)</option>
                </SearchableSelect>
              </FormField>

              <FormField
                label="Días de aviso previo antes del cierre"
                hint="Activa la alerta amarilla de cierre próximo en planillas y portal docente (1–15 días)."
              >
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={settings.periodClosingAlertDays ?? 5}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      periodClosingAlertDays: Math.max(1, Math.min(15, Number(e.target.value) || 5)),
                    })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField
                label="Días sugeridos de nivelación tras cierre"
                hint="Días adicionales asignados automáticamente a la ventana de nivelación al crear/generar periodos (0–30)."
              >
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={settings.defaultRecoveryWindowDays ?? 7}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultRecoveryWindowDays: Math.max(
                        0,
                        Math.min(30, Number(e.target.value) || 0),
                      ),
                    })
                  }
                  className={fieldInputClass(false)}
                />
              </FormField>

              <FormField
                label="Mín. caracteres justificación periodo cerrado"
                hint="Longitud mínima obligatoria (ABAC-03) al editar notas tras el cierre definitivo (5–100)."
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
            </div>

            {/* Banderas de permiso de edición en periodos cerrados y en Traslados y Notas por Periodo (exclusivo Administrador) */}
            <div className="grid gap-3 border-t border-slate-200/80 pt-3 md:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={settings.allowEditClosedPeriodGrades ?? false}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      allowEditClosedPeriodGrades: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong className="block text-slate-900">
                    Permitir editar notas en periodos cerrados (Planillas 5D — solo Administrador)
                  </strong>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-600">
                    Desactivado por defecto (ABAC-03 estricto). Al activarlo, permite únicamente al{' '}
                    <strong>Administrador del Colegio</strong> modificar notas en periodos{' '}
                    <code>CLOSED</code> desde Planillas 5D sin justificación obligatoria. Docentes y
                    demás roles siempre respetan las fechas y cierres de los periodos.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={settings.allowDirectGradeEditInTransferMatrix ?? false}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      allowDirectGradeEditInTransferMatrix: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong className="block text-slate-900">
                    Permitir editar notas en periodos activos desde Traslados (solo Administrador)
                  </strong>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-600">
                    Desactivado por defecto (solo lectura con candado en periodos marcados «En
                    colegio»). Al activarlo, permite únicamente al{' '}
                    <strong>Administrador del Colegio</strong> editar notas directamente en
                    cualquier periodo desde <strong>Traslados y Notas por Periodo</strong> sin
                    desmarcar el periodo.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Bloque 2: Nivelaciones / Recuperaciones (capa transversal 5A/5B/5C) */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  2. Política de Nivelaciones y Recuperaciones
                </h2>
                <p className="text-[11px] text-slate-500">
                  Regla transversal aplicada a las nivelaciones de periodo y habilitaciones anuales
                  sin perjudicar nunca la nota original del estudiante.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={settings.enablePeriodRecovery ?? true}
                  onChange={(e) =>
                    setSettings({ ...settings, enablePeriodRecovery: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Habilitar nivelaciones de periodo
              </label>
            </div>

            {(settings.enablePeriodRecovery ?? true) && (
              <div className="grid gap-3 md:grid-cols-3">
                {PERIOD_RECOVERY_RULES.map((ruleCode) => {
                  const meta = PERIOD_RECOVERY_RULE_LABELS[ruleCode];
                  const selected =
                    (settings.periodRecoveryRule ?? 'CAP_AT_MIN_PASSING') === ruleCode;
                  return (
                    <button
                      key={ruleCode}
                      type="button"
                      onClick={() => setSettings({ ...settings, periodRecoveryRule: ruleCode })}
                      className={`rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="font-mono text-[10px] font-bold text-blue-700">{ruleCode}</p>
                      <p className="mt-1 text-xs font-bold text-slate-900">{meta.label}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={settings.showRecoveryBadgeOnReport ?? true}
                  onChange={(e) =>
                    setSettings({ ...settings, showRecoveryBadgeOnReport: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong className="block text-slate-900">
                    Mostrar distintivo &quot;Nivelado&quot; en boletines y planillas
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Indica visualmente cuando la nota definitiva proviene de una nivelación o
                    recuperación aprobada.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={settings.enableYearEndRecovery ?? true}
                  onChange={(e) =>
                    setSettings({ ...settings, enableYearEndRecovery: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <strong className="block text-slate-900">
                    Habilitar nivelación / habilitación de fin de año
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Permite registrar nota de recuperación anual en el consolidado final para
                    estudiantes que reprobaron una asignatura al cierre del año.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Bloque 4: Evaluación Final de Año y Cascada Docente (Fase 5C) */}
          <div className="space-y-4 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                4. Evaluación Final de Año y Cascada de Componentes (Integral 5D)
              </h2>
              <p className="text-[11px] text-slate-600">
                Define si el colegio aplica una Evaluación Final de Año en la definitiva anual y si
                los docentes pueden personalizar los pesos de sus componentes en su carga académica.
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {ANNUAL_EXAM_MODES.map((modeCode) => {
                const meta = ANNUAL_EXAM_MODE_LABELS[modeCode];
                const selected = (settings.annualExamMode ?? 'DISABLED') === modeCode;
                return (
                  <button
                    key={modeCode}
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        annualExamMode: modeCode as AnnualExamModeCode,
                        annualExamWeightPct:
                          modeCode === 'WEIGHTED_ANNUAL'
                            ? Math.max(10, settings.annualExamWeightPct || 20)
                            : 0,
                      })
                    }
                    className={`rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-violet-600 bg-violet-100/70 ring-1 ring-violet-600'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <p className="font-mono text-[10px] font-bold text-violet-700">{modeCode}</p>
                    <p className="mt-1 text-xs font-bold text-slate-900">{meta.label}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                      {meta.description}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {(settings.annualExamMode ?? 'DISABLED') === 'WEIGHTED_ANNUAL' && (
                <FormField
                  label="Peso de la Evaluación Final de Año (%)"
                  hint="Porcentaje que aporta el examen anual (1% a 50%). Los periodos aportan automáticamente el porcentaje restante."
                >
                  <input
                    type="number"
                    min={1}
                    max={50}
                    step="0.5"
                    value={settings.annualExamWeightPct ?? 20}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        annualExamWeightPct: Math.max(1, Math.min(50, Number(e.target.value) || 20)),
                      })
                    }
                    className={fieldInputClass(false)}
                  />
                </FormField>
              )}

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={settings.allowTeacherComponentOverride ?? false}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      allowTeacherComponentOverride: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
                />
                <span>
                  <strong className="block text-slate-900">
                    Permitir que los docentes personalicen componentes en su carga académica
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Desactivado por defecto: rige la cascada definida por Coordinación (Global →
                    Nivel → Área → Asignatura). Activado: el docente puede ajustar porcentajes en su
                    grupo siempre que sumen 100%.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Bloque 5: Aprobación de Planeaciones Docentes */}
          <div className="space-y-4 rounded-xl border border-teal-200 bg-teal-50/40 p-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                5. Flujo de Aprobación de Planeaciones Docentes
              </h2>
              <p className="text-[11px] text-slate-600">
                Elige si las planeaciones que crean los docentes requieren revisión y aprobación de
                Coordinación Académica (asignada a cada grupo) o si se aprueban y publican
                automáticamente al enviarlas.
              </p>
            </div>

            {capabilities.allowLessonPlans ? (
              <div className="grid gap-3 md:grid-cols-2">
                {LESSON_PLAN_APPROVAL_MODES.map((modeCode) => {
                  const meta = LESSON_PLAN_APPROVAL_MODE_LABELS[modeCode];
                  const selected =
                    (settings.lessonPlanApprovalMode ?? 'COORDINATOR_REVIEW') === modeCode;
                  return (
                    <button
                      key={modeCode}
                      type="button"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          lessonPlanApprovalMode: modeCode as LessonPlanApprovalModeCode,
                        })
                      }
                      className={`rounded-xl border p-3.5 text-left transition ${
                        selected
                          ? 'border-teal-600 bg-teal-100/70 ring-1 ring-teal-600'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <p className="font-mono text-[10px] font-bold text-teal-800">{meta.shortLabel}</p>
                      <p className="mt-1 text-xs font-bold text-slate-900">{meta.label}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {meta.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-500">
                <strong className="block text-slate-700">Módulo de Planeaciones Docentes desactivado</strong>
                Activa la capacidad de Planeaciones Docentes desde la consola SuperAdmin para
                habilitar este módulo en el colegio. Esta preferencia quedará guardada si decides
                activarlo más adelante.
              </div>
            )}
          </div>

          {/* Bloque 3: Valoración Complementaria */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
            <h2 className="mb-2 text-sm font-bold text-slate-900">
              3. Valoración Complementaria de Convivencia
            </h2>
            {capabilities.allowBehaviorModule !== false ? (
              <label className="flex w-full cursor-pointer items-start gap-2.5 rounded-xl border border-indigo-200 bg-white p-3.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={settings.enableBehaviorGrading ?? true}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      enableBehaviorGrading: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>
                  <strong className="text-slate-900">
                    Activar Valoración de Convivencia / Comportamiento por Periodo
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Habilita la pestaña de Convivencia en las planillas docentes para registrar
                    valoración comportamental y observaciones por periodo.
                  </span>
                </span>
              </label>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs text-slate-500">
                <strong className="block text-slate-700">Convivencia / Comportamiento</strong>
                Esta capacidad está deshabilitada para la institución desde el plano SuperAdmin.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'REPORTS_CODES' && (
        <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
          <FormField
            label="Informes por página en menú"
            hint="Cantidad de informes mostrados por página en la categoría Informes del menú lateral (3–25, predeterminado: 5)."
          >
            <input
              type="number"
              min={3}
              max={25}
              value={settings.reportsPerPage ?? 5}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  reportsPerPage: Math.max(3, Math.min(25, Number(e.target.value) || 5)),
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

          <FormField
            label="Carácter Institucional (Certificados)"
            hint="Usado en Certificado Universidad ({{caracter_institucion}})."
          >
            <SearchableSelect
              value={settings.institutionCharacter ?? 'OFICIAL'}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  institutionCharacter: e.target.value as
                    | 'OFICIAL'
                    | 'PRIVADO'
                    | 'OFICIAL_CONCESION',
                })
              }
              className={fieldInputClass(false)}
            >
              <option value="OFICIAL">OFICIAL</option>
              <option value="PRIVADO">PRIVADO</option>
              <option value="OFICIAL_CONCESION">OFICIAL EN CONCESIÓN</option>
            </SearchableSelect>
          </FormField>

          <FormField
            label="Semanas Lectivas por Año (I.H.S.)"
            hint="Predeterminado para Constancia de Intensidad Horaria (ej. 40)."
          >
            <input
              type="number"
              min={1}
              max={52}
              value={settings.certificateDefaultWeeksPerYear ?? 40}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  certificateDefaultWeeksPerYear: Math.max(
                    1,
                    Math.min(52, Number(e.target.value) || 40),
                  ),
                })
              }
              className={fieldInputClass(false)}
            />
          </FormField>

          <div className="sm:col-span-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={settings.allowStaffSelfSignatureManagement ?? true}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    allowStaffSelfSignatureManagement: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>
                <strong className="text-slate-900">
                  Permitir autogestión de firma digital a docentes y coordinadores
                </strong>
                <span className="mt-0.5 block text-[11px] text-slate-500">
                  Habilita la sección &quot;Mi Firma Digital&quot; en el portal docente y perfil de
                  coordinadores para cargar o dibujar su propia firma PNG (siempre auditado).
                </span>
              </span>
            </label>
          </div>
        </div>
      )}
    </form>
  );
}
