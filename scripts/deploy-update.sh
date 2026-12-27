#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# CINCO D (5D) — Script de actualización en producción (Multi-Tenant)
#
# Uso habitual (desde pioxii u otro usuario con sudo):
#   sudo /usr/local/bin/update-cinco-d.sh
#
# Uso directo como usuario deploy:
#   /usr/local/bin/update-cinco-d.sh
#   bash /var/www/cinco-d/scripts/deploy-update.sh
# ==============================================================================

DEPLOY_USER="${DEPLOY_USER:-deploy}"
APP_DIR="${APP_DIR:-/var/www/cinco-d}"
BRANCH="${DEPLOY_BRANCH:-main}"
LOCK_FILE="${LOCK_FILE:-/tmp/cinco-d-deploy.lock}"
BACKUP_DIR="${BACKUP_DIR:-/home/deploy/backups/cinco-d}"
BACKEND_HEALTH_URL="${BACKEND_HEALTH_URL:-http://127.0.0.1:4100/api/health}"
FRONTEND_LOCAL_URL="${FRONTEND_LOCAL_URL:-http://127.0.0.1:3100/}"
SKIP_BACKUP=0
SKIP_INSTALL=0
SKIP_MIGRATE=0
SKIP_SEED=0
SKIP_FRONTEND=0
SKIP_HEALTHCHECK=0
ACCEPT_DATA_LOSS=0
ORIG_ARGS=("$@")

usage() {
  cat <<'EOF'
Uso: update-cinco-d.sh [opciones]

Opciones:
  --branch <rama>      Rama de Git a desplegar (por defecto: main)
  --dir <ruta>         Ruta del proyecto (por defecto: /var/www/cinco-d)
  --skip-backup        Omitir respaldo SQL previo de db_cincod y tenants
  --skip-install       Omitir instalación de dependencias pnpm
  --skip-migrate       Omitir prisma push master y tenant:migrate:all
  --skip-seed          Omitir pnpm run db:seed:master (idempotente)
  --skip-frontend      Omitir compilación del frontend Next.js
  --skip-healthcheck   Omitir verificación HTTP local post-recarga
  --accept-data-loss   Pasa --accept-data-loss a tenant:migrate:all tras revisión previa del diff
  -h, --help           Mostrar esta ayuda
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --branch)
      BRANCH="${2:?Falta el valor para --branch}"
      shift 2
      ;;
    --dir)
      APP_DIR="${2:?Falta el valor para --dir}"
      shift 2
      ;;
    --skip-backup)
      SKIP_BACKUP=1
      shift
      ;;
    --skip-install)
      SKIP_INSTALL=1
      shift
      ;;
    --skip-migrate)
      SKIP_MIGRATE=1
      shift
      ;;
    --skip-seed)
      SKIP_SEED=1
      shift
      ;;
    --skip-frontend)
      SKIP_FRONTEND=1
      shift
      ;;
    --skip-healthcheck)
      SKIP_HEALTHCHECK=1
      shift
      ;;
    --accept-data-loss)
      ACCEPT_DATA_LOSS=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: opción desconocida '$1'" >&2
      usage >&2
      exit 1
      ;;
  esac
done

# Si se ejecuta como root (ej. sudo /usr/local/bin/update-cinco-d.sh),
# delegar automáticamente al usuario de despliegue (deploy).
if [[ "$(id -u)" -eq 0 ]]; then
  if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    echo "Error: el usuario de despliegue '$DEPLOY_USER' no existe en este servidor." >&2
    exit 1
  fi
  SCRIPT_PATH="$(readlink -f "$0")"
  exec sudo -u "$DEPLOY_USER" -H \
    env \
      DEPLOY_USER="$DEPLOY_USER" \
      APP_DIR="$APP_DIR" \
      DEPLOY_BRANCH="$BRANCH" \
      LOCK_FILE="$LOCK_FILE" \
      BACKUP_DIR="$BACKUP_DIR" \
      BACKEND_HEALTH_URL="$BACKEND_HEALTH_URL" \
      FRONTEND_LOCAL_URL="$FRONTEND_LOCAL_URL" \
    bash -l "$SCRIPT_PATH" "${ORIG_ARGS[@]+"${ORIG_ARGS[@]}"}"
fi

CURRENT_USER="$(id -un)"
if [[ "$CURRENT_USER" != "$DEPLOY_USER" ]]; then
  echo "Error: ejecuta este script como '$DEPLOY_USER' o con 'sudo $0'." >&2
  exit 1
fi

export PATH="$HOME/.local/share/pnpm:$HOME/.npm-global/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  # shellcheck disable=SC1090
  source "$HOME/.nvm/nvm.sh"
fi
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"

# Evitar ejecuciones simultáneas
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Error: ya existe otra actualización de CINCO D en curso (lock: $LOCK_FILE)." >&2
  exit 1
fi

