'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ClipboardCheck,
  Eye,
  GraduationCap,
  HeartHandshake,
  Loader2,
  Shield,
  ShieldAlert,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { PreviewableTenantRoleCode } from '@cincod/shared-validation';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { triggerSessionExpired } from '@/lib/session-expiry';
import {
  useAuthStore,
  type RolePreviewMeta,
  type TenantSessionUser,
} from '@/stores/auth.store';

interface PreviewSampleUser {
  userId: string;
  fullName: string;
  email: string;
  meta: string | null;
}

interface PreviewRoleOption {
  code: PreviewableTenantRoleCode;
  name: string;
  targetPortal: '/admin' | '/docente' | '/familia';
  activeUsersCount: number;
  sampleUsers: PreviewSampleUser[];
}

interface PreviewOptionsResponse {
  roles: PreviewRoleOption[];
}

interface PreviewSessionResponse {
  accessToken: string;
  user: TenantSessionUser;
  preview: RolePreviewMeta | null;
  targetPortal: '/admin' | '/docente' | '/familia';
}

interface RoleVisualMeta {
  code: PreviewableTenantRoleCode;
  shortLabel: string;
  label: string;
  description: string;
  group: 'COMMUNITY' | 'MANAGEMENT';
  icon: LucideIcon;
  badgeClass: string;
}

export const ROLE_VISUAL_CATALOG: readonly RoleVisualMeta[] = [
  {
    code: 'TEACHER',
    shortLabel: 'Docente',
    label: 'Docente',
    description: 'Portal Docente (/docente): carga académica, planillas 5D, asistencia y listas PDF.',
    group: 'COMMUNITY',
    icon: BookOpen,
    badgeClass: 'bg-indigo-100 text-indigo-800',
  },
  {
    code: 'STUDENT',
    shortLabel: 'Estudiante',
    label: 'Estudiante',
    description: 'Portal Familias y Estudiantes (/familia): boletines, desempeños y asistencia.',
    group: 'COMMUNITY',
    icon: GraduationCap,
    badgeClass: 'bg-emerald-100 text-emerald-800',
  },
  {
    code: 'GUARDIAN',
    shortLabel: 'Acudiente',
    label: 'Acudiente / Padre de Familia',
    description: 'Portal Familias (/familia): seguimiento académico, boletines QR y convivencia.',
    group: 'COMMUNITY',
    icon: Users,
    badgeClass: 'bg-teal-100 text-teal-800',
  },
  {
    code: 'SCHOOL_ADMIN',
    shortLabel: 'Administrador',
    label: 'Administrador del Colegio',
    description: 'Vista completa de configuración institucional, módulos, usuarios y operación 5D.',
    group: 'MANAGEMENT',
    icon: Shield,
    badgeClass: 'bg-slate-200 text-slate-800',
  },
  {
    code: 'ACADEMIC_COORDINATOR',
    shortLabel: 'Coord. Académico',
    label: 'Coordinador Académico',
    description: 'Gestión académica, planillas 5D, periodos, carga docente e informes.',
    group: 'MANAGEMENT',
    icon: UserCog,
    badgeClass: 'bg-blue-100 text-blue-800',
  },
  {
    code: 'DISCIPLINE_COORDINATOR',
    shortLabel: 'Coord. Convivencia',
    label: 'Coordinador de Convivencia',
    description: 'Seguimiento de estudiantes, asistencia, observador y buzón PQRS.',
    group: 'MANAGEMENT',
    icon: ShieldAlert,
    badgeClass: 'bg-amber-100 text-amber-900',
  },
  {
    code: 'RECTOR',
    shortLabel: 'Rector(a)',
    label: 'Rector(a)',
    description: 'Panel ejecutivo, institución, firmas, consulta académica e informes oficiales.',
    group: 'MANAGEMENT',
    icon: UserCheck,
    badgeClass: 'bg-violet-100 text-violet-800',
  },
  {
    code: 'SECRETARY',
    shortLabel: 'Secretaría',
    label: 'Secretaría Académica',
    description: 'Inscripciones, matrículas, certificados, boletines y portal público.',
    group: 'MANAGEMENT',
    icon: ClipboardCheck,
    badgeClass: 'bg-sky-100 text-sky-800',
  },
  {
    code: 'COUNSELOR',
    shortLabel: 'Orientación / PIAR',
    label: 'Orientación y Psicología (PIAR)',
    description: 'Seguimiento estudiantil, asistencia y apoyo psicoeducativo PIAR.',
    group: 'MANAGEMENT',
    icon: HeartHandshake,
    badgeClass: 'bg-fuchsia-100 text-fuchsia-800',
  },
] as const;

