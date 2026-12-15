import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable, map } from 'rxjs';
import type { ApiSuccessResponse } from '@cincod/shared-types';

@Injectable()
export class ResponseEnvelopeInterceptor<T>
  implements NestInterceptor<T, ApiSuccessResponse<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiSuccessResponse<T>> {
    const request = context.switchToHttp().getRequest<Request & { id?: string }>();
    // No envolver flujos Server-Sent Events (SSE) para preservar { type, data } nativos
    const acceptHeader = String(request.headers.accept ?? '');
    if (
      acceptHeader.includes('text/event-stream') ||
      request.originalUrl.includes('/notifications/stream')
    ) {
      return next.handle() as unknown as Observable<ApiSuccessResponse<T>>;
    }

    const requestId =
      (typeof request.id === 'string' && request.id) ||
      (request.headers['x-request-id'] as string) ||
      'unknown';

    return next.handle().pipe(
      map((data) => ({
        success: true,
        data,
        meta: {
          requestId,
          timestamp: new Date().toISOString(),
        },
      })),
    );
  }
}
