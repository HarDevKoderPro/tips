// Consulta minimalista (estilo chat): se escribe lo que se busca y se muestra el tip que mejor
// coincide en un cuadro resaltado, con los demás como "También:". Busca en título y contenido,
// sin tildes ni mayúsculas, igual que el conector MCP (api/mcp.php). No usa IA.

const $ = (id) => document.getElementById(id);
const CLAUDE_NUEVO = "https://claude.ai/new";
const PALABRAS_VACIAS = new Set(["de", "la", "el", "en", "y", "o", "a", "los", "las", "un", "una", "unos", "unas", "que", "como", "para", "con", "por", "del", "al", "se", "mi", "mis", "es", "lo", "su", "sus", "sobre", "hacer"]);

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

function palabrasDe(consulta) {
  const todas = normalizar(consulta).split(/[^\p{L}\p{N}_.\-]+/u).filter((p) => p.length >= 2);
  const utiles = todas.filter((p) => !PALABRAS_VACIAS.has(p));
  return utiles.length ? utiles : todas;
}

const contar = (texto, palabra) => texto.split(palabra).length - 1;

function buscar(consulta) {
  const palabras = palabrasDe(consulta);
  if (!palabras.length) return { palabras, resultados: [] };
  const resultados = [];
  for (const tip of tips) {
    let puntos = 0;
    let coincide = 0;
    for (const p of palabras) {
      const enTitulo = contar(tip._titulo, p);
      const enCuerpo = contar(tip._cuerpo, p);
      if (enTitulo || enCuerpo) coincide++;
      puntos += 5 * enTitulo + Math.min(enCuerpo, 5);
    }
    if (coincide) resultados.push({ tip, puntos: puntos + 10 * coincide });
  }
  resultados.sort((a, b) => b.puntos - a.puntos);
  return { palabras, resultados: resultados.map((r) => r.tip) };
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

// Expresión que encuentra la palabra con o sin tildes.
function expresion(palabra) {
  const variantes = { a: "[aáàä]", e: "[eéèë]", i: "[iíìï]", o: "[oóòö]", u: "[uúùü]", n: "[nñ]" };
  const cuerpo = [...palabra].map((c) => variantes[c] || c.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")).join("");
  return new RegExp(cuerpo, "gi");
}

function resaltar(raiz, palabras) {
  if (!palabras.length) return;
  const recorrido = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest("pre, code, mark") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodos = [];
  while (recorrido.nextNode()) nodos.push(recorrido.currentNode);
  const rx = new RegExp(palabras.map((p) => expresion(p).source).join("|"), "gi");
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

function pintarTip(cuadro, tip, otros, palabras) {
  cuadro.replaceChildren();
  cuadro.append(crear("p", "respuesta-titulo", tip.nombre));
  const meta = [`Tip ${tip.id}`, tip.categoria_nombre || "sin categoría", fecha(tip.fecha_modificacion) && `actualizado ${fecha(tip.fecha_modificacion)}`].filter(Boolean);
  cuadro.append(crear("p", "respuesta-meta", meta.join(" · ")));

  const md = crear("div", "md");
  md.innerHTML = window.marked ? window.marked.parse(tip.contenido) : "";
  if (!window.marked) md.textContent = tip.contenido;
  // El título ya se muestra arriba: se quita el primer encabezado si lo repite.
  const primero = md.firstElementChild;
  if (primero && /^H[12]$/.test(primero.tagName) && normalizar(primero.textContent).trim() === tip._titulo.trim()) primero.remove();
  resaltar(md, palabras);
  prepararCodigo(md);
  cuadro.append(md);

  if (otros.length) {
    const tambien = crear("div", "tambien");
    tambien.append(crear("span", "", "También:"));
    for (const otro of otros) {
      const b = crear("button", "", otro.nombre);
      b.type = "button";
      b.addEventListener("click", () => {
        pintarTip(cuadro, otro, [tip, ...otros.filter((o) => o !== otro)], palabras);
        cuadro.scrollIntoView({ block: "start", behavior: "smooth" });
      });
      tambien.append(b);
    }
    cuadro.append(tambien);
  }
}

async function consultar(texto, elegido = null) {
  const conversacion = $("conversacion");
  $("consulta").classList.remove("vacia");
  // Cada consulta reemplaza a la anterior; lo buscado queda escrito en la caja.
  conversacion.replaceChildren();

  let cuadro;
  try {
    await cargarTips();
    const { palabras, resultados } = buscar(texto);
    if (elegido) {
      cuadro = crear("div", "respuesta");
      pintarTip(cuadro, elegido, resultados.filter((t) => t !== elegido).slice(0, 5), palabras);
    } else if (!resultados.length) {
      cuadro = crear("div", "sin-resultados");
      cuadro.append("No hay tips sobre ", crear("b", "", texto), ".", document.createElement("br"), "Puedes pedirle a Claude que cree uno: ");
      const a = crear("a", "", "Abrir Claude ↗");
      Object.assign(a, { href: CLAUDE_NUEVO, target: "_blank", rel: "noopener" });
      cuadro.append(a);
    } else {
      cuadro = crear("div", "respuesta");
      pintarTip(cuadro, resultados[0], resultados.slice(1, 6), palabras);
    }
  } catch (error) {
    console.error(error);
    cuadro = crear("div", "sin-resultados", "No se pudieron cargar los tips. Recarga la página.");
  }
  conversacion.append(cuadro);
  conversacion.scrollTop = 0;
}

// Vuelve a la pantalla inicial, como un chat nuevo.
function nuevaConsulta() {
  const area = $("in-consulta");
  $("conversacion").replaceChildren();
  $("consulta").classList.add("vacia");
  area.value = "";
  ajustarAlto(area);
  cerrarSugerencias();
  area.focus();
}

/* ------------------------------------------------------------ sugerencias */

let sugeridos = [];
let activo = -1;

function cerrarSugerencias() {
  const lista = $("sugerencias");
  lista.hidden = true;
  lista.replaceChildren();
  sugeridos = [];
  activo = -1;
  $("in-consulta").setAttribute("aria-expanded", "false");
  $("in-consulta").removeAttribute("aria-activedescendant");
}

function marcarActivo(indice) {
  const items = $("sugerencias").children;
  if (!items.length) return;
  activo = (indice + items.length) % items.length;
  [...items].forEach((li, i) => li.classList.toggle("activo", i === activo));
  items[activo].scrollIntoView({ block: "nearest" });
  $("in-consulta").setAttribute("aria-activedescendant", items[activo].id);
}

async function sugerir(texto) {
  if (!texto.trim()) return cerrarSugerencias();
  try { await cargarTips(); } catch { return; }
  if ($("in-consulta").value !== texto) return; // el usuario siguió escribiendo
  const { resultados } = buscar(texto);
  const lista = $("sugerencias");
  lista.replaceChildren();
  sugeridos = resultados.slice(0, 8);
  activo = -1;
  if (!sugeridos.length) return cerrarSugerencias();
  sugeridos.forEach((tip, i) => {
    const li = crear("li");
    li.id = `sug-${i}`;
    li.setAttribute("role", "option");
    li.append(crear("span", "sug-nombre", tip.nombre), crear("span", "sug-cat", tip.categoria_nombre || "sin categoría"));
    li.addEventListener("mousedown", (e) => { e.preventDefault(); elegir(i); });
    li.addEventListener("mousemove", () => { if (activo !== i) marcarActivo(i); });
    lista.append(li);
  });
  lista.hidden = false;
  $("in-consulta").setAttribute("aria-expanded", "true");
}

function elegir(indice) {
  const area = $("in-consulta");
  const tip = sugeridos[indice];
  const texto = area.value.trim();
  if (!tip) return;
  cerrarSugerencias();
  consultar(texto, tip);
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
  let espera;
  area.addEventListener("input", () => {
    ajustarAlto(area);
    // Al borrar todo lo escrito, la pantalla vuelve al inicio.
    if (!area.value.trim()) {
      clearTimeout(espera);
      if (!$("consulta").classList.contains("vacia")) nuevaConsulta();
      else cerrarSugerencias();
      return;
    }
    clearTimeout(espera);
    espera = setTimeout(() => sugerir(area.value), 120);
  });
  area.addEventListener("keydown", (e) => {
    const abierta = !$("sugerencias").hidden;
    if (abierta && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      marcarActivo(activo + (e.key === "ArrowDown" ? 1 : -1) + (activo < 0 && e.key === "ArrowUp" ? 1 : 0));
    } else if (abierta && e.key === "Escape") {
      e.preventDefault();
      cerrarSugerencias();
    } else if (e.key === "Escape" && !area.value && !$("consulta").classList.contains("vacia")) {
      e.preventDefault();
      nuevaConsulta();
    } else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (abierta && activo >= 0) elegir(activo);
      else form.requestSubmit();
    }
  });
  area.addEventListener("blur", () => setTimeout(cerrarSugerencias, 100));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const texto = area.value.trim();
    if (!texto) return;
    clearTimeout(espera);
    cerrarSugerencias();
    consultar(texto);
  });
  cargarTips().catch(() => {});
  area.focus();
}

iniciar();
