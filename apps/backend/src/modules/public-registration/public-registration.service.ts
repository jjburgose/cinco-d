import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { ErrorCode, SELF_REGISTER_ALLOWED_ROLES } from '@cincod/shared-types';
import type { PublicRegisterInput } from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MailService } from '../../core/mail/mail.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { NotificationsService } from '../notifications/notifications.service';

const HARD_ALLOWED_SET = new Set<string>(SELF_REGISTER_ALLOWED_ROLES);

@Injectable()
export class PublicRegistrationService {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly passwordService: PasswordService,
    private readonly mailService: MailService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly enrollmentsService: EnrollmentsService,
  ) {}

  async register(
    dto: PublicRegisterInput,
    meta: { ipAddress?: string; requestId?: string },
  ) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    // ABAC-08 & ABAC-09: Validar módulo y política de registro público
    const mod = await prisma.tenantModule.findUnique({ where: { moduleCode: 'public_registration' } });
    const accessConfig = await prisma.accessConfig.findFirst();

    if (!mod?.isEnabled || !accessConfig?.allowPublicRegistration) {
      throw new DomainException(
        ErrorCode.PUBLIC_REGISTRATION_DISABLED,
        'El registro público está deshabilitado en este colegio. Comunícate con secretaría académica.',
        HttpStatus.FORBIDDEN,
      );
    }

    const configuredRoles = Array.isArray(accessConfig.allowedSelfRegisterRoles)
      ? (accessConfig.allowedSelfRegisterRoles as string[])
      : [];

    if (!HARD_ALLOWED_SET.has(dto.requestedRoleCode) || !configuredRoles.includes(dto.requestedRoleCode)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        `El rol "${dto.requestedRoleCode}" no está permitido para auto-registro en este colegio.`,
        HttpStatus.FORBIDDEN,
      );
    }

    if (accessConfig.requireHabeasDataConsent && !dto.habeasDataAccepted) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debes aceptar la política de tratamiento de datos personales (Ley 1581).',
        HttpStatus.BAD_REQUEST,
      );
    }

    const email = dto.email.trim().toLowerCase();
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Ya existe una cuenta registrada con este correo electrónico.',
        HttpStatus.CONFLICT,
      );
    }

    const user = await prisma.user.create({
      data: {
        email,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone ?? null,
        status: 'PENDING_APPROVAL',
        habeasDataAcceptedAt: dto.habeasDataAccepted ? new Date() : null,
      },
    });

    // Construir payload estructurado sin revelar si el documento existe en el colegio (Ley 1581)
    const structuredPayload: Record<string, unknown> = {
      middleName: dto.middleName || null,
      secondLastName: dto.secondLastName || null,
      birthDate: dto.birthDate || null,
      biologicalSex: dto.biologicalSex ?? 'UNSPECIFIED',
      address: dto.address || null,
      residenceZone: dto.residenceZone || null,
      desiredAcademicYearId: dto.desiredAcademicYearId || null,
      desiredCampusId: dto.desiredCampusId || null,
      desiredShiftId: dto.desiredShiftId || null,
      desiredGradeLevelId: dto.desiredGradeLevelId || null,
      guardianData: dto.guardianData ?? null,
      studentData: dto.studentData ?? null,
    };

    const request = await prisma.publicRegistrationRequest.create({
      data: {
        email,
        requestedRoleCode: dto.requestedRoleCode,
        firstName: dto.firstName,
        lastName: dto.lastName,
        phone: dto.phone ?? null,
        documentType: dto.documentType ?? null,
        documentNumber: dto.documentNumber?.trim() || null,
        payloadJson: structuredPayload as TenantPrisma.InputJsonValue,
        habeasDataAccepted: dto.habeasDataAccepted,
        status: 'PENDING',
        createdUserId: user.id,
      },
    });

    await this.auditService.logTenant({
      actorId: user.id,
      actorEmail: email,
      action: 'PUBLIC_REGISTRATION_SUBMITTED',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: request.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { requestedRoleCode: dto.requestedRoleCode, approvalMode: accessConfig.approvalMode },
    });

    await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'SECRETARY'], {
      category: 'PUBLIC_REGISTRATION',
      severity: 'INFO',
      title: 'Nueva solicitud de registro público',
      message: `${dto.firstName} ${dto.lastName} (${email}) solicitó acceso como ${dto.requestedRoleCode}.`,
      targetUrl: '/admin?section=USERS&tab=REQUESTS',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: request.id,
    });

    if (accessConfig.approvalMode === 'EMAIL_OTP_AUTO') {
      const otp = this.passwordService.generateSixDigitOtp();
      await prisma.emailLoginCode.create({
        data: {
          userId: user.id,
          email,
          purpose: 'PUBLIC_REGISTER',
          codeHash: this.passwordService.sha256Hex(otp),
          maxAttempts: accessConfig.otpMaxAttempts,
          expiresAt: new Date(Date.now() + accessConfig.otpExpiryMinutes * 60 * 1000),
          requestedIp: meta.ipAddress?.slice(0, 45) ?? null,
        },
      });

      const school = await prisma.schoolConfig.findFirst({ select: { officialName: true } });
      const mailRes = await this.mailService.sendOtpEmail({
        to: email,
        code: otp,
        purpose: 'PUBLIC_REGISTER',
        schoolName: school?.officialName,
        expiryMinutes: accessConfig.otpExpiryMinutes,
      });

      return {
        requestId: request.id,
        approvalMode: 'EMAIL_OTP_AUTO',
        status: 'PENDING_OTP_VERIFICATION',
        message: 'Te enviamos un código OTP de 6 dígitos al correo para activar tu cuenta automáticamente.',
        ...(mailRes.devOtpPreview ? { devOtpPreview: mailRes.devOtpPreview } : {}),
      };
    }

    return {
      requestId: request.id,
      approvalMode: 'MANUAL_REVIEW',
      status: 'PENDING_APPROVAL',
      message: 'Tu solicitud fue recibida y quedó pendiente de aprobación por el administrador del colegio.',
    };
  }

  async verifyRegistrationOtp(
    emailInput: string,
    code: string,
    meta: { ipAddress?: string; requestId?: string },
  ) {
    const email = emailInput.trim().toLowerCase();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const latest = await prisma.emailLoginCode.findFirst({
      where: {
        email,
        purpose: 'PUBLIC_REGISTER',
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latest) {
      throw new DomainException('OTP_INVALID_OR_EXPIRED', 'Código OTP expirado o no encontrado.', HttpStatus.UNAUTHORIZED);
    }
    if (latest.attempts >= latest.maxAttempts) {
      throw new DomainException('OTP_MAX_ATTEMPTS', 'Máximo de intentos OTP excedido.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.passwordService.sha256Hex(code) !== latest.codeHash) {
      await prisma.emailLoginCode.update({
        where: { id: latest.id },
        data: { attempts: { increment: 1 } },
      });
      throw new DomainException('OTP_INVALID', 'Código OTP incorrecto.', HttpStatus.UNAUTHORIZED);
    }

    const request = await prisma.publicRegistrationRequest.findFirst({
      where: { email, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });

    if (!request || !request.createdUserId) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'No existe una solicitud pendiente para este correo.', HttpStatus.NOT_FOUND);
    }

    const role = await prisma.role.findUnique({ where: { code: request.requestedRoleCode } });
    if (!role) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Rol solicitado no existe.', HttpStatus.NOT_FOUND);
    }

    const reconciliation = await prisma.$transaction(async (tx) => {
      await tx.emailLoginCode.update({
        where: { id: latest.id },
        data: { consumedAt: new Date() },
      });
      await tx.user.update({
        where: { id: request.createdUserId! },
        data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
      });
      await tx.userRole.create({
        data: { userId: request.createdUserId!, roleId: role.id, campusId: null },
      });
      const rec = await this.enrollmentsService.reconcileRegistrationInTx(tx, request, {
        updateExistingGuardianContact: true,
        createInscription: true,
      });
      await tx.publicRegistrationRequest.update({
        where: { id: request.id },
        data: { status: 'APPROVED', reviewedAt: new Date() },
      });
      return rec;
    });

    await this.auditService.logTenant({
      actorId: request.createdUserId,
      actorEmail: email,
      action: 'PUBLIC_REGISTRATION_AUTO_APPROVED',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: request.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: reconciliation,
    });

    return {
      status: 'ACTIVE',
      reconciliation,
      message: 'Cuenta verificada y activada automáticamente. Ya puedes iniciar sesión con OTP o definir contraseña.',
    };
  }
}
