# SESSION HANDOFF — CINCO D (5D)

> **Última actualización:** 2026-12-15  
> **Rama Git:** `main` (repositorio remoto `https://github.com/jjburgose/cinco-d.git`, formato `object-format=sha256`)  
> **Estado Git:** `main` sincronizada con `origin/main` tras el cierre de Fases 1–4 + Consola SuperAdmin SaaS (futuros `git push` solo se ejecutan cuando el usuario lo indique explícitamente).

---

## 1. Estado General

- **Fases completadas:** **Fase 1, Fase 2, Fase 3, Fase 4 de 9 + Consola SuperAdmin SaaS Completa** (100% funcionales, compiladas y verificadas en vivo contra MariaDB 11).
- **Fase actual lista para iniciar:** **Fase 5 de 9 — Motor Parametrizable de Calificaciones 5D y Asistencia**.
- **Avance estimado global del proyecto:** **~52%** (4 de 9 fases + Plano de Control SuperAdmin completo; ver [phase-action-plan.md](architecture/phase-action-plan.md)).

| Fase | Estado | Resumen |
| :--- | :--- | :--- |
| Fase 1 — Arquitectura y Modelado | Completada | Monorepo, ER, `schema.prisma` master/tenant, RBAC/ABAC, contratos REST. |
| Fase 2 — Infraestructura Multi-Tenant | Completada | `pnpm` + Turborepo, Apache 2.4 prod, Dual Prisma LRU, scripts CLI y presets. |
| Fase 3 — Auth, RBAC, White-Label, Landing, UX y SuperAdmin SaaS | Completada | Login dual Argon2id/OTP, registro configurable, White-Label, landing modular, SSE, `DataTable`, Institución + Sedes (`aca_sedes`) y **Plano de Control SuperAdmin completo** (Dashboard ejecutivo, gestión de colegios en 4 pestañas con sincronización en vivo `ten_modulos_habilitados → cfg_modulos`, suscripciones/límites, plantillas PDF, salud técnica BD, editor de catálogo global, migraciones en bucle en 1 clic, auditoría maestra y equipo SuperAdmin). |
| **Fase 4 — Estructura Académica y Matrículas (SIMAT/SIMPADE)** | **Completada** | Años lectivos, jornadas, grados/CLEI, grupos con control transaccional `SELECT ... FOR UPDATE`, áreas/asignaturas/malla curricular, planta y carga docente (`ABAC-01`), ficha integral SIMAT/Decreto 1421, acudientes, traslados atómicos, retiros SIMPADE, perfil preventivo cifrado AES-256-GCM (`aud_datos_sensibles`) y Dashboard ejecutivo `/admin`. |
| **Fase 5 — Motor 5D y Asistencia** | **Siguiente** | Escala parametrizable (`eva_escalas_5d`, `eva_desempenos_5d`, `eva_componentes_5d`), periodos académicos con ventanas ABAC-02/ABAC-03 (`eva_periodos`), planillas docentes 5D y toma de asistencia (`asi_asistencias`). |
| Fases 6 a 9 | Pendientes | Plantillas PDF + QR → Convivencia/PIAR/SIMAT/SIMPADE/Familias → Finanzas/Horarios/Admisiones → Calidad y despliegue. |

---

## 2. Lo que se completó en la Fase 4 de 9

### `packages/shared-types` & `packages/shared-validation`
- Catálogos compartidos: `DOCUMENT_TYPES`, `BIOLOGICAL_SEX_VALUES`, `EDUCATION_LEVELS`, `SIMAT_EDUCATION_MODES`, `MEDIA_CHARACTERS`, `ENROLLMENT_STATUSES`, `DROPOUT_RISK_LEVELS`, `GUARDIAN_RELATIONSHIPS` y `ErrorCode.GROUP_CAPACITY_EXCEEDED`.
- Esquemas Zod completos con mensajes en español para: Años lectivos, Jornadas, Grados/CLEI, Grupos académicos, Áreas, Asignaturas, Malla curricular (y clonación entre años), Planta docente, Carga docente, Estudiantes (ficha SIMAT/Decreto 1421), Acudientes, Vínculo estudiante-acudiente, Matrículas, Traslados, Retiros SIMPADE, Causas de retiro y Perfil preventivo SIMPADE.
- Compilados correctamente con `pnpm --filter @cincod/shared-types --filter @cincod/shared-validation run build`.

