import type { HelpTourDefinition } from '../types';

/**
 * Recorridos interactivos para el Portal Docente (`/docente`).
 */

export const TEACHER_GENERAL_TOUR: HelpTourDefinition = {
  id: 'teacher:general-overview',
  title: 'Tour General del Portal Docente',
  subtitle: 'Recorre el menú docente, alertas en tiempo real, perfil y accesos rápidos.',
  category: 'Portal Docente',
  steps: [
    {
      id: 't-gen-sidebar',
      selector: '[data-tour="sidebar-nav"]',
      title: 'Menú Académico Docente',
      description:
        'Accede a tu Dashboard Docente, Planillas 5D por Periodo, Control de Asistencia, Planeaciones Docentes, Banco de Preguntas, Planillas PDF y Mi Perfil.',
      badge: 'Navegación',
      placement: 'right',
    },
    {
      id: 't-gen-notifications',
      selector: '[data-tour="topbar-notifications"]',
      title: 'Notificaciones en Tiempo Real',
      description:
        'Recibe avisos instantáneos cuando se abre un periodo de digitación, se revisa una planeación o se actualiza tu carga académica. Haz clic para ir directo al módulo.',
      badge: 'Alertas SSE',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 't-gen-profile',
      selector: '[data-tour="user-profile-chip"]',
      title: 'Tu Perfil, Contraseña y Firma Digital',
      description:
        'Actualiza tus datos de contacto, cambia tu contraseña de forma segura y gestiona tu firma digital para planillas y actas.',
      badge: 'Mi Cuenta',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 't-gen-help',
      selector: '[data-tour="topbar-help-button"]',
      title: 'Ayuda Contextual en Cada Vista',
      description:
        'Desde este botón puedes lanzar la guía específica del módulo que estés usando (Planillas, Asistencia, Planeaciones, etc.) en cualquier momento.',
      badge: 'Ayuda',
      placement: 'bottom',
    },
  ],
};

