# Publicação automática das funções do Supabase

Com isto ligado, ninguém precisa de computador nem PowerShell para publicar
as funções (`whatsapp-webhook`, `whatsapp-lembrete` etc.): toda vez que
código novo entra na `main` mexendo em `supabase/functions/`, o GitHub
publica todas as funções sozinho no Supabase.

## O passo único do Geovani (uma vez só, dá para fazer pelo celular)

1. Abra https://supabase.com/dashboard/account/tokens e crie um token
   (nome sugerido: `github-actions`). Copie o token que aparecer.
2. Abra o repositório no GitHub:
   **Settings → Secrets and variables → Actions → New repository secret**.
3. Nome: `SUPABASE_ACCESS_TOKEN` — cole o token no valor e salve.
4. (Opcional) Crie também `SUPABASE_PROJECT_ID` com o valor
   `ooqnhxemmissjphqpvbx`. Se não criar, o robô já usa esse projeto.

**Nunca cole o token no chat** — ele vai direto do Supabase para o cofre
do GitHub. Se um dia vazar, apague o token na página do passo 1 e crie outro.

## Como conferir se funcionou

- No GitHub, aba **Actions → Publicar funções do Supabase**: cada
  publicação aparece ali, verde quando dá certo.
- Para publicar na mão (sem mudar código): Actions → Publicar funções do
  Supabase → **Run workflow**.
- Se ficar vermelho com "Falta o secret SUPABASE_ACCESS_TOKEN", é o passo
  único acima que ainda não foi feito.
