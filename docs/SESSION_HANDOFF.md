# SESSION HANDOFF — CINCO D (5D)

> **Última actualización:** 2026-12-19 (cierre de sesión)  
> **Rama Git:** `main` (repositorio remoto `https://github.com/jjburgose/cinco-d.git`, formato `object-format=sha256`)  
> **Estado Git:** Commits locales en `main` listos para revisión/sincronización (`origin/main` sin push hasta autorización explícita del usuario) cubriendo **Fases 1–5 + Consola SuperAdmin SaaS + Módulo `admissions`, Oferta Masiva por Año, Configuración Global Institucional, `SearchableSelect`, Ordenamiento SIMAT Ascendente, Nombre de Grupo Opcional y Eliminación Individual/Masiva por Checkboxes**.

---

## 1. Estado General

- **Fases completadas:** **Fase 1, Fase 2, Fase 3, Fase 4 y Fase 5 de 9 + Consola SuperAdmin SaaS Completa** (100% funcionales, compiladas y verificadas en vivo contra MariaDB 11).
- **Fase actual lista para iniciar:** **Fase 6 de 9 — Paquetes de Plantillas Documentales (HTML/CSS → PDF + QR)**.
- **Avance estimado global del proyecto:** **~64%** (5 de 9 fases + Plano de Control SuperAdmin completo; ver [phase-action-plan.md](architecture/phase-action-plan.md)).

| Fase | Estado | Resumen |
| :--- | :--- | :--- |
| Fase 1 — Arquitectura y Modelado | Completada | Monorepo, ER, `schema.prisma` master/tenant, RBAC/ABAC, contratos REST. |
| Fase 2 — Infraestructura Multi-Tenant | Completada | `pnpm` + Turborepo, Apache 2.4 prod, Dual Prisma LRU, scripts CLI y presets. |
| Fase 3 — Auth, RBAC, White-Label, Landing, UX y SuperAdmin SaaS | Completada | Login dual Argon2id/OTP, registro configurable, White-Label, landing modular, SSE, `DataTable`, Institución + Sedes (`aca_sedes`) y Plano de Control SuperAdmin completo. |
| Fase 4 — Estructura Académica y Matrículas (SIMAT/SIMPADE) | Completada | Años lectivos, jornadas, grados/CLEI, grupos con control transaccional `SELECT ... FOR UPDATE`, áreas/asignaturas/malla curricular, planta y carga docente (`ABAC-01`), ficha integral SIMAT/Decreto 1421, acudientes, traslados atómicos, retiros SIMPADE, perfil preventivo cifrado AES-256-GCM (`aud_datos_sensibles`) y Dashboard ejecutivo `/admin`. |
| **Fase 5 — Motor 5D y Asistencia** | **Completada** | Escala parametrizable (`eva_escalas_5d`), niveles de desempeño sin solapamiento (`eva_desempenos_5d`), componentes ponderados (`eva_componentes_5d`), periodos con generación automática y ventanas temporales (`eva_periodos`), logros (`eva_logros`), actividades (`eva_actividades`), notas ponderadas, nivelaciones de periodo y fin de año (`eva_notas_actividades`, `eva_calificaciones_periodo`, `eva_calificaciones_finales`), análisis de promoción por áreas y control de asistencia (`asi_asistencias`) con alertas SSE SIMPADE y cumplimiento estricto de `ABAC-01`, `ABAC-02`, `ABAC-03`, `ABAC-04` y `ABAC-08` en `/admin` y `/docente`. |
| **Fase 6 — Plantillas Documentales PDF + QR** | **Siguiente** | Motor HTML/CSS → PDF respetando `ten_plantillas_habilitadas`, escudo, paleta CSS y firmas digitales para Boletines, Certificados con QR (`/api/public/verify-document/:code`) y Listas/Planillas. |
| Fases 7 a 9 | Pendientes | Convivencia/PIAR/SIMAT/SIMPADE/Familias → Finanzas/Horarios/Admisiones → Calidad y despliegue. |

