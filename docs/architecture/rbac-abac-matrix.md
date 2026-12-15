# Matriz RBAC y Políticas ABAC — CINCO D (5D)

La autorización en **CINCO D** combina dos capas complementarias:
1. **RBAC (Role-Based Access Control):** Control granular por permiso `modulo:accion` almacenado en BD (`permisos`, `rol_permisos`, `usuario_roles`).
2. **ABAC (Attribute-Based Access Control):** Validación contextual en backend sobre atributos del recurso, relación con el usuario y estado temporal del periodo/colegio.

---

## 1. Separación Estricta de Jerarquía: Plataforma vs. Colegio

| Nivel | BD | Roles | Alcance y Límites |
| --- | --- | --- | --- |
| **Plataforma SaaS (SuperAdmin)** | `cincod_master` | `ROOT_SUPER_ADMIN`, `PLATFORM_OPERATOR`, `SUPPORT_AUDITOR` | Aprovisionamiento de colegios, subdominios, suscripciones, presets normativos, catálogo global de módulos/plantillas y migraciones en bucle. **Nunca accede a notas, PIAR ni datos académicos de colegios.** |
| **Institución (Colegio)** | `cincod_colegio_{slug}` | `SCHOOL_ADMIN`, `ACADEMIC_COORDINATOR`, `DISCIPLINE_COORDINATOR`, `TEACHER`, `SECRETARY`, `COUNSELOR`, `FINANCE_MANAGER`, `STUDENT`, `GUARDIAN`, `ASPIRANT` | Operación integral dentro de su única BD aislada. |

---

## 2. Catálogo de Permisos Granulares (`modulo:accion`)

| Módulo | Permisos |
| --- | --- |
| **school_config** | `school_config:read`, `school_config:update`, `modules:toggle`, `access_policy:update`, `templates:select` |
| **landing** | `landing:manage`, `landing:publish`, `pqrs:read`, `pqrs:respond` |
| **users_rbac** | `users:read`, `users:create`, `users:update`, `users:approve_registration`, `roles:manage` |
| **academic** | `academic:read`, `academic:manage`, `teacher_load:manage` |
| **enrollments** | `students:read`, `students:write`, `enrollments:read`, `enrollments:manage`, `enrollments:withdraw` |
| **grades_5d** | `grading_config:manage`, `periods:manage`, `grades:read`, `grades:write`, `grades:modify_closed`, `grades:publish` |
| **attendance** | `attendance:read`, `attendance:write` |
| **observer** | `observer:read`, `observer:write`, `observer:read_confidential` |
| **piar_counseling** | `piar:read`, `piar:write`, `counseling:read`, `counseling:write` |
| **simat_simpade** | `simat:import`, `simat:export`, `simpade:read`, `simpade:export` |
| **documents_pdf** | `documents:generate`, `documents:read_own` |
| **finance** | `finance:read`, `finance:manage`, `finance:record_payment` |
| **audit** | `audit:read`, `sensitive_audit:read` |

---

## 3. Matriz RBAC por Rol Escolar (`cincod_colegio_{slug}`)

> **Leyenda:** `✓` Permitido globalmente en el colegio | `ABAC` Permitido sujeto a políticas contextuales | `—` Denegado.

| Permiso (`modulo:accion`) | `SCHOOL_ADMIN` | `ACADEMIC_COORD` | `DISCIPLINE_COORD` | `TEACHER` | `SECRETARY` | `COUNSELOR` | `FINANCE_MGR` | `STUDENT` | `GUARDIAN` | `ASPIRANT` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `school_config:*` / `modules:toggle` / `access_policy:update` | ✓ | — | — | — | — | — | — | — | — | — |
| `templates:select` | ✓ | — | — | — | — | — | — | — | — | — |
| `landing:manage` / `landing:publish` | ✓ | ✓ | — | — | ✓ | — | — | — | — | — |
| `pqrs:read` / `pqrs:respond` | ✓ | ✓ | ✓ | — | ✓ | — | — | — | — | — |
| `users:*` / `roles:manage` | ✓ | — | — | — | — | — | — | — | — | — |
| `users:approve_registration` | ✓ | — | — | — | ✓ | — | — | — | — | — |
| `academic:read` | ✓ | ✓ | ✓ | ABAC | ✓ | ✓ | — | ABAC | ABAC | — |
| `academic:manage` / `teacher_load:manage` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `students:read` / `enrollments:read` | ✓ | ✓ | ✓ | ABAC | ✓ | ✓ | ✓ | ABAC | ABAC | — |
| `students:write` / `enrollments:manage` / `enrollments:withdraw` | ✓ | ✓ | — | — | ✓ | — | — | — | — | — |
| `grading_config:manage` / `periods:manage` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `grades:read` | ✓ | ✓ | — | ABAC | ✓ | — | — | ABAC | ABAC | — |
| `grades:write` | ✓ | ✓ | — | ABAC | — | — | — | — | — | — |
| `grades:modify_closed` | ✓ | ABAC | — | — | — | — | — | — | — | — |
| `grades:publish` | ✓ | ✓ | — | — | — | — | — | — | — | — |
| `attendance:read` | ✓ | ✓ | ✓ | ABAC | ✓ | ✓ | — | ABAC | ABAC | — |
| `attendance:write` | ✓ | ✓ | ✓ | ABAC | — | — | — | — | — | — |
| `observer:read` / `observer:write` | ✓ | ✓ | ✓ | ABAC | — | ✓ | — | ABAC (solo lectura) | ABAC (solo lectura) | — |
| `observer:read_confidential` | ✓ (auditado) | — | ABAC | — | — | ABAC | — | — | — | — |
| `piar:read` / `piar:write` / `counseling:*` | — (solo metadatos) | ABAC (solo PIAR lectura) | — | ABAC (solo PIAR asignado) | — | ✓ | — | — | — | — |
| `simat:import` / `simat:export` | ✓ | ✓ | — | — | ✓ | — | — | — | — | — |
| `simpade:read` / `simpade:export` | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | — | — | — |
| `documents:generate` | ✓ | ✓ | — | ABAC (planillas) | ✓ | — | — | — | — | — |
| `documents:read_own` | — | — | — | — | — | — | — | ABAC | ABAC | — |
| `finance:*` | ✓ | — | — | — | — | — | ✓ | ABAC (lectura propia) | ABAC (lectura/pago) | — |
| `audit:read` / `sensitive_audit:read` | ✓ | — | — | — | — | — | — | — | — | — |
| `admissions:apply_own` | — | — | — | — | — | — | — | — | — | ABAC |

