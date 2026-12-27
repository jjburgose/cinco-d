import type { Request } from 'express';
import type { ResolvedTenantContext } from '@cincod/shared-types';

export interface TenantAccessJwtPayload {
  sub: string;
  email: string;
  scope: 'TENANT';
  tenantId: string;
  tenantSlug: string;
  roles: string[];
  permissions: string[];
  previewMode?: boolean;
  impersonatedByUserId?: string;
  impersonatedByEmail?: string;
}

export interface SuperAdminAccessJwtPayload {
  sub: string;
  email: string;
  scope: 'SUPER_ADMIN';
  role: string;
}

export interface AuthenticatedTenantRequest extends Request {
  tenant?: ResolvedTenantContext;
  user?: TenantAccessJwtPayload;
  superAdmin?: SuperAdminAccessJwtPayload;
}
