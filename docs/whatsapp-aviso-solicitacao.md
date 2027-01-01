# Aviso no WhatsApp de solicitação nova / lista de espera

Quando o paciente solicita horário pelo site, a fisioterapeuta dele
recebe um WhatsApp do número da clínica. Quando alguém entra na lista
de espera (sem login), quem recebe são os números da equipe
(`WHATSAPP_NUMEROS_EQUIPE`). Atraso máximo: ~1 minuto.

Como funciona, sem segredo no navegador: o site continua gravando a
solicitação/lista direto no Supabase, como hoje. Um gatilho no banco
coloca o aviso numa fila (`whatsapp_avisos_solicitacao`) e a Edge
Function `whatsapp-aviso-solicitacao`, chamada pelo relógio (cron) a
cada minuto, envia. Um aviso por solicitação/lista — rodar de novo
não duplica, e quem já recebeu não recebe de novo numa nova tentativa.

Quem recebe a solicitação: a fisioterapeuta do cadastro do paciente
(`pacientes.fisioterapeuta_id` → telefone em `perfis`). Se a
solicitação estiver sem paciente vinculado ou a fisio estiver sem
telefone no perfil, o aviso cai para os números da equipe, para o
pedido não ficar sem dono.

Texto livre primeiro (só passa se a pessoa escreveu para o número da
clínica nas últimas 24h); janela fechada (erro 131047 da Meta) usa o
modelo utilidade abaixo. Modo de teste continua valendo: enquanto
`WHATSAPP_MODO_TESTE` não for `false`, só recebe quem estiver em
`WHATSAPP_NUMEROS_TESTE`.

## Modelo da Meta (criar em paralelo, antes de ligar)

Meta → WhatsApp → Modelos de mensagem → Criar modelo:

- **Nome:** `aviso_solicitacao_equipe`
- **Categoria:** Utilidade
- **Idioma:** Português (BR) — `pt_BR`
- **Cabeçalho, rodapé e botões:** nenhum
- **Corpo (texto exato):**

```text
Olá, {{1}}! Nova {{2}} na Viver Melhor: {{3}} Veja na tela WhatsApp do site para responder.
```

Parâmetros (a função preenche sozinha, nesta ordem):

| Parâmetro | O que é | Exemplo solicitação | Exemplo lista de espera |
|---|---|---|---|
| `{{1}}` | Primeiro nome de quem recebe | `Debora` | `equipe` |
| `{{2}}` | Tipo do aviso | `solicitação de agendamento` | `entrada na lista de espera` |
| `{{3}}` | Resumo de uma linha | `Maria Silva pediu sessão em 05/01 às 14:00 (clínica). WhatsApp do paciente: (35) 9 9999-9999.` | `João Santos entrou na lista de espera. WhatsApp: (35) 9 8888-8888. Prefere: manhã. Procura: dor no joelho.` |

Exemplos para colar nos campos de exemplo da Meta (ela pede um
exemplo por parâmetro): `Debora`, `solicitação de agendamento` e
`Maria Silva pediu sessão em 05/01 às 14:00 (clínica). WhatsApp do paciente: (35) 9 9999-9999.`

Como a mensagem chega (exemplo solicitação):

> Olá, Debora! Nova solicitação de agendamento na Viver Melhor:
> Maria Silva pediu sessão em 05/01 às 14:00 (clínica). WhatsApp do
> paciente: (35) 9 9999-9999. Veja na tela WhatsApp do site para
> responder.

Aguardar o modelo ficar **Aprovado/Ativo** antes do passo 5. Se ligar
antes, aviso com janela fechada falha, tenta de novo com espera
crescente (até 8 tentativas em ~2h) e depois para; nesse caso,
reenfileirar com o SQL comentado no fim de
`supabase/sql/whatsapp_aviso_solicitacao.sql`.

## Passo a passo (ordem importa)

### 1. Modelo na Meta

Criar `aviso_solicitacao_equipe` como acima e aguardar aprovação.

### 2. Segredo novo no Supabase

Supabase → projeto → Edge Functions → Secrets → criar:

| Nome | Valor |
|---|---|
| `WHATSAPP_AVISO_SECRET` | Frase longa inventada por você (o mesmo valor vai no passo 4) |