### `apps/backend` (NestJS 11 — Puerto `4100`, `/api`, Swagger `/api/docs`)
- **ABAC (`src/modules/rbac/abac.service.ts`):**
  - `ABAC-04`: alcance estricto por sede (`seg_usuario_roles.campus_id`, error `403 FORBIDDEN_CAMPUS_SCOPE`).
  - `ABAC-01`: resolución de perfil docente (`aca_docentes`) para carga académica propia.
- **Corrección transversal en `AuditService` (`src/core/audit/audit.service.ts`):**
  - Serialización segura de `Prisma.Decimal` (`.toJSON()`), `Date` (`.toISOString()`) y `bigint` en `redactSensitive()` antes de persistir en `aud_eventos`.
- **Módulo Académico (`src/modules/academic/`):**
  - `AcademicController` & `AcademicService` bajo `/api/academic`:
    - `GET /summary`, `GET /campuses`.
    - `CRUD /years` + `POST /years/:id/set-current` (transacción atómica para único año vigente).
    - `CRUD /shifts` (`aca_jornadas`) y `CRUD /grades` (`aca_grados` con soporte tradicional, CLEI y Media Técnica/Académica).
    - `CRUD /groups` (`aca_grupos`) con validación de `max_capacity >= enrolled_count` bajo `SELECT ... FOR UPDATE` y `POST /groups/:id/recalculate-capacity`.
    - `CRUD /areas` (`aca_areas`), `CRUD /subjects` (`aca_asignaturas`) y `CRUD /curriculum-plans` (`aca_mallas_curriculares`) + `POST /curriculum-plans/clone`.
    - `CRUD /teachers` (`aca_docentes` con asignación automática del rol `TEACHER`), `GET /teacher-candidates`, `CRUD /teacher-assignments` (`aca_carga_docente`, emite alerta SSE en vivo al docente asignado) y `GET /my-load` (`ABAC-01`).
- **Módulo de Matrículas y SIMAT/SIMPADE (`src/modules/enrollments/`):**
  - `StudentsController` (`/api/students`): ficha integral SIMAT/Decreto 1421, indicador adaptativo de completitud SIMAT según `cfg_colegio.normative_rules_json`, y vinculación atómica de acudientes (`POST/DELETE /:id/guardians`).
  - `GuardiansController` (`/api/guardians`): CRUD con escolaridad y ocupación para SIMPADE.
  - `EnrollmentsController` (`/api/enrollments`):
    - `POST /api/enrollments`: control de cupo con bloqueo pesimista **`SELECT ... FOR UPDATE`** sobre `aca_grupos`, cálculo automático de riesgo SIMPADE (`LOW | MEDIUM | HIGH | CRITICAL`), cifrado **AES-256-GCM Envelope Encryption** de factores sensibles (`est_perfiles_simpade`) y alertas SSE para riesgo `HIGH`/`CRITICAL` o cupo lleno.
    - `PATCH /api/enrollments/:id/transfer`: traslado atómico entre grupos del mismo año con doble `SELECT ... FOR UPDATE` en orden determinístico (libre de deadlocks).
    - `PATCH /api/enrollments/:id/withdraw`: retiro oficial tipificado con `est_causas_retiro_simpade`, liberación atómica de cupo bajo `FOR UPDATE` y alerta SSE.
    - `PUT /api/enrollments/:id/simpade` y `POST /api/enrollments/:id/simpade/sensitive`: descifrado AES-256-GCM sujeto a justificación obligatoria y auditoría inmutable en `aud_datos_sensibles` (`ABAC-06`).
    - `GET/POST/PATCH /api/enrollments/withdrawal-causes`.

