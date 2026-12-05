#!/usr/bin/env bash
# Sabeel Meet — install a free, permanent, white-label Jitsi backend.
# Run on a fresh Ubuntu 24.04 VM (Oracle Cloud Ampere A1 Always Free works).
# Usage: bash setup.sh meet.example.com admin@example.com https://sabeel.example.com
set -euo pipefail

DOMAIN="${1:?Usage: setup.sh <meet-domain> <letsencrypt-email> <sabeel-app-url>}"
EMAIL="${2:?Usage: setup.sh <meet-domain> <letsencrypt-email> <sabeel-app-url>}"
APP_URL="${3:?Usage: setup.sh <meet-domain> <letsencrypt-email> <sabeel-app-url>}"
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "==> Installing docker + git"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo apt-get update -y
sudo apt-get install -y git curl
sudo usermod -aG docker "$USER" || true

echo "==> Fetching official Jitsi Docker stack"
if [ ! -d "$HERE/jitsi-docker/.git" ]; then
  git clone --depth 1 https://github.com/jitsi/docker-jitsi-meet.git "$HERE/jitsi-docker"
fi
cd "$HERE/jitsi-docker"

echo "==> Writing .env"
cp -n env.example .env
sed -e "s|__DOMAIN__|$DOMAIN|g" \
    -e "s|__EMAIL__|$EMAIL|g" \
    -e "s|__HOME__|$HOME|g" \
    "$HERE/env.sabeel.example" >> .env
bash gen-passwords.sh

echo "==> Creating persistent config directories"
CONFIG_DIR="$HOME/.jitsi-meet-cfg"
mkdir -p "$CONFIG_DIR"/{web,prosody/config,prosody/prosody-plugins-custom,jicofo,jvb,jigasi,jibri,transcriber}
mkdir -p "$CONFIG_DIR"/storage/{jibri,prosody,transcripts,web}
mkdir -p "$CONFIG_DIR"/tmp/{web-crontabs,web-load-test}
chmod -R 777 "$CONFIG_DIR/storage" "$CONFIG_DIR/tmp"

echo "==> Installing Sabeel branding (server-side)"
sed "s|__APP_URL__|$APP_URL|g" "$HERE/web/custom-interface_config.js" > "$CONFIG_DIR/web/custom-interface_config.js"
cp "$HERE/web/custom-config.js" "$CONFIG_DIR/web/custom-config.js"
chown 1000:1000 "$CONFIG_DIR/web/custom-interface_config.js" "$CONFIG_DIR/web/custom-config.js"
chmod 0644 "$CONFIG_DIR/web/custom-interface_config.js" "$CONFIG_DIR/web/custom-config.js"

echo "==> Starting Jitsi"
docker compose up -d

echo
echo "Done. Open https://$DOMAIN and confirm there is no Jitsi logo or watermark."
echo "Then set in your Sabeel web app .env:"
echo "  VITE_SABEEL_MEDIA_MODE=jitsi"
echo "  VITE_JITSI_DOMAIN=$DOMAIN"
echo "  VITE_JITSI_ROOM_PREFIX=sabeel"
