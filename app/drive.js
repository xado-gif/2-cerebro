/* Integração com o Google Drive (somente leitura), 100% no navegador.
   - Login: Google Identity Services (token de acesso em memória; nunca gravado).
   - Leitura: Drive API v3, escopo drive.readonly. Os dados lidos ficam só neste navegador.
   - Resultado: um catalog.json no mesmo formato do tools/md2catalog.py. */
(function () {
  const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
  const API = "https://www.googleapis.com/drive/v3/files";
  const PALETTE = ["#f5b942", "#f472b6", "#f87171", "#4ade80", "#60a5fa", "#c084fc", "#18a4d6", "#94a3b8"];
  const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const slug = s => norm(s).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "item";
  let token = null;

  function loadGIS() {
    return new Promise((res, rej) => {
      if (window.google && google.accounts && google.accounts.oauth2) return res();
      const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = () => res(); s.onerror = () => rej(new Error("Não consegui carregar o login do Google (rede ou bloqueador)."));
      document.head.appendChild(s);
    });
  }
  async function connect(clientId) {
    if (!clientId) throw new Error("Informe o Client ID do Google.");
    await loadGIS();
    return new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: r => { if (r && r.access_token) { token = r.access_token; res(true); } else rej(new Error((r && r.error) || "Login cancelado.")); },
        error_callback: e => rej(new Error((e && e.type) || "Login cancelado."))
      });
      tc.requestAccessToken({ prompt: token ? "" : "consent" });
    });
  }
  const isConnected = () => !!token;
  const disconnect = () => { const t = token; token = null; try { if (t && window.google) google.accounts.oauth2.revoke(t, () => {}); } catch (e) {} };

  async function gget(url, asText) {
    const r = await fetch(url, { headers: { Authorization: "Bearer " + token } });
    if (r.status === 401) { token = null; throw new Error("Sessão do Google expirou. Conecte de novo."); }
    if (!r.ok) throw new Error("Drive respondeu " + r.status + (r.status === 404 ? " (pasta não encontrada ou sem permissão)" : ""));
    return asText ? r.text() : r.json();
  }
  function folderId(v) { const m = String(v || "").match(/folders\/([\w-]+)/) || String(v || "").match(/^([\w-]{15,})$/); return m ? m[1] : null; }
  async function list(id) {
    let out = [], pt = "";
    do {
      const q = encodeURIComponent("'" + id + "' in parents and trashed=false");
      const j = await gget(API + "?q=" + q + "&fields=nextPageToken,files(id,name,mimeType)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true" + (pt ? "&pageToken=" + pt : ""));
      out = out.concat(j.files || []); pt = j.nextPageToken || "";
    } while (pt);
    return out.sort((a, b) => a.name.localeCompare(b.name, "pt"));
  }
  function frontmatter(t) {
    const m = t.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/); const fm = {}; let body = t;
    if (m) { body = t.slice(m[0].length); m[1].split("\n").forEach(l => { const i = l.indexOf(":"); if (i > 0 && !/^[\s-]/.test(l)) fm[norm(l.slice(0, i))] = l.slice(i + 1).trim().replace(/^["']|["']$/g, ""); }); }
    return { fm, body };
  }
  function firstPara(b) {
    for (let p of b.split(/\n\s*\n/)) { p = p.trim(); if (p && !/^(#|\||```|---|>)/.test(p)) return p.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (x, a, c) => c || a).replace(/\s+/g, " ").slice(0, 240); }
    return "";
  }
  const pick = (fm, names) => { for (const n of names) if (fm[norm(n)]) return fm[norm(n)]; return null; };
  const F = { status: ["status"], sens: ["sensibilidade", "sens"], src: ["classificacao", "src"], objective: ["objetivo", "objective", "description"] };
  const D = { status: "ativo", sens: "interna", src: "inferido" };
  const VAL = (k, fm) => { let v = pick(fm, F[k]); if (v == null) return D[k]; v = norm(v); if (k === "sens") { if (v === "sensivel" || v === "privado") return v === "privado" ? "confidencial" : "sensivel"; if (!["interna", "confidencial"].includes(v)) return "sensivel"; } return v; };

  /* opts: { ignore:[nomes], rootLabel, onProgress(msg), maxFiles } */
  async function sync(folder, opts) {
    opts = opts || {}; const rid = folderId(folder); if (!rid) throw new Error("Cole o link ou o ID da pasta do Drive.");
    if (!token) throw new Error("Conecte ao Google primeiro.");
    const ignore = new Set((opts.ignore || []).map(norm)); const prog = opts.onProgress || (() => {}); const maxFiles = opts.maxFiles || 800;
    const ids = new Set(), nodes = [], stems = {}, texts = [], domains = { root: { label: opts.rootLabel || "Raiz", color: "#a78bfa" } };
    const uid = rel => { const b = slug(rel); let i = b, n = 2; while (ids.has(i)) i = b + "_" + n++; ids.add(i); return i; };
    const rootNode = uid("root");
    nodes.push({ id: rootNode, label: opts.rootLabel || "Início", kind: "raiz", domain: "root", parent: null, drive: rid, status: "ativo", sens: "interna", src: "listado", objective: "" });
    const mdFiles = [];
    async function walk(id, rel, parent, top) {
      const items = await list(id); prog("Lendo estrutura… " + nodes.length + " itens");
      for (const it of items) {
        if (it.mimeType === "application/vnd.google-apps.folder") {
          if (ignore.has(norm(it.name)) || it.name.startsWith(".")) continue;
          const r = rel ? rel + "/" + it.name : it.name, t = top || it.name, i = uid(r);
          if (!domains[t]) domains[t] = { label: t, color: PALETTE[(Object.keys(domains).length - 1) % PALETTE.length] };
          nodes.push({ id: i, label: it.name, kind: top ? "pasta" : "dominio", domain: t, parent, drive: it.id, status: "ativo", sens: "interna", src: "listado", objective: "" });
          await walk(it.id, r, i, t);
        } else if (/\.md$/i.test(it.name)) { mdFiles.push({ it, rel, parent, top }); }
      }
    }
    await walk(rid, "", rootNode, "");
    if (mdFiles.length > maxFiles) throw new Error("Pasta com " + mdFiles.length + " arquivos .md; limite " + maxFiles + ". Escolha uma subpasta.");
    let done = 0, k = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (k < mdFiles.length) {
        const f = mdFiles[k++]; let txt = "";
        try { txt = await gget(API + "/" + f.it.id + "?alt=media&supportsAllDrives=true", true); } catch (e) { if (/expirou/.test(e.message)) throw e; }
        f.txt = txt; done++; if (done % 10 === 0) prog("Lendo notas… " + done + "/" + mdFiles.length);
      }
    }));
    const pend = [];
    for (const f of mdFiles) {
      const { fm, body } = frontmatter(f.txt || ""); const st = f.it.name.replace(/\.md$/i, ""); const i = uid((f.rel ? f.rel + "/" : "") + f.it.name);
      stems[norm(st)] = stems[norm(st)] || i; const sens = VAL("sens", fm);
      nodes.push({ id: i, label: st, kind: "nota", domain: f.top || "root", parent: f.parent, drive: f.it.id, status: VAL("status", fm), sens, src: VAL("src", fm), objective: sens === "confidencial" ? "" : (pick(fm, F.objective) || firstPara(body)) });
      (body.match(/\[\[([^\]|#]+)/g) || []).forEach(m => pend.push([i, norm(m.slice(2))]));
    }
    const links = nodes.filter(n => n.parent).map(n => [n.parent, n.id]); const seen = new Set(links.map(l => l.join(">")));
    pend.forEach(([s, t]) => { const d = stems[t]; if (d && d !== s && !seen.has(s + ">" + d)) { links.push([s, d]); seen.add(s + ">" + d); } });
    return { meta: { nome: "Catálogo do Drive", versao: "drive-" + new Date().toISOString().slice(0, 10), geradoEm: new Date().toISOString().slice(0, 10), fonte: "Google Drive (leitura direta)", nota: "Gerado no navegador. Itens confidenciais saem sem descrição.", rootUrl: "https://drive.google.com/drive/folders/" + rid, fonteOficial: "Google Drive (este app só lê)" }, domains, nodes, links, issues: [] };
  }
  window.C2Drive = { connect, disconnect, isConnected, sync, folderId };
})();