export function getRoleDisplayLabel(roleCode: string | undefined): string {
  const found = ROLE_VISUAL_CATALOG.find((r) => r.code === roleCode);
  return found?.label ?? roleCode ?? 'Usuario';
}

export function getRoleShortLabel(roleCode: string | undefined): string {
  const found = ROLE_VISUAL_CATALOG.find((r) => r.code === roleCode);
  return found?.shortLabel ?? roleCode ?? 'Usuario';
}

export function RoleSwitcherMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const {
    tenantToken,
    tenantUser,
    originalAdminSession,
    rolePreview,
    setTenantSession,
    startRolePreview,
    exitRolePreview,
  } = useAuthStore();

  const [open, setOpen] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [switchingRole, setSwitchingRole] = useState<string | null>(null);
  const [options, setOptions] = useState<PreviewRoleOption[]>([]);
  const [selectedTeacherUserId, setSelectedTeacherUserId] = useState<string>('');
  const [selectedStudentUserId, setSelectedStudentUserId] = useState<string>('');
  const containerRef = useRef<HTMLDivElement>(null);

  const canSwitchRoles = Boolean(
    originalAdminSession || tenantUser?.roles.includes('SCHOOL_ADMIN'),
  );

  const activeRoleCode: PreviewableTenantRoleCode =
    rolePreview?.roleCode ??
    ((tenantUser?.roles[0] as PreviewableTenantRoleCode | undefined) ?? 'SCHOOL_ADMIN');

  const getValidAdminToken = useCallback(async (): Promise<string | null> => {
    const candidate = originalAdminSession?.token ?? tenantToken;
    if (candidate) return candidate;
    try {
      const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
        '/api/auth/refresh',
        { method: 'POST' },
      );
      setTenantSession(refreshed.accessToken, refreshed.user);
      return refreshed.accessToken;
    } catch {
      return null;
    }
  }, [originalAdminSession?.token, tenantToken, setTenantSession]);

  const loadPreviewOptions = useCallback(async () => {
    setLoadingOptions(true);
    try {
      let adminToken = await getValidAdminToken();
      if (!adminToken) return;
      try {
        const res = await apiFetch<PreviewOptionsResponse>('/api/auth/preview-options', {
          token: adminToken,
          skipSessionExpiredHandler: true,
        });
        setOptions(res.roles);
        const teacherOpt = res.roles.find((r) => r.code === 'TEACHER');
        if (teacherOpt && teacherOpt.sampleUsers.length > 0) {
          setSelectedTeacherUserId((prev) =>
            prev && teacherOpt.sampleUsers.some((u) => u.userId === prev)
              ? prev
              : teacherOpt.sampleUsers[0].userId,
          );
        }
        const studentOpt = res.roles.find((r) => r.code === 'STUDENT');
        if (studentOpt && studentOpt.sampleUsers.length > 0) {
          setSelectedStudentUserId((prev) =>
            prev && studentOpt.sampleUsers.some((u) => u.userId === prev)
              ? prev
              : studentOpt.sampleUsers[0].userId,
          );
        }
      } catch {
        // Si el token admin guardado expiró mientras estaba en vista previa, refrescar cookie HttpOnly
        const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
          '/api/auth/refresh',
          { method: 'POST' },
        );
        adminToken = refreshed.accessToken;
        const res = await apiFetch<PreviewOptionsResponse>('/api/auth/preview-options', {
          token: adminToken,
        });
        setOptions(res.roles);
        const teacherOpt = res.roles.find((r) => r.code === 'TEACHER');
        if (teacherOpt && teacherOpt.sampleUsers.length > 0) {
          setSelectedTeacherUserId((prev) =>
            prev && teacherOpt.sampleUsers.some((u) => u.userId === prev)
              ? prev
              : teacherOpt.sampleUsers[0].userId,
          );
        }
        const studentOpt = res.roles.find((r) => r.code === 'STUDENT');
        if (studentOpt && studentOpt.sampleUsers.length > 0) {
          setSelectedStudentUserId((prev) =>
            prev && studentOpt.sampleUsers.some((u) => u.userId === prev)
              ? prev
              : studentOpt.sampleUsers[0].userId,
          );
        }
      }
    } catch {
      // Fallo silencioso: aún se muestran los roles estáticos del catálogo
    } finally {
      setLoadingOptions(false);
    }
  }, [getValidAdminToken]);

  useEffect(() => {
    if (!open) return;
    void loadPreviewOptions();

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, loadPreviewOptions]);

  async function handleReturnToAdmin() {
    setSwitchingRole('SCHOOL_ADMIN');
    try {
      const restored = exitRolePreview();
      if (!restored) {
        const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
          '/api/auth/refresh',
          { method: 'POST' },
        );
        setTenantSession(refreshed.accessToken, refreshed.user);
      }
      setOpen(false);
      toast.info('Vista restaurada', 'Regresaste a tu sesión de Administrador del Colegio.');
      if (pathname !== '/admin') {
        router.push('/admin');
      }
    } catch (err) {
      toast.error(
        'No se pudo restaurar la sesión de Administrador',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSwitchingRole(null);
    }
  }

  async function handleSelectRole(
    roleCode: PreviewableTenantRoleCode,
    explicitTargetUserId?: string | null,
  ) {
    if (roleCode === 'SCHOOL_ADMIN') {
      await handleReturnToAdmin();
      return;
    }

    setSwitchingRole(roleCode);
    try {
      let adminToken = await getValidAdminToken();
      if (!adminToken) {
        triggerSessionExpired(
          'TENANT',
          'Tu sesión ha expirado. Redirigiendo al inicio de sesión...',
        );
        return;
      }

      const body = {
        roleCode,
        targetUserId:
          explicitTargetUserId !== undefined
            ? explicitTargetUserId || null
            : roleCode === 'TEACHER' && selectedTeacherUserId
              ? selectedTeacherUserId
              : roleCode === 'STUDENT' && selectedStudentUserId
                ? selectedStudentUserId
                : null,
      };

      let res: PreviewSessionResponse;
      try {
        res = await apiFetch<PreviewSessionResponse>('/api/auth/preview-role', {
          method: 'POST',
          token: adminToken,
          body,
          skipSessionExpiredHandler: true,
        });
      } catch {
        // Reintentar refrescando el token del administrador real desde la cookie HttpOnly
        const refreshed = await apiFetch<{ accessToken: string; user: TenantSessionUser }>(
          '/api/auth/refresh',
          { method: 'POST' },
        );
        setTenantSession(refreshed.accessToken, refreshed.user);
        adminToken = refreshed.accessToken;
        res = await apiFetch<PreviewSessionResponse>('/api/auth/preview-role', {
          method: 'POST',
          token: adminToken,
          body,
        });
      }

      if (res.preview) {
        startRolePreview(res.accessToken, res.user, res.preview);
        const identityNote = res.preview.targetUserName
          ? `Viendo como ${res.preview.targetUserName}`
          : 'Vista simulada con los permisos reales del rol';
        toast.success(`Vista de rol: ${res.preview.roleName}`, identityNote);
      }
      setOpen(false);
      if (pathname !== res.targetPortal) {
        router.push(res.targetPortal);
      }
    } catch (err) {
      toast.error(
        'No se pudo cambiar de rol',
        err instanceof Error ? err.message : 'Verifica los permisos de tu cuenta.',
      );
    } finally {
      setSwitchingRole(null);
    }
  }

  if (!canSwitchRoles) return null;

  const optionMap = new Map(options.map((o) => [o.code, o]));
  const teacherOption = optionMap.get('TEACHER');
  const studentOption = optionMap.get('STUDENT');
  const communityRoles = ROLE_VISUAL_CATALOG.filter((r) => r.group === 'COMMUNITY');
  const managementRoles = ROLE_VISUAL_CATALOG.filter((r) => r.group === 'MANAGEMENT');

  return (
    <div ref={containerRef} data-tour="role-switcher" className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Cambiar de rol para revisar la vista de cada portal"
        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
          rolePreview
            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
        }`}
      >
        <Eye className={`h-3.5 w-3.5 ${rolePreview ? 'text-amber-700' : 'text-indigo-600'}`} />
        <span className="hidden sm:inline">
          {rolePreview ? `Vista: ${getRoleShortLabel(rolePreview.roleCode)}` : 'Cambiar Rol'}
        </span>
        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-[340px] max-w-[92vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-[390px]"
        >
          <div className="border-b border-slate-100 bg-slate-50/90 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-indigo-600" />
                <p className="text-xs font-bold text-slate-900">Cambiar Vista de Rol</p>
              </div>
              {loadingOptions && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
            </div>
            <p className="mt-1 text-[11px] leading-snug text-slate-500">
              Explora cada portal con los permisos reales del rol sin cerrar tu sesión de
              Administrador.
            </p>
            {rolePreview && (
              <button
                type="button"
                disabled={switchingRole !== null}
                onClick={() => void handleReturnToAdmin()}
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Volver a Administrador del Colegio
              </button>
            )}
          </div>

          <div className="max-h-[70vh] space-y-3 overflow-y-auto p-3">
            {/* Grupo 1: Portales Docente, Estudiante y Acudiente */}
            <div>
              <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Portales Docente, Estudiante y Familia
              </p>
              <div className="space-y-1.5">
                {communityRoles.map((role) => {
                  const Icon = role.icon;
                  const meta = optionMap.get(role.code);
                  const isCurrent = activeRoleCode === role.code;
                  const isBusy = switchingRole === role.code;

                  return (
                    <div
                      key={role.code}
                      className={`rounded-xl border transition ${
                        isCurrent
                          ? 'border-indigo-200 bg-indigo-50/60'
                          : 'border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50/70'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={switchingRole !== null}
                        onClick={() => void handleSelectRole(role.code)}
                        className="flex w-full items-start gap-2.5 px-3 py-2 text-left disabled:opacity-60"
                      >
                        <div
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${role.badgeClass}`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Icon className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-slate-900">
                              {role.label}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {meta && meta.activeUsersCount > 0 && (
                                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {meta.activeUsersCount}
                                </span>
                              )}
                              {isCurrent && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  <Check className="h-2.5 w-2.5" />
                                  Actual
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                            {role.description}
                          </p>
                        </div>
                      </button>

                      {/* Selector de estudiante matriculado para probar /familia (ABAC-10) */}
                      {role.code === 'STUDENT' &&
                        studentOption &&
                        studentOption.sampleUsers.length > 0 && (
                          <div className="border-t border-slate-100/80 px-3 pb-2.5 pt-2">
                            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Estudiante a previsualizar (matrícula real)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <div className="min-w-0 flex-1">
                                <SearchableSelect
                                  value={selectedStudentUserId}
                                  onChange={(e) => setSelectedStudentUserId(e.target.value)}
                                  searchPlaceholder="Buscar estudiante..."
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-800"
                                >
                                  {studentOption.sampleUsers.map((st) => (
                                    <option key={st.userId} value={st.userId}>
                                      {st.fullName}
                                      {st.meta ? ` (${st.meta})` : ''}
                                    </option>
                                  ))}
                                </SearchableSelect>
                              </div>
                              <button
                                type="button"
                                disabled={switchingRole !== null || !selectedStudentUserId}
                                onClick={() =>
                                  void handleSelectRole('STUDENT', selectedStudentUserId)
                                }
                                className="shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:opacity-90 disabled:opacity-50"
                                style={{ backgroundColor: 'var(--brand-primary)' }}
                              >
                                Ver
                              </button>
                            </div>
                          </div>
                        )}

                      {/* Selector de docente real para ver su carga ABAC-01 exacta */}
                      {role.code === 'TEACHER' &&
                        teacherOption &&
                        teacherOption.sampleUsers.length > 0 && (
                          <div className="border-t border-slate-100/80 px-3 pb-2.5 pt-2">
                            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Docente a previsualizar (carga real)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <div className="min-w-0 flex-1">
                                <SearchableSelect
                                  value={selectedTeacherUserId}
                                  onChange={(e) => setSelectedTeacherUserId(e.target.value)}
                                  searchPlaceholder="Buscar docente..."
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-800"
                                >
                                  {teacherOption.sampleUsers.map((t) => (
                                    <option key={t.userId} value={t.userId}>
                                      {t.fullName}
                                      {t.meta ? ` (${t.meta})` : ''}
                                    </option>
                                  ))}
                                </SearchableSelect>
                              </div>
                              <button
                                type="button"
                                disabled={switchingRole !== null || !selectedTeacherUserId}
                                onClick={() =>
                                  void handleSelectRole('TEACHER', selectedTeacherUserId)
                                }
                                className="shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:opacity-90 disabled:opacity-50"
                                style={{ backgroundColor: 'var(--brand-primary)' }}
                              >
                                Ver
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Grupo 2: Roles Directivos y de Gestión (/admin) */}
            <div className="border-t border-slate-100 pt-2.5">
              <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Gestión Institucional y Coordinación (/admin)
              </p>
              <div className="space-y-1">
                {managementRoles.map((role) => {
                  const Icon = role.icon;
                  const meta = optionMap.get(role.code);
                  const isCurrent = activeRoleCode === role.code;
                  const isBusy = switchingRole === role.code;

                  return (
                    <button
                      key={role.code}
                      type="button"
                      disabled={switchingRole !== null}
                      onClick={() => void handleSelectRole(role.code)}
                      className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition disabled:opacity-60 ${
                        isCurrent
                          ? 'border-indigo-200 bg-indigo-50/60'
                          : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${role.badgeClass}`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Icon className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-slate-900">
                            {role.label}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {meta && meta.activeUsersCount > 0 && (
                              <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {meta.activeUsersCount}
                              </span>
                            )}
                            {isCurrent && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                <Check className="h-2.5 w-2.5" />
                                Actual
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                          {role.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
