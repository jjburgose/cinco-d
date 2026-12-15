# SESSION HANDOFF — CINCO D (5D)

> **Última actualización:** 2026-12-15  
> **Rama Git:** `main` (repositorio remoto `https://github.com/jjburgose/cinco-d.git`, formato `object-format=sha256`)  
> **Estado Git:** 18 commits locales adelantados respecto a `origin/main` (el `git push` solo se ejecuta cuando el usuario lo indique explícitamente).

---

## 1. Estado General

- **Fases completadas:** **Fase 1, Fase 2 y Fase 3 de 9** (100% funcionales y verificadas en vivo), más el sistema transversal de UI/UX, alertas en vivo SSE, tablas `DataTable` con impresión/Excel, paginación pública configurable y el módulo de **Institución + Sedes Educativas (`aca_sedes`)** (adelanto operativo de Fase 4).
- **Fase actual lista para iniciar:** **Fase 4 de 9 — Estructura Académica y Matrículas (compatible SIMAT/SIMPADE)**.
- **Avance estimado global del proyecto:** **~38%** (3 de 9 fases completas + fundamentos transversales y catálogo `aca_sedes` ya construidos).

| Fase | Estado | Resumen |
| :--- | :--- | :--- |
| Fase 1 — Arquitectura y Modelado | Completada | Monorepo, ER, `schema.prisma` master/tenant, RBAC/ABAC, contratos REST. |
| Fase 2 — Infraestructura Multi-Tenant | Completada | `pnpm` + Turborepo, Apache 2.4 prod, Dual Prisma LRU, scripts CLI y presets. |
| Fase 3 — Auth, RBAC, White-Label, Landing y UX | Completada | Login dual Argon2id/OTP, registro configurable, paneles SuperAdmin/Admin, White-Label, landing modular, SSE, `DataTable`, Institución + Sedes. |
| **Fase 4 — Estructura Académica y Matrículas** | **Siguiente** | Años lectivos, jornadas, grados/CLEI, grupos (`FOR UPDATE`), áreas/asignaturas, carga docente y ficha integral SIMAT/SIMPADE. |
| Fases 5 a 9 | Pendientes | Motor 5D y asistencia → Plantillas PDF → Convivencia/PIAR/SIMAT/SIMPADE/Familias → Finanzas/Horarios/Admisiones → Calidad y despliegue. |

---

## 2. Lo que se completó en esta sesión

### `apps/backend` (NestJS 11 — Puerto `4100`, `/api`, Swagger `/api/docs`)
- **Núcleo Multi-Tenant y Seguridad (`src/core/`):**
  - `MasterPrismaService`, `TenantPrismaManager` (pool LRU por colegio), `TenantCacheService`, `TenantResolutionMiddleware` (compatible con Apache prod y `*.localhost` / `x-forwarded-host` / `x-tenant-slug` en dev).
  - `PasswordService` (Argon2id nativo de Node 24), `EnvelopeCryptoService` (AES-256-GCM con `key_version`), `MailService`, `AuditService` (redacción de secretos), `StorageService` (validación MIME + magic bytes en `/storage/tenants/{slug}`), `GlobalExceptionFilter`, `ResponseEnvelopeInterceptor` (con bypass SSE).
- **Autenticación Dual y Registro Configurable (`src/modules/auth/`, `src/modules/public-registration/`, `src/modules/rbac/`):**
  - `tenant-auth.controller.ts` / `tenant-auth.service.ts`: login correo+contraseña, login correo+OTP (6 dígitos SHA-256), `password/setup`, JWT 15 min con `tenantId`, Refresh Token opaco rotativo en cookie `HttpOnly` con detección de reuso por `family_id`.
  - `superadmin-auth.controller.ts` / `superadmin-auth.service.ts`: sesión independiente contra `db_cincod`.
  - `public-registration.controller.ts` / `public-registration.service.ts`: soporta modo cerrado, `MANUAL_REVIEW` y `EMAIL_OTP_AUTO`.
  - `guards.ts`: `TenantJwtAuthGuard`, `SuperAdminJwtAuthGuard`, `PermissionsGuard` (`@RequirePermissions`).
