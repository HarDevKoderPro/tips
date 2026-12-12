// Consulta en lenguaje natural (estilo chat): se escribe la pregunta y, al presionar Enter, se
// listan los tips que contienen sus palabras clave como palabras completas (singular o plural y
// unos pocos sinónimos), en el título, la categoría o el contenido, sin importar tildes ni
// mayúsculas; se descartan las de relleno como "cómo" o "necesito saber". Primero los que tienen
// más palabras de la consulta; si no aparece ninguna, se propone crear el tip.
// Si no hay coincidencia, se propone crear el tip: con Claude (abre claude.ai con la petición
// escrita y lo guarda con el conector tras aprobarlo) o escribiéndolo aquí mismo. No usa IA.
// «Categorías» lista todos los tips agrupados; en cada tip se asigna la categoría, se edita o se
// elimina (con confirmación en la misma página).

const $ = (id) => document.getElementById(id);
const MAX_RESULTADOS = 10;

const PALABRAS_VACIAS = new Set(`
a al algo alguna alguno algun ante aqui asi ayuda ayudame bien cada como con contra cual cuales cuando cuanto
de debo decir del desde dime donde el ella ellos en entre era es esa ese eso esta este esto estos explica
explicame favor forma hace hacer hago hay la las le les lo los manera me mi mis muestra muestrame mucho muy
necesito no nos o otra otro para pasos pero poder por porque puede puedo pueden quiero que quien se sea ser
si sin sobre solo su sus tal tambien tengo tiene tip tips toca todo todos tu tus un una uno unos unas usar
uso va vez y ya
`.trim().split(/\s+/));

let tips = null;

