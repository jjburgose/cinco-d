import type { HelpTourDefinition, HelpTourStep } from '../types';

/**
 * Catálogo completo de recorridos interactivos para el Panel Administrativo (`/admin`).
 * Incluye:
 * - Tour General del Panel (navegación, pestañas keep-alive, alertas SSE, cambio de rol y perfil).
 * - Tour contextual dedicado para CADA una de las secciones/módulos de `/admin`.
 */

export const ADMIN_GENERAL_TOUR: HelpTourDefinition = {
  id: 'admin:general-overview',
  title: 'Tour General del Panel Administrativo',
  subtitle: 'Aprende a moverte por el menú acordeón, pestañas simultáneas, alertas y roles.',
  category: 'Navegación 5D',
  steps: [
    {
      id: 'admin-gen-brand',
      selector: '[data-tour="sidebar-brand"]',
      title: 'Identidad del Colegio y Menú Plegable',
      description:
        'Aquí se muestra el escudo y nombre oficial del colegio. En escritorio puedes ocultar el menú lateral con el botón de flecha para ganar espacio en planillas y tablas anchas.',
      badge: 'Espacio de Trabajo',
      placement: 'right',
      preferActivePanel: false,
    },
    {
      id: 'admin-gen-sidebar',
      selector: '[data-tour="sidebar-nav"]',
      title: 'Menú Vertical por Categorías Operativas',
      description:
        'Los módulos se organizan en grupos acordeón según su flujo real: Dashboard, Configuración, Año Lectivo, Inscripción y Matrícula, Gestión Académica 5D, Informes, Portal Público Web y Seguridad.',
      tip: 'Los números en las insignias indican tareas pendientes (solicitudes de registro, PQRS abiertas o sedes activas).',
      badge: 'Menú Lateral',
      placement: 'right',
      preferActivePanel: false,
    },
    {
      id: 'admin-gen-tabs',
      selector: '[data-tour="workspace-tabs"]',
      title: 'Barra Multi-Pestaña sin Perder Avance',
      description:
        'Cada módulo que abres aparece como una pestaña (hasta 10 simultáneas). Puedes cambiar entre módulos sin perder filtros, formularios en diligenciamiento ni búsquedas, y cerrar pestañas con × o clic central.',
      tip: 'La pestaña Inicio permanece fijada para regresar al Dashboard en un clic.',
      badge: 'Productividad',
      placement: 'bottom',
      optional: true,
      preferActivePanel: false,
    },
    {
      id: 'admin-gen-notifications',
      selector: '[data-tour="topbar-notifications"]',
      title: 'Alertas en Tiempo Real (SSE)',
      description:
        'La campanita recibe notificaciones instantáneas del sistema (PQRS, solicitudes de registro, cierres de periodos, planeaciones o alertas SIMPADE). Hacer clic te lleva directo al módulo correspondiente.',
      badge: 'Notificaciones',
      placement: 'bottom',
      optional: true,
      preferActivePanel: false,
    },
    {
      id: 'admin-gen-role-switcher',
      selector: '[data-tour="role-switcher"]',
      title: 'Vista Previa de Roles Auditada',
      description:
        'Como Administrador puedes previsualizar exactamente cómo ven la plataforma un Docente, Coordinador, Secretaría, Estudiante o Acudiente y volver a tu sesión principal con un clic.',
      badge: 'Roles',
      placement: 'bottom',
      optional: true,
      preferActivePanel: false,
    },
    {
      id: 'admin-gen-profile',
      selector: '[data-tour="user-profile-chip"]',
      title: 'Tu Perfil, Contraseña y Firma Digital',
      description:
        'Desde este menú accedes a tus datos personales, cambio seguro de contraseña, tu firma digital (si aplica) y cierre de sesión.',
      badge: 'Mi Cuenta',
      placement: 'bottom',
      optional: true,
      preferActivePanel: false,
    },
    {
      id: 'admin-gen-help',
      selector: '[data-tour="topbar-help-button"]',
      title: 'Guía Contextual en Cada Módulo',
      description:
        'En cualquier sección que abras, pulsa este botón de Ayuda para iniciar el recorrido específico de ese módulo o repetir este tour general.',
      badge: 'Ayuda 5D',
      placement: 'bottom',
      preferActivePanel: false,
    },
  ],
};

interface SectionTourBlueprint {
  title: string;
  subtitle: string;
  category: string;
  intro: string;
  introTip?: string;
  tabsDesc?: string;
  tabsTip?: string;
  searchDesc?: string;
  exportDesc?: string;
  extraSteps?: HelpTourStep[];
}

function buildModuleTour(sectionKey: string, bp: SectionTourBlueprint): HelpTourDefinition {
  const steps: HelpTourStep[] = [
    {
      id: `${sectionKey}-intro`,
      selector: ['[data-tour-active-panel="true"] h1', '[data-tour-active-panel="true"]'],
      title: bp.title,
      description: bp.intro,
      tip: bp.introTip,
      badge: bp.category,
      placement: 'bottom',
    },
  ];

  if (bp.tabsDesc) {
    steps.push({
      id: `${sectionKey}-tabs`,
      selector: '[data-tour="form-tabs"]',
      title: 'Pestañas de Trabajo del Módulo',
      description: bp.tabsDesc,
      tip: bp.tabsTip,
      badge: 'Pestañas',
      placement: 'bottom',
      optional: true,
    });
  }

  if (bp.extraSteps?.length) {
    steps.push(...bp.extraSteps);
  }

  if (bp.searchDesc) {
    steps.push({
      id: `${sectionKey}-search`,
      selector: '[data-tour="datatable-search"]',
      title: 'Búsqueda y Filtrado en Vivo',
      description: bp.searchDesc,
      badge: 'Búsqueda',
      placement: 'bottom',
      optional: true,
    });
  }

  if (bp.exportDesc) {
    steps.push({
      id: `${sectionKey}-export`,
      selector: '[data-tour="datatable-actions"]',
      title: 'Impresión y Exportación a Excel (.xlsx)',
      description: bp.exportDesc,
      tip: 'Tanto Imprimir como Exportar Excel respetan exactamente los filtros y la búsqueda activa.',
      badge: 'Exportar',
      placement: 'bottom',
      optional: true,
    });
  }

  return {
    id: `admin:section:${sectionKey}`,
    title: bp.title,
    subtitle: bp.subtitle,
    category: bp.category,
    steps,
  };
}

