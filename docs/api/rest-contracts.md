# Contratos REST (`/api`) — CINCO D (5D)

Todos los endpoints se exponen bajo el prefijo global `/api` (Backend NestJS en puerto `4100`), documentados automáticamente con OpenAPI/Swagger en `/api/docs` y enrutados desde **Apache 2.4** preservando la cabecera `Host`.

---

## 1. Convenciones Globales de API

### Resolución de Tenant
- **Rutas de Plataforma (`/api/superadmin/**`):** Requieren dominio raíz de plataforma (`cincod.edu.co` o `admin.cincod.local`) y token JWT de `SuperAdmin` emitido contra `db_cincod`.
- **Rutas de Colegio (`/api/**` restantes):** `TenantResolutionMiddleware` extrae el subdominio de `Host` (`{slug}.cincod.edu.co`), valida en `db_cincod` que el tenant esté en estado `ACTIVE` e inyecta el `PrismaClient` de `db_cincod_{slug}`.

### Sobres Estándar de Respuesta y Error

```json
// Respuesta exitosa estándar
{
  "success": true,
  "data": {},
  "meta": { "requestId": "req_01J...", "timestamp": "2026-12-15T14:48:00.000Z" }
}

// Respuesta de error estandarizada (GlobalExceptionFilter)
{
  "success": false,
  "error": {
    "code": "PERIOD_ENTRY_WINDOW_CLOSED",
    "message": "La ventana de ingreso de notas para el Periodo 2 se encuentra cerrada.",
    "details": []
  },
  "meta": { "requestId": "req_01J...", "timestamp": "2026-12-15T14:48:00.000Z" }
}
```

---