START_TS="$(date +%s)"
DEPLOY_STAMP="$(date '+%Y%m%d-%H%M%S')"

log_step() {
  echo ""
  echo "========================================================================"
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
  echo "========================================================================"
}

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Error: comando requerido no encontrado en PATH: $1" >&2
    exit 1
  fi
}

require_cmd git
require_cmd node
require_cmd pnpm
require_cmd pm2

if [[ ! -d "$APP_DIR/.git" ]]; then
  echo "Error: '$APP_DIR' no es un repositorio Git válido." >&2
  exit 1
fi

cd "$APP_DIR"

if [[ ! -f ".env" ]]; then
  echo "Error: falta el archivo .env en $APP_DIR." >&2
  exit 1
fi

# Cargar variables de entorno de producción (MASTER_DATABASE_URL, NEXT_PUBLIC_*, DB_*, etc.)
set -a
# shellcheck disable=SC1091
source "$APP_DIR/.env"
set +a

if [[ -n "${BACKEND_PORT:-}" && "$BACKEND_HEALTH_URL" == "http://127.0.0.1:4100/api/health" ]]; then
  BACKEND_HEALTH_URL="http://127.0.0.1:${BACKEND_PORT}/api/health"
fi
if [[ -n "${FRONTEND_PORT:-}" && "$FRONTEND_LOCAL_URL" == "http://127.0.0.1:3100/" ]]; then
  FRONTEND_LOCAL_URL="http://127.0.0.1:${FRONTEND_PORT}/"
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Error: hay cambios locales sin commitear en archivos rastreados de $APP_DIR." >&2
  git status -sb >&2
  exit 1
fi

# 1. Respaldo SQL preventivo de db_cincod y todas las bases de datos tenant
if [[ "$SKIP_BACKUP" -eq 0 ]] && command -v mysqldump >/dev/null 2>&1 && [[ -n "${DB_USER:-}" ]]; then
  log_step "1/10 Respaldando bases de datos MariaDB (db_cincod*)"
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  DBS_TO_DUMP="$(MYSQL_PWD="${DB_PASSWORD:-}" mysql -N -B -h "${DB_HOST:-127.0.0.1}" -P "${DB_PORT:-3306}" -u "$DB_USER" -e "SHOW DATABASES LIKE 'db_cincod%';" 2>/dev/null || true)"
  if [[ -n "$DBS_TO_DUMP" ]]; then
    BACKUP_FILE="$BACKUP_DIR/cincod-backup-${DEPLOY_STAMP}.sql.gz"
    # shellcheck disable=SC2086
    MYSQL_PWD="${DB_PASSWORD:-}" mysqldump \
      -h "${DB_HOST:-127.0.0.1}" \
      -P "${DB_PORT:-3306}" \
      -u "$DB_USER" \
      --single-transaction \
      --routines \
      --triggers \
      --databases $DBS_TO_DUMP | gzip -c > "$BACKUP_FILE"
    chmod 600 "$BACKUP_FILE"
    echo "Respaldo creado: $BACKUP_FILE ($(du -h "$BACKUP_FILE" | cut -f1))"
    # Conservar únicamente los últimos 10 respaldos
    ls -1t "$BACKUP_DIR"/cincod-backup-*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
  else
    echo "Aviso: no se encontraron bases de datos db_cincod% con el usuario '$DB_USER'; se continúa."
  fi
else
  log_step "1/10 Omitiendo respaldo SQL preventivo"
fi

# 2. Actualizar código desde Git
PREV_COMMIT="$(git rev-parse --short HEAD)"
log_step "2/10 Actualizando código desde origin/$BRANCH (commit actual: $PREV_COMMIT)"
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"
NEW_COMMIT="$(git rev-parse --short HEAD)"
echo "Commit actualizado: $PREV_COMMIT -> $NEW_COMMIT"
if [[ "$PREV_COMMIT" != "$NEW_COMMIT" ]]; then
  echo "Cambios aplicados:"
  git log --oneline "${PREV_COMMIT}..${NEW_COMMIT}"
fi

# 3. Instalar dependencias (incluyendo devDependencies requeridas para compilar TypeScript/Nest/Next)
if [[ "$SKIP_INSTALL" -eq 0 ]]; then
  log_step "3/10 Instalando dependencias con pnpm"
  if ! NODE_ENV=development CI=true pnpm install --prod=false --config.confirmModulesPurge=false --frozen-lockfile; then
    echo "Aviso: --frozen-lockfile falló (posible diferencia menor de versión de pnpm); reintentando con --no-frozen-lockfile y restaurando pnpm-lock.yaml..."
    NODE_ENV=development CI=true pnpm install --prod=false --config.confirmModulesPurge=false --no-frozen-lockfile
    git checkout -- pnpm-lock.yaml 2>/dev/null || true
  fi
else
  log_step "3/10 Omitiendo instalación de dependencias (--skip-install)"
fi

