# Estructura del Monorepo y Arquitectura de Enrutamiento — CINCO D (5D)

Este documento define la organización oficial del monorepo **CINCO D** (`pnpm` Workspaces + `Turborepo`) y la topología de red con **Apache HTTP Server 2.4** como reverse proxy wildcard multi-tenant.

---

## 1. Árbol de Directorios del Monorepo

```text
cinco-d/
├── .github/
│   └── workflows/
│       ├── ci.yml                              # Lint, typecheck, validación Prisma dual y tests
│       ├── security-audit.yml                  # Auditoría de dependencias, SAST y escaneo de secretos
│       └── deploy.yml                          # Despliegue controlado + migraciones en bucle por tenant
├── apps/
│   ├── backend/                                # NestJS (TypeScript estricto, puerto 4100)
│   │   ├── prisma/
│   │   │   ├── master/
│   │   │   │   ├── schema.prisma               # BD Maestra: db_cincod (MariaDB 11, prefijos xxx_)
│   │   │   │   ├── migrations/                 # Historial de migraciones maestras
│   │   │   │   └── seed.ts                     # Seed de SuperAdmin raíz, módulos y paquetes PDF
│   │   │   └── tenant/
│   │   │       ├── schema.prisma               # BD Plantilla Colegio: db_cincod_template / db_cincod_{slug}
│   │   │       ├── migrations/                 # Migraciones ejecutadas en bucle sobre BDs activas
│   │   │       └── presets/
│   │   │           ├── colombia-men.preset.ts  # Preset Decreto 1290/1421, Ley 115/1620/1581, SIMAT/SIMPADE
│   │   │           └── generic-latam.preset.ts # Preset neutro parametrizable
│   │   ├── src/
│   │   │   ├── main.ts                         # Bootstrap NestJS (:4100), Swagger (/api/docs), Helmet, CORS
│   │   │   ├── app.module.ts                   # Módulo raíz del monolito modular
│   │   │   ├── config/                         # Validación tipada de variables de entorno (Zod/env)
│   │   │   ├── core/                           # Infraestructura transversal (sin lógica de negocio escolar)
│   │   │   │   ├── audit/                      # Servicio append-only para aud_eventos y aud_datos_sensibles
│   │   │   │   ├── crypto/                     # Envelope Encryption AES-256-GCM (KEK/DEK, key_version) + Argon2id
│   │   │   │   ├── filters/                    # GlobalExceptionFilter con códigos estandarizados y requestId
│   │   │   │   ├── logger/                     # Pino JSON logger con correlación requestId y redacción PII
│   │   │   │   ├── mail/                       # Adaptador SMTP para códigos OTP y notificaciones
│   │   │   │   ├── prisma/                     # MasterPrismaService + TenantPrismaManager (pool LRU)
│   │   │   │   ├── storage/                    # Almacenamiento aislado /storage/tenants/{slug}/ + magic bytes
│   │   │   │   └── tenancy/                    # TenantResolutionMiddleware (Host -> Tenant) y AsyncLocalStorage
│   │   │   └── modules/                        # Dominios funcionales desacoplados
│   │   │       ├── academic/                   # Años lectivos, sedes, jornadas, grados/CLEI, grupos, áreas, carga
│   │   │       ├── admissions/                 # (Fase 8) Proceso de admisiones e inscripciones en línea
│   │   │       ├── attendance/                 # Registro de asistencia por grupo/asignatura y alertas
│   │   │       ├── auth/                       # Login correo+contraseña, correo+OTP, password setup y refresh rotation
│   │   │       ├── enrollments/                # Estudiantes, acudientes, matrículas con FOR UPDATE, cupos y SIMAT/SIMPADE
│   │   │       ├── finance/                    # (Fase 8) Conceptos de cobro, facturación DECIMAL(14,2) y pagos
│   │   │       ├── grading-5d/                 # Motor 5D parametrizable, planillas docentes, nivelaciones y cierres
│   │   │       ├── landing/                    # Gestión y lectura pública de web_landing_modulos, noticias, memorias, PQRS
│   │   │       ├── observer/                   # Observador del estudiante (Ley 1620) con cifrado en faltas graves
│   │   │       ├── piar-counseling/            # Fichas de orientación y PIAR (Decreto 1421) 100% cifradas AES-256-GCM
│   │   │       ├── public-registration/        # Registro público configurable y bandeja de aprobación administrativa
│   │   │       ├── rbac/                       # Guards RBAC (modulo:accion), Policies ABAC y gestión de roles internos
│   │   │       ├── schedules/                  # (Fase 8) Generador y consulta de horarios académicos
│   │   │       ├── school-config/              # White-Label CSS, datos institucionales, access_config y feature flags
│   │   │       ├── simat-simpade/              # Importador/exportador CSV/XLSX SIMAT y motor de alertas SIMPADE
│   │   │       ├── superadmin/                 # Gestión de tenants, suscripciones, módulos globales, plantillas y migraciones
│   │   │       └── templates-pdf/              # Renderizador HTML/CSS -> PDF y verificación pública QR
│   │   ├── test/
│   │   │   ├── e2e/                            # Pruebas de aislamiento multi-tenant, concurrencia y RBAC/ABAC
│   │   │   └── unit/                           # Pruebas unitarias de motor 5D, crypto y políticas
│   │   ├── nest-cli.json
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── frontend/                               # Next.js App Router + Tailwind + shadcn/ui (puerto 3100)
│       ├── public/
│       │   └── assets/                         # Recursos estáticos propios de plataforma
│       ├── src/
│       │   ├── app/
│       │   │   ├── layout.tsx                  # RootLayout + inyección dinámica de CSS variables (--brand-*)
│       │   │   ├── (public)/                   # Portal público modular del colegio (https://{slug}.cincod.edu.co)
│       │   │   │   ├── page.tsx                # Renderiza secciones habilitadas según web_landing_modulos
│       │   │   │   ├── noticias/               # Detalle de noticias y eventos
│       │   │   │   ├── memorias/               # Archivo histórico y galería por años/promociones
│       │   │   │   ├── documentos/             # PEI, Manual de Convivencia, SIEE
│       │   │   │   ├── registro/               # Registro público (solo si allow_public_registration = true)
│       │   │   │   ├── pqrs/                   # Buzón de contacto y PQRS
│       │   │   │   └── verificar/[code]/       # Verificación pública de certificados PDF por código QR
│       │   │   ├── (auth)/                     # Flujos de acceso unificados por correo electrónico
│       │   │   │   ├── login/                  # Pestañas: Correo + Contraseña | Correo + Código OTP
│       │   │   │   ├── setup-password/         # Definición o restablecimiento de contraseña vía OTP
│       │   │   │   └── superadmin-login/       # Acceso dedicado en dominio raíz de plataforma
│       │   │   ├── (superadmin)/               # Consola SaaS (solo db_cincod / SUPER_ADMIN)
│       │   │   │   └── superadmin/
│       │   │   │       ├── tenants/            # Aprovisionamiento, subdominios, estado y presets normativos
│       │   │   │       ├── modules/            # Catálogo global de módulos y entitlements
│       │   │   │       ├── templates/          # Catálogo global de paquetes de plantillas PDF
│       │   │       └── migrations/         # Monitor y ejecución de migraciones en bucle
│       │   │   ├── (admin)/                    # Panel de administración integral del colegio (SCHOOL_ADMIN)
│       │   │   │   └── admin/
│       │   │   │       ├── branding/           # Colores CSS, escudo, firmas y datos opcionales (DANE/NIT)
│       │   │   │       ├── modules/            # Feature flags (cfg_modulos)
│       │   │   │       ├── landing-builder/    # Interruptores, sort_order y editor de web_landing_modulos
│       │   │   │       ├── access-policy/      # Configuración de registro público y aprobaciones
│       │   │   │       ├── users-rbac/         # Usuarios, roles internos y aprobaciones pendientes
│       │   │   │       ├── academic/           # Años, sedes, jornadas, grados/CLEI, grupos y carga docente
│       │   │   │       ├── enrollments/        # Matrículas SIMAT y fichas SIMPADE
│       │   │   │       ├── grading-config/     # Configuración del motor 5D (escala, desempeños, periodos)
│       │   │   │       ├── templates/          # Selección del paquete de plantillas PDF
│       │   │   │       ├── simat-simpade/      # Importación/exportación SIMAT y alertas SIMPADE
│       │   │   │       └── audit/              # Visor de auditoría y accesos a datos sensibles
│       │   │   ├── (teacher)/                  # Workspace docente (sujeto a ABAC de carga y ventana)
│       │   │   │   └── docente/
│       │   │   │       ├── grupos/             # Grupos/asignaturas asignadas en aca_carga_docente
│       │   │   │       ├── calificaciones-5d/  # Planilla 5D por periodo/componentes/logros
│       │   │   │       ├── asistencia/         # Toma de asistencia diaria o por asignatura
│       │   │   │       └── observador/         # Anotaciones de convivencia escolar
│       │   │   └── (family)/                   # Portal de Estudiantes y Acudientes
│       │   │       └── familia/
│       │   │           ├── boletines/          # Consulta y descarga de boletines 5D y certificados QR
│       │   │           ├── calificaciones/     # Seguimiento parcial y desempeños
│       │   │           ├── asistencia/         # Historial de inasistencias y excusas
│       │   │           └── convivencia/        # Observador autorizado y citaciones
│       │   ├── components/
│       │   │   ├── ui/                         # Primitivas shadcn/ui
│       │   │   ├── branding/                   # BrandProvider, ThemeCssInjector, SchoolHeader/Footer
│       │   │   ├── landing/                    # Renderizadores modulares (Hero, About, Memories, PQRS, etc.)
│       │   │   └── shared/                     # DataTables, guardas de permisos y manejo de errores API
│       │   ├── hooks/                          # Hooks TanStack Query por dominio
│       │   ├── lib/                            # Cliente HTTP (preserva Host/cookies), utilidades Zod
│       │   ├── stores/                         # Stores Zustand (sesión activa, tenant bootstrap, UI state)
│       │   └── styles/                         # globals.css con tokens CSS White-Label
│       ├── next.config.ts
│       ├── package.json
│       ├── tailwind.config.ts
│       └── tsconfig.json
├── packages/
│   ├── eslint-config/                          # Reglas compartidas ESLint + Prettier
│   ├── shared-types/                           # Enums, códigos RBAC, códigos de error, DTOs e interfaces
│   └── shared-validation/                      # Esquemas Zod compartidos entre NestJS y Next.js
├── infrastructure/
│   ├── apache/                                 # Reverse Proxy Apache HTTP Server 2.4
│   │   ├── httpd-vhosts-cincod.conf            # VirtualHost wildcard producción (*.cincod.edu.co)
│   │   ├── httpd-vhosts-cincod.dev.conf        # VirtualHost desarrollo local (:8085 / :8445)
│   │   ├── security-headers.conf               # HSTS, X-Content-Type-Options, X-Frame-Options, ServerTokens
│   │   ├── ssl-params.conf                     # TLS 1.2/1.3 + Wildcard Certbot DNS-01
│   │   └── README.md                           # Módulos requeridos y guía de despliegue Apache 2.4
│   └── docker/
│       ├── docker-compose.yml                  # MariaDB local (:3306) o Docker opc. (:3307), Redis (:6380), Mailpit (:1026/:8026), Apache (:8085/:8445)
│       ├── Dockerfile.apache
│       ├── Dockerfile.backend
│       ├── Dockerfile.frontend
│       └── mariadb/
│           └── init/                           # Script inicial de creación de db_cincod y usuario de servicio
├── docs/
│   ├── architecture/
│   │   ├── monorepo-structure.md               # Este documento
│   │   └── rbac-abac-matrix.md                 # Matriz RBAC + 9 Políticas ABAC
│   ├── database/
│   │   └── er-design.md                        # Diseño ER, Envelope Encryption y mapeo SIMAT/SIMPADE
│   ├── api/
│   │   └── rest-contracts.md                   # Contratos REST preliminares (/api)
│   └── deployment/                             # (Fase 9) Runbooks de despliegue, Certbot DNS-01 y backups
├── scripts/
│   ├── provision-tenant.ts                     # CLI de aprovisionamiento de BD y preset normativo
│   ├── migrate-all-tenants.ts                  # CLI de migraciones Prisma en bucle sobre BDs activas
│   ├── seed-master.ts                          # Bootstrap inicial de db_cincod
│   └── backup-encrypted.sh                     # (Fase 9) Respaldo cifrado de MariaDB y /storage/tenants
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
├── README.md
└── turbo.json
```

