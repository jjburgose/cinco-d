'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Filter,
  Loader2,
  MailCheck,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  PUBLIC_ADMISSIONS_QUOTA_MODES,
  PUBLIC_ADMISSIONS_QUOTA_MODE_LABELS,
  type PublicAdmissionsQuotaMode,
} from '@cincod/shared-types';
import type { PublicAdmissionsConfig } from '@cincod/shared-validation';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { PublicAdmissionsConfigWorkspace } from './types';

interface PublicAdmissionsConfigPanelProps {
  token: string;
  standalone?: boolean;
  onSaved?: () => void;
  onGoToAcademicYears?: () => void;
  onGoToModules?: () => void;
  onGoToInscriptions?: () => void;
}

function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localInputToIso(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

const SUGGESTED_TERMS_TEXT = `1. La inscripción en línea constituye una solicitud de cupo y NO equivale a matrícula definitiva hasta que Secretaría Académica verifique la documentación física y formalice el proceso.
2. El aspirante y su acudiente declaran bajo la gravedad de juramento que la información suministrada es veraz y corresponde a los documentos oficiales de identidad.
3. La asignación de jornada, sede y grupo definitivo queda sujeta a la disponibilidad de cupos y a las disposiciones del Consejo Directivo y el PEI institucional.
4. Al completar el proceso, la familia se compromete a presentar los requisitos solicitados dentro de los plazos establecidos por la institución.`;

const SUGGESTED_HABEAS_DATA_TEXT = `En cumplimiento de la Ley Estatutaria 1581 de 2012 y el Decreto Reglamentario 1377 de 2013, autorizo de manera libre, previa, expresa e informada a la institución educativa para recolectar, almacenar, usar, circular y actualizar los datos personales del aspirante/estudiante y de sus acudientes con fines estrictamente académicos, administrativos, de bienestar estudiantil, reporte ante el Ministerio de Educación Nacional (SIMAT/SIMPADE) y comunicaciones institucionales. Declaro conocer mi derecho a conocer, actualizar, rectificar y suprimir mis datos personales mediante solicitud dirigida a Secretaría Académica.`;

export function PublicAdmissionsConfigPanel({
  token,
  standalone = true,
  onSaved,
  onGoToAcademicYears,
  onGoToModules,
  onGoToInscriptions,
}: PublicAdmissionsConfigPanelProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ws, setWs] = useState<PublicAdmissionsConfigWorkspace | null>(null);
  const [draft, setDraft] = useState<PublicAdmissionsConfig | null>(null);
  const [allowPublicReg, setAllowPublicReg] = useState(true);
  const [habeasDataText, setHabeasDataText] = useState('');
  const [opensAtLocal, setOpensAtLocal] = useState('');
  const [closesAtLocal, setClosesAtLocal] = useState('');

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<PublicAdmissionsConfigWorkspace>('/api/admissions/public-config', {
        token,
      });
      setWs(data);
      setDraft(data.config);
      setAllowPublicReg(data.allowPublicRegistration);
      setHabeasDataText(data.habeasDataPolicyText ?? '');
      setOpensAtLocal(isoToLocalInput(data.config.opensAt));
      setClosesAtLocal(isoToLocalInput(data.config.closesAt));
    } catch (err) {
      toast.error(
        'No se pudo cargar la configuración de inscripciones web',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  function toggleIdInList(
    field: 'allowedCampusIds' | 'allowedShiftIds' | 'allowedGradeLevelIds',
    id: string,
    allIds: string[],
  ) {
    if (!draft) return;
    const current = draft[field];
    let next: string[];
    if (current.length === 0) {
      // Estaba en modo "Todos": pasar a seleccionar solo este (o excluirlo? Mejor seleccionar este específico)
      next = [id];
    } else if (current.includes(id)) {
      next = current.filter((x) => x !== id);
    } else {
      next = [...current, id];
      if (allIds.length > 0 && next.length >= allIds.length) {
        next = []; // Todos seleccionados => limpiar a modo "Todos"
      }
    }
    setDraft({ ...draft, [field]: next });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const opensIso = localInputToIso(opensAtLocal);
    const closesIso = localInputToIso(closesAtLocal);
    if (opensIso && closesIso && Date.parse(closesIso) <= Date.parse(opensIso)) {
      toast.warning(
        'Rango de fechas inválido',
        'La fecha de cierre debe ser posterior a la fecha de apertura.',
      );
      return;
    }

    setSaving(true);
    try {
      const updated = await apiFetch<PublicAdmissionsConfigWorkspace>(
        '/api/admissions/public-config',
        {
          method: 'PATCH',
          token,
          body: {
            ...draft,
            opensAt: opensIso,
            closesAt: closesIso,
            welcomeTitle: draft.welcomeTitle?.trim() || null,
            welcomeMessage: draft.welcomeMessage?.trim() || null,
            closedMessage: draft.closedMessage?.trim() || null,
            postSubmitInstructions: draft.postSubmitInstructions?.trim() || null,
            termsAndConditionsText: draft.termsAndConditionsText?.trim() || null,
            habeasDataPolicyText: habeasDataText.trim() || null,
            allowPublicRegistration: allowPublicReg,
          },
        },
      );
      setWs(updated);
      setDraft(updated.config);
      setAllowPublicReg(updated.allowPublicRegistration);
      setHabeasDataText(updated.habeasDataPolicyText ?? '');
      setOpensAtLocal(isoToLocalInput(updated.config.opensAt));
      setClosesAtLocal(isoToLocalInput(updated.config.closesAt));
      toast.success(
        'Configuración de inscripciones guardada',
        'El portal público y el formulario /inscripciones ya reflejan estos cambios.',
      );
      onSaved?.();
    } catch (err) {
      toast.error(
        'No se pudo guardar la configuración',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading || !ws || !draft) {
    const loader = (
      <div className="flex justify-center py-12">
        <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
      </div>
    );
    if (!standalone) return loader;
    return (
      <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Configuración de Inscripciones Web</h1>
          <p className="text-xs text-slate-500">
            Define la convocatoria pública del año lectivo: calendario, oferta habilitada, política de cupos, OTP y términos legales.
          </p>
        </div>
        {loader}
      </div>
    );
  }

  const inscriptionYears = ws.catalogs.years.filter((y) => y.status === 'INSCRIPCION');
  const currentYear =
    ws.catalogs.years.find((y) => y.status === 'VIGENTE' || y.isCurrent) ?? null;

  const windowBadge =
    !allowPublicReg || !ws.publicRegistrationModuleEnabled
      ? {
          cls: 'border-slate-300 bg-slate-100 text-slate-700',
          label: 'Registro público apagado',
        }
      : ws.window.status === 'OPEN'
        ? {
            cls: 'border-emerald-200 bg-emerald-50 text-emerald-800',
            label: 'Inscripciones ABIERTAS en el portal',
          }
        : ws.window.status === 'NOT_OPEN_YET'
          ? {
              cls: 'border-blue-200 bg-blue-50 text-blue-800',
              label: 'Programadas (aún no inicia fecha de apertura)',
            }
          : ws.window.status === 'CLOSED'
            ? {
                cls: 'border-amber-200 bg-amber-50 text-amber-900',
                label: 'Cerradas por fecha límite',
              }
            : {
                cls: 'border-rose-200 bg-rose-50 text-rose-800',
                label: 'Pausadas manualmente',
              };

  const allCampusIds = ws.catalogs.campuses.map((c) => c.id);
  const allShiftIds = ws.catalogs.shifts.map((s) => s.id);
  const allGradeIds = ws.catalogs.grades.map((g) => g.id);

  const formContent = (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Contexto de Año Lectivo destino */}
      {inscriptionYears.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-950">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="h-4 w-4 shrink-0 text-blue-700" />
            <span>
              Convocatoria pública dirigida al año lectivo{' '}
              <strong>{inscriptionYears.map((y) => y.name).join(', ')}</strong>{' '}
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                EN INSCRIPCIÓN
              </span>
              {draft.allowCurrentYearTransfers && currentYear ? (
                <>
                  {' '}
                  + traslados habilitados para <strong>{currentYear.name}</strong>{' '}
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    VIGENTE
                  </span>
                </>
              ) : null}
            </span>
          </div>
          {onGoToInscriptions && (
            <button
              type="button"
              onClick={onGoToInscriptions}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              Ir a Bandeja e Inscripciones
            </button>
          )}
        </div>
      ) : currentYear ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Actualmente no hay un año lectivo en estado <strong>INSCRIPCIÓN</strong>; el portal
              web está tomando como respaldo el año vigente <strong>{currentYear.name}</strong>.
            </span>
          </div>
          {onGoToAcademicYears && (
            <button
              type="button"
              onClick={onGoToAcademicYears}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              <Calendar className="h-3.5 w-3.5" />
              Abrir año en Años Lectivos
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
            <span>
              No hay años lectivos activos (<strong>INSCRIPCIÓN</strong> o <strong>VIGENTE</strong>)
              para recibir inscripciones en línea.
            </span>
          </div>
          {onGoToAcademicYears && (
            <button
              type="button"
              onClick={onGoToAcademicYears}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
            >
              <Calendar className="h-3.5 w-3.5" />
              Ir a Años Lectivos
            </button>
          )}
        </div>
      )}

      {/* Banner estado actual */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${windowBadge.cls}`}
            >
              {ws.window.status === 'OPEN' && allowPublicReg ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {windowBadge.label}
            </span>
            {!ws.publicRegistrationModuleEnabled && (
              <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-semibold text-rose-700">
                Activa también el módulo &quot;Registro Público&quot; en Seguridad y Sistema → Módulos del Sistema.
                {onGoToModules && (
                  <button
                    type="button"
                    onClick={onGoToModules}
                    className="underline hover:text-rose-900"
                  >
                    Ir a Módulos
                  </button>
                )}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600">
            Controla cuándo está abierto el formulario público <code>/inscripciones</code>, qué grados y
            sedes se muestran, si exige código OTP al correo y qué datos debe diligenciar cada familia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/inscripciones"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Ver /inscripciones
          </a>
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recargar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? 'Guardando...' : 'Guardar Configuración'}
          </button>
        </div>
      </div>

      {/* 1. CALENDARIO Y TEXTOS */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <CalendarClock className="h-4 w-4 text-blue-700" />
          <h3 className="text-sm font-bold text-slate-900">
            1. Calendario de Inscripciones y Mensajes Institucionales
          </h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <input
              type="checkbox"
              checked={allowPublicReg}
              onChange={(e) => setAllowPublicReg(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <div>
              <p className="font-bold text-slate-900">Mostrar acceso en Página Inicial</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Enciende el botón de Inscripciones/Registro en el portal web del colegio.
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <div>
              <p className="font-bold text-slate-900">Recibir inscripciones en línea</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Desmarca para pausar temporalmente mostrando el aviso de cierre.
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <input
              type="checkbox"
              checked={draft.allowCurrentYearTransfers}
              onChange={(e) =>
                setDraft({ ...draft, allowCurrentYearTransfers: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            <div>
              <p className="font-bold text-slate-900">Permitir traslados al año VIGENTE</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Además del año en INSCRIPCIÓN, permite postularse al año en curso.
              </p>
            </div>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            label="Fecha y hora de apertura (opcional)"
            hint="Si se deja vacía, queda abierto inmediatamente."
          >
            <input
              type="datetime-local"
              value={opensAtLocal}
              onChange={(e) => setOpensAtLocal(e.target.value)}
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField
            label="Fecha y hora de cierre automático (opcional)"
            hint="Al pasar esta fecha, el formulario cierra automáticamente sin intervención manual."
          >
            <input
              type="datetime-local"
              value={closesAtLocal}
              onChange={(e) => setClosesAtLocal(e.target.value)}
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField label="Título de bienvenida en el portal de inscripciones (opcional)">
            <input
              type="text"
              maxLength={150}
              value={draft.welcomeTitle ?? ''}
              onChange={(e) => setDraft({ ...draft, welcomeTitle: e.target.value })}
              placeholder="Ej. Proceso de Inscripciones y Admisiones 2027"
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField label="Mensaje cuando las inscripciones estén cerradas (opcional)">
            <input
              type="text"
              maxLength={600}
              value={draft.closedMessage ?? ''}
              onChange={(e) => setDraft({ ...draft, closedMessage: e.target.value })}
              placeholder="Ej. Inscripciones cerradas. Atención presencial en Secretaría de 7:30am a 12:30pm."
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField label="Instrucciones iniciales en el formulario (opcional)">
            <textarea
              rows={2}
              maxLength={1000}
              value={draft.welcomeMessage ?? ''}
              onChange={(e) => setDraft({ ...draft, welcomeMessage: e.target.value })}
              placeholder="Ej. Diligencia cuidadosamente los datos del estudiante y del acudiente principal."
              className={fieldInputClass(false)}
            />
          </FormField>

          <FormField label="Instrucciones posteriores al envío (opcional)">
            <textarea
              rows={2}
              maxLength={1000}
              value={draft.postSubmitInstructions ?? ''}
              onChange={(e) => setDraft({ ...draft, postSubmitInstructions: e.target.value })}
              placeholder="Ej. Presentar los documentos físicos en Secretaría Académica dentro de los 5 días hábiles siguientes."
              className={fieldInputClass(false)}
            />
          </FormField>
        </div>
      </div>

      {/* 2. VERIFICACIÓN DE CORREO (OTP vs ENVÍO DIRECTO) */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <MailCheck className="h-4 w-4 text-indigo-700" />
          <h3 className="text-sm font-bold text-slate-900">
            2. Verificación de Correo y Seguridad Anti-Spam
          </h3>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => setDraft({ ...draft, requireEmailOtp: true })}
            className={`rounded-xl border p-4 text-left transition ${
              draft.requireEmailOtp
                ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-200'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-900">
                Exigir verificación OTP por correo (Recomendado)
              </p>
              {draft.requireEmailOtp && (
                <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  Activo
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
              Al enviar el formulario se remite un código de 6 dígitos al correo del aspirante o
              acudiente para validar que el correo existe antes de pasar a Secretaría (o auto-aprobar
              si el modo de acceso es automático).
            </p>
          </button>

          <button
            type="button"
            onClick={() => setDraft({ ...draft, requireEmailOtp: false })}
            className={`rounded-xl border p-4 text-left transition ${
              !draft.requireEmailOtp
                ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-200'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-900">
                Envío directo sin OTP (Revisión manual en Secretaría)
              </p>
              {!draft.requireEmailOtp && (
                <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  Activo
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
              Ideal para familias con dificultad de acceso al correo en el momento. Protegido con
              límite de tasa por IP (5 envíos/hora) y filtro anti-bot; la solicitud queda radicada
              para aprobación manual en <strong>Solicitudes Web</strong>.
            </p>
          </button>
        </div>
      </div>

      {/* 3. CONTROL FINO DE OFERTA PÚBLICA Y CUPOS */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Filter className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-bold text-slate-900">
            3. Oferta Pública Habilitada y Política de Cupos
          </h3>
        </div>

        {/* Sedes */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">
              Sedes abiertas en línea ({draft.allowedCampusIds.length === 0 ? 'Todas' : draft.allowedCampusIds.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, allowedCampusIds: [] })}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                draft.allowedCampusIds.length === 0
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Todas las sedes ({ws.catalogs.campuses.length})
            </button>
            {ws.catalogs.campuses.map((c) => {
              const active = draft.allowedCampusIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleIdInList('allowedCampusIds', c.id, allCampusIds)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Jornadas */}
        <div className="space-y-1.5">
          <span className="text-xs font-bold text-slate-700">
            Jornadas abiertas en línea ({draft.allowedShiftIds.length === 0 ? 'Todas' : draft.allowedShiftIds.length})
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, allowedShiftIds: [] })}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                draft.allowedShiftIds.length === 0
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Todas las jornadas ({ws.catalogs.shifts.length})
            </button>
            {ws.catalogs.shifts.map((s) => {
              const active = draft.allowedShiftIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleIdInList('allowedShiftIds', s.id, allShiftIds)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Grados */}
        <div className="space-y-1.5">
          <span className="text-xs font-bold text-slate-700">
            Grados abiertos en línea ({draft.allowedGradeLevelIds.length === 0 ? 'Todos' : draft.allowedGradeLevelIds.length})
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, allowedGradeLevelIds: [] })}
              className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                draft.allowedGradeLevelIds.length === 0
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Todos los grados ({ws.catalogs.grades.length})
            </button>
            {ws.catalogs.grades.map((g) => {
              const active = draft.allowedGradeLevelIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleIdInList('allowedGradeLevelIds', g.id, allGradeIds)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:border-blue-300'
                  }`}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-3">
          <FormField
            label="Política de visualización de cupos"
            hint="Nunca expone números exactos al público (Ley 1581)."
          >
            <SearchableSelect
              value={draft.quotaDisplayMode}
              onValueChange={(v) =>
                setDraft({ ...draft, quotaDisplayMode: v as PublicAdmissionsQuotaMode })
              }
              options={PUBLIC_ADMISSIONS_QUOTA_MODES.map((m) => ({
                value: m,
                label: PUBLIC_ADMISSIONS_QUOTA_MODE_LABELS[m],
              }))}
            />
          </FormField>

          <FormField
            label="Umbral de 'Últimos cupos'"
            hint="Cuando queden estos cupos o menos se muestra aviso amarillo."
          >
            <input
              type="number"
              min={1}
              max={50}
              disabled={draft.quotaDisplayMode === 'HIDDEN'}
              value={draft.lowSeatsThreshold}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  lowSeatsThreshold: Math.max(1, Math.min(50, Number(e.target.value) || 5)),
                })
              }
              className={fieldInputClass(false)}
            />
          </FormField>

          <div className="flex items-end">
            <label
              className={`flex w-full cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs ${
                draft.quotaDisplayMode === 'WAITLIST_CAP'
                  ? 'border-amber-200 bg-amber-50/50'
                  : 'border-slate-200 bg-slate-50 opacity-60'
              }`}
            >
              <input
                type="checkbox"
                disabled={draft.quotaDisplayMode !== 'WAITLIST_CAP'}
                checked={draft.blockSubmitWhenFull}
                onChange={(e) => setDraft({ ...draft, blockSubmitWhenFull: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600"
              />
              <div>
                <p className="font-bold text-slate-900">Bloquear envío si no hay cupos</p>
                <p className="text-[10px] text-slate-600">
                  Si se desmarca, permite enviar la solicitud marcada como <strong>Lista de Espera</strong>.
                </p>
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* 4. PERSONALIZACIÓN DE CAMPOS DEL FORMULARIO */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <SlidersHorizontal className="h-4 w-4 text-purple-700" />
          <h3 className="text-sm font-bold text-slate-900">
            4. Campos Solicitados en el Formulario Público
          </h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              key: 'requirePrimaryGuardian' as const,
              title: 'Acudiente principal obligatorio',
              desc: 'Exige registrar los datos del acudiente para aspirantes y estudiantes.',
            },
            {
              key: 'requirePhone' as const,
              title: 'Teléfono / celular obligatorio',
              desc: 'Requiere un teléfono de contacto válido antes de enviar.',
            },
            {
              key: 'requireAddress' as const,
              title: 'Dirección de residencia obligatoria',
              desc: 'Exige completar dirección antes de radicar la solicitud.',
            },
            {
              key: 'collectPreviousSchool' as const,
              title: 'Preguntar colegio de procedencia',
              desc: 'Muestra campos de institución anterior y último grado cursado.',
            },
            {
              key: 'requirePreviousSchool' as const,
              title: 'Exigir colegio de procedencia',
              desc: 'Solo aplica si la pregunta de procedencia está activada.',
              disabled: !draft.collectPreviousSchool,
            },
            {
              key: 'collectHealthAndSupportInfo' as const,
              title: 'Capturar EPS, RH y apoyo PIAR (opcional)',
              desc: 'Agrega bloque opcional de salud básica y necesidades educativas (Ley 1581).',
            },
          ].map((item) => (
            <label
              key={item.key}
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-3 text-xs ${
                item.disabled ? 'bg-slate-50 opacity-50' : 'bg-white hover:bg-slate-50'
              }`}
            >
              <input
                type="checkbox"
                disabled={item.disabled}
                checked={Boolean(draft[item.key])}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          [item.key]: checked,
                          ...(item.key === 'collectPreviousSchool' && !checked
                            ? { requirePreviousSchool: false }
                            : {}),
                        }
                      : prev,
                  );
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <div>
                <p className="font-bold text-slate-900">{item.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{item.desc}</p>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* 5. TÉRMINOS Y CONDICIONES + POLÍTICA DE TRATAMIENTO DE DATOS (LEY 1581) */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              5. Términos y Condiciones + Política de Tratamiento de Datos (Ley 1581)
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            Se muestran en el Paso 2 del asistente público antes de diligenciar datos personales.
          </span>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800">
                Términos y Condiciones de Inscripción / Admisión
              </label>
              <button
                type="button"
                onClick={() => setDraft({ ...draft, termsAndConditionsText: SUGGESTED_TERMS_TEXT })}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Cargar texto sugerido
              </button>
            </div>
            <textarea
              rows={7}
              maxLength={8000}
              value={draft.termsAndConditionsText ?? ''}
              onChange={(e) => setDraft({ ...draft, termsAndConditionsText: e.target.value })}
              placeholder="Redacta aquí las condiciones propias de la institución para el proceso de admisión e inscripción..."
              className={fieldInputClass(false)}
            />
            <p className="text-[11px] text-slate-500">
              Si lo dejas vacío, se mostrará una redacción institucional estándar de admisiones.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800">
                Política de Tratamiento de Datos Personales (Habeas Data · Ley 1581)
              </label>
              <button
                type="button"
                onClick={() => setHabeasDataText(SUGGESTED_HABEAS_DATA_TEXT)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Cargar plantilla Ley 1581
              </button>
            </div>
            <textarea
              rows={7}
              maxLength={8000}
              value={habeasDataText}
              onChange={(e) => setHabeasDataText(e.target.value)}
              placeholder="Política oficial de tratamiento de datos personales del colegio conforme a la Ley 1581 de 2012..."
              className={fieldInputClass(false)}
            />
            <p className="text-[11px] text-slate-500">
              Se sincroniza automáticamente con <code>cfg_acceso</code> y se exige en el paso de
              Términos tanto en Inscripciones como en Registro.
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-blue-700" />
          Todos los cambios se auditan en <code>aud_eventos</code> y aplican de inmediato.
        </span>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-xs font-bold text-white shadow-xs hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: 'var(--brand-primary)' }}
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? 'Guardando...' : 'Guardar Configuración de Inscripciones'}
        </button>
      </div>
    </form>
  );

  if (!standalone) return formContent;

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Configuración de Inscripciones Web</h1>
        <p className="text-xs text-slate-500">
          Prepara y controla la convocatoria pública del año lectivo: fechas de apertura/cierre, verificación OTP, oferta habilitada, política de cupos y términos legales.
        </p>
      </div>
      {formContent}
    </div>
  );
}
