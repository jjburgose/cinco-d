import type { HelpTourDefinition } from '../types';

/**
 * Recorridos interactivos para el Portal Estudiante / Familias (`/familia`).
 */

export function buildFamilyGeneralTour(isStudent: boolean): HelpTourDefinition {
  return {
    id: isStudent ? 'family:general:student' : 'family:general:guardian',
    title: isStudent ? 'Tour General del Portal Estudiante' : 'Tour General del Portal Familias',
    subtitle: isStudent
      ? 'Conoce dónde consultar tus actividades, evaluaciones en línea y boletines.'
      : 'Aprende a navegar por el seguimiento académico, alertas y perfil familiar.',
    category: isStudent ? 'Portal Estudiante' : 'Portal Familias',
    steps: [
      {
        id: 'fam-gen-sidebar',
        selector: '[data-tour="sidebar-nav"]',
        title: isStudent ? 'Tu Menú de Estudiante' : 'Menú de Seguimiento Familiar',
        description: isStudent
          ? 'Aquí encuentras tu Dashboard, Actividades y Evaluaciones en Línea, Boletines con QR y Mi Perfil.'
          : 'Desde este menú accedes al Dashboard Familiar, Actividades y Evaluaciones, Boletines con QR y tu perfil de acudiente.',
        badge: 'Navegación',
        placement: 'right',
      },
      {
        id: 'fam-gen-notifications',
        selector: '[data-tour="topbar-notifications"]',
        title: 'Avisos y Alertas en Vivo',
        description:
          'Recibe notificaciones del colegio sobre nuevas evaluaciones, actividades, cierres de periodo y comunicaciones importantes.',
        badge: 'Notificaciones',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'fam-gen-profile',
        selector: '[data-tour="user-profile-chip"]',
        title: 'Tu Cuenta y Contraseña',
        description:
          'Actualiza tu información de contacto, cambia tu contraseña o cierra sesión de forma segura.',
        badge: 'Mi Cuenta',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'fam-gen-help',
        selector: '[data-tour="topbar-help-button"]',
        title: 'Ayuda Siempre Disponible',
        description:
          'Pulsa este botón en cualquier sección para ver la guía paso a paso de la vista actual.',
        badge: 'Ayuda',
        placement: 'bottom',
      },
    ],
  };
}

export function getFamilySectionTour(
  section: string,
  isStudent: boolean,
): HelpTourDefinition {
  if (section === 'dashboard') {
    return {
      id: 'family:section:dashboard',
      title: isStudent ? 'Guía: Mi Dashboard' : 'Guía: Dashboard Familiar',
      subtitle: 'Resumen de accesos rápidos y estado del seguimiento escolar.',
      category: 'Inicio',
      steps: [
        {
          id: 'fam-dash-main',
          selector: '[data-tour="main-content"]',
          title: isStudent ? 'Bienvenido a tu Portal Estudiante 5D' : 'Bienvenido al Portal Familias 5D',
          description: isStudent
            ? 'Desde este panel puedes acceder rápidamente a tus actividades escolares, evaluaciones en línea con calificación automática y consulta de boletines.'
            : 'Desde aquí supervisas el acompañamiento escolar de los estudiantes vinculados a tu cuenta con privacidad protegida (ABAC Familiar).',
          badge: 'Bienvenida',
          placement: 'center',
        },
        {
          id: 'fam-dash-sidebar',
          selector: '[data-tour="sidebar-nav"]',
          title: 'Acceso Directo a Módulos',
          description:
            'Usa el menú izquierdo para ingresar a Actividades y Evaluaciones o consultar tu perfil.',
          badge: 'Menú',
          placement: 'right',
        },
      ],
    };
  }

  if (section === 'activities') {
    return {
      id: 'family:section:activities',
      title: 'Guía: Actividades y Evaluaciones en Línea',
      subtitle: 'Consulta tareas, envía entregas digitales y presenta evaluaciones.',
      category: 'Académico',
      steps: [
        {
          id: 'fam-act-tabs',
          selector: '[data-tour="form-tabs"]',
          title: 'Actividades, Entregas y Evaluaciones',
          description:
            'Alterna entre las actividades asignadas por tus docentes (con opción de entrega digital de archivos) y las evaluaciones en línea disponibles por asignatura.',
          tip: 'Las evaluaciones en línea controlan el tiempo límite (con tiempo extra automático si aplica ajuste PIAR) y sincronizan tu nota con la planilla 5D.',
          badge: 'Actividades',
          placement: 'bottom',
          optional: true,
        },
        {
          id: 'fam-act-main',
          selector: '[data-tour="main-content"]',
          title: 'Seguimiento de Calificaciones y Retroalimentación',
          description:
            'Revisa fechas límite, estado de entrega, calificación obtenida y comentarios de cada docente en tiempo real.',
          badge: 'Seguimiento',
          placement: 'center',
        },
      ],
    };
  }

  if (section === 'reports') {
    return {
      id: 'family:section:reports',
      title: 'Guía: Boletines y Certificados QR',
      subtitle: 'Espacio destinado a la descarga de boletines y certificados firmados.',
      category: 'Boletines',
      steps: [
        {
          id: 'fam-rep-main',
          selector: '[data-tour="family-reports-card"]',
          title: 'Boletines y Certificados Oficiales',
          description:
            'En esta sección se habilitará la descarga directa de boletines por periodo, informe anual y certificados con código QR verificable públicamente.',
          tip: 'Cualquier documento emitido con QR puede validarse ya mismo desde el enlace "Verificar Documento QR" del portal público.',
          badge: 'Boletines QR',
          placement: 'bottom',
        },
      ],
    };
  }

  if (section === 'profile') {
    return {
      id: 'family:section:profile',
      title: 'Guía: Mi Perfil y Contraseña',
      subtitle: 'Mantén actualizados tus datos de contacto y contraseña.',
      category: 'Mi Cuenta',
      steps: [
        {
          id: 'fam-prof-tabs',
          selector: '[data-tour="form-tabs"]',
          title: 'Actualización de Perfil y Seguridad',
          description:
            'Usa las pestañas para editar tu foto y datos personales o actualizar tu contraseña de acceso.',
          badge: 'Mi Cuenta',
          placement: 'bottom',
          optional: true,
        },
      ],
    };
  }

  return buildFamilyGeneralTour(isStudent);
}

export function getFamilyCatalogTourIds(isStudent: boolean): string[] {
  return [
    isStudent ? 'family:general:student' : 'family:general:guardian',
    'family:section:dashboard',
    'family:section:activities',
    'family:section:reports',
    'family:section:profile',
  ];
}
