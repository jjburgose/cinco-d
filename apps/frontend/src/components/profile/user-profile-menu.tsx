'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, KeyRound, Loader2, LogOut, User } from 'lucide-react';
import { getRoleShortLabel } from '@/components/layout/role-switcher-menu';
import { apiFetch } from '@/lib/api';
import { useAuthStore } from '@/stores/auth.store';
import { UserAvatar } from './user-avatar';
import type { CurrentUserProfileDto } from './user-profile-panel';

interface UserProfileChipProps {
  /** Navega al formulario de edición de Mi Perfil del portal activo. */
  onOpenProfile: () => void;
  /** Navega directamente al formulario de cambio de contraseña segura. */
  onOpenChangePassword: () => void;
  /** Ejecuta el cierre de sesión actual. */
  onLogout: () => void | Promise<void>;
  /** Resalta sutilmente el botón cuando el usuario ya está viendo Mi Perfil. */
  active?: boolean;
}

export function UserProfileChip({
  onOpenProfile,
  onOpenChangePassword,
  onLogout,
  active = false,
}: UserProfileChipProps) {
  const { tenantToken, tenantUser, rolePreview, updateTenantUser } = useAuthStore();
  const syncedTokenRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Sincronización silenciosa una vez por sesión para hidratar avatarFileId en sesiones previas
  useEffect(() => {
    if (!tenantToken || !tenantUser) return;
    if (syncedTokenRef.current === tenantToken) return;
    syncedTokenRef.current = tenantToken;

    if (tenantUser.avatarFileId !== undefined) return;

    let cancelled = false;
    apiFetch<CurrentUserProfileDto>('/api/auth/me', { token: tenantToken })
      .then((res) => {
        if (cancelled) return;
        updateTenantUser({
          avatarFileId: res.avatarFileId,
          phone: res.phone,
          hasPassword: res.hasPassword,
        });
      })
      .catch(() => {
        // Silencioso: no interrumpe el portal si falla la precarga del avatar
      });

    return () => {
      cancelled = true;
    };
  }, [tenantToken, tenantUser, updateTenantUser]);

  // Cierre por clic fuera y tecla Escape
  useEffect(() => {
    if (!open) return;

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!tenantUser || !tenantToken) return null;

  const fullName =
    `${tenantUser.firstName ?? ''} ${tenantUser.lastName ?? ''}`.trim() || tenantUser.email;
  const activeRoleShort = getRoleShortLabel(rolePreview?.roleCode ?? tenantUser.roles[0]);

  async function handleLogoutClick() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} data-tour="user-profile-chip" className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`Menú de usuario — ${fullName} (${activeRoleShort})`}
        className={`group inline-flex max-w-[250px] items-center gap-2 rounded-xl border py-1 pl-1.5 pr-2.5 text-left transition ${
          open || active
            ? 'border-blue-300 bg-blue-50/80 shadow-sm ring-2 ring-blue-500/15'
            : 'border-slate-200/90 bg-slate-50/80 hover:border-slate-300 hover:bg-white hover:shadow-sm'
        }`}
      >
        <UserAvatar
          fileId={tenantUser.avatarFileId}
          token={tenantToken}
          fullName={fullName}
          email={tenantUser.email}
          size="sm"
        />
        <div className="hidden min-w-0 sm:block">
          <p
            className={`truncate text-xs font-bold leading-tight ${
              open || active ? 'text-blue-800' : 'text-slate-900 group-hover:text-blue-700'
            }`}
          >
            {fullName}
          </p>
          <p className="truncate text-[10px] font-medium leading-tight text-slate-500">
            {activeRoleShort}
          </p>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-blue-700' : 'group-hover:text-slate-600'
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Menú de cuenta de usuario"
          className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5"
        >
          {/* Resumen del usuario */}
          <div className="border-b border-slate-100 bg-slate-50/80 px-3.5 py-3">
            <div className="flex items-center gap-2.5">
              <UserAvatar
                fileId={tenantUser.avatarFileId}
                token={tenantToken}
                fullName={fullName}
                email={tenantUser.email}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-extrabold text-slate-900">{fullName}</p>
                <p className="truncate text-[11px] text-slate-500" title={tenantUser.email}>
                  {tenantUser.email}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="inline-flex rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800 ring-1 ring-indigo-100">
                    {activeRoleShort}
                  </span>
                  {rolePreview && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                      <Eye className="h-2.5 w-2.5" />
                      Vista Previa
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Opciones principales */}
          <div className="space-y-0.5 p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenProfile();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-slate-100"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                <User className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-slate-800">Perfil</span>
                <span className="block truncate text-[10px] text-slate-500">
                  Foto, datos personales y firma
                </span>
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenChangePassword();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-slate-100"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <KeyRound className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-slate-800">
                  Cambio de contraseña
                </span>
                <span className="block truncate text-[10px] text-slate-500">
                  Actualizar clave de acceso segura
                </span>
              </span>
            </button>
          </div>

          {/* Cierre de sesión */}
          <div className="border-t border-slate-100 p-1.5">
            <button
              type="button"
              role="menuitem"
              disabled={loggingOut}
              onClick={() => void handleLogoutClick()}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-red-700 transition hover:bg-red-50 disabled:opacity-60"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
                {loggingOut ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogOut className="h-4 w-4" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold">
                  {loggingOut ? 'Cerrando sesión...' : 'Salir'}
                </span>
                <span className="block truncate text-[10px] text-red-500/80">
                  Finalizar sesión actual
                </span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export const UserProfileMenu = UserProfileChip;
