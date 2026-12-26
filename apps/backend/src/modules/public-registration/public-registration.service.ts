import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'crypto';
import type { Prisma as TenantPrisma, PublicRegistrationRequest } from '@prisma/client-tenant';
import { ErrorCode, SELF_REGISTER_ALLOWED_ROLES } from '@cincod/shared-types';
import {
  evaluatePublicAdmissionsWindow,
  resolvePublicAdmissionsConfig,
  type PublicAccountRequestOtpInput,
  type PublicAccountVerifyOtpInput,
  type PublicRadicadoLookupInput,
  type PublicRegisterInput,
} from '@cincod/shared-validation';
import { AuditService } from '../../core/audit/audit.service';
import { PasswordService } from '../../core/crypto/password.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { MailService } from '../../core/mail/mail.service';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantAuthService } from '../auth/tenant-auth.service';
import {
  escapeHtml,
  PdfRendererService,
  sanitizeHexColor,
} from '../documents-pdf/pdf-renderer.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { TenantAccessJwtPayload } from '../rbac/auth.types';

const HARD_ALLOWED_SET = new Set<string>(SELF_REGISTER_ALLOWED_ROLES);

interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

function asPayloadObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function normalizeDoc(val: string | null | undefined): string {
  return (val ?? '').trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const [local, domain] = parts;
  const maskedLocal =
    local.length <= 2
      ? `${local[0] ?? '*'}***`
      : `${local.slice(0, 2)}***${local.slice(-1)}`;
  const domParts = domain.split('.');
  const mainDom = domParts[0] ?? '';
  const restDom = domParts.slice(1).join('.');
  const maskedDom =
    mainDom.length <= 2
      ? `${mainDom[0] ?? '*'}***`
      : `${mainDom.slice(0, 2)}***`;
  return restDom ? `${maskedLocal}@${maskedDom}.${restDom}` : `${maskedLocal}@${maskedDom}`;
}

function formatStatusLabel(status: string, waitlisted: boolean): string {
  if (status === 'APPROVED') return 'Aprobada / Inscrito';
  if (status === 'REJECTED') return 'Rechazada';
  if (status === 'CANCELLED') return 'Retirada por el acudiente';
  return waitlisted ? 'Radicada en Lista de Espera' : 'Radicada — En revisión de Secretaría';
}

