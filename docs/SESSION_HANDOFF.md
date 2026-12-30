# SESSION HANDOFF — CINCO D (5D)

> **Última actualización:** 2026-12-30 (**Dashboard de Alistamiento + Histórico de Años Lectivos** + **Barra Multi-Pestaña en `/admin`** + **Entrega 1 de Formatos PDF, Certificado Unificado, Gobernanza SuperAdmin de Plantillas, Segundo Escudo bidireccional y Pie de Página PDF en margen inferior** + **Gobernanza SuperAdmin de Perfil de Matrícula `BASIC` / `COMPLETE`** y plan maestro unificado)  
> **Rama Git:** `main` (repositorio remoto `https://github.com/jjburgose/cinco-d.git`, formato `object-format=sha256`)  
> **Estado Git y Verificación:** Verificado en local (`0` errores en `pnpm -r run typecheck` en los 5 proyectos + `nest build` limpio + `54/54` pruebas unitarias backend + `0` `<select>` nativos + verificaciones E2E contra MariaDB 11 y PDF Chromium). Pendiente commit/push según autorización del usuario.

---

## 1. Estado General

- **Fases completadas:** **Fase 1, Fase 2, Fase 3 (incl. SMTP Multinivel + Google OAuth 2.0 + Seguridad de Sesión/Contraseña + Barra Multi-Pestaña `/admin`), Fase 4 (incl. Histórico y Dashboard de Alistamiento de Año Lectivo), Fase 5 (Motor Multi-Modelo 3/3: Fases 5A, 5B y 5C Ampliada con Evaluaciones en Línea + Portal Estudiante) y Fase 6 (incl. Entrega 1 de Formatos PDF, Certificado Unificado, Segundo Escudo, Pie de Página inferior y Gobernanza SuperAdmin de Plantillas y Perfiles de Matrícula)** — 100% funcionales, compiladas y verificadas en vivo contra MariaDB 11.
- **Siguiente paso tras revisión del usuario (plan único consolidado):** **Fase 7 — Convivencia Escolar (Ley 1620), Orientación / PIAR Cifrado AES-256-GCM y Reportes SIMAT / SIMPADE**, seguida de **Fase 7B (Matrícula Completa Interna `/admin` + Entrega 2 de Formatos PDF)**, **Fase 8 (Portal Familias, Finanzas y Horarios)** y **Fase 9 (Dashboards por Rol y Endurecimiento)**.
- **Avance estimado global del proyecto:** **~90%**.

| Fase | Estado | Resumen |
| :--- | :--- | :--- |
| Fase 1 — Arquitectura y Modelado | Completada | Monorepo, ER, `schema.prisma` master/tenant, RBAC/ABAC, contratos REST. |
| Fase 2 — Infraestructura Multi-Tenant | Completada | `pnpm` + Turborepo, Apache 2.4 prod, Dual Prisma LRU, scripts CLI y presets. |
| Fase 3 — Auth, RBAC, White-Label, Landing, UX y SuperAdmin SaaS | Completada | Login dual Argon2id/OTP, registro configurable, White-Label, landing modular, SSE, `DataTable`, Institución + Sedes (`aca_sedes`) y Plano de Control SuperAdmin completo. |
| Fase 4 — Estructura Académica y Matrículas (SIMAT/SIMPADE) | Completada | Años lectivos, jornadas, grados/CLEI, grupos con control transaccional `SELECT ... FOR UPDATE`, áreas/asignaturas/malla curricular, planta y carga docente (`ABAC-01`), ficha integral SIMAT/Decreto 1421, acudientes, traslados atómicos, retiros SIMPADE, perfil preventivo cifrado AES-256-GCM (`aud_datos_sensibles`) y Dashboard ejecutivo `/admin`. |
| **Fase 5 — Motor 5D y Asistencia** | **Completada** | Escala parametrizable (`eva_escalas_5d`), niveles de desempeño sin solapamiento (`eva_desempenos_5d`), componentes ponderados (`eva_componentes_5d`), periodos con generación automática y ventanas temporales (`eva_periodos`), logros (`eva_logros`), actividades (`eva_actividades`), notas ponderadas, nivelaciones de periodo y fin de año (`eva_notas_actividades`, `eva_calificaciones_periodo`, `eva_calificaciones_finales`), análisis de promoción por áreas y control de asistencia (`asi_asistencias`) con alertas SSE SIMPADE y cumplimiento estricto de `ABAC-01`, `ABAC-02`, `ABAC-03`, `ABAC-04` y `ABAC-08` en `/admin` y `/docente`. |
| **Fase 6 — Plantillas Documentales PDF + QR** | **Completada** | Motor HTML/CSS → PDF (`puppeteer-core` + `qrcode` SVG) respetando `ten_plantillas_habilitadas` → `cfg_plantillas`, escudo, paleta `--brand-*` y firmas digitales (`rectorSignature`, `secretarySignature`) para Fichas de Matrícula, Boletines 5D (periodo/anual, individual/grupal), Certificados con QR (`/api/public/verify-document/:code`, `/verificar/[code]`) y Planillas/Listas (`ABAC-01`/`ABAC-04`), con SHA-256 en `doc_archivos`, historial/revocación en `doc_emitidos` e interfaces en `/admin` y `/docente`. |
| **Fase 5A — Motor Multi-Modelo + `PARTIAL_SIMPLE` (Parte 1/3)** | **Completada** | Arquitectura Strategy (`IGradingStrategy`, `GradingStrategyFactory`, `PartialSimpleStrategy`), capa transversal `PeriodRecoveryService` (`CAP_AT_MIN_PASSING`/`REPLACE_IF_HIGHER`/`AVERAGE`), seeder `SieePresetService` (`COLOMBIA_MEN`), perfil y capacidades en `db_cincod.ten_colegios` + UI SuperAdmin, configuración SIEE adaptativa en `/admin`, ventanas ABAC de nivelación (`423 RECOVERY_WINDOW_CLOSED`), convivencia opcional (`eva_convivencia_periodo`) y `GradebookDispatcher` + `PartialSimpleGradebook` en `/admin` y `/docente` (`15/15` unit + `19/19` E2E). |
| **Fase 5B — Módulo 2 `PERFORMANCE_ONLY` (Parte 2/3)** | **Completada** | Tablas `eva_siee_niveles`, `eva_desempenos_aprendizaje`, `eva_notas_desempenos`, `eva_ajustes_piar_periodo` y campos cualitativos/PIAR en `eva_calificaciones_periodo`; estrategia `PerformanceOnlyStrategy` (modos `NUMERIC`/`QUALITATIVE`/`MIXED`, pesos 100% compatibles con desempeños PIAR sin peso, nota aprobatoria diferencial Decreto 1421 y nivelaciones transversales), `PerformanceOnlyService`, compuertas `403 QUALITATIVE_LEVELS_DISABLED`/`PIAR_ADJUSTMENTS_DISABLED`, integración en Boletines PDF, panel SIEE de Niveles Educativos y `PerformanceOnlyGradebook` (`21/21` unit + `10/10` E2E). |
| **Fase 5C — Módulo 3 `INTEGRAL_5D` + Planeaciones + Evaluaciones en Línea (Parte 3/3)** | **Completada** | Herencia en cascada de componentes (`GLOBAL → LEVEL → AREA → SUBJECT → TEACHING_LOAD`), actividades normativas MEN con vínculo dual a desempeños y entregas digitales, Evaluación Final de Año (`DISABLED`/`WEIGHTED_ANNUAL`/`RECOVERY_ONLY`), **Planeaciones Docentes** transversales con flujo de aprobación/publicación y SSE, **Banco de Preguntas (7 tipos)**, **Constructor guiado en 3 pasos de Evaluaciones en Línea**, y **Portal Estudiante (`/familia`)** con `ABAC-10`, tiempo extra PIAR, anti-trampa y autocalificación sincronizada a planilla 5D (`41/41` unit + `14/14` E2E). |
| **Fase 7 — Convivencia, PIAR y SIMAT/SIMPADE** | **Siguiente** | Observador Ley 1620, fichas PIAR/Orientación cifradas AES-256-GCM (`aud_datos_sensibles`) e importador/exportador CSV/XLSX SIMAT/SIMPADE. |
| **Fase 7B — Matrícula Completa Interna (`/admin`) y Entrega 2 Formatos PDF** | **Pendiente (tras Fase 7)** | Asistente interno de 6 bloques configurables para colegios `COMPLETE` (sin recargar `/inscripciones` público), foto del estudiante, Ficha PDF extendida + `CARNET_ESTUDIANTE` y `CERTIFICADO_INSCRIPCION`. |
| Fases 8 a 9 | Pendientes | Complemento `/familia`, Finanzas y Horarios → Dashboards por Rol, endurecimiento y despliegue. |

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

## 2.6 Lo que se completó en la Fase 6 de 9 (Paquetes de Plantillas Documentales HTML/CSS → PDF + QR)

### `packages/shared-types` & `packages/shared-validation`
- Nuevos catálogos compartidos: `DOCUMENT_KINDS` (`FICHA_MATRICULA`, `BOLETIN_PERIODO`, `BOLETIN_ANUAL`, `CERTIFICADO_ESTUDIO`, `CERTIFICADO_NOTAS`, `CERTIFICADO_MATRICULA`, `PLANILLA_NOTAS`, `PLANILLA_ASISTENCIA`, `LISTA_ESTUDIANTES`), `TEMPLATE_CATEGORIES`, `PDF_PAGE_FORMATS`, `PDF_ORIENTATIONS` y códigos de error `TEMPLATE_PACKAGE_NOT_ALLOWED` y `DOCUMENT_REVOKED`.
- Esquemas Zod en español: `templateOverridesSchema` + `resolveTemplateOverrides`, `templateSelectionUpdateSchema`, `generateDocumentSchema` (validación contextual por tipo de documento) y `revokeDocumentSchema`.

### `apps/backend/src/modules/documents-pdf/`
- **`PdfRendererService` (`pdf-renderer.service.ts`):** motor headless `puppeteer-core` con autodetección de Chrome/Edge/Chromium (Windows ARM64 y Linux, configurable con `PDF_CHROME_PATH`), bloqueo de tráfico externo (recursos embebidos inline), generador de códigos QR vectoriales SVG (`qrcode`) y cargador base64 de escudo y firmas desde `StorageService`.
- **`document-templates.themes.ts` y `document-templates.builder.ts`:** 3 paquetes oficiales sincronizados en `db_cincod.tpl_plantillas` (`classic_institutional`, `modern_minimal`, `executive`) heredando `--brand-primary`, `--brand-secondary`, `--brand-accent`, `--brand-header-bg`, `--brand-header-text`, escudo y firmas digitales (`rectorSignature`, `secretarySignature`), con constructores seguros (`escapeHtml`) para Ficha de Matrícula, Boletín 5D por Periodo (individual y lote grupal multi-página), Informe Final Anual 5D, Certificados Oficiales con QR y Planillas/Listas (Notas, Asistencia, Lista de Estudiantes).
- **`DocumentsPdfService`, `TemplatesController` (`/api/templates/selection`) y `DocumentsPdfController` (`/api/documents/*`):**
  - Validación estricta contra `db_cincod.ten_plantillas_habilitadas` → `cfg_plantillas` (`403 TEMPLATE_PACKAGE_NOT_ALLOWED` si el paquete no está habilitado por SuperAdmin, con auto-saneamiento al paquete por defecto si se revoca).
  - Almacenamiento aislado con validación magic bytes `%PDF-` y checksum SHA-256 en `doc_archivos`, registro en `doc_emitidos` con `verificationCode` único (`CD-YYYY-...`), descarga binaria con verificación criptográfica SHA-256 (`GET /api/documents/:id/download`), revocación auditada (`PATCH /api/documents/:id/revoke`) y cumplimiento estricto de `ABAC-01` (docentes limitados a planillas/listas de su carga) y `ABAC-04` (sedes).
- **Verificación Pública QR (`PublicPortalController`):** `GET /api/public/verify-document/:code` validando existencia, vigencia (`VALID` / `REVOKED` / `NOT_FOUND`), integridad física SHA-256 del PDF en disco y enmascaramiento de documento Ley 1581.

### `apps/frontend` (Next.js App Router — 100% `ui-ux-standards.md`)
- Proxy `/api/[...path]/route.ts` actualizado para reenviar `content-disposition`, `content-length`, `x-content-type-options`, `x-document-verification-code` y `x-document-sha256`; helper `apiDownloadBlob` en `src/lib/api.ts`.
- **Visor Ficha de Matrícula (`enrollment-sheet-preview-modal.tsx`):** conectado a `POST /api/documents/generate` (`FICHA_MATRICULA`) con alternancia **PDF Real / Resumen**, descarga directa y enlace a `/verificar/[code]`.
- **`DocumentsPdfManager` (`src/components/documents/documents-pdf-manager.tsx`) y `PdfPreviewModal`:**
  - En `/admin` (**Boletines, Certificados y PDF**): pestañas `FormTabs` (*Boletines 5D*, *Certificados con QR*, *Planillas y Listas*, *Historial Emitidos* en `DataTable` con imprimir/Excel y modal de anulación, y *Paquetes de Plantillas* con estado de escudo/firmas y candados por plan `ten_plantillas_habilitadas`).
  - En `/docente`: nueva entrada **Planillas y Listas PDF** (`ABAC-01`), accesos directos desde cada fila de carga y direcciones de grupo, más botones **Planilla PDF** integrados en `GradebookManager` y `AttendanceManager`.
- **Páginas Públicas QR:** `/verificar` y `/verificar/[code]` con `PublicShell` White-Label, indicador visual de autenticidad/revocación, huella SHA-256 copiable y enlace en el pie de página institucional.