---

## 2. Arquitectura de Enrutamiento con Apache HTTP Server 2.4

### Flujo de Peticiones Multi-Tenant

```text
Navegador (https://colegio1.cincod.edu.co)
   │
   ▼
Apache HTTP Server 2.4 (VirtualHost Wildcard: ServerName cincod.edu.co, ServerAlias *.cincod.edu.co)
   ├── ProxyPreserveHost On          <-- Preserva Host: colegio1.cincod.edu.co
   ├── RequestHeader X-Forwarded-Proto "https"
   ├── RequestHeader X-Forwarded-For / X-Real-IP
   ├── Cabeceras de seguridad (HSTS, nosniff, SAMEORIGIN, Referrer-Policy, ServerTokens Prod)
   ├── LimitRequestBody & bloqueo de rutas privadas (/storage/* nunca expuesto por Apache)
   │
   ├──► /api/*  ──► NestJS Backend (127.0.0.1:4100)
   │                   ├── TenantResolutionMiddleware lee Host -> slug ("colegio1")
   │                   ├── Consulta db_cincod (caché LRU/Redis) -> valida tenant ACTIVE
   │                   └── Asigna PrismaClient hacia BD db_cincod_colegio1
   │
   └──► /*      ──► Next.js Frontend (127.0.0.1:3100)
                       ├── Recibe Host preservado para SSR / bootstrap White-Label
                       └── Inyecta variables CSS (--brand-primary, etc.) y renderiza (public)/(auth)/paneles
```

### Reglas Obligatorias de Aislamiento
1. **Un único código base, cero datos mezclados:** Las rutas `/api/superadmin/*` operan exclusivamente sobre `db_cincod` en el dominio raíz de plataforma; las rutas escolares operan exclusivamente sobre la BD `db_cincod_{slug}` resuelta desde el subdominio.
2. **Almacenamiento fuera del webroot:** El directorio `/storage/tenants/{slug}/` reside fuera de `DocumentRoot` de Apache. Toda descarga (escudos, anexos PIAR, boletines PDF, documentos institucionales) pasa por el backend NestJS con validación de permisos, control ABAC y verificación de magic bytes al subir.
3. **Puertos reservados:** `3000` y `4000` no se utilizan en ningún entorno del proyecto; Frontend usa `3100` y Backend usa `4100`.
