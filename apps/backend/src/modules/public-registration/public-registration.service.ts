import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma as TenantPrisma } from '@prisma/client-tenant';
import { ErrorCode, SELF_REGISTER_ALLOWED_ROLES } from '@cincod/shared-types';
import {
  evaluatePublicAdmissionsWindow,
  resolvePublicAdmissionsConfig,
  type PublicRegisterInput,
} from '@cincod/shared-validation';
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

    // Honeypot anti-bot silencioso
    if (dto.websiteHoneypot && dto.websiteHoneypot.trim().length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Solicitud rechazada por validación de seguridad.',
        HttpStatus.BAD_REQUEST,
      );
    }

    // ABAC-08 & ABAC-09: Validar módulo y política de registro público
    const [mod, admissionsMod, accessConfig] = await Promise.all([
      prisma.tenantModule.findUnique({ where: { moduleCode: 'public_registration' } }),
      prisma.tenantModule.findUnique({
        where: { moduleCode: 'admissions' },
        select: { isEnabled: true, settingsJson: true },
      }),
      prisma.accessConfig.findFirst(),
    ]);

    if (!mod?.isEnabled || !accessConfig?.allowPublicRegistration) {
      throw new DomainException(
        ErrorCode.PUBLIC_REGISTRATION_DISABLED,
        'El registro público está deshabilitado en este colegio. Comunícate con secretaría académica.',
        HttpStatus.FORBIDDEN,
      );
    }

    const admissionsEnabled = Boolean(admissionsMod?.isEnabled);
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const admissionsWindow = evaluatePublicAdmissionsWindow(admissionsConfig);

    // Si admisiones está activo, validar ventana de calendario y reglas configuradas por el colegio
    let waitlisted = false;
    let targetYearCode = new Date().getFullYear();

    if (admissionsEnabled) {
      if (!admissionsWindow.isOpen) {
        throw new DomainException(
          ErrorCode.PUBLIC_REGISTRATION_DISABLED,
          admissionsWindow.reasonMessage || 'Las inscripciones en línea se encuentran cerradas.',
          HttpStatus.FORBIDDEN,
        );
      }

      // Validar campos exigidos por la institución
      if (admissionsConfig.requirePhone && (!dto.phone || dto.phone.trim().length < 7)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El número de teléfono / celular es obligatorio para enviar la inscripción.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (admissionsConfig.requireAddress && (!dto.address || dto.address.trim().length < 5)) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La dirección de residencia es obligatoria para enviar la inscripción.',
          HttpStatus.BAD_REQUEST,
        );
      }
      const isApplicantStudent = dto.requestedRoleCode !== 'GUARDIAN';
      if (admissionsConfig.requirePrimaryGuardian && isApplicantStudent && !dto.guardianData) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Los datos del acudiente principal son obligatorios para completar la inscripción.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (
        admissionsConfig.collectPreviousSchool &&
        admissionsConfig.requirePreviousSchool &&
        (!dto.previousSchoolName || dto.previousSchoolName.trim().length < 2)
      ) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debes indicar la institución educativa de procedencia.',
          HttpStatus.BAD_REQUEST,
        );
      }

      // Validar restricciones de oferta (sede/jornada/grado habilitados en web)
      if (
        dto.desiredCampusId &&
        admissionsConfig.allowedCampusIds.length > 0 &&
        !admissionsConfig.allowedCampusIds.includes(dto.desiredCampusId)
      ) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La sede seleccionada no está abierta para inscripciones en línea.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (
        dto.desiredShiftId &&
        admissionsConfig.allowedShiftIds.length > 0 &&
        !admissionsConfig.allowedShiftIds.includes(dto.desiredShiftId)
      ) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'La jornada seleccionada no está abierta para inscripciones en línea.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (
        dto.desiredGradeLevelId &&
        admissionsConfig.allowedGradeLevelIds.length > 0 &&
        !admissionsConfig.allowedGradeLevelIds.includes(dto.desiredGradeLevelId)
      ) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'El grado seleccionado no está abierto para inscripciones en línea.',
          HttpStatus.BAD_REQUEST,
        );
      }

      if (dto.desiredAcademicYearId) {
        const yRow = await prisma.academicYear.findUnique({
          where: { id: dto.desiredAcademicYearId },
          select: { yearCode: true, status: true, isClosed: true },
        });
        if (yRow) {
          targetYearCode = yRow.yearCode;
          if (yRow.status === 'FINALIZADO' || yRow.isClosed) {
            throw new DomainException(
              ErrorCode.VALIDATION_ERROR,
              'El año lectivo seleccionado no recibe inscripciones.',
              HttpStatus.BAD_REQUEST,
            );
          }
        }
      }

      // Validar cupos en la combinación elegida (sin exponer números exactos)
      if (
        dto.desiredAcademicYearId &&
        dto.desiredCampusId &&
        dto.desiredShiftId &&
        dto.desiredGradeLevelId
      ) {
        const matchingGroups = await prisma.academicGroup.findMany({
          where: {
            academicYearId: dto.desiredAcademicYearId,
            campusId: dto.desiredCampusId,
            shiftId: dto.desiredShiftId,
            gradeLevelId: dto.desiredGradeLevelId,
            deletedAt: null,
            isActive: true,
          },
          select: { maxCapacity: true, enrolledCount: true },
        });
        if (matchingGroups.length > 0) {
          const remaining = matchingGroups.reduce(
            (sum, g) => sum + Math.max(0, g.maxCapacity - g.enrolledCount),
            0,
          );
          if (remaining <= 0) {
            if (
              admissionsConfig.quotaDisplayMode === 'WAITLIST_CAP' &&
              admissionsConfig.blockSubmitWhenFull
            ) {
              throw new DomainException(
                ErrorCode.GROUP_CAPACITY_EXCEEDED,
                'Los cupos para el grado y jornada seleccionados se encuentran agotados en este momento.',
                HttpStatus.CONFLICT,
              );
            }
            waitlisted = true;
          }
        }
      }
    }

    // Rate limit por IP cuando el colegio desactiva verificación OTP obligatoria (máx. 5 envíos/hora)
    const requireOtp = admissionsEnabled
      ? admissionsConfig.requireEmailOtp
      : accessConfig.approvalMode === 'EMAIL_OTP_AUTO';
    if (!requireOtp && meta.ipAddress) {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const recentCount = await prisma.auditLog.count({
        where: {
          action: 'PUBLIC_REGISTRATION_SUBMITTED',
          ipAddress: meta.ipAddress.slice(0, 45),
          createdAt: { gte: oneHourAgo },
        },
      });
      if (recentCount >= 5) {
        throw new DomainException(
          'RATE_LIMIT_EXCEEDED',
          'Has alcanzado el límite de solicitudes desde esta conexión. Intenta nuevamente más tarde.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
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
    const radicadoCode = `RAD-${targetYearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
    const structuredPayload: Record<string, unknown> = {
      radicadoCode,
      waitlisted,
      emailVerified: false,
      otpBypassedBySchoolConfig: !requireOtp,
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
      previousSchoolName: dto.previousSchoolName?.trim() || null,
      previousGradeLabel: dto.previousGradeLabel?.trim() || null,
      epsName: dto.epsName?.trim() || null,
      bloodType: dto.bloodType?.trim() || null,
      needsEducationalSupport:
        typeof dto.needsEducationalSupport === 'boolean' ? dto.needsEducationalSupport : null,
      educationalSupportNote: dto.educationalSupportNote?.trim() || null,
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
      after: {
        radicadoCode,
        waitlisted,
        requireOtp,
        requestedRoleCode: dto.requestedRoleCode,
        approvalMode: accessConfig.approvalMode,
      },
    });

    await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'SECRETARY'], {
      category: 'PUBLIC_REGISTRATION',
      severity: 'INFO',
      title: admissionsEnabled ? 'Nueva inscripción en línea' : 'Nueva solicitud de registro público',
      message: `${dto.firstName} ${dto.lastName} (${radicadoCode}) envió solicitud como ${dto.requestedRoleCode}${
        waitlisted ? ' [Lista de espera]' : ''
      }.`,
      targetUrl: admissionsEnabled
        ? '/admin?section=INSCRIPTIONS'
        : '/admin?section=USERS&tab=REQUESTS',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: request.id,
    });

    if (requireOtp) {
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
        radicadoCode,
        waitlisted,
        requireEmailOtp: true,
        approvalMode: accessConfig.approvalMode,
        status: 'PENDING_OTP_VERIFICATION',
        postSubmitInstructions: admissionsConfig.postSubmitInstructions,
        message:
          accessConfig.approvalMode === 'EMAIL_OTP_AUTO'
            ? 'Te enviamos un código OTP de 6 dígitos al correo para confirmar tu inscripción y activar tu cuenta.'
            : 'Te enviamos un código OTP de 6 dígitos al correo para confirmar tu solicitud antes de pasar a revisión de Secretaría.',
        ...(mailRes.devOtpPreview ? { devOtpPreview: mailRes.devOtpPreview } : {}),
      };
    }

    return {
      requestId: request.id,
      radicadoCode,
      waitlisted,
      requireEmailOtp: false,
      approvalMode: 'MANUAL_REVIEW',
      status: 'PENDING_APPROVAL',
      postSubmitInstructions: admissionsConfig.postSubmitInstructions,
      message: waitlisted
        ? `Tu solicitud (${radicadoCode}) fue registrada en Lista de Espera y quedó en revisión por Secretaría Académica.`
        : `Tu solicitud (${radicadoCode}) fue recibida correctamente y quedó en revisión por Secretaría Académica.`,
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

    const [accessConfig, admissionsMod] = await Promise.all([
      prisma.accessConfig.findFirst({ select: { approvalMode: true } }),
      prisma.tenantModule.findUnique({
        where: { moduleCode: 'admissions' },
        select: { settingsJson: true },
      }),
    ]);
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const existingPayload =
      request.payloadJson && typeof request.payloadJson === 'object' && !Array.isArray(request.payloadJson)
        ? (request.payloadJson as Record<string, unknown>)
        : {};
    const radicadoCode =
      typeof existingPayload.radicadoCode === 'string' ? existingPayload.radicadoCode : null;

    // Si el colegio usa revisión manual pero exige OTP, solo marcamos el correo verificado y dejamos PENDING
    if (accessConfig?.approvalMode !== 'EMAIL_OTP_AUTO') {
      await prisma.$transaction(async (tx) => {
        await tx.emailLoginCode.update({
          where: { id: latest.id },
          data: { consumedAt: new Date() },
        });
        await tx.user.update({
          where: { id: request.createdUserId! },
          data: { emailVerifiedAt: new Date() },
        });
        await tx.publicRegistrationRequest.update({
          where: { id: request.id },
          data: {
            payloadJson: {
              ...existingPayload,
              emailVerified: true,
            } as TenantPrisma.InputJsonValue,
          },
        });
      });

      await this.auditService.logTenant({
        actorId: request.createdUserId,
        actorEmail: email,
        action: 'PUBLIC_REGISTRATION_EMAIL_VERIFIED',
        entityType: 'PUBLIC_REGISTRATION_REQUEST',
        entityId: request.id,
        ipAddress: meta.ipAddress,
        requestId: meta.requestId,
        after: { radicadoCode, status: 'PENDING_APPROVAL' },
      });

      return {
        status: 'PENDING_APPROVAL',
        emailVerified: true,
        radicadoCode,
        postSubmitInstructions: admissionsConfig.postSubmitInstructions,
        message: radicadoCode
          ? `Correo verificado correctamente. Tu solicitud ${radicadoCode} quedó radicada en Secretaría Académica para revisión.`
          : 'Correo verificado correctamente. Tu solicitud quedó radicada en Secretaría Académica para revisión.',
      };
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
        data: {
          status: 'APPROVED',
          reviewedAt: new Date(),
          payloadJson: {
            ...existingPayload,
            emailVerified: true,
          } as TenantPrisma.InputJsonValue,
        },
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
      emailVerified: true,
      radicadoCode,
      postSubmitInstructions: admissionsConfig.postSubmitInstructions,
      reconciliation,
      message: 'Cuenta verificada y activada automáticamente. Ya puedes iniciar sesión con OTP o definir contraseña.',
    };
  }
}
