import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LandingModuleKey, Prisma as TenantPrisma } from '@prisma/client-tenant';
import { z } from 'zod';
import { ErrorCode, LANDING_MODULE_KEYS } from '@cincod/shared-types';
import { AuditService } from '../../core/audit/audit.service';
import { DomainException } from '../../core/exceptions/domain.exception';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantContextStorage } from '../../core/tenancy/tenant-context.storage';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';

const landingModuleUpdateSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  subtitle: z.string().trim().max(255).nullable().optional(),
  isEnabled: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100).optional(),
  configJson: z.record(z.unknown()).optional(),
});

const postSchema = z.object({
  postType: z.enum(['NEWS', 'EVENT', 'ANNOUNCEMENT']).default('NEWS'),
  title: z.string().trim().min(3).max(220),
  summary: z.string().trim().max(500).optional(),
  bodyHtml: z.string().min(3),
  coverFileId: z.string().uuid().nullable().optional(),
  eventStartAt: z.string().datetime().nullable().optional(),
  eventEndAt: z.string().datetime().nullable().optional(),
  eventLocation: z.string().trim().max(200).nullable().optional(),
  isFeatured: z.boolean().default(false),
  isPublished: z.boolean().default(true),
});

const memorySchema = z.object({
  year: z.number().int().min(1900).max(2100),
  category: z.string().trim().min(2).max(80),
  promotionLabel: z.string().trim().max(80).nullable().optional(),
  title: z.string().trim().min(3).max(200),
  description: z.string().max(4000).nullable().optional(),
  mediaFilesJson: z.array(z.object({ fileId: z.string().optional(), url: z.string(), caption: z.string().optional() })).default([]),
  isPublished: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

const documentSchema = z.object({
  category: z.string().trim().min(2).max(80),
  title: z.string().trim().min(3).max(200),
  description: z.string().max(2000).nullable().optional(),
  fileId: z.string().uuid(),
  versionCode: z.string().trim().max(40).nullable().optional(),
  validYear: z.number().int().min(1990).max(2100).nullable().optional(),
  isPublished: z.boolean().default(true),
});

const pqrsResponseSchema = z.object({
  status: z.enum(['OPEN', 'IN_REVIEW', 'RESPONDED', 'CLOSED']),
  responseText: z.string().trim().min(3).max(5000).optional(),
});

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return `${base || 'post'}-${Date.now().toString(36)}`;
}

@ApiTags('Gestor de Página Inicial Modular (Admin)')
@ApiBearerAuth()
@Controller('admin/landing')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class LandingAdminController {
  constructor(
    private readonly tenantContextStorage: TenantContextStorage,
    private readonly auditService: AuditService,
  ) {}

  @Get('modules')
  @RequirePermissions('landing:manage')
  @ApiOperation({ summary: 'Lista todas las secciones de la página inicial (web_landing_modulos)' })
  async listModules() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.landingModule.findMany({ orderBy: { sortOrder: 'asc' } });
  }

  @Patch('modules/:moduleKey')
  @RequirePermissions('landing:manage')
  @ApiOperation({ summary: 'Activa/desactiva, ordena o edita contenido de una sección de la landing' })
  async updateModule(
    @Param('moduleKey') moduleKey: string,
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    if (!LANDING_MODULE_KEYS.includes(moduleKey as (typeof LANDING_MODULE_KEYS)[number])) {
      throw new DomainException(ErrorCode.VALIDATION_ERROR, `Sección inválida: ${moduleKey}`, HttpStatus.BAD_REQUEST);
    }

    const dto = parseWithZod(landingModuleUpdateSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();

    const updated = await prisma.landingModule.update({
      where: { moduleKey: moduleKey as LandingModuleKey },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.subtitle !== undefined ? { subtitle: dto.subtitle } : {}),
        ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.configJson !== undefined
          ? { configJson: dto.configJson as TenantPrisma.InputJsonValue }
          : {}),
      },
    });

    await this.auditService.logTenant({
      actorId: user.sub,
      actorEmail: user.email,
      action: 'LANDING_MODULE_UPDATED',
      entityType: 'LANDING_MODULE',
      entityId: updated.id,
      ipAddress: req.ip,
      requestId: typeof req.id === 'string' ? req.id : undefined,
      after: { moduleKey, isEnabled: updated.isEnabled, sortOrder: updated.sortOrder },
    });

    return updated;
  }

  @Get('posts')
  @RequirePermissions('landing:manage')
  async listPosts() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.landingPost.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  @Post('posts')
  @RequirePermissions('landing:manage')
  async createPost(@Body() body: unknown, @CurrentUser() user: TenantAccessJwtPayload) {
    const dto = parseWithZod(postSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.landingPost.create({
      data: {
        postType: dto.postType,
        slug: slugifyTitle(dto.title),
        title: dto.title,
        summary: dto.summary ?? null,
        bodyHtml: dto.bodyHtml,
        coverFileId: dto.coverFileId ?? null,
        eventStartAt: dto.eventStartAt ? new Date(dto.eventStartAt) : null,
        eventEndAt: dto.eventEndAt ? new Date(dto.eventEndAt) : null,
        eventLocation: dto.eventLocation ?? null,
        isFeatured: dto.isFeatured,
        isPublished: dto.isPublished,
        publishedAt: dto.isPublished ? new Date() : null,
        authorUserId: user.sub,
      },
    });
  }

  @Patch('posts/:id')
  @RequirePermissions('landing:manage')
  async updatePost(@Param('id') id: string, @Body() body: unknown) {
    const dto = parseWithZod(postSchema.partial(), body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.landingPost.update({
      where: { id },
      data: {
        ...dto,
        ...(dto.eventStartAt !== undefined
          ? { eventStartAt: dto.eventStartAt ? new Date(dto.eventStartAt) : null }
          : {}),
        ...(dto.eventEndAt !== undefined
          ? { eventEndAt: dto.eventEndAt ? new Date(dto.eventEndAt) : null }
          : {}),
        ...(dto.isPublished ? { publishedAt: new Date() } : {}),
      },
    });
  }

  @Delete('posts/:id')
  @RequirePermissions('landing:manage')
  async deletePost(@Param('id') id: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await prisma.landingPost.update({ where: { id }, data: { deletedAt: new Date() } });
    return { id, deleted: true };
  }

  @Get('memories')
  @RequirePermissions('landing:manage')
  async listMemories() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.institutionalMemory.findMany({
      where: { deletedAt: null },
      orderBy: [{ year: 'desc' }, { sortOrder: 'asc' }],
    });
  }

  @Post('memories')
  @RequirePermissions('landing:manage')
  async createMemory(@Body() body: unknown) {
    const dto = parseWithZod(memorySchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.institutionalMemory.create({
      data: {
        year: dto.year,
        category: dto.category,
        promotionLabel: dto.promotionLabel ?? null,
        title: dto.title,
        description: dto.description ?? null,
        mediaFilesJson: dto.mediaFilesJson as TenantPrisma.InputJsonValue,
        isPublished: dto.isPublished,
        sortOrder: dto.sortOrder,
      },
    });
  }

  @Patch('memories/:id')
  @RequirePermissions('landing:manage')
  async updateMemory(@Param('id') id: string, @Body() body: unknown) {
    const dto = parseWithZod(memorySchema.partial(), body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.institutionalMemory.update({
      where: { id },
      data: {
        ...(dto.year !== undefined ? { year: dto.year } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.promotionLabel !== undefined ? { promotionLabel: dto.promotionLabel ?? null } : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description ?? null } : {}),
        ...(dto.mediaFilesJson !== undefined
          ? { mediaFilesJson: dto.mediaFilesJson as TenantPrisma.InputJsonValue }
          : {}),
        ...(dto.isPublished !== undefined ? { isPublished: dto.isPublished } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });
  }

  @Delete('memories/:id')
  @RequirePermissions('landing:manage')
  async deleteMemory(@Param('id') id: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await prisma.institutionalMemory.update({ where: { id }, data: { deletedAt: new Date() } });
    return { id, deleted: true };
  }

  @Get('documents')
  @RequirePermissions('landing:manage')
  async listDocuments() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.institutionalDocument.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
  }

  @Post('documents')
  @RequirePermissions('landing:manage')
  async createDocument(@Body() body: unknown) {
    const dto = parseWithZod(documentSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.institutionalDocument.create({ data: dto });
  }

  @Patch('documents/:id')
  @RequirePermissions('landing:manage')
  async updateDocument(@Param('id') id: string, @Body() body: unknown) {
    const dto = parseWithZod(documentSchema.partial(), body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.institutionalDocument.update({
      where: { id },
      data: {
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description ?? null } : {}),
        ...(dto.fileId !== undefined ? { fileId: dto.fileId } : {}),
        ...(dto.versionCode !== undefined ? { versionCode: dto.versionCode ?? null } : {}),
        ...(dto.validYear !== undefined ? { validYear: dto.validYear ?? null } : {}),
        ...(dto.isPublished !== undefined ? { isPublished: dto.isPublished } : {}),
      },
    });
  }

  @Delete('documents/:id')
  @RequirePermissions('landing:manage')
  async deleteDocument(@Param('id') id: string) {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    await prisma.institutionalDocument.update({ where: { id }, data: { deletedAt: new Date() } });
    return { id, deleted: true };
  }

  @Get('pqrs')
  @RequirePermissions('pqrs:read')
  async listPqrs() {
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.pqrsSubmission.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Patch('pqrs/:id')
  @RequirePermissions('pqrs:respond')
  async respondPqrs(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: TenantAccessJwtPayload,
  ) {
    const dto = parseWithZod(pqrsResponseSchema, body);
    const prisma = this.tenantContextStorage.getPrismaOrThrow();
    return prisma.pqrsSubmission.update({
      where: { id },
      data: {
        status: dto.status,
        assignedUserId: user.sub,
        ...(dto.responseText ? { responseText: dto.responseText, respondedAt: new Date() } : {}),
      },
    });
  }
}
