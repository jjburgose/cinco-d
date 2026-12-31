# Diseño Entidad-Relación (ER), Convención de Nombres, Cifrado y SIMAT/SIMPADE — CINCO D

Este documento describe la arquitectura de persistencia multi-tenant sobre **MariaDB 11 (InnoDB) + Prisma ORM** con **aislamiento físico de bases de datos por colegio** y nomenclatura estandarizada.

---

## 1. Convenciones SQL y Nomenclatura de Bases de Datos y Tablas

| Convención | Regla Obligatoria |
| --- | --- |
| **Base de Datos Maestra** | `db_cincod` |
| **Base de Datos Plantilla / por Colegio** | `db_cincod_template` (plantilla) y `db_cincod_{slug}` (instancia independiente por colegio, p. ej. `db_cincod_sanmartin`) |
| **Prefijo de Tablas (Obligatorio)** | Toda tabla lleva un **prefijo funcional de 3 letras en minúscula + guion bajo (`xxx_`)**, p. ej. `adm_super_admins`, `cfg_colegio`, `seg_usuarios`, `eva_calificaciones_periodo` |
| **Identificadores** | `CHAR(36)` (UUID v4 / CUID2) en todas las tablas maestras y de colegio |
| **Valores monetarios** | `DECIMAL(14,2)` (`fin_conceptos_cobro`, `fin_facturas`, `fin_pagos`) |
| **Notas y pesos porcentuales** | `DECIMAL(5,2)` (`1.00–5.00`, `0.00–100.00`, ponderaciones de áreas/periodos) |
| **Timestamps** | `DATETIME(3)` con `created_at`, `updated_at` y `deleted_at` (borrado lógico) |
| **Acceso de usuarios** | Único identificador `email VARCHAR(255) UNIQUE NOT NULL` normalizado en minúsculas (sin columna `username`) |
| **Resolución de BD** | `TenantResolutionMiddleware` extrae subdominio de `Host` (`ProxyPreserveHost On`) y obtiene `PrismaClient` del `TenantPrismaManager` (pool con caché LRU) |

### Catálogo Oficial de Prefijos Funcionales de 3 Letras (`xxx_`)

#### Base Maestra (`db_cincod`)
| Prefijo | Función / Dominio | Tablas |
| :---: | --- | --- |
| `adm_` | Administración de Plataforma (SuperAdmins, Auth y SMTP Global) | `adm_super_admins`, `adm_refresh_tokens`, `adm_codigos_otp`, `adm_smtp_config` |
| `ten_` | Tenants / Colegios y Entitlements | `ten_colegios`, `ten_modulos_habilitados`, `ten_plantillas_habilitadas` |
| `mod_` | Catálogo Global de Módulos e Informes | `mod_catalogo_global`, `mod_catalogo_informes` |
| `tpl_` | Catálogo Global de Paquetes de Plantillas PDF | `tpl_paquetes`, `tpl_plantillas` |
| `mig_` | Migraciones en Bucle Multi-Tenant | `mig_ejecuciones`, `mig_resultados_colegio` |
| `aud_` | Auditoría Maestra Inmutable | `aud_plataforma` |

