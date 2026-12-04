# Integração com o Google Drive

O app lê uma pasta de notas Markdown do seu Drive (somente leitura) e monta o catálogo no navegador. O login usa Google Identity Services (token de acesso em memória; não é gravado). Cada pessoa usa o **próprio Client ID**, então o repositório público não carrega credencial nenhuma.

## 1. Criar o Client ID (uma vez, ~5 min)
1. Acesse console.cloud.google.com e crie um projeto (ex.: `2-cerebro`).
2. APIs e serviços → Biblioteca → ative **Google Drive API**.
3. Tela de consentimento OAuth (Google Auth Platform): tipo **Externo**, nome do app, e-mail de suporte. Em **Público**, deixe em **Teste** e adicione o seu e-mail como usuário de teste. Em **Acesso a dados**, adicione o escopo `.../auth/drive.readonly`.
4. Credenciais → Criar credenciais → **ID do cliente OAuth** → tipo **Aplicativo da Web**. Em **Origens JavaScript autorizadas** coloque `http://localhost:8000` e, depois de hospedar, a URL do site (ex.: `https://usuario.github.io`). Não precisa de URI de redirecionamento. Copie o Client ID (não é segredo).

## 2. Usar no app
Configuração → Google Drive: cole o Client ID e o link da pasta → **Conectar ao Google** → **Sincronizar catálogo**. O app lê as notas `.md` (frontmatter e `[[links]]`), gera o catálogo e recarrega. As tarefas atuais são mantidas. Para voltar aos arquivos, use "Voltar aos arquivos data/".

Em modo Teste o Google mostra "app não verificado": Avançado → continuar. É esperado.

## 3. Limites e cuidados
- `drive.readonly` é escopo restrito. Em modo Teste funciona para até 100 usuários de teste. Para abrir ao público, o Google exige verificação do app (inclui avaliação de segurança). Alternativa planejada: escopo `drive.file` com o seletor de arquivos (Picker), sem verificação.
- Só arquivos `.md` são lidos (Google Docs não). Limite de 800 notas por sincronização; para bases maiores, sincronize uma subpasta.
- Itens com `sensibilidade: confidencial` entram no catálogo sem descrição e nunca vão para a IA.
- O token vale cerca de 1 hora; depois é só conectar de novo.
- A origem do site precisa estar na lista do passo 1 (abrir via `file://` não funciona para o login).
