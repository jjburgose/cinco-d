import type { HelpTourDefinition } from '../types';

/**
 * Recorridos interactivos para la Consola SuperAdmin SaaS (`/superadmin`) en tema oscuro.
 */

export const SUPERADMIN_GENERAL_TOUR: HelpTourDefinition = {
  id: 'superadmin:general-overview',
  title: 'Tour General: Consola SuperAdmin SaaS',
  subtitle: 'Gobierno multi-tenant sobre la BD maestra db_cincod y colegios aislados.',
  category: 'SuperAdmin SaaS',
  steps: [
    {
      id: 'sa-gen-sidebar',
      selector: '[data-tour="sidebar-nav"]',
      title: 'Plano de Control Multi-Tenant',
      description:
        'Organizado en tres bloques: Plataforma y Colegios (resumen, directorio y aprovisionamiento), Catálogos Globales (módulos, informes y plantillas PDF) y Operación y Gobierno (SMTP global, migraciones en bucle, auditoría y equipo).',
      badge: 'Menú SaaS',
      placement: 'right',
    },
    {
      id: 'sa-gen-breadcrumb',
      selector: '[data-tour="topbar-breadcrumb"]',
      title: 'Contexto Activo de Operación',
      description:
        'Muestra la categoría y vista de plataforma activa en todo momento. Si ocultas el menú lateral, podrás restaurarlo desde la esquina superior izquierda.',
      badge: 'Cabecera',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 'sa-gen-help',
      selector: '[data-tour="topbar-help-button"]',
      title: 'Guías Contextuales por Consola',
      description:
        'Pulsa Ayuda en cualquier sección para lanzar la guía específica del módulo SuperAdmin actual o volver a ver este tour general.',
      badge: 'Ayuda',
      placement: 'bottom',
    },
  ],
};