### Verificación Fase 6
- `pnpm -r run typecheck`: **0 errores** en los 5 proyectos del workspace.
- `pnpm --filter @cincod/backend run build`: compilación NestJS limpia (0 errores).
- `pnpm run db:seed:master`: 3 paquetes y 9 plantillas sincronizadas en `db_cincod`.
- Suite E2E real contra MariaDB 11 (`db_cincod` + `db_cincod_demo`) + Chromium headless PDF aprobada (**10/10**): bloqueo `403 TEMPLATE_PACKAGE_NOT_ALLOWED`, persistencia `cfg_plantillas`, Ficha de Matrícula, Boletín Periodo/Anual individual y grupal multi-página con firmas PNG embebidas, Certificados Estudio/Notas/Matrícula, verificación pública QR (`VALID` + SHA-256 + masking Ley 1581 + `NOT_FOUND` + `REVOKED`), `ABAC-01` docente en planillas/listas y trazabilidad `doc_archivos`/`doc_emitidos`/`aud_eventos`.

---

## 2.7 Refinamientos Operativos: Estados de Matrícula, Catálogo SIMAT de Grupos, Flujos Ágiles y Ciclo de Vida de Años Lectivos

- **Visor PDF Modal (`enrollment-sheet-preview-modal.tsx` y `pdf-preview-modal.tsx`):** altura vertical ampliada (`h-[88vh]`, `flex-1 min-h-0`) para visualización cómoda sin recorte del documento PDF.
- **Catálogo Oficial de 8 Estados de Matrícula (`est_estados_matricula`):**
  - Semilla idempotente (`scripts/lib/default-enrollment-statuses.ts`) integrada en `migrate-all-tenants.ts` y `provision-tenant.ts`: `1 INSCRITO`, `2 MATRICULADO (CURSANDO)`, `3 PROMOVIDO`, `4 REPROBADO`, `5 RETIRADO`, `6 GRADUADO (N)`, `7 SANCIONADO (N)`, `8 CANCELADO`.
  - Endpoints `GET /api/enrollments/statuses` y `PATCH /api/enrollments/statuses/:id`, validación de estados activos (`estado = Y`) al editar/cerrar matrículas y uso del texto oficial de `certificado` en certificados PDF.
- **Catálogo Maestro SIMAT de Grupos (`aca_catalogo_grupos`), Entidades Activas y Cascadas Dependientes:**
  - Códigos SIMAT numéricos (`01, 02, 03...`), nombre opcional, estado Activo/Inactivo, renombrado atómico en cascada hacia `aca_grupos` y administración en *Configuración → Grupos (Catálogo)*.
  - Filtrado estricto solo de entidades activas (`?onlyActive=true`) y helper compartido `deriveAcademicCascade` (`apps/frontend/src/lib/academic-cascade.ts`) aplicando cascada `Año => Sede => Jornada => Grado => Grupo` en Inscripciones, Matrículas, Oferta, Malla, Carga, Planillas 5D, Asistencia, Documentos PDF y `/registro`.
- **Inscripciones, Promoción, Cierre de Año y Matrículas Ágiles:**
  - **Bandeja de Inscritos (`inscriptions-manager.tsx`):** filtro de **Estado de Matrícula** (predeterminado `INSCRITO`, `GET /api/admissions/inscriptions?status=INSCRITO|ALL|<estado>`), matrícula directa en **1 clic reversible** (`Matricular` ↔ `Matriculado (Deshacer)` manteniendo fila visible hasta pulsar **Recargar lista** o cambiar filtros), formalización guiada opcional (**Formalizar**), botón rápido **`+ Acudiente`** (`QuickGuardianModal` + `POST /api/enrollments/:id/quick-guardian`), verificación temprana de duplicados/grado sugerido en Nueva Inscripción y `InlineGuardianPicker` unificado (búsqueda por documento + creación en un solo formulario). Corregido el anclaje vertical hacia arriba en `SearchableSelect`.
  - **Cierre / Promoción Académica Masiva del Año Vigente:** `GET /api/enrollments/year-end-candidates` y `POST /api/enrollments/year-end-promotion` con sugerencias automáticas desde definitivas 5D (`PROMOVIDO`, `REPROBADO`, `GRADUADO`) y ajuste atómico de cupos bajo `FOR UPDATE`.
  - **Promoción Año Anterior (`continuity-candidates` / `continuity-batch`):** registra siempre `INSCRITO (Antiguo)` con sugerencia de grado siguiente SIMAT, soporta modo opcional **Pre-promoción (`MATRICULADO`)** cuando el año origen sigue `VIGENTE` y asignación masiva de **Grupo Destino** en 1 clic.
  - **Matrículas (`enrollments-manager.tsx`):** **Matrícula Masiva Independiente (Origen → Destino)** con precarga sincronizada y bloqueo estricto de grado (`400`), **Matrícula Express (1 paso)** con precarga inteligente desde `GET /api/students/lookup` (`suggestedOffer`) y formalización 1-clic de inscripciones existentes, retorno directo a **Bandeja de Inscritos** tras formalizar en año `INSCRIPCION`, unificación automática de código `INS-` → `MAT-` (y `MAT-` → `INS-` al revertir), bloqueo `409` al intentar revertir `MATRICULADO → INSCRITO` con notas/asistencias registradas, solo lectura en años `FINALIZADO`, y bloqueo de grado por defecto en **Traslado de Grupo** y **Corregir Grupo** de inscritos antiguos.
- **Ciclo de Vida de 3 Estados para Años Lectivos (`enum AcademicYearStatus { INSCRIPCION VIGENTE FINALIZADO }`):**
  - Columna `aca_anios_lectivos.status` + normalizador idempotente `scripts/lib/sync-academic-year-statuses.ts` conectado a `migrate-all-tenants.ts` y `provision-tenant.ts`.
  - Apertura rápida con clonación automática opcional de grupos activos y periodos (`cloneGroupsFromYearId`, `copyHomeroomTeachers`, `clonePeriodsFromYearId`).
  - Alcances `GET /api/academic/years?scope=ALL|ACTIVE|INSCRIPTION|ENROLLMENT|DIRECTORY|OPERATION`, `GET /api/public/offer` restringido a `INSCRIPCION` (o `VIGENTE` fallback), ocultamiento de `FINALIZADO` en procesos operativos activos y ocultamiento de `INSCRIPCION` en **Directorio de Matrículas** (con alerta visible en Matrículas al seleccionar `VIGENTE` mientras exista un año `INSCRIPCION`).
  - Reglas de transición: **`Finalizar`** exclusivo sobre `VIGENTE` (promoviendo automáticamente `INSCRIPCION → VIGENTE` o exigiendo aperturar el siguiente año), **`Inscripción`** exclusivo sobre el mayor año lectivo (restaurando el año anterior a `VIGENTE` si el mayor estaba vigente) y **`Pasar a Vigente`** habilitado para reactivar cualquier año anterior si se requiere.

---

## 2.8 Cierre de Sesión (2026-12-22): Inscripciones/Promoción Unificada, Requisitos de Matrícula, Portal 2 Franjas, Fondo de Login y Catálogo de Informes

- **Inscripciones y Matrículas simplificadas (`inscriptions-manager.tsx`, `enrollments-manager.tsx`, `admissions.controller.ts`, `enrollments.service.ts`):**
  - Eliminado el filtro duplicado *Condición (Nuevo / Antiguo)* en ambas vistas, consolidado en **Origen de Inscripción / Matrícula** con `Antiguo · Todos` y conteos dinámicos.
  - Estados filtrables en **Inscripciones** acotados a `Todos`, `1. INSCRITO`, `2. MATRICULADO` y `8. CANCELADO`; en **Matrículas** se ocultan estados exclusivos de inscripciones cuando `admissions` está activo y los estados inactivos sin registros.
  - Cancelación lógica (`CANCELADO` vía `DELETE /api/admissions/inscriptions/:id`) habilitada tanto para `INSCRITO` como para `MATRICULADO` (con bloqueo `409` si existen notas/asistencias y liberación atómica de cupo `FOR UPDATE` en caso contrario), reactivación sin colisión de clave única y selector de estado inicial (`INSCRITO` por defecto o `MATRICULADO`) en Paso 1 de Nueva Inscripción.
  - El flujo **Formalizar** desde Inscripciones retorna nuevamente a **Bandeja de Inscritos** con banner `Ver Ficha PDF`, y la pestaña **Matrícula Masiva** (`bulk-enrollment-panel.tsx`) se movió de Matrículas hacia Inscripciones.
- **Módulo unificado `Promoción y Reprobación` (`promotion-manager.tsx`, `institutional-settings-manager.tsx`):**
  - Nueva entrada bajo *Inscripción y Matrícula* (reemplazando las pestañas antiguas de Promoción y Cierre de Año en Inscripciones).
  - Precondición obligatoria: año origen `VIGENTE` + año destino en `INSCRIPCION`; bloqueo estricto en backend y UI para estudiantes sin calificaciones registradas.
  - 6 reglas parametrizables en **Configuración Global → Promoción y Reprobación** con guía de ayuda descriptiva (`PROMEDIO_SOLO`, `PROMEDIO_Y_ASIGNATURAS`, `INFORME_FINAL_SOLO`, `INFORME_FINAL_Y_ASIGNATURAS`, `PROMEDIO_Y_AREAS`, `INFORME_FINAL_Y_AREAS`, más umbrales de asignaturas/áreas reprobadas y promedio general mínimo opcional).
  - Endpoints `GET /api/enrollments/promotion-workspace` y `POST /api/enrollments/promotion-execute` generando automáticamente inscripciones `INSCRITO (Antiguo)` en el año destino.
- **Requisitos de Matrícula, Observaciones y Portal Público (`est_requisitos_matricula`, `est_matricula_requisitos`):**
  - Semilla idempotente de 33 requisitos iniciales (`scripts/lib/default-enrollment-requirements.ts`) conectada a `migrate-all-tenants.ts` y `provision-tenant.ts`.
  - Gestor CRUD **Configuración → Requisitos de Matrícula** (`enrollment-requirements-manager.tsx`) con regla de dependencia en UI y backend: desactivar *Requisito activo* apaga/bloquea automáticamente *Mostrar en página principal*; estando activo, la visibilidad pública es independiente.
  - Modal **Requisitos y Observaciones** (`enrollment-requirements-modal.tsx`) en filas de Inscripciones y Matrículas: aplica estrictamente los requisitos del `educationLevel` del grado del estudiante (sin selector de cambio de nivel y aviso limpio cuando el nivel no tiene requisitos configurados), todos marcados por defecto (desmarcar = **Pendiente**), campo **Observaciones de la Matrícula** impreso automáticamente en la **Ficha de Matrícula PDF** y filtro **Pendientes de requisitos (N)** en ambas vistas.
  - Sección **Requisitos de Matrícula** publicada en la página principal (`public-portal.tsx`, `/api/public/bootstrap`), agrupada por nivel educativo.
- **Portal Público y Pantallas de Login (`public-shell.tsx`, `auth-background-shell.tsx`, `admin/page.tsx`):**
  - Encabezado público White-Label reorganizado en **2 franjas horizontales** (Identidad/Acceso + barra de navegación dedicada) en orden: *Inicio, Noticias, Oferta, Requisitos, (Admisiones), Documentos, Memorias, Contacto y PQRS, Acerca de*.
  - Configuración **Diseño Web y Pie de Página → Fondo de Login** (`cfg_colegio.login_background_file_id` + `customCssTokensJson`): carga/eliminación de imagen de fondo a ventana completa (`cover`), control de oscurecimiento (`0%–80%`), posición del formulario (**Izquierda**, **Centro** o **Derecha**), título/subtítulo opcional sobre el fondo (centrado en el espacio libre en Izquierda/Derecha y en la **esquina inferior derecha** cuando el login está en el Centro) y vista previa en vivo, aplicado a `/login`, `/setup-password` y `/superadmin-login`.
- **Reorganización del Menú Admin y Catálogo Global/Local de Informes (`mod_catalogo_informes`, `cfg_informes`):**
  - Menú lateral (`admin/page.tsx` + `accordion-sidebar-shell.tsx`): **Dashboard** como acceso directo (sin sub-entrada *Panel Ejecutivo*), resaltado visual claro de la categoría activa, grupo **Configuración** ordenado por prioridad operativa (incluyendo Áreas, Asignaturas, Malla Curricular e Informes), nueva categoría secuencial **Año Lectivo** (*Años Lectivos → Grupos y Cupos → Escala y Componentes 5D → Periodos y Ventanas ABAC → Carga Académica*) y nueva categoría **Informes**.
  - **Catálogo Global de Informes** en BD maestra (`db_cincod.mod_catalogo_informes`, 20 informes sembrados: 9 PDF funcionales + 11 informes de ejemplo en hoja de ruta vinculados a módulos globales) administrable en **SuperAdmin → Catálogos Globales → Catálogo de Informes** (`global-reports-manager.tsx`, `GET/POST/PATCH /api/superadmin/reports*`).
  - **Configuración → Informes** en `/admin` (`tenant-reports-config-manager.tsx`, `GET/PATCH /api/admin/reports*`): hereda automáticamente los informes de los módulos aprobados por SuperAdmin, respeta el estado de `cfg_modulos`, permite activar/desactivar cada informe y agregar una **descripción institucional propia**.
  - **Categoría `Informes`** en el menú lateral: buscador superior en vivo, lista paginada según **Configuración Global → Informes por página** (`reportsPerPage`, predeterminado `5`), subdivisión **Historial y Plantillas** (*Historial de Emitidos* y *Plantillas PDF*) y vista de informe (`report-workspace-view.tsx`) que muestra **ambas descripciones** (sistema + institución) sobre el generador PDF dedicado.