---

## 2. Lo que se completó en la Fase 5 de 9

### `packages/shared-types` & `packages/shared-validation`
- Catálogos compartidos: `GRADING_MODEL_TYPES`, `ROUNDING_MODES`, `ACADEMIC_PERIOD_STATUSES` y `ATTENDANCE_STATUSES`.
- Esquemas Zod completos en español para: Escalas 5D (`eva_escalas_5d`), Niveles de Desempeño (`eva_desempenos_5d`), Componentes 5D (`eva_componentes_5d`), Periodos Académicos y generación automática (`eva_periodos`), Logros (`eva_logros`), Actividades Evaluativas (`eva_actividades`), Notas por actividad (`eva_notas_actividades`), Planilla completa de periodo (`eva_calificaciones_periodo`), Nivelación final anual (`eva_calificaciones_finales`) y Control de Asistencia/Excusas (`asi_asistencias`).
- Compilados correctamente con `pnpm --filter @cincod/shared-types --filter @cincod/shared-validation run build`.

### `apps/backend` (NestJS 11 — Puerto `4100`, `/api`, Swagger `/api/docs`)
- **Políticas ABAC centralizadas (`src/modules/rbac/abac.service.ts`):**
  - `ABAC-01` (`403 FORBIDDEN_TEACHER_LOAD`): valida carga docente activa (`aca_carga_docente`) en planillas, actividades, logros y asistencia por clase, así como dirección de grupo (`aca_grupos.homeroom_teacher_id`) para asistencia diaria general.
  - `ABAC-02` (`423 PERIOD_ENTRY_WINDOW_CLOSED`): bloquea escritura docente cuando `eva_periodos.status != OPEN` o `NOW()` está fuera de `[grade_entry_opens_at, grade_entry_closes_at]`.
  - `ABAC-03` (`423 GRADE_PERIOD_CLOSED`): impide mutaciones en periodos `CLOSED` o calificaciones `is_locked = true` salvo permiso `grades:modify_closed` + justificación obligatoria `closedModifyReason` (≥ 15 caracteres), registrando auditoría `GRADE_MODIFIED_IN_CLOSED_PERIOD` en `aud_eventos` y alerta SSE a Rectoría/Admin.
  - `ABAC-04` (`403 FORBIDDEN_CAMPUS_SCOPE`) y `ABAC-08` (`403 MODULE_DISABLED` vía `ModuleEnabledGuard` con `@RequireModule('grades_5d')` y `@RequireModule('attendance')`).
- **Módulo Motor 5D (`src/modules/grading-5d/`):**
  - `grading-5d.math.ts`: redondeo parametrizable (`HALF_UP`, `TRUNCATE`, `CEIL` con 0–2 decimales), ponderación por `eva_componentes_5d` y `eva_actividades`, cálculo de nivelaciones (`max(numeric, recovery)`), resolución de `eva_desempenos_5d` y definitivas anuales.
  - `Grading5dController` & `Grading5dService` (`/api/grading`):
    - `GET /workspace`, CRUD `/scales` + `POST /scales/:id/activate`, CRUD `/performance-levels` (validación anti-solapamiento `409`), CRUD `/components` (tope 100%).
    - CRUD `/periods`, `POST /periods/generate`, `PATCH /periods/:id/status` (apertura con alerta SSE a docentes; cierre con bloqueo masivo `isLocked = true` y recálculo automático de `eva_calificaciones_finales`).
    - CRUD `/indicators` (`eva_logros`), CRUD `/activities` (`eva_actividades`).
    - `GET/PUT /sheet`, `PUT /activity-scores`, `GET /consolidated` (incluye ponderación por áreas de `aca_mallas_curriculares` y estado de promoción según `maxFailedAreasToPromote`), `POST /consolidated/:academicGroupId/recalculate` y `PUT /final-grades/recovery`.
