'use client';

import { create } from 'zustand';
import type { PreviewableTenantRoleCode } from '@cincod/shared-validation';
import { resetSessionExpiryState } from '@/lib/session-expiry';

export interface TenantSessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  avatarFileId?: string | null;
  status: string;
  hasPassword: boolean;
  roles: string[];
  permissions: string[];
}

export interface RolePreviewMeta {
  roleCode: PreviewableTenantRoleCode;
  roleName: string;
  targetPortal: '/admin' | '/docente' | '/familia';
  targetUserId: string | null;
  targetUserName: string | null;
  targetUserEmail: string | null;
  isSynthetic: boolean;
}

export interface SuperAdminSessionUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  hasPassword: boolean;
}

interface AuthState {
  tenantToken: string | null;
  tenantUser: TenantSessionUser | null;
  originalAdminSession: { token: string; user: TenantSessionUser } | null;
  rolePreview: RolePreviewMeta | null;
  superAdminToken: string | null;
  superAdmin: SuperAdminSessionUser | null;
  setTenantSession: (token: string, user: TenantSessionUser) => void;
  updateTenantUser: (patch: Partial<TenantSessionUser>) => void;
  startRolePreview: (
    previewToken: string,
    previewUser: TenantSessionUser,
    previewMeta: RolePreviewMeta,
  ) => void;
  exitRolePreview: () => boolean;
  clearTenantSession: () => void;
  setSuperAdminSession: (token: string, admin: SuperAdminSessionUser) => void;
  clearSuperAdminSession: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  tenantToken: null,
  tenantUser: null,
  originalAdminSession: null,
  rolePreview: null,
  superAdminToken: null,
  superAdmin: null,
  setTenantSession: (tenantToken, tenantUser) => {
    resetSessionExpiryState();
    set({
      tenantToken,
      tenantUser,
      originalAdminSession: null,
      rolePreview: null,
    });
  },
  updateTenantUser: (patch) =>
    set((state) => ({
      tenantUser: state.tenantUser ? { ...state.tenantUser, ...patch } : null,
    })),
  startRolePreview: (previewToken, previewUser, previewMeta) =>
    set((state) => {
      const preservedAdmin =
        state.originalAdminSession ??
        (state.tenantToken && state.tenantUser
          ? { token: state.tenantToken, user: state.tenantUser }
          : null);
      return {
        originalAdminSession: preservedAdmin,
        tenantToken: previewToken,
        tenantUser: previewUser,
        rolePreview: previewMeta,
      };
    }),
  exitRolePreview: () => {
    const orig = get().originalAdminSession;
    if (!orig) {
      set({ rolePreview: null });
      return false;
    }
    set({
      tenantToken: orig.token,
      tenantUser: orig.user,
      originalAdminSession: null,
      rolePreview: null,
    });
    return true;
  },
  clearTenantSession: () =>
    set({
      tenantToken: null,
      tenantUser: null,
      originalAdminSession: null,
      rolePreview: null,
    }),
  setSuperAdminSession: (superAdminToken, superAdmin) => {
    resetSessionExpiryState();
    set({ superAdminToken, superAdmin });
  },
  clearSuperAdminSession: () => set({ superAdminToken: null, superAdmin: null }),
}));