- **Tablero Visual de Carga Académica y Cambio Masivo de Docente (`teacher-load-board.tsx`, `academic-curriculum-manager.tsx`, `academic.service.ts`):**
  - Pestaña principal **`Asignación`** en Carga Académica con filtros en 2 filas (`Año Lectivo`, `Docente`, `Sede` principal por defecto, `Jornada`, `Nivel`, `Grado`, `Guardar`/`Descartar`), filtro de estado (`Todas`, `Sin asignar`, `Del docente`, `Pendientes`) y búsqueda inteligente insensible a tildes que filtra grupos y **únicamente las asignaturas o docentes coincidentes dentro de cada tarjeta** (combinada con el resto de filtros y con casilla maestra limitada a filas visibles).
  - Grilla responsiva de tarjetas por grupo (hasta 4 columnas) mostrando estrictamente la **Malla Curricular** de `(academicYearId, gradeLevelId)` deduplicada por `subjectId`, con casilla de `DIRECTOR` y checkboxes siempre habilitados para asignar materias libres (verde), cambiar de docente en lote (ámbar) o quitar asignaciones (rojo).
  - Nuevo endpoint transaccional optimizado `POST /api/academic/teacher-assignments/batch` (`teacherAssignmentBatchSaveSchema`, `teacher_load:manage`, `ABAC-04`): validación inicial paralela, lecturas/escrituras SQL por lote (`createMany`, `deleteMany`, `updateMany` agrupado) preservando 100% de `eva_actividades` y `eva_calificaciones_periodo` (desactivando con `isActive = false` si ya existen notas/actividades), auditoría `TEACHER_ASSIGNMENTS_BATCH_SAVED`, alerta SSE consolidada en paralelo y retorno directo de `affectedGroupIds` + `updatedAssignments` + `homeroomUpdates` para parchear el tablero en memoria al instante (**0 peticiones GET extra** tras guardar). Protege además `DELETE /api/academic/teacher-assignments/:id` (`409` si existen notas/actividades).

---

## 2.9 Cierre de Sesión (2026-12-26): Bloques 1 y 2 — Coordinadores Anuales (`ABAC-09`), Firmas Centralizadas con Autogestión y Sistema Modular de Plantillas en 4 Capas

Ver especificación completa en [coordinators-signatures-and-templates-plan.md](architecture/coordinators-signatures-and-templates-plan.md).

### Bloque 1 (Commit local `225d110`)
- **Bloque 1A — Asignación Anual de Coordinadores por Grupo (`aca_asignacion_coordinadores`):**
  - Tipos `ACADEMIC`, `DISCIPLINE` y `GENERAL` por `(academicYearId, academicGroupId)` con clonación anual (`copyCoordinators` en apertura/clonación de año + `POST /api/academic/coordinators/clone-year`) y solo lectura en años `FINALIZADO`.
  - Endpoints `GET /api/academic/coordinators/board`, `POST /api/academic/coordinators/batch` y `POST /api/academic/coordinators/clone-year`.
  - **Regla `ABAC-09` (`FORBIDDEN_COORDINATOR_SCOPE`):** implementada en `abac.service.ts` (`getCoordinatorScopedGroupIds`, `assertCoordinatorGroupAccess`, `resolveGroupCoordinatorUser`) y cableada en `academic.service.ts`, `grading-5d.service.ts`, `attendance.service.ts`, `documents-pdf.service.ts` y `enrollments.service.ts`. Cuando un `ACADEMIC_COORDINATOR` o `DISCIPLINE_COORDINATOR` tiene asignaciones activas en el año consultado, queda filtrado estrictamente a esos grupos (en caso contrario hereda `ABAC-04` por sede).
  - UI en **`Año Lectivo → Coordinadores por Grupo`** (`coordinators-board.tsx`): tablero visual + asignación masiva por filtros, clonación desde otro año y resumen `DataTable`.
- **Bloque 1B — Panel Centralizado de Firmas y Autoridades (`seg_usuarios.signature_*` + `cfg_firmantes_documentos`):**
  - Permiso `signatures:manage` sincronizado en `scripts/lib/default-rbac.ts` y sincronización idempotente con `cfg_colegio` en `scripts/lib/sync-signatures.ts` (`migrate-all-tenants.ts` y `provision-tenant.ts`).
  - Módulo `SignaturesModule` (`/api/signatures/*`): workspace, autogestión (`/me`), gestión administrativa (`/users/:userId`, `/signatories`), streaming privado autenticado `SCHOOL_INTERNAL` (`GET /api/signatures/files/:fileId` con validación magic bytes) y sincronización bidireccional con `cfg_colegio`.
  - UI en **`Configuración → Firmas y Autoridades`** (`signatures-manager.tsx`) + modal de captura 3 métodos (`signature-capture-modal.tsx`: subida de archivo, limpieza de fondo blanco + recorte automático en `<canvas>` y pad táctil) + autogestión **Mi Firma Digital** (`my-signature-panel.tsx`) en `/docente` y `/admin` (controlada por `allowStaffSelfSignatureManagement`, `true` por defecto).
- **Verificación Bloque 1:** `pnpm -r run typecheck` (0 errores), `nest build` (0 errores), `tenant:migrate:all --version=block1-coordinators-signatures` (`SUCCESS 1/1`) y suite E2E en vivo contra MariaDB 11 (**8/8 aprobados**).

### Bloque 2 — Sistema Modular de Plantillas Documentales (Entregas 1 y 2)
- **Esquema y Catálogos Compartidos (`packages/shared-types`, `packages/shared-validation`, `prisma/master`, `prisma/tenant`):**
  - `db_cincod.tpl_plantillas` extendido con `description`, `slotType`, `documentKind`, `layoutCode`, `renderEngine` (`BUILTIN_TS` | `CUSTOM_MUSTACHE_SAFE`), `exclusiveTenantId`, `isActive`, `sortOrder` y relación `Tenant.exclusiveTemplates`.
  - `cfg_plantillas` extendido con `defaultHeaderPreset`, `defaultFooterPreset`, `secondaryLogoFileId`, `headerBannerFileId`, `headerConfigJson`, `footerConfigJson`.
  - Nueva tabla `cfg_plantillas_documento` (`DocumentTemplateConfig`, clave única `(documentKind, educationLevel)`) con semilla idempotente de las 9 configuraciones base `ALL` en `scripts/lib/default-document-templates.ts` (conectada a `migrate-all-tenants.ts` y `provision-tenant.ts`).
  - Catálogos compartidos: 6 presets de encabezado (`HEADER_PRESET_CATALOG`), 4 presets de pie (`FOOTER_PRESET_CATALOG`), 14 fuentes de firma (`SIGNATURE_SOURCE_CATALOG`), 20 diseños nativos en los 9 tipos de documento (`BUILTIN_DOCUMENT_LAYOUTS`) y niveles educativos opcionales (`ALL`, `PREESCOLAR`, `BASICA_PRIMARIA`, `BASICA_SECUNDARIA`, `MEDIA`, `CLEI`, `OTRO`).
- **Motor Backend en 4 Capas (`apps/backend/src/modules/documents-pdf/`):**
  - `safe-template-engine.ts`: sanitizador estricto HTML/CSS (elimina `<script>`, `<iframe>`, `on*=`, `javascript:`, `@import`, `expression()`, `url(http...)`) + motor Mustache seguro (`{{var}}`, `{{#each}}`, `{{#if}}`, `{{#unless}}`) y renderizador de párrafos editables de certificados.
  - `document-composition.engine.ts`: composición modular de encabezado (6 presets + doble escudo + membrete gráfico), pie (4 presets + paginación Puppeteer `Página X de Y` en `pdf-renderer.service.ts`), bloque dinámico de firmas (`AUTO`/`2`/`3`/`4` columnas combinando PNG digitales y líneas manuscritas) y 20 layouts de cuerpo (incluyendo boletín cualitativo de Preescolar, boletín comparativo multi-periodo, ficha tipo contrato con cláusula de compromiso y certificados con redacción editable) + generador realista de datos de muestra para vista previa.
  - `template-studio.service.ts` y `templates.controller.ts`: `GET /api/templates/studio`, `PUT /api/templates/base-config`, `POST /api/templates/base-config/assets`, `PUT /api/templates/documents`, `DELETE /api/templates/documents/:id`, `POST /api/templates/apply-package` y `POST /api/templates/preview` (renderiza PDF real en vivo sin ensuciar `doc_emitidos`). Resolución automática por `GradeLevel.educationLevel` → fallback `ALL` y firmas dinámicas conectadas al Bloque 1 (`RECTOR`, `SECRETARY`, `ACADEMIC_COORDINATOR`, `DISCIPLINE_COORDINATOR`, `GENERAL_COORDINATOR`, `HOMEROOM_TEACHER`, `SUBJECT_TEACHER`, `PRIMARY_GUARDIAN`, `SECONDARY_GUARDIAN`, `STUDENT`, `ISSUER_USER`, `CUSTOM_SIGNATORY`), integrada en los 7 flujos de `documents-pdf.service.ts`.
  - **Entrega 2 en SuperAdmin (`superadmin.service.ts`, `superadmin.controller.ts`):** CRUD `GET/POST/PATCH/DELETE /api/superadmin/templates/designs` para crear diseños nativos o HTML/Mustache sanitizados globales o exclusivos de un colegio (`exclusiveTenantId`).
- **Interfaces Frontend (`apps/frontend`):**
  - **`DocumentTemplateStudio`** (`src/components/documents/document-template-studio.tsx`) integrado en `/admin` (`Informes → Plantillas PDF`, reemplazando el formulario antiguo en `documents-pdf-manager.tsx`): 3 pestañas `FormTabs` (*Diseño y Firmas por Informe* con creación de variantes por nivel educativo, selector visual de diseños, configurador de firmas reordenables, chips `{{variables}}` y vista previa PDF modal en vivo; *Encabezado y Pie Compartidos* con doble escudo/membrete; *Paquetes Presets Rápidos*) y enlace directo a **Firmas y Autoridades**.
  - **`SuperAdminTemplatesManager`** (`src/components/superadmin/superadmin-templates-manager.tsx`) integrado en `/superadmin` (`Plantillas PDF`): gestión completa de paquetes, diseños HTML/Mustache sanitizados y asignación global o exclusiva por colegio.
- **Verificación Bloque 2:**
  - `pnpm -r run typecheck`: **0 errores** en los 5 proyectos del workspace.
  - Compilación backend (`tsc -p tsconfig.build.json`): **0 errores**.
  - `pnpm run db:seed:master`: `db_cincod` sincronizado + 3 paquetes/9 ítems actualizados.
  - `pnpm run tenant:migrate:all -- --version=block2-modular-templates`: `SUCCESS (1/1)` sobre `db_cincod_demo`.
  - Suite E2E real contra MariaDB 11 + Chromium headless PDF aprobada (**7/7**): estudio con 9 defaults y catálogos, identidad compartida + rechazo magic-bytes en assets, variante `BOLETIN_PERIODO` + `PREESCOLAR` y `FICHA_MATRICULA` independiente, vista previa PDF real sin ensuciar `doc_emitidos`, emisión real con `metadataJson.layoutCode` + detección de nivel educativo + verificación QR SHA-256 `VALID`, Entrega 2 SuperAdmin `CUSTOM_MUSTACHE_SAFE` exclusivo con sanitización `<script>`/`onerror`/`@import` + vista previa PDF, y borrado de variante protegiendo `ALL` (`400`).

### Refinamientos Operativos, Gobierno/Roles e Inscripciones Públicas con Cuenta de Acudiente
- **Asignación masiva de Coordinadores (`c2d7cfe`):** selección multi-grado, chips rápidos por grado, selección de todos los grupos visibles/sin asignar y asignación combinada `Académico + Convivencia` en `coordinators-board.tsx`.
- **Gobierno Directivo y Multi-Rol (`81fc67a`, `52ae564`):** limpieza de 18 roles `RECTOR` erróneos en `db_cincod_demo`, regla de único `RECTOR` activo (`409 CONFLICT`), selectores de Rector/Secretaría filtrados solo a personal institucional, pestaña Gobierno enlazada al Panel de Firmas y checkboxes multi-rol en el directorio de Usuarios (`/admin`).
- **Configuración Institucional de Inscripciones Web y Asistente en Pasos (`3f099ef`, `02a5687`, `728b8bf`, movida a *Año Lectivo*):**
  - Persistencia en `cfg_modulos['admissions'].settings_json` (`GET/PATCH /api/admissions/public-config`): calendario (`opensAt`/`closesAt`), mensajes, interruptor `requireEmailOtp`, filtro de oferta permitida (sedes/jornadas/grados), modo de cupos (`HIDDEN`/`STATUS_BADGE`/`WAITLIST_CAP`), campos exigidos, `termsAndConditionsText` y sincronización de `cfg_acceso.habeasDataPolicyText`.
  - Sección dedicada **`Año Lectivo → Inscripciones Web`** (`ACADEMIC_PUBLIC_ADMISSIONS`, condicionada a `admissionsEnabled`) con banner contextual del año destino en `INSCRIPCION` y accesos directos, dejando `InscriptionsManager` limpio con 4 pestañas operativas (*Bandeja de Inscritos*, *Solicitudes Web* con botón de acceso rápido a *Configuración Web*, *Nueva Inscripción* y *Matrícula Masiva*). Asistente paso a paso `PublicRegistrationWizard` dentro de `<PublicShell>` en `/inscripciones` y `/registro` y comprobante PDF descargable vía Chromium.
- **Dashboard Ejecutivo `/admin` actualizado (`school-dashboard.service.ts`, `school-executive-dashboard.tsx`):**
  - Cabecera con badges de 3 estados de Año Lectivo (`INSCRIPCION`, `VIGENTE`, `FINALIZADO`) y botón rápido **Inscripciones** cuando `admissions` está activo.
  - Franja ejecutiva **Inscripciones y Convocatoria Web** con estado en vivo de `/inscripciones`, accesos a *Portal `/inscripciones`* y *Configurar Web*, y 4 tarjetas clicables del año en `INSCRIPCION` (*Solicitudes Web* + lista de espera, *Inscritos Nuevos vs. Antiguos*, *Formalizados y conversión*, *Alertas de Cierre*).
  - KPI *Pendientes de Gestión* redirigido a *Inscripciones → Solicitudes Web* (y soporte `initialTab` + mapeo SSE `section=INSCRIPTIONS`), más tarjeta **Requisitos Pendientes** en *Salud Operativa y Preparación SIMAT*.
