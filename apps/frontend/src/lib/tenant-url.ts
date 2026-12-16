/**
 * Construye la URL pública de un colegio a partir de su subdominio o dominio personalizado,
 * adaptándose automáticamente al entorno actual (localhost en desarrollo o dominio real en producción).
 */
export function buildTenantPortalUrl(
  subdomain: string,
  customDomain?: string | null,
): { href: string; label: string } {
  if (customDomain && customDomain.trim().length > 0) {
    const clean = customDomain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return { href: `https://${clean}`, label: clean };
  }

  const configuredBase = (process.env.NEXT_PUBLIC_PLATFORM_BASE_DOMAIN || '').trim().toLowerCase();
  if (configuredBase && configuredBase !== 'localhost') {
    const host = `${subdomain}.${configuredBase}`;
    return { href: `https://${host}`, label: host };
  }

  if (typeof window !== 'undefined') {
    const currentHost = window.location.hostname.toLowerCase();
    const currentPort = window.location.port;
    const protocol = window.location.protocol;

    if (currentHost === 'localhost' || currentHost.endsWith('.localhost')) {
      const portSuffix = currentPort ? `:${currentPort}` : ':3100';
      const label = `${subdomain}.localhost${portSuffix}`;
      return { href: `${protocol}//${label}`, label };
    }

    // Ej. app.nexuscloud.com.co -> base nexuscloud.com.co
    const parts = currentHost.split('.');
    const baseDomain =
      parts.length >= 3 && (parts[0] === 'app' || parts[0] === 'www' || parts[0] === 'admin')
        ? parts.slice(1).join('.')
        : currentHost;
    const portSuffix =
      currentPort && currentPort !== '80' && currentPort !== '443' ? `:${currentPort}` : '';
    const label = `${subdomain}.${baseDomain}${portSuffix}`;
    return { href: `${protocol}//${label}`, label };
  }

  const fallbackLabel = `${subdomain}.localhost:3100`;
  return { href: `http://${fallbackLabel}`, label: fallbackLabel };
}
