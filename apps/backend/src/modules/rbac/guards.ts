import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { ErrorCode } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import type {
  AuthenticatedTenantRequest,
  SuperAdminAccessJwtPayload,
  TenantAccessJwtPayload,
} from './auth.types';

export const PERMISSIONS_KEY = 'cincod:permissions';
export const REQUIRE_MODULE_KEY = 'cincod:require_module';

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export const RequireModule = (moduleCode: string) =>
  SetMetadata(REQUIRE_MODULE_KEY, moduleCode);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantAccessJwtPayload => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedTenantRequest>();
    if (!req.user) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Sesión no autenticada.', HttpStatus.UNAUTHORIZED);
    }
    return req.user;
  },
);

export const CurrentSuperAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SuperAdminAccessJwtPayload => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedTenantRequest>();
    if (!req.superAdmin) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Sesión SuperAdmin no autenticada.', HttpStatus.UNAUTHORIZED);
    }
    return req.superAdmin;
  },
);

function extractBearerToken(req: AuthenticatedTenantRequest): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new DomainException(
      ErrorCode.UNAUTHORIZED,
      'Token de acceso requerido en cabecera Authorization Bearer.',
      HttpStatus.UNAUTHORIZED,
    );
  }
  return header.slice(7).trim();
}

@Injectable()
export class TenantJwtAuthGuard implements CanActivate {
  private readonly secret: string;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {
    this.secret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedTenantRequest>();
    const store = this.tenantContextStorage.getStore();
    if (!store) {
      throw new DomainException(
        ErrorCode.TENANT_CONTEXT_REQUIRED,
        'Contexto de colegio requerido.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const token = extractBearerToken(req);
    try {
      const payload = jwt.verify(token, this.secret) as TenantAccessJwtPayload;
      if (payload.scope !== 'TENANT' || payload.tenantId !== store.tenant.id) {
        throw new DomainException(
          ErrorCode.UNAUTHORIZED,
          'El token no corresponde a la institución actual.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      req.user = payload;
      return true;
    } catch (err) {
      if (err instanceof DomainException) throw err;
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Token de acceso inválido o expirado.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}

@Injectable()
export class SuperAdminJwtAuthGuard implements CanActivate {
  private readonly secret: string;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    this.secret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedTenantRequest>();
    const token = extractBearerToken(req);
    try {
      const payload = jwt.verify(token, this.secret) as SuperAdminAccessJwtPayload;
      if (payload.scope !== 'SUPER_ADMIN') {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'Se requieren privilegios de SuperAdministrador de plataforma.',
          HttpStatus.FORBIDDEN,
        );
      }
      req.superAdmin = payload;
      return true;
    } catch (err) {
      if (err instanceof DomainException) throw err;
      throw new DomainException(
        ErrorCode.UNAUTHORIZED,
        'Token SuperAdmin inválido o expirado.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedTenantRequest>();
    const user = req.user;
    if (!user) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Usuario no autenticado.', HttpStatus.UNAUTHORIZED);
    }

    const userPerms = new Set(user.permissions);
    const hasAll = required.every((perm) => userPerms.has(perm));
    if (!hasAll) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `Permisos insuficientes. Se requiere: ${required.join(', ')}.`,
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}

@Injectable()
export class ModuleEnabledGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const moduleCode = this.reflector.getAllAndOverride<string>(REQUIRE_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!moduleCode) {
      return true;
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const mod = await prisma.tenantModule.findUnique({
      where: { moduleCode },
      select: { isEnabled: true },
    });

    if (!mod || !mod.isEnabled) {
      throw new DomainException(
        ErrorCode.MODULE_DISABLED,
        `El módulo "${moduleCode}" se encuentra deshabilitado para esta institución.`,
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}