- **SuperAdmin Doble Candado en Vivo y Migración Idempotente de Módulos (`superadmin.service.ts`, `tenant-manage-panel.tsx`, `scripts/lib/sync-tenant-modules.ts`):**
  - Nuevos endpoints `GET /api/superadmin/tenants/:id/modules-state` y `PATCH /api/superadmin/tenants/:id/modules/:code/tenant-state` mostrando en `/superadmin` (*Módulos Permitidos*) el estado real de `cfg_modulos` junto a `ten_modulos_habilitados`, filtros por estado, detección de desalineación (`hasDrift`) e interruptor directo **Encender/Apagar en colegio** sin alterar el plan.
  - `scripts/migrate-all-tenants.ts` integra `syncTenantModulesFromCatalog` para crear automáticamente en `ten_modulos_habilitados` y `cfg_modulos` cualquier módulo nuevo del catálogo global sin sobrescribir cambios manuales de colegios existentes.
- **Cuenta de Acudiente Verificada por OTP, Multi-Hijo, Retiro de Pendientes y Consulta por Radicado (Ley 1581):**
  - Esquema tenant (`seg_solicitudes_registro`): columna indexada `radicado_code VARCHAR(40) UNIQUE`, estado `CANCELLED` en `RegistrationRequestStatus`, índice no-único en `created_user_id` (permite varios hijos/re-postulaciones por acudiente) + migración idempotente MariaDB en `scripts/lib/sync-public-registration-schema.ts` integrada a `scripts/migrate-all-tenants.ts`.
  - Endpoints públicos y autenticados (`/api/public/register/*`): `POST /account/request-otp`, `POST /account/verify-otp` (crea cuenta de acudiente con rol inicial limitado `ASPIRANT`, contraseña opcional Argon2id y sesión JWT + cookie HttpOnly `cincod_rt`), `POST /lookup` (radicado + últimos 4 dígitos del documento devolviendo **cero PII** y correo enmascarado), `GET /my-requests`, `POST /my-requests/:id/cancel` (solo `PENDING`, anti-IDOR estricto) y `GET /my-requests/:id/pdf` (descarga autenticada anti-IDOR).
  - Regla anti-duplicados inteligente por `(documento del estudiante, año lectivo)` en estado `PENDING`/`APPROVED`, permitiendo inscribir varios hijos o re-postularse tras rechazo/retiro; aprobación idempotente en Secretaría (`approveRegistration`) promoviendo la cuenta del acudiente a `GUARDIAN` vinculada a `est_acudientes.userId` para reutilizarla en `/familia`, sin desactivar cuentas activas al rechazar una solicitud.
  - UI actualizada en `public-registration-wizard.tsx`, `my-inscriptions-panel.tsx`, `radicado-lookup-card.tsx`, `web-registrations-panel.tsx` y `login/page.tsx` (ruteo automático de `ASPIRANT` puro hacia `/inscripciones`).
  - **Verificación:** `pnpm -r run typecheck` (0 errores), compilación backend `tsc -p tsconfig.build.json` (0 errores), `tenant:migrate:all` verificado sobre `db_cincod_demo` y suite E2E en vivo aprobada (**11/11**).

---

## 2.10 Cierre de Sesión (2026-12-26): Consulta Pública de Matrícula y Fase 5A — Cimientos Multi-Modelo + Módulo 1 (`PARTIAL_SIMPLE`)

### A. Consulta Pública de Matrícula Configurable (Commit `94c9023`)
- Nueva bandera operativa `showPublicEnrollmentLookup` (por defecto `true`) en `cfg_institucion.normative_rules_json` (`InstitutionalSettings`, editable en `/admin` desde *Configuración Global* y *Diseño Web*).
- Endpoint `POST /api/public/enrollment-lookup` (número de documento + fecha de nacimiento del estudiante) con rate-limit por IP y mínimo dato Ley 1581: retorna únicamente sede, jornada, grado, grupo, estado de matrícula y año lectivo en años activos (`INSCRIPCION` o `VIGENTE`), devolviendo `403 PUBLIC_ENROLLMENT_LOOKUP_DISABLED` si el colegio ocultó la consulta.
- Widget dedicado `PublicEnrollmentLookupCard` en la página inicial (`public-portal.tsx`) y enlace condicional en la barra de navegación (`public-shell.tsx`). Verificado **9/9 E2E**.

### B. Fase 5A — Cimientos del Motor de Calificaciones Multi-Modelo y Módulo 1 (`PARTIAL_SIMPLE`)
Evolucionando limpiamente las tablas existentes de CINCO D (`ten_colegios`, `eva_*`, `asi_*`) para preservar 100% de compatibilidad con Boletines PDF (Fase 6), Verificación QR y Promoción Académica:

1. **Base de Datos y Migraciones (`prisma/master`, `prisma/tenant`, `scripts/lib/sync-grading-phase5a.ts`):**
   - `db_cincod.ten_colegios`: nuevo enum `GradingProfile` (`PARTIAL_SIMPLE`, `PERFORMANCE_ONLY`, `INTEGRAL_5D`, default `PARTIAL_SIMPLE`) y 5 banderas de capacidades gobernadas por SuperAdmin (`allow_attendance`, `allow_behavior_module`, `allow_piar_adjustments`, `allow_qualitative_levels`, `allow_lesson_plans`).
   - `db_cincod_{slug}`:
     - `eva_escalas_5d`: `academic_year_id`, `max_absence_percent` (`25.00`), `allow_partial_weights`, `enable_behavior_grading`, `period_recovery_rule` (`CAP_AT_MIN_PASSING | REPLACE_IF_HIGHER | AVERAGE`), `show_recovery_badge_on_report` y `NONE` en `RoundingMode`.
     - `eva_desempenos_5d`: `national_level` (`SUPERIOR | ALTO | BASICO | BAJO`).
     - `eva_periodos`: `code`, `recovery_opens_at`, `recovery_closes_at`.
     - `eva_actividades`: `activity_kind` (`PARTIAL | COMPONENT_ACTIVITY`), `order_index`, `weight_pct` nullable.
     - `eva_notas_actividades`: `graded_by_id`.
     - `eva_calificaciones_periodo`: `recovery_date`, `recovery_observation`, `is_recovered`, `absence_alert`.
     - `eva_calificaciones_finales`: `final_exam_score`, `total_absences`, `promotion_status` (`PROMOTED | NOT_PROMOTED | PENDING_RECOVERY`).
     - Nueva tabla `eva_convivencia_periodo` (`BehaviorPeriodGrade`): valoración opcional de convivencia/comportamiento por `(enrollment_id, academic_period_id)`.
   - Script idempotente `scripts/lib/sync-grading-phase5a.ts` integrado en `migrate-all-tenants.ts` (que ahora soporta `--accept-data-loss` opt-in tras revisión de diff) y `provision-tenant.ts`.
   - `SieePresetService` (`apps/backend/src/modules/grading-5d/siee-preset.service.ts`): seeder idempotente `COLOMBIA_MEN` (escala `1.00–5.00`, aprobatoria `3.00`, 4 niveles nacionales, 4 periodos de `25%`, nivelaciones `CAP_AT_MIN_PASSING` y 25% máx. inasistencia).

2. **Backend NestJS — Arquitectura Strategy + Capa Transversal de Nivelaciones (`apps/backend/src/modules/grading-5d/`):**
   - `strategies/grading-strategy.interface.ts`, `strategies/partial-simple.strategy.ts` y `strategies/grading-strategy.factory.ts`: resolución desacoplada estrictamente por `tenant.gradingProfile` (cero `if (tenant === ...)`), con estrategia de transición para `PERFORMANCE_ONLY`/`INTEGRAL_5D` lista para enchufar las Fases 5B y 5C.
   - `period-recovery.service.ts`: servicio puro reutilizable por Fases 5A/5B/5C; valida elegibilidad (`computedScore < minPassingScore`), aplica `CAP_AT_MIN_PASSING`, `REPLACE_IF_HIGHER` o `AVERAGE` sin perjudicar nunca la nota original y recalcula `performanceLevel` nacional.
   - `grading-5d.math.ts`: redondeo `HALF_UP`/`TRUNCATE`/`CEIL`/`NONE`, `validatePerformanceScaleRanges` (continuidad estricta sin huecos ni solapamientos), `computeRecoveryWindowStatus` y `resolveAnnualPromotionStatus`.
   - `abac.service.ts`: nuevos guardas `assertRecoveryWriteWindowAndLock` (`423 RECOVERY_WINDOW_CLOSED`, override `grades:modify_closed` auditado en `CLOSED`) y `assertBehaviorGroupAccess`.
   - `attendance.service.ts` / `attendance.controller.ts`: valida `tenant.allowAttendance` (`403 ATTENDANCE_CAPABILITY_DISABLED`), sincroniza `absenceAlert` contra `maxAbsencePercent` y expone alias `PUT /api/attendance/bulk`.
   - Nuevos endpoints:
     - SuperAdmin: `GET/PATCH /api/superadmin/tenants/:id/grading-config` (inspección en vivo del SIEE, confirmación obligatoria `409` si cambia de perfil con periodos cerrados, invalidación de caché y ejecución opcional de `SieePresetService`).
     - Admin SIEE (`AdminSieeController` + `Grading5dController`): `GET/PUT /api/admin/siee/config`, `PUT /api/admin/siee/scales`, `POST /api/admin/siee/preset/colombia-men`, `CRUD /api/admin/siee/periods`.
     - Docente: `GET /api/grading/gradebook?teachingLoadId=&periodId=`, `CRUD /api/grading/partial-assessments`, `PUT /api/grading/partial-grades/bulk`, `PUT /api/grading/period-recovery`, `GET/PUT /api/grading/behavior(/bulk)`.

3. **Frontend Next.js App Router (100% `ui-ux-standards.md`):**
   - **SuperAdmin (`tenant-manage-panel.tsx`):** nueva pestaña **Evaluación 5D** con tarjetas de perfil (`PARTIAL_SIMPLE`, `PERFORMANCE_ONLY`, `INTEGRAL_5D`), inspección en vivo del SIEE, advertencia + confirmación al cambiar perfil con periodos cerrados, switches de capacidades y botón *Inicializar Preset `COLOMBIA_MEN`*.
   - **Admin Colegio (`siee-config-manager.tsx`, `grading-scale-manager.tsx`, `grading-periods-manager.tsx`):** vista SIEE adaptativa para `PARTIAL_SIMPLE` con 3 pestañas (*Escala Numérica y Escala Nacional* con validador visual de continuidad en vivo, *Periodos y Ventanas Regular/Nivelación*, *Nivelaciones, Asistencia y Convivencia* con switch de convivencia visible solo si `allowBehaviorModule = true`).
   - **Planilla Docente (`gradebook-dispatcher.tsx`, `partial-simple-gradebook.tsx`, `gradebook-manager.tsx`):** despachador por `gradingProfile` conectado en `/admin` y `/docente`; planilla ágil `PARTIAL_SIMPLE` con columnas dinámicas de parciales, cálculo en vivo de definitiva y badge de Escala Nacional, modal de **Nivelación de Periodo** (solo en reprobados dentro de ventana de recuperación), pestaña integrada de **Asistencia**, pestaña de **Convivencia** (cuando está habilitada), **Consolidado Anual**, alternancia `DataTable` Excel/Imprimir y botón **Planilla PDF**.

4. **Verificación Completa Fase 5A:**
   - `pnpm -r run typecheck`: **0 errores** en los 5 paquetes del monorepo.
   - `pnpm --filter @cincod/backend run build`: compilación NestJS limpia (**0 errores**).
   - `pnpm --filter @cincod/backend run test` (`src/modules/grading-5d/__tests__/phase5a-grading.spec.ts`): **15/15 pruebas unitarias aprobadas** (4 modos de redondeo, continuidad de Escala Nacional, 3 reglas de `PeriodRecoveryService`, `PartialSimpleStrategy` simple/ponderado/nivelación/asistencia/anual y validaciones ABAC regular/nivelación/cierre).
   - Migraciones en MariaDB 11: `prisma:push:master` OK sobre `db_cincod` y `tenant:migrate:all --version=phase5a-multi-model-grading --accept-data-loss` `SUCCESS (1/1)` sobre `db_cincod_demo`.
   - Suite E2E en vivo contra MariaDB 11 (`db_cincod` + `db_cincod_demo`): **19/19 aprobados** (SuperAdmin asignación `PARTIAL_SIMPLE`, SIEE config + rechazo `400` solapamiento + guardado Escala Nacional, ventanas de periodo, creación de 3 parciales, cálculo masivo `4.70 SUPERIOR` / `2.20 BAJO`, sincronización de asistencia y `absenceAlert`, convivencia + bloqueo `403 BEHAVIOR_MODULE_DISABLED`, rechazo `400` nivelación en aprobado, las 3 reglas `CAP_AT_MIN_PASSING` → `3.00 BASICO` / `REPLACE_IF_HIGHER` → `4.10 ALTO` / `AVERAGE` → `3.20 BASICO`, bloqueo `423 RECOVERY_WINDOW_CLOSED` fuera de ventana y regresión PDF Boletín con QR).

### C. Refinamientos de UX, Gobierno de Periodos y Visibilidad por Rol (Commits `8b1fe86`, `7c665b3`, `72c3cf7`, `b77e654`, `cb14b67`)
- **Alertas visuales de calendario y cierre de plataforma (`period-calendar-alert-banner.tsx`):** `PeriodCalendarAlertBanner` y `TeacherPeriodsCalendarWidget` integrados en planillas (`PartialSimpleGradebook`, `GradebookManager`), asistencia (`AttendanceManager`), *Periodos y Ventanas ABAC* y al inicio del portal `/docente`, con cuenta regresiva en vivo (días/horas/min), semáforo configurable (`periodClosingAlertDays`), barra de progreso, fechas exactas de apertura/cierre, ventana de nivelaciones y anuncio del siguiente periodo.
- **Reorganización de Configuración Global vs. Escala y Reglas SIEE:**
  - **`Escala y Reglas SIEE`** movida al grupo **`Configuración`** del menú lateral `/admin`, enfocada únicamente en la escala numérica, redondeo, pesos en parciales y Escala Nacional (sin duplicar la pestaña de Periodos).
  - **`Configuración Global`** dividida en **5 pestañas limpias**: *Inscripciones/Matrículas/Cupos*, *Promoción y Reprobación*, *Asistencia/SIMAT/SIMPADE* (incluyendo `% máx. inasistencias`), ***Evaluación 5D y Periodos*** (cantidad de periodos `1–6`, días de aviso previo de cierre, días sugeridos de nivelación, justificación `ABAC-03`, política transversal de nivelaciones de periodo y habilitación de fin de año, y convivencia) e ***Informes, Firmas y Códigos***, con sincronización transaccional bidireccional hacia `eva_escalas_5d`.
