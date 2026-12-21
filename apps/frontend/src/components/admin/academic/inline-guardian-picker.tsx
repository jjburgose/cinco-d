'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  MapPin,
  Search,
  Star,
  Unlink,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { GuardianItem, StudentGuardianLinkItem } from './types';

const DOC_TYPES = ['CC', 'CE', 'PPT', 'TI', 'PASAPORTE', 'OTHER'] as const;
const RELATIONSHIPS = [
  'MADRE',
  'PADRE',
  'ABUELO',
  'TIO',
  'HERMANO',
  'ACUDIENTE_LEGAL',
  'OTRO',
] as const;

export interface InlineGuardianDraft {
  mode: 'NONE' | 'EXISTING' | 'NEW';
  guardianId: string;
  relationship: (typeof RELATIONSHIPS)[number];
  isPrimaryGuardian: boolean;
  isFinancialPayer: boolean;
  canPickUp: boolean;
  // Para modo EXISTING (actualización rápida de residencia y contacto)
  updateAddress: string;
  updatePhone: string;
  updateEmail: string;
  updateOccupation: string;
  updateEducationLevel: string;
  // Para modo NEW
  documentType: (typeof DOC_TYPES)[number];
  documentNumber: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  occupation: string;
  educationLevel: string;
}

export const EMPTY_INLINE_GUARDIAN_DRAFT: InlineGuardianDraft = {
  mode: 'NONE',
  guardianId: '',
  relationship: 'MADRE',
  isPrimaryGuardian: true,
  isFinancialPayer: true,
  canPickUp: true,
  updateAddress: '',
  updatePhone: '',
  updateEmail: '',
  updateOccupation: '',
  updateEducationLevel: '',
  documentType: 'CC',
  documentNumber: '',
  firstName: '',
  lastName: '',
  phone: '',
  email: '',
  address: '',
  occupation: '',
  educationLevel: '',
};

export function toInlineGuardianPayload(draft: InlineGuardianDraft) {
  if (draft.mode === 'NONE') return null;

  if (draft.mode === 'EXISTING') {
    if (!draft.guardianId) return null;
    return {
      mode: 'EXISTING' as const,
      guardianId: draft.guardianId,
      relationship: draft.relationship,
      isPrimaryGuardian: draft.isPrimaryGuardian,
      isFinancialPayer: draft.isFinancialPayer,
      canPickUp: draft.canPickUp,
      updateContact: {
        address: draft.updateAddress.trim() || null,
        phone: draft.updatePhone.trim() || null,
        email: draft.updateEmail.trim() ? draft.updateEmail.trim().toLowerCase() : null,
        occupation: draft.updateOccupation.trim() || null,
        educationLevel: draft.updateEducationLevel.trim() || null,
      },
    };
  }

  return {
    mode: 'NEW' as const,
    documentType: draft.documentType,
    documentNumber: draft.documentNumber.trim(),
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    phone: draft.phone.trim() || null,
    email: draft.email.trim() ? draft.email.trim().toLowerCase() : null,
    address: draft.address.trim() || null,
    occupation: draft.occupation.trim() || null,
    educationLevel: draft.educationLevel.trim() || null,
    relationship: draft.relationship,
    isPrimaryGuardian: draft.isPrimaryGuardian,
    isFinancialPayer: draft.isFinancialPayer,
    canPickUp: draft.canPickUp,
  };
}

export function validateInlineGuardianDraft(draft: InlineGuardianDraft): string | null {
  if (draft.mode === 'NONE') return null;
  if (draft.mode === 'EXISTING') {
    if (!draft.guardianId) return 'Selecciona o verifica un acudiente existente.';
    if (draft.updateEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.updateEmail.trim())) {
      return 'El correo electrónico del acudiente no es válido.';
    }
    return null;
  }
  if (draft.documentNumber.trim().length < 4) {
    return 'El documento del acudiente debe tener al menos 4 caracteres.';
  }
  if (draft.firstName.trim().length < 2 || draft.lastName.trim().length < 2) {
    return 'Nombre y apellido del nuevo acudiente son obligatorios.';
  }
  if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
    return 'El correo electrónico del nuevo acudiente no es válido.';
  }
  return null;
}

