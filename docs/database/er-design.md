# Diseño Entidad-Relación (ER), Cifrado y Mapeo SIMAT/SIMPADE — CINCO D

Este documento describe la arquitectura de persistencia multi-tenant sobre **MariaDB 11 (InnoDB) + Prisma ORM** con **aislamiento físico de bases de datos por colegio**.

---

## 1. Convenciones SQL y Arquitectura Dual Prisma

| Convención | Regla Obligatoria |
| --- | --- |
| **Identificadores** | `CHAR(36)` (UUID v4 / CUID2) en todas las tablas maestras y de colegio |
| **Valores monetarios** | `DECIMAL(14,2)` (`conceptos_cobro`, `facturas_estudiante`, `transacciones_pago`) |
| **Notas y pesos porcentuales** | `DECIMAL(5,2)` (`1.00–5.00`, `0.00–100.00`, ponderaciones de áreas/periodos) |
| **Timestamps** | `DATETIME(3)` con `created_at`, `updated_at` y `deleted_at` (borrado lógico) |
| **Acceso de usuarios** | Único identificador `email VARCHAR(255) UNIQUE NOT NULL` normalizado en minúsculas (sin columna `username`) |
| **Resolución de BD** | `TenantResolutionMiddleware` extrae subdominio de `Host` (`ProxyPreserveHost On`) y obtiene `PrismaClient` del `TenantPrismaManager` (pool con caché LRU) |

### Consideraciones de Unicidad con Claves Anulables en MariaDB 11
- En MariaDB/MySQL, múltiples filas con `NULL` no colisionan en índices `UNIQUE` compuestos:
  - `usuario_roles (user_id, role_id, campus_id)`: Se usa índice compuesto no único para consulta y la lógica de servicio garantiza que no exista más de un registro activo `(user_id, role_id, campus_id IS NULL)`.
  - `asistencias (enrollment_id, academic_group_id, subject_id, attendance_date)`: Cuando `subject_id` es `NULL` (asistencia diaria general), la unicidad por día se valida transaccionalmente en el servicio antes de insertar/actualizar.

---

## 2. Diagrama ER — Base Maestra (`cincod_master`)

```mermaid
erDiagram
    SUPER_ADMINS ||--o{ SUPER_ADMIN_REFRESH_TOKENS : "emite"
    SUPER_ADMINS ||--o{ SUPER_ADMIN_EMAIL_LOGIN_CODES : "solicita OTP"
    SUPER_ADMINS ||--o{ MIGRATION_RUNS : "ejecuta"
    SUPER_ADMINS ||--o{ MASTER_AUDIT_LOGS : "registra"

    TENANTS ||--o{ TENANT_MODULE_ENTITLEMENTS : "habilita plan"
    GLOBAL_MODULES ||--o{ TENANT_MODULE_ENTITLEMENTS : "asigna"

    TENANTS ||--o{ TENANT_TEMPLATE_ENTITLEMENTS : "autoriza"
    TEMPLATE_PACKAGES ||--o{ TENANT_TEMPLATE_ENTITLEMENTS : "pertenece"
    TEMPLATE_PACKAGES ||--o{ TEMPLATE_PACKAGE_ITEMS : "contiene"

    MIGRATION_RUNS ||--o{ MIGRATION_RUN_TENANT_RESULTS : "reporta"
    TENANTS ||--o{ MIGRATION_RUN_TENANT_RESULTS : "recibe"
```

---

## 3. Diagrama ER — Base Plantilla por Colegio (`cincod_colegio_template`)

### 3.1 Identidad, Landing Modular, Usuarios y RBAC

```mermaid
erDiagram
    ARCHIVOS_ALMACENADOS ||--o{ CONFIGURACION_COLEGIO : "logo/banner/firmas"
    ARCHIVOS_ALMACENADOS ||--o{ LANDING_POSTS : "portada"
    ARCHIVOS_ALMACENADOS ||--o{ INSTITUTIONAL_DOCUMENTS : "adjunto"

    USUARIOS ||--o{ USUARIO_ROLES : "posee"
    ROLES ||--o{ USUARIO_ROLES : "asigna"
    SEDES ||--o{ USUARIO_ROLES : "alcance opcional"
    ROLES ||--o{ ROL_PERMISOS : "agrupa"
    PERMISOS ||--o{ ROL_PERMISOS : "concede"

    USUARIOS ||--o{ REFRESH_TOKENS : "rotacion family_id"
    USUARIOS ||--o{ EMAIL_LOGIN_CODES : "OTP 10 min"
    USUARIOS ||--o| SOLICITUDES_REGISTRO_PUBLICO : "crea usuario"
    USUARIOS ||--o{ AUDITORIA : "traza"
```

### 3.2 Estructura Académica, Matrícula SIMAT/SIMPADE, Motor 5D y Convivencia