- **Bloqueo estricto al completar la cantidad de periodos (`periodsCount`):** validación en `createPeriod` (`400` si `count >= periodsCount` o `periodNumber > periodsCount`), protección contra reducción por debajo de periodos ya existentes y bloqueo visual con candado en la pestaña **Registrar Periodo** de *Periodos y Ventanas ABAC* (`5/5` E2E).
- **Visibilidad de años lectivos por rol en Planillas y Asistencia:** los **Docentes** ven únicamente el año **`VIGENTE`** (bloqueo `403` si intentan abrir años finalizados), los **Administradores/Coordinadores** ven **`VIGENTE` (predeterminado)** + **`FINALIZADO` (histórico)** con override auditado `ABAC-03`, y los años en **`INSCRIPCION`** nunca aparecen en planillas (`5/5` E2E).
- **Script de despliegue (`scripts/deploy-update.sh`):** soporta bandera `--accept-data-loss` opt-in para trasladar de forma controlada a `tenant:migrate:all` tras validar el diff SQL.

---

## 2.11 Cierre de Sesión (2026-12-27): Fix Cascada/Parcial 1 (`PARTIAL_SIMPLE`) y Fase 5B — Módulo 2 (`PERFORMANCE_ONLY`)

### A. Cascada inicial de Grados/Grupos y «Parcial 1» por defecto (Commit `62831d8`)
- Eliminados filtros ocultos (`selectedShiftId`/`selectedGradeId`) en `PartialSimpleGradebook`, incorporados `campus.isMain`, `isActive` y `catalogActive` en `getWorkspaceContext` y derivada cascada en 2 etapas sin parpadeos ni cruces año/periodo.
- Aprovisionamiento automático e idempotente de **`Parcial 1`** (`SELECT ... FOR UPDATE` en `aca_carga_docente` + `eva_actividades`) en `GET /api/grading/gradebook` y `/api/grading/sheet` para `PARTIAL_SIMPLE` cuando existen 0 parciales activos y la planilla es editable (`!isClosedOrLocked && canEditNow`), respetando `ensureDefaultPartial=false` al eliminar el único parcial (`6/6` E2E).

### B. Fase 5B — Módulo 2 `PERFORMANCE_ONLY` (Desempeños, Niveles Cualitativos y PIAR Decreto 1421)
1. **Tipos, Validación y Esquema Tenant (`packages/shared-types`, `packages/shared-validation`, `prisma/tenant`, `scripts/lib/sync-grading-phase5b.ts`):**
   - `GRADING_PROFILE_CATALOG`: `PERFORMANCE_ONLY` marcado `isReady: true` (activo en SuperAdmin); nuevos catálogos `LEVEL_EVALUATION_MODES` (`NUMERIC | QUALITATIVE | MIXED`), `PERFORMANCE_DIMENSIONS`, `DEFAULT_QUALITATIVE_SCALE_PREESCOLAR` y códigos `QUALITATIVE_LEVELS_DISABLED` / `PIAR_ADJUSTMENTS_DISABLED`.
   - Nuevas tablas tenant con prefijo `eva_*`: `eva_siee_niveles` (`SieeLevelConfig`), `eva_desempenos_aprendizaje` (`LearningPerformance`), `eva_notas_desempenos` (`LearningPerformanceScore`), `eva_ajustes_piar_periodo` (`StudentPiarSubjectAdjustment`), más columnas backward-compatible en `eva_calificaciones_periodo` (`is_qualitative`, `qualitative_code`, `qualitative_label`, `is_piar_evaluated`).
   - Sincronización idempotente `scripts/lib/sync-grading-phase5b.ts` integrada en `migrate-all-tenants.ts`, `provision-tenant.ts` y `SieePresetService` (precarga `PREESCOLAR` cualitativo sin nota numérica en boletín + Primaria/Secundaria/Media/CLEI numéricos).
2. **Backend NestJS (`performance-only.strategy.ts`, `performance-only.service.ts`, `admin-siee.controller.ts`, `grading-5d.controller.ts`, `documents-pdf.service.ts`):**
   - `PerformanceOnlyStrategy` conectada en `GradingStrategyFactory`: soporta `NUMERIC` (promedio simple o ponderado 100% en desempeños estándar sin verse afectado por desempeños PIAR sin peso), `QUALITATIVE` (Preescolar Decreto 2247 por códigos cualitativos), `MIXED` y ajustes PIAR con `customPassingScore` (promoción de `BAJO → BASICO` al superar la mínima diferencial) + `PeriodRecoveryService` transversal.
   - Endpoints: `GET/PUT/DELETE/POST seed-defaults` en `/api/admin/siee/level-configs`, `GET/POST/PATCH/DELETE/POST clone` en `/api/grading/performances`, `PUT /api/grading/performance-grades/bulk` y `GET/PUT/DELETE /api/grading/piar-adjustments`, gobernados por `ABAC-01/02/03/04/09` y capacidades SuperAdmin (`403 QUALITATIVE_LEVELS_DISABLED` / `PIAR_ADJUSTMENTS_DISABLED`).
   - Boletines PDF (`preparePeriodReportCard`): consumen desempeños de `eva_desempenos_aprendizaje` (incluyendo adaptados PIAR), etiquetas cualitativas (`qualitativeLabel`), ocultamiento automático de nota numérica cuando `showNumericScoreOnReport = false` y nota pedagógica Decreto 1421 (sin diagnósticos clínicos).
3. **Frontend Next.js (`siee-level-configs-panel.tsx`, `siee-config-manager.tsx`, `grading-scale-manager.tsx`, `performance-only-gradebook.tsx`, `gradebook-dispatcher.tsx`):**
   - `SieeConfigManager` adaptativo para `PARTIAL_SIMPLE` y `PERFORMANCE_ONLY`, añadiendo la pestaña **Niveles Educativos y Cualitativo** con editor interactivo de escalas cualitativas y botón de preset.
   - `GradebookDispatcher` enruta `PERFORMANCE_ONLY → PerformanceOnlyGradebook` (5 pestañas: *Planilla de Desempeños* adaptativa cualitativo/numérico/mixto + badge y modal *Ajuste PIAR* + nivelación de periodo + *Vista Tabla/Excel*, *Banco de Desempeños* con CRUD y clonación entre periodos, *Asistencia*, *Convivencia* y *Consolidado Anual*; `0` `<select>` nativos).
4. **Verificación Completa Fase 5B:**
   - `pnpm -r run typecheck`: **0 errores** (5/5 proyectos); `nest build`: **0 errores**.
   - `pnpm --filter @cincod/backend run test`: **22/22 pruebas unitarias aprobadas** (`15` Fase 5A + `7` Fase 5B).
   - `pnpm run tenant:migrate:all -- --version=phase5b-performance-only`: `SUCCESS (1/1)` sobre `db_cincod_demo`.
   - Suite E2E en vivo contra MariaDB 11 + Chromium PDF: **10/10 aprobados** (cambio de perfil SuperAdmin, 5 `levelConfigs` sembrados, compuertas `403 QUALITATIVE_LEVELS_DISABLED` y `403 PIAR_ADJUSTMENTS_DISABLED`, flujo Preescolar `QUALITATIVE` `SUPERIOR+ALTO → Alcanzado` + rechazo `400` código inválido, Primaria ponderado `40%+60% = 4.60 SUPERIOR` + rechazo `400` >100%, desempeño PIAR + ajuste Decreto 1421 con `customPassingScore=2.50` → `2.70 BASICO`, y generación PDF `BOLETIN_PERIODO` para Preescolar cualitativo y Primaria PIAR).

### C. Mejoras Operativas de Fase 5B, Selector de Roles, Portal Docente y Arquitectura de Dashboards por Rol
- **Ordenamiento numérico por código de desempeño (`packages/shared-validation`, `performance-only.service.ts`, `documents-pdf.service.ts`, `performance-only-gradebook.tsx`):**
  - Helpers compartidos `extractPerformanceCodeNumbers`, `extractPerformanceCodeSortOrder`, `compareLearningPerformances` y `getNextPerformanceCodeNumber`: ordenan automáticamente por la parte numérica del código (`DES-01 < DES-2 < LOG-05 < DES-10`, estándar primero y PIAR al final) sin campo de orden manual en Banco de Desempeños, Planilla 5D y Boletines PDF (`22/22` unitarias + `4/4` E2E).
- **Selector de Rol / Vista de Portales para `SCHOOL_ADMIN` (`tenant-auth.controller.ts`, `tenant-auth.service.ts`, `auth.store.ts`, `role-switcher-menu.tsx`, `accordion-sidebar-shell.tsx`):**
  - Endpoints `GET /api/auth/preview-options` y `POST /api/auth/preview-role` restringidos a `SCHOOL_ADMIN` sin `previewMode` (anti-escalamiento `403`, auditados `ROLE_PREVIEW_STARTED`, Access JWT temporal de 30 min sin tocar cookie Refresh).
  - Menú **Cambiar Rol** en la cabecera de `/admin`, `/docente` y `/familia` + barra transversal **Vista Previa de Rol** con retorno en 1 clic a Administrador; incluye selector de docente real (`SearchableSelect`) para validar carga `ABAC-01` real y filtrado dinámico del menú lateral `/admin` por permisos RBAC (`7/7` E2E).
- **Rediseño Portal Docente y filtro estricto por año lectivo vigente (`academic.service.ts`, `docente/page.tsx`):**
  - `GET /api/academic/my-load` y contadores del selector filtrados al año `VIGENTE` (eliminando duplicados históricos).
  - Nueva cabecera ejecutiva con 4 tarjetas KPI, cuadrícula uniforme de tarjetas de **Direcciones de Grupo**, eliminación de jerga técnica (`ABAC-01`/`aca_carga_docente`) y sección **Mis Asignaturas y Planillas 5D** con vista predeterminada **Tabla / Excel** (alternable a **Por Grupo**) y filtros buscables por Sede y Grupo.
- **Perfil predeterminado `PERFORMANCE_ONLY` y semilla de desempeños de prueba (`prisma/master/schema.prisma`, `scripts/seed-sample-performances.ts`):**
  - Se estableció **`PERFORMANCE_ONLY`** (con `allowQualitativeLevels = true` y `allowPiarAdjustments = true`) como perfil predeterminado del motor 5D en esquema maestro y fallbacks de servicio.
  - Nuevo script CLI idempotente `pnpm run tenant:seed:performances` (`--slug=<slug>`, `--set-profile-performance-only`) para precargar desempeños de prueba MEN/DBA/Preescolar/PIAR en cualquier colegio sin duplicados.
- **Arquitectura preparada de Dashboards iniciales por Rol (`apps/frontend/src/components/dashboards/role-dashboard-dispatcher.tsx`):**
  - Cada rol inicia ahora en su propio Dashboard (`Dashboard` / `Dashboard Coordinación` / `Dashboard Convivencia` / `Dashboard Secretaría` / `Dashboard Orientación` / `Dashboard Docente` / `Mi Dashboard` / `Dashboard Familiar`).
  - `RoleDashboardDispatcher` mantiene `SchoolExecutiveDashboard` para `SCHOOL_ADMIN` y `RECTOR`, y provee ranuras dedicadas listas para enchufar los dashboards especializados (con accesos directos reales a los módulos ya operativos) para **Coordinador Académico**, **Coordinador de Convivencia**, **Secretaría Académica**, **Orientación / PIAR**, **Estudiante** y **Acudiente**, cuya implementación completa de KPIs queda programada al cierre de los módulos operativos.
- **Módulo Mi Perfil unificado (Fotografía, Datos Editables/Restringidos, Firma Digital y Cabecera) (`tenant-auth.controller.ts`, `tenant-auth.service.ts`, `signatures.service.ts`, `user-avatar.tsx`, `user-profile-panel.tsx`, `user-profile-menu.tsx`):**
  - Esquema Zod estricto `userProfileUpdateSchema` (`phone`, `specialty`, `address`, `occupation`) y endpoints `GET/PATCH /api/auth/me`, `POST/DELETE /api/auth/me/avatar` y `GET /api/auth/avatars/:fileId` (`SCHOOL_INTERNAL` privado por colegio, validación *magic bytes*, auditoría y bloqueo `403` en modo Vista Previa de Rol).
  - Habilitada la autogestión de **Mi Firma Digital** (`/api/signatures/me`) para **todos los roles activos** (personal institucional, docentes, acudientes y estudiantes), con bloqueo `403` de mutaciones en Vista Previa de Rol.
  - Nueva vista integrada **Mi Perfil** con `FormTabs` (**Foto y Datos Personales** con recorte cuadrado automático `512×512` + campos oficiales bloqueados para Secretaría Académica, y **Mi Firma Digital** en la segunda pestaña).
  - Entrada fija **Mi Perfil** en el menú lateral izquierdo en `/admin`, `/docente` (reemplazando el ítem suelto *Mi Firma Digital*) y `/familia`; chip `[Avatar + Nombre completo + Rol]` en la barra superior al lado de **Salir** con redirección directa a **Mi Perfil**; y subtítulo bajo el nombre del colegio en el menú lateral actualizado para mostrar el **lema institucional (`slogan`)**.

---

