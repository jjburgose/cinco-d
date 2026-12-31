import type { DocumentKindCode, PdfPageFormatCode } from '@cincod/shared-types';
import type { TemplateOverridesConfig } from '@cincod/shared-validation';

export interface TemplatePackageOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  minPlan: string;
  version: string;
  isDefault: boolean;
  isAllowed: boolean;
  isSelected: boolean;
  items: Array<{
    id: string;
    category: 'REPORT_CARD' | 'CERTIFICATE' | 'ROSTER_SHEET';
    templateKey: string;
    name: string;
    pageFormat: string;
    orientation: string;
  }>;
}

export interface BrandingReadinessInfo {
  hasLogo: boolean;
  hasRectorSignature: boolean;
  hasSecretarySignature: boolean;
  rectorName: string | null;
  secretaryName: string | null;
  brandPrimaryHex: string;
  brandSecondaryHex: string;
  brandAccentHex: string;
  brandHeaderBgHex: string;
}

export interface TemplateSelectionResponse {
  activeSelection: {
    id: string;
    masterPackageId: string;
    masterPackageCode: string;
    reportCardTemplateKey: string;
    certificateTemplateKey: string;
    rosterTemplateKey: string;
    overrides: TemplateOverridesConfig;
    updatedAt: string;
  } | null;
  effectivePackageCode: string;
  packages: TemplatePackageOption[];
  brandingReadiness: BrandingReadinessInfo;
}

export interface DocumentWorkspaceGroup {
  id: string;
  academicYearId: string;
  code: string;
  name: string | null;
  label: string;
  shortLabel: string;
  enrolledCount: number;
  maxCapacity: number;
  academicYear: { id: string; yearCode: number; name: string; isCurrent: boolean };
  campus: { id: string; code: string; name: string };
  shift: { id: string; code: string; name: string; simatCode: string | null };
  gradeLevel: {
    id: string;
    code: string;
    name: string;
    simatGradeCode: string | null;
    sortOrder: number;
  };
  homeroomTeacherName: string | null;
}

export interface DocumentsWorkspaceResponse {
  mode: 'ADMIN' | 'TEACHER';
  capabilities: {
    canGenerateReportCards: boolean;
    canGenerateCertificates: boolean;
    canGenerateEnrollmentSheets: boolean;
    canGenerateRosters: boolean;
    canSelectTemplates: boolean;
    canRevokeDocuments: boolean;
  };
  templateSelection: TemplateSelectionResponse;
  years: Array<{ id: string; yearCode: number; name: string; isCurrent: boolean; isClosed: boolean }>;
  periods: Array<{
    id: string;
    academicYearId: string;
    periodNumber: number;
    name: string;
    weightPct: number;
    status: 'UPCOMING' | 'OPEN' | 'CLOSED';
  }>;
  groups: DocumentWorkspaceGroup[];
  subjects: Array<{
    id: string;
    code: string;
    name: string;
    area: { id: string; code: string; name: string };
  }>;
  assignments: Array<{
    id: string;
    academicGroupId: string;
    subjectId: string;
    teacherName: string;
  }>;
}

export interface DocumentPickerEnrollmentItem {
  enrollmentId: string;
  enrollmentCode: string;
  status: string;
  academicYearId: string;
  academicYearCode: number;
  academicGroupId: string;
  groupLabel: string;
  campusName: string;
  shiftName: string;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  };
}

export interface GeneratedDocumentResult {
  id: string;
  documentKind: DocumentKindCode | string;
  documentKindLabel: string;
  consecutiveYear?: number | null;
  consecutiveNumber?: number | null;
  verificationCode: string;
  verifyUrl: string;
  sha256Checksum: string;
  fileId: string;
  filename: string;
  sizeBytes: number;
  academicYearCode: number | null;
  issuedAt: string;
  downloadUrl: string;
  previewUrl: string;
  templatePackageCode?: string;
  templatePackageName?: string;
  totalGenerated?: number;
  redirectedCount?: number;
  student?: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  } | null;
  metadata?: Record<string, unknown>;
}

export interface IssuedDocumentItem {
  id: string;
  documentKind: DocumentKindCode | string;
  documentKindLabel: string;
  consecutiveYear?: number | null;
  consecutiveNumber?: number | null;
  verificationCode: string;
  academicYearCode: number | null;
  sha256Checksum: string;
  issuedAt: string;
  revokedAt: string | null;
  status: 'VALID' | 'REVOKED';
  filename: string;
  sizeBytes: number;
  downloadUrl: string;
  previewUrl: string;
  student: {
    id: string;
    studentCode: string;
    documentType: string;
    documentNumber: string;
    fullName: string;
  } | null;
  issuedBy: {
    id: string;
    email: string;
    fullName: string;
  } | null;
  metadata: Record<string, unknown>;
}

export interface PublicDocumentVerificationResponse {
  found: boolean;
  status: 'VALID' | 'REVOKED' | 'NOT_FOUND';
  verificationCode: string;
  consecutiveYear?: number | null;
  consecutiveNumber?: number | null;
  documentKind?: string;
  documentKindLabel?: string;
  academicYearCode?: number | null;
  issuedAt?: string;
  revokedAt?: string | null;
  revocationReason?: string | null;
  sha256Checksum?: string;
  fileIntegrityVerified?: boolean;
  filename?: string;
  sizeBytes?: number;
  institution: {
    officialName: string;
    shortName: string;
    daneCode: string | null;
    nit: string | null;
    approvalResolution: string | null;
    cityName: string | null;
    departmentName: string | null;
    logoUrl: string | null;
    rectorName: string | null;
    secretaryName: string | null;
  };
  summary?: {
    studentName: string | null;
    studentDocumentMasked: string | null;
    enrollmentCode: string | null;
    campusName: string | null;
    shiftName: string | null;
    gradeName: string | null;
    groupLabel: string | null;
    periodName: string | null;
    subjectName: string | null;
    templatePackageName: string | null;
    studentsCount: number | null;
    purpose: string | null;
  };
}

export const PAGE_FORMAT_LABELS: Record<PdfPageFormatCode, string> = {
  LETTER: 'Carta (Letter)',
  LEGAL: 'Oficio (Legal)',
  A4: 'A4 Internacional',
};
