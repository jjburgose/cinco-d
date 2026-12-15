# CINCO D (5D) — Plataforma SaaS Multi-Tenant de Gestión Escolar

**CINCO D (5D)** es una plataforma web SaaS **multi-tenant (multi-colegio)** de gestión académica, convivencia escolar y administración institucional con **un único código base** y **bases de datos independientes por institución** (`db_cincod` maestra + `db_cincod_{slug}` por colegio, con prefijo funcional de 3 letras + `_` en todas las tablas, p. ej. `adm_super_admins`, `cfg_colegio`, `seg_usuarios`).

- **Significado de 5D:** El **5** representa la excelencia académica o nota máxima, y la **D** representa la valoración por **Desempeño** (*Superior, Alto, Básico, Bajo*), operando sobre un motor evaluativo totalmente parametrizable por institución.
- **Enfoque Normativo Flexible:** Incorpora la normativa educativa colombiana (**Decreto 1290 de 2009**, **Ley 115 de 1994**, **Decreto 1421 de 2017 — PIAR**, **Ley 1620 de 2013** y **Ley 1581 de 2012**) como **preset predeterminado** opcional al aprovisionar un colegio, sin imponer rigidez: cada institución puede activar, adaptar o desactivar reglas, escalas, calendarios (A, B o personalizado), moneda y zona horaria.
- **White-Label & Portal Modular:** Cada colegio opera bajo su propio subdominio (`https://{slug}.cincod.edu.co`) preservado por **Apache HTTP Server 2.4** (`ProxyPreserveHost On`), con colores CSS dinámicos, escudo, paquete de plantillas PDF y secciones públicas activables desde el panel de administración.

---

## Asignación de Puertos del Proyecto

> Los puertos `3000` y `4000` permanecen reservados para otro proyecto en el entorno local del equipo. **CINCO D** utiliza exclusivamente los siguientes puertos:

| Servicio | Puerto Local (Dev) | Puerto Contenedor / Prod | Descripción |
| --- | :---: | :---: | --- |
| **Frontend (Next.js App Router)** | `3100` | `3100` | Portal público y paneles por actor (`(public)`, `(auth)`, `(superadmin)`, `(admin)`, `(teacher)`, `(family)`) |
| **Backend (NestJS REST API)** | `4100` | `4100` | API REST bajo `/api` y documentación OpenAPI/Swagger en `/api/docs` |
| **Apache HTTP Server 2.4** | `8085` (HTTP) / `8445` (HTTPS) | `80` / `443` | Reverse proxy wildcard (`*.cincod.edu.co`) con `ProxyPreserveHost On` |
| **MariaDB 11 (InnoDB)** | `3306` (`localhost`) / `3307` (Docker opc.) | `3306` | BD Maestra (`db_cincod`) y BDs aisladas (`db_cincod_{slug}`) |
| **Redis** | `6380` | `6379` | Caché de resolución de tenants, rate limiting y colas |
| **Mailpit (SMTP Dev)** | `1026` (SMTP) / `8026` (UI) | — | Captura local de correos OTP y notificaciones |

---

## Documentación de la Fase 1 (Arquitectura y Modelado)

| Entregable | Descripción | Documento |
| --- | --- | --- |
| **Estructura del Monorepo y Proxy Apache** | Árbol completo de directorios (`pnpm` + `Turborepo`), arquitectura modular y flujo de enrutamiento con Apache 2.4 | [monorepo-structure.md](docs/architecture/monorepo-structure.md) |
| **Esquema Prisma Maestro (`db_cincod`)** | Tenants, SuperAdmins, módulos globales, paquetes de plantillas, historial de migraciones y auditoría (prefijos `adm_`, `ten_`, `mod_`, `tpl_`, `mig_`, `aud_`) | [master/schema.prisma](apps/backend/prisma/master/schema.prisma) |
| **Esquema Prisma Plantilla Colegio (`db_cincod_template`)** | Configuración White-Label, registro configurable, landing modular, usuarios/RBAC, estructura SIMAT/SIMPADE, motor 5D, convivencia/PIAR cifrado, plantillas PDF y auditoría (prefijos `cfg_`, `web_`, `seg_`, `aca_`, `est_`, `eva_`, `asi_`, `cnv_`, `doc_`, `syn_`, `fin_`, `aud_`) | [tenant/schema.prisma](apps/backend/prisma/tenant/schema.prisma) |
| **Diseño Entidad-Relación (ER) y Cifrado** | Diagramas ER (Mermaid), convenciones MariaDB 11, envelope encryption AES-256-GCM y mapeo SIMAT/SIMPADE | [er-design.md](docs/database/er-design.md) |
| **Matriz RBAC y Políticas ABAC** | Separación SuperAdmin vs. SchoolAdmin, catálogo `modulo:accion` y las 9 políticas ABAC escolares | [rbac-abac-matrix.md](docs/architecture/rbac-abac-matrix.md) |
| **Estándares de UI/UX** | Menú vertical izquierdo tipo acordeón, formularios por pestañas, validaciones por campo, alertas top-right e iconografía obligatoria | [ui-ux-standards.md](docs/architecture/ui-ux-standards.md) |
| **Contratos REST Preliminares** | Especificación de endpoints `/api`, sobres estándar de respuesta/error y flujos de autenticación | [rest-contracts.md](docs/api/rest-contracts.md) |

---

## Plan de Ejecución por Fases

- [x] **Fase 1:** Arquitectura, estructura del monorepo, diseño ER + `schema.prisma` (`db_cincod` y `db_cincod_template` con prefijos funcionales de 3 letras), matriz RBAC/ABAC y contratos REST preliminares.
- [x] **Fase 2:** Setup del monorepo (`pnpm` + `Turborepo`), Docker Compose, Apache 2.4 Reverse Proxy wildcard (`ProxyPreserveHost On`), Prisma Dual (`db_cincod` + `TenantPrismaManager` LRU), NestJS core (`:4100`), Next.js App Router shell (`:3100`) y scripts CLI (`db:seed:master`, `tenant:provision`, `tenant:migrate:all`).
- [x] **Fase 3:** Autenticación dual (correo+contraseña Argon2id y correo+OTP), registro público configurable (`MANUAL_REVIEW` / `EMAIL_OTP_AUTO`), rotación JWT/Refresh con detección de reuso (`family_id`), paneles SuperAdmin y Administrador del Colegio, White-Label CSS (`--brand-*`), storage aislado con magic bytes y gestor de página inicial modular + PQRS.
- [ ] **Fase 4:** Estructura académica (años, sedes, jornadas, grados/CLEI, grupos con `FOR UPDATE`) y ficha integral de matrícula (SIMAT/SIMPADE).
- [ ] **Fase 5:** Motor parametrizable de calificaciones 5D, planillas docentes con ABAC, nivelaciones y asistencia.
- [ ] **Fase 6:** Motor HTML/CSS → PDF con paquetes de plantillas (Boletines, Certificados con QR y Planillas).
- [ ] **Fase 7:** Convivencia (observador) y PIAR cifrados con AES-256-GCM, interoperabilidad CSV/XLSX SIMAT/SIMPADE, alertas de deserción y portal de familias.
- [ ] **Fase 8:** Finanzas (`DECIMAL(14,2)`), generador de horarios, admisiones en línea y analítica.
- [ ] **Fase 9:** Pruebas de aislamiento, concurrencia y seguridad, endurecimiento Apache/TLS, CI/CD y backups cifrados.