#### Base por Colegio (`db_cincod_template` / `db_cincod_{slug}`)
| Prefijo | Función / Dominio | Tablas |
| :---: | --- | --- |
| `cfg_` | Configuración White-Label, Acceso, SMTP Propio, Feature Flags, Plantillas, Certificados Editables, Firmantes e Informes | `cfg_colegio`, `cfg_acceso`, `cfg_smtp`, `cfg_modulos`, `cfg_informes`, `cfg_plantillas`, `cfg_plantillas_documento`, `cfg_certificados_plantillas`, `cfg_firmantes_documentos` |
| `web_` | Portal Público Modular y PQRS | `web_landing_modulos`, `web_publicaciones`, `web_memorias`, `web_documentos_publicos`, `web_pqrs` |
| `seg_` | Seguridad, Usuarios, Auth Dual, Registro Público y RBAC | `seg_usuarios`, `seg_roles`, `seg_permisos`, `seg_rol_permisos`, `seg_usuario_roles`, `seg_refresh_tokens`, `seg_codigos_otp`, `seg_solicitudes_registro` |
| `aca_` | Estructura Académica, Carga Docente y Coordinadores Anuales | `aca_anios_lectivos`, `aca_sedes`, `aca_jornadas`, `aca_grados`, `aca_catalogo_grupos`, `aca_grupos`, `aca_asignacion_coordinadores`, `aca_areas`, `aca_asignaturas`, `aca_mallas_curriculares`, `aca_docentes`, `aca_carga_docente` |
| `est_` | Estudiantes, Acudientes, Matrículas (SIMAT), Requisitos y SIMPADE | `est_estudiantes`, `est_acudientes`, `est_estudiante_acudientes`, `est_estados_matricula`, `est_requisitos_matricula`, `est_matricula_requisitos`, `est_causas_retiro_simpade`, `est_matriculas`, `est_perfiles_simpade` |
| `eva_` | Motor Evaluativo 5D Multi-Modelo (Parciales, Desempeños, Niveles Cualitativos, PIAR y Convivencia) | `eva_escalas_5d`, `eva_siee_niveles`, `eva_desempenos_5d`, `eva_componentes_5d`, `eva_periodos`, `eva_logros`, `eva_desempenos_aprendizaje`, `eva_notas_desempenos`, `eva_ajustes_piar_periodo`, `eva_actividades`, `eva_notas_actividades`, `eva_calificaciones_periodo`, `eva_calificaciones_finales`, `eva_convivencia_periodo` |
| `asi_` | Asistencia Escolar | `asi_asistencias` |
| `cnv_` | Convivencia (Ley 1620) y Orientación / PIAR (Decreto 1421) | `cnv_observador`, `cnv_fichas_orientacion_piar` |
| `doc_` | Documentos Emitidos (QR) y Almacenamiento Aislado | `doc_emitidos`, `doc_archivos` |
| `syn_` | Sincronización SIMAT / SIMPADE | `syn_simat_simpade_trabajos` |
| `fin_` | Finanzas y Cobros (`DECIMAL(14,2)`) | `fin_conceptos_cobro`, `fin_facturas`, `fin_pagos` |
| `not_` | Alertas y Notificaciones en Vivo por Usuario (SSE) | `not_notificaciones` |
| `aud_` | Auditoría Inmutable y Accesos a Datos Sensibles | `aud_eventos`, `aud_datos_sensibles` |

### Consideraciones de Unicidad con Claves Anulables en MariaDB 11
- En MariaDB/MySQL, múltiples filas con `NULL` no colisionan en índices `UNIQUE` compuestos:
  - `seg_usuario_roles (user_id, role_id, campus_id)`: Se usa índice compuesto no único para consulta y la lógica de servicio garantiza que no exista más de un registro activo `(user_id, role_id, campus_id IS NULL)`.
  - `asi_asistencias (enrollment_id, academic_group_id, subject_id, attendance_date)`: Cuando `subject_id` es `NULL` (asistencia diaria general), la unicidad por día se valida transaccionalmente en el servicio antes de insertar/actualizar.

---

## 2. Diagrama ER — Base Maestra (`db_cincod`)

```mermaid
erDiagram
    ADM_SUPER_ADMINS ||--o{ ADM_REFRESH_TOKENS : "emite"
    ADM_SUPER_ADMINS ||--o{ ADM_CODIGOS_OTP : "solicita OTP"
    ADM_SUPER_ADMINS ||--o{ MIG_EJECUCIONES : "ejecuta"
    ADM_SUPER_ADMINS ||--o{ AUD_PLATAFORMA : "registra"

    TEN_COLEGIOS ||--o{ TEN_MODULOS_HABILITADOS : "habilita plan"
    MOD_CATALOGO_GLOBAL ||--o{ TEN_MODULOS_HABILITADOS : "asigna"
    MOD_CATALOGO_GLOBAL ||--o{ MOD_CATALOGO_INFORMES : "condiciona"

    TEN_COLEGIOS ||--o{ TEN_PLANTILLAS_HABILITADAS : "autoriza"
    TPL_PAQUETES ||--o{ TEN_PLANTILLAS_HABILITADAS : "pertenece"
    TPL_PAQUETES ||--o{ TPL_PLANTILLAS : "contiene"

    MIG_EJECUCIONES ||--o{ MIG_RESULTADOS_COLEGIO : "reporta"
    TEN_COLEGIOS ||--o{ MIG_RESULTADOS_COLEGIO : "recibe"
```

