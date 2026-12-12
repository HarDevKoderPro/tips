import { iniciarMatrix } from "./efectos.js?v=20261211-18";

const VERSION = "20261211-18";
const gate = document.getElementById("login-modal");
const campo = iniciarMatrix(document.getElementById("campo"));
let tipsModuleLoaded = false;

const $ = (id) => document.getElementById(id);

/* ---------------------------------------------------------------- navegación */

async function asegurarModuloTips() {
  if (tipsModuleLoaded) return;
  try {
    await import(`./consulta.js?v=${VERSION}`);
    tipsModuleLoaded = true;
  } catch (error) {
    console.error("No se pudo cargar el modulo Tips:", error);
  }
}

// Tips ya no tiene inicio propio: con sesión se entra directo a los tips (el inicio es smarteksoft.com).
function mostrarTips() {
  gate.classList.add("hidden");
  $("app").classList.remove("screen-hidden");
  campo.pausar();
  asegurarModuloTips().then(() => $("in-consulta")?.focus());
}

// Tips es parte de la landing: sin sesión se vuelve a las tarjetas de smarteksoft.com,
// que pide la clave si hace falta y entra a Tips con un pase.
const LANDING = "https://smarteksoft.com/";
function volverALanding() {
  window.location.replace(LANDING);
}

function resolverRuta() {
  if (!window.piaUsuario) {
    $("app").classList.add("screen-hidden");
    volverALanding();
    return;
  }
  mostrarTips();
}

/* -------------------------------------------------------------------- sesión */

function actualizarInterfazSesion() {
  document.dispatchEvent(new CustomEvent("pia-sesion-actualizada", { detail: window.piaUsuario }));
}

async function consultarSesion() {
  try {
    const response = await fetch("api/auth.php");
    const json = await response.json();
    window.piaUsuario = json.success ? json.data?.usuario || null : null;
  } catch (error) {
    console.error("Error al consultar la sesion:", error);
    window.piaUsuario = null;
  }
  if (window.piaUsuario && (await landingCerrada())) {
    await pedirAuth({ accion: "logout" }).catch(() => {});
    window.piaUsuario = null;
  }
  actualizarInterfazSesion();
  resolverRuta();
}

// La sesión de Tips depende de la de la landing: si allá se cerró o venció, aquí también.
// Esta consulta además mantiene viva la sesión de la landing mientras se trabaja en Tips.
async function landingCerrada() {
  try {
    const json = await (await fetch(LANDING + "api/auth.php", { credentials: "include" })).json();
    return json.success === true && !json.data?.usuario;
  } catch (error) {
    return false; /* sin red o landing caída: no se cierra nada */
  }
}

// Latido: mantiene viva la sesión mientras la página está abierta. Al cerrar la pestaña o el
// navegador deja de llegar y el servidor la da por terminada (ver INACTIVIDAD_MAXIMA_S).
async function latidoSesion() {
  if (!window.piaUsuario) return;
  try {
    const json = await (await fetch("api/auth.php")).json();
    const cerrada = (json.success && !json.data?.usuario) || (await landingCerrada());
    if (cerrada) {
      await pedirAuth({ accion: "logout" }).catch(() => {});
      window.piaUsuario = null;
      actualizarInterfazSesion();
      resolverRuta();
    }
  } catch (error) {
    /* sin red: se reintenta en el próximo latido */
  }
}

// Una pestaña nueva (o el navegador recién abierto) no hereda la sesión: siempre pide la clave.
// sessionStorage se borra al cerrar la pestaña y se conserva al recargarla.
async function cerrarSesionSiPestanaNueva() {
  if (sessionStorage.getItem("sts_pestana")) return;
  sessionStorage.setItem("sts_pestana", "1");
  try {
    await pedirAuth({ accion: "logout" });
  } catch (error) {
    /* si falla, consultarSesion decide */
  }
}

