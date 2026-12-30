import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  academicGroupBulkDeleteSchema,
  academicGroupBulkGenerateSchema,
  academicGroupBulkUpdateSchema,
  academicGroupCloneYearSchema,
  academicGroupCreateSchema,
  academicGroupUpdateSchema,
  academicYearCreateSchema,
  academicYearUpdateSchema,
  areaCreateSchema,
  areaUpdateSchema,
  coordinatorAssignmentBatchSaveSchema,
  coordinatorCloneYearSchema,
  curriculumPlanCloneSchema,
  curriculumPlanCreateSchema,
  curriculumPlanUpdateSchema,
  gradeLevelCreateSchema,
  gradeLevelUpdateSchema,
  groupCatalogCreateSchema,
  groupCatalogUpdateSchema,
  shiftCreateSchema,
  shiftUpdateSchema,
  subjectCreateSchema,
  subjectUpdateSchema,
  teacherAssignmentBatchSaveSchema,
  teacherAssignmentCreateSchema,
  teacherAssignmentUpdateSchema,
  teacherProfileCreateSchema,
  teacherProfileUpdateSchema,
} from '@cincod/shared-validation';
import { parseWithZod } from '../../core/pipes/zod-validation.pipe';
import { TenantRequiredGuard } from '../../core/tenancy/tenant.decorators';
import type { AuthenticatedTenantRequest, TenantAccessJwtPayload } from '../rbac/auth.types';
import {
  CurrentUser,
  PermissionsGuard,
  RequirePermissions,
  TenantJwtAuthGuard,
} from '../rbac/guards';
import { AcademicService, type RequestAuditMeta } from './academic.service';

function extractMeta(req: AuthenticatedTenantRequest): RequestAuditMeta {
  return {
    ipAddress: req.ip,
    requestId: typeof req.id === 'string' ? req.id : undefined,
  };
}

@ApiTags('Estructura Académica y Carga Docente (Fase 4)')
@ApiBearerAuth()
@Controller('academic')
@UseGuards(TenantRequiredGuard, TenantJwtAuthGuard, PermissionsGuard)
export class AcademicController {
  constructor(private readonly academicService: AcademicService) {}

  @Get('summary')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Resumen de estructura académica y ocupación de cupos del año vigente' })
  getSummary(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.academicService.getSummary(actor);
  }

  @Get('campuses')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista sedes activas disponibles según alcance ABAC-04' })
  listCampuses(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.academicService.listCampusesForAcademic(actor);
  }

  // ---------------------------------------------------------------------------
  // AÑOS LECTIVOS (aca_anios_lectivos)
  // ---------------------------------------------------------------------------

  @Get('years')
  @RequirePermissions('academic:read')
  @ApiOperation({
    summary:
      'Lista años lectivos según alcance (ALL, ACTIVE/ENROLLMENT, INSCRIPTION, DIRECTORY, OPERATION)',
  })
  listYears(@Query('scope') scope?: string) {
    return this.academicService.listAcademicYears(scope);
  }

  @Get('years/readiness')
  @RequirePermissions('academic:read')
  @ApiOperation({
    summary:
      'Evalúa el estado de alistamiento de todas las variables requeridas para iniciar un año lectivo (por defecto el año En Inscripción o el Vigente)',
  })
  getYearReadiness(
    @Query('academicYearId') academicYearId: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.academicService.getAcademicYearReadiness(academicYearId, actor);
  }