---

## 3. Diagrama ER — Base Plantilla por Colegio (`db_cincod_template`)

### 3.1 Configuración, Portal Público, Seguridad y RBAC

```mermaid
erDiagram
    DOC_ARCHIVOS ||--o{ CFG_COLEGIO : "logo/banner/firmas"
    DOC_ARCHIVOS ||--o{ WEB_PUBLICACIONES : "portada"
    DOC_ARCHIVOS ||--o{ WEB_DOCUMENTOS_PUBLICOS : "adjunto"

    SEG_USUARIOS ||--o{ SEG_USUARIO_ROLES : "posee"
    SEG_ROLES ||--o{ SEG_USUARIO_ROLES : "asigna"
    ACA_SEDES ||--o{ SEG_USUARIO_ROLES : "alcance opcional"
    SEG_ROLES ||--o{ SEG_ROL_PERMISOS : "agrupa"
    SEG_PERMISOS ||--o{ SEG_ROL_PERMISOS : "concede"

    SEG_USUARIOS ||--o{ SEG_REFRESH_TOKENS : "rotacion family_id"
    SEG_USUARIOS ||--o{ SEG_CODIGOS_OTP : "OTP 10 min"
    SEG_USUARIOS ||--o| SEG_SOLICITUDES_REGISTRO : "crea usuario"
    SEG_USUARIOS ||--o{ AUD_EVENTOS : "traza"
```

### 3.2 Estructura Académica, Matrícula SIMAT/SIMPADE, Motor 5D y Convivencia

```mermaid
erDiagram
    ACA_ANIOS_LECTIVOS ||--o{ ACA_GRUPOS : "organiza"
    ACA_SEDES ||--o{ ACA_GRUPOS : "ubica"
    ACA_JORNADAS ||--o{ ACA_GRUPOS : "horario"
    ACA_GRADOS ||--o{ ACA_GRUPOS : "nivel/CLEI"
    ACA_DOCENTES ||--o{ ACA_CARGA_DOCENTE : "imparte"
    ACA_GRUPOS ||--o{ ACA_CARGA_DOCENTE : "recibe"
    ACA_ASIGNATURAS ||--o{ ACA_CARGA_DOCENTE : "materia"

    EST_ESTUDIANTES ||--o{ EST_ESTUDIANTE_ACUDIENTES : "vincula"
    EST_ACUDIENTES ||--o{ EST_ESTUDIANTE_ACUDIENTES : "representa"
    EST_ESTUDIANTES ||--o{ EST_MATRICULAS : "anual"
    ACA_GRUPOS ||--o{ EST_MATRICULAS : "cupo FOR UPDATE"
    EST_MATRICULAS ||--o| EST_PERFILES_SIMPADE : "riesgo desercion"
    EST_CAUSAS_RETIRO_SIMPADE ||--o{ EST_MATRICULAS : "tipifica retiro"

    EVA_ESCALAS_5D ||--o{ EVA_DESEMPENOS_5D : "Superior/Alto/Basico/Bajo"
    EVA_ESCALAS_5D ||--o{ EVA_COMPONENTES_5D : "pondera"
    ACA_ANIOS_LECTIVOS ||--o{ EVA_PERIODOS : "ventana ABAC"

    EST_MATRICULAS ||--o{ EVA_CALIFICACIONES_PERIODO : "nota 5D"
    EVA_PERIODOS ||--o{ EVA_CALIFICACIONES_PERIODO : "periodo"
    EVA_DESEMPENOS_5D ||--o{ EVA_CALIFICACIONES_PERIODO : "desempeno"
    EST_MATRICULAS ||--o{ ASI_ASISTENCIAS : "control"

    EST_ESTUDIANTES ||--o{ CNV_OBSERVADOR : "Ley 1620"
    EST_ESTUDIANTES ||--o{ CNV_FICHAS_ORIENTACION_PIAR : "Decreto 1421 cifrado"
    SEG_USUARIOS ||--o{ AUD_DATOS_SENSIBLES : "audita lectura"
```