### `apps/frontend` (Next.js App Router — Puerto `3100`)
- Activada la sección **Gestión Académica 5D** en el menú acordeón izquierdo de `/admin` con deep-linking SSE (`?section=&tab=`):
  - `src/components/admin/academic/academic-structure-manager.tsx`: **Estructura y Grupos** (Años lectivos, Jornadas, Grados/CLEI, Grupos y Cupos con barra de ocupación y sincronización `FOR UPDATE`).
  - `src/components/admin/academic/academic-curriculum-manager.tsx`: **Áreas, Malla y Carga** (Áreas, Asignaturas, Malla curricular con validación 100% por área y clonación, Planta Docente y Carga Académica con autosugerencia de horas).
  - `src/components/admin/academic/enrollments-manager.tsx`: **Estudiantes y Matrículas** (Matrículas con KPIs, traslados, retiros SIMPADE, perfil preventivo y descifrado auditado ABAC-06; Ficha Integral Estudiantes SIMAT/Decreto 1421 en 4 pestañas con progreso SIMAT y acudientes; Directorio de Acudientes y Causas SIMPADE).
- Actualizado `/docente` (`src/app/(teacher)/docente/page.tsx`) para consultar `GET /api/academic/my-load` y listar la carga académica real y direcciones de grupo del docente en `DataTable`.
- 100% cumplimiento de `docs/architecture/ui-ux-standards.md` (`AccordionSidebarShell`, `FormTabs`, `FormField` + `extractFieldErrors`, `ToastProvider`, `DataTable` con imprimir/Excel `.xlsx`, `NotificationBell` SSE e iconografía `lucide-react`).

### `scripts/provision-tenant.ts`
- Actualizado para asignar permisos RBAC por defecto a `RECTOR`, `ACADEMIC_COORDINATOR`, `SECRETARY`, `TEACHER` y `COUNSELOR` conforme a `docs/architecture/rbac-abac-matrix.md`, y crear automáticamente el año lectivo vigente inicial al aprovisionar nuevos colegios.

### Consola SuperAdmin SaaS Completa (Plano de Control `db_cincod`)
- **Backend (`apps/backend/src/modules/superadmin/`):** `GET /overview`, `PATCH /tenants/:id/subscription`, `PUT /tenants/:id/entitlements` (con protección de módulos `isCore` y **sincronización automática en vivo** con `db_cincod_{slug}.cfg_modulos`), `PUT /tenants/:id/templates`, `GET /tenants/:id/health` (telemetría técnica agregada sin datos personales), `POST /tenants/:id/refresh-cache`, `PATCH /modules/:code`, `POST /migrations/run`, `GET /audit` y `GET/POST/PATCH /admins` (mutaciones restringidas a `ROOT_SUPER_ADMIN`).
- **Aprovisionamiento (`scripts/provision-tenant.ts`):** acepta `--plan`, `--max-students`, `--storage-mb` y `--modules`, sincronizando `ten_modulos_habilitados`, `ten_plantillas_habilitadas` y `cfg_modulos` desde la creación del colegio.
- **Frontend (`apps/frontend/src/app/(superadmin)/superadmin/page.tsx` + `src/components/superadmin/tenant-manage-panel.tsx`):** Dashboard ejecutivo SaaS, ficha *Gestionar Colegio* en 4 pestañas (*Módulos Permitidos*, *Suscripción y Límites*, *Plantillas PDF*, *Salud Técnica BD*), aprovisionamiento en 4 pestañas, editor de catálogo global de módulos, ejecutor de migraciones en bucle en 1 clic, tabla `DataTable` de auditoría maestra y gestión de equipo SuperAdmin.
- **Sincronización visual en `/admin`:** los módulos revocados por el SuperAdmin se apagan al instante en `cfg_modulos` y muestran el motivo comercial o plan mínimo requerido.

