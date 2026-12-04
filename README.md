# 2° Cérebro

App web estático (HTML, CSS e JS, sem build) para visualizar uma base de notas em Markdown: **Tarefas** (quadro estilo Notion), **Mapa** (grafo), **Catálogo** (tabela com filtros), **Assistente** (busca local ou IA com a sua chave) e **Configuração**.

Os dados ficam fora do código, em `data/catalog.json` e `data/tasks.json`. Sem eles, o app abre com os dados fictícios de `examples/`.

## Começar
```bash
python3 -m http.server 8000     # na raiz do projeto
# abra http://localhost:8000/app/
```
Para usar as suas notas: `python3 tools/md2catalog.py "<sua pasta de .md>" --out data/catalog.json` (veja `AGENTS.md` e `docs/COMO_ATUALIZAR.md`).

## Google Drive
Configuração → Google Drive lê uma pasta de Markdown do seu Drive (somente leitura). Veja `docs/GOOGLE_DRIVE.md`.

## Privacidade
Tudo roda no seu navegador. A chave de IA é digitada na Configuração e não é gravada em arquivo. Itens confidenciais nunca são enviados à IA.

## Estrutura
`app/` aplicação · `data/` seus dados (ignorado pelo git) · `examples/` dados fictícios · `schema/` contrato · `tools/` conversor e validador · `tests/` testes · `docs/` guias.

## Licença
A definir pelo autor antes da publicação.
