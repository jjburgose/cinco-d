# Contratos REST Preliminares (`/api`) — CINCO D (5D)

Todos los endpoints se exponen bajo el prefijo global `/api` (Backend NestJS en puerto `4100`), documentados automáticamente con OpenAPI/Swagger en `/api/docs` y enrutados desde **Apache 2.4** preservando la cabecera `Host`.

---

## 1. Convenciones Globales de API

### Resolución de Tenant
- **Rutas de Plataforma (`/api/superadmin/**`):** Requieren dominio raíz de plataforma (`cincod.edu.co` o `admin.cincod.local`) y token JWT de `SuperAdmin` emitido contra `cincod_master`.
- **Rutas de Colegio (`/api/**` restantes):** `TenantResolutionMiddleware` extrae el subdominio de `Host` (`{slug}.cincod.edu.co`), valida en `cincod_master` que el tenant esté en estado `ACTIVE` e inyecta el `PrismaClient` de `cincod_colegio_{slug}`.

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

## 2. Superadministración SaaS (`/api/superadmin` — `cincod_master`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/superadmin/auth/login` | Login SuperAdmin (correo + contraseña Argon2id) |
| `POST` | `/api/superadmin/auth/email/request-code` | Solicita OTP de 6 dígitos (solo correos activos en `super_admins`) |
| `POST` | `/api/superadmin/auth/email/verify-code` | Verifica OTP y emite JWT + cookie `HttpOnly` Refresh |
| `GET` | `/api/superadmin/tenants` | Lista colegios, subdominios, estado y plan |
| `POST` | `/api/superadmin/tenants` | Crea tenant, aprovisiona BD `cincod_colegio_{slug}`, aplica migraciones y preset normativo (`COLOMBIA_MEN` / `GENERIC_LATAM`) |
| `PATCH` | `/api/superadmin/tenants/:id/status` | Cambia estado (`ACTIVE`, `SUSPENDED`, `ARCHIVED`) e invalida caché LRU/Redis |
| `PUT` | `/api/superadmin/tenants/:id/entitlements` | Habilita/deshabilita módulos y paquetes de plantillas PDF para un colegio |
| `GET` / `POST` / `PATCH` | `/api/superadmin/modules` | Administra catálogo global `global_modules` |
| `GET` / `POST` / `PATCH` | `/api/superadmin/template-packages` | Administra paquetes globales HTML/CSS → PDF |
| `POST` | `/api/superadmin/migrations/run` | Ejecuta migraciones Prisma en bucle sobre todos los colegios activos |

---

## 3. Portal Público, Verificación QR y Registro Configurable (`/api/public`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/public/bootstrap` | Retorna White-Label (`--brand-*`, logos), `tenant_modules` públicos, `access_config` público (`allowPublicRegistration`, roles permitidos) y `landing_modules` ordenados con `is_enabled = true` |
| `GET` | `/api/public/landing/posts` | Lista noticias, eventos y comunicados publicados |
| `GET` | `/api/public/landing/memories` | Lista memorias institucionales filtrables por año y categoría |
| `GET` | `/api/public/landing/documents` | Lista documentos de transparencia publicados (PEI, Manual, SIEE) |
| `POST` | `/api/public/pqrs` | Radica una PQRS / contacto y devuelve número de radicado |
| `POST` | `/api/public/register` | Registro público configurable (evaluado contra `ABAC-09`; crea solicitud `MANUAL_REVIEW` o dispara OTP si es `EMAIL_OTP_AUTO`) |
| `POST` | `/api/public/register/verify-otp` | Completa activación automática cuando `approval_mode = EMAIL_OTP_AUTO` |
| `GET` | `/api/public/verify-document/:code` | Verifica autenticidad de un certificado PDF emitido mediante su código QR (`documentos_emitidos`) |

---

## 4. Autenticación Escolar Dual (`/api/auth` — `cincod_colegio_{slug}`)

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
| `GET` / `PATCH` | `/api/admin/school-config` | Identidad White-Label, variables CSS `--brand-*`, DANE/NIT/ICFES opcionales y reglas normativas |
| `GET` / `PATCH` | `/api/admin/access-config` | Habilita/deshabilita registro público, roles permitidos, modo de aprobación y políticas OTP |
| `GET` / `PATCH` | `/api/admin/modules` | Activa/desactiva feature flags en `tenant_modules` (respetando entitlements de `cincod_master`) |
| `GET` / `PATCH` | `/api/admin/landing/modules` | Activa, ordena (`sort_order`) y edita configuración de las secciones de la página inicial |
| `CRUD` | `/api/admin/landing/posts`, `memories`, `documents`, `pqrs` | Gestión de contenidos públicos y respuesta de PQRS |
| `GET` / `POST` / `PATCH` | `/api/admin/users` | Creación y gestión de usuarios internos y roles RBAC |
| `GET` / `POST` | `/api/admin/registrations` | Bandeja de solicitudes pendientes (`approve` / `reject`) en modo `MANUAL_REVIEW` |
| `GET` | `/api/admin/audit` | Consulta de `auditoria` y `accesos_datos_sensibles` |

---

## 6. Estructura Académica y Matrículas (`/api/academic`, `/api/enrollments`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| `CRUD` | `/api/academic/years`, `campuses`, `shifts`, `grades`, `groups`, `areas`, `subjects` | Gestión de estructura institucional (compatible CLEI/SIMAT) |
| `CRUD` | `/api/academic/curriculum-plans`, `teacher-assignments` | Mallas curriculares y carga académica docente (`ABAC-01`) |
| `CRUD` | `/api/students`, `/api/guardians` | Ficha integral SIMAT/SIMPADE con campos opcionales |
| `POST` | `/api/enrollments` | Matricula estudiante validando cupo con `SELECT ... FOR UPDATE` sobre `grupos.enrolled_count` |
| `PATCH` | `/api/enrollments/:id/withdraw` | Registra retiro oficial (`RETIRADO`) tipificado con `catalogo_causas_retiro_simpade` |

---

## 7. Motor 5D, Asistencia, Plantillas PDF, Convivencia y SIMAT/SIMPADE

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` / `PUT` | `/api/grading-5d/scale-config` | Configura escala (por defecto `1.00–5.00`), niveles de Desempeño, componentes y periodos |
| `GET` / `PUT` | `/api/grading-5d/periods/:periodId/sheet` | Planilla docente 5D (`ABAC-01`, `ABAC-02`) con cálculo automático de promedio y desempeño |
| `PATCH` | `/api/grading-5d/period-grades/:id/override-closed` | Corrección excepcional en periodo cerrado (`grades:modify_closed` + `ABAC-03` + auditoría) |
| `POST` / `GET` | `/api/attendance/group/:groupId` | Toma e historial de asistencia diaria o por asignatura (`ABAC-01`) |
| `GET` / `PUT` | `/api/templates/selection` | Selecciona paquete de plantillas PDF habilitado para el colegio |
| `POST` | `/api/documents/generate` | Genera PDF (Boletín 5D, Certificado con QR, Planilla) heredando CSS y firmas del colegio |
| `CRUD` | `/api/observer/entries` | Anotaciones de convivencia Ley 1620 (cifrado AES-256-GCM en `is_confidential = true`) |
| `CRUD` | `/api/piar-counseling/records` | Fichas PIAR/orientación 100% cifradas AES-256-GCM (`ABAC-06` + `accesos_datos_sensibles`) |
| `POST` / `GET` | `/api/simat-simpade/jobs` | Importación con pre-validación SIMAT, exportación CSV/XLSX SIMAT y alertas de deserción SIMPADE |
