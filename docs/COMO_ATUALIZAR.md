# Como atualizar os dados (sem editar o HTML)

1. **Notas → catálogo.** Aponte o conversor para qualquer pasta de Markdown (local, Drive sincronizado, Obsidian):
   `python3 tools/md2catalog.py "<pasta>" --mapping tools/mapping.json --out data/catalog.json`
2. **Frontmatter reconhecido** (nomes configuráveis em `mapping.json`): `status`, `sensibilidade`, `classificacao`, `objetivo`. Links `[[Nota]]` viram ligações. A pasta de primeiro nível vira o domínio.
3. **Tarefas.** Edite `data/tasks.json` (modelo em `examples/tasks.example.json`) ou mude o status no app; "Copiar em Markdown" gera o texto para colar no seu registro.
4. **Validar:** `python3 tools/validate.py data`.
5. **Sem servidor:** Configuração → "Importar catalog.json + tasks.json" (selecione os dois juntos). "Voltar aos arquivos data/" remove a importação.

## Usando uma IA para atualizar
Peça: "Siga o AGENTS.md: gere o catálogo da pasta X, valide e me diga o que mudou." Os comandos exatos estão no AGENTS.md.

## Outras fontes
Para Drive via login Google ou Notion, crie um novo conversor em `tools/` que produza o mesmo `catalog.json`. O app não muda.