- **Módulo Control de Asistencia (`src/modules/attendance/`):**
  - `AttendanceController` & `AttendanceService` (`/api/attendance`):
    - `GET /workspace`, `GET/PUT /sheet` (toma diaria o por asignatura sin duplicados UTC), sincronización automática de `absencesCount` en `eva_calificaciones_periodo`, alertas tempranas SSE SIMPADE al superar ≥ 3 faltas en el periodo, `GET /records`, `PATCH /records/:id` (excusas con re-sincronización de faltas) y `GET /summary`.

### `scripts/lib/default-rbac.ts`, `scripts/provision-tenant.ts` y `scripts/migrate-all-tenants.ts`
- Extraída la matriz RBAC oficial a `scripts/lib/default-rbac.ts` (incluyendo `DISCIPLINE_COORDINATOR`, `TEACHER`, `ACADEMIC_COORDINATOR`, `SECRETARY`, `COUNSELOR`, `FINANCE_MANAGER`, `STUDENT`, `GUARDIAN`, `ASPIRANT`).
- `scripts/migrate-all-tenants.ts` ahora sincroniza idempotentemente los permisos RBAC oficiales sobre todos los colegios activos (ejecutado con éxito sobre `db_cincod_demo`).
- `scripts/provision-tenant.ts` siembra automáticamente los periodos iniciales del año lectivo vigente para nuevos colegios.

### `apps/frontend` (Next.js App Router — Puerto `3100`)
- Nuevos componentes modulares bajo `src/components/grading/` cumpliendo 100% `docs/architecture/ui-ux-standards.md` (`FormTabs` con patrón `LIST`/`FORM`, `FormField` + `extractFieldErrors`, `ToastProvider`, `DataTable` con imprimir/Excel `.xlsx`, `lucide-react` y `NotificationBell` SSE):
  - `grading-scale-manager.tsx`: **Escala y Componentes 5D** en `/admin`.
  - `grading-periods-manager.tsx`: **Periodos y Ventanas ABAC** en `/admin` (con generación automática, apertura/cierre e indicador en vivo ABAC-02/ABAC-03).
  - `gradebook-manager.tsx`: **Planillas 5D, Actividades, Logros y Consolidado Anual** reutilizable en `/admin` (`roleMode="ADMIN"`) y `/docente` (`roleMode="TEACHER"`), con modo digitación + vista `DataTable` imprimible/Excel `.xlsx`, panel auditado `ABAC-03` y nivelación anual.
  - `attendance-manager.tsx`: **Control de Asistencia** (Toma de Lista, Historial/Excusas y Resumen/Alertas SIMPADE en `DataTable`) reutilizable en `/admin` y `/docente`.
- Actualizado `/admin` (`src/app/(admin)/admin/page.tsx`) con entradas directas en el acordeón **Gestión Académica 5D** y deep-linking SSE.
- Actualizado `/docente` (`src/app/(teacher)/docente/page.tsx`) habilitando **Planillas 5D por Periodo**, **Control de Asistencia**, botones de acceso directo desde cada fila de carga académica y navegación desde notificaciones SSE.

### Pruebas ejecutadas y aprobadas
- `pnpm -r run typecheck`: **0 errores** en los 5 proyectos del workspace.
- `pnpm --filter @cincod/backend run build`: compilación NestJS limpia (0 errores).
- `scripts/migrate-all-tenants.ts --version=phase5-rbac-sync`: `SUCCESS (1/1)` sobre `db_cincod_demo`.
- Suite E2E real contra MariaDB 11 (`db_cincod` + `db_cincod_demo`) ejecutada y aprobada (**9/9**):
  - Auth OTP `SCHOOL_ADMIN` y `TEACHER`, validación anti-solapamiento `409` y tope 100% componentes `400`, generación automática de periodos, `ABAC-01` (`403 FORBIDDEN_TEACHER_LOAD` en notas y asistencia diaria), `ABAC-02` (`423 PERIOD_ENTRY_WINDOW_CLOSED` en `UPCOMING` y ventana vencida), motor ponderado 5D + nivelación de periodo + logros, cierre de periodo + `ABAC-03` (`423 GRADE_PERIOD_CLOSED` para docente y motivo corto, `200 OK` auditado en `aud_eventos` con motivo ≥ 15 chars), consolidado anual con promoción por áreas + nivelación fin de año, asistencia con sincronización `absencesCount`, alerta SIMPADE, excusas y `ABAC-08` (`403 MODULE_DISABLED`).

