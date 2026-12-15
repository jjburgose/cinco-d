import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import { ErrorCode, type ResolvedTenantContext } from '@cincod/shared-types';
import { DomainException } from '../exceptions/domain.exception';
import { TenantContextStorage } from './tenant-context.storage';
import type { RequestWithTenant } from './tenant-resolution.middleware';

@Injectable()
export class TenantRequiredGuard implements CanActivate {
  constructor(private readonly tenantContextStorage: TenantContextStorage) {}

  canActivate(_context: ExecutionContext): boolean {
    const store = this.tenantContextStorage.getStore();
    if (!store) {
      throw new DomainException(
        ErrorCode.TENANT_CONTEXT_REQUIRED,
        'Esta operación requiere acceder mediante el subdominio de un colegio activo.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return true;
  }
}

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ResolvedTenantContext | undefined => {
    const request = ctx.switchToHttp().getRequest<RequestWithTenant>();
    return request.tenant;
  },
);
