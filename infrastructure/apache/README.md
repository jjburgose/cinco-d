# Apache HTTP Server 2.4 — Reverse Proxy Wildcard Multi-Tenant (CINCO D)

## Módulos Requeridos en Apache 2.4
En servidores Linux (Debian/Ubuntu):
```bash
sudo a2enmod proxy proxy_http proxy_wstunnel rewrite headers ssl
```

## Preservación de Subdominio (Crítico)
La directiva `ProxyPreserveHost On` garantiza que tanto **NestJS (`:4100`)** como **Next.js (`:3100`)** reciban el encabezado `Host` exacto (por ejemplo `colegio1.cincod.edu.co` o `colegio1.cincod.local:8085`), permitiendo que `TenantResolutionMiddleware` resuelva el colegio y su base de datos aislada `db_cincod_{slug}`.

## Pruebas Locales con Subdominios (`*.cincod.local:8085`)
Agrega estas entradas al archivo `hosts` del sistema (`C:\Windows\System32\drivers\etc\hosts` en Windows o `/etc/hosts` en Linux/macOS):
```text
127.0.0.1 cincod.local
127.0.0.1 demo.cincod.local
127.0.0.1 colegio1.cincod.local
```

Luego levanta el reverse proxy desde `infrastructure/docker/`:
```bash
docker compose up -d apache redis mailpit
```
Y accede a:
- Portal plataforma: `http://cincod.local:8085/`
- API salud plataforma: `http://cincod.local:8085/api/health`
- API salud tenant: `http://demo.cincod.local:8085/api/tenant/health`

## Certificado SSL Wildcard en Producción (Certbot DNS-01)
```bash
sudo certbot certonly --manual --preferred-challenges dns \
  -d cincod.edu.co -d "*.cincod.edu.co"
```
(En producción automatizar la renovación con el plugin DNS correspondiente: Cloudflare, Route53, etc.)