@Injectable()
export class PublicRegistrationService {
  private readonly lookupRateByIp = new Map<string, number[]>();

  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly passwordService: PasswordService,
    private readonly mailService: MailService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly enrollmentsService: EnrollmentsService,
    private readonly pdfRenderer: PdfRendererService,
    private readonly tenantAuthService: TenantAuthService,
  ) {}

  private extractStudentDocFromRequest(req: PublicRegistrationRequest): {
    documentType: string | null;
    documentNumber: string | null;
    fullName: string;
    birthDate: string | null;
    relationship: string | null;
  } {
    const payload = asPayloadObject(req.payloadJson);
    const studentData =
      payload.studentData && typeof payload.studentData === 'object'
        ? (payload.studentData as Record<string, unknown>)
        : null;

    if (req.requestedRoleCode === 'GUARDIAN' && studentData) {
      const fullName = [
        typeof studentData.firstName === 'string' ? studentData.firstName : null,
        typeof studentData.middleName === 'string' ? studentData.middleName : null,
        typeof studentData.lastName === 'string' ? studentData.lastName : null,
        typeof studentData.secondLastName === 'string' ? studentData.secondLastName : null,
      ]
        .filter(Boolean)
        .join(' ');
      return {
        documentType: typeof studentData.documentType === 'string' ? studentData.documentType : null,
        documentNumber:
          typeof studentData.documentNumber === 'string' ? studentData.documentNumber.trim() : null,
        fullName: fullName || `${req.firstName} ${req.lastName}`.trim(),
        birthDate: typeof studentData.birthDate === 'string' ? studentData.birthDate : null,
        relationship: typeof studentData.relationship === 'string' ? studentData.relationship : null,
      };
    }

    const fullName = [
      req.firstName,
      typeof payload.middleName === 'string' ? payload.middleName : null,
      req.lastName,
      typeof payload.secondLastName === 'string' ? payload.secondLastName : null,
    ]
      .filter(Boolean)
      .join(' ');
    return {
      documentType: req.documentType ?? null,
      documentNumber: req.documentNumber?.trim() ?? null,
      fullName,
      birthDate: typeof payload.birthDate === 'string' ? payload.birthDate : null,
      relationship: null,
    };
  }

  private extractGuardianSummaryFromRequest(req: PublicRegistrationRequest): {
    fullName: string;
    documentType: string | null;
    documentNumber: string | null;
    phone: string | null;
    email: string | null;
    relationship: string | null;
  } | null {
    const payload = asPayloadObject(req.payloadJson);
    if (req.requestedRoleCode === 'GUARDIAN') {
      const studentData =
        payload.studentData && typeof payload.studentData === 'object'
          ? (payload.studentData as Record<string, unknown>)
          : null;
      return {
        fullName: `${req.firstName} ${req.lastName}`.trim(),
        documentType: req.documentType ?? null,
        documentNumber: req.documentNumber ?? null,
        phone: req.phone ?? null,
        email: req.email,
        relationship:
          studentData && typeof studentData.relationship === 'string'
            ? studentData.relationship
            : 'ACUDIENTE_LEGAL',
      };
    }

    const guardianData =
      payload.guardianData && typeof payload.guardianData === 'object'
        ? (payload.guardianData as Record<string, unknown>)
        : null;
    if (!guardianData) return null;
    return {
      fullName: `${guardianData.firstName ?? ''} ${guardianData.lastName ?? ''}`.trim(),
      documentType: typeof guardianData.documentType === 'string' ? guardianData.documentType : null,
      documentNumber:
        typeof guardianData.documentNumber === 'string' ? guardianData.documentNumber : null,
      phone: typeof guardianData.phone === 'string' ? guardianData.phone : null,
      email: typeof guardianData.email === 'string' ? guardianData.email : null,
      relationship: typeof guardianData.relationship === 'string' ? guardianData.relationship : null,
    };
  }

  private async generateUniqueRadicadoCode(yearCode: number): Promise<string> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    for (let i = 0; i < 6; i += 1) {
      const candidate = `RAD-${yearCode}-${Math.floor(100000 + Math.random() * 900000)}`;
      const exists = await prisma.publicRegistrationRequest.findUnique({
        where: { radicadoCode: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    return `RAD-${yearCode}-${randomBytes(4).toString('hex').toUpperCase()}`;
  }

  private async buildGuardianProfileForUser(userId: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [user, guardian, lastRequest] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          passwordHash: true,
        },
      }),
      prisma.guardian.findUnique({
        where: { userId },
        select: {
          documentType: true,
          documentNumber: true,
          firstName: true,
          lastName: true,
          phone: true,
          email: true,
          address: true,
        },
      }),
      prisma.publicRegistrationRequest.findFirst({
        where: { createdUserId: userId, requestedRoleCode: 'GUARDIAN' },
        orderBy: { createdAt: 'desc' },
        select: {
          documentType: true,
          documentNumber: true,
          firstName: true,
          lastName: true,
          phone: true,
          payloadJson: true,
        },
      }),
    ]);

    const lastPayload = asPayloadObject(lastRequest?.payloadJson);
    return {
      firstName: guardian?.firstName || lastRequest?.firstName || user?.firstName || '',
      lastName: guardian?.lastName || lastRequest?.lastName || user?.lastName || '',
      email: user?.email || guardian?.email || '',
      phone: guardian?.phone || lastRequest?.phone || user?.phone || '',
      documentType: guardian?.documentType || lastRequest?.documentType || 'CC',
      documentNumber: guardian?.documentNumber || lastRequest?.documentNumber || '',
      address:
        guardian?.address ||
        (typeof lastPayload.address === 'string' ? lastPayload.address : '') ||
        '',
      residenceZone:
        lastPayload.residenceZone === 'URBANA' || lastPayload.residenceZone === 'RURAL'
          ? lastPayload.residenceZone
          : 'URBANA',
      hasPassword: Boolean(user?.passwordHash),
    };
  }

  private async ensureNoDuplicateActiveStudentRequest(
    studentDocNumber: string | null | undefined,
    desiredAcademicYearId: string | null,
    currentUserId: string | null,
  ) {
    const normalizedTarget = normalizeDoc(studentDocNumber);
    if (!normalizedTarget || normalizedTarget.length < 4) return;

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const activeRequests = await prisma.publicRegistrationRequest.findMany({
      where: { status: { in: ['PENDING', 'APPROVED'] } },
      orderBy: { createdAt: 'desc' },
      take: 400,
    });

    for (const existing of activeRequests) {
      const existingStudent = this.extractStudentDocFromRequest(existing);
      const existingNorm = normalizeDoc(existingStudent.documentNumber);
      if (!existingNorm || existingNorm !== normalizedTarget) continue;

      const existingPayload = asPayloadObject(existing.payloadJson);
      const existingYearId =
        typeof existingPayload.desiredAcademicYearId === 'string'
          ? existingPayload.desiredAcademicYearId
          : null;

      const sameYear =
        (desiredAcademicYearId && existingYearId && desiredAcademicYearId === existingYearId) ||
        (!desiredAcademicYearId && !existingYearId);
      if (!sameYear) continue;

      if (currentUserId && existing.createdUserId === currentUserId) {
        const existingRad =
          existing.radicadoCode ||
          (typeof existingPayload.radicadoCode === 'string' ? existingPayload.radicadoCode : null);
        throw new DomainException(
          ErrorCode.CONFLICT,
          existing.status === 'PENDING'
            ? `Ya tienes una solicitud pendiente (${existingRad ?? 'en trámite'}) para este estudiante en el año lectivo seleccionado. Puedes revisarla o retirarla desde "Mis Inscripciones".`
            : `Este estudiante ya tiene una inscripción aprobada (${existingRad ?? 'registrada'}) en tu cuenta para el año lectivo seleccionado.`,
          HttpStatus.CONFLICT,
        );
      }

      // Mensaje neutro (Ley 1581): no expone radicado ni correo de un tercero
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Ya existe una solicitud en trámite o aprobada para este documento en el año lectivo seleccionado. Si necesitas soporte, comunícate con Secretaría Académica.',
        HttpStatus.CONFLICT,
      );
    }
  }

  // ===========================================================================
  // 1. CUENTA DE ACUDIENTE / INICIO DE SESIÓN VERIFICADO CON OTP (PASO 3)
  // ===========================================================================

  async requestAdmissionsAccountOtp(dto: PublicAccountRequestOtpInput, meta: RequestMeta) {
    if (dto.websiteHoneypot && dto.websiteHoneypot.trim().length > 0) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Solicitud rechazada por validación de seguridad.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [mod, accessConfig] = await Promise.all([
      prisma.tenantModule.findUnique({ where: { moduleCode: 'public_registration' } }),
      prisma.accessConfig.findFirst(),
    ]);

    if (!mod?.isEnabled || !accessConfig?.allowPublicRegistration) {
      throw new DomainException(
        ErrorCode.PUBLIC_REGISTRATION_DISABLED,
        'El registro e inscripciones públicas están deshabilitados en esta institución.',
        HttpStatus.FORBIDDEN,
      );
    }

    const email = dto.email.trim().toLowerCase();
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);

    // Rate-limit anti-abuso por correo y por IP
    const recentEmailOtps = await prisma.emailLoginCode.count({
      where: {
        email,
        purpose: 'PUBLIC_REGISTER',
        createdAt: { gte: fifteenMinAgo },
      },
    });
    if (recentEmailOtps >= 5) {
      throw new DomainException(
        'RATE_LIMIT_EXCEEDED',
        'Has solicitado demasiados códigos para este correo. Espera unos minutos antes de intentar nuevamente.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (meta.ipAddress) {
      const recentIpOtps = await prisma.emailLoginCode.count({
        where: {
          purpose: 'PUBLIC_REGISTER',
          requestedIp: meta.ipAddress.slice(0, 45),
          createdAt: { gte: fifteenMinAgo },
        },
      });
      if (recentIpOtps >= 15) {
        throw new DomainException(
          'RATE_LIMIT_EXCEEDED',
          'Has alcanzado el límite temporal de solicitudes de código desde esta conexión.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true, status: true, deletedAt: true },
    });
    const activeExisting = existingUser && !existingUser.deletedAt ? existingUser : null;

    if (dto.mode === 'LOGIN') {
      if (!activeExisting) {
        throw new DomainException(
          'EMAIL_NOT_REGISTERED',
          'No encontramos una cuenta registrada con este correo. Selecciona "Primera vez" para crear tu cuenta de acudiente.',
          HttpStatus.NOT_FOUND,
        );
      }
      if (activeExisting.status === 'SUSPENDED' || activeExisting.status === 'INACTIVE') {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'Tu cuenta se encuentra inactiva o suspendida. Comunícate con Secretaría Académica.',
          HttpStatus.FORBIDDEN,
        );
      }
    } else {
      if (accessConfig.requireHabeasDataConsent && !dto.habeasDataAccepted) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Debes aceptar los términos y la política de tratamiento de datos (Ley 1581) para continuar.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (activeExisting) {
        if (activeExisting.status === 'SUSPENDED' || activeExisting.status === 'INACTIVE') {
          throw new DomainException(
            ErrorCode.FORBIDDEN,
            'Esta cuenta no se encuentra activa. Comunícate con Secretaría Académica.',
            HttpStatus.FORBIDDEN,
          );
        }
      } else {
        if (!dto.firstName || dto.firstName.trim().length < 2 || !dto.lastName || dto.lastName.trim().length < 2) {
          throw new DomainException(
            ErrorCode.VALIDATION_ERROR,
            'Ingresa los nombres y apellidos del acudiente titular para crear tu cuenta.',
            HttpStatus.BAD_REQUEST,
          );
        }
      }
    }

    // Invalidar códigos previos sin consumir para este correo
    await prisma.emailLoginCode.updateMany({
      where: { email, purpose: 'PUBLIC_REGISTER', consumedAt: null },
      data: { consumedAt: new Date() },
    });

    const otp = this.passwordService.generateSixDigitOtp();
    const expiryMinutes = accessConfig.otpExpiryMinutes || 10;

    await prisma.emailLoginCode.create({
      data: {
        userId: activeExisting?.id ?? null,
        email,
        purpose: 'PUBLIC_REGISTER',
        codeHash: this.passwordService.sha256Hex(otp),
        maxAttempts: accessConfig.otpMaxAttempts || 3,
        expiresAt: new Date(Date.now() + expiryMinutes * 60 * 1000),
        requestedIp: meta.ipAddress?.slice(0, 45) ?? null,
      },
    });

    const school = await prisma.schoolConfig.findFirst({ select: { officialName: true } });
    const mailRes = await this.mailService.sendOtpEmail({
      to: email,
      code: otp,
      purpose: 'PUBLIC_REGISTER',
      schoolName: school?.officialName,
      expiryMinutes,
    });

    await this.auditService.logTenant({
      actorId: activeExisting?.id,
      actorEmail: email,
      action: 'PUBLIC_ADMISSIONS_OTP_REQUESTED',
      entityType: 'USER',
      entityId: activeExisting?.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { mode: dto.mode, accountExists: Boolean(activeExisting) },
    });

    return {
      accountExists: Boolean(activeExisting),
      email,
      expiresInMinutes: expiryMinutes,
      message: activeExisting
        ? dto.mode === 'LOGIN'
          ? 'Enviamos un código de 6 dígitos a tu correo para iniciar sesión y consultar tus inscripciones.'
          : 'Este correo ya cuenta con acceso en la institución. Te enviamos un código de 6 dígitos para iniciar sesión y continuar o consultar tus inscripciones.'
        : 'Te enviamos un código de verificación de 6 dígitos a tu correo para crear tu cuenta de acudiente.',
      ...(mailRes.devOtpPreview ? { devOtpPreview: mailRes.devOtpPreview } : {}),
    };
  }

  async verifyAdmissionsAccountOtp(dto: PublicAccountVerifyOtpInput, meta: RequestMeta) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [mod, accessConfig] = await Promise.all([
      prisma.tenantModule.findUnique({ where: { moduleCode: 'public_registration' } }),
      prisma.accessConfig.findFirst(),
    ]);

    if (!mod?.isEnabled || !accessConfig?.allowPublicRegistration) {
      throw new DomainException(
        ErrorCode.PUBLIC_REGISTRATION_DISABLED,
        'El registro e inscripciones públicas están deshabilitados en esta institución.',
        HttpStatus.FORBIDDEN,
      );
    }

    const email = dto.email.trim().toLowerCase();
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
      throw new DomainException(
        'OTP_INVALID_OR_EXPIRED',
        'El código OTP expiró o no existe. Solicita uno nuevo.',
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (latest.attempts >= latest.maxAttempts) {
      throw new DomainException(
        'OTP_MAX_ATTEMPTS',
        'Superaste el máximo de intentos para este código. Solicita uno nuevo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (this.passwordService.sha256Hex(dto.code) !== latest.codeHash) {
      await prisma.emailLoginCode.update({
        where: { id: latest.id },
        data: { attempts: { increment: 1 } },
      });
      throw new DomainException(
        'OTP_INVALID',
        'El código OTP ingresado es incorrecto.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      include: { userRoles: true },
    });

    let userId: string;
    let isNewAccount = false;

    if (!existingUser) {
      const firstName = dto.firstName?.trim() || '';
      const lastName = dto.lastName?.trim() || '';
      if (firstName.length < 2 || lastName.length < 2) {
        throw new DomainException(
          ErrorCode.VALIDATION_ERROR,
          'Nombres y apellidos del acudiente son obligatorios para crear la cuenta.',
          HttpStatus.BAD_REQUEST,
        );
      }
      const aspirantRole = await prisma.role.findUnique({ where: { code: 'ASPIRANT' } });
      const passwordHash = dto.password ? this.passwordService.hashPassword(dto.password) : null;

      const created = await prisma.$transaction(async (tx) => {
        await tx.emailLoginCode.update({
          where: { id: latest.id },
          data: { consumedAt: new Date() },
        });
        const u = await tx.user.create({
          data: {
            email,
            firstName,
            lastName,
            phone: dto.phone?.trim() || null,
            passwordHash,
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
            habeasDataAcceptedAt: dto.habeasDataAccepted !== false ? new Date() : null,
          },
        });
        if (aspirantRole) {
          await tx.userRole.create({
            data: { userId: u.id, roleId: aspirantRole.id, campusId: null },
          });
        }
        return u;
      });

      userId = created.id;
      isNewAccount = true;
    } else {
      if (existingUser.deletedAt || existingUser.status === 'SUSPENDED' || existingUser.status === 'INACTIVE') {
        throw new DomainException(
          ErrorCode.FORBIDDEN,
          'Esta cuenta no se encuentra activa. Comunícate con Secretaría Académica.',
          HttpStatus.FORBIDDEN,
        );
      }

      const aspirantRole =
        existingUser.userRoles.length === 0
          ? await prisma.role.findUnique({ where: { code: 'ASPIRANT' } })
          : null;

      await prisma.$transaction(async (tx) => {
        await tx.emailLoginCode.update({
          where: { id: latest.id },
          data: { consumedAt: new Date() },
        });
        const patch: TenantPrisma.UserUpdateInput = {
          emailVerifiedAt: existingUser.emailVerifiedAt ?? new Date(),
        };
        if (existingUser.status === 'PENDING_APPROVAL') {
          patch.status = 'ACTIVE';
        }
        if (!existingUser.passwordHash && dto.password) {
          patch.passwordHash = this.passwordService.hashPassword(dto.password);
        }
        if (!existingUser.habeasDataAcceptedAt && dto.habeasDataAccepted) {
          patch.habeasDataAcceptedAt = new Date();
        }
        await tx.user.update({ where: { id: existingUser.id }, data: patch });
        if (aspirantRole && existingUser.userRoles.length === 0) {
          await tx.userRole.create({
            data: { userId: existingUser.id, roleId: aspirantRole.id, campusId: null },
          });
        }
      });

      userId = existingUser.id;
    }

    const session = await this.tenantAuthService.issueSessionForUser(userId, meta);
    const guardianProfile = await this.buildGuardianProfileForUser(userId);

    await this.auditService.logTenant({
      actorId: userId,
      actorEmail: email,
      action: isNewAccount
        ? 'PUBLIC_ADMISSIONS_ACCOUNT_CREATED'
        : 'PUBLIC_ADMISSIONS_ACCOUNT_LOGIN_OTP',
      entityType: 'USER',
      entityId: userId,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { isNewAccount, hasPassword: session.user.hasPassword },
    });

    return {
      session,
      isNewAccount,
      guardianProfile,
    };
  }

  // ===========================================================================
  // 2. RADICACIÓN DE INSCRIPCIÓN / REGISTRO PÚBLICO (AUTENTICADO O DIRECTO)
  // ===========================================================================

  async register(
    dto: PublicRegisterInput,
    meta: RequestMeta,
    actor?: TenantAccessJwtPayload | null,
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

    // Resolver usuario: sesión autenticada (cuenta de acudiente verificada) vs envío sin sesión
    const requireOtpConfig = admissionsEnabled
      ? admissionsConfig.requireEmailOtp
      : accessConfig.approvalMode === 'EMAIL_OTP_AUTO';

    let user: { id: string; email: string; status: string };
    let isPreVerifiedSession = false;

    if (actor?.sub) {
      const authUser = await prisma.user.findUnique({
        where: { id: actor.sub },
        select: { id: true, email: true, status: true, deletedAt: true, phone: true, habeasDataAcceptedAt: true },
      });
      if (!authUser || authUser.deletedAt || authUser.status !== 'ACTIVE') {
        throw new DomainException(
          ErrorCode.UNAUTHORIZED,
          'Tu sesión no se encuentra activa. Inicia sesión nuevamente.',
          HttpStatus.UNAUTHORIZED,
        );
      }
      user = authUser;
      isPreVerifiedSession = true;

      // Completar teléfono / aceptación Habeas Data si el usuario aún no los tenía
      const userPatch: TenantPrisma.UserUpdateInput = {};
      if (!authUser.phone && dto.phone) userPatch.phone = dto.phone.trim();
      if (!authUser.habeasDataAcceptedAt && dto.habeasDataAccepted) {
        userPatch.habeasDataAcceptedAt = new Date();
      }
      if (Object.keys(userPatch).length > 0) {
        await prisma.user.update({ where: { id: authUser.id }, data: userPatch });
      }
    } else {
      // Flujo sin sesión previa (compatibilidad modo sin OTP o registro directo)
      if (!requireOtpConfig && meta.ipAddress) {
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

      const email = dto.email.trim().toLowerCase();
      const existingUser = await prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        throw new DomainException(
          ErrorCode.CONFLICT,
          'Ya existe una cuenta registrada con este correo electrónico. Inicia sesión con código OTP en el Paso de Cuenta para radicar una nueva inscripción o ver tus solicitudes.',
          HttpStatus.CONFLICT,
        );
      }

      user = await prisma.user.create({
        data: {
          email,
          firstName: dto.firstName,
          lastName: dto.lastName,
          phone: dto.phone ?? null,
          status: 'PENDING_APPROVAL',
          habeasDataAcceptedAt: dto.habeasDataAccepted ? new Date() : null,
        },
        select: { id: true, email: true, status: true },
      });
    }

    // Regla anti-duplicados inteligente por documento del estudiante + año lectivo (permite varios hijos o re-postulación tras rechazo/retiro)
    const studentDocForDupCheck =
      dto.requestedRoleCode === 'GUARDIAN'
        ? dto.studentData?.documentNumber ?? null
        : dto.documentNumber ?? null;

    await this.ensureNoDuplicateActiveStudentRequest(
      studentDocForDupCheck,
      dto.desiredAcademicYearId ?? null,
      user.id,
    );

    const email = user.email.trim().toLowerCase();
    const radicadoCode = await this.generateUniqueRadicadoCode(targetYearCode);
    const receiptToken = randomBytes(24).toString('hex');
    const receiptTokenHash = this.passwordService.sha256Hex(receiptToken);
    const needsPostSubmitOtp = !isPreVerifiedSession && requireOtpConfig;

    const structuredPayload: Record<string, unknown> = {
      radicadoCode,
      receiptTokenHash,
      waitlisted,
      emailVerified: isPreVerifiedSession,
      accountOwnerType: dto.requestedRoleCode === 'GUARDIAN' ? 'GUARDIAN' : 'STUDENT',
      otpBypassedBySchoolConfig: !requireOtpConfig && !isPreVerifiedSession,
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
        radicadoCode,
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

    const studentLabel =
      dto.requestedRoleCode === 'GUARDIAN' && dto.studentData
        ? `${dto.studentData.firstName} ${dto.studentData.lastName}`.trim()
        : `${dto.firstName} ${dto.lastName}`.trim();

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
        isPreVerifiedSession,
        requireOtp: needsPostSubmitOtp,
        requestedRoleCode: dto.requestedRoleCode,
        approvalMode: accessConfig.approvalMode,
      },
    });

    // Si ya tiene sesión verificada y el colegio usa EMAIL_OTP_AUTO, aprobar y reconciliar inmediatamente
    if (isPreVerifiedSession && accessConfig.approvalMode === 'EMAIL_OTP_AUTO') {
      const targetRoleCode = dto.requestedRoleCode === 'GUARDIAN' ? 'GUARDIAN' : dto.requestedRoleCode;
      const role = await prisma.role.findUnique({ where: { code: targetRoleCode } });

      const reconciliation = await prisma.$transaction(async (tx) => {
        if (role) {
          const hasRole = await tx.userRole.findFirst({
            where: { userId: user.id, roleId: role.id, campusId: null },
            select: { id: true },
          });
          if (!hasRole) {
            await tx.userRole.create({
              data: { userId: user.id, roleId: role.id, campusId: null },
            });
          }
        }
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

      await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'SECRETARY'], {
        category: 'PUBLIC_REGISTRATION',
        severity: 'SUCCESS',
        title: admissionsEnabled
          ? 'Inscripción en línea aprobada automáticamente'
          : 'Registro público aprobado automáticamente',
        message: `${studentLabel} (${radicadoCode}) quedó inscrito mediante cuenta verificada.`,
        targetUrl: admissionsEnabled
          ? '/admin?section=INSCRIPTIONS'
          : '/admin?section=USERS&tab=REQUESTS',
        entityType: 'PUBLIC_REGISTRATION_REQUEST',
        entityId: request.id,
      });

      return {
        requestId: request.id,
        radicadoCode,
        receiptToken,
        waitlisted,
        emailVerified: true,
        requireEmailOtp: false,
        approvalMode: 'EMAIL_OTP_AUTO',
        status: 'APPROVED',
        reconciliation,
        postSubmitInstructions: admissionsConfig.postSubmitInstructions,
        message: `Inscripción radicada y aprobada automáticamente (${radicadoCode}). Ya puedes descargar tu comprobante PDF.`,
      };
    }

    await this.notificationsService.notifyRoles(['SCHOOL_ADMIN', 'SECRETARY'], {
      category: 'PUBLIC_REGISTRATION',
      severity: 'INFO',
      title: admissionsEnabled ? 'Nueva inscripción en línea' : 'Nueva solicitud de registro público',
      message: `${studentLabel} (${radicadoCode}) envió solicitud${
        dto.requestedRoleCode === 'GUARDIAN' ? ` (acudiente: ${dto.firstName} ${dto.lastName})` : ''
      }${waitlisted ? ' [Lista de espera]' : ''}.`,
      targetUrl: admissionsEnabled
        ? '/admin?section=INSCRIPTIONS'
        : '/admin?section=USERS&tab=REQUESTS',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: request.id,
    });

    if (needsPostSubmitOtp) {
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
        emailVerified: false,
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
      emailVerified: isPreVerifiedSession,
      requireEmailOtp: false,
      approvalMode: accessConfig.approvalMode,
      status: 'PENDING_APPROVAL',
      postSubmitInstructions: admissionsConfig.postSubmitInstructions,
      message: waitlisted
        ? `Tu solicitud (${radicadoCode}) fue registrada en Lista de Espera y quedó en revisión por Secretaría Académica.`
        : `Tu solicitud (${radicadoCode}) fue recibida correctamente y quedó en revisión por Secretaría Académica.`,
    };
  }

  // ===========================================================================
  // 3. CONSULTA RÁPIDA POR RADICADO (PÚBLICA SIN PII — LEY 1581)
  // ===========================================================================

  async lookupByRadicado(dto: PublicRadicadoLookupInput, meta: RequestMeta) {
    const ipKey = (meta.ipAddress || 'unknown').slice(0, 45);
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const prevHits = (this.lookupRateByIp.get(ipKey) ?? []).filter((ts) => now - ts < windowMs);
    if (prevHits.length >= 20) {
      throw new DomainException(
        'RATE_LIMIT_EXCEEDED',
        'Has realizado demasiadas consultas de radicado. Intenta nuevamente en unos minutos.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    prevHits.push(now);
    this.lookupRateByIp.set(ipKey, prevHits);

    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    let request = await prisma.publicRegistrationRequest.findUnique({
      where: { radicadoCode: dto.radicadoCode },
    });

    // Compatibilidad con registros anteriores a la columna indexada radicado_code
    if (!request) {
      const legacyCandidates = await prisma.publicRegistrationRequest.findMany({
        where: { radicadoCode: null },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      request =
        legacyCandidates.find((r) => {
          const p = asPayloadObject(r.payloadJson);
          return typeof p.radicadoCode === 'string' && p.radicadoCode.toUpperCase() === dto.radicadoCode;
        }) ?? null;
    }

    if (!request) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No encontramos una inscripción que coincida con ese código de radicado y los últimos 4 dígitos del documento.',
        HttpStatus.NOT_FOUND,
      );
    }

    const payload = asPayloadObject(request.payloadJson);
    const studentInfo = this.extractStudentDocFromRequest(request);
    const guardianInfo = this.extractGuardianSummaryFromRequest(request);

    const candidateDocs = [
      normalizeDoc(request.documentNumber),
      normalizeDoc(studentInfo.documentNumber),
      normalizeDoc(guardianInfo?.documentNumber),
    ].filter((d) => d.length >= 4);

    const matchedDoc = candidateDocs.some((d) => d.endsWith(dto.documentLast4));
    if (!matchedDoc) {
      throw new DomainException(
        ErrorCode.NOT_FOUND,
        'No encontramos una inscripción que coincida con ese código de radicado y los últimos 4 dígitos del documento.',
        HttpStatus.NOT_FOUND,
      );
    }

    const desiredYearId =
      typeof payload.desiredAcademicYearId === 'string' ? payload.desiredAcademicYearId : null;
    const [yearRow, admissionsMod] = await Promise.all([
      desiredYearId
        ? prisma.academicYear.findUnique({
            where: { id: desiredYearId },
            select: { name: true, yearCode: true },
          })
        : Promise.resolve(null),
      prisma.tenantModule.findUnique({
        where: { moduleCode: 'admissions' },
        select: { settingsJson: true },
      }),
    ]);

    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);
    const waitlisted = Boolean(payload.waitlisted);
    const radicadoCode =
      request.radicadoCode ||
      (typeof payload.radicadoCode === 'string' ? payload.radicadoCode : dto.radicadoCode);

    // Respuesta 100% libre de PII (Ley 1581): sin nombres, sin documento, sin teléfono ni motivo sensible
    return {
      radicadoCode,
      status: request.status,
      statusLabel: formatStatusLabel(request.status, waitlisted),
      waitlisted,
      emailVerified: Boolean(payload.emailVerified),
      submittedAt: request.createdAt.toISOString(),
      reviewedAt: request.reviewedAt ? request.reviewedAt.toISOString() : null,
      academicYearName: yearRow ? `${yearRow.yearCode} — ${yearRow.name}` : null,
      maskedEmail: maskEmailAddress(request.email),
      nextSteps:
        request.status === 'CANCELLED'
          ? 'Esta solicitud fue retirada. Inicia sesión con tu correo para radicar una nueva inscripción.'
          : request.status === 'REJECTED'
            ? 'Inicia sesión con tu correo registrado para consultar el detalle de la revisión o radicar una nueva solicitud.'
            : request.status === 'APPROVED'
              ? 'Tu solicitud fue aprobada. Inicia sesión con tu correo para descargar el comprobante PDF y acceder a la plataforma.'
              : admissionsConfig.postSubmitInstructions ||
                'Tu solicitud se encuentra en revisión por Secretaría Académica. Inicia sesión con tu correo para ver el detalle o descargar tu comprobante PDF.',
    };
  }

  // ===========================================================================
  // 4. PANEL "MIS INSCRIPCIONES" (AUTENTICADO — ANTI-IDOR ESTRICTO)
  // ===========================================================================

  async listMyRequests(actor: TenantAccessJwtPayload) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const [requests, years, campuses, shifts, grades, admissionsMod, guardianProfile] =
      await Promise.all([
        prisma.publicRegistrationRequest.findMany({
          where: { createdUserId: actor.sub },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.academicYear.findMany({
          where: { deletedAt: null },
          select: { id: true, yearCode: true, name: true },
        }),
        prisma.campus.findMany({
          where: { deletedAt: null },
          select: { id: true, name: true },
        }),
        prisma.shift.findMany({ select: { id: true, name: true } }),
        prisma.gradeLevel.findMany({
          where: { deletedAt: null },
          select: { id: true, name: true },
        }),
        prisma.tenantModule.findUnique({
          where: { moduleCode: 'admissions' },
          select: { settingsJson: true },
        }),
        this.buildGuardianProfileForUser(actor.sub),
      ]);

    const yearMap = new Map(years.map((y) => [y.id, `${y.yearCode} — ${y.name}`]));
    const campusMap = new Map(campuses.map((c) => [c.id, c.name]));
    const shiftMap = new Map(shifts.map((s) => [s.id, s.name]));
    const gradeMap = new Map(grades.map((g) => [g.id, g.name]));
    const admissionsConfig = resolvePublicAdmissionsConfig(admissionsMod?.settingsJson);

    const items = requests.map((req) => {
      const payload = asPayloadObject(req.payloadJson);
      const waitlisted = Boolean(payload.waitlisted);
      const radicadoCode =
        req.radicadoCode ||
        (typeof payload.radicadoCode === 'string' && payload.radicadoCode
          ? payload.radicadoCode
          : `RAD-${req.id.slice(0, 8).toUpperCase()}`);
      const studentSummary = this.extractStudentDocFromRequest(req);
      const guardianSummary = this.extractGuardianSummaryFromRequest(req);
      const desiredYearId =
        typeof payload.desiredAcademicYearId === 'string' ? payload.desiredAcademicYearId : null;
      const desiredCampusId =
        typeof payload.desiredCampusId === 'string' ? payload.desiredCampusId : null;
      const desiredShiftId =
        typeof payload.desiredShiftId === 'string' ? payload.desiredShiftId : null;
      const desiredGradeId =
        typeof payload.desiredGradeLevelId === 'string' ? payload.desiredGradeLevelId : null;

      return {
        id: req.id,
        radicadoCode,
        requestedRoleCode: req.requestedRoleCode,
        status: req.status,
        statusLabel: formatStatusLabel(req.status, waitlisted),
        waitlisted,
        emailVerified: Boolean(payload.emailVerified),
        createdAt: req.createdAt.toISOString(),
        reviewedAt: req.reviewedAt ? req.reviewedAt.toISOString() : null,
        rejectionReason: req.rejectionReason ?? null,
        cancelledAt: typeof payload.cancelledAt === 'string' ? payload.cancelledAt : null,
        studentSummary,
        guardianSummary,
        desiredOffer: {
          academicYearId: desiredYearId,
          academicYearName: desiredYearId ? yearMap.get(desiredYearId) ?? null : null,
          campusId: desiredCampusId,
          campusName: desiredCampusId ? campusMap.get(desiredCampusId) ?? null : null,
          shiftId: desiredShiftId,
          shiftName: desiredShiftId ? shiftMap.get(desiredShiftId) ?? null : null,
          gradeLevelId: desiredGradeId,
          gradeLevelName: desiredGradeId ? gradeMap.get(desiredGradeId) ?? null : null,
        },
        canCancel: req.status === 'PENDING',
        canDownloadPdf: req.status !== 'CANCELLED',
      };
    });

    return {
      items,
      guardianProfile,
      postSubmitInstructions: admissionsConfig.postSubmitInstructions,
    };
  }

  async cancelMyRequest(
    requestId: string,
    actor: TenantAccessJwtPayload,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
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

    if (request.createdUserId !== actor.sub) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'No tienes autorización para modificar esta solicitud.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (request.status !== 'PENDING') {
      throw new DomainException(
        ErrorCode.CONFLICT,
        'Solo puedes retirar solicitudes que se encuentren en estado Pendiente.',
        HttpStatus.CONFLICT,
      );
    }

    const payload = asPayloadObject(request.payloadJson);
    const radicadoCode =
      request.radicadoCode ||
      (typeof payload.radicadoCode === 'string' ? payload.radicadoCode : request.id.slice(0, 8));
    const cancelledAt = new Date().toISOString();

    await prisma.publicRegistrationRequest.update({
      where: { id: request.id },
      data: {
        status: 'CANCELLED',
        payloadJson: {
          ...payload,
          cancelledAt,
          cancelReason: reason?.trim() || 'Retirada por el acudiente desde el portal público',
        } as TenantPrisma.InputJsonValue,
      },
    });

    await this.auditService.logTenant({
      actorId: actor.sub,
      actorEmail: actor.email,
      action: 'PUBLIC_REGISTRATION_CANCELLED_BY_APPLICANT',
      entityType: 'PUBLIC_REGISTRATION_REQUEST',
      entityId: request.id,
      ipAddress: meta.ipAddress,
      requestId: meta.requestId,
      after: { radicadoCode, cancelledAt, reason: reason?.trim() || null },
    });

    return {
      id: request.id,
      radicadoCode,
      status: 'CANCELLED',
      message: `La solicitud ${radicadoCode} fue retirada correctamente. Ya puedes radicar una nueva solicitud si deseas corregir sede, jornada o grado.`,
    };
  }

  // ===========================================================================
  // 5. VERIFICACIÓN OTP POST-ENVÍO (COMPATIBILIDAD LEGACY)
  // ===========================================================================

  async verifyRegistrationOtp(
    emailInput: string,
    code: string,
    meta: RequestMeta,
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
    const existingPayload = asPayloadObject(request.payloadJson);
    const radicadoCode =
      request.radicadoCode ||
      (typeof existingPayload.radicadoCode === 'string' ? existingPayload.radicadoCode : null);

    // Si el colegio usa revisión manual pero exige OTP, marcamos correo verificado y activamos cuenta ASPIRANT
    if (accessConfig?.approvalMode !== 'EMAIL_OTP_AUTO') {
      const aspirantRole = await prisma.role.findUnique({ where: { code: 'ASPIRANT' } });
      await prisma.$transaction(async (tx) => {
        await tx.emailLoginCode.update({
          where: { id: latest.id },
          data: { consumedAt: new Date() },
        });
        await tx.user.update({
          where: { id: request.createdUserId! },
          data: { status: 'ACTIVE', emailVerifiedAt: new Date() },
        });
        if (aspirantRole) {
          const hasRole = await tx.userRole.findFirst({
            where: { userId: request.createdUserId!, roleId: aspirantRole.id, campusId: null },
            select: { id: true },
          });
          if (!hasRole) {
            await tx.userRole.create({
              data: { userId: request.createdUserId!, roleId: aspirantRole.id, campusId: null },
            });
          }
        }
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
      const hasRole = await tx.userRole.findFirst({
        where: { userId: request.createdUserId!, roleId: role.id, campusId: null },
        select: { id: true },
      });
      if (!hasRole) {
        await tx.userRole.create({
          data: { userId: request.createdUserId!, roleId: role.id, campusId: null },
        });
      }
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

  // ===========================================================================
  // 6. GENERACIÓN DE COMPROBANTE PDF (TOKEN CRIPTOGRÁFICO O SESIÓN AUTENTICADA)
  // ===========================================================================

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

    const payload = asPayloadObject(request.payloadJson);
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

    return this.renderReceiptPdfForRequest(request);
  }

  async generateAuthenticatedReceiptPdf(
    requestId: string,
    actor: TenantAccessJwtPayload,
  ): Promise<{ buffer: Buffer; filename: string; radicadoCode: string }> {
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

    const isAdminReviewer = actor.permissions.includes('users:approve_registration');
    if (request.createdUserId !== actor.sub && !isAdminReviewer) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'No tienes autorización para descargar este comprobante.',
        HttpStatus.FORBIDDEN,
      );
    }

    return this.renderReceiptPdfForRequest(request);
  }

  private async renderReceiptPdfForRequest(
    request: PublicRegistrationRequest,
  ): Promise<{ buffer: Buffer; filename: string; radicadoCode: string }> {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    const payload = asPayloadObject(request.payloadJson);
    const radicadoCode =
      request.radicadoCode ||
      (typeof payload.radicadoCode === 'string' && payload.radicadoCode
        ? payload.radicadoCode
        : `RAD-${request.id.slice(0, 8).toUpperCase()}`);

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
    const studentInfo = this.extractStudentDocFromRequest(request);
    const qrSvg = await this.pdfRenderer.generateQrSvg(
      `CINCOD-INSCRIPCION|${radicadoCode}|${studentInfo.documentNumber ?? request.documentNumber ?? request.email}`,
    );

    const guardianData =
      payload.guardianData && typeof payload.guardianData === 'object'
        ? (payload.guardianData as Record<string, unknown>)
        : null;
    const studentData =
      payload.studentData && typeof payload.studentData === 'object'
        ? (payload.studentData as Record<string, unknown>)
        : null;

    const isGuardianInscription = request.requestedRoleCode === 'GUARDIAN' && Boolean(studentData);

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
    const statusLabel = formatStatusLabel(request.status, waitlisted).toUpperCase();
    const statusBg =
      request.status === 'APPROVED'
        ? '#15803D'
        : request.status === 'REJECTED' || request.status === 'CANCELLED'
          ? '#B91C1C'
          : waitlisted
            ? accentHex
            : 'rgba(255,255,255,0.22)';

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

    const addressZoneText =
      [
        typeof payload.address === 'string' ? payload.address : null,
        typeof payload.residenceZone === 'string' ? payload.residenceZone : null,
      ]
        .filter(Boolean)
        .join(' · ') || '—';

    const section1Html = isGuardianInscription
      ? `<section class="section">
    <div class="section-head">1. Datos del Estudiante Aspirante</div>
    <div class="grid">
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml(studentInfo.fullName)}</span></div>
      <div><span class="cell-label">Documento de Identidad</span><span class="cell-val">${escapeHtml(`${studentInfo.documentType ?? 'TI'} ${studentInfo.documentNumber ?? '—'}`.trim())}</span></div>
      <div><span class="cell-label">Fecha de Nacimiento</span><span class="cell-val">${escapeHtml(studentInfo.birthDate || '—')}</span></div>
      <div><span class="cell-label">Dirección / Zona</span><span class="cell-val">${escapeHtml(addressZoneText)}</span></div>
      <div><span class="cell-label">EPS / Grupo Sanguíneo</span><span class="cell-val">${escapeHtml([typeof payload.epsName === 'string' ? payload.epsName : null, typeof payload.bloodType === 'string' ? payload.bloodType : null].filter(Boolean).join(' · ') || '—')}</span></div>
      <div><span class="cell-label">Parentesco del Acudiente</span><span class="cell-val">${escapeHtml(studentInfo.relationship || 'ACUDIENTE_LEGAL')}</span></div>
    </div>
  </section>`
      : `<section class="section">
    <div class="section-head">1. Datos del Solicitante (${escapeHtml(roleLabel)})</div>
    <div class="grid">
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml(fullName)}</span></div>
      <div><span class="cell-label">Documento de Identidad</span><span class="cell-val">${escapeHtml(`${request.documentType ?? ''} ${request.documentNumber ?? '—'}`.trim())}</span></div>
      <div><span class="cell-label">Correo Electrónico</span><span class="cell-val">${escapeHtml(request.email)}${emailVerified ? ' (Verificado)' : ''}</span></div>
      <div><span class="cell-label">Teléfono / Celular</span><span class="cell-val">${escapeHtml(request.phone || '—')}</span></div>
      <div><span class="cell-label">Fecha de Nacimiento</span><span class="cell-val">${escapeHtml(typeof payload.birthDate === 'string' && payload.birthDate ? payload.birthDate : '—')}</span></div>
      <div><span class="cell-label">Dirección / Zona</span><span class="cell-val">${escapeHtml(addressZoneText)}</span></div>
    </div>
  </section>`;

    const section3Html = isGuardianInscription
      ? `<section class="section">
    <div class="section-head">3. Acudiente Titular de la Cuenta</div>
    <div class="grid">
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml(fullName)}</span></div>
      <div><span class="cell-label">Documento / Parentesco</span><span class="cell-val">${escapeHtml(`${request.documentType ?? 'CC'} ${request.documentNumber ?? '—'} · ${studentInfo.relationship ?? 'ACUDIENTE_LEGAL'}`.trim())}</span></div>
      <div><span class="cell-label">Correo / Teléfono</span><span class="cell-val">${escapeHtml(`${request.email}${emailVerified ? ' (Verificado)' : ''}${request.phone ? ` · ${request.phone}` : ''}`)}</span></div>
    </div>
  </section>`
      : guardianData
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
      <div><span class="cell-label">Nombre Completo</span><span class="cell-val">${escapeHtml(studentInfo.fullName)}</span></div>
      <div><span class="cell-label">Documento</span><span class="cell-val">${escapeHtml(`${studentInfo.documentType ?? 'TI'} ${studentInfo.documentNumber ?? ''}`.trim())}</span></div>
      <div><span class="cell-label">Parentesco / Nacimiento</span><span class="cell-val">${escapeHtml(`${studentInfo.relationship ?? ''} · ${studentInfo.birthDate ?? ''}`.trim())}</span></div>
    </div>
  </section>`
          : '';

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
  .status-pill { background: ${statusBg}; color: #FFF; border-radius: 999px; padding: 3px 10px; font-size: 9.5px; font-weight: 700; }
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

  ${section1Html}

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

  ${section3Html}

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
