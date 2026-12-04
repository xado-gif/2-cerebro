/* 2° Cérebro — app. Os dados NÃO ficam neste arquivo: vêm de data/*.json (ou de examples/ ou de importação). */
const DKEY = "c2os.data.v1";
const readImported = () => { try { const j = JSON.parse(localStorage.getItem(DKEY) || "null"); return j && j.catalog && j.tasks ? j : null; } catch (e) { return null; } };
const saveImported = o => { try { localStorage.setItem(DKEY, JSON.stringify(o)); } catch (e) {} };
const okCat = c => c && c.meta && c.domains && Array.isArray(c.nodes) && Array.isArray(c.links);
const okTsk = t => t && Array.isArray(t.projects) && Array.isArray(t.tasks);
async function getJSON(u) { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(u); return r.json(); }
async function loadAll() {
  const imp = readImported();
  if (imp && okCat(imp.catalog) && okTsk(imp.tasks)) return { cat: imp.catalog, tsk: imp.tasks, origin: "importado neste navegador" };
  for (const [base, c, t] of [["../data/", "catalog.json", "tasks.json"], ["../examples/", "catalog.example.json", "tasks.example.json"]]) {
    try { const [cat, tsk] = await Promise.all([getJSON(base + c), getJSON(base + t)]); if (okCat(cat) && okTsk(tsk)) return { cat, tsk, origin: base === "../data/" ? "data/ (seus dados)" : "examples/ (dados de exemplo)" }; } catch (e) {}
  }
  return null;
}
function showBoot() {
  const b = document.getElementById("boot"); b.hidden = false;
  document.getElementById("bootImp").onchange = async e => {
    const out = {};
    for (const f of e.target.files) { try { const j = JSON.parse(await f.text()); if (j.nodes && j.domains) out.catalog = j; else if (j.projects && j.tasks) out.tasks = j; } catch (x) {} }
    if (okCat(out.catalog) && okTsk(out.tasks)) { saveImported({ catalog: out.catalog, tasks: out.tasks }); location.reload(); }
    else document.getElementById("bootMsg").textContent = "Selecione os dois arquivos juntos: catalog.json e tasks.json.";
  };
}
loadAll().then(r => { if (!r) { showBoot(); return; } main(r.cat, r.tsk, r.origin); });
function main(CAT, TSK, ORIGIN) {
/* ============ ARMAZENAMENTO LOCAL (sempre em try/catch) ============ */
const SKEY = "c2os.settings.v1", KKEY = "c2os.apikey", TKEY = "c2os.tasks.v1";
const store = {
  get(k, sess) { try { return (sess ? sessionStorage : localStorage).getItem(k); } catch (e) { return null; } },
  set(k, v, sess) { try { (sess ? sessionStorage : localStorage).setItem(k, v); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} try { sessionStorage.removeItem(k); } catch (e) {} }
};
const DEFAULTS = {
  theme: "auto", density: "cozy", reduceMotion: false, labels: "auto",
  provider: "anthropic", model: "claude-sonnet-5-5", customUrl: "", endpoint: "",
  direct: false, keyStore: "session", sendSensitive: false, maxCtx: 12,
  cmdCheckpoint: "Faça o checkpoint desta conversa", cmdInbox: "Organizar inbox",
  showDone: false, taskView: "project", gClientId: "", gFolder: "", gIgnore: ""
};
let settings = Object.assign({}, DEFAULTS);
try { const j = JSON.parse(store.get(SKEY) || "{}"); Object.keys(DEFAULTS).forEach(k => { if (j && typeof j[k] === typeof DEFAULTS[k]) settings[k] = j[k]; }); } catch (e) {}
let apiKey = store.get(KKEY, true) || store.get(KKEY, false) || "";
function saveSettings() { store.set(SKEY, JSON.stringify(settings)); }

/* ============ MOTOR DE IA ============
   Esta chave NUNCA fica neste arquivo. Ela é digitada em Configuração e guardada só no navegador.
   Prioridade: 1) servidor intermediário (endpoint)  2) chamada direta com a chave  3) busca local. */
const AI_CONFIG = {
  endpoint: settings.endpoint || null,
  method: "POST",
  headers: { "Content-Type": "application/json" },
  timeoutMs: 30000,
  maxContextNodes: settings.maxCtx
};

/* ============ DADOS (gerados de catalog.js, v1.2) ============ */
const DATA = CAT; DATA.issues = DATA.issues || [];

/* ============ UTILIDADES ============ */
const $ = s => document.querySelector(s);
const norm = s => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NODES = DATA.nodes, DOMAINS = DATA.domains;
const byId = new Map(NODES.map(n => [n.id, n]));
const driveUrl = n => !n.drive ? "" : (n.kind === "nota" || n.kind === "raiz") ? "https://drive.google.com/file/d/" + n.drive + "/view" : "https://drive.google.com/drive/folders/" + n.drive;
const pathOf = n => { const a = []; let c = n; while (c) { a.unshift(c); c = c.parent ? byId.get(c.parent) : null; } return a; };
const pathText = n => pathOf(n).map(x => x.label).join(" / ");

/* ============ ARESTAS ============ */
const edges = [], emap = new Map();
function addEdge(a, b, type, label) {
  const k = a + "|" + b + "|" + type;
  let e = emap.get(k);
  if (!e) { e = { a, b, type, labels: [] }; emap.set(k, e); edges.push(e); }
  if (label && !e.labels.includes(label)) e.labels.push(label);
  return e;
}
NODES.forEach(n => { if (n.parent) addEdge(n.parent, n.id, "struct"); });
DATA.links.forEach(([a, b, l]) => addEdge(a, b, (l === "lê" || l === "escreve") ? "agent" : "ref", l));
const adj = new Map(NODES.map(n => [n.id, new Set()]));
const rels = new Map(NODES.map(n => [n.id, { refOut: [], refIn: [], children: [], parent: null, agOut: [], agIn: [] }]));
edges.forEach(e => {
  adj.get(e.a).add(e.b); adj.get(e.b).add(e.a);
  const A = rels.get(e.a), B = rels.get(e.b);
  if (e.type === "struct") { A.children.push({ id: e.b }); B.parent = e.a; }
  else if (e.type === "ref") { A.refOut.push({ id: e.b, label: e.labels[0] }); B.refIn.push({ id: e.a, label: e.labels[0] }); }
  else { A.agOut.push({ id: e.b, labels: e.labels }); B.agIn.push({ id: e.a, labels: e.labels }); }
});
NODES.forEach(n => { n.deg = adj.get(n.id).size; });

/* ============ ESTADO ============ */
const state = {
  domOn: Object.fromEntries(Object.keys(DOMAINS).map(k => [k, true])),
  struct: true, ref: true, agent: true, agentNodes: true,
  local: false, depth: 2, labels: "auto",
  rep: 1000, len: 90,
  sel: null, hover: null, search: null, matches: new Set(), pinned: null
};
state.labels = settings.labels || "auto";
let visNodes = [], visEdges = [], visSet = new Set(), localSet = null;

/* ============ SIMULAÇÃO ============ */
const order = ["00", "01", "02", "03", "04", "90", "99"];
const anchors = { root: { x: 0, y: 0 } };
order.forEach((k, i) => { const a = i / order.length * Math.PI * 2 - Math.PI / 2; anchors[k] = { x: Math.cos(a) * 340, y: Math.sin(a) * 340 }; });
NODES.forEach(n => {
  const an = anchors[n.domain] || anchors.root;
  n.x = an.x + (Math.random() - .5) * 140; n.y = an.y + (Math.random() - .5) * 140; n.vx = 0; n.vy = 0;
  n.r = n.kind === "raiz" ? 13 : n.kind === "dominio" ? 9.5 : n.kind === "agente" ? 5 : n.kind === "pasta" ? 4.5 : 3.6;
  n.r += Math.sqrt(n.deg) * (n.kind === "nota" ? 1.1 : 0.8);
});
let alpha = 1, running = true, dirty = true;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches || !!settings.reduceMotion;
function tick() {
  const N = visNodes, len = state.len, rep = state.rep;
  for (let i = 0; i < N.length; i++) {
    const a = N[i];
    for (let j = i + 1; j < N.length; j++) {
      const b = N[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
      if (d2 > 160000) continue;
      if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = 1; }
      const f = rep / d2 * alpha, d = Math.sqrt(d2), fx = dx / d * f, fy = dy / d * f;
      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
    }
  }
  for (const e of visEdges) {
    const a = byId.get(e.a), b = byId.get(e.b);
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const L = e.type === "struct" ? len * .62 : e.type === "agent" ? len * 1.5 : len;
    const k = e.type === "struct" ? .09 : e.type === "agent" ? .012 : .035;
    const f = (d - L) * k * alpha, fx = dx / d * f, fy = dy / d * f;
    a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
  }
  for (const n of N) {
    const an = anchors[n.domain] || anchors.root;
    n.vx += (an.x - n.x) * .0035 * alpha + (-n.x) * .0008 * alpha;
    n.vy += (an.y - n.y) * .0035 * alpha + (-n.y) * .0008 * alpha;
    if (n === state.pinned) { n.vx = 0; n.vy = 0; continue; }
    n.vx *= .82; n.vy *= .82; n.x += n.vx; n.y += n.vy;
  }
  alpha += ((state.pinned ? .25 : 0) - alpha) * .02;
  if (alpha < .004 && !state.pinned) { running = false; }
}
function reheat(a) { alpha = Math.max(alpha, a == null ? .7 : a); running = true; kick(); }

/* ============ VISIBILIDADE ============ */
function computeVisible() {
  let set = new Set(NODES.filter(n => state.domOn[n.domain] && (n.kind !== "agente" || state.agentNodes)).map(n => n.id));
  const okEdge = e => set.has(e.a) && set.has(e.b) && ((e.type === "struct" && state.struct) || (e.type === "ref" && state.ref) || (e.type === "agent" && state.agent));
  if (state.local && state.sel && set.has(state.sel)) {
    const seen = new Set([state.sel]); let front = [state.sel];
    for (let d = 0; d < state.depth; d++) {
      const nx = [];
      for (const id of front) for (const e of edges) {
        if (!okEdge(e)) continue;
        const o = e.a === id ? e.b : e.b === id ? e.a : null;
        if (o && !seen.has(o)) { seen.add(o); nx.push(o); }
      }
      front = nx;
    }
    set = seen;
  }
  visSet = set;
  visNodes = NODES.filter(n => set.has(n.id));
  visEdges = edges.filter(okEdge);
  $("#visCount").textContent = visNodes.length + " itens · " + visEdges.length + " ligações";
}

/* ============ CANVAS ============ */
const cv = $("#cv"), ctx = cv.getContext("2d");
const view = { x: 0, y: 0, k: 1 };
let W = 0, H = 0, dpr = 1, css = null;
function readTheme() { const s = getComputedStyle(document.documentElement); css = { canvas: s.getPropertyValue("--canvas").trim(), text: s.getPropertyValue("--text").trim(), muted: s.getPropertyValue("--muted").trim(), edge: s.getPropertyValue("--edge").trim(), accent: s.getPropertyValue("--accent").trim(), halo: s.getPropertyValue("--halo").trim(), warn: s.getPropertyValue("--warn").trim(), danger: s.getPropertyValue("--danger").trim() }; }
function resize() {
  const r = cv.getBoundingClientRect(); W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); dirty = true; kick();
}
const sx = x => x * view.k + view.x + W / 2, sy = y => y * view.k + view.y + H / 2;
const wx = x => (x - view.x - W / 2) / view.k, wy = y => (y - view.y - H / 2) / view.k;
const rs = n => n.r * Math.max(.65, Math.min(1.5, Math.sqrt(view.k)));
function focusSet() {
  const id = state.hover || state.sel;
  if (id) { const s = new Set(adj.get(id)); s.add(id); return s; }
  return state.search ? state.matches : null;
}
function shape(n, x, y, r) {
  ctx.beginPath();
  if (n.kind === "pasta") { const q = r * .85; ctx.roundRect(x - q, y - q, q * 2, q * 2, 2.5); }
  else if (n.kind === "agente") { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r * 1.25, y); ctx.lineTo(x, y + r * 1.25); ctx.lineTo(x - r * 1.25, y); ctx.closePath(); }
  else ctx.arc(x, y, r, 0, Math.PI * 2);
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = css.canvas; ctx.fillRect(0, 0, W, H);
  const fs = focusSet(), hi = state.hover || state.sel;
  for (const e of visEdges) {
    const a = byId.get(e.a), b = byId.get(e.b);
    const on = hi && (e.a === hi || e.b === hi);
    const dim = fs && !on && !(fs.has(e.a) && fs.has(e.b) && !hi);
    ctx.globalAlpha = dim ? .08 : 1;
    ctx.beginPath(); ctx.moveTo(sx(a.x), sy(a.y)); ctx.lineTo(sx(b.x), sy(b.y));
    if (e.type === "agent") { ctx.setLineDash([4, 3]); ctx.strokeStyle = e.labels.includes("escreve") ? css.warn : "#60a5fa"; ctx.lineWidth = on ? 1.8 : 1; }
    else { ctx.setLineDash([]); ctx.strokeStyle = on ? css.accent : css.edge; ctx.lineWidth = on ? 1.8 : (e.type === "struct" ? .8 : 1); }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const n of visNodes) {
    const x = sx(n.x), y = sy(n.y);
    if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
    const r = rs(n), dim = fs && !fs.has(n.id);
    ctx.globalAlpha = dim ? .18 : 1;
    shape(n, x, y, r);
    ctx.fillStyle = DOMAINS[n.domain].color; ctx.fill();
    if (n.sens !== "interna") { ctx.lineWidth = 2; ctx.strokeStyle = n.sens === "confidencial" ? css.danger : css.warn; ctx.stroke(); }
    else if (n.kind === "dominio" || n.kind === "raiz") { ctx.lineWidth = 2; ctx.strokeStyle = css.text; ctx.globalAlpha *= .55; ctx.stroke(); ctx.globalAlpha = dim ? .18 : 1; }
    if (n.id === state.sel || state.matches.has(n.id) && state.search) { shape(n, x, y, r + 4); ctx.lineWidth = 2; ctx.strokeStyle = css.accent; ctx.stroke(); }
  }
  ctx.globalAlpha = 1; ctx.font = "11.5px system-ui,-apple-system,Segoe UI,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
  for (const n of visNodes) {
    const important = n.kind === "raiz" || n.kind === "dominio";
    const near = fs && fs.has(n.id) && (hi || state.search);
    const show = state.labels === "all" || (state.labels === "auto" && (important || near || view.k >= 1.5 || n.id === state.sel)) ;
    if (!show || state.labels === "none") continue;
    const x = sx(n.x), y = sy(n.y);
    if (x < -50 || y < -20 || x > W + 50 || y > H + 20) continue;
    const dim = fs && !fs.has(n.id); if (dim) continue;
    const t = n.label.length > 30 ? n.label.slice(0, 29) + "…" : n.label;
    ctx.lineWidth = 3; ctx.strokeStyle = css.halo; ctx.strokeText(t, x, y + rs(n) + 3);
    ctx.fillStyle = n.id === state.sel ? css.accent : css.text; ctx.fillText(t, x, y + rs(n) + 3);
  }
  ctx.globalAlpha = 1;
}
let raf = 0;
function kick() { if (!raf) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0;
  if (running) { tick(); tick(); dirty = true; }
  if (dirty) { draw(); dirty = false; }
  if (running || tween) kick();
}
let tween = null;
function animateTo(tx, ty, tk) {
  if (reduceMotion) { view.x = tx; view.y = ty; view.k = tk; dirty = true; kick(); return; }
  tween = { t0: performance.now(), from: { ...view }, to: { x: tx, y: ty, k: tk } };
  const step = now => {
    if (!tween) return; const p = Math.min(1, (now - tween.t0) / 320), e = 1 - Math.pow(1 - p, 3);
    view.x = tween.from.x + (tween.to.x - tween.from.x) * e; view.y = tween.from.y + (tween.to.y - tween.from.y) * e; view.k = tween.from.k + (tween.to.k - tween.from.k) * e;
    dirty = true; if (p < 1) requestAnimationFrame(step); else tween = null; kick();
  };
  requestAnimationFrame(step);
}
function fit() {
  if (!visNodes.length) return;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  visNodes.forEach(n => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); });
  const k = Math.max(.25, Math.min(2, Math.min(W / (x1 - x0 + 140), H / (y1 - y0 + 140))));
  animateTo(-((x0 + x1) / 2) * k, -((y0 + y1) / 2) * k, k);
}
function focusNode(id) { const n = byId.get(id); if (!n) return; const k = Math.max(view.k, 1.3); animateTo(-n.x * k, -n.y * k, k); }