- **Administración, Portal Público y Alertas en Vivo:**
  - `src/modules/superadmin/`: gestión de colegios, aprovisionamiento, estados, entitlements de módulos, plantillas e historial de migraciones.
  - `src/modules/school-config/school-admin.controller.ts`: configuración institucional con **Rector(a) y Secretario(a) vinculados a `seg_usuarios`** (`rectorUserId`, `secretaryUserId`) y firmas digitales; **CRUD completo de Sedes Educativas (`/api/admin/campuses`, `POST /:id/set-main` con transacción atómica para una única Sede Principal)**; módulos, política de acceso, usuarios (incluyendo rol `RECTOR`), aprobaciones y auditoría.
  - `src/modules/landing/landing-admin.controller.ts` & `public-portal.controller.ts`: CRUD de secciones, carrusel hero, noticias, memorias, documentos PDF y PQRS; endpoints públicos paginados (`GET /api/public/posts`, `/memories`, `/documents`); `GET /api/public/bootstrap` enriquecido con `mainCampus`, `campuses` y directivos vinculados.
  - `src/modules/notifications/notifications.controller.ts` & `notifications.service.ts`: alertas persistentes por usuario (`not_notificaciones`) con streaming en vivo **SSE (`GET /api/notifications/stream`)**, conteo de no leídas, marcar leídas y disparadores automáticos en PQRS y solicitudes de registro.

### `apps/frontend` (Next.js App Router — Puerto `3100`)
- **Proxy de desarrollo:** `src/app/api/[...path]/route.ts` preserva `x-forwarded-host`, cookies múltiples (`Set-Cookie`) y streaming SSE sin búfer.
- **Sistema de Diseño UI/UX obligatorio (`docs/architecture/ui-ux-standards.md`):**
  - `src/components/layout/accordion-sidebar-shell.tsx`: menú vertical izquierdo tipo acordeón con iconografía `lucide-react` y campanita superior derecha.
  - `src/components/ui/form-tabs.tsx`, `form-field.tsx` (`extractFieldErrors`), `toast-provider.tsx` (alertas profesionales superior derecha).
  - `src/components/ui/data-table.tsx`: tabla interna estándar con búsqueda en vivo, paginación (`5/10/20/50/100`), impresión con encabezado institucional y exportación real a Excel (`.xlsx` con `xlsx`/SheetJS).
  - `src/components/ui/public-pagination.tsx`: paginación pública White-Label.
  - `src/components/notifications/notification-bell.tsx`: campanita SSE en vivo con contador, lista desplegable y deep-linking (`?section=&tab=`).
- **Portal Público Modular White-Label (`src/app/(public)/`, `src/components/landing/`):**
  - `public-shell.tsx`: menú superior fijo + pie de página configurable de 3 secciones heredando la **Sede Principal**.
  - `hero-carousel.tsx` & `hero-banner-admin-editor.tsx`: carrusel compacto multi-imagen con textos superpuestos y temporizador configurable.
  - `public-portal.tsx` (`/`): carrusel + noticias paginadas + oferta + admisiones.
  - Páginas dedicadas enlazadas desde menú y pie de página: `/acerca` (equipo directivo vinculado + sedes), `/memorias` (paginada por año), `/documentos` (paginada por categoría con descarga PDF), `/contacto` (Sede Principal + directorio de sedes + buzón PQRS) y `/registro`.
- **Paneles Autenticados:**
  - `src/app/(admin)/admin/page.tsx` + `src/components/admin/campuses-manager.tsx`: reorganizado en **Institución y Sedes** (*Datos de la Institución* con Rector/Secretaria vinculados y firmas, *Sedes Educativas* con Sede Principal atómica), **Portal Público Web** (*Diseño Web y Pie de Página*, *Banner y Secciones* con `Elementos/pág`, *Noticias/Memorias/Docs/PQRS*), **Seguridad y Comunidad** (*Módulos*, *Política de Acceso*, *Usuarios y Solicitudes*) y **Gestión Académica 5D** (Fases 4–6).
  - `src/app/(superadmin)/superadmin/page.tsx`: consola multi-colegio con `DataTable` oscuro.
  - `src/app/(auth)/`: `/login`, `/setup-password`, `/superadmin-login`; esqueletos iniciales de `/docente` y `/familia`.