---

## 2.5 Actualización Transversal: Inscripciones (`admissions`), Matrícula Directa, Oferta Masiva y Visor Ficha PDF

- **Módulo `admissions` gobernado por SuperAdmin (`ABAC-08`):** `AdmissionsController` (`/api/admissions/inscriptions`) protegido con `@RequireModule('admissions')`. Matrículas, Estudiantes y Acudientes son core: los colegios sin `admissions` matriculan directamente sin inscripción previa y el menú **Inscripciones** se oculta automáticamente.
- **Oferta Masiva por Año Lectivo (`Año → Sede → Jornada → Grado → Grupo`):** `POST /api/academic/groups/bulk-generate`, `POST /api/academic/groups/clone-year`, `PATCH /api/academic/groups/bulk-update` (`FOR UPDATE`), `POST /api/academic/groups/bulk-delete` y `GET /api/academic/offer-stats`. Eliminación permitida solo con 0 estudiantes registrados (`409` y candado en UI en caso contrario).
- **Regla estricta de único acudiente principal + actualización rápida de contacto/residencia:** primer acudiente auto-principal, `PATCH /api/students/:id/guardians/:guardianId/primary`, rechazo al desmarcar único principal (`400`), auto-promoción al desvincular principal y `updateContact` inline al vincular/reconciliar.
- **Flujos paso a paso en `/admin`:** Asistente de 3 pasos para **Inscripciones** (`INSCRITO`, sin descontar cupo final) y asistente de 3 pasos para **Matrículas** (directa o formalización `INSCRITO → MATRICULADO` bajo `FOR UPDATE`, alerta no bloqueante si falta acudiente principal + filtro `Solo sin acudiente`), con botón **"Imprimir Ficha de Matrícula (PDF)"** y visor preliminar modal listo para conectar al motor PDF de la Fase 6.
- **Registro Público (`/registro`) y Reconciliación Ley 1581:** `GET /api/public/offer` (solo oferta estructural no sensible), captura de datos básicos según perfil (`ASPIRANT`/`STUDENT` con acudiente opcional o `GUARDIAN` con estudiante a cargo) y vista previa de reconciliación con diff de dirección/teléfono/correo en `/admin` antes de aprobar sin duplicados.
- **Configuración Global de la Institución (`GET/PATCH /api/admin/institutional-settings`):** panel dedicado en `/admin` (`Configuración → Configuración Global`) administrando 15 variables operativas persistidas en `cfg_institucion.normative_rules_json`, incluyendo `enforceGroupCapacity` (`false` por defecto: advertencia visual no bloqueante en sobrecupo), `requirePrimaryGuardianOnEnrollment`, `allowDirectEnrollmentWithoutInscription`, `requireGroupOnInscription`, `defaultGroupCapacity`, `allowGuardianContactAutoUpdateOnApproval`, `simatInteroperability`, `simpadeInteroperability`, `autoSyncAttendanceToGradebook`, `attendanceAlertThreshold`, `attendanceHighRiskAbsences`, `attendanceMinRatePct`, `closedPeriodJustificationMinLength`, `enrollmentCodePrefix` e `inscriptionCodePrefix`.
- **Búsqueda interna en todos los selects (`SearchableSelect`):** componente reutilizable con búsqueda insensible a tildes, navegación por teclado, soporte modo oscuro y portal flotante aplicado a los **131 selects en 18 archivos** del frontend (`0` `<select>` nativos restantes).
- **UX refinada en Inscripciones y Matrículas:** retiradas las tarjetas de estadísticas superiores, separado el selector de **Grupo** en su propio `SearchableSelect`, y listado clicable de todos los grupos y cupos en la parte inferior al elegir el grado (sincronizado con el selector y mostrando advertencia no bloqueante cuando el cupo está lleno).
- **Ordenamiento canónico ascendente por código SIMAT en toda la plataforma (`3a3917c`):**
  - Helpers compartidos `parseSimatNumericOrder`, `compareSimatShifts`, `compareSimatGrades` y `compareSimatGroups` en `packages/shared-validation/src/index.ts`, manejando códigos negativos (`-2 < -1 < 00 < 01 < ... < 11 < 21..26`) y jornadas (`1 UNICA → 2 MAÑANA → 3 TARDE → 4 NOCTURNA → 5 FIN DE SEMANA`).
  - Aplicado en todos los endpoints del backend (`academic.service.ts`, `public-portal.controller.ts`, `grading-5d.service.ts`, `attendance.service.ts`, `enrollments.service.ts`, `school-dashboard.service.ts`) — incluyendo `shift.simatCode` y `gradeLevel.simatGradeCode` — y en todos los selects, tablas e indicadores del frontend.
