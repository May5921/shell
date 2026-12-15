#!/bin/sh
set -eu
[ "$(id -u)" -ne 0 ] || { echo 'Run as the existing non-root Pi user.' >&2; exit 1; }
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
node=$(command -v node)
pi=$(command -v pi)
node -e 'if(Number(process.versions.node.split(".")[0])<22) process.exit(1)'
command -v npm >/dev/null
command -v systemctl >/dev/null
umask 077
base="$HOME/.local/share/shell-lite"
cfg="$HOME/.config/shell-lite"
units="$HOME/.config/systemd/user"
mkdir -p "$base" "$cfg" "$units"
cd "$here"
npm install --ignore-scripts
npm run check
npm test
ln -sfn "$here" "$base/app"
ln -sfn "$node" "$base/node"
if [ ! -e "$cfg/env" ]; then
  password=$(node -e 'console.log(require("node:crypto").randomBytes(24).toString("hex"))')
  cat > "$cfg/env" <<EOF
SHELL_ROOT="$HOME/projects"
SHELL_PASSWORD="$password"
SHELL_ORIGIN="http://127.0.0.1:8765"
PORT=8765
PI_BIN="$pi"
SHELL_MAX_SESSIONS=3
EOF
fi
chmod 600 "$cfg/env"
cp "$here/deploy/shell-sessiond.service" "$units/shell-sessiond.service"
cp "$here/deploy/shell-web.service" "$units/shell-web.service"
systemctl --user daemon-reload
echo "Edit $cfg/env: set SHELL_ROOT and the final HTTPS SHELL_ORIGIN."
echo 'Start: systemctl --user enable --now shell-sessiond.service shell-web.service'
echo 'For continued operation after logout, enable lingering for this user (administrator permission may be required).'
echo 'Use an HTTPS reverse proxy. Do not expose the loopback service directly.'
