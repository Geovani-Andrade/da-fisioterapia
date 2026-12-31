# WhatsApp oficial — Fase 1 (lembrete com botões)

Modelo `lembrete_sessao` aprovado/ativo na Meta em 31/12/2026.
Este guia é o passo a passo do Geovani. **Nenhum segredo vai pelo
chat**: cada valor é colado direto no Supabase ou na Meta.

## O que entra nesta rodada

1. **Recebimento** (`whatsapp-webhook`): a Meta avisa quando o
   paciente toca Confirmar/Remarcar/Cancelar ou escreve a palavra.
   Confirmar grava e responde agradecendo. Remarcar/Cancelar **não
   cancela sozinho**: vira pedido na fila da tela WhatsApp.
2. **Envio na véspera** (`whatsapp-lembrete`): todo dia ~18h, manda o
   modelo para quem tem sessão amanhã. **Trava de teste ligada**:
   enquanto `WHATSAPP_MODO_TESTE=true`, só recebe quem estiver em
   `WHATSAPP_NUMEROS_TESTE` (o Geovani, no primeiro teste).
3. **Telas**: selo "Confirmado ✓" / "Quer remarcar" / "Quer cancelar"
   na Agenda e fila de pedidos na tela WhatsApp, com botão de chamar
   o paciente e "Marcar resolvido".

## Passo 1 — SQL (antes do merge)

No SQL Editor do Supabase, rodar `supabase/sql/whatsapp_fase1.sql`
inteiro. Título para salvar: `whatsapp_fase1`. Deixar salvo.
Sucesso = "Success. No rows returned".

## Passo 2 — Secrets no Supabase

Supabase → projeto → **Edge Functions → Secrets** (ou Settings →
Edge Functions). Conferir/criar estes nomes, um por um:

| Nome | O que é | Onde pegar |
|---|---|---|
| `WHATSAPP_TOKEN` | Token permanente de envio | Já gerado em 30/12 (usuário do sistema na Meta). Conferir se o nome salvo é exatamente este; se estiver com outro nome, criar este com o mesmo valor colado da Meta |
| `WHATSAPP_PHONE_NUMBER_ID` | ID do número da clínica | Meta → app "DA Fisioterapia Bot" → WhatsApp → Configuração da API → "ID do número de telefone" |
| `WHATSAPP_APP_SECRET` | Chave secreta do app (prova que o aviso veio da Meta) | Meta → app → Configurações → Básico → "Chave secreta do aplicativo" (mostrar e copiar) |
| `WHATSAPP_VERIFY_TOKEN` | Senha inventada por você para a Meta se apresentar | Você inventa uma frase longa; o **mesmo** valor vai no passo 4 |
| `WHATSAPP_NUMEROS_EQUIPE` | Números que podem dar comandos por texto | Seu número e o da Debora, formato `55359XXXXXXXX`, separados por vírgula |
| `WHATSAPP_MODO_TESTE` | Trava de teste | Valor: `true` (só mudar para `false` depois do teste aprovado) |
| `WHATSAPP_NUMEROS_TESTE` | Quem recebe no teste | Seu número, formato `55359XXXXXXXX` |
| `WHATSAPP_CRON_SECRET` | Senha do relógio que dispara o envio | Você inventa uma frase longa; o mesmo valor vai no passo 5 |

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` o Supabase já entrega
sozinho para as funções. Não precisa criar.

## Passo 3 — Deploy das duas funções

No PC, na pasta do projeto, depois do merge e do `git pull`:

```bash
npx supabase functions deploy whatsapp-webhook --no-verify-jwt
npx supabase functions deploy whatsapp-lembrete --no-verify-jwt
```

`--no-verify-jwt` porque quem chama é a Meta e o relógio, não um
usuário logado do site. A proteção é a assinatura da Meta (webhook)
e a senha do relógio (envio).

## Passo 4 — Ligar o webhook na Meta

Meta → app "DA Fisioterapia Bot" → WhatsApp → **Configuração** →
Webhook → Editar:

- **URL de callback**:
  `https://<ref-do-projeto>.supabase.co/functions/v1/whatsapp-webhook`
  (o `<ref-do-projeto>` aparece na URL do painel do Supabase)
- **Token de verificação**: o mesmo valor de `WHATSAPP_VERIFY_TOKEN`
- Salvar (a Meta testa na hora; se der erro, conferir o token)
- Em **Campos do webhook**, assinar **`messages`** (é o campo que
  traz botão tocado, texto e avisos de entrega/leitura)

## Passo 5 — Relógio das 18h (cron)

Supabase → **Integrations → Cron** (ou Database → Cron Jobs) → criar:

- Nome: `whatsapp-lembrete-vespera`
- Horário: `0 21 * * *` (21h UTC = 18h de São Paulo)
- Tipo: HTTP Request, método POST
- URL: `https://<ref-do-projeto>.supabase.co/functions/v1/whatsapp-lembrete`
- Cabeçalho: `x-cron-secret` com o valor de `WHATSAPP_CRON_SECRET`
- Corpo: `{}`

## Passo 6 — Teste com o Geovani (antes de paciente real)

1. Criar uma sessão de teste para **amanhã** com um paciente de teste
   usando o **seu** WhatsApp no cadastro.
2. Disparar manual (sem esperar as 18h): no Cron, "Run now"; ou
   pedir para o Muse disparar a simulação primeiro
   (`{"simular": true}` lista quem receberia, sem enviar).
3. Você recebe o lembrete, toca **Confirmar** → chega o agradecimento
   e a Agenda mostra "Confirmado ✓".
4. Repetir tocando **Remarcar** → o pedido aparece na fila da tela
   WhatsApp e a sessão continua na agenda.
5. Só depois: trocar `WHATSAPP_MODO_TESTE` para `false`.

## Travas que continuam

- Rotação das credenciais antigas (bot Telegram e service role)
  continua sendo trava antes de dado real de paciente em produção.
- Número pessoal do Geovani/Debora nunca entra como número da clínica
  na Meta; eles só aparecem em `WHATSAPP_NUMEROS_EQUIPE`/TESTE.
