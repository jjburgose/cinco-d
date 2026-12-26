# Plan de Implementación — Coordinadores Anuales, Panel de Firmas y Sistema Modular de Plantillas Documentales

> **Estado:** Aprobado en planeación (2026-12-23) — Pendiente de ejecución en la siguiente sesión.  
> **Orden de ejecución acordado:** **Bloque 1** (Coordinadores por Grupo + Panel de Firmas) → **Bloque 2** (Sistema Modular de Plantillas Documentales, Entregas 1 y 2).

---

## Decisiones Confirmadas por el Usuario

1. **Autogestión de firmas:** **Sí** — además del panel centralizado en `/admin`, cada docente y coordinador puede gestionar (cargar/firmar/reemplazar) su propia firma digital desde su perfil/portal (con auditoría obligatoria en `aud_eventos` y opción de control administrativo).
2. **Alcance ABAC de coordinadores:** **Filtrado estricto cuando tengan asignación activa** — cuando un usuario con rol `ACADEMIC_COORDINATOR` o `DISCIPLINE_COORDINATOR` tenga asignaciones activas en `aca_asignacion_coordinadores` para el año lectivo consultado, sus vistas y operaciones quedan acotadas estrictamente a esos grupos asignados (manteniendo `ABAC-04` por sede y fallback de sede cuando aún no tenga asignación anual explícita).
3. **Ubicación en menú `/admin`:**
   - **Año Lectivo → Coordinadores por Grupo** (después de *Carga Académica*).
   - **Configuración → Firmas y Autoridades** (con acceso rápido desde *Datos de la Institución* y desde *Coordinadores por Grupo*).
4. **Plantillas documentales (Bloque 2):**
   - Incluir **Entrega 1 y Entrega 2** (motor modular + variantes nativas + gestión y plantillas HTML/Mustache exclusivas por colegio en `/superadmin`).
   - Incluir **variantes opcionales por nivel educativo** (Preescolar, Básica Primaria, Básica Secundaria, Media, CLEI), permitiendo usar diseños distintos por nivel o el mismo diseño general para todo el colegio (`educationLevel = 'ALL'`).
   - No hay un formato propietario específico de un colegio particular; implementar diseños profesionales y versátiles por cada tipo de documento.

---

## BLOQUE 1 — Asignación Anual de Coordinadores por Grupo y Panel Centralizado de Firmas

### 1A. Asignación Anual de Coordinadores por Grupo

#### Esquema de Base de Datos Tenant (`apps/backend/prisma/tenant/schema.prisma`)
- Nuevo enum `CoordinatorType`:
  - `ACADEMIC` (Coordinador Académico)
  - `DISCIPLINE` (Coordinador de Convivencia)
  - `GENERAL` (Coordinador Integral / de Sede o Nivel — cubre ambos frentes)
- Nuevo modelo `GroupCoordinatorAssignment` (`@@map("aca_asignacion_coordinadores")`):
  - `id` (`CHAR(36)` UUID)
  - `academicYearId` (`CHAR(36)`, FK `aca_anios_lectivos`, `onDelete: Restrict`)
  - `academicGroupId` (`CHAR(36)`, FK `aca_grupos`, `onDelete: Cascade`)
  - `userId` (`CHAR(36)`, FK `seg_usuarios`, `onDelete: Restrict`)
  - `coordinatorType` (`CoordinatorType`, default `ACADEMIC`)
  - `isActive` (`Boolean`, default `true`)
  - `notes` (`VARCHAR(255)?`)
  - `createdAt`, `updatedAt`
  - Restricciones e índices:
    - `@@unique([academicGroupId, coordinatorType])`
    - `@@index([academicYearId, userId, isActive])`
    - `@@index([userId, coordinatorType])`

