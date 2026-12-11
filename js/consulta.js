// Consulta en lenguaje natural (estilo chat): se escribe la pregunta y, al presionar Enter, se
// listan los tips relacionados; al elegir uno se muestra completo en el cuadro resaltado.
// No usa IA: descarta las palabras de relleno ("cómo", "necesito saber"…), reduce cada palabra
// clave a su raíz ("deshago" → "desha", "cambios" → "cambi") y la busca en título y contenido,
// sin tildes ni mayúsculas.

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
  tips = json.data.map((t) => ({ ...t, _titulo: normalizar(t.nombre), _cuerpo: normalizar(t.contenido) }));
  $("consulta-total").textContent = `${tips.length} tips`;
  return tips;
}

// Raíz simple: quita plurales y deja el comienzo de la palabra para cubrir sus variantes.
function raiz(palabra) {
  if (palabra.length <= 4 || /[\d_.\-]/.test(palabra)) return palabra;
  let r = palabra.replace(/(es|s)$/, "");
  if (r.length > 5) r = r.slice(0, Math.max(5, r.length - 2));
  return r;
}

function palabrasDe(consulta) {
  const todas = normalizar(consulta).split(/[^\p{L}\p{N}_.\-]+/u).map((p) => p.replace(/^[.\-]+|[.\-]+$/g, "")).filter((p) => p.length >= 2);
  const utiles = todas.filter((p) => !PALABRAS_VACIAS.has(p));
  return [...new Set((utiles.length ? utiles : todas).map(raiz))];
}

const contar = (texto, palabra) => texto.split(palabra).length - 1;

function buscar(consulta) {
  const palabras = palabrasDe(consulta);
  if (!palabras.length) return { palabras, resultados: [] };
  const puntuados = [];
  for (const tip of tips) {
    let puntos = 0;
    let coincide = 0;
    for (const p of palabras) {
      const enTitulo = contar(tip._titulo, p);
      const enCuerpo = contar(tip._cuerpo, p);
      if (enTitulo || enCuerpo) coincide++;
      puntos += 5 * enTitulo + Math.min(enCuerpo, 5);
    }
    if (coincide) puntuados.push({ tip, coincide, puntos });
  }
  if (!puntuados.length) return { palabras, resultados: [] };
  // Primero los que cubren más palabras de la consulta; se descartan los que cubren menos de la mitad que el mejor.
  const mejor = Math.max(...puntuados.map((r) => r.coincide));
  const resultados = puntuados
    .filter((r) => r.coincide >= Math.ceil(mejor / 2))
    .sort((a, b) => b.coincide - a.coincide || b.puntos - a.puntos)
    .slice(0, MAX_RESULTADOS)
    .map((r) => r.tip);
  return { palabras, resultados };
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

// Expresión que encuentra la raíz (con o sin tildes) y el resto de la palabra.
function expresion(palabras) {
  const variantes = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };
  const partes = palabras.map((p) => [...p].map((c) => variantes[c] || c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("") + "[\\p{L}\\p{N}]*");
  return new RegExp(partes.join("|"), "giu");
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
    const i = norm.indexOf(p);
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
function pintarLista(cuadro, resultados, palabras) {
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  const n = resultados.length;
  cuadro.append(crear("p", "respuesta-meta lista-cabeza", n === 1 ? "1 tip relacionado con tu consulta" : `${n} tips relacionados con tu consulta`));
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
    b.addEventListener("click", () => pintarTip(cuadro, tip, resultados, palabras));
    li.append(b);
    lista.append(li);
  }
  cuadro.append(lista);
  $("conversacion").scrollTop = 0;
}

// Un tip completo, con regreso a la lista.
function pintarTip(cuadro, tip, resultados, palabras) {
  cuadro.replaceChildren();
  cuadro.className = "respuesta";
  if (resultados.length > 1) {
    const volver = crear("button", "volver-lista", `← ${resultados.length} tips relacionados`);
    volver.type = "button";
    volver.addEventListener("click", () => pintarLista(cuadro, resultados, palabras));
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
    const { palabras, resultados } = buscar(texto);
    if (!resultados.length) {
      cuadro = crear("div", "sin-resultados");
      cuadro.append("No encontré tips sobre ", crear("b", "", texto), ".", document.createElement("br"), "Puedes pedirle a Claude que cree uno: ");
      const a = crear("a", "", "Abrir Claude ↗");
      Object.assign(a, { href: CLAUDE_NUEVO, target: "_blank", rel: "noopener" });
      cuadro.append(a);
    } else {
      cuadro = crear("div");
      pintarLista(cuadro, resultados, palabras);
    }
  } catch (error) {
    console.error(error);
    cuadro = crear("div", "sin-resultados", "No se pudieron cargar los tips. Recarga la página.");
  }
  conversacion.append(cuadro);
  conversacion.scrollTop = 0;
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