- **Nombre de grupo opcional y formateo condicional (`39dfe19`):**
  - `AcademicGroup.name` pasó a `String? @db.VarChar(80)` en `apps/backend/prisma/tenant/schema.prisma`, opcional/nullable en Zod (`academicGroupCreateSchema` / `academicGroupUpdateSchema`) y en el formulario de **Grupos y Cupos**.
  - Ejecutado `ALTER TABLE aca_grupos MODIFY COLUMN name VARCHAR(80) NULL` y `UPDATE aca_grupos SET name = NULL` en `db_cincod_demo` (72/72 grupos limpiados) y regenerado `@prisma/client-tenant`.
  - Helpers `formatAcademicGroupShortLabel` y `formatAcademicGroupLabel` aplicados en todo el backend (mensajes, alertas, dashboard) y frontend (tablas, selects, tarjetas, planillas 5D, asistencia, docente y ficha de matrícula) mostrando el nombre del grupo **solo cuando tiene valor**.
- **Selección por checkboxes y eliminación individual/masiva validada en Grupos y Cupos (`6e229d4` y `062efd4`):**
  - `DataTable` extendido con `headerRender`, `topBanner` y `getRowClassName`.
  - Columna de checkboxes en el listado principal de **Grupos y Cupos** (checkbox maestro `indeterminate` por página + enlace para seleccionar todos los eliminables del filtro actual + barra contextual roja + modal de confirmación para eliminación individual y masiva).
  - Validaciones transaccionales bajo `SELECT ... FOR UPDATE` y `ABAC-04` bloqueando eliminación si existen **estudiantes registrados**, **registros de asistencia** o **cargas docentes activas**, exponiendo `canDelete` y `deleteBlockReason` por grupo y ampliando `POST /api/academic/groups/bulk-delete` hasta `500` grupos por lote (`{ deletedCount, blockedCount, deletedIds, skipped }`).
  - Eliminado el bloque redundante *Consolidado de Matriculados e Inscritos por Grado* en **Grupos y Cupos** (`062efd4`).