// Pase de un solo uso que trae la landing en el fragmento (#pase=…): se quita de la barra de
// direcciones de inmediato y se canjea por la sesión. Si no sirve, se pide la clave como siempre.
function tomarPase() {
  const coincide = window.location.hash.match(/^#pase=([A-Za-z0-9_.-]{1,512})$/);
  if (!coincide) return null;
  history.replaceState(null, "", window.location.pathname + window.location.search);
  return coincide[1];
}

async function entrarConPase(pase) {
  sessionStorage.setItem("sts_pestana", "1");
  try {
    const json = await pedirAuth({ accion: "pase", pase });
    if (!json.success) await pedirAuth({ accion: "logout" });
  } catch (error) {
    /* si falla, consultarSesion decide */
  }
}

async function cerrarSesion() {
  try {
    const response = await fetch("api/auth.php", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "logout" }),
    });
    const json = await response.json();
    if (!json.success) throw new Error(json.message);
    window.piaUsuario = null;
    volverALanding();
  } catch (error) {
    console.error("Error al cerrar sesion:", error);
    alert("No fue posible cerrar la sesion.");
  }
}

/* -------------------------------------------------------------------- acceso */

function mostrarAcceso() {
  gate.classList.remove("hidden");
  campo.activar();
  $("login-error").textContent = "";
  verVista("login");
  $("in-clave").focus();
}

function sacudirCaja() {
  const caja = document.querySelector("#login-modal .admin-box");
  caja.classList.remove("sacudir");
  void caja.offsetWidth; // reinicia la animación
  caja.classList.add("sacudir");
}

function verVista(nombre) {
  $("form-login").hidden = nombre !== "login";
  $("form-recuperar").hidden = nombre !== "recuperar";
  $("vista-codigo").hidden = nombre !== "codigo";
  const foco = { login: "in-clave", recuperar: "in-codigo" }[nombre];
  if (foco) $(foco).focus();
}

async function pedirAuth(cuerpo) {
  const response = await fetch("api/auth.php", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo),
  });
  return response.json();
}

async function entrar(usuario) {
  window.piaUsuario = usuario;
  campo.pulso();
  await new Promise((r) => setTimeout(r, 450));
  actualizarInterfazSesion();
  resolverRuta();
}

async function enviarAcceso(evento) {
  evento.preventDefault();
  const error = $("login-error");
  const boton = $("btn-entrar");
  const clave = $("in-clave").value;
  error.textContent = "";
  if (!clave) {
    error.textContent = "Escribe la clave maestra.";
    return;
  }

  boton.disabled = true;
  boton.textContent = "Verificando…";
  try {
    const json = await pedirAuth({ accion: "login", clave });
    if (!json.success || !json.data) {
      error.textContent = json.message || "No fue posible iniciar sesión.";
      $("in-clave").value = "";
      $("in-clave").focus();
      sacudirCaja();
      return;
    }
    $("in-clave").value = "";
    await entrar(json.data);
  } catch (errorRed) {
    console.error("Error al iniciar sesion:", errorRed);
    error.textContent = "No fue posible conectar con el servidor.";
  } finally {
    boton.disabled = false;
    boton.textContent = "Acceder";
  }
}

let usuarioPendiente = null;

async function enviarRecuperacion(evento) {
  evento.preventDefault();
  const error = $("recuperar-error");
  const boton = $("btn-restablecer");
  const codigo = $("in-codigo").value.trim();
  const claveNueva = $("in-clave-nueva").value;
  error.textContent = "";
  if (!codigo || !claveNueva) {
    error.textContent = "Completa el código y la clave nueva.";
    return;
  }
  if (claveNueva.length < 10) {
    error.textContent = "La clave nueva debe tener al menos 10 caracteres.";
    return;
  }

  boton.disabled = true;
  boton.textContent = "Verificando…";
  try {
    const json = await pedirAuth({ accion: "recuperar", codigo, clave_nueva: claveNueva });
    if (!json.success || !json.data) {
      error.textContent = json.message || "No fue posible restablecer la clave.";
      sacudirCaja();
      return;
    }
    $("in-codigo").value = "";
    $("in-clave-nueva").value = "";
    usuarioPendiente = json.data.usuario;
    $("codigo-nuevo").textContent = json.data.codigo_recuperacion;
    verVista("codigo");
  } catch (errorRed) {
    console.error("Error al recuperar la clave:", errorRed);
    error.textContent = "No fue posible conectar con el servidor.";
  } finally {
    boton.disabled = false;
    boton.textContent = "Restablecer clave";
  }
}

