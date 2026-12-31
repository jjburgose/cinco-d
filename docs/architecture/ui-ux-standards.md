# Estándares Obligatorios de UI/UX — CINCO D (5D)

Estos estándares rigen **todos los módulos actuales y futuros (Fases 3 a 9)** de la plataforma web `apps/frontend` (Next.js App Router + Tailwind CSS + `lucide-react`):

## 1. Menú Vertical Izquierdo Tipo Acordeón (`AccordionSidebarShell`)
- Todos los paneles de trabajo (`SuperAdmin`, `Administrador del Colegio`, `Docente`, `Familias`) utilizan un **menú vertical fijo a la izquierda** (desplegable tipo drawer en móvil y **ocultable/mostrable en escritorio** mediante `PanelLeftClose` / `PanelLeftOpen`) implementado en `src/components/layout/accordion-sidebar-shell.tsx`.
- El escudo/logo y nombre institucional viven **integrados en la cabecera del menú vertical**, compartiendo exactamente el mismo fondo del menú con texto de alto contraste (`text-slate-900` / `text-slate-500` en modo claro; `text-white` / `text-slate-400` en modo oscuro), sin duplicarse en la barra superior mientras el menú está visible (la barra superior muestra la miga de pan del módulo activo).
- Las tareas se agrupan por **funcionalidad similar y orden lógico de dependencia operativa** en secciones plegables tipo acordeón sin enumeración (`defaultOpen` configurable; en `/admin`: **Dashboard**, **Inscripción y Matrícula** y **Gestión Académica 5D** inician abiertos, mientras **Configuración**, **Portal Público Web** y **Seguridad y Sistema** inician cerrados con conteo resumido). Cada formulario/entidad dispone de su entrada directa en el menú lateral evitando barras dobles de pestañas.
- Cada grupo e ítem de navegación muestra un **ícono representativo (`lucide-react`)**, estado activo con el color `--brand-primary` del colegio e indicador de conteo cuando existan tareas pendientes (ej. solicitudes por aprobar o PQRS abiertas).

## 2. Formularios Gestionados por Pestañas (`FormTabs`) y Patrón CRUD `LIST` / `FORM` (Estilo Sedes)
- Todo formulario o módulo con múltiples bloques de información se organiza mediante **pestañas funcionales** (`src/components/ui/form-tabs.tsx`) agrupando campos afines (por ejemplo: *Datos Generales*, *Colores y Escudo*, *Directivos y Contacto*).
- Cada pestaña incluye su ícono correspondiente y muestra un **indicador rojo de error** si alguno de sus campos falla la validación.
- **Patrón obligatorio de creación y edición (referencia: `CampusesManager`, `LessonPlansManager`, `QuestionBankManager`):** Ningún módulo CRUD debe apilar el formulario de creación/edición permanentemente encima de la tabla ni duplicar botones `+ Nuevo ...` encima de las pestañas. En su lugar, alterna directamente mediante `FormTabs` entre la pestaña **`LIST`** (*Directorio / Listado* con `DataTable` o tarjetas) y la pestaña **`FORM`** (*Registrar Nuevo* / *Editando: {código o nombre}* con ícono `Pencil` o `Plus`), inicializando el formulario limpio al abrir `FORM`, reiniciando el estado de edición al volver a `LIST`, limpiando errores al escribir y mostrando la barra inferior `Cancelar` / `Guardar` (`Actualizar`).
- **Prohibición de modales para formularios extensos (regla permanente):** Todo formulario de creación o edición con múltiples secciones o campos (actividades MEN, preguntas, evaluaciones en línea, entregas digitales, desempeños, planeaciones, fichas de estudiantes/docentes, configuraciones complejas, etc.) **debe abrirse en una pestaña dedicada a ancho completo mediante `FormTabs`** (nunca dentro de un modal). Los modales quedan reservados exclusivamente para confirmaciones breves, vistas previas de PDF (`PdfPreviewModal`) o ajustes puntuales muy compactos (1–3 campos rápidos en una fila).

