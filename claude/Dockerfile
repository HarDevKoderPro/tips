# Terminal web de Claude Code para Tips (tips.smarteksoft.com/terminal/).
# ttyd sirve una terminal que solo ejecuta `claude`, autenticado con la suscripción del usuario
# (CLAUDE_CODE_OAUTH_TOKEN de `claude setup-token`, solo en /opt/apps/pia/.env).
FROM node:22-bookworm-slim

ARG TTYD_VERSION=1.7.7
ARG CLAUDE_CODE_VERSION=2.1.346

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl tini \
 && curl -fsSL -o /usr/local/bin/ttyd "https://github.com/tsl0922/ttyd/releases/download/${TTYD_VERSION}/ttyd.x86_64" \
 && chmod 755 /usr/local/bin/ttyd \
 && npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
 && npm cache clean --force \
 && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

# Permisos fijos (managed settings): el usuario de la terminal no puede ampliarlos.
COPY managed-settings.json /etc/claude-code/managed-settings.json
COPY workspace/ /workspace/
COPY iniciar.sh /usr/local/bin/iniciar.sh
COPY sesion.sh /usr/local/bin/sesion.sh
RUN chmod 755 /usr/local/bin/iniciar.sh /usr/local/bin/sesion.sh && chmod -R a+rX /workspace /etc/claude-code

ENV HOME=/home/node DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 TZ=America/Bogota LANG=C.UTF-8
USER node
WORKDIR /workspace
EXPOSE 7681
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/iniciar.sh"]