const DASHBOARD_TOUR: HelpTourDefinition = {
  id: 'admin:section:DASHBOARD',
  title: 'Guía: Panel Ejecutivo',
  subtitle: 'Interpreta los filtros por año/sede, KPIs, admisiones, salud SIMAT y sedes.',
  category: 'Dashboard',
  steps: [
    {
      id: 'dash-header',
      selector: '[data-tour="dashboard-header"]',
      title: 'Cabecera Ejecutiva y Filtros Globales',
      description:
        'Filtra todos los indicadores por Año Lectivo y Sede Educativa, verifica el estado del año (Inscripción, Vigente o Finalizado) y usa los accesos rápidos para matricular o actualizar datos.',
      badge: 'Dashboard',
      placement: 'bottom',
    },
    {
      id: 'dash-admissions',
      selector: '[data-tour="dashboard-admissions"]',
      title: 'Pulso de Inscripciones y Convocatoria Web',
      description:
        'Visualiza en tiempo real el estado de la ventana de inscripciones web, solicitudes pendientes, tasa de conversión de inscritos a matriculados y alertas de requisitos o acudientes.',
      badge: 'Admisiones',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 'dash-kpis',
      selector: '[data-tour="dashboard-kpis"]',
      title: 'Tarjetas KPI Clicables',
      description:
        'Cada tarjeta resume un indicador clave (Matrícula Activa, Cupos, Docentes, Retiros, Inclusión PIAR y Riesgo SIMPADE). Haz clic sobre cualquiera para abrir directamente el módulo relacionado.',
      badge: 'Indicadores',
      placement: 'top',
      optional: true,
    },
    {
      id: 'dash-charts',
      selector: '[data-tour="dashboard-charts"]',
      title: 'Ocupación por Nivel y Semáforo SIMPADE',
      description:
        'Compara la matrícula real frente a la capacidad de cupos por nivel educativo y monitorea el riesgo preventivo de deserción escolar SIMPADE.',
      badge: 'Analítica',
      placement: 'top',
      optional: true,
    },
    {
      id: 'dash-health',
      selector: '[data-tour="dashboard-health"]',
      title: 'Salud SIMAT y Movimientos Recientes',
      description:
        'Detecta fichas SIMAT incompletas, grupos cerca del 100% de cupo, materias sin docente asignado y los últimos movimientos de matrícula o alertas de riesgo alto.',
      badge: 'Calidad de Datos',
      placement: 'top',
      optional: true,
    },
    {
      id: 'dash-campuses',
      selector: '[data-tour="dashboard-campuses"]',
      title: 'Consolidado Ejecutivo por Sede',
      description:
        'Tabla lista para Rectoría y Consejo Directivo con búsqueda en vivo, vista de impresión institucional y descarga directa a Excel (.xlsx).',
      badge: 'Reporte Sedes',
      placement: 'top',
      optional: true,
    },
  ],
};