## 3. Validaciones de Formulario por Campo (`FormField`)
- Todo campo de entrada se envuelve en `FormField` (`src/components/ui/form-field.tsx`), resaltando el borde en rojo y mostrando el mensaje específico con ícono `AlertCircle` justo debajo del campo con error.
- Tanto las validaciones locales como los errores `details: [{ field, message }]` retornados por el backend NestJS/Zod se mapean automáticamente al campo exacto mediante `extractFieldErrors()`.

## 4. Alertas Profesionales en la Parte Superior Derecha (`ToastProvider`)
- Toda notificación de éxito, error, advertencia o información se presenta mediante **toasts flotantes en la esquina superior derecha** (`fixed top-4 right-4 z-50`) provistos por `src/components/ui/toast-provider.tsx` (`useToast()`).
- Soportan variantes `success`, `error`, `warning` e `info` con título, descripción, ícono semántico, barra visual de estado y botón de cierre manual.

## 5. Iconografía Semántica Obligatoria
- **Todos** los menús, grupos acordeón, pestañas y botones de acción (`Guardar`, `Crear`, `Subir`, `Eliminar`, `Aprobar`, `Rechazar`, `Ingresar`, `Salir`, `Enviar`, `Buscar`, `Exportar`, etc.) deben incluir un ícono coherente de `lucide-react`.

## 6. Alertas en Vivo por Usuario (Campanita SSE en Barra Superior Derecha)
- Todos los paneles autenticados por colegio integran el componente `NotificationBell` (`src/components/notifications/notification-bell.tsx`) en la barra superior derecha dentro de `AccordionSidebarShell`.
- Se conecta en tiempo real mediante **Server-Sent Events (`GET /api/notifications/stream`)** sin necesidad de recargar la página, persistiendo las alertas en `not_notificaciones` (`db_cincod_{slug}`).
- Muestra el contador exacto de alertas pendientes, despliega el historial reciente y, al hacer clic en una alerta, la marca como leída y redirige directamente al módulo y pestaña exacta (`target_url`, p. ej. `/admin?section=LANDING_CONTENT&tab=PQRS`).

## 7. Tablas Internas Estándar (`DataTable`) — Paginación, Búsqueda, Impresión y Excel
- **Toda tabla en módulos internos** (`/admin`, `/superadmin`, `/docente`, `/familia` y futuros módulos de Fases 4–9) utiliza el componente reutilizable `DataTable` (`src/components/ui/data-table.tsx`).
- Incluye de forma obligatoria:
  1. **Buscador en tiempo real** con limpieza rápida.
  2. **Paginación** con selector de registros por página (`5`, `10`, `20`, `50`, `100`) y navegación completa.
  3. **Imprimir (`Printer`)**: genera una vista limpia de impresión con encabezado institucional y los registros filtrados.
  4. **Exportar a Excel (`FileSpreadsheet`)**: descarga un libro `.xlsx` real (SheetJS) con columnas legibles y soporte completo de acentos UTF-8.
  5. **Selección y acciones masivas opcionales**: soporta `headerRender` (ej. checkbox maestro `indeterminate`), `topBanner` (barra contextual de acciones masivas con confirmación modal) y `getRowClassName` para resaltar filas seleccionadas, manteniendo las columnas de selección excluidas de exportación e impresión (`excludeFromExport: true`).

## 8. Paginación Pública Configurable por Sección
- En el portal público (`/`, `/memorias`, `/documentos`), cada sección listable lee `configJson.pageSize` desde `web_landing_modulos`, editable por el `SCHOOL_ADMIN` en **Banner y Secciones → Secciones Visibles y Orden**.

## 9. Selectores Buscables Obligatorios (`SearchableSelect`)
- Todos los desplegables de la plataforma (formularios, filtros, paginadores y registro público) utilizan el componente reutilizable `SearchableSelect` (`src/components/ui/searchable-select.tsx`) con búsqueda interna insensible a acentos, soporte de teclado, detección de tema oscuro y menú en portal flotante (no usar `<select>` nativo).