/* ============ PONTEIRO ============ */
function nodeAt(px, py) {
  let best = null, bd = 1e9;
  for (const n of visNodes) { const d = Math.hypot(sx(n.x) - px, sy(n.y) - py); if (d <= rs(n) + 4 && d < bd) { best = n; bd = d; } }
  return best;
}
let drag = null;
cv.addEventListener("pointerdown", ev => {
  const r = cv.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top, n = nodeAt(px, py);
  cv.setPointerCapture(ev.pointerId); tween = null;
  drag = { n, px, py, x0: px, y0: py, moved: 0, vx: view.x, vy: view.y };
  if (n) { state.pinned = n; reheat(.3); }
});
cv.addEventListener("pointermove", ev => {
  const r = cv.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
  if (drag) {
    drag.moved = Math.max(drag.moved, Math.hypot(px - drag.x0, py - drag.y0));
    if (drag.n) { drag.n.x = wx(px); drag.n.y = wy(py); reheat(.3); }
    else { view.x = drag.vx + (px - drag.x0); view.y = drag.vy + (py - drag.y0); dirty = true; kick(); }
    return;
  }
  const n = nodeAt(px, py), id = n ? n.id : null;
  if (id !== state.hover) { state.hover = id; dirty = true; kick(); }
  cv.style.cursor = n ? "pointer" : "grab";
  const tip = $("#tip");
  if (n) { tip.style.display = "block"; tip.innerHTML = "<b>" + esc(n.label) + "</b><br><span style='color:var(--muted)'>" + esc(DOMAINS[n.domain].label) + " · " + esc(n.kind) + "</span>"; tip.style.left = Math.min(px + 14, W - 270) + "px"; tip.style.top = (py + 14) + "px"; }
  else tip.style.display = "none";
});
cv.addEventListener("pointerup", () => {
  if (!drag) return;
  const d = drag; drag = null; state.pinned = null;
  if (d.n && d.moved < 5) select(d.n.id);
  else if (!d.n && d.moved < 5) { select(null); }
});
cv.addEventListener("pointerleave", () => { state.hover = null; $("#tip").style.display = "none"; dirty = true; kick(); });
cv.addEventListener("dblclick", ev => { const r = cv.getBoundingClientRect(), n = nodeAt(ev.clientX - r.left, ev.clientY - r.top); if (n) { select(n.id); focusNode(n.id); } });
cv.addEventListener("wheel", ev => {
  ev.preventDefault();
  const r = cv.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
  zoomAt(px, py, Math.exp(-ev.deltaY * .0015));
}, { passive: false });
function zoomAt(px, py, f) {
  const k0 = view.k, k1 = Math.max(.2, Math.min(4, k0 * f)), wxx = wx(px), wyy = wy(py);
  view.k = k1; view.x = px - W / 2 - wxx * k1; view.y = py - H / 2 - wyy * k1; dirty = true; kick();
}
$("#zin").onclick = () => zoomAt(W / 2, H / 2, 1.3);
$("#zout").onclick = () => zoomAt(W / 2, H / 2, 1 / 1.3);