#### Reglas de Negocio, Continuidad y Precedencia
- **Clonación anual:** extender `POST /api/academic/years` (`cloneGroupsFromYearId`) y `POST /api/academic/groups/clone-year` con `copyCoordinators: boolean` (default `true` cuando se clonan grupos). Añadir además endpoint `POST /api/academic/coordinators/clone-year` para copiar asignaciones desde otro año sobre grupos ya creados (emparejando por `campusId + shiftId + gradeLevelId + code`).
- **Años finalizados:** si `aca_anios_lectivos.status === 'FINALIZADO'`, el tablero queda en **solo lectura** (bloqueando escrituras con `409`).
- **Usuarios elegibles:** usuarios activos con roles `ACADEMIC_COORDINATOR`, `DISCIPLINE_COORDINATOR`, `RECTOR`, `SCHOOL_ADMIN` + toggle opcional en UI *"Incluir docentes (coordinación encargada)"*.
- **Orden de precedencia al resolver coordinador de un grupo:**
  - Para contexto **Académico**: `ACADEMIC` en `aca_asignacion_coordinadores` → `GENERAL` en `aca_asignacion_coordinadores` → `aca_sedes.coordinator_user_id`.
  - Para contexto **Convivencia**: `DISCIPLINE` en `aca_asignacion_coordinadores` → `GENERAL` en `aca_asignacion_coordinadores` → `aca_sedes.coordinator_user_id`.
- **Política ABAC para Coordinadores (`AbacService` — `ABAC-09`):**
  - Nuevo método `getCoordinatorScopedGroupIds(actor, academicYearId, context?: 'ACADEMIC' | 'DISCIPLINE' | 'ANY'): Promise<string[] | null>`:
    - Retorna `null` (sin restricción de grupo, sujeto solo a `ABAC-04` por sede) si el actor tiene `SCHOOL_ADMIN`, `RECTOR` o `SECRETARY`, **o** si el coordinador no tiene filas activas en `aca_asignacion_coordinadores` para ese `academicYearId`.
    - Retorna el arreglo exacto de `academicGroupId` asignados si el usuario es `ACADEMIC_COORDINATOR` / `DISCIPLINE_COORDINATOR` y tiene asignaciones activas en ese año lectivo (si el año no se pasa, evalúa contra sus asignaciones activas del año vigente o todos los años activos según consulta).
  - Aplicar filtro estricto en endpoints académicos, matrículas, planillas 5D (`grading-5d`), asistencia (`attendance`), documentos PDF (`documents-pdf`) y listados de grupos/estudiantes, respetando la composición `ABAC-04 (Sede) ∩ ABAC-09 (Grupos coordinados)`.

#### Endpoints Backend (`AcademicController` / `AcademicService`)
- `GET /api/academic/coordinators/board?academicYearId=&campusId=&shiftId=&educationLevel=&gradeLevelId=&coordinatorType=` — devuelve años, sedes, jornadas, grados, usuarios elegibles (con estado `hasSignature`), grupos con director de grupo y asignaciones actuales (`ACADEMIC`, `DISCIPLINE`, `GENERAL`), más resumen por coordinador.
- `POST /api/academic/coordinators/batch` — guardado atómico transaccional por lote (asignar, reemplazar o quitar coordinadores de múltiples grupos), validando `ABAC-04`, año no `FINALIZADO` y registrando auditoría `GROUP_COORDINATORS_BATCH_SAVED` + notificación SSE consolidada.
- `POST /api/academic/coordinators/clone-year` — copia asignaciones de un año origen a un año destino.

#### Frontend (`apps/frontend/src/components/academic/coordinators-board.tsx`)
- Ubicado en **`Año Lectivo → Coordinadores por Grupo`** (`AdminSection: 'ACADEMIC_COORDINATORS'`).
- `FormTabs` con 2 vistas:
  1. **Asignación por Grupos:** filtros en cascada (`Año Lectivo`, `Sede`, `Jornada`, `Nivel Educativo`, `Grado`, `Estado`, buscador inteligente sin tildes), barra de **asignación masiva** (elegir tipo + coordinador + seleccionar visibles/sin asignar → *Aplicar al lote* → *Guardar cambios*) y grilla de tarjetas por grupo con selectores inline, referencia de Director de Grupo e insignia de estado de firma (`Con firma` / `Sin firma` con enlace rápido a *Firmas y Autoridades*).
  2. **Resumen por Coordinador:** `DataTable` con imprimir y exportar Excel `.xlsx` (coordinador, tipo, sedes/niveles, grupos, estudiantes a cargo, estado de firma).

