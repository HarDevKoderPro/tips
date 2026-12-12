# CLAUDE.md · Tips (SmartekSoft)

Contexto operativo del proyecto. **Regla:** cada cambio al proyecto actualiza este archivo en el mismo commit (sección afectada + historial al final). Responder en español.

## 1) Qué es

Tips es la base de conocimiento técnico personal del usuario (comandos, procedimientos, snippets en Markdown) en **https://tips.smarteksoft.com**, parte del sitio privado SmartekSoft. Se consulta de tres formas:

1. **Consulta en la página:** una caja estilo chat que busca en los tips (Enter).
2. **Preguntar a Claude desde la misma página** (Ctrl+Enter o botón azul): Claude Code, con la suscripción del usuario, busca en los tips y, si no alcanzan, en internet; la respuesta se muestra como un tip y se puede guardar.
3. **Conector MCP** `api/mcp.php` para Claude Code (PC) y claude.ai: buscar, leer, guardar y corregir tips.

Nombres históricos: BuscaTips → PIA → SmarTekSoft → Tips. Repo `HarDevKoderPro/tips` (**público**), rama única `main`, carpeta local `D:\VPS\apps\tips`, en el servidor `/opt/apps/pia` (contenedores `pia-*`).

## 2) Estructura

```text
tips/
|- index.html                 página única: consulta, editor, acceso, paleta Ctrl+K
|- css/consulta.css           estilos de la consulta (paleta en variables :root)
|- css/smarteksoft.css        estilos del acceso (estilo Mini Editor Web)
|- js/app.js                  sesión, pase de la landing, latido, paleta Ctrl+K; carga consulta.js
|- js/consulta.js             búsqueda, lista, tip completo, categorías, editor Markdown, conversación con Claude
|- js/efectos.js              fondo Matrix del acceso
|- api/config.php             entorno, PDO, responderJSON()
|- api/sesion.php             sesión segura (cookie pia_session, 5 min de inactividad)
|- api/auth.php               GET estado; POST login | recuperar | pase | logout (freno de intentos)
|- api/clave_maestra.php      clave maestra (bcrypt) y código de recuperación (tabla acceso_maestro)
|- api/pase.php               verificación del pase firmado de la landing (tabla pases_usados)
|- api/tips.php               CRUD de tips
|- api/categorias.php         CRUD de categorías
|- api/mcp.php                conector MCP (JSON-RPC por POST, Bearer)
|- api/terminal_auth.php      verificación de sesión para Caddy (forward_auth de /terminal*)
|- api/test_conexion.php      prueba de conexión PDO
|- claude/                    contenedor del puente de Claude (no entra en la imagen de Apache)
|  |- Dockerfile              node:22 + Claude Code (versión fija) + tini
|  |- servidor.js             POST /terminal/preguntar → `claude -p` → eventos SSE
|  |- managed-settings.json   permisos fijos de Claude Code
|  |- workspace/CLAUDE.md     instrucciones y formato de respuesta de Claude
|  |- workspace/.mcp.json     conector de tips por la red interna
|- infra/csp.conf             Content-Security-Policy (Apache)
|- scripts/clave-maestra.php  define o cambia la clave maestra (CLI)
|- scripts/usuario.php        crea usuarios / cambia contraseña (CLI, heredado)
|- scripts/backup-db.sh       respaldo diario de la BD
|- migrations/000-003         esquema SQL (aplicación manual)
|- images/                    favicon "S" y apple-touch-icon
|- privacy.html, terms.html   páginas legales heredadas de Google OAuth
|- Dockerfile, compose.yml, .env.example, .dockerignore, .gitattributes
|- .github/workflows/deploy.yml
```

## 3) Acceso y sesión

- Se entra **solo desde la landing** `smarteksoft.com` (repo `HarDevKoderPro/smarteksoft`): la tarjeta **SEARCH** (icono cerebro) abre `/api/ir.php?app=tips`, que redirige a `tips.smarteksoft.com/#pase=…` con un pase firmado HMAC-SHA256 (un solo uso, vigencia corta). `js/app.js` lo quita de la barra y lo canjea con `api/auth.php` (accion `pase`). Secreto `PASE_SECRETO` en `/opt/apps/pia/.env` = `PASE_SECRETO_TIPS` en `/opt/apps/smarteksoft/.env` (rotar en ambos y `docker compose up -d`).
- Sin sesión, la página vuelve a `https://smarteksoft.com/`. «Salir» cierra la sesión y vuelve allá. El formulario de clave maestra propio sigue en `index.html` pero no se muestra.
- Sesión `pia_session`: cookie de sesión del navegador, expira tras 5 min sin peticiones; `js/app.js` envía un latido cada minuto. Una pestaña nueva sin pase (marca `sts_pestana` en `sessionStorage`) cierra la sesión.
- En cada latido consulta también `smarteksoft.com/api/auth.php` (CORS con credenciales): si la sesión de la landing terminó, cierra la de Tips.
- Clave maestra + código de recuperación (`api/clave_maestra.php`); freno de intentos en `api/auth.php` (tabla `intentos_login`). Cambiar la clave: `cd /opt/apps/pia && docker compose exec app php scripts/clave-maestra.php`.
- Toda la API exige sesión; `POST/PUT/DELETE` exigen rol `admin`. Nunca autorizar por datos que mande el frontend.