interface InlineGuardianPickerProps {
  token: string;
  guardians: GuardianItem[];
  draft: InlineGuardianDraft;
  onChange: (next: InlineGuardianDraft) => void;
  existingStudentId?: string | null;
  existingStudentGuardians?: StudentGuardianLinkItem[];
  onStudentGuardiansChanged?: () => Promise<void> | void;
  allowSkip?: boolean;
  skipLabel?: string;
}

function normalizeDoc(raw: string): string {
  return raw.replace(/[\s.-]/g, '').trim().toUpperCase();
}

export function InlineGuardianPicker({
  token,
  guardians,
  draft,
  onChange,
  existingStudentId,
  existingStudentGuardians = [],
  onStudentGuardiansChanged,
  allowSkip = true,
  skipLabel = 'Omitir / Continuar sin agregar otro acudiente',
}: InlineGuardianPickerProps) {
  const toast = useToast();
  const [busyAction, setBusyAction] = useState(false);
  const [checkedNotFoundDoc, setCheckedNotFoundDoc] = useState<string | null>(null);

  const matchedExistingGuardian = useMemo(
    () => (draft.mode === 'EXISTING' && draft.guardianId
      ? guardians.find((g) => g.id === draft.guardianId) ?? null
      : null),
    [guardians, draft.mode, draft.guardianId],
  );

  const isFormOpen = draft.mode === 'NEW' || draft.mode === 'EXISTING';

  function applyMatchedGuardian(g: GuardianItem) {
    const validDocType = (DOC_TYPES as readonly string[]).includes(g.documentType)
      ? (g.documentType as InlineGuardianDraft['documentType'])
      : draft.documentType;
    setCheckedNotFoundDoc(null);
    onChange({
      ...draft,
      mode: 'EXISTING',
      guardianId: g.id,
      documentType: validDocType,
      documentNumber: g.documentNumber,
      firstName: g.firstName,
      lastName: g.lastName,
      phone: g.phone ?? '',
      email: g.email ?? '',
      address: g.address ?? '',
      occupation: g.occupation ?? '',
      educationLevel: g.educationLevel ?? '',
      updateAddress: g.address ?? '',
      updatePhone: g.phone ?? '',
      updateEmail: g.email ?? '',
      updateOccupation: g.occupation ?? '',
      updateEducationLevel: g.educationLevel ?? '',
      isPrimaryGuardian: existingStudentGuardians.length === 0 ? true : draft.isPrimaryGuardian,
    });
  }

  function clearMatchedGuardian(keepDoc = false) {
    setCheckedNotFoundDoc(null);
    onChange({
      ...draft,
      mode: 'NEW',
      guardianId: '',
      documentNumber: keepDoc ? draft.documentNumber : '',
      firstName: '',
      lastName: '',
      phone: '',
      email: '',
      address: '',
      occupation: '',
      educationLevel: '',
      updateAddress: '',
      updatePhone: '',
      updateEmail: '',
      updateOccupation: '',
      updateEducationLevel: '',
    });
  }

  function findGuardianByDocument(docType: string, docNumber: string): GuardianItem | null {
    const targetNum = normalizeDoc(docNumber);
    if (targetNum.length < 4) return null;
    const exactMatch = guardians.find(
      (g) =>
        g.documentType.toUpperCase() === docType.toUpperCase() &&
        normalizeDoc(g.documentNumber) === targetNum,
    );
    if (exactMatch) return exactMatch;
    return guardians.find((g) => normalizeDoc(g.documentNumber) === targetNum) ?? null;
  }

  function handleVerifyDocument(showFeedback: boolean) {
    const trimmed = draft.documentNumber.trim();
    if (trimmed.length < 4) {
      if (showFeedback) {
        toast.warning('Documento corto', 'Ingresa al menos 4 caracteres para verificar el acudiente.');
      }
      return;
    }

    const found = findGuardianByDocument(draft.documentType, trimmed);
    if (found) {
      applyMatchedGuardian(found);
      if (showFeedback) {
        toast.success(
          'Acudiente encontrado en el directorio',
          `${found.firstName} ${found.lastName} (${found.documentType} ${found.documentNumber}) — se vinculará sin duplicar.`,
        );
      }
    } else {
      setCheckedNotFoundDoc(`${draft.documentType}:${normalizeDoc(trimmed)}`);
      if (draft.mode === 'EXISTING' || draft.guardianId) {
        onChange({
          ...draft,
          mode: 'NEW',
          guardianId: '',
        });
      }
      if (showFeedback) {
        toast.info(
          'Acudiente nuevo',
          'No existe un acudiente registrado con ese documento. Completa los datos para crearlo y vincularlo.',
        );
      }
    }
  }

  async function handlePromotePrimary(guardianId: string) {
    if (!existingStudentId) return;
    setBusyAction(true);
    try {
      await apiFetch(`/api/students/${existingStudentId}/guardians/${guardianId}/primary`, {
        method: 'PATCH',
        token,
      });
      toast.success(
        'Acudiente principal actualizado',
        'Solo permanece un único acudiente principal activo.',
      );
      await onStudentGuardiansChanged?.();
    } catch (err) {
      toast.error('No se pudo cambiar acudiente principal', err instanceof Error ? err.message : '');
    } finally {
      setBusyAction(false);
    }
  }

  async function handleUnlink(guardianId: string) {
    if (!existingStudentId) return;
    setBusyAction(true);
    try {
      const res = await apiFetch<{ promotedGuardianId?: string | null }>(
        `/api/students/${existingStudentId}/guardians/${guardianId}`,
        { method: 'DELETE', token },
      );
      toast.info(
        'Acudiente desvinculado',
        res.promotedGuardianId
          ? 'Se promovió automáticamente otro acudiente restante como principal.'
          : 'El vínculo fue eliminado.',
      );
      await onStudentGuardiansChanged?.();
    } catch (err) {
      toast.error('Error desvinculando acudiente', err instanceof Error ? err.message : '');
    } finally {
      setBusyAction(false);
    }
  }

  const currentPhone = matchedExistingGuardian ? draft.updatePhone : draft.phone;
  const currentEmail = matchedExistingGuardian ? draft.updateEmail : draft.email;
  const currentAddress = matchedExistingGuardian ? draft.updateAddress : draft.address;

  return (
    <div className="space-y-4">
      {/* Acudientes ya vinculados al estudiante (si el estudiante ya existe) */}
      {existingStudentId && existingStudentGuardians.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-xs font-bold text-slate-900">
              Acudientes ya vinculados al estudiante ({existingStudentGuardians.length})
            </p>
            <span className="text-[11px] text-slate-500">
              Regla: exactamente 1 acudiente principal
            </span>
          </div>
          <div className="space-y-2">
            {existingStudentGuardians.map((lnk) => (
              <div
                key={lnk.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                  lnk.isPrimaryGuardian
                    ? 'border-amber-300 bg-amber-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-slate-900">
                      {lnk.guardian.firstName} {lnk.guardian.lastName}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      {lnk.relationship}
                    </span>
                    {lnk.isPrimaryGuardian && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        <Star className="h-2.5 w-2.5 fill-amber-600 text-amber-700" />
                        Acudiente Principal
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {lnk.guardian.documentType} {lnk.guardian.documentNumber} ·{' '}
                    {lnk.guardian.phone || 'Sin teléfono'} · {lnk.guardian.email || 'Sin correo'}
                    {lnk.guardian.address ? ` · ${lnk.guardian.address}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {!lnk.isPrimaryGuardian && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handlePromotePrimary(lnk.guardianId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
                    >
                      <Star className="h-3 w-3" />
                      Marcar principal
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleUnlink(lnk.guardianId)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                  >
                    <Unlink className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Selector simplificado en 2 opciones: Conservar/Omitir o Vincular/Registrar Acudiente */}
      {allowSkip && (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setCheckedNotFoundDoc(null);
              onChange({ ...draft, mode: 'NONE' });
            }}
            className={`rounded-xl border p-3 text-left text-xs transition ${
              draft.mode === 'NONE'
                ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <p className="font-bold text-slate-900">
              {existingStudentGuardians.length > 0 ? 'Conservar actuales' : 'Sin acudiente por ahora'}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">{skipLabel}</p>
          </button>

          <button
            type="button"
            onClick={() => {
              if (draft.mode === 'NONE') {
                onChange({
                  ...draft,
                  mode: draft.guardianId ? 'EXISTING' : 'NEW',
                  isPrimaryGuardian:
                    existingStudentGuardians.length === 0 ? true : draft.isPrimaryGuardian,
                });
              }
            }}
            className={`rounded-xl border p-3 text-left text-xs transition ${
              isFormOpen
                ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <p className="flex items-center gap-1.5 font-bold text-slate-900">
              <UserPlus className="h-3.5 w-3.5 text-emerald-600" />
              Vincular o Registrar Acudiente
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Verifica el documento en este mismo formulario: si ya existe se cargan sus datos; si es nuevo lo registras aquí.
            </p>
          </button>
        </div>
      )}

      {/* FORMULARIO UNIFICADO: VERIFICACIÓN DE ACUDIENTE EXISTENTE + REGISTRO DE NUEVO */}
      {(isFormOpen || !allowSkip) && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          {/* Bloque de consulta / verificación por documento (igual a Paso 2 del estudiante) */}
          <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-900">
                Consulta por documento del acudiente (evita duplicados)
              </p>
              {guardians.length > 0 && (
                <div className="w-full sm:w-72">
                  <SearchableSelect
                    value={matchedExistingGuardian?.id ?? ''}
                    onChange={(e) => {
                      const chosen = guardians.find((g) => g.id === e.target.value);
                      if (chosen) applyMatchedGuardian(chosen);
                      else clearMatchedGuardian(false);
                    }}
                    placeholder="O buscar en directorio por nombre..."
                    searchPlaceholder="Buscar acudiente por nombre o doc..."
                    className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="">Buscar en directorio ({guardians.length})...</option>
                    {guardians.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.firstName} {g.lastName} ({g.documentType} {g.documentNumber})
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
              )}
            </div>

            <div className="grid items-end gap-3 sm:grid-cols-12">
              <FormField label="Tipo de Documento" required className="sm:col-span-3">
                <SearchableSelect
                  value={draft.documentType}
                  onChange={(e) => {
                    const nextType = e.target.value as InlineGuardianDraft['documentType'];
                    setCheckedNotFoundDoc(null);
                    const found = findGuardianByDocument(nextType, draft.documentNumber);
                    if (found) {
                      applyMatchedGuardian(found);
                    } else {
                      onChange({
                        ...draft,
                        mode: 'NEW',
                        guardianId: '',
                        documentType: nextType,
                      });
                    }
                  }}
                  className={fieldInputClass(false)}
                >
                  {DOC_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt}
                    </option>
                  ))}
                </SearchableSelect>
              </FormField>

              <FormField label="Número de Documento" required className="sm:col-span-6">
                <input
                  value={draft.documentNumber}
                  onChange={(e) => {
                    const nextNum = e.target.value;
                    setCheckedNotFoundDoc(null);
                    if (draft.mode === 'EXISTING' || draft.guardianId) {
                      onChange({
                        ...draft,
                        mode: 'NEW',
                        guardianId: '',
                        documentNumber: nextNum,
                        firstName: '',
                        lastName: '',
                        phone: '',
                        email: '',
                        address: '',
                      });
                    } else {
                      onChange({ ...draft, mode: 'NEW', documentNumber: nextNum });
                    }
                  }}
                  onBlur={() => handleVerifyDocument(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleVerifyDocument(true);
                    }
                  }}
                  placeholder="Número sin puntos"
                  className={fieldInputClass(false)}
                />
              </FormField>

              <div className="sm:col-span-3">
                <button
                  type="button"
                  onClick={() => handleVerifyDocument(true)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-2 text-xs font-semibold text-blue-800 shadow-xs hover:bg-blue-50"
                >
                  <Search className="h-3.5 w-3.5" />
                  Verificar Documento
                </button>
              </div>
            </div>

            {matchedExistingGuardian && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span>
                    <strong>Acudiente existente encontrado:</strong>{' '}
                    {matchedExistingGuardian.firstName} {matchedExistingGuardian.lastName} (
                    {matchedExistingGuardian.documentType} {matchedExistingGuardian.documentNumber}).
                    Se vinculará sin duplicar y puedes actualizar su contacto o dirección abajo.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => clearMatchedGuardian(false)}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  <X className="h-3 w-3" />
                  Cambiar
                </button>
              </div>
            )}

            {!matchedExistingGuardian &&
              checkedNotFoundDoc &&
              checkedNotFoundDoc === `${draft.documentType}:${normalizeDoc(draft.documentNumber)}` && (
                <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-700" />
                  <span>
                    Documento disponible: no existe un acudiente registrado con{' '}
                    <strong>
                      {draft.documentType} {draft.documentNumber.trim()}
                    </strong>
                    . Completa los campos abajo para crearlo y vincularlo automáticamente.
                  </span>
                </div>
              )}
          </div>

          {/* Campos unificados (si existe: nombres bloqueados y contacto/residencia actualizables; si es nuevo: todo editable) */}
          {matchedExistingGuardian && (
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-900">
              <MapPin className="h-3.5 w-3.5 text-blue-700" />
              Verifica o actualiza teléfono, correo, dirección y parentesco antes de continuar:
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Parentesco" required>
              <SearchableSelect
                value={draft.relationship}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    relationship: e.target.value as InlineGuardianDraft['relationship'],
                  })
                }
                className={fieldInputClass(false)}
              >
                {RELATIONSHIPS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Nombres" required>
              <input
                value={matchedExistingGuardian ? matchedExistingGuardian.firstName : draft.firstName}
                disabled={Boolean(matchedExistingGuardian)}
                onChange={(e) => onChange({ ...draft, firstName: e.target.value })}
                placeholder="Nombres del acudiente"
                className={`${fieldInputClass(false)} disabled:bg-slate-100 disabled:text-slate-600`}
              />
            </FormField>

            <FormField label="Apellidos" required>
              <input
                value={matchedExistingGuardian ? matchedExistingGuardian.lastName : draft.lastName}
                disabled={Boolean(matchedExistingGuardian)}
                onChange={(e) => onChange({ ...draft, lastName: e.target.value })}
                placeholder="Apellidos del acudiente"
                className={`${fieldInputClass(false)} disabled:bg-slate-100 disabled:text-slate-600`}
              />
            </FormField>

            <FormField label="Teléfono / Celular">
              <input
                value={currentPhone}
                onChange={(e) =>
                  onChange(
                    matchedExistingGuardian
                      ? { ...draft, updatePhone: e.target.value, phone: e.target.value }
                      : { ...draft, phone: e.target.value },
                  )
                }
                placeholder="300 000 0000"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Correo Electrónico">
              <input
                type="email"
                value={currentEmail}
                onChange={(e) =>
                  onChange(
                    matchedExistingGuardian
                      ? { ...draft, updateEmail: e.target.value, email: e.target.value }
                      : { ...draft, email: e.target.value },
                  )
                }
                placeholder="correo@ejemplo.com"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Dirección de Residencia">
              <input
                value={currentAddress}
                onChange={(e) =>
                  onChange(
                    matchedExistingGuardian
                      ? { ...draft, updateAddress: e.target.value, address: e.target.value }
                      : { ...draft, address: e.target.value },
                  )
                }
                placeholder="Dirección completa, barrio o vereda"
                className={fieldInputClass(false)}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-xs">
            <label className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
              <input
                type="checkbox"
                checked={existingStudentGuardians.length === 0 ? true : draft.isPrimaryGuardian}
                disabled={existingStudentGuardians.length === 0}
                onChange={(e) => onChange({ ...draft, isPrimaryGuardian: e.target.checked })}
              />
              Designar como Acudiente Principal (único)
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={draft.isFinancialPayer}
                onChange={(e) => onChange({ ...draft, isFinancialPayer: e.target.checked })}
              />
              Responsable Financiero
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={draft.canPickUp}
                onChange={(e) => onChange({ ...draft, canPickUp: e.target.checked })}
              />
              Autorizado para recoger
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