### `packages/` e `infrastructure/`
- `packages/shared-types`: módulos globales, secciones landing, roles (`SCHOOL_ADMIN`, `RECTOR`, coordinadores, docente, etc.), permisos RBAC y códigos de error.
- `packages/shared-validation`: esquemas Zod compartidos (incluyendo `schoolConfigUpdateSchema`, `campusCreateSchema`, `campusUpdateSchema`, auth, registro y PQRS).
- `packages/eslint-config`: reglas unificadas de linting.
- `infrastructure/apache/`: `httpd-vhosts-cincod.conf` (wildcard `*.cincod.edu.co`, `ProxyPreserveHost On`, `mod_proxy_wstunnel`), `security-headers.conf`, `ssl-params.conf` (**solo producción**).
- `infrastructure/docker/`: `docker-compose.yml`, `Dockerfile.apache`, `mariadb/init/01-init-db-cincod.sql`.
- `scripts/`: `seed-master.ts`, `provision-tenant.ts` (actualizado con rol `RECTOR` y `SEDE-01` principal), `migrate-all-tenants.ts`.

### Pruebas ejecutadas y aprobadas
- `pnpm -r run typecheck`: **0 errores** en los 5 proyectos del workspace.
- Pruebas HTTP en vivo contra `http://127.0.0.1:3100` (`x-tenant-slug: demo`): login admin, SSE `/api/notifications/stream`, endpoints públicos paginados (`/posts`, `/memories`, `/documents`), CRUD de sedes con invariante atómica de `is_main`, `/api/public/bootstrap` con `mainCampus`/`campuses` y `HTTP 200` en `/`, `/acerca`, `/memorias`, `/documentos`, `/contacto`, `/admin` y `/superadmin`.

---

## 3. Estado de Base de Datos y Multi-Tenancy

> **Nota de nomenclatura vigente:** A diferencia del borrador inicial del prompt, el proyecto usa **`db_cincod`** como BD maestra y **`db_cincod_template` / `db_cincod_{slug}`** como BDs por colegio, con **prefijo funcional de 3 letras + `_` obligatorio en todas las tablas**.

- **Motor local:** MariaDB 11 en `localhost:3306` (credenciales exclusivamente en `.env` ignorado por Git).
- **BD Maestra (`db_cincod` — `apps/backend/prisma/master/schema.prisma`):**
  - Prefijos: `adm_`, `ten_`, `mod_`, `tpl_`, `mig_`, `aud_`.
  - Estado: sincronizada y sembrada con SuperAdmin activo `jjburgose@gmail.com`, catálogo de módulos, plantillas y registro del tenant `demo`.
- **BD Plantilla / Colegio (`db_cincod_template` / `db_cincod_demo` — `apps/backend/prisma/tenant/schema.prisma`):**
  - Prefijos: `cfg_`, `web_`, `seg_`, `aca_`, `est_`, `eva_`, `asi_`, `cnv_`, `doc_`, `syn_`, `fin_`, `not_`, `aud_`.
  - Cambios recientes ya aplicados y migrados a `db_cincod_demo` vía `pnpm run tenant:migrate:all`:
    - Nueva tabla `not_notificaciones` (`UserNotification`).
    - `cfg_colegio`: columnas `rector_user_id` y `secretary_user_id` (FK a `seg_usuarios`).
    - `aca_sedes`: columnas `city_name`, `department_name`, `phone`, `email`, `schedule_info`, `coordinator_user_id` (FK a `seg_usuarios`).
  - Datos sembrados en `db_cincod_demo`: usuario `jjburgose@gmail.com` (`SCHOOL_ADMIN`), rol `RECTOR` con 13 permisos, Sede Principal inicial `SEDE-01`, preset `COLOMBIA_MEN` (escala 5D, jornadas, grados/CLEI, áreas, causas SIMPADE).
- **Migraciones pendientes:** **Ninguna**. Ambos clientes Prisma (`@prisma/client-master` y `@prisma/client-tenant`) están generados y `db_cincod_demo` está al día.

---

## 4. Decisiones Técnicas Tomadas

