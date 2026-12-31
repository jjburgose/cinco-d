import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { LoggerModule } from 'nestjs-pino';
import * as path from 'path';
import { validateEnv } from './config/env.config';
import { CoreModule } from './core/core.module';
import { TenantResolutionMiddleware } from './core/tenancy/tenant-resolution.middleware';
import { AcademicController } from './modules/academic/academic.controller';
import { AcademicService } from './modules/academic/academic.service';
import { AttendanceController } from './modules/attendance/attendance.controller';
import { AttendanceService } from './modules/attendance/attendance.service';
import { CertificateTemplatesService } from './modules/documents-pdf/certificate-templates.service';
import { DocumentsPdfController } from './modules/documents-pdf/documents-pdf.controller';
import { DocumentsPdfService } from './modules/documents-pdf/documents-pdf.service';
import { PdfRendererService } from './modules/documents-pdf/pdf-renderer.service';
import { TemplateStudioService } from './modules/documents-pdf/template-studio.service';
import { TemplatesController } from './modules/documents-pdf/templates.controller';
import { GoogleSmtpOAuthController } from './modules/auth/google-smtp-oauth.controller';
import { SuperAdminAuthController } from './modules/auth/superadmin-auth.controller';
import { SuperAdminAuthService } from './modules/auth/superadmin-auth.service';
import { TenantAuthController } from './modules/auth/tenant-auth.controller';
import { TenantAuthService } from './modules/auth/tenant-auth.service';
import { AdmissionsController } from './modules/enrollments/admissions.controller';
import { EnrollmentsController } from './modules/enrollments/enrollments.controller';
import { EnrollmentsService } from './modules/enrollments/enrollments.service';
import { GuardiansController } from './modules/enrollments/guardians.controller';
import { StudentsController } from './modules/enrollments/students.controller';
import { TransferGradesController } from './modules/enrollments/transfer-grades.controller';
import { TransferGradesService } from './modules/enrollments/transfer-grades.service';
import { AdminSieeController } from './modules/grading-5d/admin-siee.controller';
import { ComponentCascadeService } from './modules/grading-5d/component-cascade.service';
import { Grading5dController } from './modules/grading-5d/grading-5d.controller';
import { Grading5dService } from './modules/grading-5d/grading-5d.service';
import { Integral5dService } from './modules/grading-5d/integral-5d.service';
import { LessonPlansController } from './modules/grading-5d/lesson-plans.controller';
import { LessonPlansService } from './modules/grading-5d/lesson-plans.service';
import { PerformanceOnlyService } from './modules/grading-5d/performance-only.service';
import { PeriodRecoveryService } from './modules/grading-5d/period-recovery.service';
import { SieePresetService } from './modules/grading-5d/siee-preset.service';
import { GradingStrategyFactory } from './modules/grading-5d/strategies/grading-strategy.factory';
import { Integral5dStrategy } from './modules/grading-5d/strategies/integral-5d.strategy';
import { PartialSimpleStrategy } from './modules/grading-5d/strategies/partial-simple.strategy';
import { PerformanceOnlyStrategy } from './modules/grading-5d/strategies/performance-only.strategy';
import { OnlineAssessmentsController } from './modules/online-assessments/online-assessments.controller';
import { OnlineAssessmentsService } from './modules/online-assessments/online-assessments.service';
import { QuestionBankController } from './modules/online-assessments/question-bank.controller';
import { QuestionBankService } from './modules/online-assessments/question-bank.service';
import { StudentPortalController } from './modules/online-assessments/student-portal.controller';
import { StudentPortalService } from './modules/online-assessments/student-portal.service';
import { LandingAdminController } from './modules/landing/landing-admin.controller';
import { PublicPortalController } from './modules/landing/public-portal.controller';
import { NotificationsController } from './modules/notifications/notifications.controller';
import { NotificationsService } from './modules/notifications/notifications.service';
import { PublicRegistrationController } from './modules/public-registration/public-registration.controller';
import { PublicRegistrationService } from './modules/public-registration/public-registration.service';
import { AbacService } from './modules/rbac/abac.service';
import { SchoolAdminController } from './modules/school-config/school-admin.controller';
import { SchoolConfigSummaryService } from './modules/school-config/school-config-summary.service';
import { SchoolDashboardService } from './modules/school-config/school-dashboard.service';
import { SignaturesController } from './modules/signatures/signatures.controller';
import { SignaturesService } from './modules/signatures/signatures.service';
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
            'req.body.smtpPassword',
            'req.body.oauthClientSecret',
            'req.body.currentPassword',
            'req.body.newPassword',
            'req.body.confirmPassword',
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
    GoogleSmtpOAuthController,
    PublicRegistrationController,
    SuperAdminController,
    SchoolAdminController,
    LandingAdminController,
    PublicPortalController,
    NotificationsController,
    AcademicController,
    StudentsController,
    GuardiansController,
    TransferGradesController,
    EnrollmentsController,
    AdmissionsController,
    Grading5dController,
    AdminSieeController,
    LessonPlansController,
    QuestionBankController,
    OnlineAssessmentsController,
    StudentPortalController,
    AttendanceController,
    TemplatesController,
    DocumentsPdfController,
    SignaturesController,
  ],
  providers: [
    AbacService,
    TenantAuthService,
    SuperAdminAuthService,
    PublicRegistrationService,
    SuperAdminService,
    NotificationsService,
    SchoolDashboardService,
    SchoolConfigSummaryService,
    AcademicService,
    EnrollmentsService,
    TransferGradesService,
    PeriodRecoveryService,
    PartialSimpleStrategy,
    PerformanceOnlyStrategy,
    Integral5dStrategy,
    GradingStrategyFactory,
    SieePresetService,
    ComponentCascadeService,
    PerformanceOnlyService,
    Integral5dService,
    LessonPlansService,
    QuestionBankService,
    OnlineAssessmentsService,
    StudentPortalService,
    Grading5dService,
    AttendanceService,
    PdfRendererService,
    TemplateStudioService,
    CertificateTemplatesService,
    DocumentsPdfService,
    SignaturesService,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TenantResolutionMiddleware).forRoutes('{*path}');
  }
}