# 4. Compilar paquetes compartidos
log_step "4/10 Compilando paquetes compartidos (@cincod/shared-types y @cincod/shared-validation)"
pnpm --filter @cincod/shared-types run build
pnpm --filter @cincod/shared-validation run build

# 5. Generar clientes Prisma (master y tenant)
log_step "5/10 Generando clientes Prisma (master y tenant)"
pnpm run prisma:generate

# 6. Sincronizar esquema maestro y semilla idempotente (plantillas PDF, catálogos SaaS)
if [[ "$SKIP_MIGRATE" -eq 0 ]]; then
  log_step "6/10 Aplicando esquema maestro (db_cincod) y migraciones multi-tenant"
  pnpm --filter @cincod/backend exec prisma db push --schema=prisma/master/schema.prisma --skip-generate
  if [[ "$SKIP_SEED" -eq 0 ]]; then
    pnpm run db:seed:master
  fi
  MIGRATE_EXTRA_ARGS=()
  if [[ "$ACCEPT_DATA_LOSS" -eq 1 ]]; then
    MIGRATE_EXTRA_ARGS+=(--accept-data-loss)
  fi
  pnpm run tenant:migrate:all -- --version="deploy-${DEPLOY_STAMP}-${NEW_COMMIT}" "${MIGRATE_EXTRA_ARGS[@]+"${MIGRATE_EXTRA_ARGS[@]}"}"
else
  log_step "6/10 Omitiendo migraciones (--skip-migrate)"
  if [[ "$SKIP_SEED" -eq 0 ]]; then
    pnpm run db:seed:master
  fi
fi

# 7. Compilar backend NestJS
log_step "7/10 Compilando backend NestJS (@cincod/backend)"
pnpm --filter @cincod/backend run build

# 8. Compilar frontend Next.js (con variables NEXT_PUBLIC_* cargadas desde .env)
if [[ "$SKIP_FRONTEND" -eq 0 ]]; then
  log_step "8/10 Compilando frontend Next.js (@cincod/frontend)"
  pnpm --filter @cincod/frontend run build
else
  log_step "8/10 Omitiendo compilación de frontend (--skip-frontend)"
fi

# 9. Reiniciar/recargar SOLO los procesos de CINCO D en PM2 (sin tocar otras apps)
log_step "9/10 Reiniciando procesos PM2 de CINCO D y guardando estado"
if [[ -f "ecosystem.config.cjs" ]]; then
  if pm2 jlist 2>/dev/null | grep -q '"name":"cincod-backend"'; then
    pm2 restart ecosystem.config.cjs --update-env
  else
    pm2 start ecosystem.config.cjs --update-env
  fi
else
  pm2 restart cincod-backend --update-env || true
  if [[ "$SKIP_FRONTEND" -eq 0 ]]; then
    pm2 restart cincod-frontend --update-env || true
  fi
fi
pm2 save

# 10. Verificación de salud HTTP local
if [[ "$SKIP_HEALTHCHECK" -eq 0 ]] && command -v curl >/dev/null 2>&1; then
  log_step "10/10 Verificando salud local de backend y frontend"
  BACKEND_OK=0
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 3 "$BACKEND_HEALTH_URL" >/dev/null 2>&1; then
      BACKEND_OK=1
      break
    fi
    sleep 1
  done

  if [[ "$BACKEND_OK" -ne 1 ]]; then
    echo "Error: el backend no respondió en $BACKEND_HEALTH_URL tras 30s." >&2
    pm2 logs cincod-backend --lines 40 --nostream >&2 || true
    exit 1
  fi
  echo "Backend health OK: $(curl -fsS --max-time 3 "$BACKEND_HEALTH_URL")"

  if [[ "$SKIP_FRONTEND" -eq 0 ]]; then
    FRONTEND_OK=0
    FRONTEND_CODE="000"
    for _ in $(seq 1 20); do
      FRONTEND_CODE="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$FRONTEND_LOCAL_URL" || echo "000")"
      if [[ "$FRONTEND_CODE" != "000" && ! "$FRONTEND_CODE" =~ ^5 ]]; then
        FRONTEND_OK=1
        break
      fi
      sleep 1
    done
    echo "Frontend local HTTP: $FRONTEND_CODE ($FRONTEND_LOCAL_URL)"
    if [[ "$FRONTEND_OK" -ne 1 ]]; then
      echo "Error: el frontend respondió con código $FRONTEND_CODE." >&2
      pm2 logs cincod-frontend --lines 40 --nostream >&2 || true
      exit 1
    fi
  fi
else
  log_step "10/10 Omitiendo verificación HTTP (--skip-healthcheck)"
fi

ELAPSED="$(( $(date +%s) - START_TS ))"
echo ""
pm2 status
echo ""
echo "Actualización de CINCO D completada con éxito en ${ELAPSED}s (${PREV_COMMIT} -> ${NEW_COMMIT})."