/* ============ SELEÇÃO E PAINEL ============ */
function chip(t, cls) { return '<span class="chip ' + (cls || "") + '">' + esc(t) + "</span>"; }
function linkList(items, relFn) {
  if (!items.length) return '<div class="hint">Nenhuma.</div>';
  const show = items.slice(0, 8), rest = items.slice(8);
  const li = it => { const n = byId.get(it.id); return '<li><button data-go="' + esc(n.id) + '"><span class="dot" style="background:' + DOMAINS[n.domain].color + '"></span><span>' + esc(n.label) + '</span><span class="rel">' + esc(relFn ? relFn(it) : "") + "</span></button></li>"; };
  let h = '<ul class="links">' + show.map(li).join("") + "</ul>";
  if (rest.length) h += '<details><summary class="more">+ ' + rest.length + ' mais</summary><ul class="links">' + rest.map(li).join("") + "</ul></details>";
  return h;
}
function renderDetail() {
  const el = $("#paneDetail"), n = state.sel ? byId.get(state.sel) : null;
  if (!n) { el.innerHTML = overviewHtml(); return; }
  const R = rels.get(n.id), d = DOMAINS[n.domain];
  const crumbs = pathOf(n).map((x, i, a) => i === a.length - 1 ? esc(x.label) : '<button data-go="' + esc(x.id) + '">' + esc(x.label) + "</button>").join(" › ");
  let h = '<h2><span class="dot" style="background:' + d.color + ';margin-right:8px"></span>' + esc(n.label) + "</h2>";
  h += '<div class="chips">' + chip(n.kind) + chip(d.label) + chip("status: " + n.status, n.status === "pendente" ? "warn" : n.status === "ativo" ? "ok" : "") +
    (n.sens === "sensivel" ? chip("sensível", "warn") : n.sens === "confidencial" ? chip("confidencial", "danger") : chip("interna")) + "</div>";
  h += '<div class="crumbs">' + crumbs + "</div>";
  h += "<h4>Objetivo</h4><div class=\"obj\">" + esc(n.objective) + "</div>";
  if (n.src === "inferido") h += '<div class="note">Objetivo inferido do título e do contexto. Revisar antes de tratar como fato.</div>';
  if (n.src === "bloqueado") h += '<div class="note">Conteúdo confidencial: não lido nem detalhado neste mapa.</div>';
  if (n.src === "listado") h += '<div class="note">Item apenas listado; objetivo genérico.</div>';
  h += "<h4>Conexões principais</h4>";
  if (n.kind === "agente") {
    h += "<b>Lê</b>" + linkList(R.agOut.filter(x => x.labels.includes("lê")));
    h += "<h4>Escreve (com aprovação)</h4>" + linkList(R.agOut.filter(x => x.labels.includes("escreve")));
  } else {
    if (R.parent) h += "<b>Dentro de</b>" + linkList([{ id: R.parent }]);
    if (R.children.length) h += "<h4>Contém (" + R.children.length + ")</h4>" + linkList(R.children);
    if (R.refOut.length || n.kind === "nota") h += "<h4>Referencia (" + R.refOut.length + ")</h4>" + linkList(R.refOut, x => x.label || "");
    h += "<h4>Referenciado por (" + R.refIn.length + ")</h4>" + linkList(R.refIn, x => x.label || "");
    if (R.agIn.length) h += "<h4>Agentes com acesso</h4>" + linkList(R.agIn, x => x.labels.join(" e "));
  }
  const u = driveUrl(n);
  if (u) h += '<a class="drive" href="' + esc(u) + '" target="_blank" rel="noopener">Abrir no Drive ↗</a>';
  el.innerHTML = h; el.scrollTop = 0;
}
function overviewHtml() {
  const c = k => NODES.filter(n => n.kind === k).length;
  let h = "<h2>Visão geral</h2><div class=\"obj\">Clique em um item do grafo para ver o objetivo e as conexões principais.</div>";
  h += '<div class="chips">' + chip(NODES.length + " itens") + chip(edges.length + " ligações") + chip(c("pasta") + " pastas") + chip(c("nota") + " notas") + chip(c("agente") + " agentes") + "</div>";
  h += "<h4>Por onde começar</h4>" + linkList([{ id: "root" }, { id: "dashboard" }, { id: "constituicao" }, { id: "decisoes_pend" }].filter(x => byId.has(x.id)));
  h += "<h4>Higiene e pendências</h4>";
  h += '<ul class="links">' + DATA.issues.map(is => {
    const first = is.nos[0];
    const inner = '<span class="chip ' + (is.tipo === "resolvido" ? "ok" : is.tipo === "conflito" ? "danger" : "warn") + '">' + esc(is.tipo) + "</span><span>" + esc(is.texto) + "</span>";
    return "<li>" + (first ? '<button data-go="' + esc(first) + '">' + inner + "</button>" : '<div style="display:flex;gap:8px;padding:4px 6px">' + inner + "</div>") + "</li>";
  }).join("") + "</ul>";
  h += '<div class="hint" style="margin-top:12px">Catálogo v' + esc(DATA.meta.versao) + " · gerado em " + esc(DATA.meta.geradoEm) + ". " + esc(DATA.meta.nota) + "</div>";
  return h;
}
function select(id, opts) {
  opts = opts || {};
  state.sel = id;
  if (id) { const n = byId.get(id); if (n && !state.domOn[n.domain]) { state.domOn[n.domain] = true; syncDomUi(); } if (n && n.kind === "agente" && !state.agentNodes) { state.agentNodes = true; $("#tAgentNodes").checked = true; } }
  if (state.local) { computeVisible(); reheat(.6); }
  renderDetail();
  dirty = true; kick();
  if (opts.focus) focusNode(id);
}
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-go]"); if (!b) return;
  const id = b.getAttribute("data-go"); showView("graph"); select(id, { focus: true });
});

/* ============ FILTROS / SIDEBAR ============ */
function buildSidebar() {
  const box = $("#domFilters");
  box.innerHTML = Object.keys(DOMAINS).map(k => {
    const cnt = NODES.filter(n => n.domain === k).length;
    return '<div class="row"><input type="checkbox" id="dom_' + k + '" checked data-dom="' + k + '"><label for="dom_' + k + '"><span class="dot" style="background:' + DOMAINS[k].color + ';margin-right:6px"></span>' + esc(DOMAINS[k].label) + '</label><span class="cnt">' + cnt + "</span></div>";
  }).join("");
  box.addEventListener("change", ev => { const k = ev.target.getAttribute("data-dom"); if (!k) return; state.domOn[k] = ev.target.checked; refresh(); });
  $("#legend").innerHTML =
    '<svg width="16" height="16"><circle cx="8" cy="8" r="5" fill="#9b9ba8"/></svg><span>Nota</span>' +
    '<svg width="16" height="16"><rect x="3" y="3" width="10" height="10" rx="2" fill="#9b9ba8"/></svg><span>Pasta</span>' +
    '<svg width="16" height="16"><circle cx="8" cy="8" r="6" fill="#9b9ba8" stroke="#e7e7ec" stroke-width="2" stroke-opacity=".55"/></svg><span>Domínio / raiz</span>' +
    '<svg width="16" height="16"><path d="M8 1 15 8 8 15 1 8Z" fill="#9b9ba8"/></svg><span>Agente (definido)</span>' +
    '<svg width="16" height="16"><circle cx="8" cy="8" r="5" fill="#9b9ba8" stroke="#f5b942" stroke-width="2"/></svg><span>Sensível</span>' +
    '<svg width="16" height="16"><circle cx="8" cy="8" r="5" fill="#9b9ba8" stroke="#f87171" stroke-width="2"/></svg><span>Confidencial</span>' +
    '<svg width="16" height="16"><line x1="1" y1="8" x2="15" y2="8" stroke="#60a5fa" stroke-dasharray="3 2" stroke-width="2"/></svg><span>Agente lê</span>' +
    '<svg width="16" height="16"><line x1="1" y1="8" x2="15" y2="8" stroke="#f5b942" stroke-dasharray="3 2" stroke-width="2"/></svg><span>Agente escreve</span>';
}
function syncDomUi() { Object.keys(state.domOn).forEach(k => { const e = $("#dom_" + k); if (e) e.checked = state.domOn[k]; }); }
function refresh(keepView) { computeVisible(); reheat(.6); dirty = true; kick(); if (!keepView) setTimeout(fit, 350); }
[["#tStruct", "struct"], ["#tRef", "ref"], ["#tAgent", "agent"], ["#tAgentNodes", "agentNodes"], ["#tLocal", "local"]].forEach(([s, k]) => $(s).addEventListener("change", e => { state[k] = e.target.checked; refresh(k === "local" ? false : true); }));
$("#depth").addEventListener("change", e => { state.depth = +e.target.value; refresh(); });
$("#labels").addEventListener("change", e => { state.labels = e.target.value; dirty = true; kick(); });
$("#fRep").addEventListener("input", e => { state.rep = +e.target.value; reheat(.5); });
$("#fLen").addEventListener("input", e => { state.len = +e.target.value; reheat(.5); });
$("#btnFit").onclick = fit; $("#btnReheat").onclick = () => reheat(1);
$("#sbToggle").onclick = () => { const s = $("#sidebar"); s.classList.toggle("collapsed"); $("#sbToggle").setAttribute("aria-expanded", String(!s.classList.contains("collapsed"))); };