  @Post('years')
  @RequirePermissions('academic:manage')
  @ApiOperation({
    summary:
      'Crea o apertura un año lectivo (si ya existe uno Vigente, apertura el siguiente en estado INSCRIPCION)',
  })
  createYear(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicYearCreateSchema, body);
    return this.academicService.createAcademicYear(dto, actor, extractMeta(req));
  }

  @Patch('years/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza un año lectivo y sincroniza su estado de ciclo de vida' })
  updateYear(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicYearUpdateSchema, body);
    return this.academicService.updateAcademicYear(id, dto, actor, extractMeta(req));
  }

  @Post('years/:id/set-inscription')
  @RequirePermissions('academic:manage')
  @ApiOperation({
    summary: 'Habilita un año lectivo futuro como año en estado INSCRIPCION sin alterar el Vigente',
  })
  setInscriptionYear(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.setAcademicYearInscription(id, actor, extractMeta(req));
  }

  @Post('years/:id/set-current')
  @RequirePermissions('academic:manage')
  @ApiOperation({
    summary:
      'Designa atómicamente un año lectivo como VIGENTE y transiciona el vigente anterior a FINALIZADO',
  })
  setCurrentYear(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.setCurrentAcademicYear(id, actor, extractMeta(req));
  }

  @Post('years/:id/finalize')
  @RequirePermissions('academic:manage')
  @ApiOperation({
    summary:
      'Finaliza el año lectivo VIGENTE actual y promueve automáticamente el año EN INSCRIPCIÓN a VIGENTE (exige tener aperturado el año siguiente)',
  })
  finalizeYear(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.finalizeAcademicYear(id, actor, extractMeta(req));
  }

  @Delete('years/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Archiva un año lectivo sin grupos ni matrículas' })
  deleteYear(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteAcademicYear(id, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // JORNADAS (aca_jornadas)
  // ---------------------------------------------------------------------------

  @Get('shifts')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista las jornadas escolares (compatibles SIMAT)' })
  listShifts(@Query('onlyActive') onlyActive?: string) {
    return this.academicService.listShifts(onlyActive === 'true');
  }

  @Post('shifts')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Crea una jornada escolar' })
  createShift(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(shiftCreateSchema, body);
    return this.academicService.createShift(dto, actor, extractMeta(req));
  }

  @Patch('shifts/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza una jornada escolar' })
  updateShift(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(shiftUpdateSchema, body);
    return this.academicService.updateShift(id, dto, actor, extractMeta(req));
  }

  @Delete('shifts/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Elimina una jornada sin grupos asociados' })
  deleteShift(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteShift(id, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // GRADOS / CLEI (aca_grados)
  // ---------------------------------------------------------------------------

  @Get('grades')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista grados educativos y ciclos CLEI (compatibles SIMAT)' })
  listGrades(@Query('onlyActive') onlyActive?: string) {
    return this.academicService.listGrades(onlyActive === 'true');
  }

  @Post('grades')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Crea un grado o ciclo CLEI' })
  createGrade(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(gradeLevelCreateSchema, body);
    return this.academicService.createGrade(dto, actor, extractMeta(req));
  }

  @Patch('grades/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza un grado o ciclo CLEI' })
  updateGrade(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(gradeLevelUpdateSchema, body);
    return this.academicService.updateGrade(id, dto, actor, extractMeta(req));
  }

  @Delete('grades/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Archiva un grado sin grupos ni mallas asociadas' })
  deleteGrade(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteGrade(id, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // CATÁLOGO MAESTRO DE GRUPOS (aca_catalogo_grupos)
  // ---------------------------------------------------------------------------

  @Get('group-catalog')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista el catálogo maestro de códigos/nombres de grupos (con estado activo/inactivo)' })
  listGroupCatalog(@Query('onlyActive') onlyActive?: string) {
    return this.academicService.listGroupCatalog(onlyActive === 'true');
  }

  @Post('group-catalog')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Crea un grupo base en el catálogo maestro (ej. A, B, 01, 02)' })
  createGroupCatalog(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(groupCatalogCreateSchema, body);
    return this.academicService.createGroupCatalog(dto, actor, extractMeta(req));
  }

  @Patch('group-catalog/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza un grupo base del catálogo maestro (incluyendo estado Activo/Inactivo)' })
  updateGroupCatalog(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(groupCatalogUpdateSchema, body);
    return this.academicService.updateGroupCatalog(id, dto, actor, extractMeta(req));
  }

  @Delete('group-catalog/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Elimina un grupo del catálogo maestro si no está asociado a grupos ofertados' })
  deleteGroupCatalog(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteGroupCatalog(id, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // GRUPOS ACADÉMICOS Y CUPOS (aca_grupos — gestión individual y masiva por año)
  // ---------------------------------------------------------------------------

  @Get('offer-stats')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Indicadores consolidados de oferta, matriculados e inscritos por grado y grupo' })
  getOfferStats(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('onlyActive') onlyActive: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.academicService.getOfferStats(
      {
        academicYearId,
        campusId,
        shiftId,
        gradeLevelId,
        onlyActive: onlyActive === undefined ? true : onlyActive === 'true',
      },
      actor,
    );
  }

  @Get('groups')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista grupos académicos con ocupación, inscritos y cupos disponibles' })
  listGroups(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('onlyActive') onlyActive: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.academicService.listGroups(
      {
        academicYearId,
        campusId,
        shiftId,
        gradeLevelId,
        onlyActive: onlyActive === 'true',
      },
      actor,
    );
  }

  @Post('groups/bulk-generate')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Genera masivamente grupos por matriz Sedes × Jornadas × Grados × Códigos para un año lectivo' })
  bulkGenerateGroups(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicGroupBulkGenerateSchema, body);
    return this.academicService.bulkGenerateGroups(dto, actor, extractMeta(req));
  }

  @Post('groups/clone-year')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Clona la oferta de grupos (sedes, jornadas, grados, cupos y opcionalmente directores) desde otro año lectivo' })
  cloneGroupsFromYear(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicGroupCloneYearSchema, body);
    return this.academicService.cloneGroupsFromYear(dto, actor, extractMeta(req));
  }

  @Patch('groups/bulk-update')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza masivamente cupos (FOR UPDATE) y directores de grupo en un lote atómico' })
  bulkUpdateGroups(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicGroupBulkUpdateSchema, body);
    return this.academicService.bulkUpdateGroups(dto, actor, extractMeta(req));
  }

  @Post('groups/bulk-delete')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Elimina en lote únicamente los grupos que no tengan estudiantes ni historial de asistencia' })
  bulkDeleteGroups(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicGroupBulkDeleteSchema, body);
    return this.academicService.bulkDeleteGroups(dto, actor, extractMeta(req));
  }

  @Post('groups')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Crea un grupo académico vinculado a año, sede, jornada y grado' })
  createGroup(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicGroupCreateSchema, body);
    return this.academicService.createGroup(dto, actor, extractMeta(req));
  }

  @Patch('groups/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza un grupo académico (valida cupo con SELECT ... FOR UPDATE)' })
  updateGroup(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(academicGroupUpdateSchema, body);
    return this.academicService.updateGroup(id, dto, actor, extractMeta(req));
  }

  @Post('groups/:id/recalculate-capacity')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Recalcula atómicamente enrolled_count desde est_matriculas bajo FOR UPDATE' })
  recalculateGroupCapacity(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.recalculateGroupCapacity(id, actor, extractMeta(req));
  }

  @Delete('groups/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Archiva un grupo académico sin matrículas' })
  deleteGroup(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteGroup(id, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // ÁREAS, ASIGNATURAS Y MALLA CURRICULAR
  // ---------------------------------------------------------------------------

  @Get('areas')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista áreas académicas obligatorias y optativas' })
  listAreas() {
    return this.academicService.listAreas();
  }

  @Post('areas')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Crea un área académica' })
  createArea(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(areaCreateSchema, body);
    return this.academicService.createArea(dto, actor, extractMeta(req));
  }

  @Patch('areas/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza un área académica' })
  updateArea(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(areaUpdateSchema, body);
    return this.academicService.updateArea(id, dto, actor, extractMeta(req));
  }

  @Delete('areas/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Archiva un área sin asignaturas activas' })
  deleteArea(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteArea(id, actor, extractMeta(req));
  }

  @Get('subjects')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista asignaturas filtrables por área' })
  listSubjects(@Query('areaId') areaId: string | undefined) {
    return this.academicService.listSubjects(areaId);
  }

  @Post('subjects')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Crea una asignatura vinculada a un área' })
  createSubject(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(subjectCreateSchema, body);
    return this.academicService.createSubject(dto, actor, extractMeta(req));
  }

  @Patch('subjects/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza una asignatura' })
  updateSubject(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(subjectUpdateSchema, body);
    return this.academicService.updateSubject(id, dto, actor, extractMeta(req));
  }

  @Delete('subjects/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Archiva una asignatura sin mallas ni carga activa' })
  deleteSubject(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteSubject(id, actor, extractMeta(req));
  }

  @Get('curriculum-plans')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista la malla curricular por año lectivo y grado' })
  listCurriculumPlans(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
  ) {
    return this.academicService.listCurriculumPlans({ academicYearId, gradeLevelId });
  }

  @Post('curriculum-plans')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Agrega una asignatura a la malla curricular de un grado/año' })
  createCurriculumPlan(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(curriculumPlanCreateSchema, body);
    return this.academicService.createCurriculumPlan(dto, actor, extractMeta(req));
  }

  @Patch('curriculum-plans/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Actualiza horas semanales o porcentaje de área en la malla' })
  updateCurriculumPlan(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(curriculumPlanUpdateSchema, body);
    return this.academicService.updateCurriculumPlan(id, dto, actor, extractMeta(req));
  }

  @Delete('curriculum-plans/:id')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Elimina una asignatura de la malla curricular' })
  deleteCurriculumPlan(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteCurriculumPlan(id, actor, extractMeta(req));
  }

  @Post('curriculum-plans/clone')
  @RequirePermissions('academic:manage')
  @ApiOperation({ summary: 'Clona la malla curricular desde un año lectivo hacia otro' })
  cloneCurriculumPlans(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(curriculumPlanCloneSchema, body);
    return this.academicService.cloneCurriculumPlans(dto, actor, extractMeta(req));
  }

  // ---------------------------------------------------------------------------
  // DOCENTES (aca_docentes) Y CARGA DOCENTE (aca_carga_docente)
  // ---------------------------------------------------------------------------

  @Get('teachers')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista la planta docente con total de horas semanales y direcciones de grupo' })
  listTeachers() {
    return this.academicService.listTeachers();
  }

  @Get('teacher-candidates')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Lista usuarios activos sin perfil docente aún registrado' })
  listTeacherCandidates() {
    return this.academicService.listTeacherCandidateUsers();
  }

  @Post('teachers')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Registra un usuario en la planta docente (aca_docentes)' })
  createTeacher(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teacherProfileCreateSchema, body);
    return this.academicService.createTeacherProfile(dto, actor, extractMeta(req));
  }

  @Patch('teachers/:id')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Actualiza información de perfil docente' })
  updateTeacher(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teacherProfileUpdateSchema, body);
    return this.academicService.updateTeacherProfile(id, dto, actor, extractMeta(req));
  }

  @Delete('teachers/:id')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Archiva un docente sin carga académica activa' })
  deleteTeacher(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteTeacherProfile(id, actor, extractMeta(req));
  }

  @Get('teacher-assignments')
  @RequirePermissions('academic:read')
  @ApiOperation({ summary: 'Lista asignaciones de carga docente por año, docente o grupo' })
  listTeacherAssignments(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('teacherId') teacherId: string | undefined,
    @Query('academicGroupId') academicGroupId: string | undefined,
    @Query('subjectId') subjectId: string | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.academicService.listTeacherAssignments(
      { academicYearId, teacherId, academicGroupId, subjectId },
      actor,
    );
  }

  @Post('teacher-assignments')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Asigna una asignatura y grupo a un docente y dispara alerta SSE' })
  createTeacherAssignment(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teacherAssignmentCreateSchema, body);
    return this.academicService.createTeacherAssignment(dto, actor, extractMeta(req));
  }

  @Post('teacher-assignments/batch')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({
    summary:
      'Asigna, reasigna (cambio de docente) o desasigna múltiples asignaturas y directores de grupo en una transacción atómica',
  })
  batchSaveTeacherAssignments(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teacherAssignmentBatchSaveSchema, body);
    return this.academicService.batchSaveTeacherAssignments(dto, actor, extractMeta(req));
  }

  @Patch('teacher-assignments/:id')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Actualiza horas semanales o estado de una carga docente' })
  updateTeacherAssignment(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(teacherAssignmentUpdateSchema, body);
    return this.academicService.updateTeacherAssignment(id, dto, actor, extractMeta(req));
  }

  @Delete('teacher-assignments/:id')
  @RequirePermissions('teacher_load:manage')
  @ApiOperation({ summary: 'Elimina una asignación de carga docente' })
  deleteTeacherAssignment(
    @Param('id') id: string,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    return this.academicService.deleteTeacherAssignment(id, actor, extractMeta(req));
  }

  @Get('my-load')
  @ApiOperation({ summary: 'Retorna la carga académica del docente autenticado (ABAC-01)' })
  getMyTeacherLoad(@CurrentUser() actor: TenantAccessJwtPayload) {
    return this.academicService.getMyTeacherLoad(actor);
  }

  // ---------------------------------------------------------------------------
  // ASIGNACIÓN ANUAL DE COORDINADORES POR GRUPO (aca_asignacion_coordinadores)
  // ---------------------------------------------------------------------------

  @Get('coordinators/board')
  @RequirePermissions('academic:read')
  @ApiOperation({
    summary:
      'Retorna el tablero anual de asignación de coordinadores por grupo (Académico, Convivencia, General) y resumen consolidado',
  })
  getCoordinatorsBoard(
    @Query('academicYearId') academicYearId: string | undefined,
    @Query('campusId') campusId: string | undefined,
    @Query('shiftId') shiftId: string | undefined,
    @Query('educationLevel') educationLevel: string | undefined,
    @Query('gradeLevelId') gradeLevelId: string | undefined,
    @Query('coordinatorType') coordinatorType: 'ACADEMIC' | 'DISCIPLINE' | 'GENERAL' | undefined,
    @CurrentUser() actor: TenantAccessJwtPayload,
  ) {
    return this.academicService.getCoordinatorsBoard(
      { academicYearId, campusId, shiftId, educationLevel, gradeLevelId, coordinatorType },
      actor,
    );
  }

  @Post('coordinators/batch')
  @RequirePermissions('academic:manage')
  @ApiOperation({
    summary:
      'Guarda atómicamente en lote las asignaciones de coordinadores por grupo para un año lectivo (bloqueado en FINALIZADO)',
  })
  batchSaveGroupCoordinators(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(coordinatorAssignmentBatchSaveSchema, body);
    return this.academicService.batchSaveGroupCoordinators(dto, actor, extractMeta(req));
  }

  @Post('coordinators/clone-year')
  @RequirePermissions('academic:manage')
  @ApiOperation({
    summary:
      'Copia asignaciones de coordinadores desde un año lectivo origen hacia grupos equivalentes del año destino',
  })
  cloneCoordinatorsFromYear(
    @Body() body: unknown,
    @CurrentUser() actor: TenantAccessJwtPayload,
    @Req() req: AuthenticatedTenantRequest,
  ) {
    const dto = parseWithZod(coordinatorCloneYearSchema, body);
    return this.academicService.cloneCoordinatorsFromYear(dto, actor, extractMeta(req));
  }
}
