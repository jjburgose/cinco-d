import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import type { EnvConfig } from './config/env.config';
import { GlobalExceptionFilter } from './core/filters/global-exception.filter';
import { ResponseEnvelopeInterceptor } from './core/interceptors/response.interceptor';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  const logger = app.get(Logger);
  app.useLogger(logger);

  // Confiar en cabeceras X-Forwarded-* enviadas por Apache 2.4 Reverse Proxy
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cookieParser());

  app.setGlobalPrefix('api');
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());

  const configService = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  const baseDomain = configService.get('PLATFORM_BASE_DOMAIN', { infer: true });
  const port = configService.get('BACKEND_PORT', { infer: true });

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      const allowedPattern = new RegExp(
        `^https?://([a-z0-9-]+\\.)?(${baseDomain.replace(/\./g, '\\.')}|localhost)(:\\d+)?$`,
        'i',
      );
      if (allowedPattern.test(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origen CORS no permitido: ${origin}`));
    },
    credentials: true,
  });

  const swaggerConfig = new DocumentBuilder()
    .setTitle('CINCO D (5D) — API Multi-Tenant Escolar')
    .setDescription(
      'API REST del ecosistema SaaS CINCO D (5D). Enrutamiento por subdominio preservado por Apache 2.4 con BDs aisladas db_cincod_{slug}.',
    )
    .setVersion('0.2.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(port);
  logger.log(`CINCO D Backend escuchando en http://127.0.0.1:${port}/api (Swagger: /api/docs)`);
}

void bootstrap();