const SECTION_BLUEPRINTS: Record<string, SectionTourBlueprint> = {
  CONFIG_SUMMARY: {
    title: 'Guía: Resumen de Configuración',
    subtitle: 'Diagnóstico integral del estado de parametrización del colegio.',
    category: 'Configuración',
    intro:
      'Este tablero consolida en una sola vista el estado de configuración del colegio: identidad institucional, sedes, estructura académica, reglas SIEE, firmas, correo SMTP y portal web.',
    introTip: 'Usa los botones de acceso directo de cada tarjeta para completar cualquier parámetro pendiente.',
    tabsDesc: 'Cambia entre las pestañas o bloques para inspeccionar cada frente de parametrización.',
  },
  INSTITUTION: {
    title: 'Guía: Datos de la Institución',
    subtitle: 'Identificación legal, directivos vinculados y escudos oficiales.',
    category: 'Configuración',
    intro:
      'Aquí administras la fuente única de verdad legal del colegio: nombre oficial, DANE, NIT, resolución, calendario, zona horaria, autoridades y escudos usados en el portal, boletines y certificados PDF.',
    tabsDesc:
      'Organiza los datos en pestañas: Datos Generales (DANE/NIT/calendario), Directivos y Gobierno (vinculación con Rector y Secretaría) y Escudos Institucionales (principal y secundario).',
    tabsTip: 'Si algún campo tiene error, verás un punto rojo sobre la pestaña que debes corregir.',
  },
  CONFIG_SIGNATURES: {
    title: 'Guía: Firmas y Autoridades',
    subtitle: 'Gestiona firmas digitales de directivos, docentes y firmantes autorizados.',
    category: 'Configuración',
    intro:
      'Centraliza las firmas PNG oficiales que se incrustan automáticamente en boletines, fichas de matrícula y certificados PDF según las reglas de cada plantilla.',
    tabsDesc:
      'Alterna entre el directorio de firmas del personal, firmantes adicionales (custom signatories) y la configuración de autogestión.',
    tabsTip: 'Al capturar una firma puedes subir archivo, limpiar fondo blanco automáticamente o dibujar con trazo táctil.',
    searchDesc: 'Busca por nombre, correo o cargo del funcionario.',
    exportDesc: 'Imprime o exporta a Excel el inventario de firmas registradas.',
  },
  CAMPUSES: {
    title: 'Guía: Sedes Educativas',
    subtitle: 'Administra la sede principal y las sedes anexas del colegio.',
    category: 'Configuración',
    intro:
      'Registra y gestiona todas las sedes físicas del establecimiento (código DANE de sede, zona urbana/rural, dirección, contacto y coordinador). La sede principal alimenta automáticamente el pie de página público.',
    tabsDesc:
      'Usa "Directorio" para consultar o editar sedes y la pestaña "Registrar / Editar" para crear o actualizar una sede con validación campo por campo.',
    searchDesc: 'Filtra sedes por código, nombre, municipio o zona.',
    exportDesc: 'Exporta el listado oficial de sedes a Excel (.xlsx) o genera una vista imprimible.',
  },
  ACADEMIC_SHIFTS: {
    title: 'Guía: Jornadas Académicas',
    subtitle: 'Configura jornadas con ordenamiento canónico SIMAT.',
    category: 'Estructura',
    intro:
      'Define las jornadas que ofrece el colegio (Única, Mañana, Tarde, Nocturna, Fin de Semana) respetando el código oficial SIMAT para los reportes y selectores en cascada.',
    tabsDesc: 'Alterna entre el listado de jornadas activas y el formulario de creación/edición.',
    searchDesc: 'Busca jornadas por nombre o código SIMAT.',
    exportDesc: 'Imprime o descarga el catálogo de jornadas en Excel.',
  },
  ACADEMIC_GRADES: {
    title: 'Guía: Grados y CLEI',
    subtitle: 'Configura niveles educativos (Preescolar a Media y CLEI).',
    category: 'Estructura',
    intro:
      'Administra los grados escolares desde Preescolar hasta Media y ciclos CLEI, asociando su código SIMAT y nivel educativo (usado por boletines cualitativos, requisitos de matrícula y promoción).',
    tabsDesc: 'Usa las pestañas para consultar el catálogo de grados o registrar/modificar uno.',
    tabsTip: 'El orden de grados en toda la plataforma sigue automáticamente el código numérico SIMAT.',
    searchDesc: 'Filtra por grado, nivel educativo o código SIMAT.',
    exportDesc: 'Exporta la tabla de grados a Excel o envíala a impresión.',
  },
  ACADEMIC_GROUP_CATALOG: {
    title: 'Guía: Catálogo Maestro de Grupos',
    subtitle: 'Códigos estándar de grupos (01, 02, A, B...) reutilizables por año.',
    category: 'Estructura',
    intro:
      'Define la nomenclatura base de grupos de tu institución (01, 02, 03...). Al renombrar un elemento aquí, se actualiza de manera consistente en los grupos vinculados.',
    tabsDesc: 'Alterna entre el listado del catálogo y el formulario de creación/edición.',
    searchDesc: 'Busca por código SIMAT o nombre opcional del grupo.',
    exportDesc: 'Imprime o exporta el catálogo de grupos.',
  },
  ENROLLMENT_REQUIREMENTS: {
    title: 'Guía: Requisitos de Matrícula',
    subtitle: 'Documentos exigidos por nivel educativo y visibilidad en portal público.',
    category: 'Configuración',
    intro:
      'Define qué documentos debe entregar el estudiante según su nivel educativo. Los requisitos activos se verifican en cada matrícula y pueden mostrarse automáticamente en la página principal del colegio.',
    introTip: 'Desactivar un requisito apaga automáticamente su publicación en la página principal.',
    tabsDesc: 'Alterna entre la lista de requisitos por nivel y el formulario para registrar o editar.',
    searchDesc: 'Busca requisitos por descripción o nivel educativo.',
    exportDesc: 'Exporta a Excel o imprime la lista de verificación documental.',
  },
  ACADEMIC_AREAS: {
    title: 'Guía: Áreas Académicas',
    subtitle: 'Organiza las áreas fundamentales y optativas del plan de estudios.',
    category: 'Currículo',
    intro:
      'Crea las áreas obligatorias y optativas conforme a la Ley 115 y al PEI. Las áreas agrupan asignaturas y participan en las reglas de promoción y consolidados 5D.',
    tabsDesc: 'Cambia entre el directorio de áreas y el formulario de creación o edición.',
    searchDesc: 'Filtra áreas por código o nombre.',
    exportDesc: 'Descarga o imprime el catálogo de áreas académicas.',
  },
  ACADEMIC_SUBJECTS: {
    title: 'Guía: Asignaturas',
    subtitle: 'Catálogo de materias vinculadas a cada área académica.',
    category: 'Currículo',
    intro:
      'Registra cada asignatura del plan de estudios vinculándola a su área académica correspondiente. Posteriormente las asignarás por grado en la Malla Curricular.',
    tabsDesc: 'Usa el directorio para consultar asignaturas y la pestaña de formulario para agregar o editar.',
    searchDesc: 'Busca asignaturas por nombre, código o área.',
    exportDesc: 'Imprime o exporta el listado de asignaturas a Excel.',
  },
  ACADEMIC_CURRICULUM: {
    title: 'Guía: Malla Curricular',
    subtitle: 'Define intensidad horaria, pesos y asignaturas por grado y año lectivo.',
    category: 'Currículo',
    intro:
      'Configura qué asignaturas se dictan en cada grado durante un año lectivo, su intensidad horaria semanal y su peso porcentual dentro del área. También puedes clonar la malla de un año anterior.',
    tabsDesc: 'Navega entre las vistas de consulta, registro y clonación de malla curricular.',
    tabsTip: 'Una malla completa es el insumo directo del tablero de Carga Académica y las planillas 5D.',
    searchDesc: 'Filtra por grado, área o asignatura.',
    exportDesc: 'Imprime o exporta la malla curricular a Excel (.xlsx).',
  },
  CONFIG_REPORTS: {
    title: 'Guía: Configuración de Informes',
    subtitle: 'Activa informes habilitados por tu plan y personaliza su descripción.',
    category: 'Configuración',
    intro:
      'Controla qué informes del catálogo de la plataforma aparecen en el menú Informes del colegio y redacta una descripción institucional complementaria visible al generarlos.',
    searchDesc: 'Filtra los informes por código, nombre o módulo asociado.',
    exportDesc: 'Exporta el inventario de informes habilitados del colegio.',
  },
  GRADING_SCALE: {
    title: 'Guía: Escala y Reglas SIEE (Motor 5D)',
    subtitle: 'Parametriza escala numérica, desempeños, componentes, niveles y redondeo.',
    category: 'Evaluación 5D',
    intro:
      'Configura el Sistema Institucional de Evaluación (SIEE / Decreto 1290): rango de notas, nota mínima aprobatoria, modo de redondeo, niveles de desempeño (Superior, Alto, Básico, Bajo), componentes ponderados y reglas cualitativas/PIAR por nivel.',
    tabsDesc:
      'Explora las pestañas para ajustar la Escala SIEE, Niveles de Desempeño sin solapamiento, Componentes en cascada y Configuración por Nivel Educativo (Preescolar cualitativo / PIAR).',
    tabsTip: 'La suma de pesos de componentes en un mismo alcance nunca puede superar el 100%.',
  },
  GLOBAL_SETTINGS: {
    title: 'Guía: Configuración Global',
    subtitle: 'Variables operativas de matrículas, promoción, asistencia, 5D e informes.',
    category: 'Configuración',
    intro:
      'Personaliza el comportamiento operativo de la plataforma: control de sobrecupo en grupos, obligatoriedad de acudiente principal, 6 reglas de Promoción y Reprobación, umbrales de alertas de asistencia SIMPADE, prefijos de códigos y paginación de informes.',
    tabsDesc:
      'Usa las pestañas temáticas (Matrículas, Promoción, Evaluación 5D, Asistencia, Informes y Códigos) para ajustar cada regla sin mezclar conceptos.',
  },
  CONFIG_SMTP: {
    title: 'Guía: Correo SMTP del Colegio',
    subtitle: 'Configura servidor propio o utiliza el respaldo global cifrado de plataforma.',
    category: 'Configuración',
    intro:
      'Administra el envío de correos institucionales (códigos OTP, inscripciones, notificaciones y PQRS). Puedes usar el SMTP propio del colegio (credenciales cifradas con AES-256-GCM o Google OAuth 2.0) o heredar el correo global de CINCO D.',
    tabsDesc: 'Cambia entre la configuración de conexión, pruebas de envío y estado del servicio.',
    tabsTip: 'Usa el botón de correo de prueba para verificar la entrega antes de abrir inscripciones web.',
  },
  ACADEMIC_YEARS: {
    title: 'Guía: Años Lectivos y Ciclo de Vida',
    subtitle: 'Administra años en estado Inscripción, Vigente y Finalizado.',
    category: 'Año Lectivo',
    intro:
      'Controla el ciclo de vida anual del colegio. Cada año puede estar en INSCRIPCIÓN (admisiones del año entrante), VIGENTE (operación académica activa) o FINALIZADO (solo lectura histórica).',
    introTip: 'Al abrir un nuevo año puedes clonar automáticamente grupos activos, directores, periodos y coordinadores.',
    tabsDesc: 'Alterna entre el historial de años lectivos y la apertura o edición de un año.',
    searchDesc: 'Busca años por código o nombre.',
    exportDesc: 'Exporta el histórico de años lectivos.',
  },
  ACADEMIC_GROUPS: {
    title: 'Guía: Grupos y Cupos',
    subtitle: 'Crea oferta masiva por sede/jornada/grado y gestiona cupos transaccionales.',
    category: 'Año Lectivo',
    intro:
      'Administra los grupos activos de cada año lectivo (Sede → Jornada → Grado → Grupo), su capacidad máxima y director de grupo. Permite generación masiva, clonación anual y borrado masivo protegido.',
    introTip: 'El sistema impide eliminar grupos que ya tengan estudiantes, asistencias o cargas docentes activas.',
    tabsDesc:
      'Alterna entre el listado con selección múltiple, la creación individual y el planificador masivo de grupos.',
    searchDesc: 'Busca rápidamente por código, grado, sede, jornada o director.',
    exportDesc: 'Imprime o descarga a Excel la oferta de grupos y ocupación de cupos.',
  },
  ACADEMIC_PUBLIC_ADMISSIONS: {
    title: 'Guía: Inscripciones Web',
    subtitle: 'Abre o programa la ventana pública de inscripciones y sus textos.',
    category: 'Año Lectivo',
    intro:
      'Configura las fechas de apertura y cierre de inscripciones en línea, mensajes de bienvenida o cierre, verificación por correo OTP, visualización de cupos y términos de Habeas Data.',
    tabsDesc: 'Usa las pestañas para ajustar el calendario de convocatoria, reglas de acceso y textos legales.',
  },
  GRADING_PERIODS: {
    title: 'Guía: Periodos y Ventanas ABAC',
    subtitle: 'Genera periodos académicos y controla las fechas de digitación docente.',
    category: 'Año Lectivo',
    intro:
      'Define los periodos del año lectivo (1, 2, 3, 4...), su ponderación y sus ventanas temporales de digitación y nivelación. Cuando una ventana se cierra, la regla ABAC-02/ABAC-03 protege las notas automáticamente.',
    introTip: 'Al abrir un periodo los docentes reciben alerta SSE; al cerrarlo se bloquean las planillas y se recalculan las definitivas.',
    tabsDesc: 'Alterna entre el listado de periodos, el formulario manual y la generación automática.',
    searchDesc: 'Filtra periodos por año o estado.',
    exportDesc: 'Exporta el calendario de periodos académicos.',
  },
  ACADEMIC_ASSIGNMENTS: {
    title: 'Guía: Carga Académica (Tablero Visual)',
    subtitle: 'Asigna docentes a materias y direcciones de grupo por lote.',
    category: 'Año Lectivo',
    intro:
      'Selecciona el Año Lectivo y un Docente para asignar o reasignar asignaturas de la Malla Curricular y direcciones de grupo en una grilla visual. Los cambios se marcan por color antes de guardar en lote.',
    introTip: 'Verde = nueva asignación · Ámbar = cambio de docente · Rojo = retirar asignación. Todas las notas previas se preservan.',
    tabsDesc: 'Alterna entre el tablero visual de asignación rápida y el directorio tabular de cargas.',
    searchDesc: 'Filtra por asignatura, grupo o docente.',
    exportDesc: 'Imprime o exporta a Excel la distribución de carga académica.',
  },
  ACADEMIC_COORDINATORS: {
    title: 'Guía: Coordinadores por Grupo (ABAC-09)',
    subtitle: 'Asigna coordinadores Académicos, de Convivencia o Generales por año.',
    category: 'Año Lectivo',
    intro:
      'Vincula coordinadores a grupos específicos de un año lectivo. Al asignar grupos a un coordinador, la política ABAC-09 enfoca sus vistas y sus firmas dinámicas en boletines a los grupos bajo su responsabilidad.',
    tabsDesc: 'Usa el tablero de asignación por lote, la clonación desde otro año o el resumen tabular.',
    searchDesc: 'Filtra grupos o coordinadores asignados.',
    exportDesc: 'Imprime o exporta a Excel el cuadro de coordinadores por grupo.',
  },
  ENROLLMENT_INSCRIPTIONS: {
    title: 'Guía: Bandeja de Inscripciones',
    subtitle: 'Gestiona inscritos web/internos, requisitos, matrícula en 1 clic y lote.',
    category: 'Admisiones',
    intro:
      'Centraliza las solicitudes de inscripción en línea y los registros internos (estado INSCRITO sin descontar cupo definitivo). Permite matricular en 1 clic reversible, formalizar paso a paso, verificar requisitos o cancelar.',
    tabsDesc:
      'Navega entre Bandeja de Inscritos, Nueva Inscripción (3 pasos), Solicitudes Web por revisar y Matrícula Masiva.',
    tabsTip: 'Usa el filtro "Pendientes de requisitos" para identificar rápidamente documentación faltante.',
    searchDesc: 'Busca aspirantes por documento, nombre, radicado o grupo.',
    exportDesc: 'Imprime o exporta a Excel la lista filtrada de inscritos.',
  },
  ENROLLMENT_MATRICULAS: {
    title: 'Guía: Matrículas y Novedades',
    subtitle: 'Directorio de matrículas activas, matrícula express, traslados y retiros.',
    category: 'Matrículas',
    intro:
      'Gestiona el directorio oficial de matrículas con control transaccional de cupos, Matrícula Express en 1 paso, verificación de requisitos, ficha de matrícula PDF, traslados de grupo y retiros SIMPADE.',
    tabsDesc: 'Alterna entre el Directorio de Matrículas y la pestaña de Matrícula Express / Formalización.',
    tabsTip: 'En años FINALIZADOS el módulo opera automáticamente en modo solo lectura histórica.',
    searchDesc: 'Busca estudiantes por documento, código MAT-, nombre o grupo.',
    exportDesc: 'Imprime listados oficiales o exporta la sábana de matrículas a Excel (.xlsx).',
  },
  ENROLLMENT_TRANSFERS: {
    title: 'Guía: Traslados y Notas por Periodo',
    subtitle: 'Registra notas externas de estudiantes trasladados y exclusiones por periodo.',
    category: 'Matrículas',
    intro:
      'Permite administrar estudiantes que ingresan a mitad de año o cambian de sede/grupo, homologando calificaciones de periodos previos o excluyendo periodos específicos del promedio anual según las reglas del colegio.',
    tabsDesc: 'Usa las pestañas o selectores para buscar al estudiante y gestionar sus periodos.',
    searchDesc: 'Filtra estudiantes trasladados por documento, nombre o grupo.',
    exportDesc: 'Exporta el registro de traslados y homologaciones.',
  },
  ENROLLMENT_PROMOTION: {
    title: 'Guía: Promoción y Reprobación',
    subtitle: 'Ejecuta el cierre académico masivo del año vigente hacia el año siguiente.',
    category: 'Matrículas',
    intro:
      'Evalúa automáticamente a cada estudiante del año VIGENTE según las reglas de promoción configuradas en Configuración Global, clasifica en PROMOVIDO, REPROBADO o GRADUADO y genera sus inscripciones en el año destino en estado INSCRIPCIÓN.',
    introTip: 'Requiere un año origen VIGENTE y un año destino abierto en estado INSCRIPCIÓN.',
    searchDesc: 'Filtra candidatos por estudiante, grupo o resultado sugerido.',
    exportDesc: 'Imprime o descarga a Excel el acta preliminar o definitiva de promoción.',
  },
  ENROLLMENT_STUDENTS: {
    title: 'Guía: Directorio de Estudiantes (SIMAT)',
    subtitle: 'Ficha integral del estudiante, inclusión Decreto 1421 y perfil SIMPADE.',
    category: 'Estudiantes',
    intro:
      'Administra la hoja de vida completa de cada estudiante: identificación, ubicación, salud/EPS, variables SIMAT, caracterización de inclusión/PIAR (Decreto 1421), perfil preventivo cifrado y acudientes vinculados.',
    tabsDesc: 'Alterna entre el directorio general de estudiantes y la pestaña de ficha completa de registro o edición.',
    searchDesc: 'Busca estudiantes por documento, apellidos, nombres o correo.',
    exportDesc: 'Exporta la base de estudiantes filtrada a Excel o imprime el directorio.',
  },
  ENROLLMENT_GUARDIANS: {
    title: 'Guía: Directorio de Acudientes',
    subtitle: 'Gestiona padres y acudientes principales vinculados a estudiantes.',
    category: 'Estudiantes',
    intro:
      'Consulta y actualiza la información de contacto de padres de familia y acudientes legales. Cada estudiante mantiene un único acudiente principal para comunicaciones oficiales y firmas en fichas.',
    tabsDesc: 'Cambia entre el directorio de acudientes y el formulario de creación/edición.',
    searchDesc: 'Busca acudientes por documento, nombre, teléfono o correo.',
    exportDesc: 'Exporta o imprime el directorio de acudientes.',
  },
  ENROLLMENT_CAUSES: {
    title: 'Guía: Causales de Retiro (SIMPADE)',
    subtitle: 'Catálogo oficial de motivos de retiro para seguimiento de deserción.',
    category: 'Matrículas',
    intro:
      'Administra las causales codificadas SIMPADE que se seleccionan al registrar el retiro de un estudiante, alimentando las estadísticas preventivas del Dashboard Ejecutivo.',
    tabsDesc: 'Alterna entre el catálogo de causales y el formulario para agregar o editar.',
    searchDesc: 'Filtra causales por código SIMPADE o descripción.',
    exportDesc: 'Descarga o imprime el catálogo de causales.',
  },
  ACADEMIC_TEACHERS: {
    title: 'Guía: Planta Docente',
    subtitle: 'Administra docentes activos, perfil profesional y vinculación de usuarios.',
    category: 'Gestión 5D',
    intro:
      'Registra y gestiona los docentes de la institución vinculándolos a su cuenta de usuario para habilitar su Portal Docente (/docente), su carga académica (ABAC-01) y su firma digital.',
    tabsDesc: 'Usa el directorio para consultar la planta docente y la pestaña de formulario para crear o editar perfiles.',
    searchDesc: 'Busca docentes por nombre, documento, correo o especialidad.',
    exportDesc: 'Imprime o exporta el listado de planta docente a Excel.',
  },
  GRADING_GRADEBOOK: {
    title: 'Guía: Planillas y Consolidado 5D',
    subtitle: 'Digitación de calificaciones, desempeños, nivelaciones y definitivas.',
    category: 'Evaluación 5D',
    intro:
      'Esta vista se adapta automáticamente al modelo evaluativo del colegio (Parciales Ágiles, Desempeños 5D o Integral 5D). Permite digitar notas por periodo, registrar nivelaciones, asignar desempeños/ajustes PIAR y consultar el consolidado anual.',
    introTip: 'Para modificar notas en un periodo CERRADO (ABAC-03) se exige permiso especial y justificación auditada de mínimo 15 caracteres.',
    tabsDesc:
      'Cambia entre Planilla de Calificaciones, Banco de Desempeños/Actividades, Consolidado Anual y Evaluaciones en Línea según el modelo activo.',
    searchDesc: 'Filtra rápidamente estudiantes dentro de la planilla o consolidado.',
    exportDesc: 'Imprime la planilla o expórtala a Excel (.xlsx) en cualquier momento.',
  },
  LESSON_PLANS: {
    title: 'Guía: Planeaciones Docentes',
    subtitle: 'Revisa, aprueba o devuelve planeaciones de clase con alertas SSE.',
    category: 'Gestión 5D',
    intro:
      'Supervisa las planeaciones académicas radicadas por los docentes por periodo, grado y asignatura. Permite revisar contenidos, aprobar, publicar o solicitar ajustes con retroalimentación auditada.',
    tabsDesc: 'Alterna entre el directorio de planeaciones y la vista de creación o revisión detallada.',
    searchDesc: 'Busca planeaciones por docente, asignatura, tema o estado.',
    exportDesc: 'Imprime o exporta el seguimiento de planeaciones a Excel.',
  },
  QUESTION_BANK: {
    title: 'Guía: Banco de Preguntas',
    subtitle: 'Crea y organiza preguntas en 7 formatos para evaluaciones en línea.',
    category: 'Gestión 5D',
    intro:
      'Construye un repositorio institucional de preguntas (opción múltiple, selección múltiple, verdadero/falso, respuesta corta, emparejamiento, ordenamiento y ensayo) reutilizables en evaluaciones en línea.',
    tabsDesc: 'Alterna entre el banco filtrable de preguntas y el editor guiado de nuevas preguntas.',
    searchDesc: 'Filtra preguntas por asignatura, grado, tipo, dificultad o texto.',
    exportDesc: 'Exporta el resumen del banco de preguntas a Excel.',
  },
  ATTENDANCE_CONTROL: {
    title: 'Guía: Control de Asistencia',
    subtitle: 'Toma de asistencia diaria/por clase, excusas y alertas SIMPADE.',
    category: 'Gestión 5D',
    intro:
      'Registra asistencia diaria o por asignatura, justifica ausencias con excusas y monitorea las alertas tempranas SIMPADE. Las fallas se sincronizan automáticamente con los boletines del periodo.',
    tabsDesc: 'Cambia entre Toma de Lista, Historial y Excusas, y Resumen de Alertas de Inasistencia.',
    searchDesc: 'Filtra registros por estudiante, fecha, estado o grupo.',
    exportDesc: 'Imprime planillas de asistencia o expórtalas a Excel (.xlsx).',
  },
  REPORT_DETAIL: {
    title: 'Guía: Generador de Informes PDF',
    subtitle: 'Emite documentos oficiales con escudo, firmas digitales y código QR.',
    category: 'Informes PDF',
    intro:
      'Selecciona los filtros del informe (año, sede, grupo, periodo o estudiante) para generar un PDF oficial de alta calidad con el diseño configurado en Plantillas PDF, firmas digitales y código QR de verificación.',
    introTip: 'Cada documento emitido queda registrado con huella SHA-256 en el Historial de Emitidos.',
    tabsDesc: 'Utiliza las pestañas del generador para alternar entre emisión individual, por lote o configuraciones.',
  },
  REPORTS_HISTORY: {
    title: 'Guía: Historial de Documentos Emitidos',
    subtitle: 'Consulta, descarga o revoca documentos PDF y valida códigos QR.',
    category: 'Informes PDF',
    intro:
      'Audita todos los boletines, certificados y fichas emitidos por el colegio. Puedes volver a descargar el PDF original con verificación SHA-256, abrir su enlace QR o revocar documentos con motivo auditado.',
    searchDesc: 'Busca por código QR (CD-...), estudiante, tipo de documento o emisor.',
    exportDesc: 'Exporta la bitácora de documentos emitidos a Excel o envíala a impresión.',
  },
  REPORTS_TEMPLATES: {
    title: 'Guía: Estudio de Plantillas PDF y Editor de Certificados',
    subtitle: 'Personaliza formatos, código HTML/CSS de certificados, variables y firmas.',
    category: 'Informes PDF',
    intro:
      'Configura el sistema modular de documentos en 4 capas: elige formatos de boletines, abre el Editor de Certificados para modificar los 5 certificados oficiales o crear certificados personalizados con variables dinámicas y vista previa en vivo, y personaliza encabezado, pie y firmas.',
    introTip:
      'En el Editor de Certificados haz clic en cualquier variable o bloque prearmado para insertarlo en el cursor y pruébalo con datos de ejemplo o con un estudiante real.',
    tabsDesc:
      'Alterna entre Formatos, Editor de Certificados (HTML/CSS + Variables), Diseño Avanzado por Informe, Encabezado y Pie Compartidos, y Paquetes.',
  },
  REPORTS_CATALOG: {
    title: 'Guía: Todos los Informes por Categorías',
    subtitle: 'Busca informes, marca favoritos, consulta su ayuda y ábrelos en pestañas.',
    category: 'Informes PDF',
    intro:
      'Concentra todos los informes autorizados para tu institución organizados por categoría. Haz clic en cualquier tarjeta para abrir el informe directamente en la barra de pestañas superior.',
    extraSteps: [
      {
        id: 'REPORTS_CATALOG-search',
        selector: '[data-tour="reports-dir-search"]',
        title: 'Buscador General y Filtros Rápidos',
        description:
          'Escribe uno o varios términos (por nombre, categoría, código, módulo o descripción) para filtrar al instante. También puedes filtrar por Favoritos, categoría específica o disponibilidad PDF.',
        badge: 'Búsqueda',
        placement: 'bottom',
      },
      {
        id: 'REPORTS_CATALOG-favorites',
        selector: '[data-tour="reports-dir-favorites"]',
        title: 'Mis Informes Favoritos',
        description:
          'Los informes que marques con estrella aparecen destacados en esta sección superior para acceder a ellos en un clic.',
        badge: 'Favoritos',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'REPORTS_CATALOG-categories',
        selector: '[data-tour="reports-dir-categories"]',
        title: 'Categorías, Ayuda por Informe y Apertura en Pestañas',
        description:
          'Usa el botón (?) de cada informe para ver un popup con su descripción del sistema y nota institucional, la estrella para favoritos y haz clic en la tarjeta para abrirlo en una pestaña de navegación principal.',
        tip: 'Si el informe ya está abierto en la barra superior, verás la insignia "Abierto" y al hacer clic te enfocará esa misma pestaña sin duplicarla.',
        badge: 'Catálogo',
        placement: 'top',
      },
    ],
  },
  DOCUMENTS_PDF: {
    title: 'Guía: Centro de Documentos PDF',
    subtitle: 'Emisión de boletines, certificados QR, planillas y gestión de plantillas.',
    category: 'Informes PDF',
    intro:
      'Genera boletines 5D, certificados oficiales con verificación QR y planillas de clase, consulta el historial de documentos emitidos y personaliza tus plantillas PDF.',
    tabsDesc: 'Cambia entre Boletines, Certificados, Planillas, Historial y Plantillas PDF.',
    searchDesc: 'Filtra el historial de emisión por código, tipo o estudiante.',
    exportDesc: 'Exporta o imprime el listado de documentos emitidos.',
  },
  WEB_DESIGN: {
    title: 'Guía: Diseño Web y Pie de Página',
    subtitle: 'Personaliza colores White-Label, pie de página y fondo del login.',
    category: 'Portal Público',
    intro:
      'Define la identidad visual pública del colegio: paleta de colores CSS (--brand-primary, secondary, accent y barra superior), enlaces/horarios/redes del pie de página y la imagen, posición y textos del fondo de inicio de sesión.',
    tabsDesc: 'Navega entre Colores Institucionales, Pie de Página (3 columnas) y Fondo de Login con vista previa en vivo.',
  },
  LANDING_HERO: {
    title: 'Guía: Banner y Secciones del Portal',
    subtitle: 'Edita el carrusel principal y decide qué secciones públicas mostrar.',
    category: 'Portal Público',
    intro:
      'Administra las imágenes y llamados a la acción del banner principal y activa, ordena o define el tamaño de paginación de cada sección visible en la página de inicio del colegio.',
    tabsDesc: 'Alterna entre Banner y Carrusel Multi-Imagen y Secciones Visibles y Orden.',
  },
  LANDING_POSTS: {
    title: 'Guía: Noticias y Comunicados',
    subtitle: 'Publica anuncios, circulares y eventos en el portal público.',
    category: 'Portal Público',
    intro:
      'Crea, edita y publica noticias, eventos o circulares visibles para familias y comunidad en la página principal del colegio.',
    tabsDesc: 'Usa la pestaña Publicaciones para ver el listado y la pestaña Crear/Editar para redactar una publicación.',
    searchDesc: 'Filtra publicaciones por título, tipo o estado.',
    exportDesc: 'Exporta o imprime el inventario de noticias publicadas.',
  },
  LANDING_MEMORIES: {
    title: 'Guía: Memorias y Galería Institucional',
    subtitle: 'Registra el archivo histórico y promociones del colegio.',
    category: 'Portal Público',
    intro:
      'Conserva hitos históricos, promociones de egresados y eventos culturales o deportivos agrupados por año en la sección pública de Memorias.',
    tabsDesc: 'Cambia entre el Archivo de Memorias y el formulario de registro o edición.',
    searchDesc: 'Busca memorias por año, categoría, promoción o título.',
    exportDesc: 'Exporta el archivo histórico de memorias.',
  },
  LANDING_DOCS: {
    title: 'Guía: Documentos Públicos',
    subtitle: 'Publica PEI, Manual de Convivencia, SIEE y resoluciones en PDF.',
    category: 'Portal Público',
    intro:
      'Sube y organiza documentos de transparencia institucional para descarga directa desde la página pública /documentos.',
    tabsDesc: 'Alterna entre Documentos Publicados y el formulario de carga de nuevo documento.',
    searchDesc: 'Filtra documentos por categoría, título o vigencia.',
    exportDesc: 'Exporta el catálogo de documentos públicos.',
  },
  LANDING_PQRS: {
    title: 'Guía: Buzón de Solicitudes PQRS',
    subtitle: 'Atiende y responde peticiones, quejas, reclamos y sugerencias.',
    category: 'Portal Público',
    intro:
      'Revisa las PQRS radicadas desde el portal público con su número de radicado, cambia su estado de atención y registra la respuesta oficial al remitente.',
    searchDesc: 'Busca PQRS por número de radicado, remitente, asunto o estado.',
    exportDesc: 'Imprime o exporta a Excel el consolidado de atención PQRS.',
  },
  MODULES: {
    title: 'Guía: Módulos del Sistema',
    subtitle: 'Activa o desactiva módulos funcionales autorizados en tu plan.',
    category: 'Sistema',
    intro:
      'Controla qué módulos opcionales del colegio permanecen activos (como Admisiones en línea, Portal Público o módulos académicos). Los módulos protegidos por plan muestran su requisito correspondiente.',
    introTip: 'Los módulos esenciales del núcleo escolar no pueden desactivarse para preservar la operación.',
  },
  ACCESS: {
    title: 'Guía: Política de Acceso y Registro',
    subtitle: 'Define registro público, aprobación manual/OTP y métodos de login.',
    category: 'Seguridad',
    intro:
      'Configura si el colegio admite auto-registro público, qué roles pueden registrarse, si requieren aprobación manual o OTP automático, y las reglas de expiración de códigos OTP y Habeas Data.',
    tabsDesc: 'Alterna entre Registro Público y Métodos de Autenticación.',
  },
  USERS: {
    title: 'Guía: Usuarios y Solicitudes',
    subtitle: 'Administra cuentas, roles RBAC y aprueba solicitudes con reconciliación.',
    category: 'Seguridad',
    intro:
      'Gestiona todas las cuentas de usuario del colegio, asigna roles institucionales (Rector, Coordinadores, Secretaría, Docentes, Familias), crea usuarios nuevos y aprueba o rechaza solicitudes del registro público.',
    tabsDesc:
      'Alterna entre Directorio de Usuarios, Registrar Usuario y Solicitudes Pendientes (con vista previa de reconciliación sin duplicados).',
    searchDesc: 'Busca usuarios por nombre, correo, rol o estado.',
    exportDesc: 'Exporta el directorio de usuarios y roles a Excel (.xlsx).',
  },
  MY_PROFILE: {
    title: 'Guía: Mi Perfil y Seguridad',
    subtitle: 'Actualiza tus datos personales, contraseña segura y firma digital.',
    category: 'Mi Cuenta',
    intro:
      'Administra tu foto de perfil, datos de contacto, cambio de contraseña segura y, si tienes autogestión habilitada, tu firma digital para documentos institucionales.',
    tabsDesc: 'Navega entre Perfil, Cambio de Contraseña y Mi Firma Digital.',
  },
  MY_SIGNATURE: {
    title: 'Guía: Mi Firma Digital',
    subtitle: 'Carga, limpia o dibuja tu firma oficial para documentos PDF.',
    category: 'Mi Cuenta',
    intro:
      'Registra o actualiza tu firma digital privada (almacenada de forma segura) para incrustarla automáticamente en boletines, actas o planillas firmadas por tu cargo.',
    tabsDesc: 'Alterna entre tu Perfil, Contraseña y la pestaña de Firma Digital.',
  },
};

