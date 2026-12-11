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

function prepararCodigo(raiz) {
  raiz.querySelectorAll("pre").forEach((pre) => {
    const code = pre.querySelector("code");
    if (code && window.hljs) window.hljs.highlightElement(code);
    const bloque = crear("div", "bloque-codigo");
    pre.replaceWith(bloque);
    const boton = crear("button", "btn-copiar", "Copiar");
    boton.type = "button";
    boton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText((code || pre).innerText);
        boton.textContent = "Copiado";
      } catch {
        boton.textContent = "No se pudo";
      }
      setTimeout(() => { boton.textContent = "Copiar"; }, 1500);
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

async function consultar(texto) {
  const conversacion = $("conversacion");
  $("consulta").classList.remove("vacia");
  conversacion.append(crear("div", "mensaje-yo", texto));

  let cuadro;
  try {
    await cargarTips();
    const { palabras, resultados } = buscar(texto);
    if (!resultados.length) {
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
  cuadro.previousElementSibling.scrollIntoView({ block: "start", behavior: "smooth" });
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
  area.addEventListener("input", () => ajustarAlto(area));
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const texto = area.value.trim();
    if (!texto) return;
    area.value = "";
    ajustarAlto(area);
    consultar(texto);
  });
  cargarTips().catch(() => {});
  area.focus();
}

iniciar();