const normalizar = (texto) => String(texto ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function cargarTips() {
  if (tips) return tips;
  const respuesta = await fetch("api/tips.php");
  const json = await respuesta.json();
  if (!json.success) throw new Error(json.message || "No se pudieron cargar los tips.");
  tips = json.data.map((t) => ({ ...t, _titulo: normalizar(t.nombre), _cuerpo: normalizar(t.contenido), _cat: normalizar(t.categoria_nombre) }));
  $("consulta-total").textContent = `${tips.length} tips`;
  return tips;
}

function palabrasDe(consulta) {
  const todas = normalizar(consulta).split(/[^\p{L}\p{N}_.\-]+/u).map((p) => p.replace(/^[.\-]+|[.\-]+$/g, "")).filter((p) => p.length >= 2);
  const utiles = todas.filter((p) => !PALABRAS_VACIAS.has(p));
  return [...new Set(utiles.length ? utiles : todas)];
}

const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Cuenta la palabra completa (no como parte de otra palabra).
const contar = (texto, palabra) => (texto.match(new RegExp(`(?<![\\p{L}\\p{N}])${escapar(palabra)}(?![\\p{L}\\p{N}])`, "gu")) || []).length;

// Sinónimos que cuentan como la misma palabra (forma en singular).
const SINONIMOS = { ejercicio: ["enunciado", "reto"], enunciado: ["ejercicio"], comando: ["instruccion"], error: ["fallo"] };

const singular = (p) => (p.length > 4 && /[^aeiou]es$/.test(p) ? p.slice(0, -2) : p.length > 3 && p.endsWith("s") ? p.slice(0, -1) : p);

// Formas exactas aceptadas para una palabra: ella, su singular/plural y sus sinónimos.
function formas(palabra) {
  if (/[\d_.\-]/.test(palabra)) return [palabra];
  const base = singular(palabra);
  const bases = [base, ...(SINONIMOS[base] || [])];
  const todas = new Set([palabra]);
  for (const b of bases) {
    todas.add(b);
    todas.add(/[aeiou]$/.test(b) ? `${b}s` : `${b}es`);
  }
  return [...todas];
}

function buscar(consulta) {
  const claves = palabrasDe(consulta);
  if (!claves.length) return { palabras: [], claves, coinciden: [], resultados: [] };
  const grupos = claves.map((c) => ({ clave: c, formas: formas(c) }));
  const puntuados = [];
  for (const tip of tips) {
    let puntos = 0;
    const halladas = [];
    for (const g of grupos) {
      let t = 0, c = 0, b = 0;
      for (const f of g.formas) {
        t += contar(tip._titulo, f);
        c += contar(tip._cat, f);
        b += contar(tip._cuerpo, f);
      }
      if (t || c || b) {
        halladas.push(g.clave);
        puntos += 6 * t + 8 * c + Math.min(b, 5);
      }
    }
    if (halladas.length) puntuados.push({ tip, puntos, halladas });
  }
  const palabras = grupos.flatMap((g) => g.formas);
  if (!puntuados.length) return { palabras, claves, coinciden: [], resultados: [] };
  // Solo los que contienen el mayor número de palabras de la consulta.
  const mejor = Math.max(...puntuados.map((r) => r.halladas.length));
  const elegidos = puntuados.filter((r) => r.halladas.length === mejor).sort((a, b) => b.puntos - a.puntos);
  const coinciden = [...new Set(elegidos.flatMap((r) => r.halladas))];
  return { palabras, claves, coinciden, resultados: elegidos.slice(0, MAX_RESULTADOS).map((r) => r.tip) };
}

/* ------------------------------------------------------------------ dibujo */

function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

function fecha(valor) {
  const d = new Date(String(valor).replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// Expresión que encuentra las palabras completas, con o sin tildes.
function expresion(palabras) {
  const variantes = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };
  const partes = palabras.map((p) => [...p].map((c) => variantes[c] || c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(""));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${partes.join("|")})(?![\\p{L}\\p{N}])`, "giu");
}

function resaltar(raiz, palabras) {
  if (!palabras.length) return;
  const recorrido = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest("pre, code, mark") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodos = [];
  while (recorrido.nextNode()) nodos.push(recorrido.currentNode);
  const rx = expresion(palabras);
  for (const nodo of nodos) {
    const texto = nodo.nodeValue;
    rx.lastIndex = 0;
    if (!rx.test(texto)) continue;
    const frag = document.createDocumentFragment();
    let ultimo = 0;
    texto.replace(rx, (m, pos) => {
      frag.append(texto.slice(ultimo, pos), crear("mark", "", m));
      ultimo = pos + m.length;
      return m;
    });
    frag.append(texto.slice(ultimo));
    nodo.replaceWith(frag);
  }
}

const ICONO_COPIAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICONO_LISTO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

function prepararCodigo(raiz) {
  raiz.querySelectorAll("pre").forEach((pre) => {
    const code = pre.querySelector("code");
    if (code && window.hljs) window.hljs.highlightElement(code);
    const bloque = crear("div", "bloque-codigo");
    pre.replaceWith(bloque);
    const boton = crear("button", "btn-copiar");
    boton.type = "button";
    boton.title = "Copiar";
    boton.setAttribute("aria-label", "Copiar código");
    boton.innerHTML = ICONO_COPIAR;
    boton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText((code || pre).innerText);
        boton.innerHTML = ICONO_LISTO;
        boton.classList.add("copiado");
        boton.title = "Copiado";
      } catch {
        boton.title = "No se pudo copiar";
      }
      setTimeout(() => { boton.innerHTML = ICONO_COPIAR; boton.classList.remove("copiado"); boton.title = "Copiar"; }, 1500);
    });
    bloque.append(pre, boton);
  });
}

function meta(tip) {
  return [`Tip ${tip.id}`, tip.categoria_nombre || "sin categoría", fecha(tip.fecha_modificacion) && `actualizado ${fecha(tip.fecha_modificacion)}`].filter(Boolean).join(" · ");
}

const porId = (id) => (tips || []).find((t) => t.id === id);

async function api(url, metodo = "GET", cuerpo) {
  const opciones = { method: metodo };
  if (cuerpo !== undefined) {
    opciones.headers = { "Content-Type": "application/json" };
    opciones.body = JSON.stringify(cuerpo);
  }
  const respuesta = await fetch(url, opciones);
  let json;
  try { json = await respuesta.json(); } catch { throw new Error("Respuesta inválida del servidor."); }
  if (!json.success) throw new Error(json.message || "No se pudo completar la operación.");
  return json.data;
}

async function recargarTips() {
  tips = null;
  await cargarTips();
}

let categorias = null;
async function cargarCategorias(forzar = false) {
  if (!categorias || forzar) categorias = await api("api/categorias.php");
  return categorias;
}

// Selector de categoría con la opción de crear una nueva.
function selectorCategoria(actual) {
  const caja = crear("span", "selector-cat");
  const select = crear("select");
  select.setAttribute("aria-label", "Categoría");
  const nueva = crear("input", "cat-nueva");
  Object.assign(nueva, { placeholder: "Nombre de la categoría nueva", maxLength: 100, hidden: true });
  select.append(new Option("Cargando categorías…", ""));
  cargarCategorias()
    .then((lista) => {
      select.replaceChildren(new Option("Elige una categoría", ""));
      for (const c of lista) select.append(new Option(c.nombre, c.id));
      select.append(new Option("+ Nueva categoría…", "__nueva"));
      if (actual) select.value = String(actual);
    })
    .catch(() => select.replaceChildren(new Option("No se pudieron cargar", "")));
  select.addEventListener("change", () => {
    nueva.hidden = select.value !== "__nueva";
    if (!nueva.hidden) nueva.focus();
  });
  caja.append(select, nueva);
  return {
    elemento: caja,
    select,
    nueva,
    async valor() {
      if (select.value === "__nueva") {
        const nombre = nueva.value.trim();
        if (!nombre) throw new Error("Escribe el nombre de la categoría nueva.");
        const c = await api("api/categorias.php", "POST", { nombre });
        await cargarCategorias(true);
        return Number(c.id);
      }
      if (!select.value) throw new Error("Elige una categoría.");
      return Number(select.value);
    },
  };
}

function botonTip(tip, palabras, alElegir) {
  const li = crear("li");
  const b = crear("button", "item-tip");
  b.type = "button";
  const nombre = crear("span", "item-nombre", tip.nombre);
  resaltar(nombre, palabras);
  b.append(nombre, crear("span", "item-cat", tip.categoria_nombre || "sin categoría"));
  b.addEventListener("click", alElegir);
  li.append(b);
  return li;
}

// Lista de tips relacionados con la consulta.
function pintarLista(cuadro, resultados, palabras, nota = "") {
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  const vigentes = resultados.map((t) => porId(t.id)).filter(Boolean);
  const n = vigentes.length;
  if (!n) {
    cuadro.append(crear("p", "respuesta-meta", "Ya no quedan tips en esta lista."));
    return;
  }
  cuadro.append(crear("p", "respuesta-meta lista-cabeza", (n === 1 ? "1 tip relacionado con tu consulta" : `${n} tips relacionados con tu consulta`) + nota));
  const lista = crear("ul", "lista-tips");
  const volver = n > 1 ? { etiqueta: `← ${n} tips relacionados`, ir: () => pintarLista(cuadro, vigentes, palabras, nota) } : null;
  for (const tip of vigentes) lista.append(botonTip(tip, palabras, () => pintarTip(cuadro, tip, { palabras, volver })));
  cuadro.append(lista);
  cuadro.append(otraOpcion());
  $("conversacion").scrollTop = 0;
}

// Debajo de los resultados: preguntar a Claude si ningún tip sirve.
function otraOpcion(etiqueta = "¿Ninguno responde tu pregunta?") {
  const div = crear("div", "otra-opcion", etiqueta);
  const b = crear("button", "btn-propuesta principal", "Preguntar a Claude");
  b.type = "button";
  b.title = "Ctrl + Enter";
  b.addEventListener("click", () => {
    const area = $("in-consulta");
    if (area.value.trim()) preguntarClaude(area.value.trim());
    else { area.placeholder = "Escribe aquí tu pregunta para Claude y pulsa Ctrl + Enter"; area.focus(); }
  });
  div.append(b);
  return div;
}

// Todos los tips agrupados por categoría («Sin categoría» primero, para asignarlas).
function pintarCategorias(cuadro, abierta = null) {
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  const cabeza = crear("div", "cabeza-cat");
  const cerrar = crear("button", "cerrar-cat", "✕");
  cerrar.type = "button";
  cerrar.title = "Volver a la consulta";
  cerrar.setAttribute("aria-label", "Volver a la consulta");
  cerrar.addEventListener("click", salirDeCategorias);
  cabeza.append(crear("p", "respuesta-meta lista-cabeza", `Tips por categoría · ${tips.length} tips`), cerrar);
  cuadro.append(cabeza);
  const grupos = new Map();
  for (const t of tips) {
    const k = t.categoria_nombre || "";
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(t);
  }
  const nombres = [...grupos.keys()].sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "es")));
  for (const nombre of nombres) {
    const grupo = crear("details", "grupo-cat");
    if (nombre === abierta) grupo.open = true;
    const resumen = crear("summary");
    if (!nombre) resumen.classList.add("sin-cat");
    resumen.append(crear("span", "cat-nombre", nombre || "Sin categoría"), crear("span", "cat-n", String(grupos.get(nombre).length)));
    const lista = crear("ul", "lista-tips");
    for (const t of grupos.get(nombre).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))) {
      const volver = { etiqueta: "← Categorías", ir: () => pintarCategorias(cuadro, porId(t.id)?.categoria_nombre ?? nombre) };
      lista.append(botonTip(t, [], () => pintarTip(cuadro, t, { volver })));
    }
    grupo.append(resumen, lista);
    cuadro.append(grupo);
  }
  $("conversacion").scrollTop = 0;
}

// Modo «Categorías»: el botón de arriba pasa a «Volver a la consulta».
function marcarCategorias(activo) {
  $("consulta").dataset.vista = activo ? "categorias" : "";
  $("btn-categorias").textContent = activo ? "Volver a la consulta" : "Categorías";
}

// Sale de Categorías: vuelve a los resultados de lo escrito en la caja o a la pantalla inicial.
function salirDeCategorias() {
  const texto = $("in-consulta").value.trim();
  if (texto) consultar(texto);
  else limpiar();
  $("in-consulta").focus();
}

function alternarCategorias() {
  if ($("consulta").dataset.vista === "categorias") salirDeCategorias();
  else verCategorias();
}

async function verCategorias() {
  salirModoClaude();
  marcarCategorias(true);
  $("consulta").classList.remove("vacia");
  const conversacion = $("conversacion");
  const cuadro = crear("div");
  conversacion.replaceChildren(cuadro);
  try {
    await cargarTips();
    pintarCategorias(cuadro);
  } catch (error) {
    console.error(error);
    cuadro.className = "sin-resultados";
    cuadro.textContent = "No se pudieron cargar los tips. Recarga la página.";
  }
}

// Un tip completo, con su categoría, Editar, Eliminar y el regreso a la lista.
function pintarTip(cuadro, tip, { palabras = [], volver = null, aviso = "" } = {}) {
  const ctx = { palabras, volver };
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  if (aviso) cuadro.append(crear("p", "guardado", aviso));
  if (volver) {
    const b = crear("button", "volver-lista", volver.etiqueta);
    b.type = "button";
    b.addEventListener("click", volver.ir);
    cuadro.append(b);
  }
  cuadro.append(crear("p", "respuesta-titulo", tip.nombre));
  cuadro.append(crear("p", "respuesta-meta", meta(tip)));

  const acciones = crear("div", "tip-acciones");
  const estado = crear("span", "form-error tip-estado");
  const sel = selectorCategoria(tip.categoria_id);
  const asignar = async () => {
    estado.textContent = "";
    try {
      const id = await sel.valor();
      if (id === tip.categoria_id) return;
      await api(`api/tips.php?id=${tip.id}`, "PUT", { categoria_id: id });
      await recargarTips();
      pintarTip(cuadro, porId(tip.id), { ...ctx, aviso: "✓ Categoría asignada" });
    } catch (e) {
      estado.textContent = e.message;
    }
  };
  sel.select.addEventListener("change", () => { if (sel.select.value && sel.select.value !== "__nueva") asignar(); });
  sel.nueva.placeholder = "Categoría nueva y Enter";
  sel.nueva.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); asignar(); } });

  const editar = crear("button", "btn-mini", "Editar");
  editar.type = "button";
  editar.addEventListener("click", () => pintarEditor(cuadro, {
    tip,
    alCancelar: () => pintarTip(cuadro, porId(tip.id) || tip, ctx),
    alGuardar: (t) => pintarTip(cuadro, t, { ...ctx, aviso: "✓ Cambios guardados" }),
  }));
  const eliminar = crear("button", "btn-mini peligro", "Eliminar");
  eliminar.type = "button";
  eliminar.addEventListener("click", () => {
    const confirmar = crear("div", "confirmar");
    const si = crear("button", "btn-mini peligro-lleno", "Sí, eliminar");
    const no = crear("button", "btn-mini", "Cancelar");
    si.type = no.type = "button";
    confirmar.append(crear("span", "", `¿Eliminar «${tip.nombre}»? No se puede deshacer.`), si, no);
    no.addEventListener("click", () => confirmar.replaceWith(acciones));
    si.addEventListener("click", async () => {
      si.disabled = true;
      try {
        await api(`api/tips.php?id=${tip.id}`, "DELETE");
        await recargarTips();
        const aviso = crear("p", "guardado", `✓ Tip «${tip.nombre}» eliminado`);
        if (volver) volver.ir();
        else cuadro.replaceChildren();
        cuadro.prepend(aviso);
      } catch (e) {
        si.disabled = false;
        confirmar.append(crear("span", "form-error", e.message));
      }
    });
    acciones.replaceWith(confirmar);
  });
  const etiqueta = crear("span", "tip-etiqueta", "Categoría");
  acciones.append(etiqueta, sel.elemento, editar, eliminar, estado);
  cuadro.append(acciones);

  const md = crear("div", "md");
  if (window.marked) md.innerHTML = window.marked.parse(tip.contenido);
  else md.textContent = tip.contenido;
  // El título ya se muestra arriba: se quita el primer encabezado si lo repite.
  const primero = md.firstElementChild;
  if (primero && /^H[1-4]$/.test(primero.tagName) && normalizar(primero.textContent).trim() === tip._titulo.trim()) primero.remove();
  resaltar(md, palabras);
  prepararCodigo(md);
  cuadro.append(md, otraOpcion("¿Este tip no responde tu pregunta?"));
  $("conversacion").scrollTop = 0;
}

async function consultar(texto) {
  marcarCategorias(false);
  const conversacion = $("conversacion");
  $("consulta").classList.remove("vacia");
  conversacion.replaceChildren();

  let cuadro;
  try {
    await cargarTips();
    const { palabras, claves, coinciden, resultados } = buscar(texto);
    cuadro = crear("div");
    if (!resultados.length) {
      pintarPropuesta(cuadro, texto);
    } else {
      const faltan = claves.filter((c) => !coinciden.includes(c));
      const nota = faltan.length ? ` · coincide: ${coinciden.join(", ")} (sin «${faltan.join("», «")}»)` : "";
      pintarLista(cuadro, resultados, palabras, nota);
    }
  } catch (error) {
    console.error(error);
    cuadro = crear("div", "sin-resultados", "No se pudieron cargar los tips. Recarga la página.");
  }
  conversacion.append(cuadro);
  conversacion.scrollTop = 0;
}

/* ------------------------------------------------------- proponer un tip */

function tituloPropuesto(texto) {
  const t = texto.replace(/^[¿¡\s]+|[?!.\s]+$/g, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function pintarPropuesta(cuadro, texto) {
  cuadro.replaceChildren();
  cuadro.className = "propuesta";
  const cab = crear("p", "propuesta-texto");
  cab.append("No hay ningún tip que coincida exactamente con ", crear("b", "", texto), ".");
  cuadro.append(cab, crear("p", "propuesta-sub", "Claude puede investigarlo (en tus tips y en internet) y luego lo guardas como tip."));

  const acciones = crear("div", "propuesta-acciones");
  const claude = crear("button", "btn-propuesta principal", "Preguntar a Claude");
  claude.type = "button";
  claude.title = "Ctrl + Enter";
  claude.addEventListener("click", () => preguntarClaude(texto));
  const yo = crear("button", "btn-propuesta", "Escribirlo yo");
  yo.type = "button";
  yo.addEventListener("click", () => pintarEditor(cuadro, {
    texto,
    alCancelar: () => pintarPropuesta(cuadro, texto),
    alGuardar: (t) => pintarTip(cuadro, t, { aviso: "✓ Tip guardado" }),
  }));
  acciones.append(claude, yo);
  cuadro.append(acciones);
}

/* ------------------------------------------------------ preguntar a Claude */

// Claude Code corre en el VPS con la suscripción del usuario (contenedor pia-claude-1, ruta /terminal/
// protegida por la sesión de Tips). Busca en los tips y, si no alcanzan, en internet; la respuesta se
// muestra aquí como un tip. Las preguntas siguientes continúan la misma conversación hasta limpiar la caja.
let sesionClaude = null;
let controlClaude = null;

// Modo conversación: mientras está activo, Enter responde a Claude, borrar la caja no limpia la
// pantalla y las respuestas se apilan. Se sale con «Terminar», Esc con la caja vacía, Categorías o Nuevo tip.
const PLACEHOLDER_TIPS = "Escribe tu consulta… (ej. ¿cómo deshago el último commit?)";
const PLACEHOLDER_CLAUDE = "Responde a Claude… (Enter para enviar)";
let modoClaude = false;

function entrarModoClaude() {
  modoClaude = true;
  const area = $("in-consulta");
  area.value = "";
  area.placeholder = PLACEHOLDER_CLAUDE;
  ajustarAlto(area);
  $("modo-claude").classList.remove("hidden");
  $("consulta-pie-texto").textContent = "Enter: responder a Claude · Shift + Enter: nueva línea";
}

function salirModoClaude() {
  detenerClaude();
  sesionClaude = null;
  if (!modoClaude) return;
  modoClaude = false;
  $("in-consulta").placeholder = PLACEHOLDER_TIPS;
  $("modo-claude").classList.add("hidden");
  $("consulta-pie-texto").textContent = "Enter: buscar en tips · Ctrl + Enter: preguntar a Claude";
}

function terminarConversacion() {
  salirModoClaude();
  $("in-consulta").value = "";
  limpiar();
  $("in-consulta").focus();
}

function detenerClaude() {
  if (controlClaude) controlClaude.abort();
  controlClaude = null;
}

function renderizarMarkdown(md, texto) {
  if (window.marked) md.innerHTML = window.marked.parse(texto);
  else md.textContent = texto;
}

async function preguntarClaude(texto) {
  if (!texto) return;
  detenerClaude();
  marcarCategorias(false);
  $("consulta").classList.remove("vacia");
  const continua = Boolean(sesionClaude) && $("conversacion").querySelector(".respuesta-claude") !== null;
  entrarModoClaude();

  const cuadro = crear("div", "respuesta respuesta-claude");
  cuadro.append(crear("p", "respuesta-titulo", tituloPropuesto(texto)));
  const meta = crear("p", "respuesta-meta claude-meta", continua ? "Claude · continúa la conversación" : "Claude · investigando en tus tips e internet…");
  const pasos = crear("ul", "claude-pasos");
  const md = crear("div", "md");
  const pie = crear("div", "claude-pie");
  const detener = crear("button", "btn-mini", "Detener");
  detener.type = "button";
  detener.addEventListener("click", detenerClaude);
  pie.append(detener);
  cuadro.append(meta, pasos, md, pie);
  // En la conversación cada respuesta se agrega debajo de la anterior, como un chat.
  if (continua) $("conversacion").append(cuadro);
  else $("conversacion").replaceChildren(cuadro);
  cuadro.scrollIntoView({ block: "start", behavior: "smooth" });

  const agregarPaso = (t) => {
    pasos.querySelector("li.activo")?.classList.remove("activo");
    const li = crear("li", "activo", t);
    pasos.append(li);
  };
  agregarPaso("Pensando…");

  let parcial = "";
  let pintado = false;
  const pintarParcial = () => {
    if (pintado) return;
    pintado = true;
    requestAnimationFrame(() => { pintado = false; renderizarMarkdown(md, parcial); });
  };

  const control = new AbortController();
  controlClaude = control;
  let final = null;
  let error = "";
  try {
    const r = await fetch("/terminal/preguntar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pregunta: texto, sesion: sesionClaude }),
      signal: control.signal,
    });
    if (!r.ok) {
      const datos = await r.json().catch(() => null);
      throw new Error(r.status === 401 ? "Tu sesión de Tips venció. Recarga la página." : datos?.message || `Error ${r.status}`);
    }
    const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      buffer += value;
      let i;
      while ((i = buffer.indexOf("\n\n")) >= 0) {
        const bloque = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (!bloque.startsWith("data: ")) continue;
        const ev = JSON.parse(bloque.slice(6));
        if (ev.tipo === "sesion") sesionClaude = ev.id;
        else if (ev.tipo === "paso") agregarPaso(ev.texto);
        else if (ev.tipo === "mensaje") { parcial = ""; }
        else if (ev.tipo === "texto") { parcial += ev.delta; pintarParcial(); }
        else if (ev.tipo === "fin") { final = ev; sesionClaude = ev.sesion || sesionClaude; }
        else if (ev.tipo === "error") { error = ev.mensaje; if (ev.sesion) sesionClaude = ev.sesion; }
      }
    }
  } catch (e) {
    error = e.name === "AbortError" ? "Consulta detenida." : e.message;
  }
  if (controlClaude === control) controlClaude = null;
  if (!cuadro.isConnected) return;

  pasos.querySelector("li.activo")?.classList.remove("activo");
  pasos.querySelector("li")?.remove(); // «Pensando…»
  if (pasos.children.length) {
    const resumen = crear("details", "claude-pasos-resumen");
    const n = pasos.children.length;
    resumen.append(crear("summary", "", n === 1 ? "1 paso" : `${n} pasos`), pasos);
    meta.after(resumen);
  } else {
    pasos.remove();
  }

  if (final) {
    meta.textContent = continua ? "Claude · continúa la conversación" : "Claude · respuesta";
    const cabecera = [...cuadro.children].filter((n) => n !== md && n !== pie);
    const mostrar = () => {
      renderizarMarkdown(md, final.respuesta);
      prepararCodigo(md);
      const guardar = crear("button", "btn-propuesta principal", "Guardar como tip");
      guardar.type = "button";
      guardar.addEventListener("click", () => pintarEditor(cuadro, {
        texto,
        contenido: final.respuesta,
        alCancelar: () => { cuadro.className = "respuesta respuesta-claude"; mostrar(); },
        alGuardar: (t) => pintarTip(cuadro, t, { aviso: "✓ Tip guardado" }),
      }));
      const seguir = crear("button", "btn-propuesta", "Responder");
      seguir.type = "button";
      seguir.title = "Escribe tu respuesta en la caja y pulsa Enter: Claude recuerda esta conversación";
      seguir.addEventListener("click", () => $("in-consulta").focus());
      pie.replaceChildren(guardar, seguir, crear("span", "respuesta-meta", final.segundos ? `${final.segundos} s` : ""));
      cuadro.replaceChildren(...cabecera, md, pie);
    };
    mostrar();
  } else {
    if (parcial) { renderizarMarkdown(md, parcial); prepararCodigo(md); }
    meta.textContent = "Claude";
    const otra = crear("button", "btn-propuesta", "Intentar de nuevo");
    otra.type = "button";
    otra.addEventListener("click", () => preguntarClaude(texto));
    pie.replaceChildren(crear("span", "form-error", error || "Claude no respondió."), otra);
  }
}

/* ------------------------------------------------------------ mini editor */

const PREFIJO_LISTA = /^(\s*)(?:(\d+)\.|[-*])\s/;

function lineasSeleccionadas(area) {
  const v = area.value;
  const inicio = v.lastIndexOf("\n", area.selectionStart - 1) + 1;
  let fin = v.indexOf("\n", area.selectionEnd);
  if (fin < 0) fin = v.length;
  return { inicio, fin, lineas: v.slice(inicio, fin).split("\n") };
}

function reemplazar(area, inicio, fin, texto, cursorInicio, cursorFin) {
  area.focus();
  area.setRangeText(texto, inicio, fin, "end");
  if (cursorInicio !== undefined) area.setSelectionRange(cursorInicio, cursorFin ?? cursorInicio);
  area.dispatchEvent(new Event("input", { bubbles: true }));
}

// Pone (o cambia) un prefijo al comienzo de cada línea seleccionada: subtítulo, viñeta o paso numerado.
function prefijarLineas(area, prefijo, numerar = false) {
  const { inicio, fin, lineas } = lineasSeleccionadas(area);
  let n = 0;
  const nuevas = lineas.map((l) => {
    if (!l.trim() && lineas.length > 1) return l;
    const limpio = l.replace(PREFIJO_LISTA, "$1").replace(/^#{1,6}\s/, "");
    n += 1;
    return (numerar ? `${n}. ` : prefijo) + limpio.trimStart();
  });
  const texto = nuevas.join("\n");
  reemplazar(area, inicio, fin, texto, inicio + texto.length);
}

function envolver(area, antes, despues, ejemplo) {
  const { selectionStart: a, selectionEnd: b, value: v } = area;
  const elegido = v.slice(a, b) || ejemplo;
  reemplazar(area, a, b, antes + elegido + despues, a + antes.length, a + antes.length + elegido.length);
}

// Enter dentro de una lista agrega el siguiente paso o viñeta; Enter en un elemento vacío termina la lista.
function continuarLista(e, area) {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing || area.selectionStart !== area.selectionEnd) return;
  const v = area.value;
  const pos = area.selectionStart;
  const inicio = v.lastIndexOf("\n", pos - 1) + 1;
  const linea = v.slice(inicio, pos);
  const m = linea.match(/^(\s*)(?:(\d+)\.|([-*]))\s(.*)$/);
  if (!m) return;
  e.preventDefault();
  if (!m[4].trim()) {
    reemplazar(area, inicio, pos, "", inicio);
    return;
  }
  const siguiente = m[2] ? `${Number(m[2]) + 1}. ` : `${m[3]} `;
  const texto = `\n${m[1]}${siguiente}`;
  reemplazar(area, pos, pos, texto, pos + texto.length);
}

function miniEditor(valor, filas) {
  const caja = crear("div", "mini-editor");
  const barra = crear("div", "mini-barra");
  barra.setAttribute("role", "toolbar");
  barra.setAttribute("aria-label", "Formato del contenido");
  const area = crear("textarea");
  Object.assign(area, { rows: filas, value: valor, placeholder: "Escribe el contenido. Usa la barra para subtítulos, pasos, viñetas y código." });
  area.setAttribute("aria-label", "Contenido del tip");
  const vista = crear("div", "md mini-vista");
  vista.hidden = true;
  const formato = [];
  const boton = (html, titulo, accion, clase = "") => {
    const b = crear("button", `mini-btn ${clase}`.trim());
    b.type = "button";
    b.title = titulo;
    b.setAttribute("aria-label", titulo);
    b.innerHTML = html;
    b.addEventListener("click", accion);
    barra.append(b);
    return b;
  };
  formato.push(
    boton("Subtítulo", "Subtítulo", () => prefijarLineas(area, "## ")),
    boton("<b>N</b>", "Negrita", () => envolver(area, "**", "**", "texto")),
    boton("1. Pasos", "Lista numerada de pasos", () => prefijarLineas(area, "", true)),
    boton("• Viñetas", "Lista con viñetas", () => prefijarLineas(area, "- ")),
    boton("<code>`código`</code>", "Código dentro del texto", () => envolver(area, "`", "`", "código")),
    boton("Bloque de código", "Bloque de código", () => {
      const { selectionStart: a, value: v } = area;
      const salto = a > 0 && v[a - 1] !== "\n" ? "\n" : "";
      envolver(area, `${salto}\`\`\`\n`, "\n\`\`\`\n", "comando");
    }),
  );
  const previa = boton("Vista previa", "Ver cómo quedará el tip", () => {
    const viendo = vista.hidden;
    vista.hidden = !viendo;
    area.hidden = viendo;
    formato.forEach((b) => { b.disabled = viendo; });
    previa.textContent = viendo ? "Seguir editando" : "Vista previa";
    previa.classList.toggle("activo", viendo);
    if (viendo) {
      vista.innerHTML = window.marked ? window.marked.parse(area.value || "_(sin contenido)_") : "";
      prepararCodigo(vista);
    } else {
      area.focus();
    }
  }, "derecha");
  area.addEventListener("keydown", (e) => continuarLista(e, area));
  caja.append(barra, area, vista);
  return { elemento: caja, area };
}

