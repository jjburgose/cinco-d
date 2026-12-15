import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { LoggerModule } from 'nestjs-pino';
import * as path from 'path';
import { validateEnv } from './config/env.config';
import { CoreModule } from './core/core.module';
import { TenantResolutionMiddleware } from './core/tenancy/tenant-resolution.middleware';
import { SuperAdminAuthController } from './modules/auth/superadmin-auth.controller';
import { SuperAdminAuthService } from './modules/auth/superadmin-auth.service';
import { TenantAuthController } from './modules/auth/tenant-auth.controller';
import { TenantAuthService } from './modules/auth/tenant-auth.service';
import { LandingAdminController } from './modules/landing/landing-admin.controller';
import { PublicPortalController } from './modules/landing/public-portal.controller';
import { NotificationsController } from './modules/notifications/notifications.controller';
import { NotificationsService } from './modules/notifications/notifications.service';
import { PublicRegistrationController } from './modules/public-registration/public-registration.controller';
import { PublicRegistrationService } from './modules/public-registration/public-registration.service';
import { SchoolAdminController } from './modules/school-config/school-admin.controller';
import { SuperAdminController } from './modules/superadmin/superadmin.controller';
import { SuperAdminService } from './modules/superadmin/superadmin.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(process.cwd(), '.env'),
        path.resolve(process.cwd(), '../../.env'),
      ],
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      forRoutes: ['{*path}'],
      pinoHttp: {
        genReqId: (req) =>
          (req.headers['x-request-id'] as string) || `req_${randomUUID()}`,
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.body.password',
            'req.body.newPassword',
            'req.body.code',
            'req.body.token',
            'res.headers["set-cookie"]',
          ],
          censor: '[REDACTED]',
        },
        transport:
          process.env.NODE_ENV === 'development'
            ? {
                target: 'pino-pretty',
                options: {
                  singleLine: true,
                  colorize: true,
                  translateTime: 'SYS:standard',
                },
              }
            : undefined,
      },
    }),
    CoreModule,
  ],
  controllers: [
    TenantAuthController,
    SuperAdminAuthController,
    PublicRegistrationController,
    SuperAdminController,
    SchoolAdminController,
    LandingAdminController,
    PublicPortalController,
    NotificationsController,
  ],
  providers: [
    TenantAuthService,
    SuperAdminAuthService,
    PublicRegistrationService,
    SuperAdminService,
    NotificationsService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantResolutionMiddleware).forRoutes('{*path}');
  }
}
