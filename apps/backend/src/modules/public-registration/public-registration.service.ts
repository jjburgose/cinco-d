import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'crypto';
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
import {
  escapeHtml,
  PdfRendererService,
  sanitizeHexColor,
} from '../documents-pdf/pdf-renderer.service';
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
    private readonly pdfRenderer: PdfRendererService,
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
    const receiptToken = randomBytes(24).toString('hex');
    const receiptTokenHash = this.passwordService.sha256Hex(receiptToken);
    const structuredPayload: Record<string, unknown> = {
      radicadoCode,
      receiptTokenHash,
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
        receiptToken,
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
      receiptToken,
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

  /**
   * Genera el comprobante oficial descargable en PDF de una inscripción/registro público,
   * protegido mediante token criptográfico (receiptToken) validado contra su SHA-256 almacenado.
   */
  async generatePublicReceiptPdf(
    requestId: string,
    rawToken: string | undefined,
  ): Promise<{ buffer: Buffer; filename: string; radicadoCode: string }> {
    const token = (rawToken ?? '').trim();
    if (token.length < 16) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Token de descarga de comprobante inválido o ausente.',
        HttpStatus.FORBIDDEN,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const request = await prisma.publicRegistrationRequest.findUnique({
      where: { id: requestId },
    });
    if (!request) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'Solicitud de inscripción no encontrada.',
        HttpStatus.NOT_FOUND,
      );
    }

    const payload =
      request.payloadJson && typeof request.payloadJson === 'object' && !Array.isArray(request.payloadJson)
        ? (request.payloadJson as Record<string, unknown>)
        : {};
    const expectedHash = typeof payload.receiptTokenHash === 'string' ? payload.receiptTokenHash : '';
    const candidateHash = this.passwordService.sha256Hex(token);

    if (
      !expectedHash ||
      expectedHash.length !== candidateHash.length ||
      !timingSafeEqual(Buffer.from(expectedHash, 'utf8'), Buffer.from(candidateHash, 'utf8'))
    ) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'No tienes autorización para descargar este comprobante.',
        HttpStatus.FORBIDDEN,
      );
    }

    const radicadoCode =
      typeof payload.radicadoCode === 'string' && payload.radicadoCode
        ? payload.radicadoCode
        : `RAD-${request.id.slice(0, 8).toUpperCase()}`;

    const desiredYearId =
      typeof payload.desiredAcademicYearId === 'string' ? payload.desiredAcademicYearId : null;
    const desiredCampusId =
      typeof payload.desiredCampusId === 'string' ? payload.desiredCampusId : null;
    const desiredShiftId =
      typeof payload.desiredShiftId === 'string' ? payload.desiredShiftId : null;
    const desiredGradeId =
      typeof payload.desiredGradeLevelId === 'string' ? payload.desiredGradeLevelId : null;

    const [schoolCfg, mainCampus, admissionsMod, yearRow, campusRow, shiftRow, gradeRow] =
      await Promise.all([
        prisma.schoolConfig.findFirst({
          include: {
            logoFile: { select: { storageKey: true, detectedMime: true } },
          },
        }),
        prisma.campus.findFirst({
          where: { deletedAt: null, isActive: true },
          orderBy: [{ isMain: 'desc' }, { name: 'asc' }],
          select: { address: true, cityName: true, phone: true, email: true },
        }),
        prisma.tenantModule.findUnique({
          where: { moduleCode: 'admissions' },
          select: { settingsJson: true },
        }),
        desiredYearId
          ? prisma.academicYear.findUnique({
              where: { id: desiredYearId },
              select: { name: true, yearCode: true },
            })
          : Promise.resolve(null),
        desiredCampusId
          ? prisma.campus.findUnique({ where: { id: desiredCampusId }, select: { name: true } })
          : Promise.resolve(null),
        desiredShiftId
          ? prisma.shift.findUnique({ where: { id: desiredShiftId }, select: { name: true } })
          : Promise.resolve(null),
        desiredGradeId
          ? prisma.gradeLevel.findUnique({
              where: { id: desiredGradeId },
              select: { name: true, educationLevel: true },
            })
          : Promise.resolve(null),
      ]);

    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const reqLevels = gradeRow?.educationLevel
      ? [gradeRow.educationLevel, 'GENERAL']
      : ['GENERAL'];
    const requirements = await prisma.enrollmentRequirement.findMany({
      where: {
        isActive: true,
        showOnPublicPortal: true,
        deletedAt: null,
        educationLevel: { in: reqLevels },
      },
      orderBy: [{ sortOrder: 'asc' }, { description: 'asc' }],
      select: { description: true, educationLevel: true },
    });

    const primaryHex = sanitizeHexColor(schoolCfg?.brandPrimaryHex, '#1E3A8A');
    const accentHex = sanitizeHexColor(schoolCfg?.brandAccentHex, '#D97706');
    const logoDataUri = await this.pdfRenderer.loadStoredFileAsDataUri(schoolCfg?.logoFile);
    const qrSvg = await this.pdfRenderer.generateQrSvg(
      `CINCOD-INSCRIPCION|${radicadoCode}|${request.documentNumber ?? request.email}`,
    );

    const guardianData =
      payload.guardianData && typeof payload.guardianData === 'object'
        ? (payload.guardianData as Record<string, unknown>)
        : null;
    const studentData =
      payload.studentData && typeof payload.studentData === 'object'
        ? (payload.studentData as Record<string, unknown>)
        : null;

    const fullName = [
      request.firstName,
      typeof payload.middleName === 'string' ? payload.middleName : null,
      request.lastName,
      typeof payload.secondLastName === 'string' ? payload.secondLastName : null,
    ]
      .filter(Boolean)
      .join(' ');

    const issuedDate = request.createdAt.toLocaleString('es-CO', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const waitlisted = Boolean(payload.waitlisted);
    const emailVerified = Boolean(payload.emailVerified);
    const statusLabel =
      request.status === 'APPROVED'
        ? 'APROBADA'
        : waitlisted
          ? 'RADICADA EN LISTA DE ESPERA'
          : 'RADICADA — EN REVISIÓN DE SECRETARÍA';

    const schoolName = schoolCfg?.officialName || 'Institución Educativa';
    const metaLine = [
      schoolCfg?.daneCode ? `DANE: ${schoolCfg.daneCode}` : null,
      schoolCfg?.nit ? `NIT: ${schoolCfg.nit}` : null,
      schoolCfg?.approvalResolution ? schoolCfg.approvalResolution : null,
    ]
      .filter(Boolean)
      .join(' · ');
    const contactLine = [
      mainCampus?.address || schoolCfg?.address,
      mainCampus?.cityName || schoolCfg?.cityName,
      mainCampus?.phone || schoolCfg?.phone,
      mainCampus?.email || schoolCfg?.publicEmail,
    ]
      .filter(Boolean)
      .join(' · ');

    const roleLabel =
      request.requestedRoleCode === 'GUARDIAN'
        ? 'Acudiente / Padre de Familia'
        : request.requestedRoleCode === 'STUDENT'
          ? 'Estudiante'
          : 'Aspirante / Inscripción en Línea';

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0F172A; margin: 0; padding: 0; font-size: 11px; line-height: 1.45; }
  .header { display: flex; align-items: center; gap: 14px; border-bottom: 3px solid ${primaryHex}; padding-bottom: 12px; margin-bottom: 14px; }
  .logo { width: 64px; height: 64px; object-fit: contain; border: 1px solid #E2E8F0; border-radius: 8px; padding: 4px; background: #FFF; }
  .school-info { flex: 1; }
  .school-name { font-size: 16px; font-weight: 800; color: ${primaryHex}; margin: 0; text-transform: uppercase; }
  .school-meta { font-size: 9.5px; color: #475569; margin-top: 2px; }
  .radicado-box { text-align: right; border: 1.5px solid ${primaryHex}; border-radius: 8px; padding: 6px 10px; background: #F8FAFC; }
  .radicado-label { font-size: 8.5px; font-weight: 700; text-transform: uppercase; color: #64748B; letter-spacing: 0.06em; }
  .radicado-code { font-family: Consolas, monospace; font-size: 13px; font-weight: 800; color: ${primaryHex}; margin-top: 2px; }
  .banner { background: ${primaryHex}; color: #FFF; border-radius: 8px; padding: 9px 14px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .banner-title { font-size: 13px; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase; }
  .status-pill { background: ${waitlisted ? accentHex : 'rgba(255,255,255,0.2)'}; color: #FFF; border-radius: 999px; padding: 3px 10px; font-size: 9.5px; font-weight: 700; }
  .section { margin-bottom: 12px; border: 1px solid #CBD5E1; border-radius: 8px; overflow: hidden; }
  .section-head { background: #F1F5F9; padding: 6px 12px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: ${primaryHex}; border-bottom: 1px solid #CBD5E1; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 10px 12px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; padding: 10px 12px; }
  .cell-label { display: block; font-size: 8.5px; font-weight: 700; text-transform: uppercase; color: #64748B; }
  .cell-val { display: block; font-size: 10.5px; font-weight: 600; color: #0F172A; margin-top: 1px; }
  .req-list { margin: 0; padding: 10px 14px 10px 26px; columns: 2; column-gap: 20px; }
  .req-list li { margin-bottom: 4px; font-size: 10px; break-inside: avoid; }
  .notes-box { padding: 10px 12px; font-size: 10.5px; color: #1E293B; white-space: pre-line; background: #FFFBEB; }
  .footer { margin-top: 14px; border-top: 1.5px solid #CBD5E1; padding-top: 10px; display: flex; align-items: center; justify-content: space-between; gap: 14px; }
  .footer-text { font-size: 9px; color: #475569; flex: 1; }
  .qr-wrap { width: 72px; height: 72px; border: 1px solid #E2E8F0; border-radius: 6px; padding: 3px; background: #FFF; }
  .qr-wrap svg { width: 100%; height: 100%; display: block; }
</style>
</head>
<body>
  <header class="header">
    ${logoDataUri ? `<img class="logo" src="${logoDataUri}" alt="Escudo" />` : ''}
    <div class="school-info">
      <h1 class="school-name">${escapeHtml(schoolName)}</h1>
      ${schoolCfg?.slogan ? `<div class="school-meta"><em>${escapeHtml(schoolCfg.slogan)}</em></div>` : ''}
      ${metaLine ? `<div class="school-meta">${escapeHtml(metaLine)}</div>` : ''}
      ${contactLine ? `<div class="school-meta">${escapeHtml(contactLine)}</div>` : ''}
    </div>
    <div class="radicado-box">
      <div class="radicado-label">Radicado Oficial</div>
      <div class="radicado-code">${escapeHtml(radicadoCode)}</div>
      <div class="school-meta">${escapeHtml(issuedDate)}</div>
    </div>
  </header>

  <div class="banner">
    <div class="banner-title">Comprobante de Inscripción / Registro en Línea</div>
    <span class="status-pill">${escapeHtml(statusLabel)}</span>
  </div>

  <section class="section">
    <div class="section-head">1. Datos del Solicitante (${escapeHtml(roleLabel)})</div>
    <div class="grid">
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml(fullName)}</span></div>
      <div><span class="cell-label">Documento de Identidad</span><span class="cell-val">${escapeHtml(`${request.documentType ?? ''} ${request.documentNumber ?? '—'}`.trim())}</span></div>
      <div><span class="cell-label">Correo Electrónico</span><span class="cell-val">${escapeHtml(request.email)}${emailVerified ? ' (Verificado)' : ''}</span></div>
      <div><span class="cell-label">Teléfono / Celular</span><span class="cell-val">${escapeHtml(request.phone || '—')}</span></div>
      <div><span class="cell-label">Fecha de Nacimiento</span><span class="cell-val">${escapeHtml(typeof payload.birthDate === 'string' && payload.birthDate ? payload.birthDate : '—')}</span></div>
      <div><span class="cell-label">Dirección / Zona</span><span class="cell-val">${escapeHtml([typeof payload.address === 'string' ? payload.address : null, typeof payload.residenceZone === 'string' ? payload.residenceZone : null].filter(Boolean).join(' · ') || '—')}</span></div>
    </div>
  </section>

  ${
    yearRow || campusRow || shiftRow || gradeRow
      ? `<section class="section">
    <div class="section-head">2. Oferta Académica Solicitada</div>
    <div class="grid-2">
      <div><span class="cell-label">Año Lectivo</span><span class="cell-val">${escapeHtml(yearRow ? `${yearRow.yearCode} — ${yearRow.name}` : 'Por asignar')}</span></div>
      <div><span class="cell-label">Sede Educativa</span><span class="cell-val">${escapeHtml(campusRow?.name || 'Por asignar')}</span></div>
      <div><span class="cell-label">Jornada</span><span class="cell-val">${escapeHtml(shiftRow?.name || 'Por asignar')}</span></div>
      <div><span class="cell-label">Grado / CLEI</span><span class="cell-val">${escapeHtml(gradeRow?.name || 'Por asignar')}</span></div>
    </div>
  </section>`
      : ''
  }

  ${
    guardianData
      ? `<section class="section">
    <div class="section-head">3. Acudiente Principal Reportado</div>
    <div class="grid">
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml(`${guardianData.firstName ?? ''} ${guardianData.lastName ?? ''}`.trim())}</span></div>
      <div><span class="cell-label">Documento / Parentesco</span><span class="cell-val">${escapeHtml(`${guardianData.documentType ?? 'CC'} ${guardianData.documentNumber ?? ''} · ${guardianData.relationship ?? ''}`.trim())}</span></div>
      <div><span class="cell-label">Teléfono / Correo</span><span class="cell-val">${escapeHtml([guardianData.phone, guardianData.email].filter(Boolean).join(' · ') || '—')}</span></div>
    </div>
  </section>`
      : studentData
        ? `<section class="section">
    <div class="section-head">3. Estudiante a Cargo Reportado</div>
    <div class="grid">
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml([studentData.firstName, studentData.middleName, studentData.lastName, studentData.secondLastName].filter(Boolean).join(' '))}</span></div>
      <div><span class="cell-label">Documento</span><span class="cell-val">${escapeHtml(`${studentData.documentType ?? 'TI'} ${studentData.documentNumber ?? ''}`.trim())}</span></div>
      <div><span class="cell-label">Parentesco / Nacimiento</span><span class="cell-val">${escapeHtml(`${studentData.relationship ?? ''} · ${studentData.birthDate ?? ''}`.trim())}</span></div>
    </div>
  </section>`
        : ''
  }

  ${
    typeof payload.previousSchoolName === 'string' && payload.previousSchoolName
      ? `<section class="section">
    <div class="section-head">Procedencia Académica</div>
    <div class="grid-2">
      <div><span class="cell-label">Institución de Procedencia</span><span class="cell-val">${escapeHtml(payload.previousSchoolName)}</span></div>
      <div><span class="cell-label">Último Grado Cursado</span><span class="cell-val">${escapeHtml(typeof payload.previousGradeLabel === 'string' && payload.previousGradeLabel ? payload.previousGradeLabel : '—')}</span></div>
    </div>
  </section>`
      : ''
  }

  ${
    requirements.length > 0
      ? `<section class="section">
    <div class="section-head">Requisitos para Formalizar Matrícula (${escapeHtml(gradeRow?.name || 'Generales')})</div>
    <ul class="req-list">
      ${requirements.map((r) => `<li>${escapeHtml(r.description)}</li>`).join('')}
    </ul>
  </section>`
      : ''
  }

  ${
    admissionsConfig.postSubmitInstructions
      ? `<section class="section">
    <div class="section-head">Instrucciones de la Institución</div>
    <div class="notes-box">${escapeHtml(admissionsConfig.postSubmitInstructions)}</div>
  </section>`
      : ''
  }

  <footer class="footer">
    <div class="footer-text">
      <strong>Nota importante:</strong> Este documento certifica únicamente la radicación en línea de tu solicitud y no constituye matrícula definitiva hasta la verificación documental en Secretaría Académica. Tratamiento de datos personales autorizado conforme a la Ley 1581 de 2012 (Habeas Data).<br />
      <strong>${escapeHtml(schoolName)}</strong> · Generado por CINCO D (5D) el ${escapeHtml(issuedDate)}.
    </div>
    <div class="qr-wrap">${qrSvg}</div>
  </footer>
</body>
</html>`;

    const buffer = await this.pdfRenderer.renderHtmlToPdf(html, {
      format: 'LETTER',
      landscape: false,
      showPageNumbers: true,
    });

    const safeRad = radicadoCode.replace(/[^A-Za-z0-9_-]/g, '');
    return {
      buffer,
      filename: `Comprobante_Inscripcion_${safeRad}.pdf`,
      radicadoCode,
    };
  }
}