### Pruebas ejecutadas y aprobadas
- `pnpm -r run typecheck`: **0 errores** en los 5 proyectos del workspace.
- `pnpm --filter @cincod/backend run build`: compilación NestJS limpia (0 errores).
- Suite E2E real contra MariaDB 11 (`db_cincod` + `db_cincod_demo`) ejecutada y aprobada (9/9):
  - Autenticación OTP oficial, catálogos precargados, CRUD completo de estructura académica y malla curricular, carga docente + `ABAC-01` (`/my-load`), ficha SIMAT con completitud 100% tras vincular acudiente, **prueba de concurrencia real (`Promise.all` de 2 matrículas simultáneas en grupo de 1 cupo → 1 `201` + 1 `409 GROUP_CAPACITY_EXCEEDED`)**, cifrado/descifrado AES-256-GCM auditado en `aud_datos_sensibles`, traslado atómico dual `FOR UPDATE` y retiro SIMPADE con liberación de cupo.

---

## 3. Estado de Base de Datos y Multi-Tenancy

- **BD Maestra:** `db_cincod` (MariaDB 11 en `localhost:3306`).
- **BD por Colegio:** `db_cincod_{slug}` (demo: `db_cincod_demo`), **prefijo funcional de 3 letras + `_`** en todas las tablas (`aca_`, `est_`, `eva_`, `asi_`, `cnv_`, `doc_`, `syn_`, `fin_`, `not_`, `aud_`, `cfg_`, `web_`, `seg_`).
- **Migraciones pendientes:** **Ninguna** (todas las tablas `aca_*` y `est_*` ya estaban presentes en `schema.prisma` y sincronizadas en `db_cincod_demo`).

---

## 4. Decisiones Técnicas Vigentes

1. Puertos locales: Frontend `3100` (`http://demo.localhost:3100`), Backend `4100` (`http://localhost:4100/api`), MariaDB `3306` (`3000` y `4000` reservados; Apache 2.4 solo producción).
2. Windows 11 ARM64 + Node 24: `engineType = "binary"` en Prisma, `crypto.argon2Sync`, recompilar `@cincod/shared-types` / `@cincod/shared-validation` si cambian, no ejecutar `next build` mientras `next dev` esté activo.
3. Git: commits locales descriptivos en `main`, **NO ejecutar `git push`** sin autorización explícita del usuario.

---

## 5. Siguiente Paso Exacto

Iniciar la **Fase 5 de 9 — Motor Parametrizable de Calificaciones "5D" y Asistencia**:
1. Esquemas Zod en `packages/shared-validation` para configuración de escala (`eva_escalas_5d`, `eva_desempenos_5d`, `eva_componentes_5d`), periodos académicos (`eva_periodos`), logros (`eva_logros`), actividades (`eva_actividades`), notas (`eva_notas_actividades`, `eva_calificaciones_periodo`, `eva_calificaciones_finales`) y asistencia (`asi_asistencias`).
2. Módulo NestJS `apps/backend/src/modules/grading-5d/` y `apps/backend/src/modules/attendance/` haciendo cumplir estrictamente `ABAC-01` (carga docente), `ABAC-02` (ventana temporal abierta del periodo → `423 PERIOD_ENTRY_WINDOW_CLOSED`) y `ABAC-03` (inmutabilidad de periodo cerrado salvo `grades:modify_closed` con motivo ≥ 15 caracteres + auditoría → `423 GRADE_PERIOD_CLOSED`).
3. Interfaces UI en `/admin` (**Motor Calificaciones 5D**) y `/docente` (**Planillas 5D por Periodo** y **Control de Asistencia**) cumpliendo todos los estándares de `docs/architecture/ui-ux-standards.md`.
