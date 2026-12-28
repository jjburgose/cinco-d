'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Info,
} from 'lucide-react';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { decodeJwtExpMs, triggerSessionExpired } from '@/lib/session-expiry';
import { useAuthStore } from '@/stores/auth.store';

export interface UserNotificationItem {
  id: string;
  category: string;
  severity: 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';
  title: string;
  message: string;
  targetUrl: string;
  isRead: boolean;
  createdAt: string;
}

interface NotificationBellProps {
  onNavigateTarget?: (targetUrl: string) => void;
}

const SEVERITY_ICON = {
  INFO: { Icon: Info, color: 'text-blue-600' },
  SUCCESS: { Icon: CheckCircle2, color: 'text-emerald-600' },
  WARNING: { Icon: AlertTriangle, color: 'text-amber-600' },
  CRITICAL: { Icon: AlertOctagon, color: 'text-red-600' },
};

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Hace un momento';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Hace ${hours} h`;
  return new Date(iso).toLocaleDateString();
}

export function NotificationBell({ onNavigateTarget }: NotificationBellProps) {
  const router = useRouter();
  const toast = useToast();
  const tenantToken = useAuthStore((s) => s.tenantToken);

  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<UserNotificationItem[]>([]);
  const [connected, setConnected] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    if (!tenantToken) return;
    try {
      const data = await apiFetch<{ unreadCount: number; items: UserNotificationItem[] }>(
        '/api/notifications',
        { token: tenantToken },
      );
      setUnreadCount(data.unreadCount);
      setItems(data.items);
    } catch {
      // Ignorar silenciosamente si el token aún está refrescándose
    }
  }, [tenantToken]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  // Suscripción en vivo SSE (sin recargar página)
  useEffect(() => {
    if (!tenantToken) return;

    const streamUrl = `/api/notifications/stream?token=${encodeURIComponent(tenantToken)}`;
    const es = new EventSource(streamUrl);

    es.addEventListener('connected', () => {
      setConnected(true);
    });

    es.addEventListener('notification', (event: MessageEvent) => {
      try {
        const incoming = JSON.parse(event.data) as UserNotificationItem;
        setItems((prev) => {
          if (prev.some((p) => p.id === incoming.id)) return prev;
          return [incoming, ...prev].slice(0, 30);
        });
        setUnreadCount((c) => c + 1);

        const variant =
          incoming.severity === 'CRITICAL'
            ? 'error'
            : incoming.severity === 'WARNING'
              ? 'warning'
              : incoming.severity === 'SUCCESS'
                ? 'success'
                : 'info';
        toast.toast({
          variant,
          title: incoming.title,
          description: incoming.message,
        });
      } catch {
        // Ignorar payload malformado
      }
    });

    es.onerror = () => {
      setConnected(false);
      const expMs = decodeJwtExpMs(tenantToken);
      if (expMs !== null && Date.now() >= expMs) {
        es.close();
        triggerSessionExpired(
          'TENANT',
          'Tu token de acceso ha expirado por seguridad. Redirigiendo al inicio de sesión...',
        );
      }
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, [tenantToken, toast]);

  // Cerrar lista desplegable al hacer clic fuera
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  async function handleSelectAlert(item: UserNotificationItem) {
    if (tenantToken && !item.isRead) {
      try {
        const res = await apiFetch<{ unreadCount: number }>(`/api/notifications/${item.id}/read`, {
          method: 'PATCH',
          token: tenantToken,
        });
        setUnreadCount(res.unreadCount);
        setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, isRead: true } : x)));
      } catch {
        // continuar con la redirección
      }
    }

    setOpen(false);
    if (onNavigateTarget) {
      onNavigateTarget(item.targetUrl);
    }
    router.push(item.targetUrl);
  }

  async function handleMarkAllRead() {
    if (!tenantToken || unreadCount === 0) return;
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST', token: tenantToken });
      setUnreadCount(0);
      setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
      toast.info('Alertas al día', 'Todas tus notificaciones fueron marcadas como leídas.');
    } catch {
      toast.error('No se pudieron marcar como leídas');
    }
  }

  async function handleSendTestAlert() {
    if (!tenantToken) return;
    try {
      await apiFetch('/api/notifications/test', { method: 'POST', token: tenantToken });
    } catch {
      toast.error('No se pudo emitir la alerta de prueba');
    }
  }

  if (!tenantToken) return null;

  return (
    <div ref={dropdownRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Alertas pendientes: ${unreadCount}`}
        className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-700 transition hover:bg-slate-100"
      >
        {unreadCount > 0 ? (
          <BellRing className="h-4 w-4 text-blue-700" />
        ) : (
          <Bell className="h-4 w-4" />
        )}

        {/* Indicador de conexión SSE en vivo */}
        <span
          title={connected ? 'Alertas en vivo conectadas' : 'Reconectando alertas en vivo...'}
          className={`absolute bottom-1 left-1 h-1.5 w-1.5 rounded-full ${
            connected ? 'bg-emerald-500' : 'bg-slate-300'
          }`}
        />

        {/* Contador de alertas pendientes */}
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white shadow-sm ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Lista desplegable de alertas */}
      {open && (
        <div className="absolute right-0 top-11 z-40 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5 sm:w-96">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-xs font-bold text-slate-900">
                Alertas y Notificaciones ({unreadCount} pendientes)
              </p>
              <p className="text-[11px] text-slate-500">
                {connected ? 'En vivo · actualización automática' : 'Sincronizando...'}
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Leer todas
              </button>
            )}
          </div>

          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No tienes alertas registradas todavía.
              </div>
            ) : (
              items.map((item) => {
                const sev = SEVERITY_ICON[item.severity] ?? SEVERITY_ICON.INFO;
                const SevIcon = sev.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectAlert(item)}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 ${
                      item.isRead ? 'bg-white opacity-75' : 'bg-blue-50/40'
                    }`}
                  >
                    <SevIcon className={`mt-0.5 h-4 w-4 shrink-0 ${sev.color}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-bold text-slate-900">{item.title}</p>
                        {!item.isRead && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" />
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{item.message}</p>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                        <span>{formatRelativeTime(item.createdAt)}</span>
                        <span className="inline-flex items-center gap-0.5 font-semibold text-blue-700">
                          Abrir módulo
                          <ExternalLink className="h-2.5 w-2.5" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-right">
            <button
              type="button"
              onClick={handleSendTestAlert}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-blue-700"
            >
              <BellRing className="h-3.5 w-3.5" />
              Enviar alerta de prueba en vivo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
