'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Briefcase,
  Building2,
  Camera,
  CheckCircle2,
  Eye,
  GraduationCap,
  IdCard,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  PenTool,
  Phone,
  Save,
  ShieldAlert,
  Trash2,
  User,
} from 'lucide-react';
import { MySignaturePanel } from '@/components/signatures/my-signature-panel';
import { FormField, fieldInputClass } from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore } from '@/stores/auth.store';
import { ChangePasswordPanel } from './change-password-panel';
import { UserAvatar } from './user-avatar';

export interface CurrentUserProfileDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  documentType: string | null;
  documentNumber: string | null;
  phone: string | null;
  avatarFileId: string | null;
  status: string;
  hasPassword: boolean;
  lastLoginAt: string | null;
  roles: string[];
  roleDetails: Array<{ code: string; name: string }>;
  campuses: Array<{ id: string; code: string; name: string }>;
  teacherProfile: {
    employeeCode: string | null;
    specialty: string | null;
    scalingGrade: string | null;
  } | null;
  guardianProfile: {
    address: string | null;
    occupation: string | null;
  } | null;
  studentProfile: {
    studentCode: string;
    residenceAddress: string | null;
  } | null;
  isPreviewMode: boolean;
  lockedFieldsReason: string;
}

/**
 * Recorta y centra la fotografía en un cuadrado de hasta 512x512 px para garantizar
 * encuadre limpio y carga ágil (< 200 KB) respetando PNG/JPEG/WEBP.
 */
async function processSquareAvatar(file: File): Promise<File> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No fue posible leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);
    const targetSide = Math.min(512, Math.max(128, side));

    const canvas = document.createElement('canvas');
    canvas.width = targetSide;
    canvas.height = targetSide;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetSide, targetSide);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSide, targetSide);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
    );
    if (!blob) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'avatar';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export type ProfileTabKey = 'PROFILE' | 'PASSWORD' | 'SIGNATURE';

interface UserProfilePanelProps {
  initialTab?: ProfileTabKey;
  /** Incrementar desde el contenedor padre cuando se solicita activar una pestaña explícita desde el menú de usuario. */
  tabVersion?: number;
}