---

### 1B. Panel Centralizado de Configuración y Cargue de Firmas

#### Esquema de Base de Datos Tenant (`apps/backend/prisma/tenant/schema.prisma`)
- Extender modelo `User` (`seg_usuarios`):
  - `signatureFileId String? @map("signature_file_id") @db.Char(36)` (FK a `doc_archivos`, relación `UserSignatureFile`)
  - `signatureTitle String? @map("signature_title") @db.VarChar(120)` (cargo o título al firmar)
  - `signatureSubtitle String? @map("signature_subtitle") @db.VarChar(120)` (ej. documento, tarjeta profesional o registro)
  - `signatureUpdatedAt DateTime? @map("signature_updated_at") @db.DateTime(3)`
- Nuevo modelo `DocumentSignatory` (`@@map("cfg_firmantes_documentos")`) para firmantes adicionales sin usuario obligatorio o alias de cargo:
  - `id`, `code` (`UNIQUE`), `category` (`DIRECTIVE | COORDINATOR | TEACHER | WELFARE | FINANCE | ADMINISTRATIVE | OTHER`), `fullName`, `roleTitle`, `subtitle?`, `documentNumber?`, `userId?` (FK `seg_usuarios`), `signatureFileId?` (FK `doc_archivos`), `isActive`, `sortOrder`, `createdAt`, `updatedAt`.
- Nuevo permiso RBAC en `@cincod/shared-types` y `scripts/lib/default-rbac.ts`:
  - `signatures:manage` (otorgado por defecto a `SCHOOL_ADMIN`, `RECTOR`, `SECRETARY` y `ACADEMIC_COORDINATOR`).
- **Sincronización bidireccional con `cfg_colegio`:**
  - Al actualizar la firma del usuario designado como `cfg_colegio.rectorUserId` o `secretaryUserId`, sincronizar automáticamente `cfg_colegio.rectorSignatureId` / `secretarySignatureId` (y viceversa si se actualiza desde *Datos de la Institución*).
  - Migración idempotente en `scripts/migrate-all-tenants.ts` y `scripts/provision-tenant.ts`: copiar `rectorSignatureId` / `secretarySignatureId` hacia `seg_usuarios.signature_file_id` cuando exista usuario vinculado y aún no tenga firma propia.

#### Seguridad y Privacidad (Ley 1581)
- Todas las firmas cargadas se almacenan en `doc_archivos` con `visibility = SCHOOL_INTERNAL`, validando magic bytes (`image/png`, `image/webp`, `image/jpeg`, máx. 2 MB).
- Nunca se exponen mediante `/api/public/assets/...`; se consultan por endpoint autenticado `GET /api/signatures/files/:fileId` (validando permiso `signatures:manage` o propiedad del propio usuario). En PDFs, `PdfRendererService` las lee directamente del disco como `data:image/...;base64,...`.
- Auditoría obligatoria en `aud_eventos`: `USER_SIGNATURE_UPDATED`, `USER_SIGNATURE_DELETED`, `SELF_SIGNATURE_UPDATED`, `SIGNATORY_CREATED`, `SIGNATORY_UPDATED`, `SIGNATORY_DELETED`.