```mermaid
erDiagram
    ANIOS_LECTIVOS ||--o{ GRUPOS : "organiza"
    SEDES ||--o{ GRUPOS : "ubica"
    JORNADAS ||--o{ GRUPOS : "horario"
    GRADOS ||--o{ GRUPOS : "nivel/CLEI"
    DOCENTES ||--o{ CARGA_ACADEMICA_DOCENTE : "imparte"
    GRUPOS ||--o{ CARGA_ACADEMICA_DOCENTE : "recibe"
    ASIGNATURAS ||--o{ CARGA_ACADEMICA_DOCENTE : "materia"

    ESTUDIANTES ||--o{ ESTUDIANTE_ACUDIENTES : "vincula"
    ACUDIENTES ||--o{ ESTUDIANTE_ACUDIENTES : "representa"
    ESTUDIANTES ||--o{ MATRICULAS : "anual"
    GRUPOS ||--o{ MATRICULAS : "cupo FOR UPDATE"
    MATRICULAS ||--o| PERFILES_SIMPADE : "riesgo desercion"
    CATALOGO_CAUSAS_RETIRO_SIMPADE ||--o{ MATRICULAS : "tipifica retiro"

    CONFIGURACION_ESCALA_5D ||--o{ NIVELES_DESEMPENO_5D : "Superior/Alto/Basico/Bajo"
    CONFIGURACION_ESCALA_5D ||--o{ COMPONENTES_EVALUACION_5D : "pondera"
    ANIOS_LECTIVOS ||--o{ PERIODOS_ACADEMICOS : "ventana ABAC"

    MATRICULAS ||--o{ CALIFICACIONES_PERIODO : "nota 5D"
    PERIODOS_ACADEMICOS ||--o{ CALIFICACIONES_PERIODO : "periodo"
    NIVELES_DESEMPENO_5D ||--o{ CALIFICACIONES_PERIODO : "desempeno"
    MATRICULAS ||--o{ ASISTENCIAS : "control"

    ESTUDIANTES ||--o{ OBSERVADOR_ESTUDIANTE : "Ley 1620"
    ESTUDIANTES ||--o{ FICHAS_ORIENTACION_PIAR : "Decreto 1421 cifrado"
    USUARIOS ||--o{ ACCESOS_DATOS_SENSIBLES : "audita lectura"
```

---

## 4. Cifrado de Datos Sensibles (AES-256-GCM Envelope Encryption)

Para cumplir con la **Ley 1581 de 2012 (Habeas Data)**, el **Decreto 1421 de 2017 (PIAR)** y la confidencialidad en convivencia escolar:

1. **Tablas protegidas:**
   - `fichas_orientacion_piar`: 100% del contenido clínico/pedagógico cifrado (`encrypted_ciphertext`, `encrypted_iv`, `encrypted_auth_tag`, `encrypted_dek`, `key_version`).
   - `observador_estudiante`: Obligatorio cuando `is_confidential = true` (situaciones Tipo II / Tipo III graves según Ley 1620).
   - `perfiles_simpade`: Factores sociofamiliares sensibles cifrados en `sensitive_ciphertext` + `sensitive_dek`.
   - `tenants` (en `cincod_master`): Contraseña de conexión de la BD del colegio cifrada en `db_password_encrypted`.
2. **Flujo Envelope Encryption:**
   - Se genera una **DEK** aleatoria de 256 bits por registro.
   - El payload JSON se cifra con `AES-256-GCM` usando la **DEK** y un `IV` único de 96 bits, obteniendo `ciphertext` + `auth_tag`.
   - La **DEK** se cifra con la **KEK** externa (`APP_KEK_V{key_version}` inyectada vía entorno/secret manager, nunca almacenada en BD).
   - Toda lectura que descifre un registro inserta obligatoriamente un evento en `accesos_datos_sensibles`.

---

## 5. Mapeo de Interoperabilidad SIMAT y SIMPADE (Preset Colombia MEN)

> Todos los campos normativos colombianos son **opcionales y parametrizables** desde `configuracion_colegio`, permitiendo operar en otros países o instituciones privadas con reglas propias.

| Concepto Normativo | Tabla / Campos en `cincod_colegio_template` |
| --- | --- |
| **Código DANE Institución y Sede / Consecutivo** | `configuracion_colegio.dane_code`, `sedes.dane_campus_code`, `sedes.simat_consecutive` |
| **Documentos de Identidad** | Enum `DocumentType`: `RC`, `TI`, `CC`, `CE`, `PPT`, `NES`, `PASAPORTE`, `OTHER` |
| **Ubicación DIVIPOLA, Estrato, SISBÉN, EPS** | `estudiantes`: `birth_divipola_code`, `residence_divipola`, `residence_zone`, `stratum`, `sisben_group`, `eps_name` |
| **Etnia, Resguardo, Discapacidad / PIAR, Víctima** | `estudiantes`: `ethnic_group`, `indigenous_reserve`, `disability_type`, `exceptional_ability`, `conflict_victim`, `has_piar` |
| **Grados, Ciclos CLEI, Jornada, Media y Metodología** | `grados` (`simat_grade_code`, `education_mode`, `media_character`, `specialty_code`, `methodology_code`), `jornadas.simat_code` |
| **Estados Oficiales de Matrícula** | `matriculas.status`: `INSCRITO`, `MATRICULADO`, `RETIRADO`, `GRADUADO`, `PROMOVIDO` |
| **Variables Sociofamiliares y Causas de Retiro SIMPADE** | `acudientes` (`education_level`, `occupation`), `matriculas` (`is_repeating`, `is_over_age`, `receives_pae`, `uses_school_transport`), `perfiles_simpade`, `catalogo_causas_retiro_simpade` |
