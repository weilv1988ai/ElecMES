#!/usr/bin/env bash
set -Eeuo pipefail

APP_DIR="/opt/elecmes"
DOMAIN="_"
DATABASE_URL=""
ADMIN_PASSWORD=""
SSL_EMAIL=""
SSL_CERT=""
SSL_KEY=""
ENABLE_SSL=false
USE_EXISTING_SSL=false
PORT=5000
ENV_FILE="/etc/elecmes/elecmes.env"
DATA_DIR="/var/lib/elecmes"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

usage() {
  cat <<'EOF'
ElecMES installer for Ubuntu and RHEL-family Linux

Usage: sudo bash deploy/install.sh [options]
  --app-dir PATH           Installation directory (default: /opt/elecmes)
  --domain NAME            Domain or Nginx server_name (default: _)
  --database-url URL       SQLite, MySQL/MariaDB or PostgreSQL SQLAlchemy URL
  --admin-password VALUE   Initial administrator password (existing users are kept)
  --enable-ssl             Issue and install a Let's Encrypt certificate
  --ssl-email ADDRESS      ACME account email, required with --enable-ssl
  --ssl-cert PATH          Existing PEM full certificate chain
  --ssl-key PATH           Existing PEM private key for --ssl-cert
  --port NUMBER            Local Gunicorn port (default: 5000)
  -h, --help               Show this help

Examples:
  sudo bash deploy/install.sh --domain mes.example.com
  sudo bash deploy/install.sh --domain mes.example.com --ssl-email admin@example.com --enable-ssl
  sudo bash deploy/install.sh --domain mes.example.com --ssl-cert /path/fullchain.pem --ssl-key /path/privkey.pem
  sudo bash deploy/install.sh --database-url 'postgresql+psycopg://user:pass@db/elecmes'
  sudo bash deploy/install.sh --database-url 'mysql+pymysql://user:pass@db/elecmes?charset=utf8mb4'

Before enabling SSL, point the domain DNS to this server and make TCP ports 80/443 reachable.
Use --ssl-cert and --ssl-key together for an existing certificate. They cannot be combined with --enable-ssl.
MySQL/MariaDB and PostgreSQL databases must exist and grant the supplied user schema privileges.
EOF
}

log() { printf '\n[ElecMES] %s\n' "$*"; }
fail() { printf '\n[ElecMES ERROR] %s\n' "$*" >&2; exit 1; }
escape_sed() { printf '%s' "$1" | sed 's/[&|]/\\&/g'; }
escape_env() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g; s/\$/\\$/g; s/`/\\`/g'; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --app-dir) APP_DIR="$2"; shift 2 ;;
    --domain) DOMAIN="$2"; shift 2 ;;
    --database-url) DATABASE_URL="$2"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="$2"; shift 2 ;;
    --enable-ssl) ENABLE_SSL=true; shift ;;
    --ssl-email) SSL_EMAIL="$2"; shift 2 ;;
    --ssl-cert) SSL_CERT="$2"; shift 2 ;;
    --ssl-key) SSL_KEY="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) fail "Unknown option: $1. Use --help for usage." ;;
  esac
done

REQUESTED_DATABASE_URL="$DATABASE_URL"
REQUESTED_ADMIN_PASSWORD="$ADMIN_PASSWORD"
REQUESTED_PORT="$PORT"

[[ $EUID -eq 0 ]] || fail "Run this installer as root with sudo."
[[ "$PORT" =~ ^[0-9]+$ ]] || fail "Port must be numeric."
if [[ -n "$SSL_CERT" || -n "$SSL_KEY" ]]; then
  [[ -n "$SSL_CERT" && -n "$SSL_KEY" ]] || fail "--ssl-cert and --ssl-key must be used together."
  ! $ENABLE_SSL || fail "--ssl-cert/--ssl-key cannot be combined with --enable-ssl."
  USE_EXISTING_SSL=true
  ENABLE_SSL=true
  [[ -f "$SSL_CERT" && -r "$SSL_CERT" ]] || fail "Certificate file is missing or unreadable: $SSL_CERT"
  [[ -f "$SSL_KEY" && -r "$SSL_KEY" ]] || fail "Private key file is missing or unreadable: $SSL_KEY"
  SSL_CERT="$(readlink -f "$SSL_CERT")"
  SSL_KEY="$(readlink -f "$SSL_KEY")"
fi
if $ENABLE_SSL; then
  [[ "$DOMAIN" != "_" ]] || fail "A domain is required for SSL."
  if ! $USE_EXISTING_SSL; then
    [[ -n "$SSL_EMAIL" ]] || fail "--ssl-email is required with --enable-ssl."
  fi
fi
[[ -f /etc/os-release ]] || fail "Cannot identify this Linux distribution."
# shellcheck disable=SC1091
source /etc/os-release

