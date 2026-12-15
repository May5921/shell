#!/bin/sh
set -eu
[ "$(id -u)" -ne 0 ] || { echo 'Run as the existing non-root Pi user.' >&2; exit 1; }
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
node=$(command -v node)
pi=$(command -v pi)
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<19))process.exit(1)' || { echo 'Node.js 22.19+ required' >&2; exit 1; }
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
PI_BIN="$pi" npm run doctor
ln -sfn "$here" "$base/app"
ln -sfn "$node" "$base/node"
if [ ! -e "$cfg/env" ]; then
  SHELL_ROOT=${SHELL_ROOT:-$HOME/projects}
  [ -d "$SHELL_ROOT" ] || { echo 'Set SHELL_ROOT to an existing project directory before installing.' >&2; exit 1; }
  password=$(node -e 'console.log(require("node:crypto").randomBytes(24).toString("hex"))')
  root=$SHELL_ROOT
  SHELL_INSTALL_ROOT="$root" SHELL_INSTALL_ORIGIN="${SHELL_ORIGIN:-http://127.0.0.1:8765}" SHELL_INSTALL_PI="$pi" SHELL_INSTALL_PASSWORD="$password" node -e '
    const fs=require("node:fs"),p=process.argv[1],env=process.env;
    const quote=s=>"\""+String(s).replace(/\\/g,"\\\\").replace(/"/g,"\\\"").replace(/\n/g,"") +"\"";
    const data={SHELL_ROOT:env.SHELL_INSTALL_ROOT,SHELL_PASSWORD:env.SHELL_INSTALL_PASSWORD,SHELL_ORIGIN:env.SHELL_INSTALL_ORIGIN,PORT:"8765",PI_BIN:env.SHELL_INSTALL_PI,SHELL_MAX_SESSIONS:"3",PATH:env.PATH};
    fs.writeFileSync(p,Object.entries(data).map(([k,v])=>k+"="+quote(v)).join("\n")+"\n",{mode:0o600,flag:"wx"});
  ' "$cfg/env"
fi
chmod 600 "$cfg/env"
cp "$here/deploy/shell-sessiond.service" "$units/shell-sessiond.service"
cp "$here/deploy/shell-web.service" "$units/shell-web.service"
systemctl --user daemon-reload
echo "Edit $cfg/env: set SHELL_ROOT and the final HTTPS SHELL_ORIGIN."
if [ "${SHELL_INSTALL_START:-0}" = 1 ]; then
  systemctl --user enable --now shell-sessiond.service shell-web.service
else
  echo 'Start: systemctl --user enable --now shell-sessiond.service shell-web.service'
fi
echo 'For continued operation after logout, enable lingering for this user (administrator permission may be required).'
echo 'Use an HTTPS reverse proxy. Do not expose the loopback service directly.'