## 2.12 Fase 5C Ampliada — `INTEGRAL_5D`, Planeaciones Docentes, Evaluaciones en Línea (Moodle Simplificado) y Portal Estudiante

### Entrega 5C-1 — Motor `INTEGRAL_5D`, Actividades Normativas MEN y Planeaciones Docentes
1. **Tipos, Validación y Esquemas (`packages/shared-types`, `packages/shared-validation`, `prisma/master`, `prisma/tenant`, `scripts/lib/sync-grading-phase5c.ts`):**
   - `GRADING_PROFILE_CATALOG`: `INTEGRAL_5D` marcado `isReady: true`; capacidad maestro `allow_online_assessments` (`Boolean @default(true)`) en `db_cincod.ten_colegios`.
   - 8 nuevos permisos RBAC sincronizados idempotentemente en `scripts/lib/default-rbac.ts` (`lesson_plans:read|write|review|publish`, `assessments:read|manage|take`, `question_bank:manage`) y 10 nuevos códigos en `ErrorCode`.
   - Nuevas tablas tenant (`eva_*`): `eva_esquemas_componentes`, `eva_actividad_desempenos`, `eva_entregas_actividades`, `eva_planeaciones`, `eva_planeacion_desempenos`, `eva_planeacion_actividades`, `eva_planeacion_act_desemp`, `eva_planeacion_historial`; extensión de `eva_componentes_5d` (`scheme_id`, `is_period_exam`, `color_hex`, `UNIQUE(scheme_id, code)`), `eva_actividades` (categoría MEN, modalidad de entrega, criterios SIEE, nota PIAR, adjunto, visibilidad) y `eva_escalas_5d` (`allow_teacher_component_override`, `annual_exam_mode`, `annual_exam_weight_pct`).
   - Pre-sincronización MariaDB segura (`preSyncGradingPhase5C` + `syncTenantGradingPhase5C`) ejecutada sin `--accept-data-loss` (`SUCCESS 1/1` en `db_cincod_demo`).
2. **Backend NestJS (`component-cascade.service.ts`, `integral-5d.strategy.ts`, `integral-5d.service.ts`, `lesson-plans.service.ts`, `lesson-plans.controller.ts`):**
   - **Herencia en cascada de componentes:** prioridad estricta `TEACHING_LOAD > SUBJECT > AREA > LEVEL > GLOBAL` con validación exacta `100.00%`, componente `isPeriodExam`, y bandera SIEE `allowTeacherComponentOverride` (`403 COMPONENT_OVERRIDE_NOT_ALLOWED` cuando está apagada).
   - **`Integral5dStrategy`:** ponderación por componentes + proyección dual N:M sobre `LearningPerformance` + fallback automático Preescolar `QUALITATIVE` (Decreto 2247) + PIAR (Decreto 1421) + `PeriodRecoveryService` + Evaluación Final de Año (`DISABLED`, `WEIGHTED_ANNUAL`, `RECOVERY_ONLY`).
   - **Planeaciones Docentes transversales (`/api/lesson-plans/*`):** habilitadas por `allow_lesson_plans` en los 3 perfiles (`403 LESSON_PLANS_DISABLED` si está desactivada); flujo configurable desde **Configuración Global del Colegio → Evaluación 5D** mediante `lessonPlanApprovalMode` (`COORDINATOR_REVIEW` predeterminado con flujo `DRAFT → SUBMITTED → CHANGES_REQUESTED | APPROVED → PUBLISHED` y notificaciones SSE, o `AUTO_APPROVE` para aprobación y publicación automática inmediata al enviar). Alcance **estricto `ABAC-09`** para Coordinación Académica: el coordinador lista y aprueba únicamente las planeaciones de sus grupos asignados en `aca_asignacion_coordinadores` (`0` grupos asignados → lista vacía y `403 FORBIDDEN_COORDINATOR_SCOPE`), mientras que **`SCHOOL_ADMIN` / `RECTOR`** consultan todas las planeaciones del colegio.
   - **Entregas digitales y adjuntos (`/api/grading/activities/:id/attachment`, `/api/grading/files/:fileId`, `/api/grading/activities/:id/submissions`, `/api/grading/submissions/:id/grade`)** con sincronización directa a `eva_notas_actividades` y recálculo de periodo/año.
3. **Frontend Next.js (`siee-component-cascade-panel.tsx`, `lesson-plans-manager.tsx`, `integral-5d-gradebook.tsx`, `gradebook-dispatcher.tsx`):**
   - `SieeConfigManager` unificado para los 3 perfiles + pestaña **Componentes en Cascada (5D)**; Bloque 4 de Evaluación Final y autonomía docente en `InstitutionalSettingsManager`; switch `allowOnlineAssessments` en `TenantManagePanel`.
   - `Integral5dGradebook` enrutado desde `GradebookDispatcher` con 6 `FormTabs` (*Planilla 5D*, *Actividades MEN y Entregas*, *Banco de Desempeños*, *Asistencia*, *Convivencia* y *Consolidado y Eval. Final*) + modal de personalización de componentes y `Planilla PDF` con encabezados `[CODE %]`.

### Entrega 5C-2 — Evaluaciones en Línea (Moodle Simplificado), Banco de Preguntas y Portal Estudiante
1. **Esquema Tenant (`eva_banco_preguntas`, `eva_evaluaciones_linea`, `eva_evaluacion_preguntas`, `eva_evaluacion_intentos`, `eva_evaluacion_respuestas`):**
   - Soporte para **7 tipos de pregunta**: `MULTIPLE_CHOICE_SINGLE`, `MULTIPLE_CHOICE_MULTI`, `TRUE_FALSE`, `SHORT_ANSWER`, `MATCHING`, `FILL_BLANKS` y `OPEN_ESSAY`.
2. **Backend NestJS (`apps/backend/src/modules/online-assessments/` + `ABAC-10` en `abac.service.ts`):**
   - `assessment-grading.engine.ts`: motor determinista puro para los 7 tipos (crédito proporcional, sinónimos `[a|b]`, normalización de tildes/mayúsculas), 2 fórmulas de conversión SIEE (`PROPORTIONAL_FLOOR` 60%=3.00 y `LINEAR_RANGE` 50%=3.00), reglas multi-intento (`HIGHEST | LATEST | AVERAGE`), tiempo extra PIAR automático (`piarExtraTimePct`) y sanitización anti-trampa (`sanitizeQuestionForStudent` sin claves de respuesta).
   - `QuestionBankController` (`/api/question-bank`), `OnlineAssessmentsController` (`/api/assessments`, incluyendo `attach-bank` manual/aleatorio, `equalize-points`, simulador `preview-simulate`, `publish`/`close`, `results`, `review`, `grade` y `sync-gradebook`) y `StudentPortalController` (`/api/student-portal/*` protegido por **`ABAC-10`** `FORBIDDEN_STUDENT_SCOPE` para `STUDENT` y `GUARDIAN`).
   - Al finalizar un intento (`POST /api/student-portal/attempts/:id/submit`) o completar revisión de preguntas abiertas (`PATCH /api/assessments/attempts/:id/grade`), la calificación SIEE se escribe automáticamente en `eva_notas_actividades` y recalcula `eva_calificaciones_periodo` y `eva_calificaciones_finales` en los 3 perfiles.
3. **Frontend Next.js (`question-editor-form.tsx`, `question-bank-manager.tsx`, `online-assessment-builder.tsx`, `student-activities-portal.tsx`, `student-assessment-runner.tsx`):**
   - **Editor visual para docentes con bajos conocimientos informáticos** (tarjetas por tipo, marcado en 1 clic de respuesta correcta, vista previa de `[espacios]`, carga de imagen ilustrativa) + **Constructor Guiado en 3 Pasos** (*Reglas y Conversión SIEE en vivo* → *Preguntas + Banco/Sorteo + Repartir 100 pts* → *Simulador «Probar como Estudiante» y Publicar*) + pestaña *Resultados y Revisión* (disponible también desde `PartialSimpleGradebook`).
   - **Portal Estudiante (`/familia` → «Actividades y Evaluaciones»):** muestra actividades MEN, criterios SIEE, desempeños, guías descargables, carga de entregas digitales y **Sala de Evaluación en Línea** sin distracciones con reloj en vivo, autoguardado automático, navegador de preguntas y calificación inmediata.
   - Selector de estudiante real matriculado integrado en `RoleSwitcherMenu` + nuevas entradas **Planeaciones Docentes** y **Banco de Preguntas** en `/admin` y `/docente`.

### Cierre Complementario de Fase 5C — Gobernanza de Planeaciones, Formularios en Pestañas `FormTabs` y Sembradores CLI
1. **Aprobación configurable de planeaciones y alcance estricto de Coordinación (`989f855`):**
   - Nuevo campo `lessonPlanApprovalMode` (`COORDINATOR_REVIEW` | `AUTO_APPROVE`) en `InstitutionalSettings` (`cfg_institucion.normative_rules_json`, configurable en **Configuración Global → Evaluación 5D**): permite alternar entre revisión tradicional por Coordinación Académica o aprobación y publicación automática inmediata al enviar.
   - Alcance **`ABAC-09` estricto** en `lesson-plans.service.ts`: el `ACADEMIC_COORDINATOR` consulta y aprueba únicamente las planeaciones de sus grupos asignados (`0` grupos → lista vacía y `403 FORBIDDEN_COORDINATOR_SCOPE`), mientras que `SCHOOL_ADMIN` y `RECTOR` consultan todas las planeaciones del colegio. Verificado (`42/42` unitarias + `6/6` E2E en vivo).
2. **Estándar permanente de formularios extensos en pestañas a ancho completo (`2cb348e`, `9dc5bbb`):**
   - Formalizado en `docs/architecture/ui-ux-standards.md` (Sección 2): todo formulario de creación o edición extenso se abre en pestaña `FormTabs` a ancho completo (sin modales amontonados).
   - Aplicado a **Banco de Preguntas** (`question-bank-manager.tsx`, con cuadrícula de filtros equilibrada 2×3 y botón *Guardar y crear otra*), **Constructor de Evaluaciones en Línea** (`online-assessment-builder.tsx`: modo `inline`, Paso 2 con `FormTabs` *Listado / Nueva Pregunta / Traer del Banco* y revisión de intentos integrada sin modales apilados) y **Planilla Integral 5D** (`integral-5d-gradebook.tsx`: *Actividades MEN y Entregas* con sub-pestañas *Listado / Nueva o Editando Actividad / Entregas Digitales / Evaluación en Línea*, y *Banco de Desempeños* con `LIST` / `FORM`).
3. **Sembradores CLI idempotentes de datos de prueba (`73db1b6`, `ba2907f`):**
   - `pnpm run tenant:seed:lesson-plans -- --slug=<slug> [--replace]` (`scripts/seed-sample-lesson-plans.ts`): habilita `allow_lesson_plans` y siembra 12 planeaciones MEN en 5 estados (`SUBMITTED`, `PUBLISHED`, `APPROVED`, `CHANGES_REQUESTED`, `DRAFT`).
   - `pnpm run tenant:seed:assessments -- --slug=<slug> [--replace]` (`scripts/seed-sample-assessments.ts`): habilita `allow_online_assessments` y siembra 56 preguntas en el Banco cubriendo los 7 tipos de pregunta, evaluaciones en línea `PUBLISHED` y `DRAFT` (100 pts), intentos de estudiantes (autocalificados + pregunta abierta pendiente de revisión manual) y entregas digitales de ejemplo.

### Verificación Completa Fase 5C
- `pnpm -r run typecheck`: **0 errores** en los 5 paquetes (`shared-types`, `shared-validation`, `backend`, `frontend`).
- Auditoría UI/UX: **0** elementos `<select>` nativos en todos los componentes nuevos y refactorizados.
- `pnpm --filter @cincod/backend run test`: **42/42 pruebas unitarias aprobadas** (`15` Fase 5A + `7` Fase 5B + `9` Fase 5C-1 + `11` Fase 5C-2).
- `pnpm run tenant:migrate:all -- --version=phase5c-integral5d-assessments`: `SUCCESS (1/1)` sobre `db_cincod_demo` sin `--accept-data-loss`.
- Suites E2E en vivo contra MariaDB 11 + Chromium PDF: **14/14** (Fase 5C integral + Evaluaciones + Portal Estudiante) + **6/6** (`lessonPlanApprovalMode` + `ABAC-09` estricto) aprobadas.

---

## 2.13 Cierre de Sesión (2026-12-28): Menú de Usuario, Cambio de Contraseña Segura, Expiración de Sesión, Login Contraseña Predeterminada, SMTP Multinivel + Google OAuth 2.0 (XOAUTH2) y Semilla Integral de los 3 Sistemas de Calificación

1. **Menú desplegable de usuario y Cambio de contraseña segura (`user-profile-menu.tsx`, `change-password-panel.tsx`, `user-profile-panel.tsx`, `tenant-auth.controller.ts`, `tenant-auth.service.ts`):**
   - El chip de usuario en la cabecera de `/admin`, `/docente` y `/familia` despliega un menú con **Perfil**, **Cambio de contraseña** y **Salir** (retirando el botón independiente redundante `Salir` y soportando cierre por clic externo/`Escape` y deep-link `?tab=PASSWORD`).
   - Nuevo formulario full-width **Cambio de Contraseña** en `FormTabs` dentro de `UserProfilePanel`: validación en tiempo real (`securePasswordSchema` y `changePasswordSchema` en `@cincod/shared-validation`), medidor visual de fortaleza de 4 niveles, checklist interactivo de 7 requisitos, generador criptográfico (`crypto.getRandomValues`) con copia al portapapeles, ver/ocultar contraseña, opción de revocar otras sesiones y bloqueo solo lectura en Vista Previa de Rol.
   - Endpoint `POST /api/auth/me/password` con verificación Argon2id, re-hash Argon2id, rotación de cookie HttpOnly `cincod_rt`, auditoría (`AUTH_PASSWORD_CHANGED` / `AUTH_PASSWORD_CHANGE_FAILED`) y redacción en logs Pino (`currentPassword`, `confirmPassword`, `smtpPassword`, `oauthClientSecret`).