/* ============ BUSCA ============ */
const STOP = new Set(["de", "do", "da", "dos", "das", "o", "a", "os", "as", "e", "que", "para", "com", "em", "no", "na", "um", "uma", "qual", "quais", "onde", "como", "sobre", "por", "se", "ao", "me", "meu", "minha"]);
function tokens(q) { return norm(q).split(/[^a-z0-9]+/).filter(t => t.length > 1 && !STOP.has(t)); }
function scoreNodes(q) {
  const tk = tokens(q); if (!tk.length) return [];
  return NODES.map(n => {
    const l = norm(n.label), p = norm(pathText(n)), o = norm(n.objective), m = n.kind + " " + n.domain + " " + n.status;
    let s = 0, hit = 0;
    tk.forEach(t => { let h = 0; if (l.includes(t)) { s += 5; h = 1; } if (p.includes(t)) { s += 2; h = 1; } if (o.includes(t)) { s += 1.2; h = 1; } if (norm(m).includes(t)) { s += .6; h = 1; } hit += h; });
    return { n, s: hit === tk.length ? s + 2 : s, hit };
  }).filter(x => x.hit > 0).sort((a, b) => b.s - a.s);
}
function doSearch(q) {
  const box = $("#qRes");
  if (!q.trim()) { state.search = null; state.matches = new Set(); box.innerHTML = ""; $("#qHint").textContent = "Enter abre o primeiro resultado. Esc ou Limpar apaga a busca."; dirty = true; kick(); return []; }
  const r = scoreNodes(q); state.search = q; state.matches = new Set(r.map(x => x.n.id));
  $("#qHint").textContent = r.length + " resultado(s).";
  box.innerHTML = r.slice(0, 8).map(x => '<button class="res" data-go="' + esc(x.n.id) + '"><span class="dot" style="background:' + DOMAINS[x.n.domain].color + '"></span>' + esc(x.n.label) + "</button>").join("");
  dirty = true; kick(); return r;
}
$("#q").addEventListener("input", e => doSearch(e.target.value));
$("#q").addEventListener("keydown", e => {
  if (e.key === "Enter") { const r = scoreNodes(e.target.value); if (r[0]) { showView("graph"); select(r[0].n.id, { focus: true }); } }
  if (e.key === "Escape") { e.target.value = ""; doSearch(""); }
});

/* ============ CATÁLOGO (TABELA) ============ */
const cols = [["label", "Item"], ["kind", "Tipo"], ["domain", "Domínio"], ["sens", "Sens."], ["status", "Status"], ["src", "Origem"], ["objective", "Objetivo"], ["deg", "Conexões"]];
const cs = { q: "", dom: "", kind: "", status: "", src: "", key: "domain", dir: 1 };
function buildCatalog() {
  $("#thead").innerHTML = cols.map(([k, l]) => '<th scope="col" data-sort="' + k + '" tabindex="0" aria-sort="none">' + l + "</th>").join("");
  $("#cDom").innerHTML = '<option value="">Todos os domínios</option>' + Object.keys(DOMAINS).map(k => '<option value="' + k + '">' + esc(DOMAINS[k].label) + "</option>").join("");
  const sts = [...new Set(NODES.map(n => n.status))].sort();
  $("#cStatus").innerHTML = '<option value="">Todos os status</option>' + sts.map(s => "<option>" + esc(s) + "</option>").join("");
  $("#thead").addEventListener("click", e => { const k = e.target.closest("th") && e.target.closest("th").getAttribute("data-sort"); if (!k) return; cs.dir = cs.key === k ? -cs.dir : 1; cs.key = k; renderTable(); });
  $("#thead").addEventListener("keydown", e => { if (e.key === "Enter") e.target.click(); });
  [["#cq", "q", "input"], ["#cDom", "dom", "change"], ["#cKind", "kind", "change"], ["#cStatus", "status", "change"], ["#cSrc", "src", "change"]].forEach(([s, k, ev]) => $(s).addEventListener(ev, e => { cs[k] = e.target.value; renderTable(); }));
  $("#tbody").addEventListener("click", e => { const tr = e.target.closest("tr"); if (tr) { showView("graph"); select(tr.getAttribute("data-id"), { focus: true }); } });
  $("#tbody").addEventListener("keydown", e => { if (e.key === "Enter") { const tr = e.target.closest("tr"); if (tr) tr.click(); } });
  renderTable();
}
function tableRows() {
  const tk = tokens(cs.q);
  let rows = NODES.filter(n => (!cs.dom || n.domain === cs.dom) && (!cs.kind || n.kind === cs.kind) && (!cs.status || n.status === cs.status) && (!cs.src || n.src === cs.src) &&
    (!tk.length || tk.every(t => norm(n.label + " " + n.objective + " " + pathText(n)).includes(t))));
  const dk = Object.keys(DOMAINS);
  rows.sort((a, b) => { const x = cs.key === "domain" ? dk.indexOf(a.domain) : a[cs.key], y = cs.key === "domain" ? dk.indexOf(b.domain) : b[cs.key]; return (x > y ? 1 : x < y ? -1 : 0) * cs.dir || a.label.localeCompare(b.label); });
  return rows;
}
function renderTable() {
  const rows = tableRows();
  $("#tbody").innerHTML = rows.map(n => '<tr tabindex="0" data-id="' + esc(n.id) + '"><td><span class="dot" style="background:' + DOMAINS[n.domain].color + ';margin-right:6px"></span>' + esc(n.label) + "</td><td>" + esc(n.kind) + "</td><td>" + esc(DOMAINS[n.domain].label) + "</td><td>" + esc(n.sens) + "</td><td>" + esc(n.status) + "</td><td>" + esc(n.src) + '</td><td class="obj">' + esc(n.objective) + "</td><td>" + n.deg + "</td></tr>").join("");
  $("#cCount").textContent = rows.length + " de " + NODES.length + " itens";
  document.querySelectorAll("#thead th").forEach(th => th.setAttribute("aria-sort", th.getAttribute("data-sort") === cs.key ? (cs.dir > 0 ? "ascending" : "descending") : "none"));
}
function download(name, text, mime) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
$("#btnCsv").onclick = () => {
  const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const head = ["id", "item", "tipo", "dominio", "caminho", "objetivo", "sensibilidade", "status", "origem", "referencia", "referenciado_por", "drive_url"];
  const lines = tableRows().map(n => { const R = rels.get(n.id); return [n.id, n.label, n.kind, DOMAINS[n.domain].label, pathText(n), n.objective, n.sens, n.status, n.src, R.refOut.map(x => byId.get(x.id).label).join(" | "), R.refIn.map(x => byId.get(x.id).label).join(" | "), driveUrl(n)].map(q).join(";"); });
  download("catalogo_2_cerebro.csv", "﻿" + head.join(";") + "\n" + lines.join("\n"), "text/csv;charset=utf-8");
};
$("#btnJson").onclick = async () => {
  const txt = JSON.stringify({ meta: DATA.meta, nodes: tableRows().map(n => ({ id: n.id, label: n.label, kind: n.kind, domain: n.domain, path: pathText(n), objective: n.objective, sens: n.sens, status: n.status, src: n.src })) }, null, 2);
  try { await navigator.clipboard.writeText(txt); $("#cCount").textContent = "JSON copiado."; } catch (e) { download("catalogo_2_cerebro.json", txt, "application/json"); }
};


/* ============ UTILIDADES DA INTERFACE ============ */
const toastEl = $("#toast"); let toastT = 0;
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove("on"), 2600); }
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    try { const a = document.createElement("textarea"); a.value = t; a.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(a); a.select(); const ok = document.execCommand("copy"); a.remove(); return ok; } catch (e2) { return false; }
  }
}
async function copyCmd(t) { toast((await copyText(t)) ? "Copiado. Cole no chat." : "Não consegui copiar. Texto: " + t); }

/* ============ TEMA ============ */
const THEME_LBL = { auto: "Tema: automático", light: "Tema: claro", dark: "Tema: escuro" };
function applyTheme() {
  const r = document.documentElement;
  if (settings.theme === "auto") r.removeAttribute("data-theme"); else r.setAttribute("data-theme", settings.theme);
  r.setAttribute("data-density", settings.density);
  if (settings.reduceMotion) r.setAttribute("data-motion", "reduce"); else r.removeAttribute("data-motion");
  $("#themeLbl").textContent = THEME_LBL[settings.theme];
  readTheme(); dirty = true; kick();
}
$("#themeBtn").onclick = () => { settings.theme = { auto: "light", light: "dark", dark: "auto" }[settings.theme]; saveSettings(); applyTheme(); if ($("#sTheme")) $("#sTheme").value = settings.theme; };

