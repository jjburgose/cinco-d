import type { HelpTourDefinition } from '../types';

/**
 * Recorridos interactivos para todas las vistas del Portal Público Institucional (`(public)`)
 * y la portada raíz SaaS de CINCO D (5D).
 */

export const PLATFORM_ROOT_TOUR: HelpTourDefinition = {
  id: 'public:platform-root',
  title: 'Guía de CINCO D (5D)',
  subtitle: 'Conoce cómo acceder a la consola SuperAdmin y a los portales escolares.',
  category: 'Plataforma 5D',
  steps: [
    {
      id: 'root-intro',
      title: 'Bienvenido a la Plataforma CINCO D (5D)',
      description:
        'CINCO D es una plataforma SaaS multi-colegio con bases de datos aisladas por institución y motor evaluativo por desempeño (Superior, Alto, Básico, Bajo).',
      badge: 'Bienvenida',
    },
    {
      id: 'root-superadmin',
      selector: '[data-tour="root-superadmin-card"]',
      title: 'Consola SuperAdmin SaaS',
      description:
        'Desde aquí el equipo de plataforma aprovisiona nuevos colegios, configura planes, catálogos globales, SMTP y migraciones en bucle.',
      badge: 'SuperAdmin',
      placement: 'bottom',
    },
    {
      id: 'root-portals',
      selector: '[data-tour="root-portals-card"]',
      title: 'Portales Institucionales White-Label',
      description:
        'Cada institución opera en su propio subdominio con identidad visual, escudo, colores, portal web modular e inicio de sesión independiente.',
      badge: 'Colegios',
      placement: 'bottom',
    },
  ],
};

export const PUBLIC_HOME_TOUR: HelpTourDefinition = {
  id: 'public:home',
  title: 'Recorrido del Portal Institucional',
  subtitle: 'Explora la navegación, noticias, oferta académica, requisitos y accesos.',
  category: 'Portal Público',
  steps: [
    {
      id: 'home-brand',
      selector: '[data-tour="public-brand"]',
      title: 'Identidad del Colegio',
      description:
        'Aquí ves el escudo, nombre oficial y lema institucional. Haz clic en cualquier momento para regresar al inicio del portal.',
      badge: 'Inicio',
      placement: 'bottom',
    },
    {
      id: 'home-nav',
      selector: '[data-tour="public-nav"]',
      title: 'Menú de Secciones Públicas',
      description:
        'Navega rápidamente hacia Noticias, Oferta Académica, Requisitos de Matrícula, Documentos de Transparencia, Memorias, Contacto/PQRS y Acerca del Colegio.',
      badge: 'Navegación',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 'home-auth',
      selector: '[data-tour="public-auth-actions"]',
      title: 'Inscripciones e Inicio de Sesión',
      description:
        'Accede a las inscripciones o registro en línea (cuando estén habilitados) o inicia sesión con tu cuenta de administrador, docente, estudiante o acudiente.',
      badge: 'Accesos',
      placement: 'bottom',
    },
    {
      id: 'home-hero',
      selector: '[data-tour="public-hero"]',
      title: 'Banner Institucional',
      description:
        'Muestra los avisos principales, campañas de admisiones y mensajes destacados configurados por la institución.',
      badge: 'Destacados',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 'home-lookup',
      selector: '#consulta-matricula',
      title: 'Consulta Rápida de Matrícula',
      description:
        'Si el colegio tiene habilitada la consulta pública, padres y estudiantes pueden verificar el estado de matrícula ingresando el documento de identidad.',
      badge: 'Consulta',
      placement: 'top',
      optional: true,
    },
    {
      id: 'home-news',
      selector: '#noticias',
      title: 'Noticias y Comunicados',
      description:
        'Entérate de circulares, eventos y anuncios oficiales del colegio con paginación integrada.',
      badge: 'Noticias',
      placement: 'top',
      optional: true,
    },
    {
      id: 'home-offer',
      selector: '#oferta',
      title: 'Oferta Académica',
      description:
        'Consulta los niveles educativos, jornadas y programas que ofrece la institución.',
      badge: 'Oferta',
      placement: 'top',
      optional: true,
    },
    {
      id: 'home-requirements',
      selector: '#requisitos-matricula',
      title: 'Requisitos de Matrícula por Nivel',
      description:
        'Selecciona el nivel educativo o condición del aspirante para revisar la lista oficial de documentos necesarios para formalizar la matrícula.',
      badge: 'Requisitos',
      placement: 'top',
      optional: true,
    },
    {
      id: 'home-admissions',
      selector: '#admisiones',
      title: 'Proceso de Admisiones en Línea',
      description:
        'Revisa si la ventana de inscripciones está abierta y accede directamente al asistente paso a paso con verificación por correo.',
      badge: 'Admisiones',
      placement: 'top',
      optional: true,
    },
    {
      id: 'home-footer',
      selector: '[data-tour="public-footer"]',
      title: 'Contacto, Horarios y Verificación QR',
      description:
        'En el pie de página encuentras la dirección de la sede principal, enlaces de interés (incluyendo Verificación QR), horarios de atención y redes oficiales.',
      badge: 'Contacto',
      placement: 'top',
    },
  ],
};

