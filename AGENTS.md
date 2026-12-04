# AGENTS.md — instruções para IA neste repositório

Projeto: **2° Cérebro**, um app web estático que mostra, a partir de arquivos JSON, o mapa, o catálogo, as tarefas e um assistente de busca sobre uma base pessoal de notas em Markdown. O app só lê; não escreve no Drive nem em nenhuma fonte.

## Regras que não podem ser quebradas
1. Nunca commitar dados reais, chaves de API, tokens, e-mails, telefones, IDs de pastas/arquivos do Drive ou nomes de notas pessoais. `data/` é ignorado pelo git; só `examples/` (fictício) é versionado.
2. Itens `confidencial` saem sem descrição (`objective` vazio) e nunca vão no contexto da IA. Itens `sensivel` só entram com a opção ligada na Configuração.
3. A chave de API nunca fica em arquivo: só digitada na Configuração (sessionStorage por padrão).
4. Não editar `app/app.js` para atualizar conteúdo. Conteúdo = `data/catalog.json` + `data/tasks.json`.
5. Antes de qualquer commit: `python3 tools/validate.py examples` e a busca de dados pessoais abaixo devem passar.

## Comandos
```bash
# 1) Gerar o catálogo a partir de uma pasta de Markdown (local, sincronizada do Drive ou Obsidian)
cp tools/mapping.example.json tools/mapping.json        # ajuste pastas/campos (mapping.json é ignorado pelo git)
python3 tools/md2catalog.py "/caminho/da/pasta" --mapping tools/mapping.json --out data/catalog.json

# 2) Tarefas: copie o exemplo e edite
cp examples/tasks.example.json data/tasks.json

# 3) Validar campos e referências
python3 tools/validate.py data

# 4) Rodar o app
python3 -m http.server 8000      # abrir http://localhost:8000/app/

# 5) Testes (precisa de node + playwright)
node tests/test.js

# 6) Busca de dados pessoais antes de publicar (deve não retornar nada)
grep -rniE "@gmail|@hotmail|drive\.google\.com/(drive|file)|sk-[a-z0-9]{8,}|\b[0-9]{2}9?[0-9]{8}\b" --exclude-dir=.git --exclude-dir=data --exclude-dir=node_modules .
```

## Contrato dos dados
Schemas em `schema/`. Resumo:
- `catalog.json`: `meta`, `domains{id:{label,color}}`, `nodes[]` (`id,label,kind,domain,parent,status,sens,src,objective`, `drive` opcional), `links[[a,b,rótulo?]]`, `issues[]`.
- `kind`: raiz | dominio | pasta | nota | arquivo | agente. `sens`: interna | sensivel | confidencial. `src`: lido | inferido | listado | bloqueado.
- `tasks.json`: `projects[]` (`id,name,status,phases[]`) e `tasks[]` (`id,project,phase,title,status todo|doing|done,src,p 1-3,node?`).
- Classificação de tarefas: CONFIRMADO, DECLARADO, ESTIMADO, HIPÓTESE, PENDENTE, OBSOLETO.

## Como atualizar sem mexer no código
Rode o passo 1 (e 2 se mudou tarefas), valide, recarregue a página. Alternativa sem servidor: Configuração → Importar catalog.json + tasks.json.

## Google Drive
`app/drive.js` lê uma pasta do Drive (drive.readonly, token só em memória) e gera o mesmo `catalog.json` no navegador. Guia: `docs/GOOGLE_DRIVE.md`. Nunca colocar Client ID, token ou ID de pasta real no repositório; o Client ID é digitado na Configuração. Ao mudar `drive.js`, manter a paridade com `tools/md2catalog.py` (mesmos campos e regras de sensibilidade) e rodar `node tests/test.js`.

## Convenções
- Português do Brasil, datas ISO (AAAA-MM-DD), arquivos novos em vez de edição destrutiva quando a fonte for versionada por nome.
- Mudanças de comportamento do app: ajustar `tests/test.js` no mesmo commit.
- Leitura de outras fontes (Notion, Drive via login Google): criar um novo conversor em `tools/` que gere o mesmo `catalog.json`; não alterar o formato.
