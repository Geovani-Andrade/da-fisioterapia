-- Lembrete de sessão pelo WhatsApp oficial (30/12/2026)
-- Rodar inteiro, de uma vez, no SQL Editor do Supabase.
-- Título para salvar a query: whatsapp_lembretes
-- Deixar salvo (não apagar): é o registro de como essas tabelas nasceram.
-- Seguro rodar de novo: tudo usa "if not exists" / recria a policy
-- com o mesmo nome, sem apagar dados.
--
-- O que este SQL faz, em linguagem simples:
-- 1) Cria duas "gavetas" novas em cada atendimento para guardar a
--    resposta do paciente ao lembrete (confirmou / quer remarcar /
--    quer cancelar) e quando ele respondeu.
-- 2) Cria a tabela whatsapp_lembretes: um registro por lembrete
--    enviado, com telefone, código da mensagem na Meta (wamid),
--    situação da entrega e a resposta do paciente.
-- 3) Cria a tabela whatsapp_eventos: lista dos códigos de mensagem
--    já processados, para o sistema não tratar o mesmo aviso da
--    Meta duas vezes (idempotência).
--
-- Sem chave estrangeira (FK) rígida de propósito: o tipo exato de
-- atendimentos.id não está versionado no repositório, então
-- atendimento_id/paciente_id ficam como uuid simples, sem travar
-- exclusões nem quebrar se o tipo real for outro. Quem garante a
-- ligação é o código que grava (Edge Function com service_role).

-- 1) Resposta do paciente direto no atendimento -------------------
-- confirmacao_status: 'pendente' (ainda não respondeu), 'confirmado',
-- 'remarcar_solicitado' ou 'cancelar_solicitado'. Remarcar/cancelar
-- NÃO cancela sozinho: vira pedido para a equipe resolver.
-- Não mexe na coluna status existente (convenção atual do sistema).

alter table public.atendimentos
  add column if not exists confirmacao_status text default 'pendente';

alter table public.atendimentos
  add column if not exists confirmacao_em timestamptz;

-- Atendimentos antigos (criados antes desta gaveta) ficam pendentes.
update public.atendimentos
  set confirmacao_status = 'pendente'
  where confirmacao_status is null;

alter table public.atendimentos
  alter column confirmacao_status set default 'pendente';

alter table public.atendimentos
  alter column confirmacao_status set not null;

-- Trava dos valores aceitos (recriada a cada execução, sem apagar dados).
alter table public.atendimentos
  drop constraint if exists atendimentos_confirmacao_status_check;

alter table public.atendimentos
  add constraint atendimentos_confirmacao_status_check
  check (confirmacao_status in
    ('pendente', 'confirmado', 'remarcar_solicitado', 'cancelar_solicitado'));

-- 2) Um registro por lembrete enviado -----------------------------
-- atendimento_id é único: um lembrete por atendimento, mesmo se a
-- rotina de envio rodar duas vezes (idempotência do envio).
-- status: 'enviado', 'entregue', 'lido' ou 'falhou' (avisos da Meta).
-- resposta: texto do botão tocado ('Confirmar'/'Remarcar'/'Cancelar')
-- ou o payload recebido; resposta_em: quando o paciente respondeu.

create table if not exists public.whatsapp_lembretes (
  id uuid primary key default gen_random_uuid(),
  atendimento_id uuid not null unique,
  paciente_id uuid,
  telefone text,
  wamid text,
  status text not null default 'enviado'
    check (status in ('enviado', 'entregue', 'lido', 'falhou')),
  resposta text,
  resposta_em timestamptz,
  criado_em timestamptz not null default now()
);

-- Busca rápida pelo código da mensagem quando a Meta avisa
-- entrega/leitura/resposta. Único só quando o wamid existe.
create unique index if not exists whatsapp_lembretes_wamid_unico
  on public.whatsapp_lembretes (wamid)
  where wamid is not null;

-- 3) Eventos já processados (não tratar o mesmo aviso 2x) ---------
-- wamid é a chave: se a Meta reenviar o mesmo aviso, a gravação
-- repetida é recusada e o sistema sabe que já tratou.
-- Não guarda texto da conversa, só o código e o tipo do evento.

create table if not exists public.whatsapp_eventos (
  wamid text primary key,
  tipo text,
  criado_em timestamptz not null default now()
);

-- 4) Travas de acesso (RLS) ---------------------------------------
-- Quem escreve de verdade é o sistema (Edge Function) com a chave
-- service_role, que passa por cima das policies. A tela do site só
-- precisa LER os lembretes, e só a equipe (eh_equipe() já existe,
-- criada nos SQLs anteriores: dev ou fisioterapeuta aprovada).
-- whatsapp_eventos é bastidor: ninguém logado no site lê nem escreve.

alter table public.whatsapp_lembretes enable row level security;
alter table public.whatsapp_eventos enable row level security;

-- Policy de leitura da equipe, criada só se eh_equipe() existir.
-- Se um dia a função for criada depois, basta rodar este SQL de novo.
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'eh_equipe'
  ) then
    execute 'drop policy if exists "equipe ve lembretes whatsapp"
             on public.whatsapp_lembretes';
    execute 'create policy "equipe ve lembretes whatsapp"
             on public.whatsapp_lembretes for select
             to authenticated
             using (public.eh_equipe())';
  end if;
end $$;

-- Permissões de acesso às tabelas (as policies decidem QUAIS linhas;
-- sem o grant, nem encosta na tabela — lição do erro de 28/12/2026).
grant select on public.whatsapp_lembretes to authenticated;
grant all on public.whatsapp_lembretes to service_role;
grant all on public.whatsapp_eventos to service_role;