export const PUBLIC_ABOUT_TOUR: HelpTourDefinition = {
  id: 'public:about',
  title: 'Guía: Acerca del Colegio',
  subtitle: 'Conoce el horizonte institucional, equipo directivo y sedes.',
  category: 'Acerca de',
  steps: [
    {
      id: 'about-horizon',
      selector: '[data-tour="about-horizon"]',
      title: 'Misión, Visión e Historia',
      description:
        'Aquí se presenta el horizonte institucional, los valores y la filosofía pedagógica que orientan a la comunidad educativa.',
      badge: 'Identidad',
      placement: 'bottom',
    },
    {
      id: 'about-leadership',
      selector: '[data-tour="about-leadership"]',
      title: 'Directivos y Datos Legales',
      description:
        'Consulta los nombres y correos de Rectoría y Secretaría Académica, así como el código DANE, NIT y resolución de aprobación oficial.',
      badge: 'Gobierno',
      placement: 'top',
    },
    {
      id: 'about-campuses',
      selector: '[data-tour="about-campuses"]',
      title: 'Sedes Educativas',
      description:
        'Revisa la sede principal y las sedes anexas con su dirección, zona, teléfono, correo y coordinador asignado.',
      badge: 'Sedes',
      placement: 'top',
      optional: true,
    },
  ],
};

export const PUBLIC_CONTACT_TOUR: HelpTourDefinition = {
  id: 'public:contact',
  title: 'Guía: Contacto y Buzón PQRS',
  subtitle: 'Aprende a consultar canales de atención y radicar una PQRS.',
  category: 'Contacto y PQRS',
  steps: [
    {
      id: 'contact-channels',
      selector: '[data-tour="contact-info"]',
      title: 'Canales de Contacto y Horarios',
      description:
        'Consulta dirección, teléfonos, correo oficial y horarios de atención de la sede principal y secretaría académica.',
      badge: 'Atención',
      placement: 'right',
    },
    {
      id: 'contact-pqrs-form',
      selector: '[data-tour="contact-pqrs-form"]',
      title: 'Formulario de Radicación PQRS',
      description:
        'Elige el tipo de solicitud (Contacto, Petición, Queja, Reclamo o Sugerencia), completa tus datos y envía el mensaje para recibir un número de radicado.',
      tip: 'Verifica bien tu correo electrónico: allí recibirás la respuesta oficial del colegio.',
      badge: 'PQRS',
      placement: 'left',
    },
    {
      id: 'contact-campuses',
      selector: '#sedes',
      title: 'Directorio Completo de Sedes',
      description:
        'Si el colegio cuenta con varias sedes, aquí puedes consultar los datos de contacto y horarios individuales de cada una.',
      badge: 'Sedes',
      placement: 'top',
      optional: true,
    },
  ],
};

export const PUBLIC_DOCS_TOUR: HelpTourDefinition = {
  id: 'public:documents',
  title: 'Guía: Documentos y Transparencia',
  subtitle: 'Filtra y descarga documentos oficiales del colegio.',
  category: 'Documentos',
  steps: [
    {
      id: 'docs-filters',
      selector: '[data-tour="public-docs-filters"]',
      title: 'Filtrar por Categoría',
      description:
        'Usa las etiquetas para filtrar rápidamente entre PEI, Manual de Convivencia, SIEE (Decreto 1290), resoluciones y circulares.',
      badge: 'Filtros',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 'docs-list',
      selector: '[data-tour="public-docs-list"]',
      title: 'Listado y Descarga Oficial',
      description:
        'Cada tarjeta muestra la vigencia, versión y descripción del documento. Haz clic en "Descargar" para abrir o guardar el archivo PDF.',
      badge: 'Descargas',
      placement: 'top',
    },
  ],
};