## 2. Superadministración SaaS (`/api/superadmin` — `db_cincod`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/superadmin/auth/login` | Login SuperAdmin (correo + contraseña Argon2id) |
| `POST` | `/api/superadmin/auth/email/request-code` | Solicita OTP de 6 dígitos (solo correos activos en `adm_super_admins`) |
| `POST` | `/api/superadmin/auth/email/verify-code` | Verifica OTP y emite JWT + cookie `HttpOnly` Refresh |
| `GET` | `/api/superadmin/overview` | Resumen ejecutivo SaaS: KPIs de colegios, distribución por plan, alertas de vencimiento (≤ 30 días), pool LRU activo y última migración |
| `GET` | `/api/superadmin/tenants` | Lista colegios con plan, límites, módulos permitidos (`ten_modulos_habilitados`) y plantillas permitidas (`ten_plantillas_habilitadas`) |
| `POST` | `/api/superadmin/tenants` | Crea tenant, aprovisiona BD `db_cincod_{slug}`, aplica plan/módulos iniciales, migraciones y preset normativo (`COLOMBIA_MEN` / `GENERIC_LATAM`) |
| `PATCH` | `/api/superadmin/tenants/:id/subscription` | Actualiza plan (`STARTER`/`STANDARD`/`PREMIUM`/`ENTERPRISE`), fechas de vigencia, cupo de estudiantes, cuota MB, dominio personalizado y contacto |
| `PATCH` | `/api/superadmin/tenants/:id/status` | Cambia estado (`ACTIVE`, `SUSPENDED`, `ARCHIVED`) e invalida caché/pool LRU |
| `GET` | `/api/superadmin/tenants/:id/modules-state` | Consulta en vivo el estado real de `cfg_modulos` en la BD aislada del colegio cruzado con `ten_modulos_habilitados`, detectando módulos apagados localmente, faltantes o desalineados (`hasDrift`) |
| `PATCH` | `/api/superadmin/tenants/:id/modules/:code/tenant-state` | Enciende o apaga directamente un módulo permitido en `db_cincod_{slug}.cfg_modulos` sin modificar su permiso de plan (protegiendo `isCore` y bloqueados por plan, auditado en `aud_master_eventos`) |
| `PUT` | `/api/superadmin/tenants/:id/entitlements` | Habilita/bloquea módulos por colegio con motivo auditado y **sincroniza en vivo** `db_cincod_{slug}.cfg_modulos` (protegiendo módulos `isCore` y creando filas faltantes sin sobrescribir apagados manuales) |
| `PUT` | `/api/superadmin/tenants/:id/templates` | Habilita/bloquea paquetes de plantillas PDF por colegio (`ten_plantillas_habilitadas`) |
| `GET` / `PATCH` | `/api/superadmin/tenants/:id/grading-config` | Consulta y actualiza `grading_profile` (`PARTIAL_SIMPLE` \| `PERFORMANCE_ONLY` \| `INTEGRAL_5D`) y banderas de capacidades (`allow_attendance`, `allow_behavior_module`, `allow_piar_adjustments`, `allow_qualitative_levels`, `allow_lesson_plans`), inspeccionando en vivo el SIEE del colegio, exigiendo confirmación explícita (`409`) si existen periodos cerrados y ejecutando `SieePresetService` (`COLOMBIA_MEN`) cuando falta configuración o se solicita |
| `GET` | `/api/superadmin/tenants/:id/health` | Telemetría técnica agregada de la BD aislada (conectividad, latencia y conteos técnicos, sin datos académicos/personales) |
| `POST` | `/api/superadmin/tenants/:id/refresh-cache` | Invalida caché del tenant y reinicia su conexión en el pool LRU |
| `GET` / `PATCH` | `/api/superadmin/modules` / `:code` | Lista y edita catálogo global `mod_catalogo_global` (`minPlan`, descripción, categoría, `defaultOn`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/superadmin/templates` (`.../designs`, `.../designs/:id`) | Lista paquetes globales HTML/CSS → PDF (`tpl_paquetes`) y gestiona diseños nativos o HTML/Mustache sanitizados globales o exclusivos por colegio (`exclusiveTenantId`) |
| `GET` / `PATCH` | `/api/superadmin/smtp` | Consulta y guarda el servidor SMTP global de plataforma (`adm_smtp_config`), estado de cifrado AES-256-GCM con `SMTP_ENCRYPTION_KEY` (`.env`), respaldo `.env` y metadatos Google OAuth 2.0 |
| `POST` | `/api/superadmin/smtp/test` | Verifica conexión TLS/AUTH o Google XOAUTH2 y envía correo HTML de prueba con diagnóstico de latencia y `messageId` |
| `POST` / `DELETE` | `/api/superadmin/smtp/oauth/google/start` · `/api/superadmin/smtp/oauth/google` | Inicia flujo Google OAuth 2.0 con `state` firmado HMAC-SHA256 o revoca/desconecta la cuenta Google global |
| `GET` | `/api/oauth/google/smtp/callback` | Callback único multi-tenant exento de resolución por `Host` (resuelve SuperAdmin o colegio vía `state` firmado), intercambia código por `refresh_token` cifrado con `SMTP_ENCRYPTION_KEY` y redirige al portal de origen |
| `GET` / `POST` | `/api/superadmin/migrations` / `/run` | Consulta historial (`mig_ejecuciones`) y ejecuta migraciones Prisma en bucle sobre todos los colegios activos |
| `GET` | `/api/superadmin/audit` | Consulta auditoría maestra inmutable (`aud_master_eventos`) |
| `GET` / `POST` / `PATCH` | `/api/superadmin/admins` / `:id` | Gestiona equipo `adm_super_admins` (`ROOT_SUPER_ADMIN`, `PLATFORM_OPERATOR`, `SUPPORT_AUDITOR`; mutaciones exclusivas de `ROOT_SUPER_ADMIN`) |

---

## 3. Portal Público, Verificación QR y Registro Configurable (`/api/public`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/public/bootstrap` | Retorna White-Label (`--brand-*`, logos), `cfg_modulos` públicos, `cfg_acceso` público (`allowPublicRegistration`, roles permitidos), `publicEnrollmentLookupEnabled` + `publicEnrollmentLookupYears` (`INSCRIPCION`/`VIGENTE`) y `web_landing_modulos` ordenados con `is_enabled = true` |
| `GET` | `/api/public/landing/posts` | Lista noticias, eventos y comunicados publicados |
| `GET` | `/api/public/landing/memories` | Lista memorias institucionales filtrables por año y categoría |
| `GET` | `/api/public/landing/documents` | Lista documentos de transparencia publicados (PEI, Manual, SIEE) |
| `POST` | `/api/public/pqrs` | Radica una PQRS / contacto y devuelve número de radicado |
| `POST` | `/api/public/register/account/request-otp` | Envía OTP de 6 dígitos (con rate-limit por correo e IP) para crear o iniciar sesión en la cuenta de acudiente |
| `POST` | `/api/public/register/account/verify-otp` | Verifica OTP inicial, crea/activa cuenta de acudiente (`ASPIRANT`, contraseña Argon2id opcional) y emite Access JWT + cookie `HttpOnly` Refresh |
| `POST` | `/api/public/register` | Radica inscripción o registro público (soporta sesión autenticada multi-hijo sin segundo OTP y modo directo; anti-duplicados por documento del estudiante + año lectivo) |
| `POST` | `/api/public/register/verify-otp` | Verificación OTP post-envío (compatibilidad modo directo) |
| `POST` | `/api/public/register/lookup` | Consulta rápida por `radicadoCode` + últimos 4 caracteres del documento devolviendo solo estado sin PII y correo enmascarado (Ley 1581) |
| `GET` | `/api/public/register/my-requests` | Lista todas las inscripciones de la cuenta autenticada + perfil pre-cargado de acudiente (anti-IDOR) |
| `POST` | `/api/public/register/my-requests/:requestId/cancel` | Permite al acudiente retirar una solicitud propia mientras esté en estado `PENDING` |
| `GET` | `/api/public/register/my-requests/:requestId/pdf` | Descarga autenticada del comprobante oficial PDF (propietario o revisores `users:approve_registration`) |
| `GET` | `/api/public/register/receipt/:requestId/pdf?token=...` | Descarga del comprobante oficial PDF protegido por token criptográfico SHA-256 (modo directo) |
| `GET` | `/api/public/verify-document/:code` | Verifica autenticidad de un certificado PDF emitido mediante su código QR (`doc_emitidos`) |
| `POST` | `/api/public/enrollment-lookup` | Consulta rápida pública de matrícula por número de documento + fecha de nacimiento del estudiante (sede, jornada, grado, grupo y estado), solo en años `INSCRIPCION`/`VIGENTE`, con rate-limit IP, mínimo dato Ley 1581 y gobernada por `showPublicEnrollmentLookup` (`403 PUBLIC_ENROLLMENT_LOOKUP_DISABLED` si está oculta) |

---

## 4. Autenticación Escolar Dual (`/api/auth` — `db_cincod_{slug}`)

> El único identificador aceptado en todos los flujos es `email` (normalizado en minúsculas).

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Login correo + contraseña (Argon2id, bloqueo temporal tras intentos fallidos). Emite Access JWT (15 min con `tenantId`) + cookie `HttpOnly` Refresh |
| `POST` | `/api/auth/email/request-code` | Verifica que `email` exista y esté `ACTIVE`; si no existe o no está activo, rechaza sin enviar correo. Si aplica, envía OTP de 6 dígitos (SHA-256, 10 min, máx. 3 intentos) |
| `POST` | `/api/auth/email/verify-code` | Valida OTP y emite Access JWT + Refresh Token rotativo |
| `POST` | `/api/auth/password/setup` | Define o restablece contraseña validando código OTP de propósito `PASSWORD_SETUP` |
| `POST` | `/api/auth/refresh` | Rota Refresh Token opaco; si detecta reuso en la misma `family_id`, revoca toda la familia de sesiones |
| `POST` | `/api/auth/logout` | Revoca la familia de Refresh Token actual y limpia cookie |
| `GET` | `/api/auth/me` | Retorna perfil completo (`avatarFileId`, documento, contacto, perfiles docente/acudiente/estudiante, roles, sedes, permisos efectivos y `isPreviewMode`) |
| `PATCH` | `/api/auth/me` | Actualiza campos editables de contacto/perfil (`phone`, `specialty`, `address`, `occupation`); datos oficiales bloqueados para Secretaría Académica (`403` en `previewMode`) |
| `POST` | `/api/auth/me/password` | Cambio o configuración de contraseña segura (mín. 8 chars, mayúscula, minúscula, número, símbolo, sin espacios, distinta a la actual; verificación Argon2id, revocación opcional de otras sesiones con rotación `cincod_rt`, auditoría `AUTH_PASSWORD_CHANGED` y bloqueo `403` en `previewMode`) |
| `POST` / `DELETE` | `/api/auth/me/avatar` | Sube (PNG/JPG/WEBP ≤ 2 MB, validación *magic bytes*, categoría `avatars`) o retira la fotografía de perfil del usuario autenticado (`403` en `previewMode`) |
| `GET` | `/api/auth/avatars/:fileId` | Entrega binaria privada (`SCHOOL_INTERNAL`, requiere JWT) de la fotografía de perfil con `Cache-Control: private` |
| `GET` | `/api/auth/preview-options` | Lista roles y usuarios activos (docentes con carga del año vigente) para vista previa de portales (exclusivo `SCHOOL_ADMIN` sin `previewMode`) |
| `POST` | `/api/auth/preview-role` | Emite Access JWT temporal (30 min) auditado (`ROLE_PREVIEW_STARTED`) para previsualizar cualquier rol (`/admin`, `/docente`, `/familia`) sin alterar la cookie Refresh del Administrador |

---

## 5. Administración del Colegio (`/api/admin`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/admin/campuses` (`?onlyActive=true`) | Gestión de sedes educativas (`aca_sedes`); `?onlyActive=true` restringe el listado a sedes activas |
| `GET` | `/api/admin/dashboard` | Panel ejecutivo consolidado (años lectivos en 3 estados `INSCRIPCION`/`VIGENTE`/`FINALIZADO`, bloque en vivo de Inscripciones y Convocatoria Web cuando `admissions` está activo, matrícula, retiros SIMPADE, sedes activas, docentes, salud SIMAT, requisitos de matrícula pendientes y resumen por sede con ABAC-04) |
| `GET` / `PATCH` | `/api/admin/school-config` | Identidad White-Label, variables CSS `--brand-*`, DANE/NIT/ICFES opcionales y reglas normativas |
| `GET` / `PATCH` | `/api/admin/institutional-settings` | Panel de Configuración Global de la institución (16+ variables operativas: cupo como advertencia o bloqueo estricto, acudiente/grupo obligatorio, matrícula directa, visibilidad de consulta pública de matrícula `showPublicEnrollmentLookup`, prefijos de código, umbrales de asistencia/SIMPADE, reglas de promoción, `lessonPlanApprovalMode` y longitud de justificación ABAC-03) |
| `GET` / `PATCH` / `POST` / `DELETE` | `/api/admin/smtp` (`.../test`, `.../oauth/google/start`, `.../oauth/google`) | Configuración SMTP propia opcional del colegio (`cfg_smtp`, permiso `school_config:update`) con cifrado `SMTP_ENCRYPTION_KEY`, respaldo automático al SMTP global de plataforma (sin exponer credenciales globales), prueba real de conexión y conexión Google OAuth 2.0 XOAUTH2 |
| `GET` / `PATCH` | `/api/admin/access-config` | Habilita/deshabilita registro público, roles permitidos, modo de aprobación y políticas OTP |
| `GET` / `PATCH` | `/api/admin/modules` | Activa/desactiva feature flags en `cfg_modulos` (respetando entitlements de `db_cincod`) |
| `GET` / `PATCH` | `/api/admin/landing/modules` | Activa, ordena (`sort_order`) y edita configuración de las secciones de la página inicial |
| `CRUD` | `/api/admin/landing/posts`, `memories`, `documents`, `pqrs` | Gestión de contenidos públicos y respuesta de PQRS |
| `GET` / `POST` / `PATCH` | `/api/admin/users` | Creación y gestión de usuarios internos con asignación multi-rol RBAC y regla de único `RECTOR` activo (`409`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/signatures/*` (`/workspace`, `/me`, `/users/:userId`, `/signatories`, `/files/:fileId`) | Panel centralizado de firmas del personal (`signatures:manage`), autogestión de firma digital para cualquier usuario autenticado (`/me`, bloqueada con `403` en `previewMode`) y streaming privado `SCHOOL_INTERNAL` |
| `GET` / `POST` | `/api/admin/registrations` (`/:id/approve`, `/:id/reject`) | Bandeja de solicitudes pendientes con vista previa de reconciliación (estudiante/acudiente existente y diff de contacto/residencia Ley 1581) y aprobación transaccional |
| `GET` | `/api/admin/audit` | Consulta de `aud_eventos` y `aud_datos_sensibles` |

---

## 6. Estructura Académica, Oferta Masiva, Inscripciones y Matrículas (`/api/academic`, `/api/admissions`, `/api/students`, `/api/guardians`, `/api/enrollments`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/public/offer` | Oferta académica pública no sensible (Años abiertos, Sedes, Jornadas y Grados ordenados ascendentemente por código SIMAT numérico, y combinaciones con grupos activos; cero cupos ni datos personales) |
| `GET` | `/api/academic/summary`, `/api/academic/campuses`, `/api/academic/offer-stats` (`?onlyActive=true`) | Resumen académico, sedes activas ABAC-04 e indicadores consolidados de matriculados/inscritos/cupos por grado y por grupo ordenados por código SIMAT numérico |
| `CRUD` | `/api/academic/years` (`?scope=ALL\|ACTIVE\|INSCRIPTION\|ENROLLMENT\|DIRECTORY\|OPERATION`, `POST /:id/set-inscription`, `POST /:id/set-current`, `POST /:id/finalize`), `shifts` (`?onlyActive=true`), `grades` (`?onlyActive=true`), `group-catalog` (`?onlyActive=true`) | Años lectivos con ciclo de vida de 3 estados (`INSCRIPCION` → `VIGENTE` → `FINALIZADO`): `INSCRIPCION` solo se permite sobre el mayor año lectivo (`set-inscription` sobre el mayor estando `VIGENTE` restaura el año anterior a `VIGENTE`); `set-current` permite reactivar cualquier año anterior pasando automáticamente el mayor año vigente a `INSCRIPCION`; `finalize` aplica únicamente al año `VIGENTE` y promueve el año `INSCRIPCION` a `VIGENTE`; al crear admite `cloneGroupsFromYearId`, `copyHomeroomTeachers` y `clonePeriodsFromYearId` |
| `CRUD` | `/api/academic/groups` (`?onlyActive=true`, `POST /:id/recalculate-capacity`) | Grupos ofertados por año (`name` opcional/nullable; ordenados por grado SIMAT → jornada SIMAT → código) con control de cupo bajo `SELECT ... FOR UPDATE`, estado efectivo (`catalogActive`, `isEffectivelyActive`), validación estricta de jerarquía activa (`Sede => Jornada => Grado => Catálogo => Grupo`), `canDelete` y eliminación segura |
| `GET` | `/api/enrollments/statuses` | Catálogo oficial de los 8 estados de matrícula (`est_estados_matricula`: `INSCRITO`, `MATRICULADO`, `PROMOVIDO`, `REPROBADO`, `RETIRADO`, `GRADUADO`, `SANCIONADO`, `CANCELADO`) con texto de certificado y bandera `estado` (`Y`/`N`) |
| `POST` / `PATCH` | `/api/academic/groups/bulk-generate`, `clone-year`, `bulk-update`, `bulk-delete` | Generación matricial masiva (`Año × Sedes × Jornadas × Grados × Códigos`, creando grupos con `name: null`), clonación desde otro año, edición en lote de cupos (`FOR UPDATE`) y directores, y borrado masivo seguro hasta 500 grupos (`{ deletedCount, blockedCount, deletedIds, skipped }`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/admissions/inscriptions` (`?status=INSCRITO\|ALL\|<estado>`, `PATCH /:id/group`, `DELETE /:id`) | Módulo `admissions` (`ABAC-08` `@RequireModule('admissions')`): listado por estado de matrícula (predeterminado `INSCRITO`, admite `ALL` o cualquier estado oficial), inscripciones internas (con clasificación automática `NUEVO` / `ANTIGUO` y `originType`), corrección de grupo activo previo a formalizar y anulación |
| `GET` / `PATCH` | `/api/admissions/public-config` | Configuración institucional de inscripciones web (`cfg_modulos['admissions'].settings_json`): calendario apertura/cierre, OTP obligatorio, oferta permitida, modo de cupos, campos exigidos, términos y sincronización Habeas Data |
| `GET` / `POST` | `/api/academic/coordinators/board`, `/batch`, `/clone-year` | Asignación anual de coordinadores por grupo (`aca_asignacion_coordinadores`: `ACADEMIC`, `DISCIPLINE`, `GENERAL`), asignación masiva y clonación entre años (`ABAC-09`) |
| `CRUD` | `/api/academic/areas`, `subjects`, `curriculum-plans` (`POST /clone`) | Áreas fundamentales, asignaturas y malla curricular clonable entre años |
| `CRUD` | `/api/academic/teachers`, `teacher-candidates`, `teacher-assignments` (`POST /batch`) | Planta docente (`aca_docentes`), carga académica individual y guardado masivo transaccional (`POST /api/academic/teacher-assignments/batch`, asignación, cambio de docente preservando actividades/notas, desasignación segura y dirección de grupo) con alertas SSE consolidadas |
| `GET` | `/api/academic/my-load` | Carga académica y direcciones de grupo del docente autenticado (`ABAC-01`) |
| `CRUD` | `/api/students` (`GET /lookup`, `POST/DELETE /:id/guardians`, `PATCH /:id/guardians/:guardianId/primary`), `/api/guardians` | Ficha integral SIMAT/Decreto 1421, búsqueda por documento, actualización inline de contacto/residencia y regla estricta de único acudiente principal (con auto-promoción al desvincular) |
| `GET` / `POST` / `PATCH` | `/api/enrollments` (`POST /:id/formalize`, `POST /bulk-formalize`, `POST /:id/quick-guardian`) | Matrícula directa/express, formalización 1-clic (`INS-` → `MAT-`), asignación rápida de acudiente inline (`quick-guardian`) y matrícula masiva (`bulk-formalize` hasta 200 registros con `SELECT ... FOR UPDATE` ordenado; bloquea cambios de grado con `400`). `PATCH /:id` bloquea ediciones sobre años `FINALIZADO` y bloquea revertir `MATRICULADO → INSCRITO` si ya existen notas o asistencias |
| `GET` / `POST` | `/api/enrollments/year-end-candidates`, `/api/enrollments/year-end-promotion` | Cierre y promoción académica masiva del año vigente (`MATRICULADO` → `PROMOVIDO` / `REPROBADO` / `GRADUADO`) con sugerencia automática desde definitivas 5D y ajuste atómico de cupos bajo `FOR UPDATE` |
| `GET` / `POST` | `/api/enrollments/continuity-candidates`, `/api/enrollments/continuity-batch` | Continuidad/promoción del año lectivo anterior: consulta `PROMOVIDO` (grado siguiente SIMAT), `REPROBADO` (repitente) y opcionalmente `MATRICULADO` (`?includeEnrolled=true` / `allowEnrolledPrePromotion=true` para pre-promoción) y registra el lote seleccionado exclusivamente como `INSCRITO` (`ANTIGUO`) con `previousEnrollmentId` sin descontar cupo |
| `PATCH` | `/api/enrollments/:id/transfer` | Traslado atómico entre grupos del mismo año con doble `SELECT ... FOR UPDATE` ordenado; bloquea cambio de grado por defecto salvo `allowGradeChange=true` con motivo obligatorio (`>= 5` caracteres) |
| `PATCH` | `/api/enrollments/:id/withdraw` | Retiro oficial (`RETIRADO`) tipificado con `est_causas_retiro_simpade` y liberación atómica de cupo |
| `PUT` / `POST` | `/api/enrollments/:id/simpade`, `/api/enrollments/:id/simpade/sensitive` | Perfil SIMPADE con cálculo automático de riesgo y cifrado/descifrado AES-256-GCM auditado (`aud_datos_sensibles`) |
| `GET` / `POST` / `PATCH` | `/api/enrollments/withdrawal-causes` | Catálogo oficial de causas de retiro SIMPADE (`est_causas_retiro_simpade`) |

---

## 7. Motor Multi-Modelo de Calificaciones 5D (`/api/admin/siee`, `/api/grading`) y Asistencia (`/api/attendance`)

> Protegidos por `ModuleEnabledGuard` (`ABAC-08`: `@RequireModule('grades_5d')` / `@RequireModule('attendance')`), capacidades del tenant (`allowAttendance`, `allowBehaviorModule`) y validación contextual `ABAC-01`, `ABAC-02`, `ABAC-02R` (ventana de nivelaciones), `ABAC-03` y `ABAC-04`.

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` / `PUT` | `/api/admin/siee/config`, `/api/grading/siee/config` | Consulta y actualiza configuración SIEE institucional (`eva_escalas_5d`: escala, redondeo `HALF_UP`/`TRUNCATE`/`CEIL`/`NONE`, `maxAbsencePercent`, `allowPartialWeights`, `enableBehaviorGrading`, `enablePeriodRecovery`, `periodRecoveryRule` `CAP_AT_MIN_PASSING`/`REPLACE_IF_HIGHER`/`AVERAGE`, `showRecoveryBadgeOnReport`) |
| `PUT` | `/api/admin/siee/scales`, `/api/grading/siee/scales` | Reemplaza los rangos de la Escala Nacional (`SUPERIOR`, `ALTO`, `BASICO`, `BAJO`) validando continuidad estricta sin huecos ni solapamientos (`400`) |
| `POST` | `/api/admin/siee/preset/colombia-men`, `/api/grading/siee/preset/colombia-men` | Ejecuta `SieePresetService` (`COLOMBIA_MEN` — Decreto 1290: escala `1.00–5.00`, aprobatoria `3.00`, 4 niveles nacionales, 4 periodos 25%, nivelaciones `CAP_AT_MIN_PASSING` y 25% máx. inasistencia) |
| `CRUD` | `/api/admin/siee/periods` (`POST /generate`, `PATCH /:id/status`) | Alias administrativo SIEE de periodos académicos con ventanas regulares (`gradeEntryOpensAt`/`ClosesAt`) y de nivelaciones (`recoveryOpensAt`/`ClosesAt`) |
| `GET` / `PUT` / `DELETE` / `POST` | `/api/admin/siee/level-configs` (`/:id`, `/seed-defaults`) | Configuraciones SIEE por nivel educativo (`eva_siee_niveles`: `NUMERIC`, `QUALITATIVE` Preescolar Decreto 2247, `MIXED`, escala cualitativa editable y bandera `showNumericScoreOnReport`; compuerta `403 QUALITATIVE_LEVELS_DISABLED`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/performances` (`/:id`, `POST /clone`) | Banco de Desempeños de Aprendizaje (`eva_desempenos_aprendizaje`, alcance Grado o Grupo, soporte PIAR `isPiarAdapted`, clonación entre periodos y **ordenamiento automático por la parte numérica del código**) |
| `PUT` | `/api/grading/performance-grades/bulk` | Guardado en lote de valoraciones numéricas o cualitativas por desempeño (`eva_notas_desempenos`) con recálculo transaccional de periodo (`PerformanceOnlyStrategy`) y definitiva anual |
| `GET` / `PUT` / `DELETE` | `/api/grading/piar-adjustments` (`/:id`) | Ajustes razonables PIAR por estudiante/asignatura/periodo (`eva_ajustes_piar_periodo`, Decreto 1421, nota mínima diferencial opcional y nota pedagógica en Boletín PDF; compuerta `403 PIAR_ADJUSTMENTS_DISABLED`) |
| `GET` | `/api/grading/workspace` | Contexto de trabajo 5D incluyendo `gradingProfile` (predeterminado `PERFORMANCE_ONLY`), `capabilities`, escala activa, `levelConfigs`, periodos, grupos y carga filtrados por `ABAC-01`/`ABAC-04`/`ABAC-09` |
| `GET` | `/api/grading/gradebook?teachingLoadId=&periodId=` | Planilla unificada multi-modelo por carga docente y periodo (soporta también `academicGroupId` + `subjectId` + `academicPeriodId`), calculando definitivas vía `GradingStrategyFactory` |
| `CRUD` | `/api/grading/partial-assessments` (`/:id`) | Columnas parciales del docente para `PARTIAL_SIMPLE` (`eva_actividades` con `activityKind = PARTIAL`, peso opcional si `allowPartialWeights = true`, `ABAC-01/02/03`) |
| `PUT` | `/api/grading/partial-grades/bulk` | Guardado en lote de notas parciales (`eva_notas_actividades`) y recálculo transaccional de `eva_calificaciones_periodo` y `eva_calificaciones_finales` mediante `PartialSimpleStrategy` |
| `PUT` | `/api/grading/period-recovery` | Capa transversal de nivelación/recuperación de periodo (`PeriodRecoveryService`): valida reprobación (`computedScore < passingScore`), ventana de recuperación (`423 RECOVERY_WINDOW_CLOSED`) y aplica `CAP_AT_MIN_PASSING` / `REPLACE_IF_HIGHER` / `AVERAGE` sin perjudicar nunca la nota original |
| `GET` / `PUT` | `/api/grading/behavior`, `/api/grading/behavior/bulk` | Consulta y guardado en lote de convivencia/comportamiento por periodo (`eva_convivencia_periodo`), condicionado a `allowBehaviorModule = true` y `enableBehaviorGrading = true` (`403 BEHAVIOR_MODULE_DISABLED`) |
| `GET` / `POST` / `PATCH` | `/api/grading/scales`, `/scales/active`, `/scales/:id`, `POST /scales/:id/activate` | Gestión y activación atómica de escalas parametrizables (`eva_escalas_5d`, por defecto `1.00–5.00`) |
| `POST` / `PATCH` / `DELETE` | `/api/grading/performance-levels` (`/performance-levels/:id`) | Niveles de desempeño (`eva_desempenos_5d`) con validación anti-solapamiento (`409`) |
| `POST` / `PATCH` / `DELETE` | `/api/grading/components` (`/components/:id`) | Componentes evaluativos ponderados (`eva_componentes_5d`, tope máximo 100%) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/periods`, `POST /periods/generate`, `PATCH /periods/:id/status` | Periodos académicos (`eva_periodos`), generación automática, ventanas temporales `ABAC-02`/`ABAC-02R` y cierre con bloqueo `ABAC-03` + recálculo anual |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/indicators` (`/indicators/:id`) | Logros e indicadores de desempeño (`eva_logros`, sujetos a `ABAC-01`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/activities` (`/activities/:id`) | Actividades evaluativas (`eva_actividades`, sujetas a `ABAC-01`, `ABAC-02` y `ABAC-03`) |
| `GET` / `PUT` | `/api/grading/sheet`, `PUT /api/grading/activity-scores` | Planilla 5D completa por grupo/asignatura/periodo y guardado en lote (cálculo ponderado, nivelación de periodo y override auditado `ABAC-03` con `closedModifyReason` ≥ 15 caracteres en `aud_eventos`) |
| `GET` / `POST` / `PUT` | `/api/grading/consolidated`, `POST /consolidated/:academicGroupId/recalculate`, `PUT /final-grades/recovery` | Consolidado anual definitivo con áreas (`aca_mallas_curriculares`), análisis de promoción (`promotionStatus`: `PROMOTED`/`NOT_PROMOTED`/`PENDING_RECOVERY`) y nivelación de fin de año (`eva_calificaciones_finales`) |
| `GET` | `/api/attendance/workspace` | Contexto de grupos, periodos y asignaturas habilitadas para asistencia (`ABAC-01`/`ABAC-04`, sujeto a `tenant.allowAttendance`) |
| `GET` / `PUT` | `/api/attendance/sheet`, `PUT /api/attendance/bulk` | Toma en lote de asistencia diaria o por asignatura (`asi_asistencias`), sincronización de `absencesCount` y `absenceAlert` (`> maxAbsencePercent`) en `eva_calificaciones_periodo` y alertas tempranas SSE SIMPADE |
| `GET` / `PATCH` | `/api/attendance/records`, `/records/:id`, `GET /api/attendance/summary` | Historial de asistencia, registro/edición de excusas con re-sincronización de faltas y resumen de tasas/alertas por grupo |

---

## 8. Paquetes de Plantillas Documentales HTML/CSS → PDF + QR (`/api/templates`, `/api/documents`, `/api/public/verify-document`)

> Implementado en Fase 6. Valida habilitación de paquetes por SuperAdmin (`db_cincod.ten_plantillas_habilitadas` → `cfg_plantillas`), hereda escudo, variables CSS `--brand-*` y firmas digitales (`rectorSignature`, `secretarySignature`), guarda checksum SHA-256 en `doc_archivos`, registra cada emisión en `doc_emitidos` con `verificationCode` QR y aplica `ABAC-01` (docentes limitados a planillas/listas de su carga) y `ABAC-04` (alcance por sede).

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` / `PUT` | `/api/templates/selection` | Lista paquetes maestros (`tpl_paquetes`) con habilitación (`ten_plantillas_habilitadas`), estado de escudo/firmas y actualiza paquete seleccionado + preferencias (`cfg_plantillas`, `403 TEMPLATE_PACKAGE_NOT_ALLOWED` si el paquete no está habilitado) |
| `GET` / `PUT` / `POST` / `DELETE` | `/api/templates/studio`, `/base-config` (`/assets`), `/documents` (`/:id`), `/apply-package`, `/preview` | Estudio modular de plantillas en 4 capas (`cfg_plantillas` + `cfg_plantillas_documento`): identidad compartida (6 encabezados, 4 pies, doble escudo/membrete), diseños y firmas independientes por informe y nivel educativo (`PREESCOLAR`, `BASICA_PRIMARIA`, etc.) y vista previa PDF en vivo sin ensuciar `doc_emitidos` |
| `GET` / `POST` / `PUT` / `PATCH` / `DELETE` | `/api/templates/certificates` (`/preview-html`, `/preview-pdf`, `/:id`, `/:id/toggle`, `/:id/restore-default`) | Editor de plantillas de certificados por institución (`cfg_certificados_plantillas`: 5 oficiales AVACOL + personalizados según plan SaaS/SuperAdmin, 107 variables, 6 fragmentos, `options_json.printLayout` para auto-ajuste a 1 página y espacios manuales, vista previa PDF/HTML sin consumir consecutivo, restaurar original y activar/desactivar) |
| `GET` | `/api/documents/certificates/student-search`, `/api/documents/certificates/student-lookup` | Búsqueda en vivo de hasta 10 estudiantes por nombres/apellidos/identificación y consulta de todas sus matrículas con evaluación de elegibilidad y motivos de bloqueo por tipo de certificado |
| `POST` | `/api/documents/certificates/emit` | Emisión oficial individual o por lote de certificados editables (consecutivo anual único, QR vectorial, SHA-256 en `doc_archivos`, pie `Expedido por`, override de `printLayout`/`pageFormat`, validación de elegibilidad `400` y gobernanza de plan `403`) |
| `GET` | `/api/documents/workspace` | Contexto de trabajo documental (años, periodos, grupos ordenados SIMAT, asignaturas, paquete activo y capacidades por rol) |
| `GET` | `/api/documents/students` | Lista matrículas filtrables por año, grupo o texto para emisión de boletines individuales, certificados y fichas |
| `POST` | `/api/documents/generate` | Genera PDF real vía HTML/CSS → Chromium (`FICHA_MATRICULA`, `BOLETIN_PERIODO`, `BOLETIN_ANUAL`, `CERTIFICADO_ESTUDIO`, `CERTIFICADO_NOTAS`, `CERTIFICADO_MATRICULA`, `PLANILLA_NOTAS`, `PLANILLA_ASISTENCIA`, `LISTA_ESTUDIANTES`), almacena binario y SHA-256 en `doc_archivos` y registra en `doc_emitidos` con código QR (`CD-YYYY-...`) |
| `GET` | `/api/documents/issued` | Consulta historial de documentos emitidos (`doc_emitidos`) filtrable por tipo, año, estado y estudiante (`ABAC-01` / `ABAC-04`) |
| `GET` | `/api/documents/:id/download` | Sirve el binario `application/pdf` (`attachment` o `?inline=1`) verificando integridad SHA-256 y cabeceras `X-Document-Verification-Code` / `X-Document-Sha256` |
| `PATCH` | `/api/documents/:id/revoke` | Anula/revoca un documento oficial emitido con motivo obligatorio auditado en `aud_eventos` (el QR público pasa a reportar `REVOKED`) |
| `GET` | `/api/public/verify-document/:code` | Endpoint público (sin autenticación) que valida autenticidad, vigencia (`VALID` / `REVOKED` / `NOT_FOUND`) e integridad SHA-256 de un documento por código QR con enmascaramiento de documento Ley 1581 |
| `GET` / `POST` / `PATCH` | `/api/superadmin/reports`, `/api/superadmin/reports/:code` | Catálogo global de informes (`db_cincod.mod_catalogo_informes`) vinculados a módulos de plataforma (`mod_catalogo_global`), con descripción del sistema y estado global |
| `GET` / `PATCH` | `/api/admin/reports`, `/api/admin/reports/:code` | Lista informes autorizados al colegio según módulos aprobados por SuperAdmin y guarda estado local (`isEnabled`) + descripción institucional propia (`cfg_informes`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/enrollments/requirements`, `/seed-defaults`, `/:reqId` | Catálogo CRUD de requisitos de matrícula por nivel educativo (`est_requisitos_matricula`) con semilla de 33 ítems base y visibilidad condicional en portal público |
| `GET` / `PUT` | `/api/enrollments/:id/requirements` | Checklist de requisitos aplicables al nivel del estudiante (`est_matricula_requisitos`, chequeados por defecto; desmarcar = pendiente) y `observations` de matrícula |
| `GET` / `POST` | `/api/enrollments/promotion-workspace`, `/promotion-execute` | Espacio unificado de **Promoción y Reprobación** (año origen `VIGENTE` → destino `INSCRIPCION`) aplicando las 6 reglas SIEE configurables y bloqueando estudiantes sin notas |

---

## 9. Contratos Previstos para Fase 7 (Convivencia/PIAR y SIMAT/SIMPADE)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `CRUD` | `/api/observer/entries` | Anotaciones de convivencia Ley 1620 (cifrado AES-256-GCM en `is_confidential = true`) |
| `CRUD` | `/api/piar-counseling/records` | Fichas PIAR/orientación 100% cifradas AES-256-GCM (`ABAC-06` + `aud_datos_sensibles`) |
| `POST` / `GET` | `/api/simat-simpade/jobs` | Importación con pre-validación SIMAT, exportación CSV/XLSX SIMAT y alertas de deserción SIMPADE |