async function copiarCodigo() {
  const boton = $("btn-copiar-codigo");
  try {
    await navigator.clipboard.writeText($("codigo-nuevo").textContent);
    boton.textContent = "Copiado ✓";
  } catch {
    boton.textContent = "Selecciónalo y cópialo a mano";
  }
}

// Los navegadores ignoran autocomplete="off" en campos de contraseña y muestran sugerencias.
// Si el navegador puede ocultar el texto con CSS, el campo es de texto normal (sin sugerencias).
const ocultaConCss = window.CSS?.supports?.("-webkit-text-security", "disc") ?? false;

// Solo lectura hasta que el usuario toca el campo: el navegador y los gestores de claves no lo rellenan.
function bloquearRelleno(idCampo) {
  const el = $(idCampo);
  el.readOnly = true;
  const activar = () => { el.readOnly = false; };
  el.addEventListener("keydown", activar, { once: true });
  el.addEventListener("pointerdown", activar, { once: true });
}

function nombreAlAzar() {
  return `f${Math.random().toString(36).slice(2, 10)}`;
}

function prepararCampoSecreto(idCampo) {
  const campoClave = $(idCampo);
  campoClave.name = nombreAlAzar();
  campoClave.setAttribute("autocorrect", "off");
  campoClave.setAttribute("autocapitalize", "none");
  campoClave.setAttribute("spellcheck", "false");
  if (ocultaConCss) {
    campoClave.type = "text";
    campoClave.classList.add("secreto");
  }
}

function alternarClave(idCampo, idBoton) {
  const campoClave = $(idCampo);
  const visible = ocultaConCss ? campoClave.classList.contains("secreto") : campoClave.type === "password";
  if (ocultaConCss) campoClave.classList.toggle("secreto", !visible);
  else campoClave.type = visible ? "text" : "password";
  $(idBoton).setAttribute("aria-pressed", String(visible));
  $(idBoton).setAttribute("aria-label", visible ? "Ocultar clave" : "Mostrar clave");
}

/* ----------------------------------------------------------------- paleta Ctrl+K */

const sinAcentos = (texto) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const comandos = [
  { nombre: "Buscar en los tips", clave: "buscar consultar", accion: () => $("in-consulta").focus() },
  { nombre: "Terminal de Claude", clave: "terminal claude preguntar ia internet consola", accion: () => abrirTerminal() },
  { nombre: "Crear tip", clave: "nuevo crear tip", accion: () => $("btn-nuevo-tip").click() },
  { nombre: "Ver tips por categoría", clave: "categorias listar", accion: () => $("btn-categorias").click() },
  { nombre: "Ir a SmartekSoft (inicio)", clave: "inicio home smarteksoft landing", accion: () => { window.location.href = LANDING; } },
  { nombre: "Cerrar sesión", clave: "salir logout cerrar sesion", accion: cerrarSesion },
];
let coincidencias = comandos;
let seleccion = 0;

function pintarPaleta() {
  const lista = $("paleta-lista");
  lista.textContent = "";
  coincidencias.forEach((c, i) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", String(i === seleccion));
    li.textContent = c.nombre;
    li.addEventListener("click", () => ejecutarComando(i));
    li.addEventListener("pointermove", () => { if (seleccion !== i) { seleccion = i; pintarPaleta(); } });
    lista.appendChild(li);
  });
  if (!coincidencias.length) {
    const vacio = document.createElement("li");
    vacio.className = "palette-vacio";
    vacio.textContent = "Sin resultados";
    lista.appendChild(vacio);
  }
}

function filtrarPaleta() {
  const q = sinAcentos($("paleta-input").value.trim());
  coincidencias = q ? comandos.filter((c) => sinAcentos(`${c.nombre} ${c.clave}`).includes(q)) : comandos;
  seleccion = 0;
  pintarPaleta();
}

function abrirPaleta() {
  if (!window.piaUsuario) return;
  $("paleta").classList.remove("hidden");
  $("paleta-input").value = "";
  filtrarPaleta();
  $("paleta-input").focus();
}

function cerrarPaleta() {
  $("paleta").classList.add("hidden");
}