export const PUBLIC_MEMORIES_TOUR: HelpTourDefinition = {
  id: 'public:memories',
  title: 'Guía: Memorias Institucionales',
  subtitle: 'Explora el archivo histórico y promociones por año.',
  category: 'Memorias',
  steps: [
    {
      id: 'memories-filters',
      selector: '[data-tour="public-memories-filters"]',
      title: 'Filtrar por Año Histórico',
      description:
        'Selecciona un año específico o "Todos" para recorrer las promociones y hitos institucionales registrados.',
      badge: 'Filtro',
      placement: 'bottom',
      optional: true,
    },
    {
      id: 'memories-list',
      selector: '[data-tour="public-memories-list"]',
      title: 'Archivo de Memorias y Promociones',
      description:
        'Consulta los eventos culturales, deportivos, científicos y promociones de egresados con paginación integrada.',
      badge: 'Archivo',
      placement: 'top',
    },
  ],
};

export function buildPublicRegistrationTour(mode: 'INSCRIPTION' | 'REGISTRATION'): HelpTourDefinition {
  const isInscription = mode === 'INSCRIPTION';
  return {
    id: isInscription ? 'public:inscriptions' : 'public:registration',
    title: isInscription ? 'Guía: Inscripciones en Línea' : 'Guía: Registro Público',
    subtitle: isInscription
      ? 'Paso a paso para radicar una inscripción o consultar tu radicado.'
      : 'Paso a paso para solicitar acceso al portal institucional.',
    category: isInscription ? 'Inscripciones' : 'Registro',
    steps: [
      {
        id: 'reg-header',
        selector: ['[data-tour="wizard-stepper"]', '[data-tour="wizard-body"]'],
        title: isInscription ? 'Asistente de Inscripción en Línea' : 'Asistente de Registro Público',
        description: isInscription
          ? 'Aquí puedes iniciar una inscripción nueva, consultar el estado de un radicado existente o gestionar varias inscripciones desde tu cuenta de acudiente.'
          : 'Completa el formulario guiado para solicitar una cuenta de acceso al portal institucional conforme a la política del colegio.',
        badge: 'Inicio',
        placement: 'bottom',
      },
      {
        id: 'reg-stepper',
        selector: '[data-tour="wizard-stepper"]',
        title: 'Progreso Paso a Paso',
        description:
          'La barra de pasos indica en qué etapa te encuentras: Términos y Habeas Data, Cuenta/Verificación OTP, Oferta Educativa, Datos del Estudiante, Acudiente y Comprobante con radicado.',
        tip: 'Puedes revisar pasos ya completados sin perder la información ingresada.',
        badge: 'Pasos',
        placement: 'bottom',
        optional: true,
      },
      {
        id: 'reg-body',
        selector: '[data-tour="wizard-body"]',
        title: 'Área del Formulario y Seguimiento',
        description:
          'Diligencia los campos obligatorios marcados con asterisco (*). Al finalizar obtendrás un código de radicado y podrás descargar tu comprobante en PDF.',
        tip: 'Recuerda que la inscripción en línea inicia el proceso y se formaliza en Secretaría Académica con los requisitos vigentes.',
        badge: 'Diligenciamiento',
        placement: 'top',
      },
    ],
  };
}

export const PUBLIC_VERIFY_TOUR: HelpTourDefinition = {
  id: 'public:verify-document',
  title: 'Guía: Verificación de Documentos QR',
  subtitle: 'Aprende a comprobar la autenticidad y huella SHA-256 de un PDF oficial.',
  category: 'Verificación QR',
  steps: [
    {
      id: 'verify-form',
      selector: '[data-tour="verify-form"]',
      title: 'Código de Verificación del Documento',
      description:
        'Digita el código impreso junto al código QR del boletín, certificado o ficha (por ejemplo CD-2026-XXXXXXXXXX) y pulsa "Verificar Autenticidad".',
      tip: 'Si llegaste escaneando el código QR desde tu celular, la verificación se ejecuta automáticamente.',
      badge: 'Consulta',
      placement: 'bottom',
    },
    {
      id: 'verify-result',
      selector: '[data-tour="verify-result"]',
      title: 'Resultado e Integridad Criptográfica',
      description:
        'El sistema confirma en tiempo real si el documento está VIGENTE, REVOCADO o NO ENCONTRADO, validando además su huella digital SHA-256 y protegiendo datos sensibles bajo la Ley 1581.',
      badge: 'Autenticidad',
      placement: 'top',
      optional: true,
    },
    {
      id: 'verify-security-note',
      title: 'Protección de Datos y Validez Oficial',
      description:
        'Los datos del estudiante se muestran parcialmente enmascarados para proteger su privacidad, garantizando que el documento fue emitido por la institución sin alteraciones.',
      badge: 'Seguridad',
    },
  ],
};
