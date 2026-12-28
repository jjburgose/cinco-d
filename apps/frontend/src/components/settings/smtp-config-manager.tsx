'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Hash,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  RefreshCw,
  Save,
  Send,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlink,
  User,
  XCircle,
} from 'lucide-react';
import {
  SMTP_PROVIDER_PRESET_CATALOG,
  smtpConfigUpsertSchema,
  type SmtpAuthMethod,
  type SmtpEncryptionMode,
  type SmtpProviderPreset,
} from '@cincod/shared-validation';
import {
  FormField,
  extractFieldErrors,
  fieldInputClass,
  type FieldErrors,
} from '@/components/ui/form-field';
import { FormTabs } from '@/components/ui/form-tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useToast } from '@/components/ui/toast-provider';
import { apiFetch } from '@/lib/api';

type SmtpEffectiveSource = 'TENANT_CUSTOM' | 'PLATFORM_GLOBAL' | 'ENV_FALLBACK' | 'DISABLED';

interface SmtpConfigView {
  enabled: boolean;
  providerPreset: SmtpProviderPreset;
  authMethod: SmtpAuthMethod;
  host: string;
  port: number;
  encryptionMode: SmtpEncryptionMode;
  requireAuth: boolean;
  username: string;
  hasPassword: boolean;
  oauthClientId: string;
  hasOauthClientSecret: boolean;
  oauthConnected: boolean;
  oauthConnectedEmail: string | null;
  oauthConnectedAt: string | null;
  fromName: string;
  fromEmail: string;
  replyToEmail: string;
  connectionTimeoutMs: number;
  allowSelfSignedTls: boolean;
  lastTestedAt: string | null;
  lastTestStatus: 'SUCCESS' | 'FAILED' | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
}

interface SmtpEncryptionKeyStatus {
  usesDedicatedKey: boolean;
  envVarName: 'SMTP_ENCRYPTION_KEY' | 'APP_KEK_V1';
  keyVersion: number;
}

interface GoogleOAuthSetupInfo {
  envConfigured: boolean;
  envClientIdPreview: string | null;
  redirectUri: string;
  jsOrigin: string;
  scopes: string[];
}

interface PlatformSmtpSummary {
  config: SmtpConfigView;
  effectiveSource: SmtpEffectiveSource;
  encryptionKeyStatus: SmtpEncryptionKeyStatus;
  googleOAuth: GoogleOAuthSetupInfo;
  envFallback: {
    enabled: boolean;
    host: string;
    port: number;
    fromAddress: string;
  };
}

interface TenantSmtpSummary {
  config: SmtpConfigView;
  effectiveSource: SmtpEffectiveSource;
  encryptionKeyStatus: SmtpEncryptionKeyStatus;
  googleOAuth: GoogleOAuthSetupInfo;
  platformFallback: {
    available: boolean;
    source: 'PLATFORM_GLOBAL' | 'ENV_FALLBACK' | 'DISABLED';
    fromName: string | null;
  };
}

interface SmtpTestResult {
  ok: boolean;
  source: SmtpEffectiveSource;
  authMethod: SmtpAuthMethod;
  host: string;
  port: number;
  encryptionMode: SmtpEncryptionMode;
  sentTo: string;
  messageId: string | null;
  latencyMs: number;
  verifiedAt: string;
  message: string;
}

interface SmtpConfigManagerProps {
  mode: 'SUPERADMIN' | 'TENANT';
  token: string;
  defaultTestEmail?: string | null;
  schoolName?: string | null;
  readOnly?: boolean;
}

const SOURCE_LABELS: Record<
  SmtpEffectiveSource,
  { label: string; tone: 'emerald' | 'blue' | 'amber' | 'slate' }
> = {
  TENANT_CUSTOM: { label: 'SMTP Propio del Colegio', tone: 'emerald' },
  PLATFORM_GLOBAL: { label: 'SMTP Global de Plataforma', tone: 'blue' },
  ENV_FALLBACK: { label: 'Respaldo .env del Servidor', tone: 'amber' },
  DISABLED: { label: 'Sin envío SMTP activo', tone: 'slate' },
};

const ENCRYPTION_OPTIONS: Array<{ value: SmtpEncryptionMode; label: string }> = [
  { value: 'STARTTLS', label: 'STARTTLS — Puerto 587 (Recomendado)' },
  { value: 'SSL_TLS', label: 'SSL / TLS directo — Puerto 465' },
  { value: 'NONE', label: 'Sin cifrado — Solo red local / Mailpit' },
];

