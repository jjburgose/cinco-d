import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { ErrorCode } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { DomainException } from '../exceptions/domain.exception';
import { TenantContextStorage } from '../tenancy/tenant-context.storage';

interface DetectedFileType {
  mime: string;
  ext: string;
}

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
]);

@Injectable()
export class StorageService {
  private readonly storageRoot: string;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly tenantContextStorage: TenantContextStorage,
  ) {
    const configured = this.configService.get('STORAGE_ROOT', { infer: true });
    this.storageRoot = path.isAbsolute(configured)
      ? configured
      : path.resolve(process.cwd(), configured);
  }

  private detectMagicBytes(buffer: Buffer): DetectedFileType | null {
    if (buffer.length < 12) return null;

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return { mime: 'image/png', ext: 'png' };
    }

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return { mime: 'image/jpeg', ext: 'jpg' };
    }

    // WEBP: RIFF....WEBP
    if (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { mime: 'image/webp', ext: 'webp' };
    }

    // PDF: %PDF-
    if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
      return { mime: 'application/pdf', ext: 'pdf' };
    }

    return null;
  }

  async saveTenantFile(params: {
    buffer: Buffer;
    originalFilename: string;
    declaredMime: string;
    category:
      | 'branding'
      | 'landing'
      | 'documents'
      | 'avatars'
      | 'signatures'
      | 'activities'
      | 'assessments';
    visibility: 'PUBLIC' | 'SCHOOL_INTERNAL' | 'RESTRICTED_SENSITIVE';
    uploadedById?: string;
    allowedMimes?: string[];
    maxBytes?: number;
  }) {
    const MAX_BYTES = params.maxBytes ?? 10 * 1024 * 1024; // 10 MiB por defecto
    if (params.buffer.length === 0 || params.buffer.length > MAX_BYTES) {
      const maxMb = Math.max(1, Math.round((MAX_BYTES / (1024 * 1024)) * 10) / 10);
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        `El archivo debe tener un tamaño entre 1 byte y ${maxMb} MB.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const detected = this.detectMagicBytes(params.buffer);
    const allowedSet = params.allowedMimes ? new Set(params.allowedMimes) : ALLOWED_MIMES;
    if (!detected || !allowedSet.has(detected.mime)) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        params.allowedMimes
          ? 'Tipo de archivo no permitido o firma binaria inválida. Solo se admiten imágenes PNG, JPEG o WEBP.'
          : 'Tipo de archivo no permitido o firma binaria (magic bytes) inválida. Solo se admiten PNG, JPEG, WEBP y PDF.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const tenant = this.tenantContextStorage.getTenantOrThrow();
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const safeFileName = `${randomUUID()}.${detected.ext}`;
    const relativeKey = `${tenant.slug}/${params.category}/${safeFileName}`;
    const targetPath = path.resolve(this.storageRoot, relativeKey);

    if (!targetPath.startsWith(this.storageRoot)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Ruta de almacenamiento inválida.',
        HttpStatus.FORBIDDEN,
      );
    }

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, params.buffer);

    const sha256Checksum = createHash('sha256').update(params.buffer).digest('hex');

    return prisma.storedFile.create({
      data: {
        storageKey: relativeKey,
        originalFilename: params.originalFilename.slice(0, 255),
        declaredMime: params.declaredMime.slice(0, 120),
        detectedMime: detected.mime,
        sizeBytes: params.buffer.length,
        sha256Checksum,
        visibility: params.visibility,
        uploadedById: params.uploadedById ?? null,
      },
    });
  }

  async readTenantFile(storageKey: string): Promise<Buffer> {
    const tenant = this.tenantContextStorage.getTenantOrThrow();
    if (!storageKey.startsWith(`${tenant.slug}/`)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Acceso denegado a archivo fuera del aislamiento del colegio.',
        HttpStatus.FORBIDDEN,
      );
    }

    const targetPath = path.resolve(this.storageRoot, storageKey);
    if (!targetPath.startsWith(this.storageRoot)) {
      throw new DomainException(
        ErrorCode.FORBIDDEN,
        'Ruta de archivo inválida.',
        HttpStatus.FORBIDDEN,
      );
    }

    return fs.readFile(targetPath);
  }
}
