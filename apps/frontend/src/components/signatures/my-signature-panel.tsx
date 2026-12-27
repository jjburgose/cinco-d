'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  PenTool,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { SignatureCaptureModal } from './signature-capture-modal';
import { AuthenticatedSignatureImage } from './signature-image';

interface MySignatureResponse {
  userId: string;
  fullName: string;
  email: string;
  roles: Array<{ code: string; name: string }>;
  allowSelfManagement: boolean;
  hasSignature: boolean;
  signatureFileId: string | null;
  signatureTitle: string | null;
  signatureSubtitle: string | null;
  signatureUpdatedAt: string | null;
  activeYearName: string | null;
  homeroomGroups: string[];
  coordinatedGroups: Array<{
    type: string;
    typeLabel: string;
    groupLabel: string;
  }>;
}

interface MySignaturePanelProps {
  token: string;
  embedded?: boolean;
  readOnly?: boolean;
}

export function MySignaturePanel({
  token,
  embedded = false,
  readOnly = false,
}: MySignaturePanelProps) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<MySignatureResponse | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<MySignatureResponse>('/api/signatures/me', { token });
      setData(res);
    } catch (err) {
      toast.error('No se pudo cargar tu firma digital', err instanceof Error ? err.message : '');
    } finally {
      setLoading(false);
    }
  }, [token, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(payload: {
    file: File | null;
    signatureTitle?: string | null;
    signatureSubtitle?: string | null;
  }) {
    if (payload.file) {
      const form = new FormData();
      form.append('file', payload.file);
      if (payload.signatureTitle !== undefined && payload.signatureTitle !== null) {
        form.append('signatureTitle', payload.signatureTitle);
      }
      if (payload.signatureSubtitle !== undefined && payload.signatureSubtitle !== null) {
        form.append('signatureSubtitle', payload.signatureSubtitle);
      }
      await apiFetch('/api/signatures/me', {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
    } else {
      await apiFetch('/api/signatures/me/metadata', {
        method: 'PATCH',
        token,
        body: {
          signatureTitle: payload.signatureTitle ?? null,
          signatureSubtitle: payload.signatureSubtitle ?? null,
        },
      });
    }
    toast.success('Firma digital actualizada', 'Tu firma ya está disponible para los informes PDF.');
    setRefreshKey((k) => k + 1);
    await load();
  }

  async function handleDelete() {
    if (!window.confirm('¿Deseas eliminar tu firma digital cargada?')) return;
    setDeleting(true);
    try {
      await apiFetch('/api/signatures/me', { method: 'DELETE', token });
      toast.success('Firma eliminada', 'Se retiró tu imagen de firma digital.');
      setRefreshKey((k) => k + 1);
      await load();
    } catch (err) {
      toast.error('No se pudo eliminar la firma', err instanceof Error ? err.message : '');
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div
        className={
          embedded
            ? 'flex justify-center py-10'
            : 'flex justify-center rounded-2xl border border-slate-200 bg-white p-12 shadow-sm'
        }
      >
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-900">
        No fue posible consultar el perfil de firma digital para tu usuario.
      </div>
    );
  }

  const canManageSignature = data.allowSelfManagement && !readOnly;
  const isStaffUser = data.roles.some(
    (r) => !['STUDENT', 'GUARDIAN', 'ASPIRANT'].includes(r.code),
  );

  return (
    <div
      className={
        embedded
          ? 'space-y-4'
          : 'space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm'
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <PenTool className="h-4 w-4 text-blue-700" />
            Mi Firma Digital
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {isStaffUser
              ? 'Tu firma digital se utiliza automáticamente en boletines, planillas, certificados y actas donde aparezcas como autoridad, coordinador o director de grupo.'
              : 'Tu firma digital se utiliza en matrículas, actas, compromisos académicos o de convivencia y constancias institucionales que requieran tu respaldo.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageSignature ? (
            <>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-90"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <PenTool className="h-3.5 w-3.5" />
                {data.hasSignature ? 'Reemplazar o editar firma' : 'Cargar / Firmar ahora'}
              </button>
              {data.hasSignature && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>
              )}
            </>
          ) : readOnly ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" />
              Solo lectura en Vista Previa
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" />
              Autogestión desactivada por administración
            </span>
          )}
        </div>
      </div>

      {/* Estado + Vista Previa */}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50/70 p-6 text-center">
          <div className="mb-2 flex items-center gap-1.5">
            {data.hasSignature ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Firma digital activa
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5" />
                Sin firma digital registrada
              </span>
            )}
          </div>

          <div className="mt-2 flex w-full max-w-xs flex-col items-center rounded-xl border border-slate-200 bg-white px-6 py-5 shadow-sm">
            <div className="flex h-16 items-end justify-center">
              {data.hasSignature && data.signatureFileId ? (
                <AuthenticatedSignatureImage
                  fileId={data.signatureFileId}
                  token={token}
                  refreshKey={refreshKey}
                  alt={`Firma de ${data.fullName}`}
                  className="max-h-16 max-w-[200px] object-contain"
                />
              ) : (
                <span className="pb-2 text-xs italic text-slate-400">Sin imagen cargada</span>
              )}
            </div>
            <div className="mt-1 h-px w-full bg-slate-800" />
            <p className="mt-1.5 text-xs font-extrabold text-slate-900">{data.fullName}</p>
            <p className="text-[11px] font-medium text-slate-600">
              {data.signatureTitle || 'Sin cargo configurado'}
            </p>
            {data.signatureSubtitle && (
              <p className="text-[10px] text-slate-500">{data.signatureSubtitle}</p>
            )}
          </div>

          {data.signatureUpdatedAt && (
            <p className="mt-3 text-[11px] text-slate-500">
              Última actualización:{' '}
              {new Date(data.signatureUpdatedAt).toLocaleString('es-CO', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </p>
          )}
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs">
          <div>
            <p className="font-bold text-slate-800">Tus roles institucionales</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {data.roles.map((r) => (
                <span
                  key={r.code}
                  className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800"
                >
                  {r.name}
                </span>
              ))}
            </div>
          </div>

          {data.homeroomGroups.length > 0 && (
            <div>
              <p className="font-bold text-slate-800">
                Dirección de Grupo ({data.activeYearName ?? 'Año activo'})
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {data.homeroomGroups.map((g) => (
                  <span
                    key={g}
                    className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                  >
                    {g}
                  </span>
                ))}
              </div>
            </div>
          )}

          {data.coordinatedGroups.length > 0 && (
            <div>
              <p className="font-bold text-slate-800">
                Grupos bajo tu coordinación ({data.activeYearName ?? 'Año activo'})
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {data.coordinatedGroups.map((c, idx) => (
                  <span
                    key={`${c.type}-${c.groupLabel}-${idx}`}
                    className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800"
                  >
                    {c.groupLabel} · {c.typeLabel}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <p className="flex items-center gap-1.5 font-bold text-slate-800">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Protección y auditoría (Ley 1581)
            </p>
            <p className="mt-1 leading-relaxed">
              Tu firma se almacena de forma privada en la carpeta aislada de la institución (nunca
              se publica en enlaces abiertos) y cada actualización queda registrada en auditoría.
            </p>
          </div>
        </div>
      </div>

      <SignatureCaptureModal
        open={modalOpen}
        token={token}
        personName={data.fullName}
        initialTitle={data.signatureTitle}
        initialSubtitle={data.signatureSubtitle}
        existingFileId={data.signatureFileId}
        modalTitle="Gestionar Mi Firma Digital"
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
      />
    </div>
  );
}
