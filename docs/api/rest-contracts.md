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
| `PUT` | `/api/superadmin/tenants/:id/entitlements` | Habilita/bloquea módulos por colegio con motivo auditado y **sincroniza en vivo** `db_cincod_{slug}.cfg_modulos` (protegiendo módulos `isCore`) |
| `PUT` | `/api/superadmin/tenants/:id/templates` | Habilita/bloquea paquetes de plantillas PDF por colegio (`ten_plantillas_habilitadas`) |
| `GET` | `/api/superadmin/tenants/:id/health` | Telemetría técnica agregada de la BD aislada (conectividad, latencia y conteos técnicos, sin datos académicos/personales) |
| `POST` | `/api/superadmin/tenants/:id/refresh-cache` | Invalida caché del tenant y reinicia su conexión en el pool LRU |
| `GET` / `PATCH` | `/api/superadmin/modules` / `:code` | Lista y edita catálogo global `mod_catalogo_global` (`minPlan`, descripción, categoría, `defaultOn`) |
| `GET` | `/api/superadmin/templates` | Lista paquetes globales HTML/CSS → PDF (`tpl_paquetes`) |
| `GET` / `POST` | `/api/superadmin/migrations` / `/run` | Consulta historial (`mig_ejecuciones`) y ejecuta migraciones Prisma en bucle sobre todos los colegios activos |
| `GET` | `/api/superadmin/audit` | Consulta auditoría maestra inmutable (`aud_master_eventos`) |
| `GET` / `POST` / `PATCH` | `/api/superadmin/admins` / `:id` | Gestiona equipo `adm_super_admins` (`ROOT_SUPER_ADMIN`, `PLATFORM_OPERATOR`, `SUPPORT_AUDITOR`; mutaciones exclusivas de `ROOT_SUPER_ADMIN`) |

---

## 3. Portal Público, Verificación QR y Registro Configurable (`/api/public`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/public/bootstrap` | Retorna White-Label (`--brand-*`, logos), `cfg_modulos` públicos, `cfg_acceso` público (`allowPublicRegistration`, roles permitidos) y `web_landing_modulos` ordenados con `is_enabled = true` |
| `GET` | `/api/public/landing/posts` | Lista noticias, eventos y comunicados publicados |
| `GET` | `/api/public/landing/memories` | Lista memorias institucionales filtrables por año y categoría |
| `GET` | `/api/public/landing/documents` | Lista documentos de transparencia publicados (PEI, Manual, SIEE) |
| `POST` | `/api/public/pqrs` | Radica una PQRS / contacto y devuelve número de radicado |
| `POST` | `/api/public/register` | Registro público configurable (evaluado contra `ABAC-09`; crea solicitud `MANUAL_REVIEW` o dispara OTP si es `EMAIL_OTP_AUTO`) |
| `POST` | `/api/public/register/verify-otp` | Completa activación automática cuando `approval_mode = EMAIL_OTP_AUTO` |
| `GET` | `/api/public/verify-document/:code` | Verifica autenticidad de un certificado PDF emitido mediante su código QR (`doc_emitidos`) |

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
| `GET` | `/api/auth/me` | Retorna perfil, roles, sedes asignadas y permisos efectivos (`modulo:accion`) |

---

## 5. Administración del Colegio (`/api/admin`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/admin/dashboard` | Panel ejecutivo consolidado (matrícula, retiros SIMPADE, sedes, docentes, salud SIMAT y resumen por sede con ABAC-04) |
| `GET` / `PATCH` | `/api/admin/school-config` | Identidad White-Label, variables CSS `--brand-*`, DANE/NIT/ICFES opcionales y reglas normativas |
| `GET` / `PATCH` | `/api/admin/institutional-settings` | Panel de Configuración Global de la institución (15 variables operativas: cupo como advertencia o bloqueo estricto, acudiente/grupo obligatorio, matrícula directa, prefijos de código, umbrales de asistencia/SIMPADE y longitud de justificación ABAC-03) |
| `GET` / `PATCH` | `/api/admin/access-config` | Habilita/deshabilita registro público, roles permitidos, modo de aprobación y políticas OTP |
| `GET` / `PATCH` | `/api/admin/modules` | Activa/desactiva feature flags en `cfg_modulos` (respetando entitlements de `db_cincod`) |
| `GET` / `PATCH` | `/api/admin/landing/modules` | Activa, ordena (`sort_order`) y edita configuración de las secciones de la página inicial |
| `CRUD` | `/api/admin/landing/posts`, `memories`, `documents`, `pqrs` | Gestión de contenidos públicos y respuesta de PQRS |
| `GET` / `POST` / `PATCH` | `/api/admin/users` | Creación y gestión de usuarios internos y roles RBAC |
| `GET` / `POST` | `/api/admin/registrations` (`/:id/approve`, `/:id/reject`) | Bandeja de solicitudes pendientes con vista previa de reconciliación (estudiante/acudiente existente y diff de contacto/residencia Ley 1581) y aprobación transaccional |
| `GET` | `/api/admin/audit` | Consulta de `aud_eventos` y `aud_datos_sensibles` |

