# Matriz RBAC y Políticas ABAC — CINCO D (5D)

La autorización en **CINCO D** combina dos capas complementarias:
1. **RBAC (Role-Based Access Control):** Control granular por permiso `modulo:accion` almacenado en BD (`seg_permisos`, `seg_rol_permisos`, `seg_usuario_roles`).
2. **ABAC (Attribute-Based Access Control):** Validación contextual en backend sobre atributos del recurso, relación con el usuario y estado temporal del periodo/colegio.

---

## 1. Separación Estricta de Jerarquía: Plataforma vs. Colegio

| Nivel | BD | Roles | Alcance y Límites |
| --- | --- | --- | --- |
| **Plataforma SaaS (SuperAdmin)** | `db_cincod` | `ROOT_SUPER_ADMIN`, `PLATFORM_OPERATOR`, `SUPPORT_AUDITOR` | Aprovisionamiento de colegios, subdominios, suscripciones, presets normativos, catálogo global de módulos/plantillas y migraciones en bucle. **Nunca accede a notas, PIAR ni datos académicos de colegios.** |
| **Institución (Colegio)** | `db_cincod_{slug}` | `SCHOOL_ADMIN`, `RECTOR`, `ACADEMIC_COORDINATOR`, `DISCIPLINE_COORDINATOR`, `TEACHER`, `SECRETARY`, `COUNSELOR`, `FINANCE_MANAGER`, `STUDENT`, `GUARDIAN`, `ASPIRANT` | Operación integral dentro de su única BD aislada (soporte multi-rol por usuario y regla de único `RECTOR` activo). |

---

## 2. Catálogo de Permisos Granulares (`modulo:accion`)

| Módulo | Permisos |
| --- | --- |
| **school_config** | `school_config:read`, `school_config:update`, `modules:toggle`, `access_policy:update`, `templates:select`, `signatures:manage` |
| **landing** | `landing:manage`, `landing:publish`, `pqrs:read`, `pqrs:respond` |
| **users_rbac** | `users:read`, `users:create`, `users:update`, `users:approve_registration`, `roles:manage` |
| **academic** | `academic:read`, `academic:manage`, `teacher_load:manage` |
| **enrollments** | `students:read`, `students:write`, `enrollments:read`, `enrollments:manage`, `enrollments:withdraw` |
| **grades_5d** | `grading_config:manage`, `periods:manage`, `grades:read`, `grades:write`, `grades:modify_closed`, `grades:publish`, `lesson_plans:read`, `lesson_plans:write`, `lesson_plans:review`, `lesson_plans:publish`, `assessments:read`, `assessments:manage`, `assessments:take`, `question_bank:manage` |
| **attendance** | `attendance:read`, `attendance:write` |
| **observer** | `observer:read`, `observer:write`, `observer:read_confidential` |
| **piar_counseling** | `piar:read`, `piar:write`, `counseling:read`, `counseling:write` |
| **simat_simpade** | `simat:import`, `simat:export`, `simpade:read`, `simpade:export` |
| **documents_pdf** | `documents:generate`, `documents:read_own` |
| **finance** | `finance:read`, `finance:manage`, `finance:record_payment` |
| **audit** | `audit:read`, `sensitive_audit:read` |

---

