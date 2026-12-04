#!/usr/bin/env python3
"""Converte uma pasta de Markdown em data/catalog.json (frontmatter + [[links]]).
Uso: python3 tools/md2catalog.py <pasta> [--mapping tools/mapping.json] [--out data/catalog.json]
Só biblioteca padrão. Nada é enviado para fora: roda local."""
import argparse, json, os, re, sys, unicodedata, datetime

PALETTE = ["#f5b942", "#f472b6", "#f87171", "#4ade80", "#60a5fa", "#c084fc", "#18a4d6", "#94a3b8"]
SENS_OK = {"interna", "sensivel", "confidencial"}

def norm(s):
    return unicodedata.normalize("NFD", str(s)).encode("ascii", "ignore").decode().lower().strip()

def slug(s):
    return re.sub(r"[^a-z0-9]+", "_", norm(s)).strip("_") or "item"

def frontmatter(text):
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text, re.S)
    fm, body = {}, text
    if m:
        body = text[m.end():]
        for line in m.group(1).splitlines():
            k, sep, v = line.partition(":")
            if sep and not line.startswith((" ", "-")):
                fm[norm(k)] = v.strip().strip("\"'")
    return fm, body

def first_para(body, limit=240):
    for p in re.split(r"\n\s*\n", body):
        p = p.strip()
        if p and not p.startswith(("#", "|", "```", "---", ">")):
            p = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", lambda m: m.group(2) or m.group(1), p)
            return re.sub(r"\s+", " ", p)[:limit]
    return ""

def pick(fm, names):
    for n in names:
        if norm(n) in fm and fm[norm(n)]:
            return fm[norm(n)]
    return None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root"); ap.add_argument("--mapping"); ap.add_argument("--out", default="data/catalog.json")
    a = ap.parse_args()
    cfg = json.load(open(a.mapping, encoding="utf-8")) if a.mapping else {}
    fields = {"status": ["status"], "sens": ["sensibilidade", "sens"], "src": ["classificacao", "src"],
              "objective": ["objetivo", "objective", "description"]}
    fields.update(cfg.get("fields", {}))
    dflt = {"status": "ativo", "sens": "interna", "src": "inferido"}; dflt.update(cfg.get("defaults", {}))
    vmap = {k: {norm(x): y for x, y in v.items()} for k, v in cfg.get("values", {}).items()}
    ignore = {norm(x) for x in cfg.get("ignore", [])} | {".git", ".obsidian", "node_modules"}
    root = os.path.abspath(a.root)
    nodes, ids, stems, pend = [], set(), {}, []
    domains = {"root": {"label": cfg.get("rootLabel", "Raiz"), "color": "#a78bfa"}}

    def uid(rel):
        b = slug(rel); i, n = b, 2
        while i in ids: i, n = f"{b}_{n}", n + 1
        ids.add(i); return i

    def val(k, fm):
        v = pick(fm, fields[k])
        if v is None: return dflt[k]
        v = vmap.get(k, {}).get(norm(v), norm(v))
        if k == "sens" and v not in SENS_OK: return "sensivel"   # valor desconhecido: o mais cauteloso
        return v

    rid = uid("root")
    nodes.append({"id": rid, "label": cfg.get("rootLabel", os.path.basename(root)), "kind": "raiz", "domain": "root", "parent": None,
                  "status": "ativo", "sens": "interna", "src": "listado", "objective": ""})
    dirid = {"": rid}
    for cur, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if norm(d) not in ignore and not d.startswith("."))
        rel = os.path.relpath(cur, root); rel = "" if rel == "." else rel
        top = rel.split(os.sep)[0] if rel else ""
        if rel:
            i = uid(rel); dirid[rel] = i
            if rel not in dirid or True:
                if top not in domains:
                    c = cfg.get("domains", {}).get(top, {})
                    domains[top] = {"label": c.get("label", top), "color": c.get("color", PALETTE[(len(domains) - 1) % len(PALETTE)])}
            par = dirid[os.path.dirname(rel)]
            nodes.append({"id": i, "label": os.path.basename(rel), "kind": "dominio" if os.sep not in rel else "pasta",
                          "domain": top, "parent": par, "status": "ativo", "sens": "interna", "src": "listado", "objective": ""})
        for f in sorted(files):
            if not f.lower().endswith(".md"): continue
            p = os.path.join(cur, f); r = os.path.join(rel, f)
            fm, body = frontmatter(open(p, encoding="utf-8", errors="replace").read())
            i = uid(r); st = os.path.splitext(f)[0]
            stems.setdefault(norm(st), i)
            sens = val("sens", fm)
            obj = "" if sens == "confidencial" else (pick(fm, fields["objective"]) or first_para(body))
            nodes.append({"id": i, "label": st, "kind": "nota", "domain": top or "root", "parent": dirid[rel], "status": val("status", fm),
                          "sens": sens, "src": val("src", fm), "objective": obj})
            for t in re.findall(r"\[\[([^\]|#]+)", body): pend.append((i, norm(t)))
    links = [[n["parent"], n["id"]] for n in nodes if n["parent"]]
    seen = set((x, y) for x, y in links)
    for s, t in pend:
        d = stems.get(t)
        if d and d != s and (s, d) not in seen: links.append([s, d]); seen.add((s, d))
    meta = {"nome": cfg.get("nome", "2° Cérebro — Catálogo"), "versao": cfg.get("versao", "1.0"),
            "geradoEm": datetime.date.today().isoformat(), "fonte": f"md2catalog sobre {os.path.basename(root)}",
            "nota": "Gerado automaticamente. Itens confidenciais saem sem descrição."}
    if cfg.get("rootUrl"): meta["rootUrl"] = cfg["rootUrl"]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    json.dump({"meta": meta, "domains": domains, "nodes": nodes, "links": links, "issues": []}, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"{len(nodes)} itens, {len(links)} ligações -> {a.out}")

if __name__ == "__main__":
    sys.exit(main())
