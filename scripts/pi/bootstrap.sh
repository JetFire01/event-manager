#!/bin/bash
# Первичная настройка Pi. Запускается через sudo из scripts/setup-pi.sh.
# Повторный запуск безопасен: база и JWT_SECRET не перезаписываются.
set -euo pipefail
umask 022

DEPLOY_USER="$1"
SRC="$(cd "$(dirname "$0")" && pwd)"
NODE_VERSION=v22.23.5
NODE_SHA=2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09

id tusovka &>/dev/null || useradd --system --home-dir /var/lib/tusovka --shell /usr/sbin/nologin tusovka
install -d -m 755 /opt/tusovka
install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /opt/tusovka/releases /opt/tusovka/migrate
install -d -m 750 -o tusovka -g tusovka /var/lib/tusovka
install -d -m 750 -o root -g tusovka /etc/tusovka

if [[ "$(/opt/tusovka/node/bin/node -v 2>/dev/null || true)" != "$NODE_VERSION" ]]; then
  echo "== Node.js $NODE_VERSION"
  TMP="$(mktemp -d)"
  curl -fsSL -o "$TMP/node.tar.xz" "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-arm64.tar.xz"
  echo "$NODE_SHA  $TMP/node.tar.xz" | sha256sum -c -
  rm -rf /opt/tusovka/node && mkdir /opt/tusovka/node
  tar xJf "$TMP/node.tar.xz" -C /opt/tusovka/node --strip-components=1 --no-same-owner
  rm -rf "$TMP"
fi

if [[ ! -x /usr/bin/tailscale ]]; then
  echo "== Tailscale"
  curl -fsSL https://tailscale.com/install.sh | sh
fi
tailscale status &>/dev/null || tailscale up
HOST="$(tailscale status --json | /opt/tusovka/node/bin/node -e \
  'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log((JSON.parse(s).Self.DNSName||"").replace(/\.$/,"")))')"
[[ -n "$HOST" ]] || { echo "Нет DNS-имени: включите MagicDNS в админке Tailscale и повторите" >&2; exit 1; }

echo "== Конфигурация"
ENV=/etc/tusovka/tusovka.env
SECRET="$(sed -n 's/^JWT_SECRET=//p' "$ENV" 2>/dev/null || true)"
[[ -n "$SECRET" ]] || SECRET="$(openssl rand -hex 32)"
(
  umask 077
  {
    echo "NODE_ENV=production"
    echo "PORT=3000"
    echo "HOSTNAME=127.0.0.1"
    echo "DATABASE_URL=file:/var/lib/tusovka/tusovka.db"
    echo "APP_URL=https://$HOST"
    echo "JWT_SECRET=$SECRET"
    cat "$SRC/secrets.env"
  } > "$ENV.new"
)
chown root:tusovka "$ENV.new"
chmod 640 "$ENV.new"
mv "$ENV.new" "$ENV"

if [[ -f "$SRC/import.db" ]]; then
  if [[ -e /var/lib/tusovka/tusovka.db ]]; then
    echo "База на Pi уже есть — импорт пропущен"
  else
    install -m 640 -o tusovka -g tusovka "$SRC/import.db" /var/lib/tusovka/tusovka.db
    echo "База с Mac перенесена"
  fi
fi

echo "== Сервис"
install -m 755 "$SRC/tusovka-release" /usr/local/sbin/tusovka-release
install -m 644 "$SRC/tusovka.service" /etc/systemd/system/tusovka.service
SUDOERS="$(mktemp)"
echo "$DEPLOY_USER ALL=(root) NOPASSWD: /usr/local/sbin/tusovka-release" > "$SUDOERS"
visudo -cf "$SUDOERS" >/dev/null
install -m 440 "$SUDOERS" /etc/sudoers.d/tusovka
rm -f "$SUDOERS"
systemctl daemon-reload
systemctl enable tusovka

echo "== Tailscale HTTPS"
tailscale serve --bg 3000
echo
echo "Готово. Адрес: https://$HOST"