---

## 6. Estructura Académica, Oferta Masiva, Inscripciones y Matrículas (`/api/academic`, `/api/admissions`, `/api/students`, `/api/guardians`, `/api/enrollments`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/public/offer` | Oferta académica pública no sensible (Años abiertos, Sedes, Jornadas y Grados ordenados ascendentemente por código SIMAT numérico, y combinaciones con grupos activos; cero cupos ni datos personales) |
| `GET` | `/api/academic/summary`, `/api/academic/campuses`, `/api/academic/offer-stats` | Resumen académico, sedes ABAC-04 e indicadores consolidados de matriculados/inscritos/cupos por grado y por grupo ordenados por código SIMAT numérico |
| `CRUD` | `/api/academic/years` (`POST /:id/set-current`), `shifts`, `grades` | Años lectivos con vigencia atómica, jornadas y grados/CLEI compatibles SIMAT (ordenados de menor a mayor por código SIMAT numérico) |
| `CRUD` | `/api/academic/groups` (`POST /:id/recalculate-capacity`) | Grupos académicos (`name` opcional/nullable; ordenados por grado SIMAT → jornada SIMAT → código) con control de cupo bajo `SELECT ... FOR UPDATE`; expone `canDelete` y `deleteBlockReason`; eliminación individual permitida solo con 0 estudiantes, 0 asistencias y 0 cargas docentes activas (`409` en caso contrario) |
| `POST` / `PATCH` | `/api/academic/groups/bulk-generate`, `clone-year`, `bulk-update`, `bulk-delete` | Generación matricial masiva (`Año × Sedes × Jornadas × Grados × Códigos`, creando grupos con `name: null`), clonación desde otro año, edición en lote de cupos (`FOR UPDATE`) y directores, y borrado masivo seguro hasta 500 grupos (`{ deletedCount, blockedCount, deletedIds, skipped }`) |
| `GET` / `POST` / `DELETE` | `/api/admissions/inscriptions` (`/:id`) | Módulo `admissions` (`ABAC-08` `@RequireModule('admissions')`): inscripciones internas en 3 pasos (estado `INSCRITO`, sin descontar cupo final) y anulación |
| `CRUD` | `/api/academic/areas`, `subjects`, `curriculum-plans` (`POST /clone`) | Áreas fundamentales, asignaturas y malla curricular clonable entre años |
| `CRUD` | `/api/academic/teachers`, `teacher-candidates`, `teacher-assignments` | Planta docente (`aca_docentes`) y carga académica (`aca_carga_docente`) con alertas SSE |
| `GET` | `/api/academic/my-load` | Carga académica y direcciones de grupo del docente autenticado (`ABAC-01`) |
| `CRUD` | `/api/students` (`GET /lookup`, `POST/DELETE /:id/guardians`, `PATCH /:id/guardians/:guardianId/primary`), `/api/guardians` | Ficha integral SIMAT/Decreto 1421, búsqueda por documento, actualización inline de contacto/residencia y regla estricta de único acudiente principal (con auto-promoción al desvincular) |
| `GET` / `POST` / `PATCH` | `/api/enrollments` (`POST /:id/formalize`) | Matrícula directa (sin requerir inscripción previa) o formalización `INSCRITO → MATRICULADO` con `SELECT ... FOR UPDATE`, filtro `missingGuardian=true` y alerta no bloqueante si falta acudiente principal |
| `PATCH` | `/api/enrollments/:id/transfer` | Traslado atómico entre grupos del mismo año con doble `SELECT ... FOR UPDATE` ordenado (sin deadlocks) |
| `PATCH` | `/api/enrollments/:id/withdraw` | Retiro oficial (`RETIRADO`) tipificado con `est_causas_retiro_simpade` y liberación atómica de cupo |
| `PUT` / `POST` | `/api/enrollments/:id/simpade`, `/api/enrollments/:id/simpade/sensitive` | Perfil SIMPADE con cálculo automático de riesgo y cifrado/descifrado AES-256-GCM auditado (`aud_datos_sensibles`) |
| `GET` / `POST` / `PATCH` | `/api/enrollments/withdrawal-causes` | Catálogo oficial de causas de retiro SIMPADE (`est_causas_retiro_simpade`) |