/* ============ NAVEGAÇÃO ============ */
const VIEWS = {
  tasks: ["Tarefas", "O que está em aberto em cada projeto, por fase. Clique no status para avançar: A fazer, Em andamento, Concluída."],
  graph: ["Grafo", "Veja como pastas, notas e agentes se conectam. Clique em um ponto para ler o objetivo e as ligações."],
  catalog: ["Catálogo", "Lista de tudo que existe no 2° Cérebro, com filtros. Clique em uma linha para abrir no grafo."],
  assistant: ["Assistente", "Pergunte sobre qualquer item ou tarefa. Sem chave, faz busca; com chave de API, responde em texto."],
  caixa: ["Visão CAIXA", "Espaço reservado para o futuro. Nenhum conteúdo corporativo entra neste arquivo."],
  settings: ["Configuração", "Chave de API da IA, privacidade e aparência. Tudo fica guardado só neste navegador."]
};
let fitted = false, curView = "tasks";
function showView(v) {
  if (!VIEWS[v]) v = "tasks";
  curView = v;
  $("#main").setAttribute("data-view", v);
  document.querySelectorAll("#nav button").forEach(b => { if (b.getAttribute("data-v") === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  $("#phTitle").textContent = VIEWS[v][0]; $("#phLede").textContent = VIEWS[v][1];
  document.title = VIEWS[v][0] + " · Mapa do 2° Cérebro";
  try { if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v); } catch (e) {}
  if (v === "graph") { resize(); if (!fitted && W > 0) { fitted = true; fit(); } dirty = true; kick(); }
}
$("#nav").addEventListener("click", e => { const b = e.target.closest("button[data-v]"); if (b) showView(b.getAttribute("data-v")); });
window.addEventListener("hashchange", () => { const v = location.hash.slice(1); if (VIEWS[v] && v !== curView) showView(v); });
$("#qCheckpoint").onclick = () => copyCmd(settings.cmdCheckpoint);
$("#qInbox").onclick = () => copyCmd(settings.cmdInbox);

/* ============ LIMPAR (busca do grafo, catálogo) ============ */
$("#qClear").onclick = () => { $("#q").value = ""; doSearch(""); $("#q").focus(); };
$("#cClear").onclick = () => {
  Object.assign(cs, { q: "", dom: "", kind: "", status: "", src: "" });
  ["#cq", "#cDom", "#cKind", "#cStatus", "#cSrc"].forEach(s => { $(s).value = ""; });
  renderTable();
};

/* ============ TAREFAS ============ */
const TASKS = TSK;
const PBY = new Map(TASKS.projects.map(p => [p.id, p]));
const SLBL = { todo: "A fazer", doing: "Em andamento", done: "Concluída" };
const NEXTS = { todo: "doing", doing: "done", done: "todo" };
const PRIO = ["", "alta", "média", "baixa"];
let tstate = { st: {}, custom: [] };
try { const j = JSON.parse(store.get(TKEY) || "null"); if (j && typeof j === "object") { tstate.st = j.st && typeof j.st === "object" ? j.st : {}; tstate.custom = Array.isArray(j.custom) ? j.custom : []; } } catch (e) {}
function saveTasks() { if (!store.set(TKEY, JSON.stringify(tstate))) toast("Não foi possível guardar neste navegador."); }
function allTasks() { return TASKS.tasks.concat(tstate.custom).map(t => Object.assign({}, t, { status: tstate.st[t.id] || t.status })); }
function phasesOf(p) { const ph = p.phases.slice(); tstate.custom.filter(t => t.project === p.id).forEach(t => { if (!ph.includes(t.phase)) ph.push(t.phase); }); return ph; }
const tf = { q: "", proj: "", stat: "", done: !!settings.showDone, view: settings.taskView };
const closedP = new Set();
function filterTasks() {
  const tk = tokens(tf.q);
  return allTasks().filter(t => {
    const p = PBY.get(t.project);
    if (tf.proj && t.project !== tf.proj) return false;
    if (tf.stat && t.status !== tf.stat) return false;
    if (!tf.done && !tf.stat && t.status === "done") return false;
    if (tk.length) { const h = norm(t.title + " " + t.phase + " " + (p ? p.name : "") + " " + t.src); if (!tk.every(x => h.includes(x))) return false; }
    return true;
  });
}
function scoreTasks(q) {
  const tk = tokens(q); if (!tk.length) return [];
  return allTasks().map(t => {
    const p = PBY.get(t.project) || { name: "" };
    const a = norm(t.title), b = norm(t.phase + " " + p.name);
    let s = 0, hit = 0; tk.forEach(x => { let h = 0; if (a.includes(x)) { s += 4; h = 1; } if (b.includes(x)) { s += 2; h = 1; } hit += h; });
    return { t, p, s: hit === tk.length ? s + 2 : s, hit };
  }).filter(x => x.hit > 0).sort((a, b) => b.s - a.s);
}
function pill(t) { return '<button class="pill" data-s="' + t.status + '" data-cycle="' + esc(t.id) + '" title="Clique para mudar o status">' + SLBL[t.status] + "</button>"; }
function srcChip(t) { return chip(t.src, t.src === "PENDENTE" ? "warn" : t.src === "CONFIRMADO" ? "ok" : ""); }
function goBtn(t) { return t.node && byId.has(t.node) ? '<button class="btn sm ghost" data-go="' + esc(t.node) + '" title="Abrir no grafo" aria-label="Abrir no grafo">↗</button>' : ""; }
function delBtn(t) { return t.custom ? '<button class="btn sm ghost" data-del="' + esc(t.id) + '" title="Remover tarefa" aria-label="Remover tarefa">✕</button>' : ""; }
function rowHtml(t) {
  return '<div class="trow ' + (t.status === "done" ? "done" : "") + '">' + pill(t) + '<span class="prio" data-p="' + t.p + '" title="Prioridade ' + PRIO[t.p] + '"></span><span class="ttl">' + esc(t.title) + (t.note ? '<div class="note2">' + esc(t.note) + "</div>" : "") + '</span><span class="meta">' + srcChip(t) + (t.custom ? chip("sua", "brand") : "") + goBtn(t) + delBtn(t) + "</span></div>";
}
function renderStats() {
  const all = allTasks(), open = all.filter(t => t.status !== "done"), doing = all.filter(t => t.status === "doing"), done = all.filter(t => t.status === "done");
  const ph = new Set(open.map(t => t.project + "|" + t.phase)), pj = new Set(open.map(t => t.project));
  const s = (n, l, hot) => '<div class="stat' + (hot ? " hot" : "") + '"><b>' + n + "</b><span>" + l + "</span></div>";
  $("#tStats").innerHTML = s(open.length, "Tarefas em aberto", true) + s(doing.length, "Em andamento") + s(ph.size, "Fases em aberto") + s(pj.size, "Projetos com pendências") + s(done.length, "Concluídas");
}
function renderByProject(list) {
  const all = allTasks(), filtering = !!(tf.q || tf.stat); let h = "";
  TASKS.projects.filter(p => !tf.proj || p.id === tf.proj).forEach(p => {
    const mine = list.filter(t => t.project === p.id), full = all.filter(t => t.project === p.id);
    if (filtering && !mine.length) return;
    const done = full.filter(t => t.status === "done").length, tot = full.length, pc = tot ? Math.round(done / tot * 100) : 0;
    h += '<details class="pcard" data-pid="' + esc(p.id) + '"' + (closedP.has(p.id) ? "" : " open") + '><summary><span class="caret">▸</span><span class="dot" style="background:' + esc(p.color) + '"></span><span class="name">' + esc(p.name) + "</span>" +
      chip(p.status, p.status === "ativo" ? "ok" : "") + chip(p.area) + (p.sens === "sensivel" ? chip("sensível", "warn") : "") +
      '<span class="prog"><span>' + done + "/" + tot + '</span><span class="bar"><i style="width:' + pc + '%"></i></span></span>' +
      (byId.has(p.node) ? '<button class="btn sm ghost" data-go="' + esc(p.node) + '" title="Abrir no grafo">↗</button>' : "") + '</summary><div class="pbody2">';
    if (p.note) h += '<div class="note2">' + esc(p.note) + "</div>";
    if (!tot) h += '<div class="empty" style="margin-top:12px">Sem fases cadastradas ainda. Use “+ Nova tarefa” para começar.</div>';
    else {
      let shown = 0;
      phasesOf(p).forEach(ph => {
        const m = mine.filter(t => t.phase === ph); if (!m.length) return; shown++;
        const f = full.filter(t => t.phase === ph), openN = f.filter(t => t.status !== "done").length;
        h += '<div class="phase' + (openN ? " open" : "") + '"><h3>' + esc(ph) + '<span class="n">' + (openN ? openN + " em aberto" : "concluída") + "</span></h3>" + m.map(rowHtml).join("") + "</div>";
      });
      if (!shown) h += '<div class="empty" style="margin-top:12px">Nenhuma fase em aberto. Marque “Mostrar concluídas” para rever o que já foi feito.</div>';
    }
    h += "</div></details>";
  });
  return h || '<div class="empty">Nada encontrado com esses filtros. Use Limpar para recomeçar.</div>';
}
function renderBoard(list) {
  const cols = ["todo", "doing"]; if (tf.done || tf.stat === "done") cols.push("done");
  let h = '<div class="board" style="grid-template-columns:repeat(' + cols.length + ',minmax(250px,1fr))">';
  cols.forEach(c => {
    const m = list.filter(t => t.status === c);
    h += '<div class="col" data-col="' + c + '"><h3>' + SLBL[c] + ' <span class="chip">' + m.length + "</span></h3>" +
      m.map(t => { const p = PBY.get(t.project) || { name: "", color: "#999" };
        return '<div class="kcard" draggable="true" data-id="' + esc(t.id) + '"><div class="ttl">' + esc(t.title) + '</div><div class="chips"><span class="chip"><span class="dot" style="background:' + esc(p.color) + ';margin-right:5px;width:8px;height:8px"></span>' + esc(p.name) + "</span>" + chip(t.phase) + srcChip(t) + "</div><div class=\"chips\">" + pill(t) + goBtn(t) + delBtn(t) + "</div></div>"; }).join("") +
      (m.length ? "" : '<div class="empty" style="padding:10px">Solte uma tarefa aqui</div>') + "</div>";
  });
  return h + "</div>";
}
function renderTable2(list) {
  if (!list.length) return '<div class="empty">Nada encontrado com esses filtros. Use Limpar para recomeçar.</div>';
  return '<table class="tbl"><thead><tr><th>Status</th><th>Tarefa</th><th>Projeto</th><th>Fase</th><th>Origem</th><th>Prio.</th><th></th></tr></thead><tbody>' +
    list.map(t => { const p = PBY.get(t.project) || { name: "", color: "#999" };
      return "<tr><td>" + pill(t) + "</td><td>" + esc(t.title) + '</td><td><span class="dot" style="background:' + esc(p.color) + ';margin-right:6px"></span>' + esc(p.name) + "</td><td>" + esc(t.phase) + "</td><td>" + srcChip(t) + "</td><td>" + PRIO[t.p] + "</td><td>" + goBtn(t) + delBtn(t) + "</td></tr>"; }).join("") + "</tbody></table>";
}
function renderTasks() {
  renderStats();
  const list = filterTasks().sort((a, b) => a.p - b.p);
  $("#tBody").innerHTML = tf.view === "board" ? renderBoard(list) : tf.view === "table" ? renderTable2(list) : renderByProject(list);
  document.querySelectorAll("[data-tv]").forEach(b => b.setAttribute("aria-selected", String(b.getAttribute("data-tv") === tf.view)));
  $("#tFoot").textContent = "Mudanças de status ficam só neste navegador. Para registrar no Drive, use “Copiar em Markdown” e cole no chat junto com o Checkpoint.";
}
function setStatus(id, s) {
  const c = tstate.custom.find(t => t.id === id);
  if (c) c.status = s; else tstate.st[id] = s;
  saveTasks(); renderTasks();
}
function tasksMd() {
  const open = allTasks().filter(t => t.status !== "done");
  let out = "# Tarefas em aberto — 2° Cérebro (" + new Date().toISOString().slice(0, 10) + ")\n";
  TASKS.projects.forEach(p => {
    const mine = open.filter(t => t.project === p.id); if (!mine.length) return;
    out += "\n## " + p.name + " (" + p.status + ")\n";
    phasesOf(p).forEach(ph => { const m = mine.filter(t => t.phase === ph); if (!m.length) return; out += "\n### " + ph + "\n"; m.forEach(t => { out += "- [ ] " + t.title + (t.status === "doing" ? " (em andamento)" : "") + " [" + t.src + "]\n"; }); });
  });
  return out;
}
function initTasksUI() {
  $("#tProj").innerHTML = '<option value="">Todos os projetos</option>' + TASKS.projects.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>").join("");
  $("#tDone").checked = tf.done;
  $("#tq").addEventListener("input", e => { tf.q = e.target.value; renderTasks(); });
  $("#tq").addEventListener("keydown", e => { if (e.key === "Escape") $("#tqClear").click(); });
  $("#tqClear").onclick = () => { tf.q = ""; tf.proj = ""; tf.stat = ""; $("#tq").value = ""; $("#tProj").value = ""; $("#tStat").value = ""; renderTasks(); $("#tq").focus(); };
  $("#tProj").onchange = e => { tf.proj = e.target.value; renderTasks(); };
  $("#tStat").onchange = e => { tf.stat = e.target.value; renderTasks(); };
  $("#tDone").onchange = e => { tf.done = e.target.checked; settings.showDone = tf.done; saveSettings(); renderTasks(); };
  document.querySelectorAll("[data-tv]").forEach(b => b.onclick = () => { tf.view = b.getAttribute("data-tv"); settings.taskView = tf.view; saveSettings(); renderTasks(); });
  $("#tCopy").onclick = async () => toast((await copyText(tasksMd())) ? "Tarefas copiadas em Markdown." : "Não consegui copiar.");
  const body = $("#tBody");
  body.addEventListener("click", e => {
    const c = e.target.closest("[data-cycle]"); if (c) { const id = c.getAttribute("data-cycle"), t = allTasks().find(x => x.id === id); if (t) setStatus(id, NEXTS[t.status]); e.preventDefault(); return; }
    const d = e.target.closest("[data-del]"); if (d) { const id = d.getAttribute("data-del"); tstate.custom = tstate.custom.filter(t => t.id !== id); delete tstate.st[id]; saveTasks(); renderTasks(); return; }
    if (e.target.closest("[data-go]")) e.preventDefault();
  });
  body.addEventListener("toggle", e => { const d = e.target; if (d.classList && d.classList.contains("pcard")) { const id = d.getAttribute("data-pid"); if (d.open) closedP.delete(id); else closedP.add(id); } }, true);
  body.addEventListener("dragstart", e => { const k = e.target.closest(".kcard"); if (k) { e.dataTransfer.setData("text/plain", k.getAttribute("data-id")); e.dataTransfer.effectAllowed = "move"; } });
  body.addEventListener("dragover", e => { const c = e.target.closest(".col"); if (c) { e.preventDefault(); c.classList.add("over"); } });
  body.addEventListener("dragleave", e => { const c = e.target.closest(".col"); if (c) c.classList.remove("over"); });
  body.addEventListener("drop", e => { const c = e.target.closest(".col"); if (!c) return; e.preventDefault(); c.classList.remove("over"); const id = e.dataTransfer.getData("text/plain"); if (id) setStatus(id, c.getAttribute("data-col")); });
  // nova tarefa
  const dlg = $("#dlgNew");
  const fillPhases = () => { const p = PBY.get($("#nProj").value); $("#phaseList").innerHTML = p ? phasesOf(p).map(x => '<option value="' + esc(x) + '">').join("") : ""; };
  $("#nProj").innerHTML = TASKS.projects.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>").join("");
  $("#nProj").onchange = fillPhases;
  $("#tNew").onclick = () => { $("#fNew").reset(); if (tf.proj) $("#nProj").value = tf.proj; fillPhases(); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", ""); $("#nTitle").focus(); };
  $("#nCancel").onclick = () => dlg.close();
  $("#fNew").addEventListener("submit", () => {
    const title = $("#nTitle").value.trim(); if (!title) return;
    tstate.custom.push({ id: "c" + Date.now().toString(36), project: $("#nProj").value, phase: $("#nPhase").value.trim() || "Geral", title, status: $("#nStat").value, src: "DECLARADO", p: 2, node: null, custom: true });
    saveTasks(); renderTasks(); toast("Tarefa adicionada.");
  });
  renderTasks();
}
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-task]"); if (!b) return;
  const t = allTasks().find(x => x.id === b.getAttribute("data-task")); if (!t) return;
  tf.q = t.title; tf.proj = ""; tf.stat = ""; tf.done = true; $("#tq").value = t.title; $("#tProj").value = ""; $("#tStat").value = ""; $("#tDone").checked = true;
  showView("tasks"); renderTasks();
});

