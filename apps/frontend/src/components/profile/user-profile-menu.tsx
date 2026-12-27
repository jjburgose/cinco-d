'use client';

import { useEffect, useRef } from 'react';
import { getRoleShortLabel } from '@/components/layout/role-switcher-menu';
import { apiFetch } from '@/lib/api';
import { useAuthStore } from '@/stores/auth.store';
import { UserAvatar } from './user-avatar';
import type { CurrentUserProfileDto } from './user-profile-panel';

interface UserProfileChipProps {
  /** Navega al formulario de edición de Mi Perfil del portal activo. */
  onOpenProfile: () => void;
  /** Resalta sutilmente el chip cuando el usuario ya está viendo Mi Perfil. */
  active?: boolean;
}

export function UserProfileChip({ onOpenProfile, active = false }: UserProfileChipProps) {
  const { tenantToken, tenantUser, rolePreview, updateTenantUser } = useAuthStore();
  const syncedTokenRef = useRef<string | null>(null);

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
        });
      })
      .catch(() => {
        // Silencioso: no interrumpe el portal si falla la precarga del avatar
      });

    return () => {
      cancelled = true;
    };
  }, [tenantToken, tenantUser, updateTenantUser]);

  if (!tenantUser || !tenantToken) return null;

  const fullName =
    `${tenantUser.firstName ?? ''} ${tenantUser.lastName ?? ''}`.trim() || tenantUser.email;
  const activeRoleShort = getRoleShortLabel(rolePreview?.roleCode ?? tenantUser.roles[0]);

  return (
    <button
      type="button"
      onClick={onOpenProfile}
      title={`Ir a Mi Perfil — ${fullName} (${activeRoleShort})`}
      aria-current={active ? 'page' : undefined}
      className={`group inline-flex max-w-[230px] items-center gap-2 rounded-xl border py-1 pl-1.5 pr-2.5 text-left transition ${
        active
          ? 'border-blue-300 bg-blue-50/80 shadow-sm'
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
            active ? 'text-blue-800' : 'text-slate-900 group-hover:text-blue-700'
          }`}
        >
          {fullName}
        </p>
        <p className="truncate text-[10px] font-medium leading-tight text-slate-500">
          {activeRoleShort}
        </p>
      </div>
    </button>
  );
}