---

## 4. Cifrado de Datos Sensibles (AES-256-GCM Envelope Encryption)

Para cumplir con la **Ley 1581 de 2012 (Habeas Data)**, el **Decreto 1421 de 2017 (PIAR)** y la confidencialidad en convivencia escolar:

1. **Tablas protegidas:**
   - `cnv_fichas_orientacion_piar`: 100% del contenido clínico/pedagógico cifrado (`encrypted_ciphertext`, `encrypted_iv`, `encrypted_auth_tag`, `encrypted_dek`, `key_version`).
   - `cnv_observador`: Obligatorio cuando `is_confidential = true` (situaciones Tipo II / Tipo III graves según Ley 1620).
   - `est_perfiles_simpade`: Factores sociofamiliares sensibles cifrados en `sensitive_ciphertext` + `sensitive_encrypted_dek`.
   - `ten_colegios` (en `db_cincod`): Contraseña de conexión de la BD del colegio cifrada en `db_password_encrypted`.
   - `adm_smtp_config` (en `db_cincod`) y `cfg_smtp` (en `db_cincod_{slug}`): Contraseña/API Key SMTP (`password_encrypted`), Google OAuth Client Secret (`oauth_client_secret_encrypted`) y Refresh Token (`oauth_refresh_token_encrypted`) cifrados con AES-256-GCM usando la clave dedicada `SMTP_ENCRYPTION_KEY` de `.env` (con respaldo transparente a `APP_KEK_V1`).
2. **Flujo Envelope Encryption:**
   - Se genera una **DEK** aleatoria de 256 bits por registro.
   - El payload JSON se cifra con `AES-256-GCM` usando la **DEK** y un `IV` único de 96 bits, obteniendo `ciphertext` + `auth_tag`.
   - La **DEK** se cifra con la **KEK** externa (`APP_KEK_V{key_version}` inyectada vía entorno/secret manager, nunca almacenada en BD).
   - Toda lectura que descifre un registro inserta obligatoriamente un evento en `aud_datos_sensibles`.

---

## 5. Mapeo de Interoperabilidad SIMAT y SIMPADE (Preset Colombia MEN)

> Todos los campos normativos colombianos son **opcionales y parametrizables** desde `cfg_colegio`, permitiendo operar en otros países o instituciones privadas con reglas propias.

| Concepto Normativo | Tabla / Campos en `db_cincod_template` |
| --- | --- |
| **Código DANE Institución y Sede / Consecutivo** | `cfg_colegio.dane_code`, `aca_sedes.dane_campus_code`, `aca_sedes.simat_consecutive` |
| **Documentos de Identidad** | Enum `DocumentType`: `RC`, `TI`, `CC`, `CE`, `PPT`, `NES`, `PASAPORTE`, `OTHER` |
| **Ubicación DIVIPOLA, Estrato, SISBÉN, EPS** | `est_estudiantes`: `birth_divipola_code`, `residence_divipola`, `residence_zone`, `stratum`, `sisben_group`, `eps_name` |
| **Etnia, Resguardo, Discapacidad / PIAR, Víctima** | `est_estudiantes`: `ethnic_group`, `indigenous_reserve`, `disability_type`, `exceptional_ability`, `conflict_victim`, `has_piar` |
| **Grados, Ciclos CLEI, Jornada, Media y Metodología** | `aca_grados` (`simat_grade_code`, `education_mode`, `media_character`, `specialty_code`, `methodology_code`), `aca_jornadas.simat_code` |
| **Estados Oficiales de Matrícula** | `est_matriculas.status`: `INSCRITO`, `MATRICULADO`, `RETIRADO`, `GRADUADO`, `PROMOVIDO` |
| **Variables Sociofamiliares y Causas de Retiro SIMPADE** | `est_acudientes` (`education_level`, `occupation`), `est_matriculas` (`is_repeating`, `is_over_age`, `receives_pae`, `uses_school_transport`), `est_perfiles_simpade`, `est_causas_retiro_simpade` |
