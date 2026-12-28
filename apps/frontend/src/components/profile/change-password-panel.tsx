'use client';

import Link from 'next/link';
import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MonitorOff,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  changePasswordSchema,
  evaluatePasswordStrength,
} from '@cincod/shared-validation';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';
import { useAuthStore, type TenantSessionUser } from '@/stores/auth.store';

interface ChangePasswordResponse {
  message: string;
  hasPassword: boolean;
  revokedSessionsCount: number;
  accessToken?: string;
  user?: TenantSessionUser;
}

interface ChangePasswordPanelProps {
  hasPassword: boolean;
  readOnly?: boolean;
  onPasswordChanged?: () => void;
}

function generateSecurePassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*._-';
  const all = upper + lower + digits + symbols;

  const pick = (charset: string) => {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return charset[buf[0] % charset.length];
  };

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }

  // Fisher-Yates criptográfico
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

const STRENGTH_BAR_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-red-500',
  1: 'bg-orange-500',
  2: 'bg-amber-500',
  3: 'bg-emerald-500',
  4: 'bg-emerald-600',
};

const STRENGTH_TEXT_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'text-red-600',
  1: 'text-orange-600',
  2: 'text-amber-700',
  3: 'text-emerald-700',
  4: 'text-emerald-800',
};

export function ChangePasswordPanel({
  hasPassword,
  readOnly = false,
  onPasswordChanged,
}: ChangePasswordPanelProps) {
  const toast = useToast();
  const { tenantToken, setTenantSession, updateTenantUser } = useAuthStore();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true);

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [copiedGenerated, setCopiedGenerated] = useState(false);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const strength = useMemo(
    () => evaluatePasswordStrength(newPassword, hasPassword ? currentPassword : undefined),
    [newPassword, currentPassword, hasPassword],
  );

  const passwordsMatch =
    confirmPassword.length > 0 && newPassword.length > 0 && newPassword === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  const requirements = useMemo(() => {
    const base = [
      {
        key: 'minLength',
        label: 'Mínimo 8 caracteres (12+ recomendado)',
        ok: strength.checks.minLength,
      },
      {
        key: 'hasUppercase',
        label: 'Al menos una letra mayúscula (A–Z)',
        ok: strength.checks.hasUppercase,
      },
      {
        key: 'hasLowercase',
        label: 'Al menos una letra minúscula (a–z)',
        ok: strength.checks.hasLowercase,
      },
      {
        key: 'hasNumber',
        label: 'Al menos un número (0–9)',
        ok: strength.checks.hasNumber,
      },
      {
        key: 'hasSpecial',
        label: 'Al menos un carácter especial (!@#$%&*._-)',
        ok: strength.checks.hasSpecial,
      },
      {
        key: 'noSpaces',
        label: 'Sin espacios en blanco',
        ok: strength.checks.noSpaces,
      },
    ];

    if (hasPassword) {
      base.push({
        key: 'differentFromCurrent',
        label: 'Diferente a tu contraseña actual',
        ok: newPassword.length > 0 && strength.checks.differentFromCurrent,
      });
    }

    return base;
  }, [strength, hasPassword, newPassword.length]);

  const completedRequirementsCount = requirements.filter((r) => r.ok).length;

  function handleReset() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setCopiedGenerated(false);
    setErrors({});
  }

  function handleGeneratePassword() {
    if (readOnly) return;
    const generated = generateSecurePassword(14);
    setNewPassword(generated);
    setConfirmPassword(generated);
    setShowNew(true);
    setShowConfirm(true);
    setCopiedGenerated(false);
    setErrors((prev) => ({ ...prev, newPassword: '', confirmPassword: '' }));
    toast.info(
      'Contraseña segura generada',
      'Guárdala en un lugar seguro antes de confirmar el cambio.',
    );
  }

  async function handleCopyNewPassword() {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopiedGenerated(true);
      toast.success('Copiada al portapapeles');
      window.setTimeout(() => setCopiedGenerated(false), 2500);
    } catch {
      toast.warning('No se pudo copiar automáticamente', 'Cópiala manualmente desde el campo.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!tenantToken || readOnly) return;

    const fieldErrors: FieldErrors = {};
    if (hasPassword && !currentPassword) {
      fieldErrors.currentPassword = 'Ingresa tu contraseña actual.';
    }

    const parsed = changePasswordSchema.safeParse({
      currentPassword: hasPassword ? currentPassword : undefined,
      newPassword,
      confirmPassword,
      revokeOtherSessions,
    });

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.');
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = issue.message;
        }
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      toast.warning('Revisa los requisitos de seguridad', 'Corrige los campos marcados en rojo.');
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const res = await apiFetch<ChangePasswordResponse>('/api/auth/me/password', {
        method: 'POST',
        token: tenantToken,
        body: {
          ...(hasPassword ? { currentPassword } : {}),
          newPassword,
          confirmPassword,
          revokeOtherSessions,
        },
      });

      if (res.accessToken && res.user) {
        setTenantSession(res.accessToken, res.user);
      } else {
        updateTenantUser({ hasPassword: true });
      }

      handleReset();
      setLastUpdatedAt(new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }));
      onPasswordChanged?.();

      const sessionDetail =
        revokeOtherSessions && res.revokedSessionsCount > 0
          ? ` Se cerraron sesiones previas y tu sesión actual fue renovada.`
          : '';
      toast.success(
        hasPassword ? 'Contraseña actualizada' : 'Contraseña configurada',
        `${res.message}${sessionDetail}`,
      );
    } catch (err) {
      const serverErrors = extractFieldErrors(err);
      if (Object.keys(serverErrors).length > 0) {
        setErrors(serverErrors);
      }
      toast.error(
        'No se pudo actualizar la contraseña',
        err instanceof Error ? err.message : 'Verifica los datos ingresados.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Banner informativo de estado de contraseña */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-50 via-white to-blue-50/40 px-5 py-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
            style={{ backgroundColor: 'var(--brand-primary)' }}
          >
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {hasPassword ? 'Cambio de Contraseña Segura' : 'Configurar Contraseña Segura'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {hasPassword
                ? 'Actualiza tu clave de acceso verificando tu contraseña actual. Se almacena cifrada con Argon2id y queda registrada en auditoría.'
                : 'Tu cuenta ingresa actualmente con código OTP al correo. Define una contraseña robusta para habilitar el acceso con clave.'}
            </p>
          </div>
        </div>
        {lastUpdatedAt && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Actualizada hoy a las {lastUpdatedAt}
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Columna izquierda: Formulario */}
        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7"
        >
          {hasPassword && (
            <FormField
              label="Contraseña actual"
              required
              icon={Lock}
              error={errors.currentPassword}
            >
              <div className="relative">
                <input
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={readOnly || saving}
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (errors.currentPassword) {
                      setErrors((prev) => ({ ...prev, currentPassword: '' }));
                    }
                  }}
                  placeholder="Ingresa tu contraseña actual"
                  className={`${fieldInputClass(Boolean(errors.currentPassword))} pr-10 disabled:cursor-not-allowed disabled:bg-slate-100`}
                />
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => setShowCurrent((v) => !v)}
                  aria-label={showCurrent ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                >
                  {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </FormField>
          )}

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Nueva clave de acceso
              </span>
              {!readOnly && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleGeneratePassword}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-blue-800 transition hover:bg-blue-100 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    Generar segura
                  </button>
                  {newPassword && (
                    <button
                      type="button"
                      onClick={() => void handleCopyNewPassword()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      {copiedGenerated ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          Copiada
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copiar
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            <FormField
              label="Nueva contraseña"
              required
              icon={KeyRound}
              error={errors.newPassword}
            >
              <div className="relative">
                <input
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  disabled={readOnly || saving}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (errors.newPassword || errors.confirmPassword) {
                      setErrors((prev) => ({
                        ...prev,
                        newPassword: '',
                        confirmPassword: '',
                      }));
                    }
                  }}
                  placeholder="Mín. 8 caracteres, mayúscula, minúscula, número y símbolo"
                  className={`${fieldInputClass(Boolean(errors.newPassword))} pr-10 disabled:cursor-not-allowed disabled:bg-slate-100`}
                />
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => setShowNew((v) => !v)}
                  aria-label={showNew ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </FormField>

            {/* Medidor de fortaleza visual */}
            {newPassword.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600">Fortaleza de la contraseña</span>
                  <span className={`font-bold ${STRENGTH_TEXT_COLORS[strength.score]}`}>
                    {strength.label}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((segment) => {
                    const filled =
                      strength.score >= segment || (segment === 1 && newPassword.length > 0);
                    return (
                      <div
                        key={segment}
                        className={`h-1.5 rounded-full transition-all ${
                          filled ? STRENGTH_BAR_COLORS[strength.score] : 'bg-slate-200'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <FormField
            label="Confirmar nueva contraseña"
            required
            icon={ShieldCheck}
            error={
              errors.confirmPassword ||
              (passwordsMismatch ? 'La confirmación no coincide con la nueva contraseña.' : undefined)
            }
          >
            <div className="relative">
              <input
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={readOnly || saving}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errors.confirmPassword) {
                    setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                  }
                }}
                placeholder="Repite la nueva contraseña"
                className={`${fieldInputClass(Boolean(errors.confirmPassword || passwordsMismatch))} pr-10 disabled:cursor-not-allowed disabled:bg-slate-100`}
              />
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {passwordsMatch && !errors.confirmPassword && (
              <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Las contraseñas coinciden.
              </p>
            )}
          </FormField>

          {/* Opción de revocación de otras sesiones */}
          <label
            className={`flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition ${
              readOnly ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:bg-slate-100/70'
            }`}
          >
            <input
              type="checkbox"
              disabled={readOnly || saving}
              checked={revokeOtherSessions}
              onChange={(e) => setRevokeOtherSessions(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <MonitorOff className="h-3.5 w-3.5 text-slate-500" />
                Cerrar sesiones abiertas en otros dispositivos
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">
                Recomendado: revoca los tokens activos en otros navegadores o teléfonos y renueva tu
                sesión actual automáticamente.
              </span>
            </div>
          </label>

          {/* Barra de acciones */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <Link
              href="/setup-password"
              className="text-xs font-semibold text-blue-700 hover:underline"
            >
              ¿Olvidaste tu contraseña actual? Restablecer con código OTP
            </Link>

            {!readOnly && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving || (!currentPassword && !newPassword && !confirmPassword)}
                  onClick={handleReset}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Limpiar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" />
                  )}
                  {saving
                    ? 'Actualizando...'
                    : hasPassword
                      ? 'Actualizar contraseña'
                      : 'Guardar contraseña'}
                </button>
              </div>
            )}
          </div>
        </form>

        {/* Columna derecha: Lista de verificación de seguridad en vivo */}
        <aside className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Requisitos de Contraseña Segura
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  completedRequirementsCount === requirements.length
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {completedRequirementsCount} / {requirements.length}
              </span>
            </div>

            <ul className="mt-3.5 space-y-2.5">
              {requirements.map((item) => {
                const isDirty = newPassword.length > 0;
                return (
                  <li key={item.key} className="flex items-start gap-2 text-xs">
                    {item.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : isDirty ? (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                    ) : (
                      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                    )}
                    <span
                      className={
                        item.ok
                          ? 'font-semibold text-emerald-900'
                          : isDirty
                            ? 'text-slate-700'
                            : 'text-slate-500'
                      }
                    >
                      {item.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-xs text-blue-950">
            <p className="font-bold">Buenas prácticas institucionales</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-blue-900">
              <li>Evita reutilizar contraseñas de correos personales o redes sociales.</li>
              <li>Usa al menos 12 caracteres combinando letras, números y símbolos.</li>
              <li>
                Nunca compartas tu contraseña; cada usuario cuenta con trazabilidad individual en
                auditoría.
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
