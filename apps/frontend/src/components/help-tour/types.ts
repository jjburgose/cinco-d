export type HelpTourTheme = 'brand' | 'dark';

export type HelpTourPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface HelpTourStep {
  /** Identificador único dentro del recorrido */
  id: string;
  /** Selector CSS o lista ordenada de selectores fallback. Si se omite, el paso se muestra centrado. */
  selector?: string | string[];
  /** Título claro y directo del paso */
  title: string;
  /** Explicación orientada al usuario final */
  description: string;
  /** Consejo práctico o recordatorio normativo/operativo opcional */
  tip?: string;
  /** Etiqueta de categoría breve opcional */
  badge?: string;
  /** Posición preferida del popover respecto al elemento resaltado */
  placement?: HelpTourPlacement;
  /** Si el elemento objetivo no está visible en el DOM actual, omitir automáticamente este paso */
  optional?: boolean;
  /** Si no se encuentra el selector y no es opcional, mostrar centrado (default: true) */
  fallbackToCenter?: boolean;
  /** Espacio extra (en px) alrededor del recorte del spotlight (default: 8) */
  spotlightPadding?: number;
  /** Priorizar búsqueda dentro de la pestaña activa `[data-tour-active-panel="true"]` (default: true) */
  preferActivePanel?: boolean;
}

export interface HelpTourDefinition {
  /** Identificador estable para persistir estado "visto" en localStorage */
  id: string;
  /** Nombre legible del tour */
  title: string;
  /** Resumen corto del alcance del recorrido */
  subtitle?: string;
  /** Etiqueta de categoría (ej. "Módulo Activo", "Panel Administrativo", "Portal Público") */
  category?: string;
  /** Lista ordenada de pasos */
  steps: HelpTourStep[];
}

export interface HelpTourMenuConfig {
  /** Clave única para aislar progreso en localStorage (ej. `tenant:demo:user:123:SCHOOL_ADMIN`) */
  scopeKey: string;
  /** Recorrido principal contextual para la vista actual */
  primaryTour: HelpTourDefinition;
  /** Recorridos secundarios opcionales (ej. Tour General del Panel) */
  secondaryTours?: HelpTourDefinition[];
  /** IDs totales de tours del panel para mostrar barra de progreso global */
  catalogTourIds?: string[];
  /** Tema visual del tour ('brand' para colegio claro, 'dark' para SuperAdmin) */
  theme?: HelpTourTheme;
}
