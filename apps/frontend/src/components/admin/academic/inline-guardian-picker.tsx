'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  MapPin,
  Search,
  Star,
  Unlink,
  UserPlus,
  Users,
} from 'lucide-react';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import type { GuardianItem, StudentGuardianLinkItem } from './types';
import { SearchableSelect } from '@/components/ui/searchable-select';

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
    if (!draft.guardianId) return 'Selecciona un acudiente existente del directorio.';
    if (draft.updateEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.updateEmail.trim())) {
      return 'El correo electrónico del acudiente no es válido.';
    }
    return null;
  }
  if (draft.documentNumber.trim().length < 4) {
    return 'El documento del nuevo acudiente debe tener al menos 4 caracteres.';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const filteredGuardians = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return guardians.slice(0, 12);
    return guardians
      .filter(
        (g) =>
          `${g.firstName} ${g.lastName}`.toLowerCase().includes(q) ||
          g.documentNumber.toLowerCase().includes(q) ||
          (g.phone ?? '').toLowerCase().includes(q) ||
          (g.email ?? '').toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [guardians, searchQuery]);

  const selectedExistingGuardian = useMemo(
    () => guardians.find((g) => g.id === draft.guardianId) ?? null,
    [guardians, draft.guardianId],
  );

  function selectExisting(g: GuardianItem) {
    onChange({
      ...draft,
      mode: 'EXISTING',
      guardianId: g.id,
      updateAddress: g.address ?? '',
      updatePhone: g.phone ?? '',
      updateEmail: g.email ?? '',
      updateOccupation: g.occupation ?? '',
      updateEducationLevel: g.educationLevel ?? '',
      isPrimaryGuardian: existingStudentGuardians.length === 0 ? true : draft.isPrimaryGuardian,
    });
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

      {/* Selector de modo: Omitir / Existente / Nuevo */}
      <div className="grid gap-2.5 sm:grid-cols-3">
        {allowSkip && (
          <button
            type="button"
            onClick={() => onChange({ ...draft, mode: 'NONE' })}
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
        )}

        <button
          type="button"
          onClick={() => onChange({ ...draft, mode: 'EXISTING' })}
          className={`rounded-xl border p-3 text-left text-xs transition ${
            draft.mode === 'EXISTING'
              ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="flex items-center gap-1.5 font-bold text-slate-900">
            <Users className="h-3.5 w-3.5 text-blue-600" />
            Acudiente Existente
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Buscar en el directorio y actualizar residencia o teléfono si cambió.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onChange({ ...draft, mode: 'NEW' })}
          className={`rounded-xl border p-3 text-left text-xs transition ${
            draft.mode === 'NEW'
              ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <p className="flex items-center gap-1.5 font-bold text-slate-900">
            <UserPlus className="h-3.5 w-3.5 text-emerald-600" />
            Crear Acudiente Nuevo
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Registrar datos básicos, contacto y vincular automáticamente.
          </p>
        </button>
      </div>

      {/* MODO EXISTENTE */}
      {draft.mode === 'EXISTING' && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <FormField
            label="Buscar acudiente registrado (por documento, nombre, teléfono o correo)"
            icon={Search}
          >
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ej. 52123456 o María González..."
              className={fieldInputClass(false)}
            />
          </FormField>

          <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/60 p-2">
            {filteredGuardians.length === 0 ? (
              <p className="p-2 text-center text-xs text-slate-500">
                No se encontraron acudientes. Puedes cambiar a &ldquo;Crear Acudiente Nuevo&rdquo;.
              </p>
            ) : (
              filteredGuardians.map((g) => {
                const isSelected = g.id === draft.guardianId;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => selectExisting(g)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50 text-blue-950'
                        : 'border-transparent bg-white hover:border-slate-200'
                    }`}
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {g.firstName} {g.lastName}{' '}
                        <span className="font-mono text-[11px] text-slate-500">
                          ({g.documentType} {g.documentNumber})
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {g.phone || 'Sin tel'} · {g.email || 'Sin correo'}
                        {g.address ? ` · ${g.address}` : ''}
                      </p>
                    </div>
                    {isSelected && <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />}
                  </button>
                );
              })
            )}
          </div>

          {selectedExistingGuardian && (
            <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-950">
                <MapPin className="h-3.5 w-3.5 text-blue-700" />
                Actualizar datos de residencia y contacto de {selectedExistingGuardian.firstName}{' '}
                {selectedExistingGuardian.lastName}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Dirección de Residencia">
                  <input
                    value={draft.updateAddress}
                    onChange={(e) => onChange({ ...draft, updateAddress: e.target.value })}
                    placeholder="Calle / Carrera / Barrio / Vereda"
                    className={fieldInputClass(false)}
                  />
                </FormField>
                <FormField label="Teléfono / Celular">
                  <input
                    value={draft.updatePhone}
                    onChange={(e) => onChange({ ...draft, updatePhone: e.target.value })}
                    placeholder="300 000 0000"
                    className={fieldInputClass(false)}
                  />
                </FormField>
                <FormField label="Correo Electrónico">
                  <input
                    type="email"
                    value={draft.updateEmail}
                    onChange={(e) => onChange({ ...draft, updateEmail: e.target.value })}
                    placeholder="acudiente@ejemplo.com"
                    className={fieldInputClass(false)}
                  />
                </FormField>
                <FormField label="Parentesco con el estudiante" required>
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
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                  <input
                    type="checkbox"
                    checked={
                      existingStudentGuardians.length === 0 ? true : draft.isPrimaryGuardian
                    }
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
      )}

      {/* MODO NUEVO ACUDIENTE */}
      {draft.mode === 'NEW' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Tipo de Documento" required>
              <SearchableSelect
                value={draft.documentType}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    documentType: e.target.value as InlineGuardianDraft['documentType'],
                  })
                }
                className={fieldInputClass(false)}
              >
                {DOC_TYPES.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                ))}
              </SearchableSelect>
            </FormField>

            <FormField label="Número de Documento" required>
              <input
                value={draft.documentNumber}
                onChange={(e) => onChange({ ...draft, documentNumber: e.target.value })}
                placeholder="Número sin puntos"
                className={fieldInputClass(false)}
              />
            </FormField>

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
                value={draft.firstName}
                onChange={(e) => onChange({ ...draft, firstName: e.target.value })}
                placeholder="Nombres del acudiente"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Apellidos" required>
              <input
                value={draft.lastName}
                onChange={(e) => onChange({ ...draft, lastName: e.target.value })}
                placeholder="Apellidos del acudiente"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Teléfono / Celular">
              <input
                value={draft.phone}
                onChange={(e) => onChange({ ...draft, phone: e.target.value })}
                placeholder="300 000 0000"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Correo Electrónico">
              <input
                type="email"
                value={draft.email}
                onChange={(e) => onChange({ ...draft, email: e.target.value })}
                placeholder="correo@ejemplo.com"
                className={fieldInputClass(false)}
              />
            </FormField>

            <FormField label="Dirección de Residencia" className="sm:col-span-2">
              <input
                value={draft.address}
                onChange={(e) => onChange({ ...draft, address: e.target.value })}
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
