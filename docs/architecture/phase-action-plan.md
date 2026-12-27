# Plan de Acción por Fases — CINCO D (5D)

> **Última actualización:** 2026-12-27  
> **Progreso global estimado:** **~80%** (Fases 1–6 + Motor 5D Multi-Modelo Fases 5A y 5B + Selector de Roles + Arquitectura de Dashboards por Rol completados).  
> **Siguiente fase en cola:** **Fase 5C (`INTEGRAL_5D` + Planeaciones Docentes)**, seguida de **Fase 7 (Convivencia, PIAR Cifrado y SIMAT/SIMPADE)**, **Fase 8 (Portal `/familia` y Finanzas)** y **Consolidación Final de Dashboards Especializados por Rol**.

---

## Resumen de Avance por Fase

| Fase | Nombre | Estado | Entregables Clave |
| :--- | :--- | :--- | :--- |
| **Fase 1** | Arquitectura y Modelado Multi-Tenant | **Completada** | Estructura monorepo, esquema ER `db_cincod` + `db_cincod_template`, convención de tablas con prefijo de 3 letras + `_`, matriz RBAC/ABAC y contratos REST. |
| **Fase 2** | Infraestructura Multi-Tenant y Apache 2.4 | **Completada** | `pnpm` + Turborepo, paquetes compartidos, Docker/Apache 2.4 wildcard (producción), Dual Prisma con pool LRU, scripts CLI (`seed-master`, `provision-tenant`, `migrate-all-tenants`, `seed-sample-performances`) y presets `COLOMBIA_MEN` / `GENERIC_LATAM`. |
| **Fase 3** | Auth Dual, RBAC, White-Label, Portal Web, UX y SuperAdmin SaaS | **Completada** | Login correo+contraseña (Argon2id) y correo+OTP, Refresh rotation con `family_id`, **Selector de Roles auditado para `SCHOOL_ADMIN`** (`preview-options`/`preview-role`), registro público OTP con radicado, consulta pública de matrícula, White-Label CSS + fondo de login, landing modular, alertas SSE (`not_notificaciones`), estándar UI/UX (`AccordionSidebarShell`, `FormTabs`, `FormField`, `ToastProvider`, `DataTable` con imprimir/Excel, `SearchableSelect`), separación Institución+Sedes y **Consola SuperAdmin SaaS completa** (incluyendo doble candado en vivo y Evaluación 5D). |
| **Fase 4** | Estructura Académica, Coordinadores, Firmas y Matrículas (SIMAT/SIMPADE) | **Completada** | Años lectivos en 3 estados (`INSCRIPCION`/`VIGENTE`/`FINALIZADO`), jornadas, grados/CLEI, grupos con `FOR UPDATE`, áreas/asignaturas/malla, planta y carga docente (`ABAC-01` + `/docente` rediseñado), coordinadores anuales (`ABAC-09`), firmas digitales centralizadas, requisitos de matrícula por nivel, promoción y reprobación, ficha integral SIMAT/Decreto 1421, perfil SIMPADE cifrado AES-256-GCM y **arquitectura `RoleDashboardDispatcher`** con Dashboard ejecutivo `/admin` y Dashboard Docente `/docente`. |
| **Fase 5A–5B** | Motor Multi-Modelo 5D (`PARTIAL_SIMPLE` y `PERFORMANCE_ONLY`) y Asistencia | **Completada** | Perfiles **`PERFORMANCE_ONLY` (predeterminado)** y **`PARTIAL_SIMPLE`** (auto-carga de Parcial 1), `PerformanceOnlyStrategy` + `PartialSimpleStrategy` + `PeriodRecoveryService` transversal, niveles educativos cualitativos/numéricos/mixtos (`eva_siee_niveles`, Preescolar Decreto 2247), Banco de Desempeños (`eva_desempenos_aprendizaje`) con **ordenamiento numérico automático por código**, ajustes razonables PIAR Decreto 1421 (`eva_ajustes_piar_periodo`), convivencia (`eva_convivencia_periodo`) y asistencia (`asi_asistencias`). |
| **Fase 5C** | Perfil `INTEGRAL_5D` y Planeaciones Docentes | **Siguiente** | Herencia de componentes en cascada (`GLOBAL → LEVEL → AREA → SUBJECT → TEACHING_LOAD`), vínculo dual actividades↔desempeños, evaluación de periodo/fin de año y módulo de Planeaciones Docentes con revisión de Coordinación. |
| **Fase 6** | Sistema Modular de Plantillas Documentales en 4 Capas (PDF + QR) | **Completada** | Motor HTML/CSS → PDF (`puppeteer-core` + `qrcode` SVG) en 4 capas (6 encabezados, 4 pies, 14 fuentes de firma, 20 diseños nativos y Mustache sanitizado), `DocumentTemplateStudio`, soporte cualitativo Preescolar y PIAR en Boletines, checksum SHA-256 en `doc_archivos`, revocación en `doc_emitidos` y verificación pública `/verificar/[code]`. |
| **Fase 7** | Convivencia (Ley 1620), PIAR Cifrado y SIMAT/SIMPADE | **Pendiente** | Observador del estudiante (Ley 1620), fichas PIAR/Orientación cifradas AES-256-GCM (`aud_datos_sensibles`) e importador/exportador CSV/XLSX SIMAT/SIMPADE. |
| **Fase 8** | Portal Familias (`/familia`), Finanzas y Horarios | **Pendiente** | Portal operativo `/familia` (Boletines QR, Desempeños, Asistencia, Observador), facturación/cartera (`fin_*`) y generador de horarios. |
| **Fase Final** | Dashboards Especializados por Rol y Endurecimiento (Fase 9) | **Programada al cierre** | Endpoints agregados y KPIs en vivo en `RoleDashboardDispatcher` para Coordinador Académico, Convivencia, Secretaría, Orientación/PIAR, Estudiante, Acudiente y refinamiento Docente; más pruebas de seguridad/aislamiento, CI/CD y backups cifrados. |

---

## Criterios Transversales Obligatorios (Fases 6 a 9)

1. **Aislamiento y Nomenclatura de BD:** Maestra `db_cincod`, tenants `db_cincod_{slug}`, **prefijo funcional de 3 letras + `_`** en toda tabla nueva, y respeto estricto al doble candado de módulos (`SuperAdmin ten_modulos_habilitados` → `Colegio cfg_modulos`).
2. **Estándar UI/UX (`docs/architecture/ui-ux-standards.md`):** Menú vertical acordeón, formularios por pestañas (`FormTabs` con patrón `LIST`/`FORM`), validación por campo (`FormField`), toasts superior derecha (`ToastProvider`), iconografía `lucide-react`, alertas SSE (`NotificationBell`) y tablas `DataTable` con búsqueda, paginación, imprimir y exportar a Excel `.xlsx`.
3. **Secuencialidad y Control Git:** Ejecutar una fase a la vez, validar `pnpm -r run typecheck` + pruebas E2E contra MariaDB 11, y registrar commits locales en `main` (sin `git push` hasta autorización del usuario).