export function UserProfilePanel({
  initialTab = 'PROFILE',
  tabVersion = 0,
}: UserProfilePanelProps) {
  const toast = useToast();
  const { tenantToken, tenantUser, rolePreview, updateTenantUser } = useAuthStore();

  const [activeTab, setActiveTab] = useState<ProfileTabKey>(initialTab);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [deletingAvatar, setDeletingAvatar] = useState(false);
  const [avatarRefreshKey, setAvatarRefreshKey] = useState(0);
  const [profile, setProfile] = useState<CurrentUserProfileDto | null>(null);

  const [form, setForm] = useState({
    phone: '',
    specialty: '',
    address: '',
    occupation: '',
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isPreview = Boolean(rolePreview);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, tabVersion]);

  const loadProfile = useCallback(async () => {
    if (!tenantToken) return;
    setLoading(true);
    try {
      const res = await apiFetch<CurrentUserProfileDto>('/api/auth/me', { token: tenantToken });
      setProfile(res);
      setForm({
        phone: res.phone ?? '',
        specialty: res.teacherProfile?.specialty ?? '',
        address: res.guardianProfile?.address ?? '',
        occupation: res.guardianProfile?.occupation ?? '',
      });
      if (res.avatarFileId !== (tenantUser?.avatarFileId ?? null)) {
        updateTenantUser({ avatarFileId: res.avatarFileId, phone: res.phone });
      }
    } catch (err) {
      toast.error(
        'No se pudo cargar tu perfil',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [tenantToken, tenantUser?.avatarFileId, updateTenantUser, toast]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  async function handleAvatarFileChange(e: ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile || !tenantToken || isPreview) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(rawFile.type)) {
      toast.warning('Formato no permitido', 'Sube una imagen PNG, JPG o WEBP.');
      return;
    }
    if (rawFile.size > 5 * 1024 * 1024) {
      toast.warning('Imagen demasiado grande', 'Selecciona una foto de hasta 5 MB.');
      return;
    }

    setUploadingAvatar(true);
    try {
      const processed = await processSquareAvatar(rawFile);
      const fd = new FormData();
      fd.append('file', processed);
      const res = await apiFetch<{ avatarFileId: string; profile: CurrentUserProfileDto }>(
        '/api/auth/me/avatar',
        {
          method: 'POST',
          token: tenantToken,
          body: fd,
          isFormData: true,
        },
      );
      setProfile(res.profile);
      updateTenantUser({ avatarFileId: res.avatarFileId });
      setAvatarRefreshKey((k) => k + 1);
      toast.success('Fotografía actualizada', 'Tu foto de perfil ya está visible en la plataforma.');
    } catch (err) {
      toast.error(
        'No se pudo actualizar la foto',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleDeleteAvatar() {
    if (!tenantToken || !profile?.avatarFileId || isPreview) return;
    if (!window.confirm('¿Deseas retirar tu fotografía de perfil actual?')) return;
    setDeletingAvatar(true);
    try {
      const res = await apiFetch<{ avatarFileId: null; profile: CurrentUserProfileDto }>(
        '/api/auth/me/avatar',
        {
          method: 'DELETE',
          token: tenantToken,
        },
      );
      setProfile(res.profile);
      updateTenantUser({ avatarFileId: null });
      setAvatarRefreshKey((k) => k + 1);
      toast.info('Fotografía retirada', 'Se mostrarán tus iniciales en el encabezado.');
    } catch (err) {
      toast.error(
        'No se pudo retirar la foto',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setDeletingAvatar(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken || !profile || isPreview) return;

    setSaving(true);
    try {
      const payload: Record<string, string | null> = {
        phone: form.phone.trim() || null,
      };
      if (profile.teacherProfile) {
        payload.specialty = form.specialty.trim() || null;
      }
      if (profile.guardianProfile) {
        payload.address = form.address.trim() || null;
        payload.occupation = form.occupation.trim() || null;
      }

      const updated = await apiFetch<CurrentUserProfileDto>('/api/auth/me', {
        method: 'PATCH',
        token: tenantToken,
        body: payload,
      });
      setProfile(updated);
      updateTenantUser({
        phone: updated.phone,
        avatarFileId: updated.avatarFileId,
      });
      toast.success('Perfil actualizado', 'Tus datos de contacto se guardaron correctamente.');
    } catch (err) {
      toast.error(
        'No se pudo guardar el perfil',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSaving(false);
    }
  }

  if (!tenantToken || !tenantUser) return null;

  const fullName = profile
    ? `${profile.firstName} ${profile.lastName}`.trim() || profile.email
    : `${tenantUser.firstName ?? ''} ${tenantUser.lastName ?? ''}`.trim() || tenantUser.email;

  return (
    <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Encabezado principal del formulario de Perfil */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <UserAvatar
            fileId={profile?.avatarFileId ?? tenantUser.avatarFileId}
            token={tenantToken}
            fullName={fullName}
            email={profile?.email ?? tenantUser.email}
            size="lg"
            className="ring-2 ring-slate-100"
            refreshKey={avatarRefreshKey}
          />
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold text-slate-900">Mi Perfil</h1>
            <p className="truncate text-xs text-slate-500">
              Administra tu fotografía, datos de contacto, contraseña segura y firma digital
              institucional.
            </p>
          </div>
        </div>

        {!isPreview && profile && activeTab !== 'PASSWORD' && (
          <button
            type="button"
            onClick={() => setActiveTab('PASSWORD')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <KeyRound className="h-3.5 w-3.5 text-blue-700" />
            {profile.hasPassword ? 'Cambiar contraseña' : 'Configurar contraseña'}
          </button>
        )}
      </div>

      {/* Aviso de Vista Previa de Rol */}
      {isPreview && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            <strong>Modo Vista Previa de Rol activo:</strong> estás inspeccionando el perfil en modo
            solo lectura. Regresa a tu sesión de Administrador para editar tu fotografía, tus datos,
            tu contraseña o tu firma digital.
          </p>
        </div>
      )}

      {/* Pestañas: 1) Foto y Datos Personales · 2) Cambio de Contraseña · 3) Mi Firma Digital */}
      <FormTabs
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as ProfileTabKey)}
        tabs={[
          {
            id: 'PROFILE',
            label: 'Foto y Datos Personales',
            icon: User,
          },
          {
            id: 'PASSWORD',
            label: 'Cambio de Contraseña',
            icon: KeyRound,
          },
          {
            id: 'SIGNATURE',
            label: 'Mi Firma Digital',
            icon: PenTool,
          },
        ]}
      />

      {activeTab === 'PROFILE' ? (
        loading || !profile ? (
          <div className="flex justify-center py-14">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Bloque 1: Fotografía de Perfil */}
            <div className="flex flex-col items-center gap-5 rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-50/90 via-white to-slate-50/70 p-5 sm:flex-row sm:items-center">
              <div className="relative shrink-0">
                <UserAvatar
                  fileId={profile.avatarFileId}
                  token={tenantToken}
                  fullName={`${profile.firstName} ${profile.lastName}`}
                  email={profile.email}
                  size="xl"
                  className="ring-4 ring-white shadow-md"
                  refreshKey={avatarRefreshKey}
                />
                {!isPreview && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                    title="Cambiar fotografía de perfil"
                    className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-white shadow-md transition hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    {uploadingAvatar ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAvatarFileChange(e)}
                  className="hidden"
                />
              </div>

              <div className="min-w-0 flex-1 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                  <h2 className="text-base font-extrabold text-slate-900">
                    {profile.firstName} {profile.lastName}
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    <CheckCircle2 className="h-3 w-3" />
                    {profile.status}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{profile.email}</p>

                <div className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start">
                  {profile.roleDetails.map((r) => (
                    <span
                      key={r.code}
                      className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-100"
                    >
                      {r.name}
                    </span>
                  ))}
                  {profile.campuses.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
                    >
                      <Building2 className="h-3 w-3 text-slate-500" />
                      {c.name}
                    </span>
                  ))}
                </div>

                {!isPreview && (
                  <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {uploadingAvatar
                        ? 'Subiendo foto...'
                        : profile.avatarFileId
                          ? 'Cambiar fotografía'
                          : 'Subir fotografía'}
                    </button>
                    {profile.avatarFileId && (
                      <button
                        type="button"
                        disabled={deletingAvatar}
                        onClick={() => void handleDeleteAvatar()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/60 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {deletingAvatar ? 'Retirando...' : 'Quitar foto'}
                      </button>
                    )}
                    <span className="text-[10px] text-slate-400">
                      PNG, JPG o WEBP · recorte cuadrado automático
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Bloque 2: Datos Editables por el Usuario */}
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Información de Contacto y Perfil (Editable)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Mantén tus datos de contacto actualizados para comunicaciones institucionales.
                    </p>
                  </div>
                  {!isPreview && (
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {saving ? 'Guardando...' : 'Guardar Cambios'}
                    </button>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Teléfono / Celular" icon={Phone}>
                    <input
                      type="tel"
                      disabled={isPreview}
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="Ej. 3001234567"
                      className={fieldInputClass(false)}
                    />
                  </FormField>

                  {profile.teacherProfile && (
                    <FormField label="Especialidad / Área de formación" icon={GraduationCap}>
                      <input
                        type="text"
                        disabled={isPreview}
                        value={form.specialty}
                        onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                        placeholder="Ej. Licenciado en Matemáticas"
                        className={fieldInputClass(false)}
                      />
                    </FormField>
                  )}

                  {profile.guardianProfile && (
                    <>
                      <FormField label="Dirección de residencia" icon={MapPin}>
                        <input
                          type="text"
                          disabled={isPreview}
                          value={form.address}
                          onChange={(e) => setForm({ ...form, address: e.target.value })}
                          placeholder="Dirección actual"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                      <FormField label="Ocupación" icon={Briefcase}>
                        <input
                          type="text"
                          disabled={isPreview}
                          value={form.occupation}
                          onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                          placeholder="Ocupación o profesión"
                          className={fieldInputClass(false)}
                        />
                      </FormField>
                    </>
                  )}
                </div>
              </div>
            </form>

            {/* Bloque 3: Datos Oficiales Bloqueados (Solo Secretaría Académica) */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
              <div className="flex items-start gap-3 rounded-xl border border-amber-200/90 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-bold">
                    Datos de identidad oficial protegidos (solo Secretaría Académica)
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-amber-900">
                    {profile.lockedFieldsReason}
                  </p>
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <Lock className="h-3 w-3 text-slate-400" />
                    Nombres
                  </label>
                  <input
                    type="text"
                    disabled
                    value={profile.firstName}
                    className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 text-xs font-semibold text-slate-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <Lock className="h-3 w-3 text-slate-400" />
                    Apellidos
                  </label>
                  <input
                    type="text"
                    disabled
                    value={profile.lastName}
                    className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 text-xs font-semibold text-slate-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <IdCard className="h-3 w-3 text-slate-400" />
                    Tipo y Número de Documento
                    <Lock className="h-3 w-3 text-slate-400" />
                  </label>
                  <input
                    type="text"
                    disabled
                    value={
                      profile.documentNumber
                        ? `${profile.documentType ?? ''} ${profile.documentNumber}`.trim()
                        : 'No registrado — actualizar en Secretaría'
                    }
                    className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 font-mono text-xs font-semibold text-slate-600"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <Mail className="h-3 w-3 text-slate-400" />
                    Correo Electrónico Institucional / Acceso
                    <Lock className="h-3 w-3 text-slate-400" />
                  </label>
                  <input
                    type="text"
                    disabled
                    value={profile.email}
                    className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 text-xs font-semibold text-slate-600"
                  />
                </div>

                {profile.teacherProfile?.employeeCode && (
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                      <Lock className="h-3 w-3 text-slate-400" />
                      Código Docente
                    </label>
                    <input
                      type="text"
                      disabled
                      value={profile.teacherProfile.employeeCode}
                      className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 font-mono text-xs font-semibold text-slate-600"
                    />
                  </div>
                )}

                {profile.teacherProfile?.scalingGrade && (
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                      <Lock className="h-3 w-3 text-slate-400" />
                      Escalafón Docente
                    </label>
                    <input
                      type="text"
                      disabled
                      value={profile.teacherProfile.scalingGrade}
                      className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 text-xs font-semibold text-slate-600"
                    />
                  </div>
                )}

                {profile.studentProfile?.studentCode && (
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                      <Lock className="h-3 w-3 text-slate-400" />
                      Código Estudiantil
                    </label>
                    <input
                      type="text"
                      disabled
                      value={profile.studentProfile.studentCode}
                      className="w-full cursor-not-allowed rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-2 font-mono text-xs font-semibold text-slate-600"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      ) : activeTab === 'PASSWORD' ? (
        <ChangePasswordPanel
          hasPassword={profile?.hasPassword ?? tenantUser.hasPassword}
          readOnly={isPreview}
          onPasswordChanged={() => {
            setProfile((prev) => (prev ? { ...prev, hasPassword: true } : prev));
          }}
        />
      ) : (
        <MySignaturePanel token={tenantToken} embedded readOnly={isPreview} />
      )}
    </div>
  );
}