/* ============ ASSISTENTE ============ */
const history = [];
const PROV = {
  anthropic: { model: "claude-sonnet-5-5", ph: "claude-sonnet-5-5" },
  openai: { model: "", ph: "nome do modelo, ex.: gpt-4.1-mini" },
  gemini: { model: "", ph: "nome do modelo, ex.: gemini-2.5-flash" },
  compat: { model: "", ph: "nome do modelo no servidor" }
};
const PROV_NAME = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Gemini", compat: "Compatível com OpenAI" };
function getContext(q, max) {
  max = max || AI_CONFIG.maxContextNodes;
  const ranked = scoreNodes(q).map(x => x.n).filter(n => n.sens !== "confidencial");
  const pick = [], seen = new Set();
  ranked.slice(0, max).forEach(n => { if (!seen.has(n.id)) { seen.add(n.id); pick.push(n); } });
  const ser = n => {
    const R = rels.get(n.id), conns = [];
    R.refOut.forEach(x => conns.push({ id: x.id, label: byId.get(x.id).label, rel: "referencia" }));
    R.refIn.forEach(x => conns.push({ id: x.id, label: byId.get(x.id).label, rel: "referenciado_por" }));
    R.agIn.forEach(x => conns.push({ id: x.id, label: byId.get(x.id).label, rel: x.labels.join("+") }));
    R.agOut.forEach(x => conns.push({ id: x.id, label: byId.get(x.id).label, rel: x.labels.join("+") }));
    return { id: n.id, label: n.label, kind: n.kind, domain: DOMAINS[n.domain].label, path: pathText(n),
      objective: n.sens === "sensivel" && !settings.sendSensitive ? "(sensível: omitido)" : n.objective, status: n.status, sens: n.sens,
      connections: conns.filter(c => byId.get(c.id).sens !== "confidencial").slice(0, 12) };
  };
  const tasks = scoreTasks(q).filter(x => x.p.sens !== "sensivel" || settings.sendSensitive).slice(0, 8).map(x => ({ id: x.t.id, title: x.t.title, project: x.p.name, phase: x.t.phase, status: x.t.status }));
  return { catalogVersion: DATA.meta.versao, nodes: pick.map(ser), tasks };
}
function systemPrompt() {
  return "Você é o assistente do 2° Cérebro do usuário (sistema pessoal de conhecimento em Markdown no Google Drive). Responda em português do Brasil, de forma curta e direta. Use SOMENTE o contexto enviado (itens do catálogo e tarefas). Não invente itens nem valores. Se faltar informação, diga o que falta. Responda APENAS com JSON válido no formato {\"answer\":\"texto\",\"nodeIds\":[\"ids do contexto\"],\"citations\":[{\"id\":\"id\",\"why\":\"motivo\"}]}.";
}
function parseAnswer(txt) {
  let t = String(txt || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { const i = t.indexOf("{"), j = t.lastIndexOf("}"); const d = JSON.parse(t.slice(i, j + 1)); return { answer: String(d.answer || ""), nodeIds: Array.isArray(d.nodeIds) ? d.nodeIds : [], citations: Array.isArray(d.citations) ? d.citations : [] }; }
  catch (e) { return { answer: t, nodeIds: [], citations: [] }; }
}
function okUrl(u) { return /^https:\/\//i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u); }
async function callProvider(question, ctx, signal) {
  const user = JSON.stringify({ question, history: history.slice(-8), context: ctx });
  const p = settings.provider, m = settings.model;
  if (!m) throw new Error("informe o modelo em Configuração");
  let url, headers, body, pick;
  if (p === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" };
    body = { model: m, max_tokens: 1024, system: systemPrompt(), messages: [{ role: "user", content: user }] };
    pick = d => (d.content || []).map(c => c.text || "").join("");
  } else if (p === "gemini") {
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(m) + ":generateContent";
    headers = { "content-type": "application/json", "x-goog-api-key": apiKey };
    body = { systemInstruction: { parts: [{ text: systemPrompt() }] }, contents: [{ role: "user", parts: [{ text: user }] }] };
    pick = d => (((d.candidates || [])[0] || {}).content || { parts: [] }).parts.map(x => x.text || "").join("");
  } else {
    if (p === "compat" && !okUrl(settings.customUrl)) throw new Error("URL base inválida (use https://)");
    url = p === "openai" ? "https://api.openai.com/v1/chat/completions" : settings.customUrl.replace(/\/+$/, "") + "/chat/completions";
    headers = { "content-type": "application/json", authorization: "Bearer " + apiKey };
    body = { model: m, messages: [{ role: "system", content: systemPrompt() }, { role: "user", content: user }] };
    pick = d => (((d.choices || [])[0] || {}).message || {}).content || "";
  }
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal });
  if (!res.ok) { let t = ""; try { t = (await res.text()).slice(0, 160); } catch (e) {} throw new Error("HTTP " + res.status + (t ? " — " + t : "")); }
  return parseAnswer(pick(await res.json()));
}
function aiMode() { if (AI_CONFIG.endpoint) return "endpoint"; if (apiKey && settings.direct) return "direct"; return "local"; }
async function askAI(question, test) {
  const mode = aiMode();
  if (mode === "local") return { local: true, results: scoreNodes(question).slice(0, 6), tasks: scoreTasks(question).slice(0, 5) };
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), AI_CONFIG.timeoutMs);
  try {
    const ctx = test ? { catalogVersion: DATA.meta.versao, nodes: [], tasks: [] } : getContext(question);
    let d;
    if (mode === "endpoint") {
      const res = await fetch(AI_CONFIG.endpoint, { method: AI_CONFIG.method, headers: AI_CONFIG.headers, body: JSON.stringify({ question, history: history.slice(-8), context: ctx }), signal: ctl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const j = await res.json(); d = { answer: String(j.answer || ""), nodeIds: Array.isArray(j.nodeIds) ? j.nodeIds : [], citations: j.citations || [] };
    } else d = await callProvider(question, ctx, ctl.signal);
    d.nodeIds = d.nodeIds.filter(id => byId.has(id)); d.local = false; return d;
  } finally { clearTimeout(t); }
}
function addMsg(cls, html) { const d = document.createElement("div"); d.className = "msg " + cls; d.innerHTML = html; $("#msgs").appendChild(d); $("#msgs").scrollTop = 1e9; return d; }
function cardsHtml(list) { return '<div class="cards">' + list.map(n => '<button class="card" data-go="' + esc(n.id) + '"><b>' + esc(n.label) + "</b><span>" + esc(DOMAINS[n.domain].label) + " · " + esc(n.status) + "</span></button>").join("") + "</div>"; }
function taskCardsHtml(list) { return '<div class="cards">' + list.map(x => '<button class="card" data-task="' + esc(x.t.id) + '"><b>' + esc(x.t.title) + "</b><span>Tarefa · " + esc(x.p.name) + " · " + esc(x.t.phase) + " · " + SLBL[x.t.status] + "</span></button>").join("") + "</div>"; }
function highlight(ids) { state.search = "ia"; state.matches = new Set(ids); dirty = true; kick(); }
function clearHighlight() { state.search = null; state.matches = new Set(); dirty = true; kick(); }
$("#chatForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const inp = $("#chatIn"), q = inp.value.trim(); if (!q) return;
  inp.value = ""; addMsg("me", esc(q)); history.push({ role: "user", text: q });
  const wait = addMsg("sys", "Procurando…");
  try {
    const r = await askAI(q);
    wait.remove();
    if (r.local) {
      if (!r.results.length && !r.tasks.length) addMsg("", "Não encontrei itens para essa busca. Tente outras palavras (nome do item, pasta, projeto ou tema).");
      else {
        let h = "Busca local por palavras-chave (sem IA).";
        if (r.results.length) h += " " + r.results.length + " item(ns) do catálogo:" + cardsHtml(r.results.map(x => x.n));
        if (r.tasks.length) h += '<div style="margin-top:8px">Tarefas relacionadas:</div>' + taskCardsHtml(r.tasks);
        addMsg("", h); if (r.results.length) highlight(r.results.map(x => x.n.id));
      }
      history.push({ role: "assistant", text: "busca local" });
    } else {
      const ns = r.nodeIds.map(id => byId.get(id));
      addMsg("", esc(r.answer || "(resposta vazia)") + (ns.length ? cardsHtml(ns) : "")); if (ns.length) highlight(r.nodeIds);
      history.push({ role: "assistant", text: r.answer });
    }
  } catch (err) { wait.remove(); addMsg("sys", "Falha ao consultar a IA (" + esc(err.name === "AbortError" ? "tempo esgotado" : (err.message || err)) + "). Confira Configuração."); }
});
$("#chatIn").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#chatForm").requestSubmit(); } if (e.key === "Escape") e.target.value = ""; });
$("#chatInClear").onclick = () => { $("#chatIn").value = ""; $("#chatIn").focus(); };
function welcome() { addMsg("sys", "Pergunte sobre qualquer item do catálogo ou tarefa. Sem IA, a busca é por palavras-chave e destaca os itens no grafo."); }
$("#chatClear").onclick = () => { $("#msgs").innerHTML = ""; history.length = 0; $("#chatIn").value = ""; clearHighlight(); welcome(); };
function aiState() {
  const m = aiMode();
  if (m === "endpoint") { let h = ""; try { h = new URL(AI_CONFIG.endpoint).host; } catch (e) {} return { ok: true, text: "IA ligada por servidor intermediário" + (h ? " (" + h + ")" : "") + "." }; }
  if (m === "direct") return { ok: true, text: "IA ligada: " + PROV_NAME[settings.provider] + (settings.model ? " · " + settings.model : "") + " (chamada direta)." };
  if (apiKey) return { ok: false, text: "Chave salva, mas a chamada direta está desligada. Ative em Configuração." };
  return { ok: false, text: "Sem IA conectada. Usando busca local. Informe a chave em Configuração." };
}
function aiStatus() {
  const s = aiState();
  $("#aiDot").style.background = s.ok ? "var(--ok)" : "var(--warn)"; $("#aiStatus").textContent = s.text;
  if ($("#sDot")) { $("#sDot").style.background = s.ok ? "var(--ok)" : "var(--warn)"; $("#sAiState").textContent = s.text; }
}
function buildChat() {
  aiStatus();
  $("#sug").innerHTML = ["pendências abertas", "tarefas em andamento", "segurança e permissões", "day trade", "agentes escrevem"].map(s => '<button class="btn sm" type="button" data-sug="' + esc(s) + '">' + esc(s) + "</button>").join("");
  $("#sug").addEventListener("click", e => { const s = e.target.getAttribute("data-sug"); if (s) { $("#chatIn").value = s; $("#chatForm").requestSubmit(); } });
  welcome();
}