---

## 7. Motor Parametrizable de Calificaciones 5D (`/api/grading`) y Asistencia (`/api/attendance`)

> Protegidos por `ModuleEnabledGuard` (`ABAC-08`: `@RequireModule('grades_5d')` / `@RequireModule('attendance')`) y validación contextual `ABAC-01`, `ABAC-02`, `ABAC-03` y `ABAC-04`.

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/grading/workspace` | Contexto de trabajo 5D (escala activa, periodos, grupos y carga filtrados por `ABAC-01`/`ABAC-04`) |
| `GET` / `POST` / `PATCH` | `/api/grading/scales`, `/scales/active`, `/scales/:id`, `POST /scales/:id/activate` | Gestión y activación atómica de escalas parametrizables (`eva_escalas_5d`, por defecto `1.00–5.00`) |
| `POST` / `PATCH` / `DELETE` | `/api/grading/performance-levels` (`/performance-levels/:id`) | Niveles de desempeño (`eva_desempenos_5d`) con validación anti-solapamiento (`409`) |
| `POST` / `PATCH` / `DELETE` | `/api/grading/components` (`/components/:id`) | Componentes evaluativos ponderados (`eva_componentes_5d`, tope máximo 100%) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/periods`, `POST /periods/generate`, `PATCH /periods/:id/status` | Periodos académicos (`eva_periodos`), generación automática, ventanas temporales `ABAC-02` y cierre con bloqueo `ABAC-03` + recálculo anual |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/indicators` (`/indicators/:id`) | Logros e indicadores de desempeño (`eva_logros`, sujetos a `ABAC-01`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/grading/activities` (`/activities/:id`) | Actividades evaluativas (`eva_actividades`, sujetas a `ABAC-01`, `ABAC-02` y `ABAC-03`) |
| `GET` / `PUT` | `/api/grading/sheet`, `PUT /api/grading/activity-scores` | Planilla 5D completa por grupo/asignatura/periodo y guardado en lote (cálculo ponderado, nivelación de periodo y override auditado `ABAC-03` con `closedModifyReason` ≥ 15 caracteres en `aud_eventos`) |
| `GET` / `POST` / `PUT` | `/api/grading/consolidated`, `POST /consolidated/:academicGroupId/recalculate`, `PUT /final-grades/recovery` | Consolidado anual definitivo con áreas (`aca_mallas_curriculares`), análisis de promoción y nivelación de fin de año (`eva_calificaciones_finales`) |
| `GET` | `/api/attendance/workspace` | Contexto de grupos, periodos y asignaturas habilitadas para asistencia (`ABAC-01`/`ABAC-04`) |
| `GET` / `PUT` | `/api/attendance/sheet` | Toma en lote de asistencia diaria o por asignatura (`asi_asistencias`), sincronización de `absencesCount` en `eva_calificaciones_periodo` y alertas tempranas SSE SIMPADE |
| `GET` / `PATCH` | `/api/attendance/records`, `/records/:id`, `GET /api/attendance/summary` | Historial de asistencia, registro/edición de excusas con re-sincronización de faltas y resumen de tasas/alertas por grupo |

---

## 8. Contratos Previstos para Fases 6–7 (Plantillas PDF + QR, Convivencia/PIAR y SIMAT/SIMPADE)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` / `PUT` | `/api/templates/selection` | Selecciona paquete de plantillas PDF habilitado para el colegio (`ten_plantillas_habilitadas` → `cfg_plantillas`) |
| `POST` | `/api/documents/generate` | Genera PDF (Boletín 5D, Certificado con QR, Planilla) heredando CSS y firmas del colegio (`doc_archivos`, `doc_emitidos`) |
| `CRUD` | `/api/observer/entries` | Anotaciones de convivencia Ley 1620 (cifrado AES-256-GCM en `is_confidential = true`) |
| `CRUD` | `/api/piar-counseling/records` | Fichas PIAR/orientación 100% cifradas AES-256-GCM (`ABAC-06` + `aud_datos_sensibles`) |
| `POST` / `GET` | `/api/simat-simpade/jobs` | Importación con pre-validación SIMAT, exportación CSV/XLSX SIMAT y alertas de deserción SIMPADE |
