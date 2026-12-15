import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Sse,
  UseGuards,
  type MessageEvent,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import * as jwt from 'jsonwebtoken';
import type { Observable } from 'rxjs';
import { ErrorCode } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { DomainException } from '../../core/exceptions/domain.exception';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import { CurrentUser, TenantJwtAuthGuard } from '../rbac/guards';
import { NotificationsService } from './notifications.service';

@ApiTags('Alertas y Notificaciones en Vivo (SSE)')
@Controller('notifications')
@UseGuards(TenantRequiredGuard)
export class NotificationsController {
  private readonly jwtSecret: string;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly notificationsService: NotificationsService,
  ) {
    this.jwtSecret = this.configService.get('JWT_ACCESS_SECRET', { infer: true });
  }

  @Get()
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Lista las alertas del usuario autenticado y la cantidad de pendientes' })
  listMine(@CurrentUser() user: TenantAccessJwtPayload) {
    return this.notificationsService.listForUser(user.sub);
  }

  @Sse('stream')
  @ApiOperation({ summary: 'Canal SSE en vivo (sin recargar página) para alertas del usuario autenticado' })
  stream(
    @Query('token') queryToken: string | undefined,
    @Req() req: AuthenticatedTenantRequest,
  ): Observable<MessageEvent> {
    const store = this.tenantContextStorage.getStore();
    if (!store) {
      throw new DomainException(ErrorCode.TENANT_CONTEXT_REQUIRED, 'Contexto de colegio requerido.', HttpStatus.BAD_REQUEST);
    }

    const authHeader = req.headers.authorization;
    const rawToken =
      (authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
      queryToken?.trim();

    if (!rawToken) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Token requerido para suscripción en vivo.', HttpStatus.UNAUTHORIZED);
    }

    let payload: TenantAccessJwtPayload;
    try {
      payload = jwt.verify(rawToken, this.jwtSecret) as TenantAccessJwtPayload;
    } catch {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'Token inválido o expirado.', HttpStatus.UNAUTHORIZED);
    }

    if (payload.scope !== 'TENANT' || payload.tenantId !== store.tenant.id) {
      throw new DomainException(ErrorCode.UNAUTHORIZED, 'El token no corresponde a esta institución.', HttpStatus.UNAUTHORIZED);
    }

    return this.notificationsService.subscribeToUserStream(store.tenant.id, payload.sub);
  }

  @Patch(':id/read')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Marca una alerta como leída y devuelve el nuevo conteo pendiente' })
  markRead(@Param('id') id: string, @CurrentUser() user: TenantAccessJwtPayload) {
    return this.notificationsService.markAsRead(user.sub, id);
  }

  @Post('read-all')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Marca todas las alertas pendientes del usuario como leídas' })
  markAllRead(@CurrentUser() user: TenantAccessJwtPayload) {
    return this.notificationsService.markAllAsRead(user.sub);
  }

  @Post('test')
  @UseGuards(TenantJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Genera una alerta de prueba en vivo dirigida al usuario actual' })
  sendTest(@CurrentUser() user: TenantAccessJwtPayload) {
    return this.notificationsService.notifyUser(user.sub, {
      category: 'SYSTEM',
      severity: 'INFO',
      title: 'Alerta en vivo verificada',
      message: 'Haz clic en esta notificación para abrir directamente la bandeja PQRS.',
      targetUrl: '/admin?section=LANDING_CONTENT&tab=PQRS',
    });
  }
}