#### Endpoints Backend (`SignaturesModule` — `/api/signatures`)
- `GET /api/signatures/workspace` (`signatures:manage`): lista consolidada del personal del colegio (Rector, Secretaría, Coordinadores con sus grupos del año vigente, Directores de Grupo con su grupo vigente, Docentes, Orientación `COUNSELOR`, Finanzas `FINANCE_MANAGER`, `SCHOOL_ADMIN`) + KPIs de cobertura + `customSignatories`.
- `POST /api/signatures/users/:userId` (`signatures:manage`, `multipart/form-data` o campos `signatureTitle`/`signatureSubtitle`): sube/reemplaza firma PNG y metadatos del usuario.
- `PATCH /api/signatures/users/:userId/metadata` (`signatures:manage`): actualiza cargo/subtítulo sin re-subir imagen.
- `DELETE /api/signatures/users/:userId` (`signatures:manage`): elimina firma digital del usuario (y limpia espejo en `cfg_colegio` si aplica).
- `GET /api/signatures/me`, `POST /api/signatures/me`, `PATCH /api/signatures/me/metadata`, `DELETE /api/signatures/me` (autenticado para roles de personal: `TEACHER`, `ACADEMIC_COORDINATOR`, `DISCIPLINE_COORDINATOR`, `COUNSELOR`, `RECTOR`, `SECRETARY`, `FINANCE_MANAGER`, `SCHOOL_ADMIN`): permite que **cada docente/coordinador gestione su propia firma**, respetando un flag opcional en Configuración Global (`allowStaffSelfSignatureManagement`, `true` por defecto según decisión del usuario).
- CRUD `GET/POST/PATCH/DELETE /api/signatures/signatories` (`signatures:manage`): gestión de firmantes adicionales (`cfg_firmantes_documentos`).
- `GET /api/signatures/files/:fileId` (JWT requerido): stream binario seguro de la imagen de firma para previsualización en UI.

#### Frontend
- **Componente reutilizable de captura (`apps/frontend/src/components/signatures/signature-capture-modal.tsx`):**
  1. **Subir archivo (`PNG/WebP/JPG`)** con drag & drop.
  2. **Limpieza automática de fondo blanco + recorte (`trim`) en `<canvas>`** con deslizador de umbral (convierte foto de firma en papel blanco en PNG transparente limpio).
  3. **Pad de Firma en Pantalla (`Canvas`)** con soporte mouse / táctil / lápiz, grosor de trazo, deshacer y limpiar.
  4. Campos editables de **Cargo / Título al firmar** y **Subtítulo (Cédula / T.P.)** + **vista previa real del bloque de firma PDF** (imagen + línea + nombre + cargo + subtítulo).
- **Panel Admin (`apps/frontend/src/components/admin/signatures-manager.tsx`):**
  - Ubicado en **`Configuración → Firmas y Autoridades`** (`AdminSection: 'CONFIG_SIGNATURES'`).
  - KPIs de cobertura por grupo de roles (Directivos, Coordinadores asignados, Directores de Grupo, Docentes, Orientación y Finanzas).
  - Filtros por categoría/rol, sede, estado (`Todos` / `Con firma` / `Pendientes`) y búsqueda.
  - `FormTabs`: *Personal del Colegio* (`DataTable` con miniatura autenticada de firma, contexto del año vigente y botones Cargar/Editar/Eliminar) + *Firmantes Adicionales* (CRUD de `cfg_firmantes_documentos`).
- **Autogestión en `/docente` (`apps/frontend/src/components/signatures/my-signature-panel.tsx`):**
  - Nueva tarjeta/sección **"Mi Firma Digital"** en `/docente` (y acceso en cabecera/perfil de `/admin` para coordinadores y directivos), reutilizando `SignatureCaptureModal` para subir, limpiar fondo o firmar en pantalla.

---

## BLOQUE 2 — Sistema Modular de Plantillas Documentales (Entregas 1 y 2)

> **Dependencia:** Consume directamente `aca_asignacion_coordinadores`, `seg_usuarios.signature_*` y `cfg_firmantes_documentos` del Bloque 1.

### Arquitectura de Composición en 4 Capas

