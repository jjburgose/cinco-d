export type SessionExpiryScope = 'TENANT' | 'SUPER_ADMIN';

export interface SessionExpiredEvent {
  scope: SessionExpiryScope;
  message: string;
}

type SessionExpiredListener = (event: SessionExpiredEvent) => void;

const listeners = new Set<SessionExpiredListener>();
let sessionExpiring = false;
let activeExpiringScope: SessionExpiryScope | null = null;

const EXCLUDED_AUTH_PATH_PREFIXES = [
  '/api/auth/login',
  '/api/auth/email/',
  '/api/auth/password/',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/superadmin/auth/login',
  '/api/superadmin/auth/email/',
  '/api/superadmin/auth/password/',
  '/api/superadmin/auth/refresh',
  '/api/superadmin/auth/logout',
  '/api/public/',
];

/**
 * Decodifica el claim `exp` de un JWT en milisegundos (sin requerir secreto, solo lectura del payload).
 */
export function decodeJwtExpMs(token: string | null | undefined): number | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { exp?: unknown };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp)
      ? payload.exp * 1000
      : null;
  } catch {
    return null;
  }
}

export function shouldTriggerSessionExpiryForPath(path: string): boolean {
  const normalized = path.split('?')[0] ?? path;
  return !EXCLUDED_AUTH_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function getProtectedRouteScope(pathname: string | null | undefined): SessionExpiryScope | null {
  if (!pathname) return null;
  if (pathname === '/superadmin' || pathname.startsWith('/superadmin/')) {
    return 'SUPER_ADMIN';
  }
  if (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/docente' ||
    pathname.startsWith('/docente/') ||
    pathname === '/familia' ||
    pathname.startsWith('/familia/')
  ) {
    return 'TENANT';
  }
  return null;
}

export function isSessionExpiring(): boolean {
  return sessionExpiring;
}

export function getActiveExpiringScope(): SessionExpiryScope | null {
  return activeExpiringScope;
}

export function resetSessionExpiryState(): void {
  sessionExpiring = false;
  activeExpiringScope = null;
}

/**
 * Notifica de forma deduplicada que el token de sesión expiró para mostrar la alerta
 * y redirigir ordenadamente al login correspondiente.
 */
export function triggerSessionExpired(
  scope: SessionExpiryScope,
  message?: string,
): boolean {
  if (sessionExpiring) {
    return false;
  }
  sessionExpiring = true;
  activeExpiringScope = scope;

  const event: SessionExpiredEvent = {
    scope,
    message:
      message?.trim() ||
      (scope === 'SUPER_ADMIN'
        ? 'Tu sesión de SuperAdministrador ha expirado. Serás redirigido al inicio de sesión.'
        : 'Tu sesión ha expirado por seguridad. Serás redirigido al inicio de sesión.'),
  };

  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // No interrumpir otros suscriptores
    }
  }
  return true;
}

export function subscribeSessionExpired(listener: SessionExpiredListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
