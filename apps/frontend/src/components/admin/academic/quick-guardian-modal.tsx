'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, UserPlus, X } from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import {
  EMPTY_INLINE_GUARDIAN_DRAFT,
  InlineGuardianPicker,
  toInlineGuardianPayload,
  validateInlineGuardianDraft,
  type InlineGuardianDraft,
} from './inline-guardian-picker';
import type { EnrollmentItem, GuardianItem } from './types';

interface QuickGuardianModalProps {
  enrollment: EnrollmentItem | null;
  token: string;
  guardians: GuardianItem[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

/**
 * Modal ligero para asignar o vincular un acudiente directamente desde una fila
 * de Inscripciones o Matrícula Masiva usando el formulario unificado `InlineGuardianPicker`.
 */
export function QuickGuardianModal({
  enrollment,
  token,
  guardians,
  onClose,
  onSaved,
}: QuickGuardianModalProps) {
  const toast = useToast();
  const [draft, setDraft] = useState<InlineGuardianDraft>({
    ...EMPTY_INLINE_GUARDIAN_DRAFT,
    mode: 'NEW',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (enrollment) {
      setDraft({
        ...EMPTY_INLINE_GUARDIAN_DRAFT,
        mode: 'NEW',
        isPrimaryGuardian: true,
      });
    }
  }, [enrollment]);

  if (!enrollment) return null;

  async function handleSave() {
    if (!enrollment) return;
    const payload = toInlineGuardianPayload(draft);
    if (!payload) {
      toast.warning(
        'Completa los datos del acudiente',
        'Ingresa el documento para verificar uno existente o registra los datos del nuevo acudiente.',
      );
      return;
    }
    const err = validateInlineGuardianDraft(draft);
    if (err) {
      toast.warning('Revisa los datos del acudiente', err);
      return;
    }

    setSaving(true);
    try {
      await apiFetch(`/api/enrollments/${enrollment.id}/quick-guardian`, {
        method: 'POST',
        token,
        body: { guardian: payload },
      });
      toast.success(
        'Acudiente asignado',
        `${enrollment.student.fullName} ahora cuenta con acudiente principal y quedó listo para matricular.`,
      );
      await onSaved();
      onClose();
    } catch (e) {
      toast.error('No se pudo asignar el acudiente', e instanceof Error ? e.message : '');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <UserPlus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Asignar Acudiente Rápido
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                <strong>{enrollment.student.fullName}</strong> ({enrollment.student.documentType}{' '}
                {enrollment.student.documentNumber}) · {enrollment.enrollmentCode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4">
          <InlineGuardianPicker
            token={token}
            guardians={guardians}
            draft={draft}
            onChange={setDraft}
            existingStudentId={enrollment.studentId}
            existingStudentGuardians={enrollment.student.guardians ?? []}
            allowSkip={false}
          />
        </div>

        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            {saving ? 'Guardando...' : 'Guardar y Vincular Acudiente'}
          </button>
        </div>
      </div>
    </div>
  );
}