function ejecutarComando(indice) {
  const comando = coincidencias[indice];
  if (!comando) return;
  cerrarPaleta();
  comando.accion();
}

function configurarPaleta() {
  $("paleta-input").addEventListener("input", filtrarPaleta);
  $("paleta").addEventListener("pointerdown", (e) => { if (e.target === $("paleta")) cerrarPaleta(); });
  $("paleta-input").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); seleccion = Math.min(seleccion + 1, coincidencias.length - 1); pintarPaleta(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); seleccion = Math.max(seleccion - 1, 0); pintarPaleta(); }
    else if (e.key === "Enter") { e.preventDefault(); ejecutarComando(seleccion); }
  });
  document.addEventListener("keydown", (e) => {
    const abierta = !$("paleta").classList.contains("hidden");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (abierta) cerrarPaleta();
      else abrirPaleta();
    } else if (e.key === "Escape" && abierta) {
      cerrarPaleta();
    }
  });
}

/* ----------------------------------------------------------- terminal Claude */

// Claude Code en el VPS (ttyd en /terminal/, Caddy exige la sesión de Tips). Al ocultar el panel
// el iframe sigue vivo, así la conversación se conserva mientras la página esté abierta.
const TERMINAL_URL = "/terminal/";

function crearTerminal() {
  const marco = document.createElement("iframe");
  marco.src = TERMINAL_URL;
  marco.title = "Terminal de Claude";
  $("terminal-marco").replaceChildren(marco);
  return marco;
}

function abrirTerminal() {
  const marco = $("terminal-marco").querySelector("iframe") || crearTerminal();
  $("terminal-panel").classList.remove("hidden");
  document.body.classList.add("con-terminal");
  $("btn-terminal").classList.add("activo");
  setTimeout(() => marco.focus(), 50);
}

function cerrarTerminal() {
  $("terminal-panel").classList.add("hidden");
  document.body.classList.remove("con-terminal");
  $("btn-terminal").classList.remove("activo");
  $("in-consulta")?.focus();
}

function alternarTerminal() {
  if ($("terminal-panel").classList.contains("hidden")) abrirTerminal();
  else cerrarTerminal();
}

function configurarTerminal() {
  $("btn-terminal").addEventListener("click", alternarTerminal);
  $("btn-terminal-cerrar").addEventListener("click", cerrarTerminal);
  $("btn-terminal-nueva").addEventListener("click", () => { crearTerminal().focus(); });
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === "Backquote") { e.preventDefault(); alternarTerminal(); }
  });
}

/* --------------------------------------------------------------------- inicio */

function configurarNavegacion() {
  $("btn-cerrar-sesion-tips").addEventListener("click", cerrarSesion);
  configurarTerminal();
  $("in-codigo").name = nombreAlAzar();
  bloquearRelleno("in-codigo");
  bloquearRelleno("in-clave");
  bloquearRelleno("in-clave-nueva");
  prepararCampoSecreto("in-clave");
  prepararCampoSecreto("in-clave-nueva");
  $("btn-ver-clave").addEventListener("click", () => alternarClave("in-clave", "btn-ver-clave"));
  $("btn-ver-clave-nueva").addEventListener("click", () => alternarClave("in-clave-nueva", "btn-ver-clave-nueva"));
  $("form-login").addEventListener("submit", enviarAcceso);
  $("form-recuperar").addEventListener("submit", enviarRecuperacion);
  $("btn-olvide").addEventListener("click", () => verVista("recuperar"));
  $("btn-volver-login").addEventListener("click", () => verVista("login"));
  $("btn-copiar-codigo").addEventListener("click", copiarCodigo);
  $("btn-continuar").addEventListener("click", () => {
    $("codigo-nuevo").textContent = "";
    $("btn-copiar-codigo").textContent = "Copiar código";
    entrar(usuarioPendiente);
  });
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) latidoSesion();
});

document.addEventListener("DOMContentLoaded", () => {
  configurarNavegacion();
  configurarPaleta();
  const pase = tomarPase();
  (pase ? entrarConPase(pase) : cerrarSesionSiPestanaNueva()).then(consultarSesion);
  setInterval(latidoSesion, 60 * 1000);
});