1. **Capa 1 — Base Única de Datos (`DocumentDataProvider`):**
   - Desacopla la obtención de datos y cálculos 5D/SIMAT de la presentación HTML.
   - Entrega un `DocumentContext` JSON tipado enriquecido con: institución, sede, año, periodo, estudiante, acudiente principal/secundario, grupo, director de grupo (+ firma), coordinador académico del grupo (+ firma), coordinador de convivencia del grupo (+ firma), docente de asignatura (+ firma), rector, secretaría, orientador, tesorero, notas, logros, puestos y observaciones.
2. **Capa 2 — Identidad Documental Compartida (`cfg_documentos_base` / evolución de `cfg_plantillas`):**
   - **Encabezado predeterminado del colegio:** presets visuales (*Clásico Centrado*, *Oficial Doble Escudo*, *Ejecutivo Banner*, *Membrete Imagen Pre-diseñada*, *Compacto 1 Línea*), carga de 2do escudo (`secondary_logo_file_id`) y banner membrete (`header_banner_file_id`), toggles de metadatos (DANE, NIT, ICFES, Resolución, lema, dirección, contacto, nota).
   - **Pie de página predeterminado:** presets (*Oficial con QR*, *Compacto lateral con QR*, *Solo legal sin QR*), numeración de páginas (`Página X de Y`), texto institucional.
   - Regla de **Herencia + Excepción:** todo informe hereda el encabezado/pie del colegio por defecto, pero puede sobrescribirlo individualmente sin afectar a los demás.
3. **Capa 3 — Motor de Firmas Independiente por Informe (`signaturesJson`):**
   - Cada informe (y cada variante por nivel educativo) configura su propia lista ordenada de firmantes:
     - Fuentes institucionales: `RECTOR`, `SECRETARY`, `COUNSELOR`, `FINANCE_MANAGER`, `CUSTOM_SIGNATORY`.
     - Fuentes dinámicas: `HOMEROOM_TEACHER`, `ACADEMIC_COORDINATOR` (resuelto vía Bloque 1), `DISCIPLINE_COORDINATOR` (resuelto vía Bloque 1), `CAMPUS_COORDINATOR`, `SUBJECT_TEACHER`, `PRIMARY_GUARDIAN`, `SECONDARY_GUARDIAN`, `STUDENT`, `ISSUER_USER`.
   - Por cada firmante: modo `DIGITAL_IMAGE` (PNG) vs `HANDWRITTEN_LINE` (siempre línea manual), etiqueta de cargo editable, mostrar documento/subtítulo y columnas (`AUTO`, `2`, `3`, `4`).