## 4) Consulta (frontend)

`index.html` + `js/consulta.js` + `css/consulta.css`. Tema negro, superficies grafito, texto gris suave, acento azul `#6cb6ff`, ámbar solo para lo buscado, color `--c-claude` para lo de Claude.

- **Buscar (Enter):** en lenguaje natural; descarta palabras de relleno, singular/plural equivalen, sinónimos mínimos (`SINONIMOS`), busca en título, categoría (peso 8) y contenido sin tildes. Lista hasta 10 tips con todas las palabras; si ninguno las tiene todas, los de más coincidencias indicando cuáles faltaron. La lista muestra solo título y categoría; al elegir se abre el tip completo con «← N tips relacionados».
- **Tip abierto:** Markdown con `marked` + `highlight.js` (CDN), botón de copiar en cada bloque de código, quita el primer encabezado si repite el título, resalta lo buscado. Acciones: selector de categoría (asigna al cambiar, con «+ Nueva categoría…»), «Editar», «Eliminar» (confirmación en la página). Al final, «¿Este tip no responde tu pregunta? · Preguntar a Claude».
- **Sin coincidencias:** «Preguntar a Claude» o «Escribirlo yo».
- **Categorías:** botón arriba (y Ctrl+K) lista todos los tips por categoría, «Sin categoría» primero; el botón cambia a «Volver a la consulta».
- **+ Nuevo tip / Editar:** formulario título, categoría y mini editor Markdown (Subtítulo, Negrita, 1. Pasos, • Viñetas, código en línea, bloque de código, Vista previa; Enter continúa listas).
- **Caja:** el texto queda en la caja; borrarlo todo o Esc con la caja vacía vuelve al inicio (salvo en conversación con Claude).
- **Paleta Ctrl+K** (`js/app.js`): buscar, preguntar a Claude, crear tip, categorías, ir a SmartekSoft, cerrar sesión.
- **Caché:** parámetro `v=` compartido en `index.html` y `js/app.js` (incluido el import de `consulta.js` y `efectos.js`). Subirlo en ambos con cada cambio de frontend. Actual: `20261211-21`.

## 5) Preguntar a Claude

- **Frontend** (`preguntarClaude` en `js/consulta.js`): `POST /terminal/preguntar` con `{pregunta, sesion}`; lee eventos SSE `sesion`, `paso`, `mensaje`, `texto`, `fin`, `error`. Muestra los pasos («Buscando en tus tips…», «Buscando en internet…», «Leyendo …») con indicador, el texto en vivo y al final la respuesta en Markdown con «Guardar como tip» (editor con la respuesta), «Responder» y «Detener» mientras trabaja. Los pasos quedan plegados en «N pasos».
- **Modo conversación:** al preguntar aparece «Conversación con Claude · Terminar ✕» sobre la caja; Enter responde a Claude (mismo `session_id`, `--resume`), borrar la caja no limpia la pantalla y las respuestas se apilan. Se sale con «Terminar», Esc con la caja vacía, Categorías o Nuevo tip.
- **Contenedor** `claude` (`pia-claude-1`, red `proxy`, sin puertos publicados): `claude/servidor.js` (Node sin dependencias, puerto 7681) ejecuta `claude -p --output-format stream-json --verbose --include-partial-messages` en `/workspace`. Exige `Origin: https://tips.smarteksoft.com` y JSON, máximo 2 consultas simultáneas, 5 min por consulta, mata el proceso si el cliente se desconecta. `GET /terminal/estado` dice si hay token.
- **Autenticación de Claude:** `CLAUDE_CODE_OAUTH_TOKEN` (suscripción Pro del usuario, generado con `claude setup-token`) solo en `/opt/apps/pia/.env`. Consume el mismo límite de uso del plan.
- **Herramientas:** conector de tips por la red interna (`http://pia-app-1/api/mcp.php`, `MCP_TOKEN`) + WebSearch/WebFetch. `managed-settings.json` niega Bash, Edit, Write, Read, Glob, Grep, Agent, TodoWrite, `guardar_tip` y `corregir_tip` (guardar se hace con el botón de la app). Formato de respuesta en `claude/workspace/CLAUDE.md`.
- **Aislamiento:** `read_only`, `cap_drop: ALL`, `no-new-privileges`, 1 GB, 256 procesos; `~/.claude` (sesiones) en el volumen `claude_home`. Sin socket de Docker ni credenciales de BD.
- **Caddy** (`/opt/caddy/Caddyfile`, bloque `tips.smarteksoft.com`, fuera de este repo): `handle /terminal*` → `forward_auth pia-app-1:80 uri /api/terminal_auth.php` (204 con sesión admin, 401 sin ella) → `reverse_proxy pia-claude-1:7681`; el resto va a `pia-app-1:80`.
- **Actualizar Claude Code:** subir `CLAUDE_CODE_VERSION` en `claude/Dockerfile` (autoactualización desactivada).