log "Installing system dependencies for ${PRETTY_NAME:-$ID}"
case "${ID:-}" in
  ubuntu|debian)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y python3 python3-venv python3-dev build-essential nginx certbot python3-certbot-nginx curl ca-certificates tar sed openssl
    PACKAGE_MANAGER=apt
    ;;
  rhel|centos|rocky|almalinux|ol|fedora)
    PKG="dnf"
    command -v dnf >/dev/null 2>&1 || PKG="yum"
    $PKG install -y python3 python3-pip python3-devel gcc gcc-c++ make nginx curl ca-certificates tar sed openssl
    if ! rpm -q certbot >/dev/null 2>&1; then
      $PKG install -y epel-release || true
    fi
    $PKG install -y certbot python3-certbot-nginx
    PACKAGE_MANAGER=dnf
    ;;
  *) fail "Unsupported distribution: ${ID}. Use Ubuntu or an RHEL-family distribution." ;;
esac

if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || printf 0)" -lt 22 ]]; then
  log "Installing Node.js 24 LTS"
  if [[ "$PACKAGE_MANAGER" == "apt" ]]; then
    curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
    apt-get install -y nodejs
  else
    curl -fsSL https://rpm.nodesource.com/setup_24.x | bash -
    $PKG install -y nodejs
  fi
fi
command -v python3 >/dev/null || fail "python3 is unavailable."
command -v node >/dev/null || fail "Node.js is unavailable."
command -v nginx >/dev/null || fail "Nginx is unavailable."
command -v certbot >/dev/null || fail "Certbot is unavailable."
if $USE_EXISTING_SSL; then
  command -v openssl >/dev/null || fail "OpenSSL is unavailable."
  openssl x509 -in "$SSL_CERT" -noout >/dev/null 2>&1 || fail "SSL certificate is not a valid PEM certificate."
  openssl pkey -in "$SSL_KEY" -noout >/dev/null 2>&1 || fail "SSL private key is not a valid unencrypted PEM private key."
fi

if [[ "$PROJECT_ROOT" != "$APP_DIR" ]]; then
  log "Copying application files to $APP_DIR"
  mkdir -p "$APP_DIR"
  tar -C "$PROJECT_ROOT" \
    --exclude='.git' --exclude='.venv' --exclude='node_modules' --exclude='frontend/dist' \
    --exclude='*.db' --exclude='*.sqlite3' --exclude='__pycache__' -cf - . | tar -C "$APP_DIR" -xf -
fi

id elecmes >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin elecmes
mkdir -p "$DATA_DIR" "$(dirname "$ENV_FILE")"
chown -R elecmes:elecmes "$DATA_DIR"
chmod 750 "$DATA_DIR"