4. **Capa 4 — Diseños Independientes por Informe + Variantes por Nivel Educativo + Paquetes + Enterprise:**
   - Tabla tenant **`cfg_plantillas_documento`**: clave única `(document_kind, education_level)` donde `education_level = 'ALL'` por defecto o un nivel específico (`PREESCOLAR`, `BASICA_PRIMARIA`, `BASICA_SECUNDARIA`, `MEDIA`, `CLEI`).
   - **Resolución automática al emitir PDF:** busca `(documentKind, student.gradeLevel.educationLevel)` activo → si no existe, cae a `(documentKind, 'ALL')`. Así un colegio puede usar boletín distinto en Preescolar, Primaria y Bachillerato, o uno solo para todo el colegio.
   - **Variantes estructurales nativas (Entrega 1):**
     - `BOLETIN_PERIODO`: *Clásico Áreas y Logros*, *Compacto 1 Hoja*, *Histórico Acumulado (P1–P4 + Observaciones)*, *Cualitativo / Preescolar por Dimensiones*.
     - `BOLETIN_ANUAL`: *Sábana Anual Completa*, *Resumen Final Ejecutivo*.
     - `FICHA_MATRICULA`: *Integral SIMAT / Decreto 1421*, *Ficha + Compromiso/Contrato de Matrícula* (cláusula editable).
     - `CERTIFICADO_ESTUDIO` / `CERTIFICADO_NOTAS` / `CERTIFICADO_MATRICULA`: *Solemne Tradicional*, *Moderno Estructurado*, con **editor de redacción segura usando variables `{{estudiante}}`, `{{documento}}`, `{{grado}}`, `{{anio}}`, `{{sede}}`, `{{estado_certificado}}`**.
     - `PLANILLA_NOTAS` / `PLANILLA_ASISTENCIA` / `LISTA_ESTUDIANTES`: *Estándar Horizontal* y *Alta Densidad Compacta*.
   - **Paquetes (`tpl_paquetes`):** actúan como presets rápidos (*Aplicar estilo completo en 1 clic*) y control de plan comercial en `ten_plantillas_habilitadas`.
   - **Entrega 2 (SuperAdmin `/superadmin` — Plantillas a Medida):**
     - Evolución de `db_cincod.tpl_plantillas` con `documentKind`, `slotType` (`HEADER_PRESET | FOOTER_PRESET | BODY_LAYOUT`), `layoutCode`, `renderEngine` (`BUILTIN_TS | CUSTOM_MUSTACHE_SAFE`), `exclusiveTenantId` (`NULL` = global, `UUID` = exclusivo de un colegio) y `capabilitiesJson`.
     - Consola en `/superadmin` para gestionar diseños del catálogo, asignarlos a colegios específicos y cargar/previsualizar plantillas HTML/Mustache sanitizadas (sin `<script>`, con escape seguro y acceso al mismo `DocumentContext`, encabezados, pies y bloque de firmas) sin tocar código fuente ni afectar otros colegios.
   - **Vista Previa Real (PDF de muestra):** endpoint `POST /api/templates/preview` que renderiza el PDF real con datos de ejemplo representativos sin insertar registros en `doc_emitidos`.

---

## Criterios de Verificación por Bloque

### Verificación Bloque 1
1. `pnpm --filter @cincod/shared-types --filter @cincod/shared-validation run build` y `pnpm -r run typecheck` (0 errores).
2. `pnpm --filter @cincod/backend run build` limpio.
3. Migración idempotente ejecutada con `pnpm run tenant:migrate:all` sobre `db_cincod_demo` (verificando tablas `aca_asignacion_coordinadores`, `cfg_firmantes_documentos`, columnas `seg_usuarios.signature_*` y sincronización de firmas de Rector/Secretaría).
4. Pruebas E2E reales contra MariaDB 11:
   - Asignación masiva de coordinadores `ACADEMIC`/`DISCIPLINE`/`GENERAL`, clonación entre años y bloqueo `409` en año `FINALIZADO`.
   - Verificación `ABAC-09`: coordinador con grupos asignados solo ve/opera esos grupos; coordinador sin asignación cae a `ABAC-04` por sede; `SCHOOL_ADMIN` mantiene visión total.
   - Carga/reemplazo/borrado de firma por Admin (`signatures:manage`), autogestión por Docente/Coordinador (`/api/signatures/me`), espejo bidireccional con `cfg_colegio`, descarga autenticada y rechazo sin JWT (`401`), validación magic bytes y trazabilidad en `aud_eventos`.

### Verificación Bloque 2
1. `pnpm run db:seed:master` + `pnpm run tenant:migrate:all` sin romper configuraciones previas ni PDFs existentes en `doc_emitidos`.
2. Pruebas E2E reales contra MariaDB 11 + Chromium headless:
   - Herencia y sobrescritura de encabezado/pie (incluyendo imagen membrete y doble escudo).
   - Resolución dinámica de firmas por informe (Rector, Secretaría, Coordinador del grupo vía Bloque 1, Director de Grupo, Acudiente, Estudiante, Firmante Adicional).
   - Resolución automática por nivel educativo (`PREESCOLAR` vs `BASICA_PRIMARIA` vs `ALL`).
   - Vista previa PDF con datos de muestra sin crear filas en `doc_emitidos`.
   - Plantilla exclusiva por colegio (`exclusiveTenantId` + `CUSTOM_MUSTACHE_SAFE`) aislada por tenant en `/superadmin`.
