'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, LogIn, ShieldAlert } from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import {
  decodeJwtExpMs,
  getProtectedRouteScope,
  resetSessionExpiryState,
  subscribeSessionExpired,
  triggerSessionExpired,
  type SessionExpiredEvent,
  type SessionExpiryScope,
} from '@/lib/session-expiry';
import { useAuthStore } from '@/stores/auth.store';

const REDIRECT_DELAY_MS = 2000;

interface PendingRedirectState {
  scope: SessionExpiryScope;
  message: string;
  loginPath: '/login' | '/superadmin-login';
}

export function SessionExpiryMonitor() {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const { tenantToken, superAdminToken, clearTenantSession, clearSuperAdminSession } =
    useAuthStore();

  const [pendingRedirect, setPendingRedirect] = useState<PendingRedirectState | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const finalizeRedirect = useCallback(
    (scope: SessionExpiryScope, loginPath: '/login' | '/superadmin-login') => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
      setPendingRedirect(null);
      if (scope === 'SUPER_ADMIN') {
        clearSuperAdminSession();
      } else {
        clearTenantSession();
      }
      router.replace(loginPath);
    },
    [clearSuperAdminSession, clearTenantSession, router],
  );

  // Limpiar el estado cuando ya aterrizamos en una pantalla de login
  useEffect(() => {
    if (pathname === '/login' || pathname === '/superadmin-login') {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
      setPendingRedirect(null);
      resetSessionExpiryState();
    }
  }, [pathname]);

  // Suscripción global a eventos de expiración de token (401 en API / SSE / recarga vencida / timer JWT)
  useEffect(() => {
    const unsubscribe = subscribeSessionExpired((event: SessionExpiredEvent) => {
      const loginPath = event.scope === 'SUPER_ADMIN' ? '/superadmin-login' : '/login';
      if (pathnameRef.current === loginPath) {
        resetSessionExpiryState();
        return;
      }

      // 1. Mostrar alerta visible de inmediato (permanece visible incluso al aterrizar en /login)
      toast.toast({
        variant: 'warning',
        title: 'Sesión expirada',
        description: event.message,
        durationMs: 6500,
        bypassSessionExpiry: true,
      });

      setPendingRedirect({
        scope: event.scope,
        message: event.message,
        loginPath,
      });

      // 2. Limpiar cookie de refresh vencida/residual en segundo plano para evitar bucles al retroceder
      const logoutUrl =
        event.scope === 'SUPER_ADMIN' ? '/api/superadmin/auth/logout' : '/api/auth/logout';
      void fetch(logoutUrl, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      }).catch(() => {});

      // 3. Esperar brevemente para que el usuario lea la alerta y luego redirigir al login
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
      redirectTimerRef.current = window.setTimeout(() => {
        finalizeRedirect(event.scope, loginPath);
      }, REDIRECT_DELAY_MS);
    });

    return () => {
      unsubscribe();
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, [toast, finalizeRedirect]);

  // Vigilancia proactiva del claim `exp` del JWT mientras el usuario esté en un portal protegido
  useEffect(() => {
    const scope = getProtectedRouteScope(pathname);
    if (!scope) return;

    const activeToken = scope === 'SUPER_ADMIN' ? superAdminToken : tenantToken;
    const expMs = decodeJwtExpMs(activeToken);
    if (!expMs) return;

    const expiredMessage =
      scope === 'SUPER_ADMIN'
        ? 'Tu token de acceso de SuperAdministrador ha expirado. Redirigiendo al inicio de sesión...'
        : 'Tu token de acceso ha expirado por seguridad. Redirigiendo al inicio de sesión...';

    const checkNow = () => {
      if (Date.now() >= expMs) {
        triggerSessionExpired(scope, expiredMessage);
        return true;
      }
      return false;
    };

    if (checkNow()) return;

    const delayMs = Math.min(Math.max(expMs - Date.now() + 400, 500), 2_147_483_647);
    const timer = window.setTimeout(() => {
      checkNow();
    }, delayMs);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkNow();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [pathname, tenantToken, superAdminToken]);

  if (!pendingRedirect) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-expired-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-2xl">
        <div className="flex items-start gap-3.5 border-b border-amber-100 bg-amber-50/90 px-5 py-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="session-expired-title" className="text-sm font-extrabold text-amber-950">
              Tu sesión ha expirado
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              {pendingRedirect.message}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-5 py-4">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Clock className="h-3.5 w-3.5 animate-pulse text-amber-600" />
            Redirigiendo al inicio de sesión...
          </span>
          <button
            type="button"
            onClick={() => finalizeRedirect(pendingRedirect.scope, pendingRedirect.loginPath)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
          >
            <LogIn className="h-3.5 w-3.5" />
            Ir al login ahora
          </button>
        </div>
      </div>
    </div>
  );
}