1. **Puertos reservados:** `3000` y `4000` están ocupados por otro proyecto → usar siempre **Frontend `3100`** (`http://demo.localhost:3100`) y **Backend `4100`** (`http://localhost:4100/api`).
2. **Apache solo para producción:** En desarrollo no se usa Apache ni Docker para enrutar; Next.js (`apps/frontend/src/app/api/[...path]/route.ts`) reenvía `/api/*` con `x-forwarded-host` preservado hacia NestJS.
3. **Convención estricta de BD:** Master = `db_cincod`, Tenant = `db_cincod_{slug}`, **toda tabla nueva debe llevar prefijo de 3 letras + `_`** (`aca_`, `est_`, `eva_`, `asi_`, `not_`, etc.).
4. **Windows 11 ARM64 + Node 24:**
   - Mantener `engineType = "binary"` en ambos `schema.prisma` (la librería `.dll.node` falla en ARM64).
   - Usar `crypto.argon2Sync('argon2id', ...)` nativo de Node 24.
   - Al modificar `packages/shared-types` o `packages/shared-validation`, recompilarlos antes de validar backend: `pnpm --filter @cincod/shared-types --filter @cincod/shared-validation run build`.
   - No ejecutar `next build` mientras el usuario tenga `pnpm run dev:frontend` corriendo (rompe `.next/`).
5. **Política Git:** Registrar commits locales descriptivos en `main`, **NO ejecutar `git push`** hasta que el usuario lo autorice explícitamente.
6. **Estándares UI/UX obligatorios (`docs/architecture/ui-ux-standards.md`):** Menú acordeón izquierdo, formularios por pestañas (`FormTabs`), validación por campo (`FormField`), toasts superior derecha (`ToastProvider`), iconografía `lucide-react`, campanita SSE en vivo (`NotificationBell`), tablas internas con `DataTable` (búsqueda, paginación, imprimir y Excel `.xlsx`) y paginación pública configurable.
7. **Separación de dominios en `/admin`:** *Institución y Sedes* (`cfg_colegio` + `aca_sedes` con Sede Principal única y Rector/Secretaria vinculados a usuarios registrados) separado de *Portal Público Web* (colores CSS, pie de página de 3 secciones, carrusel, secciones y contenidos).

---

## 5. Pendientes Inmediatos / Errores Conocidos

- **Errores bloqueantes conocidos:** **Ninguno** (working tree limpio, `typecheck` en 0 errores, pruebas en vivo en `HTTP 200`).
- **Pendientes administrativos / opcionales:**
  - `git push origin main` pendiente únicamente de autorización explícita del usuario (17+ commits locales listos).
  - En el panel `/admin` del colegio demo, el usuario puede crear/vincular un usuario con rol `RECTOR` en **Institución y Sedes → Datos de la Institución → Gobierno (Rector y Firmas)** cuando desee probarlo con datos reales.
  - Los portales `/docente` y `/familia` tienen actualmente vista base; se completarán progresivamente en las Fases 4, 5 y 7.

---

## 6. Siguiente Paso Exacto

Iniciar la **Fase 4 de 9 — Estructura Académica y Matrículas (compatible SIMAT/SIMPADE)**:
1. Revisar y completar los esquemas Zod en `packages/shared-validation` para Años Lectivos (`aca_anios_lectivos`), Jornadas (`aca_jornadas`), Grados/CLEI (`aca_grados`), Grupos (`aca_grupos`, ya enlazados a `aca_sedes`), Áreas y Asignaturas (`aca_areas`, `aca_asignaturas`, `aca_malla_curricular`), Carga Docente (`aca_carga_docente`, `aca_docentes`) y Estudiantes/Acudientes/Matrículas (`est_estudiantes`, `est_acudientes`, `est_matriculas`, `est_simpade_perfil`).
2. Implementar el módulo NestJS `apps/backend/src/modules/academic/` y `apps/backend/src/modules/enrollments/` con:
   - Control transaccional de cupos mediante **`SELECT ... FOR UPDATE`** sobre `aca_grupos` al matricular o trasladar estudiantes.
   - Validaciones SIMAT/SIMPADE opcionales/adaptables según el preset normativo del colegio (`cfg_colegio.normative_rules_json`).
   - Auditoría y alertas SSE pertinentes.
3. Habilitar la sección **Gestión Académica 5D → Estructura y Matrículas** en `/admin` cumpliendo todos los estándares de `docs/architecture/ui-ux-standards.md` (`FormTabs`, `FormField`, `DataTable` con imprimir y Excel, toasts e iconografía).