---

## 4. Políticas ABAC Escolares (Obligatorias en Backend)

| ID | Política | Regla Exacta de Evaluación | HTTP en Fallo |
| --- | --- | --- | --- |
| **ABAC-01** | **Carga Académica Docente** | Un `TEACHER` solo lee/escribe notas, actividades, logros y asistencia de `(academic_group_id, subject_id)` presentes y activas en `carga_academica_docente` para su `teacher_id` (o en `grupos.homeroom_teacher_id` para asistencia diaria/dirección de grupo). | `403 FORBIDDEN_TEACHER_LOAD` |
| **ABAC-02** | **Ventana Temporal de Periodo** | Un `TEACHER` solo crea o modifica `notas_actividades` y `calificaciones_periodo` cuando `periodos_academicos.status == OPEN` **y** `NOW() BETWEEN grade_entry_opens_at AND grade_entry_closes_at`. | `423 PERIOD_ENTRY_WINDOW_CLOSED` |
| **ABAC-03** | **Inmutabilidad de Periodos Cerrados** | Si `periodos_academicos.status == CLOSED` o `calificaciones_periodo.is_locked == true`, ninguna mutación es válida salvo que el usuario posea `grades:modify_closed`, envíe `closed_modify_reason` (mín. 15 caracteres) y se registre en `auditoria`. | `423 GRADE_PERIOD_CLOSED` |
| **ABAC-04** | **Alcance por Sede (`campus_id`)** | Si `usuario_roles.campus_id` no es `NULL`, todas las consultas y mutaciones del usuario sobre grupos, matrículas o estudiantes se filtran estrictamente por esa sede. | `403 FORBIDDEN_CAMPUS_SCOPE` |
| **ABAC-05** | **Vínculo Familia-Estudiante** | Un `STUDENT` solo accede a su propio `student_id`. Un `GUARDIAN` solo accede a los `student_id` vinculados en `estudiante_acudientes` (y finanzas solo si `is_financial_payer = true` o acudiente principal). | `403 FORBIDDEN_FAMILY_SCOPE` |
| **ABAC-06** | **Confidencialidad Clínica y PIAR** | El descifrado AES-256-GCM de `fichas_orientacion_piar` y `perfiles_simpade` (factores sensibles) solo se permite a `COUNSELOR` (o `TEACHER` en lectura exclusivamente sobre apoyos pedagógicos PIAR de alumnos de su carga). Ni `SCHOOL_ADMIN` lee el detalle clínico sin justificación auditada; todo descifrado inserta en `accesos_datos_sensibles`. | `403 FORBIDDEN_SENSITIVE_RECORD` |
| **ABAC-07** | **Observador Confidencial (Ley 1620)** | Las anotaciones con `is_confidential = true` (Tipo II / Tipo III graves) se ocultan en el portal `STUDENT`/`GUARDIAN` (si aplica reserva) y requieren `observer:read_confidential` + registro obligatorio en `accesos_datos_sensibles`. | `403 FORBIDDEN_CONFIDENTIAL_OBSERVER` |
| **ABAC-08** | **Gobernanza de Feature Flags** | Ningún endpoint de módulo deshabilitado (`tenant_modules.is_enabled = false` o denegado en `tenant_module_entitlements`) puede ejecutarse aunque el usuario tenga el permiso RBAC. | `403 MODULE_DISABLED` |
| **ABAC-09** | **Política de Registro Público** | `POST /api/public/register` solo acepta solicitudes si `configuracion_acceso.allow_public_registration == true` **y** `requested_role_code` está incluido en `allowed_self_register_roles_json` (nunca `SCHOOL_ADMIN`, `TEACHER` ni coordinadores). | `403 PUBLIC_REGISTRATION_DISABLED` |