function bloqueContenido(editor) {
  const div = crear("div", "campo");
  div.append(crear("span", "", "Contenido"), editor);
  return div;
}

// Abre el formulario vacío para crear un tip desde el botón «+ Nuevo tip».
function nuevoTip() {
  salirModoClaude();
  marcarCategorias(false);
  $("consulta").classList.remove("vacia");
  const cuadro = crear("div");
  $("conversacion").replaceChildren(cuadro);
  const salir = () => {
    const texto = $("in-consulta").value.trim();
    if (texto) consultar(texto);
    else limpiar();
  };
  pintarEditor(cuadro, { alCancelar: salir, alGuardar: (t) => pintarTip(cuadro, t, { aviso: "✓ Tip guardado" }) });
  $("conversacion").scrollTop = 0;
}

// Formulario para crear (sin tip) o editar (con tip).
function pintarEditor(cuadro, { tip = null, texto = "", contenido: inicial = "", alCancelar, alGuardar }) {
  cuadro.replaceChildren();
  cuadro.className = "propuesta";
  const form = crear("form", "form-tip");
  form.noValidate = true;
  const nombre = crear("input");
  Object.assign(nombre, { value: tip ? tip.nombre : tituloPropuesto(texto), maxLength: 255, placeholder: "Título del tip" });
  const sel = selectorCategoria(tip?.categoria_id);
  const editor = miniEditor(tip ? tip.contenido : inicial, tip || inicial ? 16 : 12);
  const contenido = editor.area;
  const error = crear("p", "form-error");
  const guardar = crear("button", "btn-propuesta principal", tip ? "Guardar cambios" : "Guardar tip");
  guardar.type = "submit";
  const cancelar = crear("button", "btn-propuesta", "Cancelar");
  cancelar.type = "button";
  cancelar.addEventListener("click", alCancelar);
  const campo = (etiqueta, control) => { const l = crear("label", "campo"); l.append(crear("span", "", etiqueta), control); return l; };
  const botones = crear("div", "propuesta-acciones");
  botones.append(guardar, cancelar);
  form.append(crear("p", "propuesta-sub", tip ? `Editar tip ${tip.id}` : "Nuevo tip"), campo("Título", nombre), campo("Categoría", sel.elemento), bloqueContenido(editor.elemento), error, botones);
  cuadro.append(form);
  (tip || inicial || !texto ? nombre : contenido).focus();

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    error.textContent = "";
    if (!nombre.value.trim() || !contenido.value.trim()) {
      error.textContent = "Escribe el título y el contenido.";
      return;
    }
    guardar.disabled = true;
    try {
      const categoriaId = await sel.valor();
      const datos = { nombre: nombre.value.trim(), contenido: contenido.value.trim(), categoria_id: categoriaId };
      const r = tip ? await api(`api/tips.php?id=${tip.id}`, "PUT", datos) : await api("api/tips.php", "POST", datos);
      await recargarTips();
      alGuardar(porId(Number(r.id)) || { ...r, _titulo: normalizar(r.nombre) });
    } catch (err) {
      error.textContent = err.message;
      guardar.disabled = false;
    }
  });
}