Os outros (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
`WHATSAPP_NUMEROS_EQUIPE`, `WHATSAPP_MODO_TESTE`,
`WHATSAPP_NUMEROS_TESTE`) já existem dos passos anteriores —
conferir só se `WHATSAPP_NUMEROS_EQUIPE` tem os números certos
(formato `55359XXXXXXXX`, separados por vírgula). Nenhum valor vai
pelo chat.

### 3. Merge + publicar a função

Depois do "pode subir" e do merge na `main`: se a publicação
automática das funções já estiver ativa, ela publica sozinha. Senão,
no PC, na pasta do projeto, depois do `git pull`:

```bash
npx supabase functions deploy whatsapp-aviso-solicitacao --no-verify-jwt
```

`--no-verify-jwt` porque quem chama é o relógio, não um usuário
logado; a proteção é a senha do passo 2. (O `supabase/config.toml`
desta rodada já traz `verify_jwt = false` para a função.)

### 4. Relógio de 1 em 1 minuto (cron)

Supabase → Integrations → Cron (ou Database → Cron Jobs) → criar:

- Nome: `whatsapp-aviso-solicitacao`
- Horário: `* * * * *` (a cada minuto)
- Tipo: HTTP Request, método POST
- URL: `https://<ref-do-projeto>.supabase.co/functions/v1/whatsapp-aviso-solicitacao`
- Cabeçalho: `x-aviso-secret` com o valor de `WHATSAPP_AVISO_SECRET`
- Corpo: `{}`

### 5. SQL (liga a fila)

No SQL Editor do Supabase, rodar
`supabase/sql/whatsapp_aviso_solicitacao.sql` inteiro.
Título para salvar: `whatsapp_aviso_solicitacao`. **Deixar salvo**
(não apagar; não apagar outras queries salvas por cima).
Sucesso = "Success. No rows returned". Pode rodar de novo sem
duplicar nada. Solicitações/lista antigas **não** são avisadas: só
entra na fila o que for criado depois deste SQL.

### 6. Teste (antes de confiar)

1. Entrar na lista de espera pelo site com nome de teste
   (ex.: "Teste Aviso") e um WhatsApp qualquer válido.
2. Em até ~1 minuto, os números da equipe recebem o aviso
   (texto livre se escreveram para a clínica nas últimas 24h;
   senão, o modelo).
3. Solicitar um horário logado como paciente de teste vinculado a
   uma fisio: ela recebe o aviso com paciente, horário e local.
   Depois recusar/apagar a solicitação de teste na tela WhatsApp.
4. Conferir que não duplicou: esperar mais 2–3 minutos — nenhum
   segundo aviso do mesmo pedido.
5. Se não chegar: SQL Editor →
   `select tipo, status, tentativas, ultimo_erro, criado_em from public.whatsapp_avisos_solicitacao order by criado_em desc limit 10;`
   — `segurado_teste` = modo de teste ligado e número fora da lista;
   `falhou` + `meta_...` = código do erro da Meta (ex.: modelo ainda
   não aprovado); sem linha nova = SQL do passo 5 não rodou.

Simulação sem enviar (lista a fila e quem receberia, telefone
mascarado): chamar a função com corpo `{"simular": true}` e o mesmo
cabeçalho `x-aviso-secret` (pelo Cron, "Run now" usa `{}`; para
simular, pedir ao Muse ou trocar o corpo temporariamente — voltar
para `{}` depois).

## Travas e limites

- Mesmo telefone repetindo o mesmo pedido em menos de 5 minutos
  (clique duplo/spam) não gera outro aviso; o registro no site é
  gravado normalmente.
- Aviso com mais de 24h na fila expira sem enviar.
- Falha de envio tenta de novo com espera crescente (1, 2, 4, 8...
  até 60 min), no máximo 8 tentativas.
- Custo: texto livre dentro da janela de 24h entra nas conversas de
  serviço; modelo utilidade fora da janela é cobrado por mensagem
  entregue (tabela Meta Brasil, ~R$ 0,035 em dez/2026).
- O aviso mostra nome e WhatsApp do paciente para a fisio/equipe —
  é o mesmo dado que já aparece na tela WhatsApp do site.
