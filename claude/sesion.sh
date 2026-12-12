#!/bin/sh
# Una sesión por pestaña de la terminal: solo Claude Code, sin shell.
cd /workspace
if [ -z "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  printf '\n  Falta CLAUDE_CODE_OAUTH_TOKEN en /opt/apps/pia/.env.\n'
  printf '  Genéralo en tu PC con: claude setup-token\n'
  printf '  y luego en el VPS: docker compose up -d claude\n\n'
  sleep 3600
  exit 1
fi
exec claude