const TEACHER_SECTION_TOURS: Record<string, HelpTourDefinition> = {
  groups: {
    id: 'teacher:section:groups',
    title: 'Guía: Dashboard Docente',
    subtitle: 'Resumen de tu carga vigente, ventanas de digitación y accesos rápidos.',
    category: 'Dashboard Docente',
    steps: [
      {
        id: 't-groups-header',
        selector: '[data-tour="teacher-hero-kpis"]',
        title: 'Resumen de Carga Vigente y KPIs',
        description:
          'Consulta el año lectivo vigente, tus grupos a cargo, número de asignaturas, intensidad horaria semanal y direcciones de grupo, más accesos directos a Planillas 5D y Asistencia.',
        badge: 'Resumen',
        placement: 'bottom',
      },
      {
        id: 't-groups-calendar',
        selector: '[data-tour="teacher-calendar"]',
        title: 'Calendario de Periodos y Ventanas ABAC',
        description:
          'Revisa qué periodos están abiertos para digitar calificaciones y nivelaciones, así como las fechas límite antes del cierre automático.',
        tip: 'Al vencerse una ventana, la regla ABAC-02 cierra la edición docente automáticamente.',
        badge: 'Periodos',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 't-groups-homerooms',
        selector: '[data-tour="teacher-homerooms"]',
        title: 'Direcciones de Grupo Asignadas',
        description:
          'Si eres director de grupo, aquí tienes acceso directo en 1 clic a la toma de asistencia diaria y la lista imprimible en PDF de tus estudiantes.',
        badge: 'Dirección de Grupo',
        placement: 'top',
        optional: true,
      },
      {
        id: 't-groups-load',
        selector: '[data-tour="teacher-load-section"]',
        title: 'Mis Asignaturas y Planillas 5D',
        description:
          'Alterna entre vista Tabla/Excel (imprimible y exportable) o tarjetas Por Grupo, filtra por sede/grupo y abre en un clic la planilla de notas, asistencia o PDF de cada materia.',
        badge: 'Carga Académica',
        placement: 'top',
        optional: true,
      },
    ],
  },
  grades: {
    id: 'teacher:section:grades',
    title: 'Guía: Planillas 5D por Periodo',
    subtitle: 'Registra calificaciones, desempeños, nivelaciones y revisa consolidados.',
    category: 'Evaluación 5D',
    steps: [
      {
        id: 't-grades-intro',
        selector: '[data-tour="main-content"]',
        title: 'Planillas Adaptadas al SIEE del Colegio',
        description:
          'Selecciona el periodo, grupo y asignatura de tu carga (ABAC-01). La planilla muestra automáticamente el modelo del colegio (Parciales, Desempeños o Integral 5D) con cálculo automático de notas y desempeños.',
        tip: 'Recuerda guardar tus cambios antes de cambiar de grupo o periodo.',
        badge: 'Planillas 5D',
        placement: 'center',
      },
      {
        id: 't-grades-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Pestañas de Evaluación',
        description:
          'Alterna entre digitación de calificaciones/actividades, banco de desempeños, evaluaciones en línea y consolidado anual de tus grupos.',
        badge: 'Pestañas',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 't-grades-export',
        selector: '[data-tour="datatable-actions"]',
        title: 'Imprimir y Exportar Planilla',
        description:
          'Descarga tu planilla filtrada a Excel (.xlsx) o imprímela directamente para soporte académico.',
        badge: 'Exportar',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  attendance: {
    id: 'teacher:section:attendance',
    title: 'Guía: Control de Asistencia',
    subtitle: 'Toma asistencia diaria o por asignatura y revisa alertas tempranas.',
    category: 'Asistencia',
    steps: [
      {
        id: 't-att-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Toma de Lista, Historial y Resumen',
        description:
          'Alterna entre registrar asistencia del día/clase, consultar el historial para registrar excusas y revisar alertas tempranas SIMPADE.',
        tip: 'Las inasistencias se sincronizan automáticamente con los boletines del periodo.',
        badge: 'Asistencia',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 't-att-export',
        selector: '[data-tour="datatable-actions"]',
        title: 'Exportar e Imprimir Registros',
        description:
          'Puedes imprimir el control de asistencia o exportarlo a Excel (.xlsx) en cualquier momento.',
        badge: 'Exportar',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  lesson_plans: {
    id: 'teacher:section:lesson_plans',
    title: 'Guía: Planeaciones Docentes',
    subtitle: 'Redacta, guarda y radica tus planeaciones de clase por periodo.',
    category: 'Planeaciones',
    steps: [
      {
        id: 't-lp-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Directorio y Formulario de Planeación',
        description:
          'Consulta el estado de tus planeaciones (Borrador, En Revisión, Aprobada o Devuelta) en el directorio y crea o edita nuevas planeaciones en la pestaña de formulario.',
        tip: 'Cuando Coordinación aprueba o solicita ajustes recibirás una notificación en vivo en la campanita.',
        badge: 'Planeaciones',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 't-lp-search',
        selector: '[data-tour="datatable-search"]',
        title: 'Buscar Planeaciones',
        description: 'Filtra tus planeaciones por asignatura, grado, tema o estado.',
        badge: 'Búsqueda',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  question_bank: {
    id: 'teacher:section:question_bank',
    title: 'Guía: Banco de Preguntas',
    subtitle: 'Crea preguntas reutilizables para tus evaluaciones en línea.',
    category: 'Evaluaciones',
    steps: [
      {
        id: 't-qb-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Catálogo y Editor de Preguntas',
        description:
          'Organiza preguntas por asignatura, grado y dificultad en 7 formatos (selección única/múltiple, verdadero/falso, respuesta corta, emparejamiento, ordenamiento y ensayo) para usarlas en evaluaciones en línea.',
        badge: 'Banco de Preguntas',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 't-qb-search',
        selector: '[data-tour="datatable-search"]',
        title: 'Filtrar Preguntas',
        description: 'Busca rápidamente preguntas existentes por enunciado, tipo o asignatura.',
        badge: 'Búsqueda',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
  rosters: {
    id: 'teacher:section:rosters',
    title: 'Guía: Planillas y Listas PDF',
    subtitle: 'Genera listas oficiales de estudiantes, notas y asistencia en PDF.',
    category: 'Documentos PDF',
    steps: [
      {
        id: 't-rosters-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Generación de Planillas Oficiales',
        description:
          'Selecciona uno de tus grupos o asignaturas (filtrado por carga ABAC-01) para emitir Planillas de Notas, Planillas de Asistencia o Listas Oficiales de Estudiantes con encabezado institucional.',
        badge: 'Planillas PDF',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 't-rosters-note',
        title: 'Vista Previa y Descarga Directa',
        description:
          'Cada planilla se visualiza en el visor PDF integrado lista para imprimir o descargar con los nombres oficiales ordenados alfabéticamente.',
        badge: 'Impresión',
      },
    ],
  },
  profile: {
    id: 'teacher:section:profile',
    title: 'Guía: Mi Perfil y Firma Digital',
    subtitle: 'Gestiona tu foto, datos personales, contraseña y firma PNG.',
    category: 'Mi Cuenta',
    steps: [
      {
        id: 't-prof-tabs',
        selector: '[data-tour="form-tabs"]',
        title: 'Perfil, Contraseña y Firma Digital',
        description:
          'Usa las pestañas superiores para actualizar tus datos y foto, cambiar tu contraseña de acceso o registrar tu firma digital para planillas y boletines (si la institución habilitó autogestión).',
        badge: 'Mi Cuenta',
        placement: 'bottom',
        optional: true,
      },
    ],
  },
};

export const TEACHER_CATALOG_TOUR_IDS: string[] = [
  TEACHER_GENERAL_TOUR.id,
  ...Object.values(TEACHER_SECTION_TOURS).map((t) => t.id),
];

export function getTeacherSectionTour(section: string): HelpTourDefinition {
  return TEACHER_SECTION_TOURS[section] ?? TEACHER_GENERAL_TOUR;
}