export function SmtpConfigManager({
  mode,
  token,
  defaultTestEmail,
  schoolName,
  readOnly = false,
}: SmtpConfigManagerProps) {
  const isDark = mode === 'SUPERADMIN';
  const endpointBase = mode === 'SUPERADMIN' ? '/api/superadmin/smtp' : '/api/admin/smtp';
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<'SERVER' | 'TEST'>('SERVER');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showOauthSecret, setShowOauthSecret] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [platformMeta, setPlatformMeta] = useState<PlatformSmtpSummary['envFallback'] | null>(null);
  const [tenantFallback, setTenantFallback] = useState<TenantSmtpSummary['platformFallback'] | null>(
    null,
  );
  const [googleInfo, setGoogleInfo] = useState<GoogleOAuthSetupInfo | null>(null);
  const [effectiveSource, setEffectiveSource] = useState<SmtpEffectiveSource>('DISABLED');
  const [keyStatus, setKeyStatus] = useState<SmtpEncryptionKeyStatus | null>(null);

  const [form, setForm] = useState<SmtpConfigView>({
    enabled: false,
    providerPreset: 'CUSTOM',
    authMethod: 'PASSWORD',
    host: '',
    port: 587,
    encryptionMode: 'STARTTLS',
    requireAuth: true,
    username: '',
    hasPassword: false,
    oauthClientId: '',
    hasOauthClientSecret: false,
    oauthConnected: false,
    oauthConnectedEmail: null,
    oauthConnectedAt: null,
    fromName: schoolName || 'CINCO D',
    fromEmail: 'no-reply@cincod.edu.co',
    replyToEmail: '',
    connectionTimeoutMs: 10000,
    allowSelfSignedTls: false,
    lastTestedAt: null,
    lastTestStatus: null,
    lastTestMessage: null,
    updatedAt: null,
  });

  const [smtpPassword, setSmtpPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [clearOauthClientSecret, setClearOauthClientSecret] = useState(false);
  const [googleLoginHint, setGoogleLoginHint] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  const [testEmail, setTestEmail] = useState(defaultTestEmail ?? '');
  const [testUseUnsavedForm, setTestUseUnsavedForm] = useState(false);
  const [testErrors, setTestErrors] = useState<FieldErrors>({});
  const [lastTestResult, setLastTestResult] = useState<SmtpTestResult | null>(null);
  const handledOAuthCallbackRef = useRef(false);

  useEffect(() => {
    if (!testEmail && defaultTestEmail) {
      setTestEmail(defaultTestEmail);
    }
  }, [defaultTestEmail, testEmail]);

  const applySummary = useCallback((data: PlatformSmtpSummary | TenantSmtpSummary) => {
    setForm(data.config);
    setEffectiveSource(data.effectiveSource);
    setKeyStatus(data.encryptionKeyStatus);
    setGoogleInfo(data.googleOAuth);
    setSmtpPassword('');
    setClearPassword(false);
    setOauthClientSecret('');
    setClearOauthClientSecret(false);
    setGoogleLoginHint(
      data.config.oauthConnectedEmail ||
        data.config.username ||
        (data.config.fromEmail !== 'no-reply@cincod.edu.co' ? data.config.fromEmail : ''),
    );
    if ('envFallback' in data) {
      setPlatformMeta(data.envFallback);
    }
    if ('platformFallback' in data) {
      setTenantFallback(data.platformFallback);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<PlatformSmtpSummary | TenantSmtpSummary>(endpointBase, { token });
      applySummary(data);
    } catch (err) {
      toast.error(
        'No se pudo cargar la configuración SMTP',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setLoading(false);
    }
  }, [endpointBase, token, applySummary, toast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  // Leer resultado de retorno tras autorizar en Google OAuth 2.0
  useEffect(() => {
    if (handledOAuthCallbackRef.current || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const status = url.searchParams.get('oauth_status');
    if (!status) return;

    handledOAuthCallbackRef.current = true;
    const email = url.searchParams.get('oauth_email');
    const errorMsg = url.searchParams.get('oauth_error');

    if (status === 'connected') {
      toast.success(
        'Google OAuth 2.0 conectado',
        email
          ? `Cuenta ${email} autorizada y lista para enviar correos por SMTP XOAUTH2.`
          : 'Cuenta Google autorizada correctamente.',
      );
      void loadConfig();
    } else if (status === 'error') {
      toast.error(
        'Error al conectar con Google OAuth 2.0',
        errorMsg || 'No se completó la autorización en Google.',
      );
    }

    url.searchParams.delete('oauth_status');
    url.searchParams.delete('oauth_email');
    url.searchParams.delete('oauth_error');
    window.history.replaceState({}, '', url.toString());
  }, [toast, loadConfig]);

  const selectedPresetSpec = useMemo(
    () =>
      SMTP_PROVIDER_PRESET_CATALOG.find((p) => p.code === form.providerPreset) ??
      SMTP_PROVIDER_PRESET_CATALOG[0],
    [form.providerPreset],
  );

  function handleSelectAuthMethod(nextMethod: SmtpAuthMethod) {
    if (readOnly) return;
    setForm((prev) => {
      if (nextMethod === 'GOOGLE_OAUTH2') {
        return {
          ...prev,
          authMethod: 'GOOGLE_OAUTH2',
          providerPreset: 'GMAIL',
          host: 'smtp.gmail.com',
          port: 465,
          encryptionMode: 'SSL_TLS',
          requireAuth: true,
        };
      }
      return {
        ...prev,
        authMethod: 'PASSWORD',
      };
    });
    setErrors({});
  }

  function handleSelectPreset(code: SmtpProviderPreset) {
    const preset = SMTP_PROVIDER_PRESET_CATALOG.find((p) => p.code === code);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      providerPreset: code,
      host: code === 'CUSTOM' ? prev.host : preset.host,
      port: preset.port,
      encryptionMode: preset.encryptionMode,
      requireAuth: preset.requireAuth,
    }));
    setErrors((prev) => ({ ...prev, host: '', port: '', username: '' }));
  }

  function handleSelectEncryption(nextMode: SmtpEncryptionMode) {
    setForm((prev) => {
      let nextPort = prev.port;
      if (nextMode === 'SSL_TLS' && (prev.port === 587 || prev.port === 25 || prev.port === 1026)) {
        nextPort = 465;
      } else if (nextMode === 'STARTTLS' && (prev.port === 465 || prev.port === 1026)) {
        nextPort = 587;
      }
      return { ...prev, encryptionMode: nextMode, port: nextPort };
    });
  }

  async function handleCopyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success('Copiado al portapapeles');
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      toast.warning('No se pudo copiar automáticamente');
    }
  }

  async function handleConnectGoogleOAuth() {
    if (readOnly || connectingGoogle) return;
    setErrors({});
    setConnectingGoogle(true);
    try {
      const res = await apiFetch<{ authUrl: string; redirectUri: string }>(
        `${endpointBase}/oauth/google/start`,
        {
          method: 'POST',
          token,
          body: {
            loginHint: googleLoginHint.trim() || undefined,
            oauthClientId: form.oauthClientId.trim() || undefined,
            oauthClientSecret: oauthClientSecret.trim() || undefined,
            fromName: form.fromName.trim() || undefined,
            fromEmail:
              googleLoginHint.trim() ||
              (form.fromEmail !== 'no-reply@cincod.edu.co' ? form.fromEmail.trim() : undefined),
            returnOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
          },
        },
      );
      window.location.assign(res.authUrl);
    } catch (err) {
      const fieldErrs = extractFieldErrors(err);
      if (Object.keys(fieldErrs).length > 0) {
        setErrors(fieldErrs);
      }
      toast.error(
        'No se pudo iniciar Google OAuth 2.0',
        err instanceof Error ? err.message : '',
      );
      setConnectingGoogle(false);
    }
  }

  async function handleDisconnectGoogleOAuth() {
    if (readOnly || disconnectingGoogle) return;
    if (
      !window.confirm(
        '¿Deseas revocar y desconectar la cuenta Google OAuth 2.0? Se detendrá el envío por esta cuenta hasta que vuelvas a autorizarla.',
      )
    ) {
      return;
    }

    setDisconnectingGoogle(true);
    try {
      const updated = await apiFetch<PlatformSmtpSummary | TenantSmtpSummary>(
        `${endpointBase}/oauth/google`,
        { method: 'DELETE', token },
      );
      applySummary(updated);
      toast.info('Cuenta Google desconectada', 'El token OAuth 2.0 fue revocado y eliminado.');
    } catch (err) {
      toast.error(
        'No se pudo desconectar la cuenta Google',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setDisconnectingGoogle(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;

    const payload = {
      enabled: form.enabled,
      providerPreset: form.authMethod === 'GOOGLE_OAUTH2' ? 'GMAIL' : form.providerPreset,
      authMethod: form.authMethod,
      host: form.host.trim() || (form.authMethod === 'GOOGLE_OAUTH2' ? 'smtp.gmail.com' : ''),
      port: Number(form.port),
      encryptionMode: form.encryptionMode,
      requireAuth: form.authMethod === 'GOOGLE_OAUTH2' ? true : form.requireAuth,
      username:
        form.authMethod === 'GOOGLE_OAUTH2'
          ? (form.oauthConnectedEmail || googleLoginHint || form.username).trim() || null
          : form.username.trim() || null,
      smtpPassword: smtpPassword.trim() ? smtpPassword : undefined,
      clearPassword,
      oauthClientId: form.oauthClientId.trim() || null,
      oauthClientSecret: oauthClientSecret.trim() ? oauthClientSecret : undefined,
      clearOauthClientSecret,
      fromName: form.fromName.trim(),
      fromEmail: form.fromEmail.trim().toLowerCase(),
      replyToEmail: form.replyToEmail.trim() || null,
      connectionTimeoutMs: Number(form.connectionTimeoutMs),
      allowSelfSignedTls: form.allowSelfSignedTls,
    };

    const parsed = smtpConfigUpsertSchema.safeParse(payload);
    const nextErrors: FieldErrors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.');
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
    }

    const willHavePassword =
      (!clearPassword && form.hasPassword) || smtpPassword.trim().length > 0;
    if (
      payload.enabled &&
      payload.authMethod === 'PASSWORD' &&
      payload.requireAuth &&
      !willHavePassword &&
      !nextErrors.smtpPassword
    ) {
      nextErrors.smtpPassword =
        'Ingresa la contraseña o API key SMTP cuando la autenticación está activa.';
    }

    if (payload.enabled && payload.authMethod === 'GOOGLE_OAUTH2' && !form.oauthConnected) {
      toast.warning(
        'Falta autorizar la cuenta Google',
        'Haz clic en "Conectar con Google (OAuth 2.0)" para autorizar el correo antes de activar el envío.',
      );
      return;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setActiveTab('SERVER');
      toast.warning('Revisa los campos marcados', 'Corrige los datos SMTP antes de guardar.');
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const updated = await apiFetch<PlatformSmtpSummary | TenantSmtpSummary>(endpointBase, {
        method: 'PATCH',
        token,
        body: payload,
      });
      applySummary(updated);
      toast.success(
        'Configuración SMTP guardada',
        form.enabled
          ? 'Credenciales cifradas con AES-256-GCM y aplicadas en vivo.'
          : mode === 'TENANT'
            ? 'SMTP propio desactivado. El colegio usará el servidor global de plataforma.'
            : 'SMTP global desactivado.',
      );
    } catch (err) {
      const fieldErrs = extractFieldErrors(err);
      if (Object.keys(fieldErrs).length > 0) {
        setErrors(fieldErrs);
      }
      toast.error(
        'No se pudo guardar la configuración SMTP',
        err instanceof Error ? err.message : '',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRunTest(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail.trim())) {
      setTestErrors({ recipientEmail: 'Ingresa un correo electrónico destinatario válido.' });
      toast.warning('Correo inválido');
      return;
    }

    const useUnsaved = testUseUnsavedForm && form.authMethod === 'PASSWORD' && form.enabled;
    if (useUnsaved && form.host.trim().length < 3) {
      setTestErrors({ recipientEmail: '' });
      toast.warning(
        'Falta el host SMTP en el formulario',
        'Completa los datos del servidor en la primera pestaña o desmarca probar sin guardar.',
      );
      return;
    }

    setTestErrors({});
    setTesting(true);
    setLastTestResult(null);
    try {
      const body = useUnsaved
        ? {
            recipientEmail: testEmail.trim().toLowerCase(),
            useSavedConfig: false,
            overrideConfig: {
              host: form.host.trim(),
              port: Number(form.port),
              encryptionMode: form.encryptionMode,
              requireAuth: form.requireAuth,
              username: form.username.trim() || null,
              smtpPassword: smtpPassword.trim() ? smtpPassword : undefined,
              fromName: form.fromName.trim() || 'CINCO D',
              fromEmail: form.fromEmail.trim().toLowerCase(),
              replyToEmail: form.replyToEmail.trim() || null,
              connectionTimeoutMs: Number(form.connectionTimeoutMs),
              allowSelfSignedTls: form.allowSelfSignedTls,
            },
          }
        : {
            recipientEmail: testEmail.trim().toLowerCase(),
            useSavedConfig: true,
          };

      const res = await apiFetch<SmtpTestResult>(`${endpointBase}/test`, {
        method: 'POST',
        token,
        body,
      });
      setLastTestResult(res);
      if (res.ok) {
        toast.success('Prueba SMTP exitosa', res.message);
      } else {
        toast.error('Prueba SMTP fallida', res.message);
      }

      const refreshed = await apiFetch<PlatformSmtpSummary | TenantSmtpSummary>(endpointBase, {
        token,
      }).catch(() => null);
      if (refreshed) {
        setForm((prev) => ({
          ...prev,
          lastTestedAt: refreshed.config.lastTestedAt,
          lastTestStatus: refreshed.config.lastTestStatus,
          lastTestMessage: refreshed.config.lastTestMessage,
        }));
      }
    } catch (err) {
      setTestErrors(extractFieldErrors(err));
      toast.error('Error al probar SMTP', err instanceof Error ? err.message : '');
    } finally {
      setTesting(false);
    }
  }

  const cardClass = isDark
    ? 'rounded-2xl border border-slate-800 bg-slate-900/80 p-6 text-slate-100 shadow-lg'
    : 'rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm';
  const subCardClass = isDark
    ? 'rounded-xl border border-slate-800 bg-slate-950/70 p-4'
    : 'rounded-xl border border-slate-200 bg-slate-50/70 p-4';
  const mutedTextClass = isDark ? 'text-slate-400' : 'text-slate-500';

  const sourceMeta = SOURCE_LABELS[effectiveSource];
  const sourceBadgeClass =
    sourceMeta.tone === 'emerald'
      ? isDark
        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
      : sourceMeta.tone === 'blue'
        ? isDark
          ? 'border-blue-500/30 bg-blue-500/15 text-blue-300'
          : 'border-blue-200 bg-blue-50 text-blue-800'
        : sourceMeta.tone === 'amber'
          ? isDark
            ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
            : 'border-amber-200 bg-amber-50 text-amber-900'
          : isDark
            ? 'border-slate-700 bg-slate-800 text-slate-300'
            : 'border-slate-200 bg-slate-100 text-slate-600';

  const selectClass = isDark
    ? 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white'
    : 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';

  const isOAuth = form.authMethod === 'GOOGLE_OAUTH2';
  const fieldsDisabled = readOnly || saving || (!form.enabled && !isOAuth);

  return (
    <div className={cardClass}>
      {/* Cabecera */}
      <div
        className={`flex flex-wrap items-start justify-between gap-4 border-b pb-4 ${
          isDark ? 'border-slate-800' : 'border-slate-100'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
            style={{ backgroundColor: isDark ? '#2563EB' : 'var(--brand-primary)' }}
          >
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold">
              {mode === 'SUPERADMIN'
                ? 'Correo SMTP Global de Plataforma'
                : 'Configuración de Correo Saliente (SMTP)'}
            </h1>
            <p className={`mt-0.5 text-xs ${mutedTextClass}`}>
              {mode === 'SUPERADMIN'
                ? 'Configura el servidor SMTP compartido por toda la plataforma (Google OAuth 2.0 XOAUTH2 o SMTP estándar) para colegios sin SMTP propio.'
                : 'Configura un servidor SMTP exclusivo del colegio (Google OAuth 2.0 o SMTP estándar) o hereda automáticamente el SMTP global de CINCO D.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadConfig()}
          disabled={loading}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
            isDark
              ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recargar
        </button>
      </div>

      {/* Franja de estado de envío + cifrado .env */}
      {!loading && (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className={subCardClass}>
            <p className={`text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>
              Motor de envío activo
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${sourceBadgeClass}`}
              >
                <Globe className="h-3 w-3" />
                {sourceMeta.label}
              </span>
              {form.enabled && (
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    isOAuth
                      ? isDark
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'bg-indigo-100 text-indigo-800'
                      : isDark
                        ? 'bg-slate-800 text-slate-300'
                        : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {isOAuth ? 'Google OAuth 2.0' : 'SMTP Clave'}
                </span>
              )}
            </div>
            {mode === 'TENANT' && tenantFallback && (
              <p className={`mt-1.5 text-[11px] ${mutedTextClass}`}>
                {tenantFallback.available
                  ? `Respaldo disponible (${tenantFallback.source === 'PLATFORM_GLOBAL' ? 'SMTP Global' : '.env'}).`
                  : 'Sin servidor global activo: configura SMTP propio o Google OAuth 2.0.'}
              </p>
            )}
            {mode === 'SUPERADMIN' && platformMeta && (
              <p className={`mt-1.5 text-[11px] ${mutedTextClass}`}>
                Respaldo .env:{' '}
                {platformMeta.enabled
                  ? `${platformMeta.host}:${platformMeta.port}`
                  : 'Desactivado (SMTP_ENABLED=false)'}
              </p>
            )}
          </div>

          <div className={subCardClass}>
            <p className={`text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>
              Protección de credenciales (.env)
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  keyStatus?.usesDedicatedKey
                    ? isDark
                      ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : isDark
                      ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <ShieldCheck className="h-3 w-3" />
                AES-256-GCM · {keyStatus?.envVarName ?? 'SMTP_ENCRYPTION_KEY'}
              </span>
            </div>
            <p className={`mt-1.5 text-[11px] ${mutedTextClass}`}>
              {keyStatus?.usesDedicatedKey
                ? 'Clave dedicada SMTP_ENCRYPTION_KEY activa en .env (cifra contraseñas y tokens OAuth).'
                : 'Usando respaldo APP_KEK_V1. Define SMTP_ENCRYPTION_KEY (64 hex) en .env.'}
            </p>
          </div>

          <div className={subCardClass}>
            <p className={`text-[10px] font-bold uppercase tracking-wider ${mutedTextClass}`}>
              Última verificación SMTP
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              {form.lastTestStatus === 'SUCCESS' ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isDark
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  Exitosa
                </span>
              ) : form.lastTestStatus === 'FAILED' ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    isDark ? 'bg-red-500/15 text-red-300' : 'bg-red-100 text-red-800'
                  }`}
                >
                  <XCircle className="h-3 w-3" />
                  Fallida
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  Sin probar aún
                </span>
              )}
            </div>
            <p
              className={`mt-1.5 truncate text-[11px] ${mutedTextClass}`}
              title={form.lastTestMessage ?? ''}
            >
              {form.lastTestedAt
                ? `${new Date(form.lastTestedAt).toLocaleString('es-CO')}`
                : 'Usa la pestaña Probar Conexión para verificar el envío.'}
            </p>
          </div>
        </div>
      )}

      {/* Pestañas FormTabs */}
      <div className="mt-5">
        <FormTabs
          dark={isDark}
          activeTab={activeTab}
          onChange={(id) => setActiveTab(id as 'SERVER' | 'TEST')}
          tabs={[
            {
              id: 'SERVER',
              label: 'Servidor y Credenciales SMTP',
              icon: Server,
              hasError: Object.keys(errors).length > 0,
            },
            {
              id: 'TEST',
              label: 'Probar Conexión y Envío',
              icon: Send,
              hasError: Object.keys(testErrors).length > 0,
            },
          ]}
        />
      </div>

      {loading ? (
        <div className="flex justify-center py-14">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-300 border-t-blue-600" />
        </div>
      ) : activeTab === 'SERVER' ? (
        <form noValidate onSubmit={(e) => void handleSave(e)} className="mt-5 space-y-5">
          {/* Interruptor principal */}
          <label
            className={`flex items-start gap-3 rounded-xl border p-4 transition ${
              isDark
                ? 'border-slate-700 bg-slate-950/80 hover:border-slate-600'
                : 'border-slate-200 bg-blue-50/40 hover:border-blue-300'
            } ${readOnly ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
          >
            <input
              type="checkbox"
              disabled={readOnly || saving}
              checked={form.enabled}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, enabled: e.target.checked }));
                setErrors({});
              }}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-bold">
                {mode === 'SUPERADMIN'
                  ? 'Habilitar servidor SMTP global de plataforma'
                  : 'Usar servidor SMTP propio para este colegio'}
              </span>
              <span className={`mt-0.5 block text-xs leading-relaxed ${mutedTextClass}`}>
                {mode === 'SUPERADMIN'
                  ? 'Al activarlo, los correos OTP y notificaciones de la plataforma saldrán por esta configuración.'
                  : 'Actívalo para enviar correos desde la cuenta propia del colegio. Si se desactiva, hereda el SMTP global de CINCO D.'}
              </span>
            </div>
          </label>

          {/* Selector de método de autenticación: Google OAuth 2.0 vs Contraseña SMTP */}
          <div>
            <p className={`mb-2 text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
              Método de autenticación SMTP
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <button
                type="button"
                disabled={readOnly || saving}
                onClick={() => handleSelectAuthMethod('GOOGLE_OAUTH2')}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  isOAuth
                    ? isDark
                      ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/40'
                      : 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/20'
                    : isDark
                      ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    isOAuth
                      ? 'bg-blue-600 text-white'
                      : isDark
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <ShieldCheck className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold">Google OAuth 2.0 (Gmail / Workspace)</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isDark
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      XOAUTH2
                    </span>
                  </div>
                  <p className={`mt-0.5 text-[11px] leading-relaxed ${mutedTextClass}`}>
                    Autorización directa en Google sin guardar tu contraseña. Token renovado
                    automáticamente y cifrado con AES-256-GCM.
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={readOnly || saving}
                onClick={() => handleSelectAuthMethod('PASSWORD')}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  !isOAuth
                    ? isDark
                      ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/40'
                      : 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/20'
                    : isDark
                      ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    !isOAuth
                      ? 'bg-blue-600 text-white'
                      : isDark
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <KeyRound className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="block text-xs font-bold">
                    SMTP Estándar (Usuario + Contraseña / API Key)
                  </span>
                  <p className={`mt-0.5 text-[11px] leading-relaxed ${mutedTextClass}`}>
                    Compatible con Outlook/M365, Brevo, Resend, Mailgun, Amazon SES, cPanel, Mailpit
                    o Gmail con App Password.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* ================================================================= */}
          {/* BLOQUE GOOGLE OAUTH 2.0 (XOAUTH2)                                 */}
          {/* ================================================================= */}
          {isOAuth ? (
            <div className="space-y-4">
              {/* Estado de cuenta conectada / Botón conectar */}
              <div
                className={`rounded-2xl border p-5 ${
                  form.oauthConnected
                    ? isDark
                      ? 'border-emerald-500/35 bg-emerald-500/10'
                      : 'border-emerald-200 bg-emerald-50/60'
                    : isDark
                      ? 'border-slate-700 bg-slate-950/80'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        form.oauthConnected
                          ? 'bg-emerald-600 text-white'
                          : isDark
                            ? 'bg-blue-600/20 text-blue-300'
                            : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {form.oauthConnected ? (
                        <CheckCircle2 className="h-5 w-5" />
                      ) : (
                        <Link2 className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold">
                        {form.oauthConnected
                          ? 'Cuenta Google autorizada correctamente'
                          : 'Conectar cuenta de Gmail / Google Workspace'}
                      </h3>
                      {form.oauthConnected ? (
                        <div className="mt-1 space-y-0.5 text-xs">
                          <p className="font-mono font-bold">{form.oauthConnectedEmail}</p>
                          <p className={`text-[11px] ${mutedTextClass}`}>
                            Conectada el{' '}
                            {form.oauthConnectedAt
                              ? new Date(form.oauthConnectedAt).toLocaleString('es-CO')
                              : '—'}{' '}
                            · Servidor: smtp.gmail.com:465 (SSL/TLS + XOAUTH2)
                          </p>
                        </div>
                      ) : (
                        <p className={`mt-0.5 text-xs ${mutedTextClass}`}>
                          Autoriza la cuenta (p. ej. <code>no.reply.nexuscloud@gmail.com</code>) para
                          generar y cifrar el Refresh Token OAuth 2.0 automáticamente.
                        </p>
                      )}
                    </div>
                  </div>

                  {!readOnly && (
                    <div className="flex flex-wrap items-center gap-2">
                      {form.oauthConnected && (
                        <button
                          type="button"
                          disabled={disconnectingGoogle}
                          onClick={() => void handleDisconnectGoogleOAuth()}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                            isDark
                              ? 'border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                              : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                          }`}
                        >
                          {disconnectingGoogle ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Unlink className="h-3.5 w-3.5" />
                          )}
                          Desconectar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={connectingGoogle}
                        onClick={() => void handleConnectGoogleOAuth()}
                        className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-500 disabled:opacity-50"
                      >
                        {connectingGoogle ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="h-3.5 w-3.5" />
                        )}
                        {connectingGoogle
                          ? 'Redirigiendo a Google...'
                          : form.oauthConnected
                            ? 'Reconectar cuenta Google'
                            : 'Conectar con Google (OAuth 2.0)'}
                      </button>
                    </div>
                  )}
                </div>

                {!readOnly && (
                  <div className="mt-4 max-w-md">
                    <FormField
                      dark={isDark}
                      label="Correo Google sugerido (login_hint)"
                      icon={Mail}
                      hint="Preselecciona automáticamente esta cuenta en la pantalla de autorización de Google."
                    >
                      <input
                        type="email"
                        value={googleLoginHint}
                        onChange={(e) => setGoogleLoginHint(e.target.value)}
                        placeholder="no.reply.nexuscloud@gmail.com"
                        className={fieldInputClass(false, isDark)}
                      />
                    </FormField>
                  </div>
                )}
              </div>

              {/* URLs exactas para pegar en Google Cloud Console */}
              {googleInfo && (
                <div className={`space-y-3 ${subCardClass}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold">
                        URLs para configurar en Google Cloud Console (Cliente OAuth 2.0 — Aplicación
                        Web)
                      </p>
                      <p className={`mt-0.5 text-[11px] ${mutedTextClass}`}>
                        Copia y pega exactamente estos valores en Credenciales → ID de cliente OAuth
                        2.0. Una sola URI funciona para SuperAdmin y todos los colegios.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <p className={`mb-1 text-[11px] font-semibold ${mutedTextClass}`}>
                        Orígenes de JavaScript autorizados
                      </p>
                      <div className="flex items-center gap-1.5">
                        <code
                          className={`flex-1 truncate rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                            isDark
                              ? 'border-slate-700 bg-slate-900 text-blue-300'
                              : 'border-slate-200 bg-white text-slate-800'
                          }`}
                          title={googleInfo.jsOrigin}
                        >
                          {googleInfo.jsOrigin}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyValue('jsOrigin', googleInfo.jsOrigin)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                            isDark
                              ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {copiedKey === 'jsOrigin' ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copiar
                        </button>
                      </div>
                    </div>

                    <div>
                      <p className={`mb-1 text-[11px] font-semibold ${mutedTextClass}`}>
                        URI de redireccionamiento autorizado
                      </p>
                      <div className="flex items-center gap-1.5">
                        <code
                          className={`flex-1 truncate rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                            isDark
                              ? 'border-slate-700 bg-slate-900 text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-800'
                          }`}
                          title={googleInfo.redirectUri}
                        >
                          {googleInfo.redirectUri}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyValue('redirectUri', googleInfo.redirectUri)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                            isDark
                              ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {copiedKey === 'redirectUri' ? (
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          Copiar
                        </button>
                      </div>
                    </div>
                  </div>

                  <p className={`text-[11px] leading-relaxed ${mutedTextClass}`}>
                    <strong>Consejo importante:</strong> Habilita la <strong>Gmail API</strong> en
                    tu proyecto de Google Cloud y agrega{' '}
                    <code>{googleLoginHint || 'no.reply.nexuscloud@gmail.com'}</code> en{' '}
                    <em>Usuarios de prueba</em> (o publica la app en <em>Producción</em> para evitar
                    que el token caduque a los 7 días).
                  </p>
                </div>
              )}

              {/* Credenciales Client ID / Client Secret (desde .env o personalizadas en BD) */}
              <div className={`space-y-3 ${subCardClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold">
                      Credenciales de Aplicación Google OAuth 2.0 (Client ID y Client Secret)
                    </p>
                    <p className={`mt-0.5 text-[11px] ${mutedTextClass}`}>
                      {googleInfo?.envConfigured
                        ? `Credenciales globales detectadas en .env (${googleInfo.envClientIdPreview}). Puedes dejar estos campos vacíos para usar el .env o ingresar credenciales propias.`
                        : 'Configura GOOGLE_OAUTH_CLIENT_ID y GOOGLE_OAUTH_CLIENT_SECRET en el archivo .env, o ingrésalos aquí (se guardan cifrados con SMTP_ENCRYPTION_KEY).'}
                    </p>
                  </div>
                  {googleInfo?.envConfigured && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        isDark
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      Activas en .env
                    </span>
                  )}
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    dark={isDark}
                    label="Google Client ID (opcional si está en .env)"
                    icon={KeyRound}
                    error={errors.oauthClientId}
                  >
                    <input
                      type="text"
                      disabled={readOnly || saving}
                      value={form.oauthClientId}
                      onChange={(e) => {
                        setForm((prev) => ({ ...prev, oauthClientId: e.target.value }));
                        if (errors.oauthClientId) setErrors((p) => ({ ...p, oauthClientId: '' }));
                      }}
                      placeholder={
                        googleInfo?.envConfigured
                          ? `Heredado de .env (${googleInfo.envClientIdPreview})`
                          : '1234567890-xxxx.apps.googleusercontent.com'
                      }
                      className={fieldInputClass(Boolean(errors.oauthClientId), isDark)}
                    />
                  </FormField>

                  <FormField
                    dark={isDark}
                    label="Google Client Secret (opcional si está en .env)"
                    icon={Lock}
                    error={errors.oauthClientSecret}
                    hint={
                      form.hasOauthClientSecret && !clearOauthClientSecret
                        ? 'Client Secret propio cifrado guardado. Déjalo vacío para conservarlo.'
                        : 'Se cifra con AES-256-GCM usando SMTP_ENCRYPTION_KEY.'
                    }
                  >
                    <div className="relative">
                      <input
                        type={showOauthSecret ? 'text' : 'password'}
                        autoComplete="new-password"
                        disabled={readOnly || saving}
                        value={oauthClientSecret}
                        onChange={(e) => {
                          setOauthClientSecret(e.target.value);
                          if (clearOauthClientSecret) setClearOauthClientSecret(false);
                          if (errors.oauthClientSecret) {
                            setErrors((p) => ({ ...p, oauthClientSecret: '' }));
                          }
                        }}
                        placeholder={
                          form.hasOauthClientSecret && !clearOauthClientSecret
                            ? '•••••••••••• (cifrado en BD)'
                            : googleInfo?.envConfigured
                              ? 'Heredado de .env'
                              : 'GOCSPX-...'
                        }
                        className={`${fieldInputClass(Boolean(errors.oauthClientSecret), isDark)} pr-10`}
                      />
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => setShowOauthSecret((v) => !v)}
                        aria-label={
                          showOauthSecret ? 'Ocultar Client Secret' : 'Mostrar Client Secret'
                        }
                        className={`absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 transition ${
                          isDark
                            ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                            : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                        }`}
                      >
                        {showOauthSecret ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {form.hasOauthClientSecret && !readOnly && (
                      <div className="mt-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setClearOauthClientSecret((v) => !v);
                            setOauthClientSecret('');
                          }}
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                            clearOauthClientSecret
                              ? 'text-amber-600 hover:underline'
                              : 'text-red-500 hover:underline'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                          {clearOauthClientSecret
                            ? 'Cancelar borrado'
                            : 'Borrar Client Secret propio'}
                        </button>
                      </div>
                    )}
                  </FormField>
                </div>
              </div>
            </div>
          ) : (
            /* ================================================================= */
            /* BLOQUE SMTP ESTÁNDAR (USUARIO + CONTRASEÑA / API KEY)             */
            /* ================================================================= */
            <div className={`space-y-4 ${!form.enabled ? 'opacity-65' : ''}`}>
              <div className="grid gap-4 md:grid-cols-2">
                <FormField
                  dark={isDark}
                  label="Proveedor / Plantilla rápida"
                  icon={SlidersHorizontal}
                  hint={selectedPresetSpec.hint}
                >
                  <SearchableSelect
                    disabled={fieldsDisabled}
                    value={form.providerPreset}
                    onChange={(e) => handleSelectPreset(e.target.value as SmtpProviderPreset)}
                    searchPlaceholder="Buscar proveedor (Gmail, Outlook, Brevo, Resend...)"
                    className={selectClass}
                  >
                    {SMTP_PROVIDER_PRESET_CATALOG.map((preset) => (
                      <option key={preset.code} value={preset.code}>
                        {preset.label}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>

                <FormField
                  dark={isDark}
                  label="Seguridad / Cifrado TLS"
                  icon={Lock}
                  error={errors.encryptionMode}
                >
                  <SearchableSelect
                    disabled={fieldsDisabled}
                    value={form.encryptionMode}
                    onChange={(e) => handleSelectEncryption(e.target.value as SmtpEncryptionMode)}
                    searchPlaceholder="Seleccionar cifrado..."
                    className={selectClass}
                  >
                    {ENCRYPTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </SearchableSelect>
                </FormField>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <FormField
                  dark={isDark}
                  label="Servidor SMTP (Host)"
                  required={form.enabled}
                  icon={Server}
                  error={errors.host}
                  className="md:col-span-2"
                >
                  <input
                    type="text"
                    disabled={fieldsDisabled}
                    value={form.host}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, host: e.target.value }));
                      if (errors.host) setErrors((p) => ({ ...p, host: '' }));
                    }}
                    placeholder="Ej. smtp.gmail.com o smtp-relay.brevo.com"
                    className={fieldInputClass(Boolean(errors.host), isDark)}
                  />
                </FormField>

                <FormField
                  dark={isDark}
                  label="Puerto SMTP"
                  required={form.enabled}
                  icon={Hash}
                  error={errors.port}
                >
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    disabled={fieldsDisabled}
                    value={form.port}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, port: Number(e.target.value) || 0 }));
                      if (errors.port) setErrors((p) => ({ ...p, port: '' }));
                    }}
                    placeholder="587"
                    className={fieldInputClass(Boolean(errors.port), isDark)}
                  />
                </FormField>
              </div>

              <div className={`space-y-4 ${subCardClass}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold">
                    <input
                      type="checkbox"
                      disabled={fieldsDisabled}
                      checked={form.requireAuth}
                      onChange={(e) => {
                        setForm((prev) => ({ ...prev, requireAuth: e.target.checked }));
                        setErrors((p) => ({ ...p, username: '', smtpPassword: '' }));
                      }}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    El servidor SMTP requiere autenticación (Usuario + Contraseña / API Key)
                  </label>

                  {form.hasPassword && !clearPassword && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        isDark
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      <KeyRound className="h-3 w-3" />
                      Credencial cifrada guardada
                    </span>
                  )}
                </div>

                {form.requireAuth && (
                  <div className="grid gap-4 md:grid-cols-2">
                    <FormField
                      dark={isDark}
                      label="Usuario / Correo SMTP"
                      required={form.enabled && form.requireAuth}
                      icon={User}
                      error={errors.username}
                    >
                      <input
                        type="text"
                        autoComplete="off"
                        disabled={fieldsDisabled}
                        value={form.username}
                        onChange={(e) => {
                          setForm((prev) => ({ ...prev, username: e.target.value }));
                          if (errors.username) setErrors((p) => ({ ...p, username: '' }));
                        }}
                        placeholder="Ej. no.reply.nexuscloud@gmail.com"
                        className={fieldInputClass(Boolean(errors.username), isDark)}
                      />
                    </FormField>

                    <FormField
                      dark={isDark}
                      label="Contraseña / API Key SMTP"
                      required={
                        form.enabled && form.requireAuth && (!form.hasPassword || clearPassword)
                      }
                      icon={KeyRound}
                      error={errors.smtpPassword}
                      hint={
                        form.hasPassword && !clearPassword
                          ? 'Déjalo en blanco para conservar la contraseña cifrada actual.'
                          : 'Se cifrará con AES-256-GCM usando la clave del archivo .env.'
                      }
                    >
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          disabled={fieldsDisabled}
                          value={smtpPassword}
                          onChange={(e) => {
                            setSmtpPassword(e.target.value);
                            if (clearPassword) setClearPassword(false);
                            if (errors.smtpPassword) setErrors((p) => ({ ...p, smtpPassword: '' }));
                          }}
                          placeholder={
                            form.hasPassword && !clearPassword
                              ? '•••••••••••• (conservada en BD)'
                              : 'Ingresa contraseña de aplicación o API Key'
                          }
                          className={`${fieldInputClass(Boolean(errors.smtpPassword), isDark)} pr-10`}
                        />
                        <button
                          type="button"
                          disabled={fieldsDisabled}
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={
                            showPassword ? 'Ocultar contraseña SMTP' : 'Mostrar contraseña SMTP'
                          }
                          className={`absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 transition ${
                            isDark
                              ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                          }`}
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>

                      {form.hasPassword && !readOnly && form.enabled && (
                        <div className="mt-1.5 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setClearPassword((v) => !v);
                              setSmtpPassword('');
                            }}
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                              clearPassword
                                ? 'text-amber-600 hover:underline'
                                : 'text-red-500 hover:underline'
                            }`}
                          >
                            <Trash2 className="h-3 w-3" />
                            {clearPassword
                              ? 'Cancelar borrado de credencial'
                              : 'Borrar credencial guardada'}
                          </button>
                        </div>
                      )}
                    </FormField>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Remitente y opciones avanzadas (comunes a ambos métodos) */}
          <div className="grid gap-4 md:grid-cols-3">
            <FormField
              dark={isDark}
              label="Nombre visible del remitente"
              required
              icon={MailCheck}
              error={errors.fromName}
            >
              <input
                type="text"
                disabled={readOnly || saving}
                value={form.fromName}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, fromName: e.target.value }));
                  if (errors.fromName) setErrors((p) => ({ ...p, fromName: '' }));
                }}
                placeholder={schoolName || 'CINCO D'}
                className={fieldInputClass(Boolean(errors.fromName), isDark)}
              />
            </FormField>

            <FormField
              dark={isDark}
              label="Correo remitente (From)"
              required
              icon={Mail}
              error={errors.fromEmail}
            >
              <input
                type="email"
                disabled={readOnly || saving}
                value={form.fromEmail}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, fromEmail: e.target.value }));
                  if (errors.fromEmail) setErrors((p) => ({ ...p, fromEmail: '' }));
                }}
                placeholder="no.reply.nexuscloud@gmail.com"
                className={fieldInputClass(Boolean(errors.fromEmail), isDark)}
              />
            </FormField>

            <FormField
              dark={isDark}
              label="Responder a (Reply-To, opcional)"
              icon={Mail}
              error={errors.replyToEmail}
            >
              <input
                type="email"
                disabled={readOnly || saving}
                value={form.replyToEmail}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, replyToEmail: e.target.value }));
                  if (errors.replyToEmail) setErrors((p) => ({ ...p, replyToEmail: '' }));
                }}
                placeholder="soporte@colegio.edu.co"
                className={fieldInputClass(Boolean(errors.replyToEmail), isDark)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField
              dark={isDark}
              label="Tiempo máximo de conexión (ms)"
              icon={Clock}
              error={errors.connectionTimeoutMs}
              hint="Entre 2000 y 60000 ms (recomendado: 10000 ms)."
            >
              <input
                type="number"
                min={2000}
                max={60000}
                step={1000}
                disabled={readOnly || saving}
                value={form.connectionTimeoutMs}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    connectionTimeoutMs: Number(e.target.value) || 10000,
                  }))
                }
                className={fieldInputClass(Boolean(errors.connectionTimeoutMs), isDark)}
              />
            </FormField>

            <div className="flex items-end pb-1">
              <label className="inline-flex cursor-pointer items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  disabled={readOnly || saving}
                  checked={form.allowSelfSignedTls}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, allowSelfSignedTls: e.target.checked }))
                  }
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                <span>
                  <span className="block font-bold">Permitir certificados TLS autofirmados</span>
                  <span className={`block text-[11px] ${mutedTextClass}`}>
                    Solo activar para servidores internos con certificado propio no emitido por CA
                    pública.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Barra inferior de acciones */}
          {!readOnly && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 border-t pt-4 ${
                isDark ? 'border-slate-800' : 'border-slate-100'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveTab('TEST')}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Send className="h-3.5 w-3.5" />
                Ir a Probar Conexión
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: isDark ? '#2563EB' : 'var(--brand-primary)' }}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {saving ? 'Guardando y cifrando...' : 'Guardar configuración SMTP'}
              </button>
            </div>
          )}
        </form>
      ) : (
        /* PESTAÑA 2: PROBAR CONEXIÓN Y ENVÍO */
        <form noValidate onSubmit={(e) => void handleRunTest(e)} className="mt-5 space-y-5">
          <div className={subCardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold">Diagnóstico real de conexión SMTP</p>
                <p className={`mt-0.5 text-[11px] ${mutedTextClass}`}>
                  Verifica el handshake TLS, renueva el token OAuth 2.0 (si aplica), autentica el
                  servidor y envía un correo real de comprobación.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${sourceBadgeClass}`}
              >
                {sourceMeta.label}
              </span>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <FormField
              dark={isDark}
              label="Correo destinatario de prueba"
              required
              icon={Mail}
              error={testErrors.recipientEmail}
              hint="Recibirás un correo con el resumen del servidor y la latencia."
            >
              <input
                type="email"
                disabled={readOnly || testing}
                value={testEmail}
                onChange={(e) => {
                  setTestEmail(e.target.value);
                  if (testErrors.recipientEmail) setTestErrors({});
                }}
                placeholder="tu-correo@ejemplo.com"
                className={fieldInputClass(Boolean(testErrors.recipientEmail), isDark)}
              />
            </FormField>

            {!isOAuth && (
              <div className="flex items-center">
                <label className="inline-flex cursor-pointer items-start gap-2.5 text-xs">
                  <input
                    type="checkbox"
                    disabled={readOnly || testing || !form.enabled}
                    checked={testUseUnsavedForm && form.enabled}
                    onChange={(e) => setTestUseUnsavedForm(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    <span className="block font-bold">
                      Probar con los valores del formulario (sin guardar todavía)
                    </span>
                    <span className={`block text-[11px] ${mutedTextClass}`}>
                      Útil para validar un host, puerto o contraseña nueva antes de aplicar cambios.
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>

          {!readOnly && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={testing}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: isDark ? '#2563EB' : 'var(--brand-primary)' }}
              >
                {testing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {testing
                  ? 'Probando conexión y enviando...'
                  : 'Probar conexión y enviar correo de prueba'}
              </button>
            </div>
          )}

          {lastTestResult && (
            <div
              className={`rounded-2xl border p-4 text-xs ${
                lastTestResult.ok
                  ? isDark
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : isDark
                    ? 'border-red-500/40 bg-red-500/10 text-red-200'
                    : 'border-red-200 bg-red-50 text-red-950'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {lastTestResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold">
                    {lastTestResult.ok ? 'Conexión y envío verificados' : 'Error en la prueba SMTP'}
                  </p>
                  <p className="leading-relaxed">{lastTestResult.message}</p>
                  <div className="mt-2 flex flex-wrap gap-3 text-[11px] opacity-85">
                    <span>
                      <strong>Origen:</strong> {SOURCE_LABELS[lastTestResult.source].label}
                    </span>
                    <span>
                      <strong>Método:</strong>{' '}
                      {lastTestResult.authMethod === 'GOOGLE_OAUTH2'
                        ? 'Google OAuth 2.0'
                        : 'SMTP Estándar'}
                    </span>
                    {lastTestResult.port > 0 && (
                      <span>
                        <strong>Servidor:</strong> {lastTestResult.host}:{lastTestResult.port} (
                        {lastTestResult.encryptionMode})
                      </span>
                    )}
                    <span>
                      <strong>Latencia:</strong> {lastTestResult.latencyMs} ms
                    </span>
                    {lastTestResult.messageId && (
                      <span className="font-mono">
                        <strong>ID:</strong> {lastTestResult.messageId}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