const SUPERADMIN_SECTION_TOURS: Record<string, HelpTourDefinition> = {
  OVERVIEW: {
    id: 'superadmin:section:OVERVIEW',
    title: 'Guía: Resumen Ejecutivo SaaS',
    subtitle: 'Salud global de colegios, pools Prisma LRU, planes y suscripciones.',
    category: 'Resumen SaaS',
    steps: [
      {
        id: 'sa-ov-kpis',
        selector: '[data-tour="sa-overview-kpis"]',
        title: 'Indicadores Globales de Plataforma',
        description:
          'Monitorea colegios activos vs. suspendidos, pools Prisma LRU en memoria (1 BD MariaDB por colegio), catálogos globales y estado de la última migración en bucle.',
        badge: 'KPIs SaaS',
        placement: 'bottom',
      },
      {
        id: 'sa-ov-plans',
        selector: '[data-tour="sa-overview-plans"]',
        title: 'Planes Comerciales y Alertas de Vencimiento',
        description:
          'Visualiza la distribución de instituciones por plan (Starter, Standard, Premium, Enterprise) y detecta suscripciones vencidas o próximas a vencer en los próximos 30 días.',
        badge: 'Suscripciones',
        placement: 'top',
      },
    ],
  },
  TENANTS: {
    id: 'superadmin:section:TENANTS',
    title: 'Guía: Colegios e Instancias',
    subtitle: 'Administra cada colegio, su plan, perfil evaluativo, módulos y estado.',
    category: 'Colegios',
    steps: [
      {
        id: 'sa-tenants-table',
        selector: '[data-tour="datatable-container"]',
        title: 'Directorio de Colegios Aislados',
        description:
          'Consulta todos los colegios aprovisionados, su subdominio, base de datos (db_cincod_{slug}), plan comercial y estado. Haz clic en "Gestionar" para abrir el panel completo del colegio.',
        tip: 'También puedes suspender o reactivar un colegio o abrir directamente su portal web.',
        badge: 'Instancias',
        placement: 'top',
      },
      {
        id: 'sa-tenants-search',
        selector: '[data-tour="datatable-search"]',
        title: 'Búsqueda Rápida y Exportación',
        description:
          'Filtra por nombre, slug, base de datos o plan, e imprime o exporta el directorio completo a Excel (.xlsx).',
        badge: 'Búsqueda',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  TENANT_MANAGE: {
    id: 'superadmin:section:TENANT_MANAGE',
    title: 'Guía: Gestión Individual del Colegio',
    subtitle: 'Configura plan, capacidades 5D, módulos, plantillas PDF y matrícula.',
    category: 'Gestión Colegio',
    steps: [
      {
        id: 'sa-tm-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Gobierno Granular del Tenant',
        description:
          'Usa las pestañas para editar suscripción/cuotas, elegir el perfil de evaluación 5D (PARTIAL_SIMPLE, PERFORMANCE_ONLY o INTEGRAL_5D), gobernar módulos permitidos, habilitar paquetes PDF y definir el perfil de matrícula (BASIC/COMPLETE).',
        badge: 'Tenant',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'sa-tm-main',
        selector: '[data-tour="main-content"]',
        title: 'Cambios Auditados en Vivo',
        description:
          'Cada ajuste se sincroniza con la base maestra db_cincod y el colegio correspondiente, dejando trazabilidad completa en Auditoría Maestra.',
        badge: 'Auditoría',
        placement: 'center',
      },
    ],
  },
  PROVISION: {
    id: 'superadmin:section:PROVISION',
    title: 'Guía: Aprovisionar Nuevo Colegio',
    subtitle: 'Crea una nueva BD aislada, preset normativo, plan y administrador inicial.',
    category: 'Aprovisionamiento',
    steps: [
      {
        id: 'sa-prov-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Asistente en 4 Pestañas',
        description:
          'Completa Identidad (slug y nombre), Preset Normativo (ej. Colombia MEN, calendario, zona horaria), Plan y Módulos iniciales, y los datos del Administrador Principal.',
        tip: 'Si falta algún campo obligatorio verás un punto rojo sobre la pestaña correspondiente.',
        badge: 'Aprovisionar',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'sa-prov-result',
        title: 'Creación Automática de Base de Datos',
        description:
          'Al confirmar, la plataforma crea db_cincod_{slug}, aplica el esquema de colegio, siembra roles RBAC, estados de matrícula, requisitos iniciales y envía acceso al administrador.',
        badge: 'Automatización',
      },
    ],
  },
  MODULES: {
    id: 'superadmin:section:MODULES',
    title: 'Guía: Módulos de Plataforma',
    subtitle: 'Administra el catálogo maestro de módulos y su plan mínimo requerido.',
    category: 'Catálogos',
    steps: [
      {
        id: 'sa-mod-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Catálogo Maestro y Edición',
        description:
          'Consulta todos los módulos disponibles de CINCO D y edita su plan mínimo, descripción o si son esenciales (Core).',
        badge: 'Módulos',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'sa-mod-table',
        selector: '[data-tour="datatable-actions"]',
        title: 'Imprimir y Exportar Catálogo',
        description: 'Exporta el inventario de módulos globales a Excel (.xlsx) o vista imprimible.',
        badge: 'Exportar',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  REPORTS: {
    id: 'superadmin:section:REPORTS',
    title: 'Guía: Catálogo Global de Informes',
    subtitle: 'Define los informes del sistema heredables por cada colegio según módulos.',
    category: 'Catálogos',
    steps: [
      {
        id: 'sa-rep-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Gestión de Informes Globales',
        description:
          'Crea o edita informes maestros vinculados a módulos globales. Cada colegio hereda automáticamente los informes de los módulos autorizados en su plan.',
        badge: 'Informes',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'sa-rep-search',
        selector: '[data-tour="datatable-search"]',
        title: 'Buscar Informes',
        description: 'Filtra por código, nombre, categoría o módulo propietario.',
        badge: 'Búsqueda',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  TEMPLATES: {
    id: 'superadmin:section:TEMPLATES',
    title: 'Guía: Paquetes y Diseños PDF',
    subtitle: 'Administra paquetes globales y diseños HTML/Mustache sanitizados.',
    category: 'Plantillas PDF',
    steps: [
      {
        id: 'sa-tpl-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Paquetes y Diseños Personalizados',
        description:
          'Gestiona los paquetes oficiales (Clásico, Moderno, Ejecutivo) y crea diseños nativos o HTML/Mustache sanitizados globales o exclusivos para un colegio específico.',
        badge: 'Plantillas',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  SMTP: {
    id: 'superadmin:section:SMTP',
    title: 'Guía: Correo SMTP Global',
    subtitle: 'Configura el servidor de respaldo global cifrado con AES-256-GCM u OAuth2.',
    category: 'Operación',
    steps: [
      {
        id: 'sa-smtp-main',
        selector: '[data-tour="main-content"]',
        title: 'Respaldo SMTP para Toda la Plataforma',
        description:
          'Configura el servidor SMTP o Google OAuth 2.0 (XOAUTH2) global en adm_smtp_config. Todos los colegios sin SMTP propio usarán este canal cifrado para enviar códigos OTP y alertas.',
        tip: 'Envía siempre un correo de prueba después de guardar cambios para validar conectividad y credenciales.',
        badge: 'SMTP Global',
        placement: 'center',
      },
    ],
  },
  MIGRATIONS: {
    id: 'superadmin:section:MIGRATIONS',
    title: 'Guía: Migraciones en Bucle',
    subtitle: 'Aplica actualizaciones de esquema y semillas a todos los colegios activos.',
    category: 'Operación',
    steps: [
      {
        id: 'sa-mig-main',
        selector: '[data-tour="main-content"]',
        title: 'Ejecución Controlada Multi-Tenant',
        description:
          'Ejecuta migraciones de esquema sobre todas las bases de datos de colegios y revisa el historial con conteo de éxitos, fallos y detalle de cada corrida.',
        badge: 'Migraciones',
        placement: 'center',
      },
      {
        id: 'sa-mig-table',
        selector: '[data-tour="datatable-container"]',
        title: 'Historial de Migraciones',
        description: 'Audita versiones aplicadas, fechas y resultados por tenant con exportación a Excel.',
        badge: 'Historial',
        placement: 'top',
        optional: true,
      },
    ],
  },
  AUDIT: {
    id: 'superadmin:section:AUDIT',
    title: 'Guía: Auditoría Maestra',
    subtitle: 'Trazabilidad inmutable de acciones administrativas en db_cincod.',
    category: 'Seguridad',
    steps: [
      {
        id: 'sa-aud-search',
        selector: '[data-tour="datatable-search"]',
        title: 'Buscar Eventos de Auditoría',
        description:
          'Filtra eventos por acción, actor SuperAdmin, colegio afectado o fecha para investigaciones y cumplimiento.',
        badge: 'Auditoría',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'sa-aud-export',
        selector: '[data-tour="datatable-actions"]',
        title: 'Exportar Bitácora Maestra',
        description: 'Descarga los registros filtrados a Excel (.xlsx) o imprime el reporte de auditoría.',
        badge: 'Exportar',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  TEAM: {
    id: 'superadmin:section:TEAM',
    title: 'Guía: Equipo SuperAdmin',
    subtitle: 'Gestiona cuentas Root, Operadores de Plataforma y Auditores de Soporte.',
    category: 'Gobierno',
    steps: [
      {
        id: 'sa-team-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Equipo Activo y Alta de Operadores',
        description:
          'Consulta los integrantes autorizados del equipo SuperAdmin y, si tienes rol ROOT_SUPER_ADMIN, crea nuevas cuentas con privilegios diferenciados (Operador o Auditor solo lectura).',
        badge: 'Equipo',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
};

export const SUPERADMIN_CATALOG_TOUR_IDS: string[] = [
  SUPERADMIN_GENERAL_TOUR.id,
  ...Object.values(SUPERADMIN_SECTION_TOURS).map((t) => t.id),
];

export function getSuperAdminSectionTour(
  section: string,
  hasSelectedTenant: boolean,
): HelpTourDefinition {
  if (section === 'TENANTS' && hasSelectedTenant) {
    return SUPERADMIN_SECTION_TOURS.TENANT_MANAGE;
  }
  return SUPERADMIN_SECTION_TOURS[section] ?? SUPERADMIN_GENERAL_TOUR;
}