- **Commits locales de la sesión (pendientes de push a `origin/main` cuando el usuario autorice):**
  - `44dfd4e` — Backend oferta masiva, módulo `admissions` (`ABAC-08`), acudiente principal único y reconciliación pública.
  - `ce10f68` — Frontend planificador masivo, asistentes 3 pasos de Inscripciones/Matrículas, visor Ficha PDF y `/registro`.
  - `bb1c145` — `SearchableSelect` global, panel Configuración Global (15 variables) y UX de grupos/cupos.
  - `3a3917c` — Ordenamiento numérico SIMAT ascendente en jornadas, grados y grupos en toda la plataforma.
  - `39dfe19` — `aca_grupos.name` opcional/nullable, limpieza en BD local y etiquetas condicionales.
  - `6e229d4` — Checkboxes de selección, modal de confirmación y validaciones transaccionales de borrado individual/masivo.
  - `062efd4` — Retiro del panel redundante de indicadores por grado en Grupos y Cupos.
- **Verificación:** `pnpm -r run typecheck` (0 errores), `nest build` (0 errores), suites E2E en vivo contra MariaDB 11 (`db_cincod` + `db_cincod_demo`) aprobadas para admisiones (9/9), configuración global (5/5), ordenamiento SIMAT (8/8), nombre de grupo opcional (8/8) y eliminación individual/masiva con bloqueos `409` (6/6).

---

## 3. Estado de Base de Datos y Multi-Tenancy

- **BD Maestra:** `db_cincod` (MariaDB 11 en `localhost:3306`).
- **BD por Colegio:** `db_cincod_{slug}` (demo local: `db_cincod_demo` con datos de prueba migrados de `avacol_santajuliana`), **prefijo funcional de 3 letras + `_`** en todas las tablas.
- **Cambios de esquema aplicados en local (`db_cincod_demo`):**
  - `ALTER TABLE aca_grupos MODIFY COLUMN name VARCHAR(80) NULL;`
  - `UPDATE aca_grupos SET name = NULL;` (0 grupos con nombre heredado; `@prisma/client-tenant` regenerado).
- **Nota para próximo despliegue en producción (`185.240.88.10` / `santajuliana.nexuscloud.com.co`):** cuando se autorice `git push` y despliegue a producción, aplicar `prisma db push --schema=prisma/tenant/schema.prisma` (o `ALTER TABLE aca_grupos MODIFY COLUMN name VARCHAR(80) NULL; UPDATE aca_grupos SET name = NULL;`) y regenerar `@prisma/client-tenant` en el servidor.

---

## 4. Decisiones Técnicas Vigentes

1. Puertos locales: Frontend `3100` (`http://demo.localhost:3100`), Backend `4100` (`http://localhost:4100/api`), MariaDB `3306` (`3000` y `4000` reservados; Apache 2.4 solo producción).
2. Windows 11 ARM64 + Node 24: `engineType = "binary"` en Prisma, `crypto.argon2Sync`, recompilar `@cincod/shared-types` / `@cincod/shared-validation` si cambian, no ejecutar `next build` mientras `next dev` esté activo.
3. Git: commits locales descriptivos en `main`, **NO ejecutar `git push`** sin autorización explícita del usuario.

---

## 5. Siguiente Paso Exacto

Iniciar la **Fase 6 de 9 — Paquetes de Plantillas Documentales (HTML/CSS → PDF + QR)**:
1. Módulo backend `apps/backend/src/modules/documents-pdf/` que verifique los paquetes habilitados por el SuperAdmin (`ten_plantillas_habilitadas` → `cfg_plantillas`), herede escudo, colores `--brand-*` y firmas digitales (`rectorSignature`, `secretarySignature`), genere PDFs reales (Boletines por periodo/anuales, Certificados de estudio/notas y Planillas/Listas), almacene checksum SHA-256 en `doc_archivos` y registre cada documento en `doc_emitidos` con `verificationCode` QR.
2. Endpoint público `/api/public/verify-document/:code` y página pública `/verificar/[code]` (o `/verificar`) para validación instantánea de autenticidad documental mediante código QR.
3. Interfaz en `/admin` (**Boletines y Certificados PDF**, selección de paquete de plantillas e historial `doc_emitidos` en `DataTable`) y descarga de planillas para `/docente` cumpliendo `docs/architecture/ui-ux-standards.md`.