## 3. Matriz RBAC por Rol Escolar (`db_cincod_{slug}`)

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
| **ABAC-01** | **Carga Académica Docente** | Un `TEACHER` solo lee/escribe notas, actividades, logros y asistencia de `(academic_group_id, subject_id)` presentes y activas en `aca_carga_docente` para su `teacher_id` (o en `aca_grupos.homeroom_teacher_id` para asistencia diaria/dirección de grupo). | `403 FORBIDDEN_TEACHER_LOAD` |
| **ABAC-02** | **Ventana Temporal de Periodo** | Un `TEACHER` solo crea o modifica `eva_notas_actividades` y `eva_calificaciones_periodo` cuando `eva_periodos.status == OPEN` **y** `NOW() BETWEEN grade_entry_opens_at AND grade_entry_closes_at`. | `423 PERIOD_ENTRY_WINDOW_CLOSED` |
| **ABAC-03** | **Inmutabilidad de Periodos Cerrados** | Si `eva_periodos.status == CLOSED` o `eva_calificaciones_periodo.is_locked == true`, ninguna mutación es válida salvo que el usuario posea `grades:modify_closed`, envíe `closed_modify_reason` (mín. 15 caracteres) y se registre en `aud_eventos`. | `423 GRADE_PERIOD_CLOSED` |
| **ABAC-04** | **Alcance por Sede (`campus_id`)** | Si `seg_usuario_roles.campus_id` no es `NULL`, todas las consultas y mutaciones del usuario sobre grupos, matrículas o estudiantes se filtran estrictamente por esa sede. | `403 FORBIDDEN_CAMPUS_SCOPE` |
| **ABAC-05** | **Vínculo Familia-Estudiante** | Un `STUDENT` solo accede a su propio `student_id`. Un `GUARDIAN` solo accede a los `student_id` vinculados en `est_estudiante_acudientes` (y finanzas solo si `is_financial_payer = true` o acudiente principal). | `403 FORBIDDEN_FAMILY_SCOPE` |
| **ABAC-06** | **Confidencialidad Clínica y PIAR** | El descifrado AES-256-GCM de `cnv_fichas_orientacion_piar` y `est_perfiles_simpade` (factores sensibles) solo se permite a `COUNSELOR` (o `TEACHER` en lectura exclusivamente sobre apoyos pedagógicos PIAR de alumnos de su carga). Ni `SCHOOL_ADMIN` lee el detalle clínico sin justificación auditada; todo descifrado inserta en `aud_datos_sensibles`. | `403 FORBIDDEN_SENSITIVE_RECORD` |
| **ABAC-07** | **Observador Confidencial (Ley 1620)** | Las anotaciones con `is_confidential = true` (Tipo II / Tipo III graves) se ocultan en el portal `STUDENT`/`GUARDIAN` (si aplica reserva) y requieren `observer:read_confidential` + registro obligatorio en `aud_datos_sensibles`. | `403 FORBIDDEN_CONFIDENTIAL_OBSERVER` |
| **ABAC-08** | **Gobernanza de Feature Flags** | Ningún endpoint de módulo deshabilitado (`cfg_modulos.is_enabled = false` o denegado en `ten_modulos_habilitados`) puede ejecutarse aunque el usuario tenga el permiso RBAC. | `403 MODULE_DISABLED` |
| **ABAC-09** | **Alcance Anual de Coordinadores por Grupo y Política de Registro Público** | 1) Cuando un `ACADEMIC_COORDINATOR` o `DISCIPLINE_COORDINATOR` posee asignaciones activas en `aca_asignacion_coordinadores` para el año consultado, su acceso en vistas académicas, notas, asistencia, matrículas y documentos se filtra estrictamente a esos grupos (`403 FORBIDDEN_COORDINATOR_SCOPE`; sin asignaciones hereda `ABAC-04`). En **Planeaciones Docentes**, el alcance del coordinador es **estricto siempre** (`0` grupos asignados → lista vacía y `403 FORBIDDEN_COORDINATOR_SCOPE`), mientras que `SCHOOL_ADMIN` y `RECTOR` consultan todas las planeaciones del colegio. 2) `POST /api/public/register*` exige `cfg_acceso.allow_public_registration == true`, rol dentro de `allowed_self_register_roles_json`, ventana de calendario abierta y propiedad estricta `created_user_id === actor.sub` en consultas/PDF/retiros (`403 PUBLIC_REGISTRATION_DISABLED`). | `403 FORBIDDEN_COORDINATOR_SCOPE` / `403 PUBLIC_REGISTRATION_DISABLED` |
| **ABAC-10** | **Alcance Estudiante / Familia en Actividades y Evaluaciones en Línea** | Un `STUDENT` solo consulta actividades, entregas y presenta/envía evaluaciones de su propia matrícula activa (`est_estudiantes.user_id = actor.sub`). Un `GUARDIAN` solo consulta actividades y resultados de los `student_id` vinculados en `est_estudiante_acudientes` (con control estricto de intentos, tiempo límite + tiempo extra PIAR automático y sanitización de claves de respuesta en servidor). | `403 FORBIDDEN_STUDENT_SCOPE` |
