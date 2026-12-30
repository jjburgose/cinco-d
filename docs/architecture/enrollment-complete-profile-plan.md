# Plan de Trabajo — Perfil de Matrícula Completa Interna (`COMPLETE`)

> **Estado actual:** Gobernanza SuperAdmin + esquema maestro `db_cincod.ten_colegios` **implementados (2026-12-30)**.  
> **Implementación operativa en `/admin`:** **Programada en Fase 7B** dentro del plan maestro unificado ([phase-action-plan.md](file:///c:/Users/jjbur/OneDrive/Documentos/PROYECTOS/CINCO%20D/docs/architecture/phase-action-plan.md)).  
> **Regla arquitectónica permanente:** El **portal público `/inscripciones` permanece siempre en modo Ágil / Básico** para no recargar al acudiente con formularios extensos; toda la captura avanzada de datos se realiza **únicamente de forma interna en `/admin` (Secretaría / Rectoría)** al momento de inscribir internamente o formalizar la matrícula del estudiante.

---

## 1. Contexto y Principios de Diseño

1. **Dos perfiles de matrícula gobernados desde SuperAdmin:**
   - **`BASIC` (Predeterminado para todos los colegios — Plan `STARTER`+):** flujo ágil actual de 3 pasos en `/admin` (Oferta Académica → Datos básicos del estudiante → Acudiente principal + Confirmación) y ficha resumida.
   - **`COMPLETE` (Planes superiores `PREMIUM` / `ENTERPRISE`, o habilitación puntual por SuperAdmin):** flujo interno extendido en `/admin` con ficha integral **SIMAT + Decreto 1421 (Inclusión / PIAR) + Núcleo Familiar completo + SIMPADE (Socioeconómico/Conectividad/PAE/Transporte) + Foto y Checklist de Requisitos**, dejando listo el terreno para exportación oficial SIMAT/SIMPADE (Fase 7) y generación de Carnet Estudiantil con foto (Fase 7B — Entrega 2 de Formatos PDF).
2. **Aislamiento total del portal público (`/inscripciones` y `/registro`):**
   - `tenantEnrollmentPolicySchema` fija `applyToPublicPortal: false` de forma inmutable.
   - Cuando una solicitud llega por `/inscripciones` web a un colegio con perfil `COMPLETE`, Secretaría la aprueba normalmente y, al formalizar la matrícula interna (`INSCRITO → MATRICULADO`), el formulario `COMPLETE` se precarga con los datos básicos recibidos y guía a Secretaría para completar únicamente lo pendiente.
3. **Configuración modular por colegio:**
   - Desde SuperAdmin (`/superadmin` → *Gestionar Colegio* → pestaña **`Perfil de Matrícula`**) se puede elegir qué bloques internos de la matrícula completa están activos para el colegio (`enabledSections`).
4. **Cero fricción para matrícula de estudiantes antiguos:**
   - Al buscar un documento ya existente en el colegio, todos los bloques se precargan desde la matrícula del año anterior y Secretaría solo actualiza lo que haya cambiado (dirección, EPS, grado, acudiente, PAE/transporte, foto).

---

## 2. Lo que YA quedó implementado (2026-12-30)

- **Contratos compartidos:**
  - `packages/shared-types/src/index.ts`: `ENROLLMENT_PROFILES` (`BASIC` | `COMPLETE`), `ENROLLMENT_COMPLETE_SECTIONS` (6 bloques configurables), `ENROLLMENT_PROFILE_CATALOG` (`BASIC` `minPlan: 'STARTER'`, `isDefault: true`; `COMPLETE` `minPlan: 'PREMIUM'`, `adminFormReady: false`), `ENROLLMENT_COMPLETE_SECTION_CATALOG` y `enrollmentProfile` en `ResolvedTenantContext`.
  - `packages/shared-validation/src/index.ts`: `tenantEnrollmentPolicySchema` (`applyToPublicPortal: z.literal(false)`), `DEFAULT_TENANT_ENROLLMENT_POLICY`, `resolveTenantEnrollmentPolicy` y `superAdminTenantEnrollmentConfigUpdateSchema`.
- **Base de datos maestra (`db_cincod.ten_colegios`):**
  - Enum `EnrollmentProfile` (`BASIC`, `COMPLETE`).
  - Columnas `enrollment_profile` (`DEFAULT 'BASIC'`) y `enrollment_policy_json` (`JSON NULL`) aplicadas en MariaDB 11.
- **API SuperAdmin (`apps/backend/src/modules/superadmin/`):**
  - `GET /api/superadmin/tenants/:id/enrollment-config`
  - `PATCH /api/superadmin/tenants/:id/enrollment-config` (auditoría `SUPERADMIN_UPDATE_ENROLLMENT_CONFIG` e invalidación de caché tenant).
- **UI SuperAdmin (`apps/frontend/src/components/superadmin/tenant-manage-panel.tsx`):**
  - Nueva pestaña **`Perfil de Matrícula`** junto a *Evaluación 5D*: tarjetas comparativas `BASIC` vs `COMPLETE`, aviso de elegibilidad por plan (`PREMIUM`/`ENTERPRISE` con override manual), casillas para los 6 bloques internos, aviso permanente de *Portal Público Siempre Ágil* y notas internas de gobierno.

---

## 3. Bloques de Datos del Perfil `COMPLETE` (6 Bloques Configurables)

| Código de Bloque | Título | Campos Principales | Tablas Tenant |
| :--- | :--- | :--- | :--- |
| `SIMAT_IDENTITY` | **Identificación, Nacimiento y Residencia SIMAT** | Lugar de expedición (Depto/Municipio DIVIPOLA), país y municipio de nacimiento, dirección detallada, barrio/vereda, zona (`URBANA`/`RURAL`), municipio de residencia DIVIPOLA, estrato (`0–6`), grupo/puntaje SISBÉN IV, teléfono celular/alterno. | `est_estudiantes` (columnas ya existentes) + `extended_profile_json` (barrio/vereda) |
| `HEALTH_EMERGENCY_INCLUSION` | **Salud, Emergencia e Inclusión (Decreto 1421)** | EPS / régimen (`CONTRIBUTIVO`/`SUBSIDIADO`/`ESPECIAL`), IPS asignada, grupo sanguíneo y RH, alergias, medicamentos/condiciones médicas, contacto de emergencia alterno (nombre, parentesco, teléfono), discapacidad SIMAT, capacidad excepcional, grupo étnico, resguardo indígena, víctima del conflicto, bandera `hasPiar`. | `est_estudiantes` (columnas ya existentes) + `extended_profile_json` (régimen, IPS, alergias, contacto emergencia) |
| `FAMILY_NUCLEUS` | **Núcleo Familiar (Madre, Padre y Acudiente)** | Captura diferenciada de **Madre**, **Padre** y **Acudiente Principal** (con botones 1-clic *"La madre es el acudiente principal"* / *"El padre es el acudiente principal"*), escolaridad, ocupación, empresa/teléfono laboral, rol financiero (`isFinancialPayer`), autorización de retiro (`canPickUp`) y convivencia con el estudiante. | `est_acudientes` + `est_estudiante_acudientes` (ya existentes) |
| `SOCIOECONOMIC_SIMPADE` | **Socioeconómico, SIMPADE, PAE y Transporte** | Beneficiario PAE (`receivesPae`), transporte escolar (`usesSchoolTransport`), tipo de vivienda, acceso a internet, computador/tablet, tiempo de desplazamiento (min), tamaño del hogar, inasistencias previas, observaciones preventivas (cifradas AES-256-GCM en `est_perfiles_simpade` cuando aplique). | `est_matriculas` + `est_perfiles_simpade` (ya existentes) |
| `ACADEMIC_ORIGIN` | **Procedencia Académica y Condición de Ingreso** | Institución educativa de procedencia, municipio/sector de procedencia, último grado cursado y año, repitente (`isRepeating`), extraedad (`isOverAge`), código externo SIMAT (`simatExternalId`), observaciones de matrícula (`observations`). | `est_matriculas` (ya existentes) + `extended_profile_json` (año/grado previo) |
| `REQUIREMENTS_PHOTO` | **Foto del Estudiante y Checklist de Requisitos** | Foto carnet del estudiante (`photo_file_id` en `doc_archivos`, reutilizable en Ficha de Matrícula y futuro Carnet Estudiantil) + checklist interactivo de requisitos exigidos por nivel (`est_requisitos_matricula` → `est_matricula_requisitos`: entregado, observado, fecha y folio). | `est_estudiantes.photo_file_id` (nuevo) + `est_matricula_requisitos` (ya existente) |

---

## 4. Arquitectura Técnica para la Implementación en `/admin` (Fase 7B)

### 4.1 Cambios Mínimos de Base de Datos Tenant (`apps/backend/prisma/tenant/schema.prisma`)
La mayoría de columnas SIMAT, Decreto 1421, Acudientes, Requisitos y SIMPADE **ya existen** en `db_cincod_{slug}`. Solo se requiere agregar en `est_estudiantes`:
1. `photoFileId String? @map("photo_file_id") @db.VarChar(36)` (relación opcional con `doc_archivos`, fuera del webroot con validación de magic bytes).
2. `extendedProfileJson Json? @map("extended_profile_json")` para campos complementarios sin sobre-normalizar (régimen EPS, IPS, alergias, medicamentos, contacto de emergencia alterno, barrio/vereda, año/grado de procedencia).
3. Propagar con `pnpm run tenant:migrate:all` a todos los colegios activos.

### 4.2 Endpoints y Reglas de Backend
1. **Exponer contexto efectivo al `/admin`:**
   - Incluir `enrollmentProfile` (`BASIC` | `COMPLETE`) y `enrollmentPolicy` (`enabledSections`, `applyToPublicPortal: false`) en `GET /api/admin/school-config` (o `GET /api/enrollments/workspace` + `GET /api/admissions/inscriptions/workspace`).
   - Cargar `enrollment_profile` en `TenantResolverService` / `ResolvedTenantContext`.
2. **Esquemas Zod ampliados (`packages/shared-validation`):**
   - `completeEnrollmentPayloadSchema`: valida los 6 bloques opcionales según `enabledSections` activos del colegio, permitiendo **guardado progresivo (borrador o matrícula completa)** y manteniendo validaciones duras solo en campos obligatorios de identidad y oferta académica.
3. **Endpoints nuevos/extendidos en `EnrollmentsController` y `StudentsController`:**
   - `POST /api/students/:id/photo` y `DELETE /api/students/:id/photo`: carga/eliminación de foto del estudiante (PNG/JPEG/WEBP, validación magic bytes, compresión/límite 2 MB, almacenamiento privado fuera de webroot).
   - `GET /api/enrollments/:id/complete-dossier` y `PUT /api/enrollments/:id/complete-dossier`: lectura y guardado transaccional unificado de estudiante + núcleo familiar + matrícula + perfil SIMPADE + checklist de requisitos.
   - Mantener compatibilidad 100% hacia atrás con los endpoints actuales usados por el perfil `BASIC`.

### 4.3 Frontend `/admin` (`ui-ux-standards.md` estricto)
1. **Dispatcher limpio por perfil:**
   - Si `enrollmentProfile === 'BASIC'`: renderizar sin cambios los asistentes ágiles actuales de 3 pasos en `inscriptions-manager.tsx` y `enrollments-manager.tsx`.
   - Si `enrollmentProfile === 'COMPLETE'`: mostrar el **Asistente Interno de Matrícula Completa (`CompleteEnrollmentWizard`)** con `FormTabs` a ancho completo (0 modales apilados, 0 `<select>` nativos — solo `SearchableSelect`, `FormField`, `ToastProvider` e íconos `lucide-react`):
     - **Paso 1:** Oferta Académica y Procedencia (`ACADEMIC_ORIGIN`).
     - **Paso 2:** Identificación, Nacimiento y Residencia SIMAT (`SIMAT_IDENTITY`) con catálogos buscables DIVIPOLA.
     - **Paso 3:** Salud, Emergencia e Inclusión Decreto 1421 (`HEALTH_EMERGENCY_INCLUSION`).
     - **Paso 4:** Núcleo Familiar — Madre, Padre y Acudiente Principal (`FAMILY_NUCLEUS`) con botones 1-clic de vinculación.
     - **Paso 5:** Socioeconómico SIMPADE, PAE y Transporte (`SOCIOECONOMIC_SIMPADE`).
     - **Paso 6:** Foto del Estudiante, Checklist de Requisitos y Confirmación (`REQUIREMENTS_PHOTO`).
   - Ocultar automáticamente las pestañas/secciones que SuperAdmin haya deshabilitado en `enabledSections`.
   - Mostrar indicador visual de **% de completitud SIMAT** (no bloqueante, salvo campos mínimos legales) en el encabezado del expediente y en el listado de matriculados (`DataTable` con filtro *Expediente incompleto*).
   - Actualizar `ENROLLMENT_PROFILE_CATALOG.COMPLETE.adminFormReady = true` al completar la entrega.

### 4.4 Integración Documental PDF (`FICHA_MATRICULA`)
- Cuando el colegio tiene `enrollmentProfile === 'COMPLETE'`, el generador de `FICHA_MATRICULA` (`apps/backend/src/modules/documents-pdf/document-composition.engine.ts`) incluirá automáticamente:
  - Foto del estudiante en la esquina superior derecha.
  - Bloques impresos de Salud/Emergencia/Inclusión, Madre/Padre/Acudiente Principal, Socioeconómico/PAE/Transporte y tabla compacta del Checklist de Requisitos entregados.
  - En colegios `BASIC`, la Ficha de Matrícula mantiene su diseño limpio y compacto actual.

---

## 5. Criterios de Aceptación y Pruebas (Fase 7B)

1. Un colegio en plan `STARTER` / `STANDARD` con perfil `BASIC` (predeterminado) conserva intacto el flujo actual de 3 pasos en `/admin` y la Ficha PDF resumida.
2. El portal público `/inscripciones` muestra exactamente el mismo formulario ágil/básico tanto para colegios `BASIC` como `COMPLETE`.
3. Al activar `COMPLETE` desde SuperAdmin con un subconjunto de bloques (ej. sin `SOCIOECONOMIC_SIMPADE`), `/admin` renderiza únicamente los bloques autorizados y precarga automáticamente los datos de estudiantes antiguos o preinscritos desde la web.
4. La foto del estudiante se almacena fuera del webroot con magic bytes, se muestra en el expediente y en la `FICHA_MATRICULA` PDF (y queda lista para `CARNET_ESTUDIANTE`).
5. Verificación obligatoria: `pnpm -r run typecheck` (0 errores), `0` `<select>` nativos, pruebas unitarias + E2E reales contra MariaDB 11 (`BASIC` vs `COMPLETE` + guardado transaccional + generación PDF).
