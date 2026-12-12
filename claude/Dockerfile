# Puente de Claude para Tips (tips.smarteksoft.com/terminal/preguntar): un servidor Node mínimo (servidor.js)
# ejecuta `claude -p` (Claude Code, autenticado con la suscripción del usuario: CLAUDE_CODE_OAUTH_TOKEN de
# `claude setup-token`, solo en /opt/apps/pia/.env) y devuelve los pasos y la respuesta a la consulta por SSE.
FROM node:22-bookworm-slim

ARG CLAUDE_CODE_VERSION=2.1.346

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tini \
 && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force \
 && rm -rf /var/lib/apt/lists/*

# Permisos fijos (managed settings): no se pueden ampliar desde la consulta.
COPY managed-settings.json /etc/claude-code/managed-settings.json
COPY workspace/ /workspace/
COPY servidor.js /opt/puente/servidor.js
RUN chmod -R a+rX /workspace /etc/claude-code /opt/puente

ENV HOME=/home/node DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 TZ=America/Bogota LANG=C.UTF-8
USER node
WORKDIR /workspace
EXPOSE 7681
ENTRYPOINT ["/usr/bin/tini", "--", "node", "/opt/puente/servidor.js"]