/* ============ CONFIGURAÇÃO ============ */
function keyStateText() {
  if (!apiKey) return "Nenhuma chave.";
  const where = store.get(KKEY, true) ? "nesta aba" : store.get(KKEY, false) ? "neste navegador" : "só em memória";
  return "Chave salva (••••" + apiKey.slice(-4) + "), " + where + ".";
}
function persistKey() {
  store.del(KKEY);
  if (!apiKey) return;
  if (settings.keyStore === "session") store.set(KKEY, apiKey, true);
  else if (settings.keyStore === "local") store.set(KKEY, apiKey, false);
}
function renderSettings() {
  $("#sProv").value = settings.provider; $("#sModel").value = settings.model; $("#sModel").placeholder = PROV[settings.provider].ph;
  $("#sCustomBox").hidden = settings.provider !== "compat"; $("#sCustom").value = settings.customUrl;
  $("#sEndpoint").value = settings.endpoint; $("#sDirect").checked = settings.direct;
  document.querySelectorAll('input[name="kstore"]').forEach(r => { r.checked = r.value === settings.keyStore; });
  $("#sKeyState").textContent = keyStateText();
  $("#sSens").checked = settings.sendSensitive; $("#sCtx").value = settings.maxCtx; $("#sCtxV").textContent = settings.maxCtx;
  $("#sTheme").value = settings.theme; $("#sDensity").value = settings.density; $("#sLabels").value = settings.labels; $("#sMotion").checked = settings.reduceMotion;
  $("#sCmdCk").value = settings.cmdCheckpoint; $("#sCmdIn").value = settings.cmdInbox;
  $("#sAbout").innerHTML = [
    ["Catálogo", "v" + DATA.meta.versao + " · " + DATA.meta.geradoEm], ["Itens", NODES.length + " itens · " + edges.length + " ligações"],
    ["Tarefas", allTasks().length + " em " + TASKS.projects.length + " projetos"], ["Fonte oficial", esc(DATA.meta.fonteOficial || "Seus arquivos Markdown (este app só lê)")],
    ["Origem dos dados", esc(ORIGIN)],
    ["Pasta raiz", DATA.meta.rootUrl ? '<a class="drive" style="margin:0" target="_blank" rel="noopener" href="' + esc(DATA.meta.rootUrl) + '">Abrir ↗</a>' : "—"]
  ].map(([k, v]) => "<dt>" + k + "</dt><dd>" + v + "</dd>").join("");
  aiStatus();
}
function initSettings() {
  const sv = () => { saveSettings(); aiStatus(); };
  $("#sProv").onchange = e => {
    const old = settings.provider; settings.provider = e.target.value;
    if (!settings.model || settings.model === PROV[old].model) settings.model = PROV[settings.provider].model;
    sv(); renderSettings();
  };
  $("#sModel").onchange = e => { settings.model = e.target.value.trim(); sv(); };
  $("#sCustom").onchange = e => { const v = e.target.value.trim(); if (v && !okUrl(v)) { toast("Use um endereço https://"); e.target.value = settings.customUrl; return; } settings.customUrl = v; sv(); };
  $("#sEndpoint").onchange = e => { const v = e.target.value.trim(); if (v && !okUrl(v)) { toast("Use um endereço https://"); e.target.value = settings.endpoint; return; } settings.endpoint = v; AI_CONFIG.endpoint = v || null; sv(); toast(v ? "Servidor intermediário definido." : "Servidor removido."); };
  $("#sDirect").onchange = e => { settings.direct = e.target.checked; sv(); };
  $("#sKeyShow").onclick = () => { const k = $("#sKey"); const show = k.type === "password"; k.type = show ? "text" : "password"; $("#sKeyShow").textContent = show ? "Ocultar" : "Mostrar"; };
  $("#sKeySave").onclick = () => {
    const v = $("#sKey").value.trim();
    if (v.length < 8 || /\s/.test(v)) { toast("Chave inválida. Cole só a chave, sem espaços."); return; }
    apiKey = v; persistKey(); $("#sKey").value = ""; $("#sKey").type = "password"; $("#sKeyShow").textContent = "Mostrar";
    $("#sKeyState").textContent = keyStateText(); aiStatus();
    toast(settings.direct ? "Chave salva." : "Chave salva. Ative a chamada direta para usar.");
  };
  $("#sKeyDel").onclick = () => { apiKey = ""; store.del(KKEY); $("#sKey").value = ""; $("#sKeyState").textContent = keyStateText(); aiStatus(); toast("Chave removida."); };
  document.querySelectorAll('input[name="kstore"]').forEach(r => r.onchange = e => { settings.keyStore = e.target.value; saveSettings(); persistKey(); $("#sKeyState").textContent = keyStateText(); });
  $("#sTest").onclick = async () => {
    const el = $("#sTestRes");
    if (aiMode() === "local") { el.textContent = "Nada para testar: salve a chave e ative a chamada direta, ou informe um servidor."; return; }
    el.textContent = "Testando…";
    try { const t0 = performance.now(); await askAI("Teste de conexão: responda apenas OK.", true); el.textContent = "Conexão OK (" + Math.round(performance.now() - t0) + " ms)."; }
    catch (e) { el.textContent = "Falhou: " + (e.name === "AbortError" ? "tempo esgotado" : e.message); }
  };
  $("#sSens").onchange = e => { settings.sendSensitive = e.target.checked; saveSettings(); };
  $("#sCtx").oninput = e => { settings.maxCtx = +e.target.value; AI_CONFIG.maxContextNodes = settings.maxCtx; $("#sCtxV").textContent = settings.maxCtx; };
  $("#sCtx").onchange = saveSettings;
  $("#sTheme").onchange = e => { settings.theme = e.target.value; saveSettings(); applyTheme(); };
  $("#sDensity").onchange = e => { settings.density = e.target.value; saveSettings(); applyTheme(); };
  $("#sLabels").onchange = e => { settings.labels = e.target.value; state.labels = e.target.value; $("#labels").value = e.target.value; saveSettings(); dirty = true; kick(); };
  $("#sMotion").onchange = e => { settings.reduceMotion = e.target.checked; saveSettings(); applyTheme(); };
  $("#sCmdCk").onchange = e => { settings.cmdCheckpoint = e.target.value.trim() || DEFAULTS.cmdCheckpoint; saveSettings(); };
  $("#sCmdIn").onchange = e => { settings.cmdInbox = e.target.value.trim() || DEFAULTS.cmdInbox; saveSettings(); };
  $("#sExp").onclick = () => download("config_2_cerebro.json", JSON.stringify({ app: "2-cerebro", versao: 1, settings, tasks: tstate }, null, 2), "application/json");
  $("#sImp").onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const j = JSON.parse(rd.result);
        if (!j || j.app !== "2-cerebro") throw new Error("arquivo não reconhecido");
        Object.keys(DEFAULTS).forEach(k => { if (j.settings && typeof j.settings[k] === typeof DEFAULTS[k]) settings[k] = j.settings[k]; });
        if (j.tasks) { tstate.st = j.tasks.st || {}; tstate.custom = Array.isArray(j.tasks.custom) ? j.tasks.custom : []; }
        AI_CONFIG.endpoint = settings.endpoint || null; AI_CONFIG.maxContextNodes = settings.maxCtx;
        saveSettings(); saveTasks(); applyTheme(); renderSettings(); renderTasks(); toast("Configuração importada.");
      } catch (err) { toast("Não consegui importar: " + err.message); }
    };
    rd.readAsText(f); e.target.value = "";
  };
  $("#sResetTasks").onclick = () => { if (confirm("Voltar as tarefas ao padrão? Suas mudanças de status e tarefas criadas serão apagadas.")) { tstate = { st: {}, custom: [] }; saveTasks(); renderTasks(); renderSettings(); toast("Tarefas restauradas."); } };
  $("#sWipe").onclick = () => {
    if (!confirm("Apagar tudo deste navegador (chave, preferências e tarefas editadas)?")) return;
    store.del(KKEY); store.del(SKEY); store.del(TKEY);
    settings = Object.assign({}, DEFAULTS); apiKey = ""; tstate = { st: {}, custom: [] };
    AI_CONFIG.endpoint = null; AI_CONFIG.maxContextNodes = DEFAULTS.maxCtx; tf.done = false; $("#tDone").checked = false; tf.view = "project";
    applyTheme(); renderSettings(); renderTasks(); toast("Dados locais apagados.");
  };
  /* ---- Google Drive ---- */
  const gs = t => { $("#sGState").textContent = t; };
  $("#sClientId").value = settings.gClientId; $("#sFolder").value = settings.gFolder; $("#sIgnore").value = settings.gIgnore;
  $("#sClientId").onchange = e => { settings.gClientId = e.target.value.trim(); saveSettings(); };
  $("#sFolder").onchange = e => { settings.gFolder = e.target.value.trim(); saveSettings(); };
  $("#sIgnore").onchange = e => { settings.gIgnore = e.target.value.trim(); saveSettings(); };
  const gui = () => { $("#sGSync").disabled = !C2Drive.isConnected(); gs(C2Drive.isConnected() ? "Conectado. Pronto para sincronizar." : "Não conectado."); };
  $("#sGConnect").onclick = async () => { try { settings.gClientId = $("#sClientId").value.trim(); saveSettings(); gs("Abrindo login do Google…"); await C2Drive.connect(settings.gClientId); gui(); } catch (e) { gs("Erro: " + e.message); } };
  $("#sGOut").onclick = () => { C2Drive.disconnect(); gui(); };
  $("#sGSync").onclick = async () => {
    try {
      settings.gFolder = $("#sFolder").value.trim(); settings.gIgnore = $("#sIgnore").value.trim(); saveSettings();
      const cat = await C2Drive.sync(settings.gFolder, { ignore: settings.gIgnore.split(",").map(x => x.trim()).filter(Boolean), onProgress: gs });
      const cur = readImported() || {}; saveImported({ catalog: cat, tasks: cur.tasks || TSK }); gs("Pronto: " + cat.nodes.length + " itens. Recarregando…"); setTimeout(() => location.reload(), 500);
    } catch (e) { gs("Erro: " + e.message); gui(); }
  };
  gui();
  $("#sDataImp").onchange = async e => {
    const out = {}; let bad = false;
    for (const f of e.target.files) { try { const j = JSON.parse(await f.text()); if (j.nodes && j.domains) out.catalog = j; else if (j.projects && j.tasks) out.tasks = j; else bad = true; } catch (x) { bad = true; } }
    if (bad || !(out.catalog || out.tasks)) { toast("Arquivo inválido. Use catalog.json e tasks.json."); return; }
    const cur = readImported() || {}; saveImported({ catalog: out.catalog || cur.catalog || CAT, tasks: out.tasks || cur.tasks || TSK }); location.reload();
  };
  $("#sDataClear").onclick = () => { try { localStorage.removeItem(DKEY); } catch (x) {} location.reload(); };
  renderSettings();
}

/* ============ API PÚBLICA (para integrações) ============ */
window.C2Graph = {
  catalog: DATA,
  select: id => { showView("graph"); select(id, { focus: true }); },
  focus: focusNode,
  highlight: ids => highlight((ids || []).filter(id => byId.has(id))),
  clearHighlight,
  search: q => scoreNodes(q).map(x => ({ id: x.n.id, label: x.n.label, score: x.s })),
  tasks: () => allTasks(),
  getContext
};

/* ============ INICIALIZAÇÃO ============ */
$("#metaLine").textContent = "catálogo v" + DATA.meta.versao + " · " + DATA.meta.geradoEm;
$("#labels").value = settings.labels;
readTheme(); applyTheme(); buildSidebar(); buildCatalog(); buildChat(); renderDetail(); initTasksUI(); initSettings();
if (window.innerWidth > 1060) $("#sidebar").classList.remove("collapsed");
computeVisible();
for (let i = 0; i < 320; i++) tick();
alpha = reduceMotion ? 0 : .12; running = !reduceMotion;
window.addEventListener("resize", () => { if (curView === "graph") resize(); });
new ResizeObserver(() => { if (curView === "graph") resize(); }).observe($("#stage"));
showView(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : "tasks");

}