2. **Expiración de token con alerta previa y redirección al login (`session-expiry.ts`, `session-expiry-monitor.tsx`, `providers.tsx`, `api.ts`, `toast-provider.tsx`, `notification-bell.tsx`, `auth.store.ts`):**
   - Interceptor global en `apiFetch` y `apiDownloadBlob` ante `401` en rutas autenticadas + vigilancia proactiva del claim `exp` del JWT (temporizador + `visibilitychange`/`focus`) y cierre limpio de SSE.
   - Muestra una sola alerta deduplicada (`ToastProvider` + aviso modal con botón *Ir al login ahora*), silencia errores secundarios paralelos, limpia cookie residual y redirige a `/login` o `/superadmin-login` tras 2 s.
3. **Login con Contraseña predeterminada y Correo + OTP de segundo (`login/page.tsx`, `superadmin-login/page.tsx`, `public-registration-wizard.tsx`):**
   - Reordenadas pestañas y estado inicial a `PASSWORD` en el login institucional, consola SuperAdmin y acceso de acudiente en inscripciones web.
4. **Configuración SMTP Multinivel (`adm_smtp_config` + `cfg_smtp`), clave `SMTP_ENCRYPTION_KEY` en `.env` y Google OAuth 2.0 (`XOAUTH2`):**
   - Clave dedicada `SMTP_ENCRYPTION_KEY` (64 hex = 32 bytes) en `.env` / `.env.example` con respaldo transparente a `APP_KEK_V1` en `EnvelopeCryptoService` (`encryptSmtpSecret` / `decryptSmtpSecret`).
   - Tablas `db_cincod.adm_smtp_config` (Global SuperAdmin) y `db_cincod_{slug}.cfg_smtp` (opcional propio por colegio con cascada `Colegio propio → Plataforma global → Respaldo .env` y caché de 30 s en `MailService`).
   - Integración completa **Google OAuth 2.0 (Gmail SMTP XOAUTH2)** con callback único multi-tenant `GET /api/oauth/google/smtp/callback` (exento en `TenantResolutionMiddleware`, cabecera `location` reenviada en proxy Next.js, `state` firmado HMAC-SHA256 con protección anti Open-Redirect, renovación automática con caché del `access_token` y transporte Nodemailer `auth.type = 'OAuth2'`).
   - Endpoints `GET/PATCH /api/superadmin/smtp`, `POST .../test`, `POST .../oauth/google/start`, `DELETE .../oauth/google` y equivalentes en `/api/admin/smtp` (`school_config:update`).
   - Componente reutilizable `SmtpConfigManager` (`apps/frontend/src/components/settings/smtp-config-manager.tsx`, modo oscuro en `/superadmin` → *Correo SMTP Global* y modo institucional en `/admin` → *Correo SMTP*) con selector **Google OAuth 2.0 vs SMTP Estándar**, 8 presets rápidos, panel de URLs copiables para Google Cloud Console y diagnóstico real de conexión y envío.
5. **Sembrador integral de datos de ejemplo para los 3 sistemas de calificación (`scripts/seed-sample-grading-profiles.ts`):**
   - Nuevo script idempotente `pnpm run tenant:seed:grading-profiles -- --slug=<slug>` que complementa `tenant:seed:performances`, `tenant:seed:lesson-plans` y `tenant:seed:assessments` poblando datos de ejemplo en `PARTIAL_SIMPLE` (3 parciales + notas), `PERFORMANCE_ONLY` (desempeños numéricos, Preescolar cualitativo Decreto 2247 y ajustes PIAR Decreto 1421), `INTEGRAL_5D` (esquema GLOBAL 100% con `EVAL_PERIODO`, actividades MEN vinculadas N:M + notas + definitivas con nivelación) y `eva_convivencia_periodo`.
6. **Verificación y Despliegue en Producción (`185.240.88.10` · `app.nexuscloud.com.co`):**
   - `pnpm -r run typecheck`: **0 errores** (5 proyectos); `nest build`: **0 errores**; **54/54 pruebas unitarias backend** + **4/4 pruebas unitarias frontend** aprobadas.
   - Publicado en producción bajo usuario `deploy` con configuración de `SMTP_ENCRYPTION_KEY` y Google OAuth 2.0 (`https://app.nexuscloud.com.co/api/oauth/google/smtp/callback`) y datos de ejemplo cargados en `santajuliana` para los 3 modelos de calificación, planeaciones, banco de preguntas (7 tipos) y evaluaciones en línea.

---

## 2.14 Cierre de Sesión (2026-12-28 — Ajuste Puntual UX en Inscripciones)

- **Reordenamiento de pestañas y apertura predeterminada en `InscriptionsManager` (`apps/frontend/src/components/admin/academic/inscriptions-manager.tsx`):**
  - Nuevo orden oficial en `FormTabs`: **`Nueva Inscripción (3 Pasos)` (`WIZARD`) → `Bandeja de Inscritos` (`LIST`) → `Solicitudes Web` (`WEB_REQUESTS`) → `Matrícula Masiva` (`BULK_ENROLL`)**, dejando `WIZARD` como pestaña inicial predeterminada (`initialTab = 'WIZARD'`).
  - Precarga automática de la cascada inicial del Paso 1 (`Año Lectivo` `INSCRIPCION`/`VIGENTE` → `Sede` → `Jornada` → `Grado`) al finalizar `loadAllData`, sin sobreescribir el estado del asistente cuando se recargan datos en medio de los pasos (p. ej. al vincular acudientes en Paso 3).
  - **Flujo continuo al finalizar inscripción (`submitInscription`):** al confirmar el registro, recarga cupos y contadores actualizados (`loadAllData`), conserva la notificación toast y reinicia inmediatamente el asistente en **Nueva Inscripción (3 Pasos)** (Paso 1 limpio, con scroll al inicio). Si se registró directamente en estado `MATRICULADO`, muestra un aviso descartable con acceso rápido **Ver Ficha PDF** sobre el Paso 1.
- **Enrutamiento y accesos directos consistentes (`apps/frontend/src/app/(admin)/admin/page.tsx`, `apps/frontend/src/components/admin/school-executive-dashboard.tsx`):**
  - Al ingresar a **Inscripciones** desde el menú lateral, navegación general o botón **Inscripciones** de la cabecera del Dashboard, abre directamente en `Nueva Inscripción (3 Pasos)` (`WIZARD`).
  - Los enlaces explícitos a la bandeja o flujos específicos (*Volver a Bandeja de Inscritos*, *Ver Inscritos en Inscripciones*, *Ir a Bandeja e Inscripciones*, tarjetas KPI del Dashboard y alertas SSE `section=INSCRIPTIONS`) mantienen su pestaña dedicada (`LIST`, `WEB_REQUESTS` o `BULK_ENROLL`).
- **Verificación:** `pnpm -r run typecheck` aprobado con **0 errores** en los 5 proyectos del workspace (`0` `<select>` nativos).

---

## 2.15 Importador CLI Reutilizable AVACOL → CINCO D (`tenant:import:avacol`) y Migración Histórica Completa `avacol_pioxii` (2007–2027)

- **Nuevo script CLI idempotente (`scripts/import-avacol-tenant.ts`, comando `pnpm run tenant:import:avacol`):**
  - Soporta `--source-db=<avacol_*>`, `--slug=<slug>`, `--all-years` o `--years=2025,2026,2027`, `--grading-profile=PARTIAL_SIMPLE|PERFORMANCE_ONLY|INTEGRAL_5D`, `--use-informe-final=true|false`, `--copy-admin-password-from=<db>` y `--import-attendance=true|false`.
  - Extrae automáticamente escudo institucional embebido en `sg_configuracion.logo` (`doc_archivos` + `storage/tenants/{slug}/branding/`), estructura institucional completa (`aca_sedes`, `aca_jornadas`, `aca_grados` marcando activos solo los usados en años `VIGENTE`/`INSCRIPCION`, `aca_catalogo_grupos`, `aca_grupos`, `aca_areas`, `aca_asignaturas`, `aca_mallas_curriculares`), personal multi-rol con único `RECTOR` activo, `aca_docentes`, `aca_carga_docente`, `aca_asignacion_coordinadores`, estudiantes SIMAT, acudientes con regla estricta de acudiente principal único, matrículas deduplicadas por `(estudiante, año)` con continuidad `previous_enrollment_id`, banco de desempeños (`eva_desempenos_aprendizaje`), notas por desempeño (`eva_notas_desempenos` enlazadas vía `COALESCE(db.id_matricula, b.id_matricula)`), calificaciones de periodo (`eva_calificaciones_periodo`, marcando Preescolar como `QUALITATIVE` Decreto 2247), **Informe Final** (`eva_calificaciones_finales`, respetando el juicio de `sg_boletin.informe_final`), convivencia (`eva_convivencia_periodo`) y asistencias (`asi_asistencias`).
  - Procesa año por año dentro de transacciones InnoDB por lote y aplica **normalización tramo a tramo de la escala histórica `1.0–10.0` (`id_escalaestado = 1`, años `2010–2012`) hacia `1.0–5.0`** preservando el nivel nacional exacto (`BAJO`, `BASICO`, `ALTO`, `SUPERIOR`) y corrigiendo errores históricos de punto decimal.
- **Colegio `pioxii` (`db_cincod_pioxii`, `http://pioxii.localhost:3100`) aprovisionado e importado completo (`2007–2027`, 21 años):**
  - Institución: `INSTITUCION EDUCATIVA PIOXII` (`I. E. PIO XII`, DANE `186001000175`, NIT `891201442-8`, Mocoa — Putumayo, Rector `JAMES NOLBERTO MEZA SEVILLANO`).
  - Configuración: `grading_profile = PERFORMANCE_ONLY`, `promotionRuleType = INFORME_FINAL_SOLO` (umbral `1` asignatura, `maxAbsencePercent = 30%`), escala `1.0–5.0` a `1` decimal (`1.0–2.9 Bajo`, `3.0–3.9 Básico`, `4.0–4.5 Alto`, `4.6–5.0 Superior`), Preescolar `QUALITATIVE` sin nota numérica en boletín.
  - Volumen verificado (`5m 54s`, `0` notas fuera de rango): `21` años lectivos, `1,822` grupos, `950` asignaciones de coordinadores, `14,495` cargas docentes, `3,721` ítems de malla, `72` periodos, `216` usuarios de personal (`182` docentes), `15,261` estudiantes, `11,787` acudientes (`16,391` vínculos), `59,436` matrículas (`44,175` con continuidad enlazada), `12,175` desempeños, `2,320,201` notas por desempeño, `1,745,497` calificaciones de periodo, `463,988` registros de Informe Final, `118,016` convivencias y `131,631` asistencias.
- **Verificación:** `pnpm -r run typecheck` aprobado con **0 errores** en los 5 proyectos del workspace.

---

## 2.16 Cierre de Sesión (2026-12-30): Dashboard de Alistamiento de Años Lectivos, Navegación Multi-Pestaña `/admin`, Entrega 1 Formatos PDF, Segundo Escudo, Pie de Página PDF y Perfil de Matrícula SuperAdmin

1. **Años Lectivos — Pestaña de Histórico + Dashboard de Alistamiento (`academic.service.ts`, `academic.controller.ts`, `academic-structure-manager.tsx`, `academic-year-readiness-dashboard.tsx`):**
   - Reorganizado **Años Lectivos** en 3 pestañas (`Años Activos y Alistamiento`, `Histórico de Años` y `Registrar / Editar Año Lectivo`).
   - Nuevo endpoint `GET /api/academic/years/readiness` y tablero `AcademicYearReadinessDashboard` que evalúa **13 variables requeridas en 4 categorías** (Estructura y Oferta, Plan de Estudios y Planta, Evaluación 5D y SIEE, Matrículas y Operación) para el año `INSCRIPCION` o `VIGENTE` con barra de progreso, badges de estado y navegación directa a cada módulo pendiente.
2. **Navegación en Pestañas Multi-Módulo exclusivo `/admin` (`workspace-tab-bar.tsx`, `accordion-sidebar-shell.tsx`, `admin/page.tsx`, `docs/architecture/ui-ux-standards.md` Sección 11):**
   - Barra de pestañas horizontales integrada opcionalmente en `AccordionSidebarShell` y activada únicamente en `/admin` (`Inicio` fija + hasta 10 pestañas cerrables con clic medio/botón ×, persistencia en `sessionStorage` por tenant/usuario/rol y limpieza automática al cambiar rol en Vista Previa o cerrar sesión).
3. **Formatos Documentales PDF — Entrega 1 y Gobernanza SuperAdmin (`template-studio.service.ts`, `templates.controller.ts`, `document-template-studio.tsx`, `default-document-templates.ts`, `superadmin.service.ts`, `superadmin.controller.ts`, `tenant-manage-panel.tsx`):**
   - Nueva pestaña rápida **`Formatos`** (primera/predeterminada en `DocumentTemplateStudio`, sin casillas de firmas — mantenidas en *Firmas y Autoridades*): selección directa de diseño por nivel (Transición/Preescolar cualitativo predeterminado en colegios nuevos, Primaria, Secundaria, Media, CLEI), Informe Final y **modelo unificado de Certificados** (`cert_formato_01`, `cert_formato_02` sincronizados simultáneamente en `CERTIFICADO_ESTUDIO`, `CERTIFICADO_NOTAS` y `CERTIFICADO_MATRICULA`), más toggles de municipio en certificados, puestos en Transición, segundo escudo y color de informes vía `PUT /api/templates/formats-matrix`.
   - Gobernanza SuperAdmin en `db_cincod.ten_colegios.template_policy_json` (`GET/PATCH /api/superadmin/tenants/:id/template-policy` + sección en `TenantManagePanel`) controlando qué tipos de informe puede cambiar el colegio y cuáles permanecen fijos por plan.
