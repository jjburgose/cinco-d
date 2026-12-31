import type { HelpTourStep } from './types';

/**
 * Determina si un elemento está realmente visible en el layout activo.
 * Fundamental en /admin donde las pestañas keep-alive inactivas se ocultan con `hidden` (`display: none`).
 */
export function isElementVisible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (!el.isConnected) return false;
  if (el.getClientRects().length === 0) return false;

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;

  let current: HTMLElement | null = el;
  while (current && current !== document.body) {
    const style = window.getComputedStyle(current);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.opacity === '0'
    ) {
      return false;
    }
    current = current.parentElement;
  }

  return true;
}

function queryFirstVisible(root: ParentNode, selector: string): HTMLElement | null {
  try {
    const matches = root.querySelectorAll(selector);
    for (let i = 0; i < matches.length; i += 1) {
      const candidate = matches[i];
      if (isElementVisible(candidate)) {
        return candidate;
      }
    }
  } catch {
    // Ignorar selectores CSS malformados
  }
  return null;
}

/**
 * Resuelve el elemento DOM visible para un paso del tour.
 * Prioriza el panel keep-alive activo `[data-tour-active-panel="true"]` cuando aplica,
 * y luego hace fallback al documento completo.
 */
export function resolveTourTarget(step: HelpTourStep): HTMLElement | null {
  if (typeof document === 'undefined' || !step.selector) return null;

  const selectors = Array.isArray(step.selector) ? step.selector : [step.selector];
  const preferActive = step.preferActivePanel !== false;

  if (preferActive) {
    const activePanels = document.querySelectorAll('[data-tour-active-panel="true"]');
    for (let p = 0; p < activePanels.length; p += 1) {
      const panel = activePanels[p];
      if (!isElementVisible(panel)) continue;
      for (const sel of selectors) {
        const hit = queryFirstVisible(panel, sel);
        if (hit) return hit;
      }
    }
  }

  for (const sel of selectors) {
    const hit = queryFirstVisible(document, sel);
    if (hit) return hit;
  }

  return null;
}

/**
 * Filtra los pasos del tour según el estado visible real del DOM.
 * - Pasos sin selector siempre permanecen (modal centrado).
 * - Pasos con selector presente y visible permanecen.
 * - Pasos `optional: true` cuyo selector no es visible se omiten limpiamente.
 * - Pasos no opcionales sin elemento visible se conservan centrados (salvo `fallbackToCenter: false`).
 */
export function filterResolvableSteps(steps: HelpTourStep[]): HelpTourStep[] {
  const result: HelpTourStep[] = [];

  for (const step of steps) {
    if (!step.selector) {
      result.push(step);
      continue;
    }

    const found = resolveTourTarget(step);
    if (found) {
      result.push(step);
      continue;
    }

    if (step.optional && !step.fallbackToCenter) {
      continue;
    }

    if (step.fallbackToCenter !== false) {
      result.push(step);
    }
  }

  if (result.length > 0) return result;
  return steps.length > 0 ? [steps[0]] : [];
}
