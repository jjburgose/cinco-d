const STORAGE_PREFIX = 'cincod:help-tour:v1:';

function buildKey(scopeKey: string): string {
  const safeScope = scopeKey.trim() || 'default';
  return `${STORAGE_PREFIX}${safeScope}`;
}

export function readSeenTours(scopeKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(buildKey(scopeKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [];
  }
}

export function markTourAsSeen(scopeKey: string, tourId: string): string[] {
  if (typeof window === 'undefined' || !tourId) return [];
  const current = readSeenTours(scopeKey);
  if (current.includes(tourId)) return current;
  const next = [...current, tourId];
  try {
    window.localStorage.setItem(buildKey(scopeKey), JSON.stringify(next));
  } catch {
    // Ignorar cuotas llenas o modo privado restringido
  }
  return next;
}

export function clearSeenTours(scopeKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(buildKey(scopeKey));
  } catch {
    // Ignorar errores de almacenamiento
  }
}