4. **Escudo Institucional + Segundo Escudo bidireccional y Corrección de Pie de Página PDF (`school-admin.controller.ts`, `admin/page.tsx`, `document-composition.engine.ts`, `pdf-renderer.service.ts`):**
   - Corregido el botón *Escudo Institucional* para abrir directamente `INSTITUTION → LOGO` (no `GOVERNANCE`), añadida la carga/eliminación del **Segundo Escudo / Escudo Nacional** bajo el escudo principal con sincronización bidireccional hacia `cfg_plantillas.secondary_logo_file_id` y corregido el error 500 en `PATCH /api/admin/school-config`.
   - Reubicado el pie de página institucional (datos de contacto y nota) fuera del flujo flotante del cuerpo hacia el `footerTemplate` nativo de Chromium al borde inferior real de cada hoja: contacto/nota alineado a la izquierda y `Página X de Y` alineado a la derecha (verificado visualmente en PDF renderizado).
5. **Gobernanza SuperAdmin de Perfil de Matrícula (`BASIC` vs `COMPLETE`) y Plan Guardado para Fase 7B (`packages/shared-types`, `packages/shared-validation`, `prisma/master/schema.prisma`, `superadmin.service.ts`, `superadmin.controller.ts`, `tenant-manage-panel.tsx`, `docs/architecture/enrollment-complete-profile-plan.md`):**
   - Agregadas columnas `enrollment_profile` (`ENUM('BASIC','COMPLETE') DEFAULT 'BASIC'`) y `enrollment_policy_json` en `db_cincod.ten_colegios`.
   - `BASIC` permanece predeterminado para todos los colegios; `COMPLETE` queda reservado para planes superiores (`PREMIUM`/`ENTERPRISE` o override SuperAdmin) con 6 bloques internos configurables (`SIMAT_IDENTITY`, `HEALTH_EMERGENCY_INCLUSION`, `FAMILY_NUCLEUS`, `SOCIOECONOMIC_SIMPADE`, `ACADEMIC_ORIGIN`, `REQUIREMENTS_PHOTO`) y regla inmutable `applyToPublicPortal: false` (el portal público `/inscripciones` permanece siempre ágil).
   - Endpoints `GET/PATCH /api/superadmin/tenants/:id/enrollment-config` y pestaña **`Perfil de Matrícula`** en `TenantManagePanel`. El formulario avanzado en `/admin` quedó especificado en [enrollment-complete-profile-plan.md](file:///c:/Users/jjbur/OneDrive/Documentos/PROYECTOS/CINCO%20D/docs/architecture/enrollment-complete-profile-plan.md) e integrado en la **Fase 7B** del plan único.

---

## 3. Estado de Base de Datos y Multi-Tenancy

- **BD Maestra:** `db_cincod` (MariaDB 11 en `localhost:3306`).
- **BD por Colegio:** `db_cincod_{slug}` (tenants locales activos: `db_cincod_demo` migrado de `avacol_santajuliana`, y `db_cincod_pioxii` migrado completo `2007–2027` desde `avacol_pioxii`), **prefijo funcional de 3 letras + `_`** en todas las tablas.
- **Cambios de esquema tenant acumulados desde `7a1af91` (aplicables automáticamente vía `pnpm run tenant:migrate:all`):**
  - `est_estados_matricula` (catálogo oficial de 8 estados de matrícula + sincronización idempotente).
  - `aca_catalogo_grupos` (catálogo SIMAT de grupos `01, 02, 03` + `is_active`).
  - `est_matriculas.origin_type` y `est_matriculas.previous_enrollment_id` (clasificación `NUEVO` / `ANTIGUO` y continuidad).
  - `aca_anios_lectivos.status` (`ENUM('INSCRIPCION','VIGENTE','FINALIZADO')` + índice y sincronización idempotente).
  - `est_requisitos_matricula`, `est_matricula_requisitos`, `est_matriculas.observations` y `est_matriculas.requirements_category` (catálogo de requisitos por nivel con 33 ítems base sembrados automáticamente, checklist y observaciones en Ficha PDF).
  - `cfg_colegio.login_background_file_id` (imagen de fondo de pantalla completa para pantallas de login).
  - `cfg_informes` (estado local `is_enabled` y `custom_description` por informe autorizado en el colegio).
  - `aca_asignacion_coordinadores`, `seg_usuarios.signature_*` y `cfg_firmantes_documentos` (Bloque 1: coordinadores anuales por grupo `ABAC-09` + banco centralizado de firmas `SCHOOL_INTERNAL` y sincronización `scripts/lib/sync-signatures.ts`).
  - `cfg_plantillas` (identidad documental compartida: encabezado/pie predeterminados, segundo escudo y banner membrete) y `cfg_plantillas_documento` (Bloque 2: diseño, firmas y opciones independientes por informe y nivel educativo + semilla idempotente `scripts/lib/default-document-templates.ts`).
  - `seg_solicitudes_registro` (`radicado_code VARCHAR(40) UNIQUE`, estado `CANCELLED` en `status` e índice no-único en `created_user_id` para multi-hijo/re-postulación, sincronizado con pre-paso seguro MariaDB en `scripts/lib/sync-public-registration-schema.ts`).
  - `db_cincod.tpl_plantillas` (extendido con `document_kind`, `layout_code`, `render_engine`, `exclusive_tenant_id`, `is_active`, `sort_order`; 3 paquetes y 9 plantillas sincronizados) y `db_cincod.mod_catalogo_informes` (20 informes globales vinculados a módulos, sincronizados con `pnpm run db:seed:master`).
  - **Fase 5A (Multi-Modelo `PARTIAL_SIMPLE`):** `db_cincod.ten_colegios` (`grading_profile` + 5 banderas `allow_*`); en tenant: `eva_escalas_5d` (`academic_year_id`, `max_absence_percent`, `allow_partial_weights`, `enable_behavior_grading`, `period_recovery_rule`, `show_recovery_badge_on_report`, `RoundingMode.NONE`), `eva_desempenos_5d.national_level`, `eva_periodos` (`code`, `recovery_opens_at`, `recovery_closes_at`), `eva_actividades` (`activity_kind`, `order_index`, `weight_pct` nullable), `eva_notas_actividades.graded_by_id`, `eva_calificaciones_periodo` (`recovery_date`, `recovery_observation`, `is_recovered`, `absence_alert`), `eva_calificaciones_finales` (`final_exam_score`, `total_absences`, `promotion_status`) y nueva tabla `eva_convivencia_periodo` + backfill idempotente en `scripts/lib/sync-grading-phase5a.ts`.
  - **Fase 5B (Multi-Modelo `PERFORMANCE_ONLY`):** en tenant: nuevas tablas `eva_siee_niveles`, `eva_desempenos_aprendizaje`, `eva_notas_desempenos` y `eva_ajustes_piar_periodo`; columnas `is_qualitative`, `qualitative_code`, `qualitative_label`, `is_piar_evaluated` en `eva_calificaciones_periodo` + sincronización idempotente en `scripts/lib/sync-grading-phase5b.ts`.
  - **Fase 5C (Ampliada `INTEGRAL_5D` + Planeaciones + Evaluaciones en Línea):** en maestro `db_cincod.ten_colegios.allow_online_assessments`; en tenant: 12 tablas nuevas (`eva_esquemas_componentes`, `eva_actividad_desempenos`, `eva_entregas_actividades`, `eva_planeaciones`, `eva_planeacion_desempenos`, `eva_planeacion_actividades`, `eva_planeacion_act_desemp`, `eva_planeacion_historial`, `eva_banco_preguntas`, `eva_evaluaciones_linea`, `eva_evaluacion_preguntas`, `eva_evaluacion_intentos`, `eva_evaluacion_respuestas`) + extensiones en `eva_componentes_5d`, `eva_actividades`, `eva_escalas_5d` y sincronización idempotente en `scripts/lib/sync-grading-phase5c.ts`.
  - **SMTP Multinivel + Google OAuth 2.0 (2026-12-28):** en maestro `db_cincod.adm_smtp_config` y en tenant `db_cincod_{slug}.cfg_smtp` (credenciales y `refresh_token` cifrados AES-256-GCM con `SMTP_ENCRYPTION_KEY` de `.env`).
  - **Gobernanza SuperAdmin de Plantillas y Perfiles de Matrícula (2026-12-30):** en maestro `db_cincod.ten_colegios` nuevas columnas `template_policy_json` (`JSON NULL`), `enrollment_profile` (`ENUM('BASIC','COMPLETE') DEFAULT 'BASIC'`) y `enrollment_policy_json` (`JSON NULL`), sincronizadas en MariaDB 11.
- **Despliegue en producción (`185.240.88.10`):** automatizado mediante `/usr/local/bin/update-cinco-d.sh` (versionado en `scripts/deploy-update.sh`, ejecuta respaldo SQL automático de `db_cincod*`, `git pull --ff-only`, `pnpm install`, build `@cincod/shared-types` / `@cincod/shared-validation`, `prisma:generate`, `prisma db push` maestro + `db:seed:master`, `tenant:migrate:all`, build backend/frontend, reinicio selectivo de `cincod-*` en PM2 y verificación HTTP).

---

## 4. Decisiones Técnicas Vigentes

1. Puertos locales: Frontend `3100` (`http://demo.localhost:3100`), Backend `4100` (`http://localhost:4100/api`), MariaDB `3306` (`3000` y `4000` reservados; Apache 2.4 solo producción).
2. Windows 11 ARM64 + Node 24: `engineType = "binary"` en Prisma, `crypto.argon2Sync`, recompilar `@cincod/shared-types` / `@cincod/shared-validation` si cambian, no ejecutar `next build` mientras `next dev` esté activo.
3. Git: commits locales descriptivos en `main`, **NO ejecutar `git push`** sin autorización explícita del usuario.

---

## 5. Siguiente Paso Exacto (Plan Maestro Único Consolidado)

> Fuente de verdad sincronizada con [phase-action-plan.md](file:///c:/Users/jjbur/OneDrive/Documentos/PROYECTOS/CINCO%20D/docs/architecture/phase-action-plan.md).

1. **Siguiente inmediato — Fase 7 (Convivencia Ley 1620, Orientación / PIAR Cifrado y Reportes SIMAT / SIMPADE):**
   - Observador del estudiante (`cnv_observador`, situaciones Tipo I/II/III, actas y compromisos).
   - Fichas de Orientación y PIAR cifradas con **AES-256-GCM** (`cnv_fichas_orientacion_piar`) y auditoría `seg_acceso_sensible`.
   - Importación/Exportación oficial **SIMAT / SIMPADE** (CSV/XLSX).
2. **Fase 7B — Matrícula Completa Interna (`/admin`) y Entrega 2 de Formatos PDF:**
   - **Matrícula Completa Interna en `/admin`** (ver detalle completo en [enrollment-complete-profile-plan.md](file:///c:/Users/jjbur/OneDrive/Documentos/PROYECTOS/CINCO%20D/docs/architecture/enrollment-complete-profile-plan.md)):
     - Activada únicamente para colegios con `ten_colegios.enrollment_profile = COMPLETE` (planes `PREMIUM`/`ENTERPRISE` o override SuperAdmin); `BASIC` continúa como flujo ágil predeterminado y el portal público `/inscripciones` permanece **siempre básico/ágil**.
     - Columnas mínimas en tenant: `est_estudiantes.photo_file_id` y `est_estudiantes.extended_profile_json`, reutilizando el resto de columnas SIMAT/Decreto 1421/Acudientes/Requisitos/SIMPADE ya existentes.
     - Asistente interno de 6 bloques configurables en `FormTabs` (Oferta/Procedencia, Identificación/Residencia SIMAT, Salud/Emergencia/Inclusión Decreto 1421, Núcleo Familiar Madre/Padre/Acudiente 1-clic, Socioeconómico SIMPADE/PAE/Transporte, Foto y Checklist de Requisitos), precarga de estudiantes antiguos/preinscritos y `FICHA_MATRICULA` PDF extendida con foto.
   - **Entrega 2 de Formatos PDF:**
     - `CARNET_ESTUDIANTE` (2 plantillas con foto del estudiante y QR verificable).
     - `CERTIFICADO_INSCRIPCION` (toggle ya preparado en `Formatos`).
     - Ampliación de diseños visuales adicionales de boletín por nivel.
3. **Fase 8 — Complemento Portal Familias (`/familia`), Finanzas / Cartera y Horarios:**
   - Consulta autenticada ABAC Familiar de boletines PDF con QR, desempeños parciales 5D, asistencia y observador autorizado (sobre la base ya operativa de **Actividades y Evaluaciones** de Fase 5C).
   - Módulo opcional de facturación/cartera escolar (`fin_*`) y generador de horarios.
4. **Fase 9 (Final) — Dashboards Especializados por Rol (`RoleDashboardDispatcher`), Endurecimiento y Despliegue:**
   - Implementar los endpoints agregados y tableros en vivo en las ranuras ya preparadas de `RoleDashboardDispatcher`:
     - **Coordinador Académico:** avance de digitación docente por periodo, alertas de cierre de ventanas ABAC, bandeja de planeaciones docentes pendientes de revisión (Fase 5C) y riesgo académico/nivelaciones.
     - **Coordinador de Convivencia:** alertas de inasistencia crítica, casos Ley 1620 abiertos, semáforo SIMPADE y PQRS asignadas.
     - **Secretaría Académica:** inscripciones web pendientes, requisitos SIMAT faltantes, expedientes incompletos (`COMPLETE`), cuentas por aprobar y volumen de certificados emitidos.
     - **Orientación / PIAR:** seguimiento de estudiantes PIAR (Decreto 1421), alertas tempranas SIMPADE y casos confidenciales.
     - **Estudiante y Acudiente (`/familia`):** progreso por periodo, alertas de inasistencia, boletines recientes y comunicados.
     - **Refinamiento del Dashboard Docente (`/docente`):** integrar estado de planeaciones enviadas y alertas de convivencia/PIAR de sus grupos.
   - Pruebas integrales de seguridad/aislamiento multi-tenant, endurecimiento y respaldo cifrado.
