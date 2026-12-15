'use client';

import { create } from 'zustand';

export interface TenantSessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  hasPassword: boolean;
  roles: string[];
  permissions: string[];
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
  superAdminToken: string | null;
  superAdmin: SuperAdminSessionUser | null;
  setTenantSession: (token: string, user: TenantSessionUser) => void;
  clearTenantSession: () => void;
  setSuperAdminSession: (token: string, admin: SuperAdminSessionUser) => void;
  clearSuperAdminSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  tenantToken: null,
  tenantUser: null,
  superAdminToken: null,
  superAdmin: null,
  setTenantSession: (tenantToken, tenantUser) => set({ tenantToken, tenantUser }),
  clearTenantSession: () => set({ tenantToken: null, tenantUser: null }),
  setSuperAdminSession: (superAdminToken, superAdmin) =>
    set({ superAdminToken, superAdmin }),
  clearSuperAdminSession: () => set({ superAdminToken: null, superAdmin: null }),
}));
