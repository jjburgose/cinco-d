import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCode } from '@cincod/shared-types';
import {
  questionBankItemCreateSchema,
  questionBankItemUpdateSchema,
} from '@cincod/shared-validation';
import { DomainException } from '../../core/exceptions/domain.exception';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  ModuleEnabledGuard,
  PermissionsGuard,
  RequireModule,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { QuestionBankService } from './question-bank.service';

function extractMeta(req: AuthenticatedTenantRequest) {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Banco de Preguntas (Fase 5C-2)')
@ApiBearerAuth()
@Controller('question-bank')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, ModuleEnabledGuard, PermissionsGuard)
@RequireModule('grades_5d')
export class QuestionBankController {
  constructor(private readonly questionBankService: QuestionBankService) {}

  @Get()
  @RequirePermissions('assessments:read')
  @ApiOperation({ summary: 'Lista preguntas del banco filtradas por asignatura, grado, desempeño y dificultad' })
  list(
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Query('subjectId') subjectId?: string,
    @Query('gradeLevelId') gradeLevelId?: string,
    @Query('learningPerformanceId') learningPerformanceId?: string,
    @Query('questionType') questionType?: string,
    @Query('difficulty') difficulty?: string,
    @Query('scope') scope?: string,
    @Query('search') search?: string,
  ) {
    return this.questionBankService.listQuestions(
      { subjectId, gradeLevelId, learningPerformanceId, questionType, difficulty, scope, search },
      actor,
    );
  }

  @Post()
  @RequirePermissions('question_bank:manage')
  @ApiOperation({ summary: 'Agrega una nueva pregunta al banco (personal o institucional)' })
  create(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(questionBankItemCreateSchema, body);
    return this.questionBankService.createQuestion(dto, actor, extractMeta(req));
  }

  @Patch(':id')
  @RequirePermissions('question_bank:manage')
  @ApiOperation({ summary: 'Actualiza una pregunta del banco' })
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(questionBankItemUpdateSchema, body);
    return this.questionBankService.updateQuestion(id, dto, actor, extractMeta(req));
  }

  @Post(':id/duplicate')
  @RequirePermissions('question_bank:manage')
  @ApiOperation({ summary: 'Duplica en 1 clic una pregunta existente del banco' })
  duplicate(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.questionBankService.duplicateQuestion(id, actor, extractMeta(req));
  }

  @Delete(':id')
  @RequirePermissions('question_bank:manage')
  @ApiOperation({ summary: 'Elimina (soft-delete) una pregunta del banco' })
  remove(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.questionBankService.deleteQuestion(id, actor, extractMeta(req));
  }

  @Post('upload-image')
  @RequirePermissions('question_bank:manage')
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Sube una imagen ilustrativa (PNG/JPEG/WEBP) para una pregunta' })
  uploadImage(
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string } | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    if (!file) {
      throw new DomainException(
        ErrorCode.VALIDATION_ERROR,
        'Debe seleccionar una imagen PNG, JPEG o WEBP.',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.questionBankService.uploadQuestionImage(file, actor);
  }
}
