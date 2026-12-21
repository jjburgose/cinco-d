# Plan de Acción por Fases — CINCO D (5D)

> **Última actualización:** 2026-12-21  
> **Progreso global estimado:** **~74%** (Fases 1 a 6 + Plano de Control SuperAdmin SaaS completados y verificados en vivo).  
> **Siguiente fase en cola:** **Fase 7 de 9 — Convivencia (Ley 1620), PIAR Cifrado (Decreto 1421), Interoperabilidad SIMAT/SIMPADE y Portal Familias**.

---

## Resumen de Avance por Fase

| Fase | Nombre | Estado | Entregables Clave |
| :--- | :--- | :--- | :--- |
| **Fase 1** | Arquitectura y Modelado Multi-Tenant | **Completada** | Estructura monorepo, esquema ER `db_cincod` + `db_cincod_template`, convención de tablas con prefijo de 3 letras + `_`, matriz RBAC/ABAC y contratos REST. |
| **Fase 2** | Infraestructura Multi-Tenant y Apache 2.4 | **Completada** | `pnpm` + Turborepo, paquetes compartidos, Docker/Apache 2.4 wildcard (producción), Dual Prisma con pool LRU, scripts CLI (`seed-master`, `provision-tenant`, `migrate-all-tenants`) y presets `COLOMBIA_MEN` / `GENERIC_LATAM`. |
| **Fase 3** | Auth Dual, RBAC, White-Label, Portal Web, UX y SuperAdmin SaaS | **Completada** | Login correo+contraseña (Argon2id) y correo+OTP, Refresh rotation con `family_id`, registro público configurable, White-Label CSS, landing modular + carrusel + pie de página 3 secciones + páginas dedicadas (`/acerca`, `/memorias`, `/documentos`, `/contacto`), alertas en vivo SSE (`not_notificaciones`), estándar UI/UX (`AccordionSidebarShell`, `FormTabs`, `FormField`, `ToastProvider`, `DataTable` con imprimir/Excel), separación Institución+Sedes (`aca_sedes` con Sede Principal atómica y Rector vinculado), y **Consola SuperAdmin SaaS completa**. |
| **Fase 4** | Estructura Académica y Matrículas (SIMAT/SIMPADE) | **Completada** | Años lectivos, jornadas, grados/CLEI, grupos con control pesimista de cupos `SELECT ... FOR UPDATE`, áreas/asignaturas/malla curricular y clonación, planta y carga docente (`ABAC-01` + `/docente`), ficha integral SIMAT/Decreto 1421, acudientes, traslados atómicos, retiros SIMPADE y perfil preventivo cifrado AES-256-GCM auditado (`aud_datos_sensibles`), además de Dashboard ejecutivo en `/admin`. |
| **Fase 5** | Motor Parametrizable de Calificaciones "5D" y Asistencia | **Completada** | Configuración de escalas (`eva_escalas_5d`), desempeños sin solapamiento (`eva_desempenos_5d`), componentes ponderados (`eva_componentes_5d`), periodos académicos con generación automática y ventanas temporales (`eva_periodos`), logros (`eva_logros`), actividades (`eva_actividades`), planillas docentes 5D con políticas `ABAC-01`, `ABAC-02`, `ABAC-03`, `ABAC-04` y `ABAC-08` (bloqueo de periodo cerrado salvo `grades:modify_closed` con justificación ≥ 15 caracteres auditado en `aud_eventos`), nivelaciones de periodo y fin de año, consolidado anual con promoción por áreas y registro diario/por clase de asistencia (`asi_asistencias`) con sincronización de faltas y alertas SSE SIMPADE en `/admin` y `/docente`. |
| **Fase 6** | Paquetes de Plantillas Documentales (HTML/CSS → PDF + QR) | **Completada** | Motor HTML/CSS → PDF (`puppeteer-core` + `qrcode` SVG) respetando paquetes habilitados por el SuperAdmin (`ten_plantillas_habilitadas` → `cfg_plantillas`), heredando escudo, colores CSS `--brand-*` y firmas digitales de Rector/Secretaria para generar Fichas de Matrícula (conectadas al visor en Matrículas), Boletines 5D por periodo/anuales (individual y grupal), Certificados con QR, Planillas y Listas (`ABAC-01`/`ABAC-04`), con checksum SHA-256 en `doc_archivos`, trazabilidad/revocación en `doc_emitidos` y verificación pública en `/api/public/verify-document/:code` y `/verificar/[code]`. |
| **Fase 7** | Convivencia, PIAR Cifrado, Interoperabilidad SIMAT/SIMPADE y Portal Familias | **Siguiente** | Observador del estudiante (Ley 1620), fichas PIAR/Orientación cifradas AES-256-GCM con registro obligatorio de lectura (`aud_datos_sensibles`), importador/exportador CSV/XLSX SIMAT y alertas tempranas SIMPADE, y portal funcional `/familia` para estudiantes y acudientes. |
| **Fase 8** | Finanzas, Horarios, Admisiones y Analítica | **Pendiente** | Facturación/pensiones (`fin_*`) con adaptadores de pago, generador de horarios, admisiones en línea integradas con registro público y analítica institucional avanzada. |
| **Fase 9** | Calidad, Seguridad, Endurecimiento y Despliegue | **Pendiente** | Suite automatizada de pruebas (aislamiento entre colegios, concurrencia `FOR UPDATE`, RBAC/ABAC negativo, validación de exportaciones SIMAT/SIMPADE), endurecimiento TLS/Apache 2.4 en producción, CI/CD GitHub Actions y estrategia de backups cifrados por BD. |

---

## Criterios Transversales Obligatorios (Fases 6 a 9)

1. **Aislamiento y Nomenclatura de BD:** Maestra `db_cincod`, tenants `db_cincod_{slug}`, **prefijo funcional de 3 letras + `_`** en toda tabla nueva, y respeto estricto al doble candado de módulos (`SuperAdmin ten_modulos_habilitados` → `Colegio cfg_modulos`).
2. **Estándar UI/UX (`docs/architecture/ui-ux-standards.md`):** Menú vertical acordeón, formularios por pestañas (`FormTabs` con patrón `LIST`/`FORM`), validación por campo (`FormField`), toasts superior derecha (`ToastProvider`), iconografía `lucide-react`, alertas SSE (`NotificationBell`) y tablas `DataTable` con búsqueda, paginación, imprimir y exportar a Excel `.xlsx`.
3. **Secuencialidad y Control Git:** Ejecutar una fase a la vez, validar `pnpm -r run typecheck` + pruebas E2E contra MariaDB 11, y registrar commits locales en `main` (sin `git push` hasta autorización del usuario).
