#!/usr/bin/env python3
"""Valida data/catalog.json e data/tasks.json (campos e referências). Uso: python3 tools/validate.py [pasta=data] [--allow-private]
Falha (código 1) se houver erro. Sem dependências."""
import json, sys, os, re
d = next((x for x in sys.argv[1:] if not x.startswith("--")), "data")
errs = []
def load(n):
    try: return json.load(open(os.path.join(d, n), encoding="utf-8"))
    except Exception as e: errs.append(f"{n}: {e}"); return {}
c, t = load("catalog.json") if os.path.exists(os.path.join(d, "catalog.json")) else load("catalog.example.json"), None
t = load("tasks.json") if os.path.exists(os.path.join(d, "tasks.json")) else load("tasks.example.json")
for k in ("meta", "domains", "nodes", "links"):
    if k not in c: errs.append(f"catalog: falta '{k}'")
ids = {n.get("id") for n in c.get("nodes", [])}
for n in c.get("nodes", []):
    for k in ("id", "label", "kind", "domain", "status", "sens", "src"):
        if not n.get(k): errs.append(f"nó {n.get('id')}: falta '{k}'")
    if n.get("sens") not in ("interna", "sensivel", "confidencial"): errs.append(f"nó {n.get('id')}: sens inválida")
    if n.get("parent") and n["parent"] not in ids: errs.append(f"nó {n['id']}: parent inexistente")
    if n.get("domain") not in c.get("domains", {}): errs.append(f"nó {n['id']}: domínio inexistente")
    if n.get("sens") == "confidencial" and n.get("objective"): errs.append(f"nó {n['id']}: confidencial com descrição")
for l in c.get("links", []):
    if l[0] not in ids or l[1] not in ids: errs.append(f"ligação quebrada: {l}")
pid = {p.get("id") for p in t.get("projects", [])}
for p in t.get("projects", []):
    if not p.get("phases"): errs.append(f"projeto {p.get('id')}: sem fases")
tid = set()
for x in t.get("tasks", []):
    if x.get("id") in tid: errs.append(f"tarefa duplicada {x['id']}")
    tid.add(x.get("id"))
    if x.get("project") not in pid: errs.append(f"tarefa {x.get('id')}: projeto inexistente")
    if x.get("status") not in ("todo", "doing", "done"): errs.append(f"tarefa {x.get('id')}: status inválido")
    pr = next((p for p in t.get("projects", []) if p["id"] == x.get("project")), None)
    if pr and x.get("phase") not in pr["phases"]: errs.append(f"tarefa {x.get('id')}: fase inexistente")
    if x.get("node") and x["node"] not in ids: errs.append(f"tarefa {x['id']}: nó inexistente")
print("OK" if not errs else "\n".join(errs))
sys.exit(1 if errs else 0)