// Vuelve a la pantalla inicial.
function limpiar() {
  marcarCategorias(false);
  salirModoClaude();
  $("conversacion").replaceChildren();
  $("consulta").classList.add("vacia");
}

/* ------------------------------------------------------------------ caja */

function ajustarAlto(area) {
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 160)}px`;
}

function iniciar() {
  const form = $("form-consulta");
  const area = $("in-consulta");
  if (!form || form.dataset.listo) return;
  form.dataset.listo = "1";
  area.addEventListener("input", () => {
    ajustarAlto(area);
    // Al borrar todo lo escrito, la pantalla vuelve al inicio (salvo en la conversación con Claude).
    if (!area.value.trim() && !modoClaude) limpiar();
  });
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      if (area.value.trim()) preguntarClaude(area.value.trim());
    } else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    } else if (e.key === "Escape" && !area.value) {
      if (modoClaude) terminarConversacion();
      else limpiar();
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const texto = area.value.trim();
    if (!texto) return;
    if (modoClaude) preguntarClaude(texto);
    else consultar(texto);
  });
  $("btn-categorias").addEventListener("click", alternarCategorias);
  $("btn-nuevo-tip").addEventListener("click", nuevoTip);
  $("btn-terminar-claude").addEventListener("click", terminarConversacion);
  area.addEventListener("preguntar-claude", () => {
    if (area.value.trim()) preguntarClaude(area.value.trim());
    else area.focus();
  });
  cargarTips().catch(() => {});
  area.focus();
}

iniciar();
