'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { isSessionExpiring } from '@/lib/session-expiry';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastInput {
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
  /** Permite mostrar alertas críticas (p. ej. expiración de sesión) aun cuando otros errores están silenciados. */
  bypassSessionExpiry?: boolean;
}

interface ToastItem extends ToastInput {
  id: string;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  toast: () => {},
  success: () => {},
  error: () => {},
  warning: () => {},
  info: () => {},
  dismiss: () => {},
});

const VARIANT_STYLES: Record<
  ToastVariant,
  { border: string; accent: string; iconColor: string; titleColor: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    border: 'border-emerald-200',
    accent: 'bg-emerald-500',
    iconColor: 'text-emerald-600',
    titleColor: 'text-emerald-950',
    Icon: CheckCircle2,
  },
  error: {
    border: 'border-red-200',
    accent: 'bg-red-500',
    iconColor: 'text-red-600',
    titleColor: 'text-red-950',
    Icon: XCircle,
  },
  warning: {
    border: 'border-amber-200',
    accent: 'bg-amber-500',
    iconColor: 'text-amber-600',
    titleColor: 'text-amber-950',
    Icon: AlertTriangle,
  },
  info: {
    border: 'border-blue-200',
    accent: 'bg-blue-600',
    iconColor: 'text-blue-600',
    titleColor: 'text-blue-950',
    Icon: Info,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      if (isSessionExpiring() && !input.bypassSessionExpiry && input.variant === 'error') {
        return;
      }
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const duration = input.durationMs ?? (input.variant === 'error' ? 7000 : 4800);
      setItems((prev) => [...prev.slice(-4), { ...input, id }]);
      window.setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, duration);
    },
    [],
  );

  const success = useCallback(
    (title: string, description?: string) => toast({ variant: 'success', title, description }),
    [toast],
  );
  const error = useCallback(
    (title: string, description?: string) => toast({ variant: 'error', title, description }),
    [toast],
  );
  const warning = useCallback(
    (title: string, description?: string) => toast({ variant: 'warning', title, description }),
    [toast],
  );
  const info = useCallback(
    (title: string, description?: string) => toast({ variant: 'info', title, description }),
    [toast],
  );

  const contextValue = useMemo(
    () => ({ toast, success, error, warning, info, dismiss }),
    [toast, success, error, warning, info, dismiss],
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}

      {/* Contenedor fijo en esquina superior derecha */}
      <div
        aria-live="polite"
        aria-label="Notificaciones del sistema"
        className="pointer-events-none fixed right-4 top-4 z-50 flex w-full max-w-sm flex-col gap-2.5"
      >
        {items.map((item) => {
          const style = VARIANT_STYLES[item.variant];
          const Icon = style.Icon;
          return (
            <div
              key={item.id}
              role="alert"
              className={`pointer-events-auto relative overflow-hidden rounded-xl border ${style.border} bg-white shadow-lg ring-1 ring-slate-900/5 transition-all`}
            >
              <div className={`absolute bottom-0 left-0 top-0 w-1.5 ${style.accent}`} />
              <div className="flex items-start gap-3 py-3.5 pl-4 pr-3">
                <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconColor}`} />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold leading-snug ${style.titleColor}`}>
                    {item.title}
                  </p>
                  {item.description && (
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Cerrar alerta"
                  className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