## 6) API

Respuesta uniforme `{ "success": bool, "message": string, "data": any }` (`responderJSON`). CORS de `tips.php` y `categorias.php`: `https://tips.smarteksoft.com` (el frontend usa rutas relativas).

- `api/tips.php`: `GET` (todos) · `GET ?id=` · `GET ?buscar=` (LIKE en nombre o contenido) · `POST` (crear; `nombre` ≤255, `contenido` y `categoria_id` obligatorios) · `PUT ?id=` (al menos un campo) · `DELETE ?id=`.
- `api/categorias.php`: `GET` · `POST` (`nombre` ≤100, único) · `PUT ?id=` (renombrar) · `DELETE ?id=` (solo sin tips).
- `api/auth.php`: `GET` estado de sesión · `POST {accion: login|recuperar|pase|logout}`.
- `api/mcp.php`: MCP por HTTP (JSON-RPC por POST, sin SSE). Herramientas `buscar_tips`, `leer_tip`, `listar_categorias`, `guardar_tip`, `corregir_tip` (sin borrar; corregir guarda la versión anterior en `tips_historial`). `Authorization: Bearer` con `MCP_TOKEN` (Claude Code del PC y puente de Claude) o `MCP_TOKEN_WEB` (conector de claude.ai); revocar vaciando la variable y `docker compose up -d`. Sin token configurado responde 503. Rechaza `Origin` distinto de tips y `https://claude.ai`. `ocultarSecretos()` en todo lo que sale y `contieneSecretos()` impide guardar claves.
- `api/terminal_auth.php`: 204/401 para el `forward_auth` de Caddy.

## 7) Datos

MariaDB 11.4 (`pia-db-1`, red interna `pia_internal`), `utf8mb4_unicode_ci`.

- `tips` (id, nombre, contenido, categoria_id → categorias ON DELETE SET NULL, fecha_creacion, fecha_modificacion) y `categorias` (id, nombre único, fecha_creacion).
- Acceso: `usuarios`, `roles` (`admin`, `invitado`, `docente`, `estudiante`), `usuarios_roles`, `identidades_usuario` (heredada de Google, sin uso), `acceso_maestro`, `intentos_login`, `pases_usados`.
- `tips_historial`: versiones anteriores al corregir por MCP.
- Las tablas `acceso_maestro`, `intentos_login`, `pases_usados` y `tips_historial` se crean solas desde PHP; las de `migrations/` se aplican a mano (instalación nueva: `000_create_schema.sql`).

## 8) Despliegue e infraestructura

- **Push a `main` = despliegue.** Workflow `Deploy al VPS`: SSH con llave restringida (`restrict,command="cd /opt/apps/pia && git pull --ff-only origin main && docker compose up -d --build"`) y verificación de `https://tips.smarteksoft.com`. Secrets: `VPS_HOST` (IP), `VPS_USER` (`deploy`), `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `VPS_PORT` opcional. Manual en el VPS: `cd /opt/apps/pia && git pull --ff-only origin main && docker compose up -d --build`.
- **Servidor:** Contabo VPS, Ubuntu 24.04, Docker, UFW, Fail2ban. Acceso desde el PC: `ssh contabo` (usuario `deploy`). Caddy (`/opt/caddy`) es lo único público (80/443); los contenedores no publican puertos. DNS en Cloudflare, `tips` solo DNS.
- **Contenedores:** `pia-app-1` (PHP 8.3 + Apache, redes `pia_internal` y `proxy`), `pia-db-1` (MariaDB, solo `pia_internal`), `pia-claude-1` (puente de Claude, `proxy`).
- **Imagen de Apache:** `COPY . /var/www/html/`; `.dockerignore` excluye lo que no debe servirse (`.git`, `.github`, `.env*`, `*.sql`, `migrations`, `scripts`, `claude`, docs, archivos Docker). **Todo archivo nuevo que no deba ser público va a `.dockerignore`.**
- **CSP** activa (`infra/csp.conf`): `'self'`, jsDelivr y cdnjs para scripts, estilos en línea, imágenes `https:`/`data:`, `connect-src 'self' https://smarteksoft.com`. Un origen nuevo debe agregarse ahí.
- **Secretos** solo en `/opt/apps/pia/.env` (600, fuera de git): BD, `PASE_SECRETO`, `MCP_TOKEN`, `MCP_TOKEN_WEB`, `CLAUDE_CODE_OAUTH_TOKEN`. `.env.example` documenta las variables. Nunca escribir secretos en el repo (es público), en tips ni en la documentación.
- **Respaldos:** `scripts/backup-db.sh` por cron de `deploy` a las 08:30 hora del VPS (`Europe/Berlin`): dump validado en `~/backups/pia` (14 días) y copia cifrada en Google Drive con rclone `pia-crypt:` (90 días). Log: `~/backups/pia/backup.log` (sin alertas; revisar a mano). Restauración probada el 2026-10-10 en un contenedor desechable (el dump trae `CREATE DATABASE`: nunca cargarlo en `pia-db-1` salvo para sobrescribir producción). Snapshots de Contabo: `Base-segura-docker-caddy`, `Pia-restaurado-y-verificado`.
- `.gitattributes` fuerza LF en `*.sh`.
- Cambios que afecten al servidor (subdominio, puerto, contenedor, software, respaldo): avisar que hay que actualizar `D:\VPS\documentacion.pdf` desde la sesión de `D:\VPS`.

