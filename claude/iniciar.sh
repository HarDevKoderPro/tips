#!/bin/sh
# Prepara la configuración de Claude Code (sin asistente de bienvenida ni pregunta de confianza)
# y arranca ttyd. Cada conexión abre su propia sesión de `claude` (sesion.sh).
set -eu
node -e '
const fs = require("fs");
const ruta = process.env.HOME + "/.claude.json";
let c = {};
try { c = JSON.parse(fs.readFileSync(ruta, "utf8")); } catch {}
c.hasCompletedOnboarding = true;
c.theme = c.theme || "dark";
c.projects = c.projects || {};
c.projects["/workspace"] = Object.assign({}, c.projects["/workspace"], { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true });
fs.writeFileSync(ruta, JSON.stringify(c, null, 2), { mode: 0o600 });
'
exec ttyd \
  --port 7681 \
  --base-path /terminal \
  --writable \
  --check-origin \
  --max-clients 3 \
  --ping-interval 30 \
  -t fontSize=15 \
  -t fontFamily="Cascadia Mono, Consolas, Menlo, monospace" \
  -t 'theme={"background":"#0b0d10","foreground":"#cdd5de","cursor":"#6cb6ff"}' \
  -t titleFixed="Claude · Tips" \
  -t disableLeaveAlert=true \
  /usr/local/bin/sesion.sh
