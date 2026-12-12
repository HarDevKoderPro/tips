// Puente HTTP entre la consulta de Tips y Claude Code (suscripción del usuario).
// POST /terminal/preguntar {pregunta, sesion?} → eventos SSE con los pasos, el texto y la respuesta final.
// Caddy solo deja pasar /terminal* con sesión de Tips (forward_auth contra api/terminal_auth.php).
"use strict";

const http = require("http");
const { spawn } = require("child_process");

const PUERTO = 7681;
const ORIGEN = "https://tips.smarteksoft.com";
const MAX_PREGUNTA = 4000;
const MAX_SIMULTANEAS = 2;
const LIMITE_MS = 5 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let activas = 0;

function responder(res, codigo, mensaje) {
  res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify({ success: codigo < 400, message: mensaje }));
}

// Describe en una línea lo que Claude está haciendo con cada herramienta.
function describirPaso(nombre, entrada = {}) {
  const corto = (t) => String(t ?? "").slice(0, 90);
  switch (nombre) {
    case "mcp__tips__buscar_tips": return `Buscando en tus tips: «${corto(entrada.consulta ?? entrada.texto ?? entrada.query ?? Object.values(entrada)[0])}»`;
    case "mcp__tips__leer_tip": return `Leyendo el tip ${corto(entrada.id)}`;
    case "mcp__tips__listar_categorias": return "Revisando las categorías de tus tips";
    case "WebSearch": return `Buscando en internet: «${corto(entrada.query)}»`;
    case "WebFetch": {
      let sitio = entrada.url;
      try { sitio = new URL(entrada.url).hostname; } catch {}
      return `Leyendo ${corto(sitio)}`;
    }
    default: return `Usando ${nombre.replace(/^mcp__\w+__/, "")}`;
  }
}

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    let datos = "";
    req.setEncoding("utf8");
    req.on("data", (c) => {
      datos += c;
      if (datos.length > 64 * 1024) { rechazar(new Error("Petición demasiado grande.")); req.destroy(); }
    });
    req.on("end", () => resolver(datos));
    req.on("error", rechazar);
  });
}

async function preguntar(req, res) {
  // Solo la propia app (evita que otra página use la sesión del navegador).
  if (req.headers.origin !== ORIGEN) return responder(res, 403, "Origen no permitido.");
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) return responder(res, 415, "Se espera JSON.");

  let cuerpo;
  try { cuerpo = JSON.parse(await leerCuerpo(req)); } catch { return responder(res, 400, "JSON no válido."); }
  const pregunta = String(cuerpo?.pregunta ?? "").trim();
  const sesion = cuerpo?.sesion ? String(cuerpo.sesion) : "";
  if (!pregunta || pregunta.length > MAX_PREGUNTA) return responder(res, 400, "Escribe una pregunta (máximo 4000 caracteres).");
  if (sesion && !UUID.test(sesion)) return responder(res, 400, "Sesión no válida.");
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) return responder(res, 503, "Falta CLAUDE_CODE_OAUTH_TOKEN en el servidor.");
  if (activas >= MAX_SIMULTANEAS) return responder(res, 429, "Ya hay una consulta en curso; espera a que termine.");

  activas++;
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  });
  const enviar = (evento) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(evento)}\n\n`); };

  const args = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];
  if (sesion) args.push("--resume", sesion);
  const hijo = spawn("claude", args, { cwd: "/workspace", env: process.env, stdio: ["pipe", "pipe", "pipe"] });
  hijo.stdin.end(pregunta);

  let terminado = false;
  let errores = "";
  let pendiente = "";
  const limite = setTimeout(() => { enviar({ tipo: "error", mensaje: "La consulta tardó demasiado (5 min) y se detuvo." }); hijo.kill("SIGTERM"); }, LIMITE_MS);

  const procesar = (linea) => {
    let e;
    try { e = JSON.parse(linea); } catch { return; }
    if (e.type === "system" && e.subtype === "init") {
      enviar({ tipo: "sesion", id: e.session_id });
    } else if (e.type === "stream_event") {
      const ev = e.event || {};
      if (ev.type === "message_start") enviar({ tipo: "mensaje" });
      else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") enviar({ tipo: "texto", delta: ev.delta.text });
    } else if (e.type === "assistant") {
      for (const bloque of e.message?.content || []) {
        if (bloque.type === "tool_use" && bloque.name !== "ToolSearch") enviar({ tipo: "paso", texto: describirPaso(bloque.name, bloque.input) });
      }
    } else if (e.type === "result") {
      terminado = true;
      if (e.is_error) enviar({ tipo: "error", mensaje: String(e.result || "Claude no pudo responder.").slice(0, 500), sesion: e.session_id });
      else enviar({ tipo: "fin", respuesta: e.result || "", sesion: e.session_id, segundos: Math.round((e.duration_ms || 0) / 1000) });
    }
  };

  hijo.stdout.setEncoding("utf8");
  hijo.stdout.on("data", (trozo) => {
    pendiente += trozo;
    let i;
    while ((i = pendiente.indexOf("\n")) >= 0) {
      const linea = pendiente.slice(0, i).trim();
      pendiente = pendiente.slice(i + 1);
      if (linea) procesar(linea);
    }
  });
  hijo.stderr.setEncoding("utf8");
  hijo.stderr.on("data", (t) => { errores = (errores + t).slice(-2000); });

  hijo.on("close", (codigo) => {
    clearTimeout(limite);
    activas--;
    if (pendiente.trim()) procesar(pendiente.trim());
    if (!terminado) {
      console.error(`claude terminó con código ${codigo}: ${errores}`);
      enviar({ tipo: "error", mensaje: "Claude se detuvo sin responder. Intenta de nuevo." });
    }
    res.end();
  });

  // Si el usuario cierra o cancela, se detiene Claude.
  res.on("close", () => { if (hijo.exitCode === null) hijo.kill("SIGTERM"); });
}

http.createServer((req, res) => {
  const ruta = (req.url || "").split("?")[0];
  if (req.method === "POST" && ruta === "/terminal/preguntar") {
    preguntar(req, res).catch((e) => { console.error(e); if (!res.headersSent) responder(res, 500, "Error interno."); else res.end(); });
  } else if (req.method === "GET" && ruta === "/terminal/estado") {
    responder(res, process.env.CLAUDE_CODE_OAUTH_TOKEN ? 200 : 503, process.env.CLAUDE_CODE_OAUTH_TOKEN ? "Listo." : "Falta el token.");
  } else {
    responder(res, 404, "No encontrado.");
  }
}).listen(PUERTO, () => console.log(`Puente de Claude escuchando en ${PUERTO}`));