## 9) Riesgos y pendientes

1. El repo es **público**: el historial conserva credenciales antiguas de cPanel (ya rotadas) y el respaldo `pia_buscatips_backup_2026-08-23.sql` (64 tips). Decisión del 2026-10-10: no purgar.
2. `README.md` está desactualizado (describe BuscaTips con lista lateral y Google).
3. Sin tests automáticos; el workflow no aplica migraciones.
4. Respaldos sin alertas; no se ha probado descifrar una copia desde Drive.
5. Pendiente: actualizar `D:\VPS\documentacion.pdf` con `pia-claude-1` y la ruta `/terminal` de Caddy.
6. Restos heredados sin uso: `scripts/usuario.php`, `identidades_usuario`, `privacy.html`, `terms.html`, rol `invitado`, formulario de clave propio en `index.html`.

## 10) Historial de cambios

- 2026-06-21: Creacion inicial de `AGENTS.md` con analisis completo del estado actual del proyecto.
- 2026-06-21: Alineacion de `README.md` con el estado real del repo (se removieron referencias a `css/fonts.css`, `test_api.html` y `tips.json`).
- 2026-06-21: Fase 1 de PIA: se agrego `js/app.js`, Home con modulos `Tips/Drive`, rutas hash, fondo matrix con silueta hacker y placeholder de Drive; Tips queda operativo como modulo interno.
- 2026-06-21: Ajuste visual Home Fase 1: titulo principal cambiado a `SmarTekSoft PIA`, subtitulo `Personal Information Admin` centrado, y aumento de tamano de iconos en tarjetas de modulos.
- 2026-06-21: Refinamiento visual Home Fase 1: iconos de modulos aumentados a 44px y efecto glow en hover para mejorar legibilidad y foco visual.
- 2026-06-21: Microinteracciones Home Fase 1: hover de tarjetas reforzado (elevacion, fondo y sombra) y pulso sutil de iconos con glow para feedback visual mas claro.
- 2026-06-21: Ajuste de fondo Home Fase 1: overlay matrix uniformado para eliminar exceso de luz lateral derecha y equilibrar el contraste general.
- 2026-06-21: Ajuste de contraste matrix Home Fase 1: se redujo opacidad del overlay y se incremento brillo/estela de caracteres para mejorar visibilidad del efecto sin perder uniformidad.
- 2026-06-21: Correccion de carga Home Fase 1: el modulo Tips se paso a importacion diferida en `js/app.js` para evitar bloquear la inicializacion del fondo matrix cuando exista un error en el modulo de Tips.
- 2026-06-21: Simplificacion visual Home Fase 1: se removio fondo matrix/silueta y se adopto fondo oscuro minimalista para mayor estabilidad visual y tecnica.
- 2026-06-21: Correccion funcional Tips Fase 1: `js/script.js` ahora soporta inicializacion post `DOMContentLoaded` para que busqueda y CRUD funcionen correctamente al entrar desde Home con importacion diferida.
- 2026-08-07: Layout desktop de Tips: el panel lateral pasa a ancho responsivo limitado (`400px` a `520px`) para dar mas espacio a titulos y acciones de cada tip; el visor usa el espacio restante.
- 2026-08-07: Acciones de Tips: los iconos de editar y eliminar quedan visibles permanentemente en cada resultado del panel lateral.
- 2026-08-07: Interfaz Tips: se centro el titulo `PIA Tips` del panel lateral.
- 2026-08-08: Categorías de Tips: se agregan migración SQL, API de categorías, asignación por tip, creación desde el editor y filtrado combinado por categoría y texto.
- 2026-08-08: Caché de frontend: se agrega versionado manual compartido a CSS y módulos JavaScript para forzar la carga de recursos actualizados tras cada deploy.
- 2026-08-08: Resultados por categoría: se agregan contadores en el filtro y un control adyacente para expandir o colapsar la lista por categoría; se completa su inclusión en HTML y JavaScript tras detectar un despliegue incompleto.
- 2026-08-08: Búsqueda de Tips: se elimina el icono decorativo de lupa, se aclara el placeholder por nombre y se expande visualmente la lista al escribir una búsqueda.
- 2026-08-08: Categorías obligatorias: se bloquea el guardado de tips sin categoría en frontend y API, y se muestra un check con tooltip en los tips ya clasificados.
- 2026-08-08: Gestión de categorías: se permite renombrar categorías y eliminar únicamente las que no tienen tips asignados; los contadores se concentran en ese panel para simplificar el selector.
- 2026-08-08: Bloques de código: se integra Highlight.js para resaltar sintaxis en Markdown con estilos oscuros compatibles con PIA Tips.
- 2026-08-08: Corrección de resaltado: Highlight.js procesa los bloques HTML resultantes de Marked para compatibilidad con su versión actual de CDN.
- 2026-08-08: Corrección de CDN: se reemplaza la distribución CommonJS de Highlight.js por su build de navegador, que expone `window.hljs` para el resaltado.
- 2026-08-08: Selección de Tips: el tip abierto se diferencia visualmente en la lista mediante un efecto glass translúcido.
- 2026-08-22: Se revierte la prueba temporal de Netlify contra la API de Colombia Hosting; `js/libreria.js` vuelve a usar las rutas relativas `api/tips.php` y `api/categorias.php` para preparar el despliegue autónomo en VPS.
- 2026-08-23: Preparación de PIA para VPS en la rama `infra/vps-pia`: se agrega Docker Compose con PHP/Apache y MariaDB aislada, plantilla de variables de entorno y configuración PHP sin credenciales hardcodeadas.
- 2026-08-23: Se agrega `migrations/000_create_schema.sql` para inicializar desde cero las tablas `categorias` y `tips` en despliegues Docker del VPS, con índices para categoría y fecha de modificación.
- 2026-08-23: PIA se despliega y valida en Contabo con datos restaurados (7 categorías y 64 tips), Caddy, Docker y MariaDB aislada; `https://smarteksoft.com` queda activo con HTTPS de Let's Encrypt y DNS administrado por Cloudflare.
- 2026-09-05: Base de autenticación futura: se agregan roles, usuarios, relación usuario-rol e identidades externas a la instalación nueva y mediante la migración `002_add_usuarios_y_roles.sql`; no se altera aún el acceso público ni el CRUD existente.
- 2026-09-06: Se agrega `api/auth.php` con configuración única del administrador inicial, login/logout local y sesiones seguras; la cookie usa el valor de entorno `production` para activar `Secure`. La protección del CRUD y la interfaz de login quedan para pasos posteriores.
- 2026-09-06: Se protege el CRUD de tips y categorías en API mediante sesión autenticada y se agrega un modal de login local previo a las acciones de modificación; lectura y búsqueda siguen públicas.
- 2026-09-06: Se corrige la consulta de login local para usar parámetros PDO separados al comparar usuario y correo, evitando el error SQLSTATE HY093 en MariaDB.
- 2026-09-06: Se agrega indicador de sesión activa y cierre de sesión manual en Tips; al cerrarla, las modificaciones vuelven a requerir autenticación.
- 2026-09-06: Al cerrar sesión en Tips, se recarga la aplicación para limpiar el editor o contenido abierto y restaurar la vista inicial de consulta.
- 2026-09-06: El formulario de acceso limpia usuario y contraseña al cargar, abrir y cerrar el modal, y desactiva el autocompletado para evitar que credenciales queden visibles en equipos compartidos.
- 2026-09-06: La autenticación pasa a Google Identity Services desde Home. La API vincula identidades Google y exige sesión para consultar Tips; `hardevkoder@gmail.com` recibe rol admin y cualquier otra cuenta recibe invitado sin permisos de modificación. Se agrega `003_add_rol_invitado.sql`, se deshabilitan visualmente las acciones de invitados y el cierre de sesión se mueve a un icono junto al título de PIA.
- 2026-09-06: Se corrige el mapeo de `GOOGLE_CLIENT_ID` en `compose.yml` para exponer la variable de entorno del VPS al contenedor PHP.
- 2026-09-06: Se agregan `privacy.html` y `terms.html` como páginas públicas requeridas por Google OAuth para permitir publicar el acceso de cuentas externas.
- 2026-10-09: `AGENTS.md` se renombra a `CLAUDE.md` como archivo de contexto principal; se conserva el contenido y se actualizan sus referencias internas.
- 2026-10-09: Se corrige la sección de datos: la autenticación Google figura como activa, se documenta el rol `invitado` y la migración `003_add_rol_invitado.sql`.
- 2026-10-09: Se revierte la prueba de despliegue: el título vuelve a `PIA Tips` y la versión de recursos estáticos a `20260906-03`. Flujo de despliegue manual en VPS verificado.
- 2026-10-09: Despliegue automático al VPS: `main` pasa a ser la rama de producción; el workflow FTP de Colombia Hosting se reemplaza por `Deploy al VPS`, que usa SSH con una llave restringida por comando forzado y verifica el sitio tras desplegar. Se actualiza `README.md`.
- 2026-10-10: Se detecta que el respaldo SQL versionado y la documentación se servían públicamente por `COPY . /var/www/html/`. Se amplía `.dockerignore`, se retira el respaldo del repo (`/*.sql` en `.gitignore`) y se documentan la regla de imagen Docker y el riesgo de historial. Los secrets FTP se eliminaron de GitHub; el despliegue usa solo los secrets `VPS_*` (`VPS_KNOWN_HOSTS` contiene la llave `ssh-ed25519` del servidor).
- 2026-10-10: Se elimina la rama `infra/vps-pia` (local, GitHub y VPS); `main` queda como única rama. Se decide no purgar el respaldo SQL del historial de git.
- 2026-10-10: Respaldos automáticos de la base de datos: se agrega `scripts/backup-db.sh` (dump validado, rotación local y copia cifrada a Google Drive con rclone) y `.gitattributes` para mantener LF en scripts; `scripts/` se excluye de la imagen Docker.
- 2026-10-10: Respaldos configurados en el VPS: rclone instalado, remotes `gdrive` (scope `drive.file`) y `pia-crypt` (`gdrive:PIA-respaldos`), primer respaldo cifrado verificado y cron diario `30 8 * * *` (zona del VPS `Europe/Berlin`). Se corrige `RCLONE_REMOTE` vacío para desactivar la subida.
- 2026-10-10: Prueba del flujo de trabajo con despliegue automático (título temporal `PIAS Tips`, revertido). Versión de recursos estáticos actual: `20261010-02`.
- 2026-10-10: Corrección de navegación: al recargar en `#tips` la sesión se resolvía después del enrutado y la app quedaba en Home con el hash `#tips`, de modo que el botón Tips no respondía. Ahora `consultarSesion` vuelve a resolver la ruta y los botones de módulo usan `navegar`. Versión de recursos: `20261010-03`.
- 2026-10-10: Bloques de código: se agrega un botón de copiar con confirmación visual en la vista del tip y en la vista previa del editor. Versión de recursos: `20261010-04`.
- 2026-10-10: Inicio de sesión automático con Google (`auto_select` + `prompt()`), sesión PHP de 7 días y botones de regreso a Home que ya no cierran la sesión. Versión de recursos: `20261010-05`.
- 2026-10-10: Se agrega la lista de pendientes acordados en la sección 8.
- 2026-10-10: CORS de `api/tips.php` y `api/categorias.php` restringido a `https://smarteksoft.com` (pendiente 2 cerrado).
- 2026-10-10: VPS reiniciado; contenedores levantados automáticamente y sitio verificado (pendiente 1 cerrado).
- 2026-10-10: Verificado el respaldo programado de las 08:30 y probada una restauración completa en un contenedor MariaDB desechable; se documenta el procedimiento (pendientes 3 y 4 cerrados).
- 2026-10-10: Inicio automático de Google verificado en producción (pendiente 6 cerrado). Migración a VPS con despliegue continuo completada.
- 2026-10-10: Retiro de PIA de Colombia Hosting: contraseña de cPanel cambiada, base `tucultur_buscatips_db`, archivos y subdominio `digitalbrain.girabienes.com` eliminados, y acceso MySQL remoto `%.%.%.%` retirado (pendiente 7 cerrado).
- 2026-10-10: Llave de despliegue regenerada (`github-actions-deploy-2026-10-10b`), actualizado `VPS_SSH_KEY` y retiradas las llaves anteriores del VPS (pendiente 8 cerrado).
- 2026-11-22: Nuevo favicon de SmartekSoft (letra "S" blanca gruesa sobre fondo azul degradado, a sangre completa para que destaque): `favicon.svg`, `favicon.ico`, `favicon-32.png` y `apple-touch-icon.png` reemplazan a `code.ico`.
- 2026-12-05: Sesión ligada a la pestaña: cookie de sesión del navegador, expiración por 5 minutos de inactividad con latido de `js/app.js` cada minuto y cierre de sesión al abrir una pestaña nueva. Versión de recursos: `20261205-01`.
- 2026-10-10: Se descartan las alertas de respaldo y se cierra la etapa de migración a VPS; los próximos cambios son nuevas funcionalidades.
- 2026-12-05: La app pasa a `https://tips.smarteksoft.com`: repositorio renombrado a `HarDevKoderPro/tips`, CORS de `api/tips.php` y `api/categorias.php` y verificación de `deploy.yml` apuntan a `tips`. `smarteksoft.com` queda como redirección temporal hasta publicar la landing general.
- 2026-12-05: Tips queda solo con los tips: se quitan el inicio, Clases, Mis apps, Drive y `api/estado.php` (pasan a la landing `smarteksoft.com`). Con sesión se entra directo a los tips; la barra lateral tiene «← SmartekSoft» (vuelve a la landing) y «Salir». Paleta Ctrl+K: crear tip, buscar, ir a SmartekSoft, cerrar sesión. Versión de recursos: `20261205-02`.
- 2026-12-09: CSP activa (cabecera `Content-Security-Policy`, antes probada en solo reporte sin infracciones): `infra/csp.conf` + `a2enmod headers`/`a2enconf csp` en el `Dockerfile`. Permite `'self'`, jsDelivr y cdnjs (scripts), estilos en línea (`style-src 'unsafe-inline'`), imágenes `https:`/`data:`. Un origen nuevo (CDN, iframe, fuente) debe agregarse a `infra/csp.conf` o el navegador lo bloquea. Reversa: renombrar a `Content-Security-Policy-Report-Only`.
- 2026-12-10: Entrada directa desde la landing con pase de un solo uso: `api/pase.php`, accion `pase` en `api/auth.php` (con el mismo freno de intentos), tabla `pases_usados` (se crea sola), variable `PASE_SECRETO` en `compose.yml` y `.env.example`, `js/app.js` canjea `#pase=` en vez de cerrar la sesión de pestaña nueva. Versión de recursos: `20261210-01`.
- 2026-12-10: Tips pasa a depender de la landing: sin sesión vuelve a las tarjetas de `smarteksoft.com`, «Salir» cierra la sesión y vuelve allá, y el latido cierra Tips si la sesión de la landing terminó (CSP `connect-src` + `https://smarteksoft.com`). Versión de recursos: `20261210-02`.
- 2026-12-11: Conector MCP `api/mcp.php` para consultar y alimentar los tips desde Claude (Claude Code con token `MCP_TOKEN`), con ocultado de secretos e historial de correcciones (`tips_historial`).
- 2026-12-11: Conector disponible en claude.ai (web, escritorio y móvil) con llave propia `MCP_TOKEN_WEB`; `api/mcp.php` acepta cualquiera de las dos llaves y el origen `https://claude.ai`.
- 2026-12-11: Interfaz minimalista estilo chat (`js/consulta.js`, `css/consulta.css`): una caja de consulta y el mejor tip en un cuadro resaltado; se retiran lista lateral, editor y categorías de la página (`css/style.css`, `js/script.js`, `js/libreria.js`). Paleta Ctrl+K: buscar, SmartekSoft, salir. Versión de recursos: `20261211-01`.
- 2026-12-11: Consulta: cada búsqueda reemplaza a la anterior y, al escribir, se listan los tips relacionados para escoger (teclado o clic). Versión de recursos: `20261211-02`.
- 2026-12-11: Botón «+ Nueva consulta» (y Esc con la caja vacía) para limpiar y empezar de nuevo. Versión de recursos: `20261211-03`.
- 2026-12-11: Lo buscado permanece en la caja para corregirlo; al borrarlo todo se limpia la pantalla. Se quita la burbuja con la consulta. Versión de recursos: `20261211-04`.
- 2026-12-11: Se quitan los botones «+ Nueva consulta» y la flecha de buscar: la consulta se ejecuta con Enter y se limpia borrando el texto. Versión de recursos: `20261211-05`.
- 2026-12-11: El botón Copiar queda fuera del bloque de código, arriba a la derecha. Versión de recursos: `20261211-06`.
- 2026-12-11: El botón Copiar pasa a ícono (dos hojas; ✓ verde al copiar). Versión de recursos: `20261211-07`.
- 2026-12-11: Consulta en lenguaje natural: sin sugerencias al escribir; con Enter se descartan palabras de relleno, se buscan las raíces de las palabras clave y se lista hasta 10 tips relacionados (nombre, categoría y fragmento resaltado); al elegir uno se abre completo con «← N tips relacionados» para volver. Versión de recursos: `20261211-08`.
- 2026-12-11: Coincidencia exacta: se listan solo los tips que contienen todas las palabras clave completas (sin raíces). Sin coincidencia se propone el tip: «Proponer con Claude ↗» (abre `claude.ai/new?q=` con la petición para redactarlo y guardarlo con el conector tras aprobarlo) o «Escribirlo yo» (formulario título/categoría/contenido → `POST api/tips.php`). Tema negro y colores de texto de la interfaz anterior (títulos `#7fdbca`, h2 `#82aaff`, h3 `#addb67`, código en línea `#ecc48d`). Versión de recursos: `20261211-09`.
- 2026-12-11: Búsqueda: también en el nombre de la categoría (peso 8), singular y plural equivalen, sinónimos mínimos (`SINONIMOS`: ejercicio↔enunciado/reto…) y, si no están todas las palabras, se listan los tips con más coincidencias indicando cuáles faltaron. Versión de recursos: `20261211-10`.
- 2026-12-11: La lista de resultados muestra solo títulos y categoría (sin fragmento del contenido); el contenido aparece al hacer clic. Versión de recursos: `20261211-11`.
- 2026-12-11: Gestión desde la consulta: botón «Categorías» (arriba y en Ctrl+K) lista todos los tips agrupados por categoría («Sin categoría» primero, en naranja); en cada tip, selector de categoría que se asigna al cambiarlo (con «+ Nueva categoría…»), «Editar» (formulario título/categoría/contenido → `PUT api/tips.php`) y «Eliminar» con confirmación en la página (`DELETE`). Versión de recursos: `20261211-12`.
- 2026-12-11: Salida de Categorías: «✕» en la lista y el botón de arriba cambia a «Volver a la consulta» (vuelve a los resultados de lo escrito o a la pantalla inicial). Versión de recursos: `20261211-13`.
- 2026-12-11: Se quita el enlace «← SmartekSoft» de la barra: «Salir» es el regreso a las tarjetas de la landing. Versión de recursos: `20261211-14`.
- 2026-12-11: Paleta unificada en variables de `css/consulta.css`: fondo negro, superficies grafito, texto `#cdd5de`, títulos `#f0f3f6`, un acento azul `#6cb6ff` (subtítulos h3, viñetas, enlaces, borde superior del cuadro) y ámbar solo para lo buscado; código con tema oscuro sobrio. Se retira el verde lima. También se quita el primer encabezado (h1–h4) si repite el título del tip. Versión de recursos: `20261211-15`.
- 2026-12-11: Botón «+ Nuevo tip» (arriba y en Ctrl+K) con formulario título/categoría y mini editor Markdown (barra: Subtítulo, Negrita, 1. Pasos, • Viñetas, código en línea, bloque de código y Vista previa; Enter continúa la lista y Enter en un elemento vacío la termina). El mismo editor se usa al editar. Versión de recursos: `20261211-16`.
- 2026-12-11: Los cuadros de tips toman el estilo de la caja de consulta (fondo `#0b0d10`, borde `#1f262e`, radio 16, sin línea azul) y el texto pasa a gris suave `#9ea7b3`; títulos `#e6edf3`. Versión de recursos: `20261211-17`.
- 2026-12-11: Terminal de Claude embebida: contenedor `claude` (ttyd + Claude Code con la suscripción, conector de tips interno y búsqueda web, sin shell), panel «>_ Terminal» en la consulta, `api/terminal_auth.php` para `forward_auth` de Caddy en `/terminal*`, variable `CLAUDE_CODE_OAUTH_TOKEN`. Versión de recursos: `20261211-18`.
- 2026-12-11: La respuesta de Claude pasa a la ventana de la consulta: se retiran ttyd y el panel «>_ Terminal»; `claude/servidor.js` (puente `claude -p` → SSE) y `preguntarClaude` en `js/consulta.js` muestran pasos y respuesta en Markdown como un tip, con «Guardar como tip» y conversación continua. Ctrl+Enter pregunta a Claude. Versión de recursos: `20261211-19`.
- 2026-12-11: El botón «Preguntar a Claude» también queda al final de cada tip abierto («¿Este tip no responde tu pregunta?»), no solo bajo la lista. Versión de recursos: `20261211-20`.
- 2026-12-11: Conversación con Claude (pensada también para el móvil): al preguntar se entra en modo conversación (aviso «Conversación con Claude · Terminar ✕» sobre la caja); Enter responde a Claude, borrar la caja ya no limpia la pantalla y cada respuesta se agrega debajo de la anterior. Se sale con «Terminar», Esc con la caja vacía, Categorías o Nuevo tip. Versión de recursos: `20261211-21`.
- 2026-12-11: CLAUDE.md reescrito con el estado real (acceso por pase, consulta, Preguntar a Claude, MCP, infraestructura, riesgos); se retiran las secciones históricas de Google, PIA y la interfaz anterior. El historial se conserva.