if [[ -f "$ENV_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  SECRET_KEY="${SECRET_KEY:-$(python3 -c 'import secrets; print(secrets.token_hex(32))')}"
  KMS_MASTER_KEY="${KMS_MASTER_KEY:-$(python3 -c 'import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())')}"
  DATABASE_URL="${REQUESTED_DATABASE_URL:-${DATABASE_URL:-sqlite:///$DATA_DIR/elecmes.db}}"
  ADMIN_PASSWORD="${REQUESTED_ADMIN_PASSWORD:-${ADMIN_PASSWORD:-}}"
else
  SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
  KMS_MASTER_KEY="$(python3 -c 'import secrets,base64; print(base64.b64encode(secrets.token_bytes(32)).decode())')"
  DATABASE_URL="${DATABASE_URL:-sqlite:///$DATA_DIR/elecmes.db}"
  ADMIN_PASSWORD="${REQUESTED_ADMIN_PASSWORD:-$(python3 -c 'import secrets; print(secrets.token_urlsafe(18))')}"
fi
PORT="$REQUESTED_PORT"
[[ ${#ADMIN_PASSWORD} -ge 8 ]] || fail "Administrator password must contain at least 8 characters."
for value in SECRET_KEY KMS_MASTER_KEY DATABASE_URL ADMIN_PASSWORD DOMAIN; do
  [[ "${!value}" != *$'\n'* ]] || fail "$value cannot contain newlines."
done

umask 077
{
  printf 'FLASK_APP="wsgi:app"\n'
  printf 'FLASK_ENV="production"\n'
  printf 'DATABASE_URL="%s"\n' "$(escape_env "$DATABASE_URL")"
  printf 'SECRET_KEY="%s"\n' "$(escape_env "$SECRET_KEY")"
  printf 'KMS_MASTER_KEY="%s"\n' "$(escape_env "$KMS_MASTER_KEY")"
  printf 'ADMIN_USERNAME="admin"\n'
  printf 'ADMIN_PASSWORD="%s"\n' "$(escape_env "$ADMIN_PASSWORD")"
  printf 'MES_SIGNING_KEY_SERIAL="MES-SIGN-001"\n'
  printf 'MES_ENCRYPTION_KEY_SERIAL="MES-ENC-001"\n'
  printf 'COOKIE_SECURE="%s"\n' "$ENABLE_SSL"
  printf 'PORT="%s"\n' "$PORT"
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
chown root:elecmes "$ENV_FILE"
chmod 640 "$ENV_FILE"

log "Creating Python virtual environment"
[[ -d "$APP_DIR/.venv" ]] || python3 -m venv "$APP_DIR/.venv"
"$APP_DIR/.venv/bin/python" -m pip install --upgrade pip
"$APP_DIR/.venv/bin/python" -m pip install -r "$APP_DIR/backend/requirements.txt"

log "Building Ant Design frontend"
cd "$APP_DIR/frontend"
npm ci
npm run build

chown -R elecmes:elecmes "$APP_DIR" "$DATA_DIR"
log "Applying database migrations and initializing keys"
runuser -u elecmes -- bash -c "set -a; source '$ENV_FILE'; set +a; cd '$APP_DIR/backend'; '$APP_DIR/.venv/bin/python' -m flask db upgrade; '$APP_DIR/.venv/bin/python' -m flask init-app"

log "Configuring systemd"
sed -e "s|__APP_DIR__|$(escape_sed "$APP_DIR")|g" \
    -e "s|__ENV_FILE__|$(escape_sed "$ENV_FILE")|g" \
    -e "s|__PORT__|$(escape_sed "$PORT")|g" \
    "$APP_DIR/deploy/elecmes.service.template" > /etc/systemd/system/elecmes.service
systemctl daemon-reload
systemctl enable elecmes
systemctl restart elecmes

NGINX_TEMPLATE=nginx.conf.template
if $USE_EXISTING_SSL; then
  log "Installing existing SSL certificate"
  SSL_DIR=/etc/elecmes/ssl
  mkdir -p "$SSL_DIR"
  install -m 644 "$SSL_CERT" "$SSL_DIR/fullchain.pem"
  install -m 600 "$SSL_KEY" "$SSL_DIR/private.key"
  chown root:root "$SSL_DIR/fullchain.pem" "$SSL_DIR/private.key"
  NGINX_TEMPLATE=nginx-ssl.conf.template
fi

log "Configuring Nginx for $DOMAIN"
if [[ "$PACKAGE_MANAGER" == "apt" ]]; then
  NGINX_CONFIG=/etc/nginx/sites-available/elecmes
  sed -e "s|__APP_DIR__|$(escape_sed "$APP_DIR")|g" -e "s|__DOMAIN__|$(escape_sed "$DOMAIN")|g" -e "s|__PORT__|$(escape_sed "$PORT")|g" \
    "$APP_DIR/deploy/$NGINX_TEMPLATE" > "$NGINX_CONFIG"
  ln -sfn "$NGINX_CONFIG" /etc/nginx/sites-enabled/elecmes
else
  NGINX_CONFIG=/etc/nginx/conf.d/elecmes.conf
  sed -e "s|__APP_DIR__|$(escape_sed "$APP_DIR")|g" -e "s|__DOMAIN__|$(escape_sed "$DOMAIN")|g" -e "s|__PORT__|$(escape_sed "$PORT")|g" \
    "$APP_DIR/deploy/$NGINX_TEMPLATE" > "$NGINX_CONFIG"
  if command -v getenforce >/dev/null 2>&1 && [[ "$(getenforce)" == "Enforcing" ]]; then
    setsebool -P httpd_can_network_connect 1
    chcon -R -t httpd_sys_content_t "$APP_DIR/frontend/dist" || true
  fi
fi
nginx -t
systemctl enable nginx
systemctl restart nginx

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then
  ufw allow 'Nginx Full' || true
fi
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http
  firewall-cmd --permanent --add-service=https
  firewall-cmd --reload
fi

if $ENABLE_SSL && ! $USE_EXISTING_SSL; then
  if ! getent hosts "$DOMAIN" >/dev/null 2>&1; then
    fail "Domain $DOMAIN does not resolve. Configure DNS, then rerun with --enable-ssl."
  fi
  log "Issuing Let's Encrypt certificate"
  certbot --nginx -d "$DOMAIN" --email "$SSL_EMAIL" --agree-tos --no-eff-email --redirect --non-interactive
  certbot certificates
  systemctl list-timers --all | sed -n '/certbot/p' || true
fi

log "Installation completed"
printf 'URL: %s://%s\n' "$($ENABLE_SSL && printf https || printf http)" "$DOMAIN"
printf 'Administrator: admin\n'
printf 'Initial/current configured password: %s\n' "$ADMIN_PASSWORD"
printf 'Health check: curl %s://%s/api/v1/health\n' "$($ENABLE_SSL && printf https || printf http)" "$DOMAIN"