export const ADMIN_CATALOG_TOUR_IDS: string[] = [
  ADMIN_GENERAL_TOUR.id,
  DASHBOARD_TOUR.id,
  ...Object.keys(SECTION_BLUEPRINTS).map((k) => `admin:section:${k}`),
];

export function getAdminSectionTour(
  section: string,
  options?: { selectedReportName?: string | null },
): HelpTourDefinition {
  if (section === 'DASHBOARD') {
    return DASHBOARD_TOUR;
  }

  if (section === 'REPORT_DETAIL' && options?.selectedReportName) {
    const base = SECTION_BLUEPRINTS.REPORT_DETAIL;
    return buildModuleTour('REPORT_DETAIL', {
      ...base,
      title: `Guía: ${options.selectedReportName}`,
      subtitle: 'Emisión del informe seleccionado con filtros, vista previa PDF y código QR.',
    });
  }

  const bp = SECTION_BLUEPRINTS[section];
  if (bp) {
    return buildModuleTour(section, bp);
  }

  return buildModuleTour(section, {
    title: 'Guía del Módulo Activo',
    subtitle: 'Explora las pestañas, filtros y acciones disponibles en esta vista.',
    category: 'Panel Administrativo',
    intro:
      'Esta sección forma parte del Panel Administrativo de CINCO D (5D). Usa las pestañas superiores para alternar entre listado y formularios, y la barra de herramientas para buscar, imprimir o exportar.',
    tabsDesc: 'Cambia entre las pestañas funcionales del módulo sin perder tu progreso.',
    searchDesc: 'Busca registros en tiempo real.',
    exportDesc: 'Imprime o exporta a Excel (.xlsx) los datos visibles.',
  });
}