## 10. Ordenamiento Canónico SIMAT y Etiquetas de Grupos
- Las **jornadas, grados y grupos** se muestran siempre en orden ascendente numérico por código SIMAT (`compareSimatShifts`, `compareSimatGrades`, `compareSimatGroups` de `@cincod/shared-validation`).
- Dado que `aca_grupos.name` es opcional (`null` por defecto), todas las etiquetas de grupo en tablas, selectores, modales y notificaciones deben renderizarse con `formatAcademicGroupLabel` o `formatAcademicGroupShortLabel`, incluyendo el nombre del grupo únicamente cuando tenga valor.

## 11. Barra de Pestañas Multi-Módulo en el Panel Administrativo (`/admin`)
- El panel `/admin` integra una barra de pestañas de navegación (`WorkspaceTabBar`, `src/components/layout/workspace-tab-bar.tsx`) acoplada a la franja superior de `AccordionSidebarShell` (exclusiva de `/admin`, sin afectar `/docente`, `/familia` ni `/superadmin`).
- Mantiene la pestaña **`Inicio`** fijada al inicio (sin botón de cierre) y abre automáticamente cada módulo visitado desde el menú lateral, alertas SSE, accesos del dashboard o el tablero de alistamiento (máximo 10 pestañas activas, enfoque sin duplicados, cierre con `×` o clic central del mouse, desplazamiento horizontal automático y menú *Cerrar pestaña actual / Cerrar otras / Cerrar todas*).
- Cada pestaña abierta se monta de forma perezosa al visitarla por primera vez y permanece montada en modo **keep-alive** (oculta con `hidden`) mientras siga abierta en la barra, conservando formularios en diligenciamiento, filtros, búsquedas y pasos de asistentes al cambiar de pestaña sin recargar; al cerrarla con `×`, cambiar de rol (Vista Previa) o cerrar sesión se desmonta limpiamente para liberar memoria. La lista de pestañas se conserva en `sessionStorage` por colegio/usuario/rol.

## 12. Guías Interactivas Contextuales (Help Tour)
- Toda vista pública (`PublicShell`), pantalla de autenticación (`AuthBackgroundShell`) y panel autenticado (`AccordionSidebarShell` en `/admin`, `/docente`, `/familia` y `/superadmin`) integra el sistema nativo de **Help Tour** (`src/components/help-tour/`), montado globalmente mediante `HelpTourProvider` en `src/components/shared/providers.tsx`.
- El motor utiliza un spotlight SVG con popover auto-posicionado, navegación por teclado (`←`, `→`, `Esc`), soporte automático de tema institucional (`--brand-primary`) y modo oscuro (`/superadmin`), y resolución de elementos visibles compatible con pestañas keep-alive (`data-tour-active-panel="true"`).
- El botón de ayuda (`HelpTourButton`) permanece siempre accesible en la barra superior con un indicador discreto de primera visita persistido en `localStorage` por alcance (`colegio + usuario + rol + tourId`), ofreciendo el **recorrido contextual del módulo activo**, el **tour general del panel**, barra de progreso y reinicio manual.
- Todo módulo nuevo de Fases 7–9 debe agregar su recorrido contextual en `src/components/help-tour/tours/` y marcar sus bloques principales con atributos semánticos `data-tour="..."`.
- Adicionalmente, en `/admin` bajo **Informes → Todos los Informes** (`ReportsDirectoryView`), todos los informes autorizados se concentran por categorías con buscador general multi-término, popup de ayuda descriptiva por informe, apertura directa en pestañas principales (`WorkspaceTabBar`) y marcado de **Favoritos** sincronizado en vivo entre cada informe abierto (`ReportWorkspaceView`), el menú lateral (`Informes`) y el catálogo general.


