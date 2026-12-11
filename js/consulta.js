// Consulta en lenguaje natural (estilo chat): se escribe la pregunta y, al presionar Enter, se
// listan los tips que contienen sus palabras clave como palabras completas (singular o plural y
// unos pocos sinónimos), en el título, la categoría o el contenido, sin importar tildes ni
// mayúsculas; se descartan las de relleno como "cómo" o "necesito saber". Primero los que tienen
// más palabras de la consulta; si no aparece ninguna, se propone crear el tip.
// Si no hay coincidencia, se propone crear el tip: con Claude (abre claude.ai con la petición
// escrita y lo guarda con el conector tras aprobarlo) o escribiéndolo aquí mismo. No usa IA.

const $ = (id) => document.getElementById(id);
const CLAUDE_NUEVO = "https://claude.ai/new";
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

// Fragmento del contenido alrededor de la primera coincidencia, sin marcas de Markdown.
function fragmento(tip, palabras) {
  const plano = String(tip.contenido).replace(/^\s*#{1,2}\s[^\n]*\n/, "").replace(/```[\s\S]*?```/g, (b) => b.replace(/```\w*/g, " ")).replace(/[#*_>`|]+/g, " ").replace(/\s+/g, " ").trim();
  const norm = normalizar(plano);
  let pos = -1;
  for (const p of palabras) {
    const m = new RegExp(`(?<![\\p{L}\\p{N}])${escapar(p)}(?![\\p{L}\\p{N}])`, "u").exec(norm);
    const i = m ? m.index : -1;
    if (i >= 0 && (pos < 0 || i < pos)) pos = i;
  }
  if (pos < 0) return plano.slice(0, 140) + (plano.length > 140 ? "…" : "");
  const inicio = Math.max(0, pos - 50);
  const fin = Math.min(plano.length, pos + 110);
  return (inicio > 0 ? "…" : "") + plano.slice(inicio, fin).trim() + (fin < plano.length ? "…" : "");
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

// Lista de tips relacionados con la consulta.
function pintarLista(cuadro, resultados, palabras, nota = "") {
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  const n = resultados.length;
  cuadro.append(crear("p", "respuesta-meta lista-cabeza", (n === 1 ? "1 tip relacionado con tu consulta" : `${n} tips relacionados con tu consulta`) + nota));
  const lista = crear("ul", "lista-tips");
  for (const tip of resultados) {
    const li = crear("li");
    const b = crear("button", "item-tip");
    b.type = "button";
    const nombre = crear("span", "item-nombre", tip.nombre);
    const extracto = crear("span", "item-extracto", fragmento(tip, palabras));
    resaltar(nombre, palabras);
    resaltar(extracto, palabras);
    b.append(nombre, crear("span", "item-cat", tip.categoria_nombre || "sin categoría"), extracto);
    b.addEventListener("click", () => pintarTip(cuadro, tip, resultados, palabras, nota));
    li.append(b);
    lista.append(li);
  }
  cuadro.append(lista);
  $("conversacion").scrollTop = 0;
}

// Un tip completo, con regreso a la lista.
function pintarTip(cuadro, tip, resultados, palabras, nota = "") {
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  if (resultados.length > 1) {
    const volver = crear("button", "volver-lista", `← ${resultados.length} tips relacionados`);
    volver.type = "button";
    volver.addEventListener("click", () => pintarLista(cuadro, resultados, palabras, nota));
    cuadro.append(volver);
  }
  cuadro.append(crear("p", "respuesta-titulo", tip.nombre));
  cuadro.append(crear("p", "respuesta-meta", meta(tip)));

  const md = crear("div", "md");
  if (window.marked) md.innerHTML = window.marked.parse(tip.contenido);
  else md.textContent = tip.contenido;
  // El título ya se muestra arriba: se quita el primer encabezado si lo repite.
  const primero = md.firstElementChild;
  if (primero && /^H[12]$/.test(primero.tagName) && normalizar(primero.textContent).trim() === tip._titulo.trim()) primero.remove();
  resaltar(md, palabras);
  prepararCodigo(md);
  cuadro.append(md);
  $("conversacion").scrollTop = 0;
}

async function consultar(texto) {
  const conversacion = $("conversacion");
  $("consulta").classList.remove("vacia");
  conversacion.replaceChildren();

  let cuadro;
  try {
    await cargarTips();
    const { palabras, claves, coinciden, resultados } = buscar(texto);
    if (!resultados.length) {
      cuadro = crear("div");
      pintarPropuesta(cuadro, texto);
    } else {
      cuadro = crear("div");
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
  cuadro.append(cab, crear("p", "propuesta-sub", "¿Quieres guardarlo como tip nuevo?"));

  const acciones = crear("div", "propuesta-acciones");
  const claude = crear("a", "btn-propuesta principal", "Proponer con Claude ↗");
  const peticion = `Redacta un tip para mis tips de Smarteksoft sobre: "${texto}". Muéstrame la propuesta y, si la apruebo, guárdala con el conector Smarteksoft MCP (guardar_tip).`;
  Object.assign(claude, { href: `${CLAUDE_NUEVO}?q=${encodeURIComponent(peticion)}`, target: "_blank", rel: "noopener" });
  const yo = crear("button", "btn-propuesta", "Escribirlo yo");
  yo.type = "button";
  yo.addEventListener("click", () => pintarFormulario(cuadro, texto));
  acciones.append(claude, yo);
  cuadro.append(acciones);
}

async function pintarFormulario(cuadro, texto) {
  cuadro.replaceChildren();
  cuadro.className = "propuesta";
  const form = crear("form", "form-tip");
  form.noValidate = true;
  const nombre = crear("input");
  Object.assign(nombre, { value: tituloPropuesto(texto), maxLength: 255, placeholder: "Título del tip" });
  const categoria = crear("select");
  categoria.append(new Option("Cargando categorías…", ""));
  const contenido = crear("textarea");
  Object.assign(contenido, { rows: 9, placeholder: "Contenido en Markdown (usa ``` para los bloques de código)" });
  const error = crear("p", "form-error");
  const guardar = crear("button", "btn-propuesta principal", "Guardar tip");
  guardar.type = "submit";
  const cancelar = crear("button", "btn-propuesta", "Cancelar");
  cancelar.type = "button";
  cancelar.addEventListener("click", () => pintarPropuesta(cuadro, texto));
  const campo = (etiqueta, control) => { const l = crear("label", "campo"); l.append(crear("span", "", etiqueta), control); return l; };
  const botones = crear("div", "propuesta-acciones");
  botones.append(guardar, cancelar);
  form.append(crear("p", "propuesta-sub", "Nuevo tip"), campo("Título", nombre), campo("Categoría", categoria), campo("Contenido", contenido), error, botones);
  cuadro.append(form);
  contenido.focus();

  try {
    const r = await (await fetch("api/categorias.php")).json();
    categoria.replaceChildren(new Option("Elige una categoría", ""));
    for (const c of r.data || []) categoria.append(new Option(c.nombre, c.id));
  } catch {
    categoria.replaceChildren(new Option("No se pudieron cargar", ""));
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    error.textContent = "";
    if (!nombre.value.trim() || !contenido.value.trim() || !categoria.value) {
      error.textContent = "Escribe el título, el contenido y elige una categoría.";
      return;
    }
    guardar.disabled = true;
    try {
      const r = await (await fetch("api/tips.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombre.value.trim(), contenido: contenido.value.trim(), categoria_id: Number(categoria.value) }),
      })).json();
      if (!r.success) throw new Error(r.message || "No se pudo guardar.");
      tips = null;
      await cargarTips();
      const nuevo = tips.find((t) => t.id === r.data.id) || { ...r.data, _titulo: normalizar(r.data.nombre) };
      pintarTip(cuadro, nuevo, [], []);
      cuadro.prepend(crear("p", "guardado", "✓ Tip guardado"));
    } catch (err) {
      error.textContent = err.message;
      guardar.disabled = false;
    }
  });
}

// Vuelve a la pantalla inicial.
function limpiar() {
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
    // Al borrar todo lo escrito, la pantalla vuelve al inicio.
    if (!area.value.trim()) limpiar();
  });
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    } else if (e.key === "Escape" && !area.value) {
      limpiar();
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const texto = area.value.trim();
    if (texto) consultar(texto);
  });
  cargarTips().catch(() => {});
  area.focus();
}

iniciar();
